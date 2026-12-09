import { and, eq, isNull, sql } from "drizzle-orm";
import { evaluateAgeState } from "./age.js";
import type { Database } from "./client.js";
import { recordAuditLog, recordSecurityEvent } from "./events.js";
import { ROLE_KEYS, seedRbacCatalogue } from "./rbac-catalogue.js";
import { userAgeState } from "./schema/age.js";
import { credentials } from "./schema/credentials.js";
import { mfaFactors } from "./schema/mfa.js";
import { roleAssignmentHistory, roles, userRoles } from "./schema/rbac.js";
import { userEmails, users } from "./schema/users.js";
import { withTransaction } from "./tx.js";

/** Dedicated PostgreSQL transaction-scoped advisory lock keys for owner bootstrap concurrency. */
const OWNER_BOOTSTRAP_LOCK_CLASS = 781_920_411;
const OWNER_BOOTSTRAP_LOCK_OBJ = 1;

export class OwnerBootstrapError extends Error {
  constructor(
    public readonly code:
      | "OWNER_ALREADY_EXISTS"
      | "INVALID_USERNAME"
      | "INVALID_EMAIL"
      | "INVALID_DOB"
      | "INVALID_PASSWORD_HASH"
      | "ACCOUNT_CONFLICT",
    message: string,
  ) {
    super(message);
    this.name = "OwnerBootstrapError";
  }
}

export interface BootstrapInitialOwnerInput {
  username: string;
  displayName?: string;
  email: string;
  /** Required ISO date (`YYYY-MM-DD`); platform Owner must be >= 18 years old. */
  dateOfBirth: string;
  /** Caller MUST pre-hash with Argon2id (`$argon2id$...`) — plaintext passwords never enter DB layer. */
  passwordHash: string;
  reason?: string;
}

export interface BootstrapInitialOwnerResult {
  userId: string;
  publicAccountId: string;
  username: string;
  emailNormalized: string;
  mfaEnrollmentRequired: true;
}

const USERNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9_]{1,30}[a-zA-Z0-9])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Transactional, concurrency-safe initial Owner bootstrap.
 *
 * Security invariants:
 * - Acquires a PostgreSQL transaction-scoped advisory lock so concurrent invocations are serialized
 *   and at most ONE succeeds.
 * - Fails closed with `OWNER_ALREADY_EXISTS` if ANY active non-revoked `owner` role assignment exists.
 * - Seeds the canonical RBAC catalogue (`permissions`, `roles`, `role_permissions`) atomically.
 * - Creates the owner account with verified email, Argon2id credential, `owner` role assignment,
 *   and an unverified `mfa_factors` row (`method: 'totp', required: true`) so mandatory MFA
 *   enrolment is enforced BEFORE any privileged access is granted.
 * - Records both append-only `security_events` and `audit_logs` entries (zero credentials logged).
 */
export async function bootstrapInitialOwner(
  db: Database,
  input: BootstrapInitialOwnerInput,
  now: Date = new Date(),
): Promise<BootstrapInitialOwnerResult> {
  const username = input.username.trim();
  const usernameNormalized = username.toLowerCase();
  if (!USERNAME_RE.test(username) || username.includes("__")) {
    throw new OwnerBootstrapError(
      "INVALID_USERNAME",
      "Owner username must be 3-32 ASCII alphanumeric/underscore characters without double underscores.",
    );
  }

  const email = input.email.trim();
  const emailNormalized = email.toLowerCase();
  if (!EMAIL_RE.test(emailNormalized) || emailNormalized.length > 254) {
    throw new OwnerBootstrapError("INVALID_EMAIL", "A valid owner email address is required.");
  }

  if (!input.passwordHash.startsWith("$argon2id$")) {
    throw new OwnerBootstrapError(
      "INVALID_PASSWORD_HASH",
      "Owner credential must be a valid Argon2id PHC hash.",
    );
  }

  let ageEval: ReturnType<typeof evaluateAgeState>;
  try {
    ageEval = evaluateAgeState({
      dateOfBirth: input.dateOfBirth,
      asOfDate: now,
      manualAgeLock: false,
    });
  } catch (err) {
    throw new OwnerBootstrapError(
      "INVALID_DOB",
      err instanceof Error ? err.message : "Invalid owner date of birth (expected YYYY-MM-DD).",
    );
  }
  if (ageEval.ageBand !== "adult" || ageEval.ageEligibility !== "eligible_16_plus") {
    throw new OwnerBootstrapError(
      "INVALID_DOB",
      "Platform Owner account must meet adult age eligibility (>= 18).",
    );
  }

  const displayName = (input.displayName?.trim() || username).slice(0, 50);

  return withTransaction(db, async (tx) => {
    // Serialize all concurrent bootstrap executions across processes.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${OWNER_BOOTSTRAP_LOCK_CLASS}, ${OWNER_BOOTSTRAP_LOCK_OBJ})`,
    );

    await seedRbacCatalogue(tx);

    const [ownerRole] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, ROLE_KEYS.owner))
      .limit(1);

    if (!ownerRole) {
      throw new Error("Canonical owner role missing after RBAC catalogue seed");
    }

    // Fail closed if any active owner already exists.
    const existingOwners = await tx
      .select({ id: userRoles.id })
      .from(userRoles)
      .where(and(eq(userRoles.roleId, ownerRole.id), isNull(userRoles.revokedAt)))
      .limit(1);

    if (existingOwners.length > 0) {
      await recordSecurityEvent(tx, {
        category: "auth.owner_bootstrap.rejected",
        outcome: "denied",
        meta: { reason: "owner_already_exists" },
      });
      throw new OwnerBootstrapError(
        "OWNER_ALREADY_EXISTS",
        "An active platform Owner already exists. Repeated owner bootstrap is forbidden.",
      );
    }

    // Verify username & email are unclaimed.
    const [existingUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, usernameNormalized))
      .limit(1);
    if (existingUser) {
      throw new OwnerBootstrapError(
        "ACCOUNT_CONFLICT",
        "An account with this username already exists.",
      );
    }

    const [existingEmail] = await tx
      .select({ id: userEmails.id })
      .from(userEmails)
      .where(eq(userEmails.emailNormalized, emailNormalized))
      .limit(1);
    if (existingEmail) {
      throw new OwnerBootstrapError(
        "ACCOUNT_CONFLICT",
        "An account with this email address already exists.",
      );
    }

    const [createdUser] = await tx
      .insert(users)
      .values({
        username,
        usernameNormalized,
        displayName,
        accountStatus: "active",
        emailVerifiedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning({
        id: users.id,
        publicAccountId: users.publicAccountId,
        username: users.username,
      });

    const userId = createdUser!.id;

    await tx.insert(userEmails).values({
      userId,
      email,
      emailNormalized,
      isPrimary: true,
      verifiedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(userAgeState).values({
      userId,
      dateOfBirth: input.dateOfBirth,
      ageEligibility: ageEval.ageEligibility,
      ageBand: ageEval.ageBand,
      ageAssuranceStatus: "self_declared",
      ageAssuranceConfidence: null,
      verifiedAssuranceRecordId: null,
      ageRestrictions: ageEval.ageRestrictions,
      manualAgeLock: false,
      reconciledAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(credentials).values({
      userId,
      passwordHash: input.passwordHash,
      passwordAlgo: "argon2id",
      passwordChangedAt: now,
      failedLoginCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(userRoles).values({
      userId,
      roleId: ownerRole.id,
      assignedAt: now,
      assignedByUserId: null,
    });

    await tx.insert(roleAssignmentHistory).values({
      actorUserId: null,
      subjectUserId: userId,
      roleId: ownerRole.id,
      action: "grant",
      reason: input.reason?.trim() || "initial_cli_owner_bootstrap",
      createdAt: now,
    });

    // Enforce mandatory MFA before any privileged access is granted (secretEncrypted stays null until user enrols).
    await tx.insert(mfaFactors).values({
      userId,
      method: "totp",
      secretEncrypted: null,
      keyVersion: null,
      verifiedAt: null,
      required: true,
      createdAt: now,
      updatedAt: now,
    });

    await recordSecurityEvent(tx, {
      category: "auth.owner_bootstrap.completed",
      outcome: "success",
      userId,
      meta: {
        roleKey: ROLE_KEYS.owner,
        mfaEnrollmentRequired: true,
      },
    });

    await recordAuditLog(tx, {
      category: "rbac.owner_bootstrap.completed",
      outcome: "success",
      actorUserId: null,
      targetUserId: userId,
      sourceContext: "cli:owner-bootstrap",
      meta: {
        roleKey: ROLE_KEYS.owner,
        mfaEnrollmentRequired: true,
      },
    });

    return {
      userId,
      publicAccountId: createdUser!.publicAccountId,
      username: createdUser!.username,
      emailNormalized,
      mfaEnrollmentRequired: true,
    };
  });
}
