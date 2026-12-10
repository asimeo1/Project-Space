import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "./test-utils.js";
import type { DbHandle } from "./client.js";
import { checkDatabaseHealth } from "./health.js";
import { normalizeEmail, normalizeUsername } from "./identity.js";
import { hashTokenSha256 } from "./crypto-format.js";
import { consumeAccountToken } from "./tokens.js";
import { evaluateAgeState } from "./age.js";
import { enqueueOutboxEvent, recordAuditLog, recordSecurityEvent } from "./events.js";
import { withTransaction } from "./tx.js";
import { applyMigrations } from "./migrate.js";
import { users, userEmails, reservedUsernames } from "./schema/users.js";
import { PHASE4_STARTER_ASSETS, seedStarterStudioAssets } from "./starter-assets.js";
import { PHASE6_BLOG_CATEGORIES, seedPhase6Catalogue } from "./phase6-seed.js";
import { PHASE7_EMOTICONS } from "./phase7-emoticons.js";
import {
  PHASE7_FORUM_BOARDS,
  PHASE7_FORUM_GROUPS,
  seedPhase7ForumCatalogue,
} from "./phase7-seed.js";
import { credentials } from "./schema/credentials.js";
import { sessions } from "./schema/sessions.js";
import { accountTokens } from "./schema/tokens.js";
import { mfaFactors, mfaRecoveryCodes } from "./schema/mfa.js";
import { permissions, rolePermissions, roles, staffInvites, userRoles } from "./schema/rbac.js";
import { ageAssuranceRecords, userAgeState } from "./schema/age.js";
import { outboxEvents } from "./schema/outbox.js";
import { auditLogs } from "./schema/audit.js";
import { securityEvents } from "./schema/security.js";
import { seedDevelopment, SYNTHETIC_DISABLED_CREDENTIAL } from "./seed/dev.js";

interface PgErrorInfo {
  code?: string;
  constraint?: string;
}

function getPgError(err: unknown): PgErrorInfo {
  if (typeof err === "object" && err !== null) {
    const rec = err as {
      code?: unknown;
      constraint?: unknown;
      cause?: { code?: unknown; constraint?: unknown };
    };
    return {
      code:
        typeof rec.code === "string"
          ? rec.code
          : typeof rec.cause?.code === "string"
            ? rec.cause.code
            : undefined,
      constraint:
        typeof rec.constraint === "string"
          ? rec.constraint
          : typeof rec.cause?.constraint === "string"
            ? rec.cause.constraint
            : undefined,
    };
  }
  return {};
}

async function expectPgError(
  promise: Promise<unknown>,
  expectedCode: string,
  expectedConstraint?: string,
): Promise<void> {
  let caught: unknown = undefined;
  let threw = false;
  try {
    await promise;
  } catch (err) {
    threw = true;
    caught = err;
  }
  if (!threw) {
    expect.unreachable(
      `Expected PostgreSQL error ${expectedCode} (${expectedConstraint ?? "any"})`,
    );
  }
  const info = getPgError(caught);
  expect(info.code, `Expected SQLSTATE ${expectedCode}, got ${JSON.stringify(info)}`).toBe(
    expectedCode,
  );
  if (expectedConstraint) {
    expect(info.constraint).toBe(expectedConstraint);
  }
}

describe("Phase 1B database foundation & revision 1 invariants (P1B-04, P1B-05, P1B-06, P1B-09, P1B-11)", () => {
  let handle: DbHandle;
  let url: string;

  beforeAll(async () => {
    url = requireDisposableTestDatabaseUrl();
    handle = await createMigratedTestDb(url);
  });

  afterAll(async () => {
    await handle.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(handle);
  });

  it("reports healthy connectivity and idempotent migration re-application with 28 tables", async () => {
    expect(await checkDatabaseHealth(handle.pool)).toEqual({ ok: true });
    await applyMigrations(url);
    await applyMigrations(url);

    const tables = await handle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'app' AND table_type = 'BASE TABLE'`,
    );
    expect(tables.rows[0]?.n).toBe(166);
  });

  it("enforces username uniqueness, email uniqueness, single primary email per user, and lifecycle constraints", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "Alice",
        usernameNormalized: normalizeUsername("Alice"),
        displayName: "Alice",
        accountStatus: "active",
      })
      .returning();

    // Duplicate normalized username -> 23505 users_username_normalized_uidx
    await expectPgError(
      handle.db.insert(users).values({
        username: "alice",
        usernameNormalized: normalizeUsername("alice"),
        displayName: "Other",
        accountStatus: "active",
      }),
      "23505",
      "users_username_normalized_uidx",
    );

    // Non-normalized username_normalized rejected -> 23514 users_username_norm_chk
    await expectPgError(
      handle.db.insert(users).values({
        username: "Bob",
        usernameNormalized: "UPPERCASE_BAD",
        displayName: "Bob",
        accountStatus: "active",
      }),
      "23514",
      "users_username_norm_chk",
    );

    // Contradictory lifecycle: account_status = 'deleted' without deleted_at -> 23514
    await expectPgError(
      handle.db.insert(users).values({
        username: "ghost",
        usernameNormalized: "ghost",
        displayName: "Ghost",
        accountStatus: "deleted",
        deletedAt: null,
      }),
      "23514",
      "users_lifecycle_timestamps_chk",
    );

    // Invalid account status -> 23514 users_account_status_chk
    await expectPgError(
      handle.db.insert(users).values({
        username: "bad_status",
        usernameNormalized: "bad_status",
        displayName: "Bad",
        accountStatus: "totally_invalid",
      }),
      "23514",
      "users_account_status_chk",
    );

    await handle.db.insert(userEmails).values({
      userId: u!.id,
      email: "A@Example.Test",
      emailNormalized: normalizeEmail("A@Example.Test"),
      isPrimary: true,
    });

    // Duplicate normalized email -> 23505 user_emails_email_normalized_uidx
    await expectPgError(
      handle.db.insert(userEmails).values({
        userId: u!.id,
        email: "a@example.test",
        emailNormalized: normalizeEmail("a@example.test"),
        isPrimary: false,
      }),
      "23505",
      "user_emails_email_normalized_uidx",
    );

    // Second primary email for same user -> 23505 user_emails_one_primary_per_user_uidx
    await expectPgError(
      handle.db.insert(userEmails).values({
        userId: u!.id,
        email: "second@example.test",
        emailNormalized: "second@example.test",
        isPrimary: true,
      }),
      "23505",
      "user_emails_one_primary_per_user_uidx",
    );
  });

  it("enforces credential FK, non-negative counters, algorithm allowlist, and structural hash format", async () => {
    // Missing user FK -> 23503
    await expectPgError(
      handle.db.insert(credentials).values({
        userId: crypto.randomUUID(),
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHQ$c29tZWhhc2g",
        passwordAlgo: "argon2id",
      }),
      "23503",
      "credentials_user_id_users_id_fk",
    );

    const [u] = await handle.db
      .insert(users)
      .values({
        username: "cred_user",
        usernameNormalized: "cred_user",
        displayName: "Cred",
        accountStatus: "active",
      })
      .returning();

    // Plaintext / malformed password rejected -> 23514 credentials_hash_format_chk
    await expectPgError(
      handle.db.insert(credentials).values({
        userId: u!.id,
        passwordHash: "plaintext_not_allowed",
        passwordAlgo: "argon2id",
      }),
      "23514",
      "credentials_hash_format_chk",
    );

    // Unsupported password algorithm rejected -> 23514 credentials_algo_chk
    await expectPgError(
      handle.db.insert(credentials).values({
        userId: u!.id,
        passwordHash: "md5_hash",
        passwordAlgo: "md5",
      }),
      "23514",
      "credentials_algo_chk",
    );

    // Negative failed_login_count rejected -> 23514 credentials_failed_login_nonneg_chk
    await expectPgError(
      handle.db.insert(credentials).values({
        userId: u!.id,
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHQ$c29tZWhhc2g",
        passwordAlgo: "argon2id",
        failedLoginCount: -1,
      }),
      "23514",
      "credentials_failed_login_nonneg_chk",
    );

    // Valid structural Argon2id row accepted; deleting user blocked by FK restrict -> 23503
    await handle.db.insert(credentials).values({
      userId: u!.id,
      passwordHash: "$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHQ$c29tZWhhc2g",
      passwordAlgo: "argon2id",
    });

    await expectPgError(
      handle.db.delete(users).where(eq(users.id, u!.id)),
      "23503",
      "credentials_user_id_users_id_fk",
    );
  });

  it("enforces session SHA-256 token digests, uniqueness, expiry ordering, and revocation consistency", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "sess_user",
        usernameNormalized: "sess_user",
        displayName: "Sess",
        accountStatus: "active",
      })
      .returning();

    const now = new Date();
    const validHash = hashTokenSha256("session-raw-token-value-123456");

    // Malformed digest rejected -> 23514 sessions_token_hash_sha256_chk
    await expectPgError(
      handle.db.insert(sessions).values({
        userId: u!.id,
        tokenHash: "not-a-sha256-digest",
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + 3600_000),
        absoluteExpiresAt: new Date(now.getTime() + 86400_000),
      }),
      "23514",
      "sessions_token_hash_sha256_chk",
    );

    // Idle expiry exceeding absolute expiry rejected -> 23514 sessions_expiry_order_chk
    await expectPgError(
      handle.db.insert(sessions).values({
        userId: u!.id,
        tokenHash: validHash,
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + 86400_000),
        absoluteExpiresAt: new Date(now.getTime() + 3600_000),
      }),
      "23514",
      "sessions_expiry_order_chk",
    );

    // revokedReason without revokedAt rejected -> 23514 sessions_revocation_chk
    await expectPgError(
      handle.db.insert(sessions).values({
        userId: u!.id,
        tokenHash: validHash,
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + 3600_000),
        absoluteExpiresAt: new Date(now.getTime() + 86400_000),
        revokedReason: "logout",
      }),
      "23514",
      "sessions_revocation_chk",
    );

    await handle.db.insert(sessions).values({
      userId: u!.id,
      tokenHash: validHash,
      createdAt: now,
      lastSeenAt: now,
      idleExpiresAt: new Date(now.getTime() + 3600_000),
      absoluteExpiresAt: new Date(now.getTime() + 86400_000),
    });

    // Duplicate token hash -> 23505 sessions_token_hash_uidx
    await expectPgError(
      handle.db.insert(sessions).values({
        userId: u!.id,
        tokenHash: validHash,
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + 3600_000),
        absoluteExpiresAt: new Date(now.getTime() + 86400_000),
      }),
      "23505",
      "sessions_token_hash_uidx",
    );
  });

  it("enforces account token invariants, email binding, atomic consumption, concurrency, and rollback behavior", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "token_user",
        usernameNormalized: "token_user",
        displayName: "Token",
        accountStatus: "pending_verification",
      })
      .returning();

    const [emailRow] = await handle.db
      .insert(userEmails)
      .values({
        userId: u!.id,
        email: "verify.me@example.test",
        emailNormalized: "verify.me@example.test",
        isPrimary: true,
      })
      .returning();

    const now = new Date();

    // email_verification without target_email binding rejected -> 23514 account_tokens_email_binding_chk
    await expectPgError(
      handle.db.insert(accountTokens).values({
        userId: u!.id,
        purpose: "email_verification",
        tokenHash: hashTokenSha256(randomBytes(32).toString("hex")),
        createdAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
      }),
      "23514",
      "account_tokens_email_binding_chk",
    );

    // Expiry preceding creation rejected -> 23514 account_tokens_lifecycle_chk
    await expectPgError(
      handle.db.insert(accountTokens).values({
        userId: u!.id,
        purpose: "password_recovery",
        tokenHash: hashTokenSha256(randomBytes(32).toString("hex")),
        createdAt: now,
        expiresAt: new Date(now.getTime() - 1000),
      }),
      "23514",
      "account_tokens_lifecycle_chk",
    );

    // Malformed token digest rejected -> 23514 account_tokens_hash_sha256_chk
    await expectPgError(
      handle.db.insert(accountTokens).values({
        userId: u!.id,
        purpose: "password_recovery",
        tokenHash: "short_bad_digest",
        createdAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
      }),
      "23514",
      "account_tokens_hash_sha256_chk",
    );

    // Email-bound verification token: wrong target email cannot consume; exact target succeeds once
    const verifyHash = hashTokenSha256(randomBytes(32).toString("hex"));
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "email_verification",
      tokenHash: verifyHash,
      targetEmailId: emailRow!.id,
      targetEmailNormalized: emailRow!.emailNormalized,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 3_600_000),
    });

    // Wrong purpose -> null
    expect(await consumeAccountToken(handle.db, verifyHash, "password_recovery")).toBeNull();

    // Replacement email address -> null (token remains unconsumed)
    expect(
      await consumeAccountToken(handle.db, verifyHash, "email_verification", {
        expectedTargetEmailNormalized: "replacement@example.test",
      }),
    ).toBeNull();

    // Correct email -> consumed once; replay -> null
    const consumed = await consumeAccountToken(handle.db, verifyHash, "email_verification", {
      expectedTargetEmailNormalized: "VERIFY.ME@example.test",
    });
    expect(consumed?.userId).toBe(u!.id);
    expect(consumed?.targetEmailId).toBe(emailRow!.id);
    expect(
      await consumeAccountToken(handle.db, verifyHash, "email_verification", {
        expectedTargetEmailNormalized: "verify.me@example.test",
      }),
    ).toBeNull();

    // Expired token -> null
    const expiredHash = hashTokenSha256(randomBytes(32).toString("hex"));
    const past = new Date(now.getTime() - 10_000);
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "password_recovery",
      tokenHash: expiredHash,
      createdAt: past,
      expiresAt: new Date(past.getTime() + 5_000),
    });
    expect(await consumeAccountToken(handle.db, expiredHash, "password_recovery", now)).toBeNull();

    // Revoked token -> null
    const revokedHash = hashTokenSha256(randomBytes(32).toString("hex"));
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "password_recovery",
      tokenHash: revokedHash,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 3_600_000),
      revokedAt: now,
    });
    expect(await consumeAccountToken(handle.db, revokedHash, "password_recovery", now)).toBeNull();

    // Transaction rollback after token consumption restores token as unconsumed
    const rollbackHash = hashTokenSha256(randomBytes(32).toString("hex"));
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "account_recovery",
      tokenHash: rollbackHash,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 3_600_000),
    });

    await expect(
      withTransaction(handle.db, async (tx) => {
        const hit = await consumeAccountToken(tx, rollbackHash, "account_recovery");
        expect(hit?.userId).toBe(u!.id);
        throw new Error("rollback_after_consume");
      }),
    ).rejects.toThrow("rollback_after_consume");

    const afterRollback = await consumeAccountToken(handle.db, rollbackHash, "account_recovery");
    expect(afterRollback?.userId).toBe(u!.id);

    // Concurrent 8-way race -> exactly 1 winner
    const raceHash = hashTokenSha256(randomBytes(32).toString("hex"));
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "password_recovery",
      tokenHash: raceHash,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 3_600_000),
    });
    const raceResults = await Promise.all(
      Array.from({ length: 8 }, () =>
        consumeAccountToken(handle.db, raceHash, "password_recovery"),
      ),
    );
    expect(raceResults.filter(Boolean)).toHaveLength(1);
  });

  it("enforces MFA and staff invite invariants and active RBAC uniqueness", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "mfa_rbac_user",
        usernameNormalized: "mfa_rbac_user",
        displayName: "MfaRbac",
        accountStatus: "active",
      })
      .returning();

    // MFA factor secret without keyVersion rejected -> 23514 mfa_factors_secret_key_pair_chk
    await expectPgError(
      handle.db.insert(mfaFactors).values({
        userId: u!.id,
        method: "totp",
        secretEncrypted: "ciphertext_only",
        keyVersion: null,
      }),
      "23514",
      "mfa_factors_secret_key_pair_chk",
    );

    // Malformed MFA recovery code hash rejected -> 23514 mfa_recovery_codes_hash_sha256_chk
    await expectPgError(
      handle.db.insert(mfaRecoveryCodes).values({
        userId: u!.id,
        codeHash: "plain-code-1234",
      }),
      "23514",
      "mfa_recovery_codes_hash_sha256_chk",
    );

    await handle.db.insert(permissions).values({
      key: "users.lookup.basic",
      description: "basic lookup",
    });
    const [role] = await handle.db
      .insert(roles)
      .values({ key: "moderator", name: "Moderator" })
      .returning();

    // Staff invite cannot be both accepted and revoked -> 23514 staff_invites_lifecycle_chk
    const now = new Date();
    await expectPgError(
      handle.db.insert(staffInvites).values({
        emailNormalized: "staff@example.test",
        roleId: role!.id,
        tokenHash: hashTokenSha256("staff-invite-token-value-123456"),
        createdAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
        acceptedAt: now,
        revokedAt: now,
      }),
      "23514",
      "staff_invites_lifecycle_chk",
    );

    // Active role assignment uniqueness -> 23505 user_roles_active_uidx
    const [assignment] = await handle.db
      .insert(userRoles)
      .values({ userId: u!.id, roleId: role!.id })
      .returning();

    await expectPgError(
      handle.db.insert(userRoles).values({ userId: u!.id, roleId: role!.id }),
      "23505",
      "user_roles_active_uidx",
    );

    await handle.db
      .update(userRoles)
      .set({ revokedAt: new Date() })
      .where(eq(userRoles.id, assignment!.id));

    await handle.db.insert(userRoles).values({ userId: u!.id, roleId: role!.id });
    const active = await handle.db
      .select()
      .from(userRoles)
      .where(and(eq(userRoles.userId, u!.id), isNull(userRoles.revokedAt)));
    expect(active).toHaveLength(1);
  });

  it("enforces age-assurance cross-field consistency, confidence bounds, and non-empty protective defaults (P1B-04)", async () => {
    const [u1] = await handle.db
      .insert(users)
      .values({
        username: "age_consistent_minor",
        usernameNormalized: "age_consistent_minor",
        displayName: "Age Minor",
        accountStatus: "active",
      })
      .returning();

    // Explicit evaluation date 2026-12-09: DOB 2010-06-01 is 16 (minor_16_17)
    const evaluated = evaluateAgeState({
      dateOfBirth: "2010-06-01",
      asOfDate: "2026-12-09",
      ageAssuranceStatus: "self_declared",
    });

    await handle.db.insert(userAgeState).values({
      userId: u1!.id,
      dateOfBirth: evaluated.dateOfBirth,
      ageEligibility: evaluated.ageEligibility,
      ageBand: evaluated.ageBand,
      ageAssuranceStatus: evaluated.ageAssuranceStatus,
      ageAssuranceConfidence: evaluated.ageAssuranceConfidence,
      ageRestrictions: evaluated.ageRestrictions,
      manualAgeLock: evaluated.manualAgeLock,
    });

    const [u2] = await handle.db
      .insert(users)
      .values({
        username: "age_contradictory",
        usernameNormalized: "age_contradictory",
        displayName: "Age Bad",
        accountStatus: "active",
      })
      .returning();

    // Contradictory: rejected_underage + adult -> 23514 user_age_state_consistency_chk
    await expectPgError(
      handle.db.insert(userAgeState).values({
        userId: u2!.id,
        dateOfBirth: "2012-01-01",
        ageEligibility: "rejected_underage",
        ageBand: "adult",
        ageAssuranceStatus: "self_declared",
      }),
      "23514",
      "user_age_state_consistency_chk",
    );

    // Empty `{}` ageRestrictions rejected -> 23514 user_age_state_restrictions_obj_chk
    await expectPgError(
      handle.db.insert(userAgeState).values({
        userId: u2!.id,
        dateOfBirth: "2000-01-01",
        ageEligibility: "eligible_16_plus",
        ageBand: "adult",
        ageAssuranceStatus: "self_declared",
        ageRestrictions: {} as never,
      }),
      "23514",
      "user_age_state_restrictions_obj_chk",
    );

    // Invalid confidence > 100 rejected -> 23514 user_age_state_confidence_chk
    await expectPgError(
      handle.db.insert(userAgeState).values({
        userId: u2!.id,
        dateOfBirth: "2000-01-01",
        ageEligibility: "eligible_16_plus",
        ageBand: "adult",
        ageAssuranceStatus: "self_declared",
        ageAssuranceConfidence: 150,
      }),
      "23514",
      "user_age_state_confidence_chk",
    );

    // Invalid age_assurance_records status rejected -> 23514 age_assurance_records_status_chk
    await expectPgError(
      handle.db.insert(ageAssuranceRecords).values({
        userId: u2!.id,
        status: "bogus_status",
        confidence: 50,
      }),
      "23514",
      "age_assurance_records_status_chk",
    );

    // REV1-01: Non-boolean values inside age_restrictions JSONB rejected directly by PostgreSQL
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, age_restrictions)
         VALUES ($1, '2000-01-01', 'eligible_16_plus', 'adult', 'self_declared',
           '{"allowPublicShowcase":"false","allowSearchIndexing":false,"allowUnsolicitedAdultMessages":false,"allowPublicSocialHandles":false,"allowAdultCapabilities":false}'::jsonb)`,
        [u2!.id],
      ),
      "23514",
      "user_age_state_restrictions_obj_chk",
    );

    // REV1-01: Extra unapproved keys inside age_restrictions rejected directly by PostgreSQL
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, age_restrictions)
         VALUES ($1, '2000-01-01', 'eligible_16_plus', 'adult', 'self_declared',
           '{"allowPublicShowcase":false,"allowSearchIndexing":false,"allowUnsolicitedAdultMessages":false,"allowPublicSocialHandles":false,"allowAdultCapabilities":false,"bypassSafety":true}'::jsonb)`,
        [u2!.id],
      ),
      "23514",
      "user_age_state_restrictions_obj_chk",
    );

    // REV1-01: Direct DB write CANNOT create permissive minor_16_17 restriction state
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, age_restrictions)
         VALUES ($1, '2010-01-01', 'eligible_16_plus', 'minor_16_17', 'self_declared',
           '{"allowPublicShowcase":false,"allowSearchIndexing":false,"allowUnsolicitedAdultMessages":false,"allowPublicSocialHandles":false,"allowAdultCapabilities":true}'::jsonb)`,
        [u2!.id],
      ),
      "23514",
      "user_age_state_restrictions_policy_chk",
    );

    // REV1-01: Direct DB write CANNOT create permissive unverified adult restriction state
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, age_restrictions)
         VALUES ($1, '1995-01-01', 'eligible_16_plus', 'adult', 'self_declared',
           '{"allowPublicShowcase":false,"allowSearchIndexing":false,"allowUnsolicitedAdultMessages":false,"allowPublicSocialHandles":false,"allowAdultCapabilities":true}'::jsonb)`,
        [u2!.id],
      ),
      "23514",
      "user_age_state_restrictions_policy_chk",
    );

    // REV1-01: Failed or manual_review assurance CANNOT be marked eligible_16_plus
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status)
         VALUES ($1, '1995-01-01', 'eligible_16_plus', 'adult', 'failed')`,
        [u2!.id],
      ),
      "23514",
      "user_age_state_assurance_consistency_chk",
    );

    // REV1-01: Verified status WITHOUT verified_assurance_record_id rejected by DB CHECK
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, verified_assurance_record_id)
         VALUES ($1, '1995-01-01', 'eligible_16_plus', 'adult', 'verified', NULL)`,
        [u2!.id],
      ),
      "23514",
      "user_age_state_verified_record_chk",
    );

    // REV1-01: Verified status referencing a pending record or another user's verified record rejected by composite FK
    const [pendingRec] = await handle.db
      .insert(ageAssuranceRecords)
      .values({ userId: u2!.id, status: "pending", confidence: 90 })
      .returning();
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, verified_assurance_record_id)
         VALUES ($1, '1995-01-01', 'eligible_16_plus', 'adult', 'verified', $2)`,
        [u2!.id, pendingRec!.id],
      ),
      "23503",
      "user_age_state_verified_assurance_fk",
    );

    const [otherUserVerifiedRec] = await handle.db
      .insert(ageAssuranceRecords)
      .values({ userId: u1!.id, status: "verified", confidence: 98 })
      .returning();
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, verified_assurance_record_id)
         VALUES ($1, '1995-01-01', 'eligible_16_plus', 'adult', 'verified', $2)`,
        [u2!.id, otherUserVerifiedRec!.id],
      ),
      "23503",
      "user_age_state_verified_assurance_fk",
    );

    // REV1-01: Verified adult WITH manual_age_lock = true CANNOT hold permissive flags
    const [ownVerifiedRec] = await handle.db
      .insert(ageAssuranceRecords)
      .values({ userId: u2!.id, status: "verified", confidence: 96 })
      .returning();
    await expectPgError(
      handle.pool.query(
        `INSERT INTO app.user_age_state
           (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, verified_assurance_record_id, manual_age_lock, age_restrictions)
         VALUES ($1, '1995-01-01', 'eligible_16_plus', 'adult', 'verified', $2, true,
           '{"allowPublicShowcase":false,"allowSearchIndexing":false,"allowUnsolicitedAdultMessages":false,"allowPublicSocialHandles":false,"allowAdultCapabilities":true}'::jsonb)`,
        [u2!.id, ownVerifiedRec!.id],
      ),
      "23514",
      "user_age_state_restrictions_policy_chk",
    );

    // Valid verified adult backed by own verified record succeeds, and revoking that record without downgrading user_age_state is blocked by FK
    await handle.db.insert(userAgeState).values({
      userId: u2!.id,
      dateOfBirth: "1995-01-01",
      ageEligibility: "eligible_16_plus",
      ageBand: "adult",
      ageAssuranceStatus: "verified",
      ageAssuranceConfidence: 96,
      verifiedAssuranceRecordId: ownVerifiedRec!.id,
      manualAgeLock: false,
      ageRestrictions: {
        allowPublicShowcase: false,
        allowSearchIndexing: false,
        allowUnsolicitedAdultMessages: false,
        allowPublicSocialHandles: false,
        allowAdultCapabilities: true,
      },
    });
    await expectPgError(
      handle.db
        .update(ageAssuranceRecords)
        .set({ status: "revoked" })
        .where(eq(ageAssuranceRecords.id, ownVerifiedRec!.id)),
      "23503",
      "user_age_state_verified_assurance_fk",
    );
  });

  it("enforces audit/security/outbox contracts, rejects prohibited metadata, and rolls back state+outbox atomically (P1B-09)", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "events_user",
        usernameNormalized: "events_user",
        displayName: "Events",
        accountStatus: "active",
      })
      .returning();

    // Validated writers reject prohibited secret metadata before hitting DB
    await expect(
      recordAuditLog(handle.db, {
        category: "staff.role.assign",
        actorUserId: u!.id,
        outcome: "success",
        meta: { rawToken: "should-never-be-stored" },
      }),
    ).rejects.toThrow(/Prohibited sensitive field/i);

    await expect(
      recordSecurityEvent(handle.db, {
        category: "auth.login.failed",
        userId: u!.id,
        outcome: "failure",
        meta: { nested: { password: "secret" } },
      }),
    ).rejects.toThrow(/Prohibited sensitive field/i);

    await expect(
      enqueueOutboxEvent(handle.db, {
        eventType: "user.created",
        payload: { userId: u!.id, mfaSecret: "JBSWY3DPEHPK3PXP" },
      }),
    ).rejects.toThrow(/Prohibited sensitive field/i);

    // DB-level outbox checks reject negative attempt_count, non-positive payload_version, and published without published_at
    await expectPgError(
      handle.db.insert(outboxEvents).values({
        eventId: crypto.randomUUID(),
        eventType: "user.created",
        payloadVersion: 0,
        payload: { userId: u!.id },
      }),
      "23514",
      "outbox_events_payload_version_chk",
    );

    await expectPgError(
      handle.db.insert(outboxEvents).values({
        eventId: crypto.randomUUID(),
        eventType: "user.created",
        payloadVersion: 1,
        attemptCount: -1,
        payload: { userId: u!.id },
      }),
      "23514",
      "outbox_events_attempt_count_chk",
    );

    await expectPgError(
      handle.db.insert(outboxEvents).values({
        eventId: crypto.randomUUID(),
        eventType: "user.created",
        payloadVersion: 1,
        status: "published",
        publishedAt: null,
        payload: { userId: u!.id },
      }),
      "23514",
      "outbox_events_lifecycle_chk",
    );

    // Valid audit write persists cleanly
    await recordAuditLog(handle.db, {
      category: "staff.role.assign",
      actorUserId: u!.id,
      targetUserId: u!.id,
      outcome: "success",
      meta: { roleKey: "moderator" },
      requestId: "req_123",
      sourceContext: "api.admin.roles",
    });
    expect(await handle.db.select().from(auditLogs)).toHaveLength(1);

    // REV1-05: DB-level CHECK constraints reject malformed free-form requestId/sourceContext/ip/countryApprox/idempotencyKey
    await expectPgError(
      handle.db.insert(auditLogs).values({
        category: "staff.role.assign",
        outcome: "success",
        sourceContext: "https://user:pass@evil.test/?token=abc",
      }),
      "23514",
      "audit_logs_source_context_chk",
    );

    await expectPgError(
      handle.db.insert(securityEvents).values({
        category: "auth.login.failed",
        outcome: "failure",
        countryApprox: "NOT_ISO",
      }),
      "23514",
      "security_events_country_approx_chk",
    );

    await expectPgError(
      handle.db.insert(outboxEvents).values({
        eventId: crypto.randomUUID(),
        eventType: "user.created",
        payloadVersion: 1,
        payload: { userId: u!.id },
        idempotencyKey: "bad key with spaces",
      }),
      "23514",
      "outbox_events_idempotency_key_chk",
    );

    // Atomic state + outbox transaction rollback: neither user nor outbox event persists
    await expect(
      withTransaction(handle.db, async (tx) => {
        const [newUser] = await tx
          .insert(users)
          .values({
            username: "atomic_rollback_user",
            usernameNormalized: "atomic_rollback_user",
            displayName: "Rollback",
            accountStatus: "active",
          })
          .returning();
        await enqueueOutboxEvent(tx, {
          eventType: "user.registered",
          payload: { userId: newUser!.id },
          idempotencyKey: "atomic-rollback-key",
        });
        throw new Error("forced_tx_rollback");
      }),
    ).rejects.toThrow("forced_tx_rollback");

    expect(
      await handle.db
        .select()
        .from(users)
        .where(eq(users.usernameNormalized, "atomic_rollback_user")),
    ).toHaveLength(0);
    expect(await handle.db.select().from(outboxEvents)).toHaveLength(0);

    // Atomic commit succeeds cleanly
    await withTransaction(handle.db, async (tx) => {
      const [committedUser] = await tx
        .insert(users)
        .values({
          username: "atomic_commit_user",
          usernameNormalized: "atomic_commit_user",
          displayName: "Commit",
          accountStatus: "active",
        })
        .returning();
      await enqueueOutboxEvent(tx, {
        eventType: "user.registered",
        payload: { userId: committedUser!.id },
        idempotencyKey: "atomic-commit-key",
      });
    });
    expect(await handle.db.select().from(outboxEvents)).toHaveLength(1);
  });

  it("seeds development fixtures fail-closed, idempotently, without mutating existing roles or creating usable auth credentials (P1B-05)", async () => {
    // Refuses missing or production APP_ENV
    await expect(seedDevelopment(url, {})).rejects.toThrow(/APP_ENV/);
    await expect(seedDevelopment(url, { APP_ENV: "production" })).rejects.toThrow(/APP_ENV/);

    // Pre-create custom `moderator` role with zero permissions; seed MUST NOT modify it
    const [preExistingMod] = await handle.db
      .insert(roles)
      .values({ key: "moderator", name: "Custom Moderator" })
      .returning();

    await seedDevelopment(url, { APP_ENV: "test", NODE_ENV: "test" });
    await seedDevelopment(url, { APP_ENV: "test", NODE_ENV: "test" });

    // Pre-existing role permissions remain untouched
    const modPerms = await handle.db
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, preExistingMod!.id));
    expect(modPerms).toHaveLength(0);

    // Synthetic user exists once with non-usable disabled credential
    const seededUsers = await handle.db
      .select()
      .from(users)
      .where(eq(users.usernameNormalized, "dev_user_one"));
    expect(seededUsers).toHaveLength(1);

    const [cred] = await handle.db
      .select()
      .from(credentials)
      .where(eq(credentials.userId, seededUsers[0]!.id));
    expect(cred?.passwordAlgo).toBe("synthetic_disabled");
    expect(cred?.passwordHash).toBe(SYNTHETIC_DISABLED_CREDENTIAL.passwordHash);
    expect(cred?.passwordHash.startsWith("$argon2id$")).toBe(false);

    const reserved = await handle.db.select().from(reservedUsernames);
    expect(reserved.length).toBeGreaterThan(0);
  });

  it("enforces Phase 3 profile, social handle, friend-request reverse-pair uniqueness, canonical friendship ordering, and self-block prevention constraints (0010)", async () => {
    const [uA] = await handle.db
      .insert(users)
      .values({
        username: "p3_db_alpha",
        usernameNormalized: "p3_db_alpha",
        displayName: "Alpha",
        accountStatus: "active",
      })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({
        username: "p3_db_beta",
        usernameNormalized: "p3_db_beta",
        displayName: "Beta",
        accountStatus: "active",
      })
      .returning();

    // 1. Self friend request rejected
    await expect(
      handle.pool.query(
        `INSERT INTO app.friend_requests (requester_user_id, recipient_user_id) VALUES ($1, $1)`,
        [uA!.id],
      ),
    ).rejects.toThrow(/friend_requests_no_self_chk/);

    // 2. Simultaneous reverse pending friend requests prevented by partial unique pair index!
    await handle.pool.query(
      `INSERT INTO app.friend_requests (requester_user_id, recipient_user_id, status) VALUES ($1, $2, 'pending')`,
      [uA!.id, uB!.id],
    );
    await expect(
      handle.pool.query(
        `INSERT INTO app.friend_requests (requester_user_id, recipient_user_id, status) VALUES ($1, $2, 'pending')`,
        [uB!.id, uA!.id],
      ),
    ).rejects.toThrow(/friend_requests_active_pair_uidx/);

    // 3. Canonical ordered friendship pair enforced (`user_low_id < user_high_id`)
    const [low, high] = uA!.id < uB!.id ? [uA!.id, uB!.id] : [uB!.id, uA!.id];
    await expect(
      handle.pool.query(`INSERT INTO app.friendships (user_low_id, user_high_id) VALUES ($1, $2)`, [
        high,
        low,
      ]),
    ).rejects.toThrow(/friendships_ordered_pair_chk/);
    await handle.pool.query(
      `INSERT INTO app.friendships (user_low_id, user_high_id) VALUES ($1, $2)`,
      [low, high],
    );

    // 4. Self block rejected & Discord URL rejected on profile_social_handles
    await expect(
      handle.pool.query(
        `INSERT INTO app.user_blocks (blocker_user_id, blocked_user_id) VALUES ($1, $1)`,
        [uA!.id],
      ),
    ).rejects.toThrow(/user_blocks_no_self_chk/);

    await handle.pool.query(`INSERT INTO app.profiles (user_id) VALUES ($1)`, [uA!.id]);
    await expect(
      handle.pool.query(
        `INSERT INTO app.profile_social_handles (user_id, platform, handle_value, canonical_url) VALUES ($1, 'discord', 'alpha', 'https://discord.gg/abc')`,
        [uA!.id],
      ),
    ).rejects.toThrow(/profile_social_handles_url_chk/);
  });

  it("enforces Phase 4 Profile Studio schema constraints, starter assets, and token hash invariants (0011)", async () => {
    const [uA] = await handle.db
      .insert(users)
      .values({
        username: "studio_u1",
        usernameNormalized: "studio_u1",
        displayName: "Studio User",
        accountStatus: "active",
      })
      .returning();

    // 1. Starter asset slug constraint & invalid type rejection
    await expect(
      handle.pool.query(
        `INSERT INTO app.profile_layout_assets (
           slug, name, asset_type, category, aesthetic, dominant_color, source_type, license_spdx, creator_attribution
         ) VALUES ('INVALID SLUG', 'Bad', 'pattern', 'classic', 'classic', '#fff', 'platform_original', 'CC0-1.0', 'Test')`,
      ),
    ).rejects.toThrow(/profile_layout_assets_slug_chk/);

    // 2. Draft HTML 64 KiB cap enforced at DB level
    await expect(
      handle.pool.query(
        `INSERT INTO app.profile_layout_drafts (user_id, canonical_document_json, html_source)
         VALUES ($1, '{}'::jsonb, $2)`,
        [uA!.id, "x".repeat(65_537)],
      ),
    ).rejects.toThrow(/profile_layout_drafts_html_cap_chk/);

    // 3. Sandbox render bundle requires canonical 64-char SHA-256 hex token_hash
    await expect(
      handle.pool.query(
        `INSERT INTO app.sandbox_render_bundles (
           token_hash, target_user_id, source_kind, sanitized_html, sanitized_css, security_policy_version, expires_at
         ) VALUES ('not_a_sha256', $1, 'published', '<div></div>', '', '2026-12-p4-v1', now() + interval '5 minutes')`,
        [uA!.id],
      ),
    ).rejects.toThrow(/sandbox_render_bundles_token_hash_chk/);

    // 4. Revision uniqueness per (user_id, revision_number)
    await handle.pool.query(
      `INSERT INTO app.profile_layout_revisions (
         user_id, revision_number, canonical_document_json, security_policy_version, status
       ) VALUES ($1, 1, '{"schemaVersion":1}'::jsonb, '2026-12-p4-v1', 'approved_published')`,
      [uA!.id],
    );
    await expect(
      handle.pool.query(
        `INSERT INTO app.profile_layout_revisions (
           user_id, revision_number, canonical_document_json, security_policy_version, status
         ) VALUES ($1, 1, '{"schemaVersion":1}'::jsonb, '2026-12-p4-v1', 'pending_moderation')`,
        [uA!.id],
      ),
    ).rejects.toThrow(/profile_layout_revisions_user_rev_uniq/);

    // 5. Idempotent starter asset seed (85 original CC0-1.0 assets, zero external URLs)
    expect(PHASE4_STARTER_ASSETS.length).toBeGreaterThanOrEqual(80);
    for (const a of PHASE4_STARTER_ASSETS) {
      expect(a.licenseSpdx).toBe("CC0-1.0");
      expect(JSON.stringify(a.previewSpec)).not.toMatch(/https?:\/\//i);
    }
    await seedStarterStudioAssets(handle.pool);
    await seedStarterStudioAssets(handle.pool); // second run is idempotent
    const assetCount = await handle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.profile_layout_assets`,
    );
    expect(assetCount.rows[0]?.n).toBe(PHASE4_STARTER_ASSETS.length);
  });

  it("enforces Phase 6 Social Feed, Blogs, Bulletins & Notifications schema invariants and 41-category seed (0015)", async () => {
    const [uA] = await handle.db
      .insert(users)
      .values({
        username: "phase6_author",
        usernameNormalized: "phase6_author",
        displayName: "Phase 6 Author",
        accountStatus: "active",
      })
      .returning();

    // 1. Idempotent seed of all 41 canonical blog categories across 6 groups (zero SpaceHey category, #41 staff-only)
    expect(PHASE6_BLOG_CATEGORIES).toHaveLength(41);
    expect(
      PHASE6_BLOG_CATEGORIES.some((c) => /spacehey/i.test(c.name) || /spacehey/i.test(c.slug)),
    ).toBe(false);
    await seedPhase6Catalogue(handle.pool);
    await seedPhase6Catalogue(handle.pool);

    const catStats = await handle.pool.query<{ total: number; groups: number; staff_only: number }>(
      `SELECT count(*)::int AS total, count(DISTINCT group_key)::int AS groups, count(*) FILTER (WHERE is_staff_only)::int AS staff_only FROM app.blog_categories`,
    );
    expect(catStats.rows[0]).toEqual({ total: 41, groups: 6, staff_only: 1 });

    // 2. Quality & ranking configs enforce exact 100-point weight sums
    await expect(
      handle.pool.query(
        `INSERT INTO app.blog_quality_configs
           (version, weight_substance, weight_coherence, weight_originality, weight_category_relevance, weight_title_consistency, weight_reader_value, weight_spam_free)
         VALUES (2, 10, 10, 10, 10, 10, 10, 10)`,
      ),
    ).rejects.toThrow(/blog_quality_configs_sum_100_chk/);

    await expect(
      handle.pool.query(
        `INSERT INTO app.blog_ranking_configs
           (version, weight_quality, weight_engagement, weight_reading, weight_recency, weight_author_reliability, weight_new_author_discovery)
         VALUES (2, 10, 10, 10, 10, 10, 10)`,
      ),
    ).rejects.toThrow(/blog_ranking_configs_sum_100_chk/);

    // 3. Bounded 2-level comments enforce depth 0 or 1 and parent/depth consistency
    await expect(
      handle.pool.query(
        `INSERT INTO app.content_comments (target_type, target_id, author_user_id, depth, body_text)
         VALUES ('post', gen_random_uuid(), $1, 2, 'too deep')`,
        [uA!.id],
      ),
    ).rejects.toThrow(/content_comments_depth_chk/);

    // 4. Self-subscription and self-kudos are blocked at DB level
    await expect(
      handle.pool.query(
        `INSERT INTO app.blog_subscriptions (subscriber_user_id, author_user_id) VALUES ($1, $1)`,
        [uA!.id],
      ),
    ).rejects.toThrow(/blog_subscriptions_no_self_chk/);

    const catRow = await handle.pool.query<{ id: string }>(
      `SELECT id FROM app.blog_categories WHERE slug = 'writing-and-poetry'`,
    );
    const blogRow = await handle.pool.query<{ id: string }>(
      `INSERT INTO app.blogs (author_user_id, slug, title, category_id, sanitized_html, plain_text, excerpt, content_sha256, simhash64)
       VALUES ($1, 'haiku-test', 'Autumn Haiku', $2, '<p>Leaves fall silently.</p>', 'Leaves fall silently.', 'Leaves fall silently.', repeat('a', 64), '0')
       RETURNING id`,
      [uA!.id, catRow.rows[0]!.id],
    );

    await expect(
      handle.pool.query(
        `INSERT INTO app.blog_kudos (blog_id, user_id, author_user_id) VALUES ($1, $2, $2)`,
        [blogRow.rows[0]!.id, uA!.id],
      ),
    ).rejects.toThrow(/blog_kudos_no_self_chk/);
  });

  it("enforces Phase 7 Classic Forums schema invariants, 32-forum seed, and 48-emoticon catalogue (0017)", async () => {
    const [uA] = await handle.db
      .insert(users)
      .values({
        username: "phase7_forum_author",
        usernameNormalized: "phase7_forum_author",
        displayName: "Phase 7 Author",
        accountStatus: "active",
      })
      .returning();

    // 1. Idempotent seed of 6 groups, 32 verbatim forums (zero SpaceHey, #29 Announcements staff-only), and 48 original CC0 emoticons
    expect(PHASE7_FORUM_GROUPS).toHaveLength(6);
    expect(PHASE7_FORUM_BOARDS).toHaveLength(32);
    expect(PHASE7_EMOTICONS).toHaveLength(48);
    expect(
      PHASE7_FORUM_BOARDS.some((b) => /spacehey/i.test(b.name) || /spacehey/i.test(b.slug)),
    ).toBe(false);
    for (const e of PHASE7_EMOTICONS) {
      expect(e.license).toBe("CC0-1.0");
      expect(e.svgMarkup.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(
        /https?:\/\//i,
      );
    }

    await seedPhase7ForumCatalogue(handle.pool);
    await seedPhase7ForumCatalogue(handle.pool);

    const forumStats = await handle.pool.query<{
      total: number;
      groups: number;
      staff_only: number;
    }>(
      `SELECT
         count(*)::int AS total,
         count(DISTINCT group_id)::int AS groups,
         count(*) FILTER (WHERE is_staff_only_topics)::int AS staff_only
       FROM app.forums`,
    );
    expect(forumStats.rows[0]).toEqual({ total: 32, groups: 6, staff_only: 1 });

    const emoStats = await handle.pool.query<{ total: number; cats: number }>(
      `SELECT count(*)::int AS total, count(DISTINCT category)::int AS cats FROM app.forum_emoticons`,
    );
    expect(emoStats.rows[0]).toEqual({ total: 48, cats: 9 });

    // 2. Monotonic reply_number uniqueness & signature char/line bounds
    const board = await handle.pool.query<{ id: string }>(
      `SELECT id FROM app.forums WHERE slug = 'general-discussion'`,
    );
    const topic = await handle.pool.query<{ id: string }>(
      `INSERT INTO app.forum_topics (forum_id, author_user_id, title, status, sanitized_html, plain_text)
       VALUES ($1, $2, 'Welcome to Classic Forums', 'published', '<p>Hello board!</p>', 'Hello board!')
       RETURNING id`,
      [board.rows[0]!.id, uA!.id],
    );

    await handle.pool.query(
      `INSERT INTO app.forum_replies (topic_id, author_user_id, reply_number, status, sanitized_html, plain_text)
       VALUES ($1, $2, 1, 'published', '<p>First reply</p>', 'First reply')`,
      [topic.rows[0]!.id, uA!.id],
    );
    await expect(
      handle.pool.query(
        `INSERT INTO app.forum_replies (topic_id, author_user_id, reply_number, status, sanitized_html, plain_text)
         VALUES ($1, $2, 1, 'published', '<p>Duplicate seq</p>', 'Duplicate seq')`,
        [topic.rows[0]!.id, uA!.id],
      ),
    ).rejects.toThrow(/forum_replies_topic_num_uniq/);

    await expect(
      handle.pool.query(
        `INSERT INTO app.forum_signature_revisions (user_id, revision_number, char_count, line_count)
         VALUES ($1, 1, 350, 5)`,
        [uA!.id],
      ),
    ).rejects.toThrow(/forum_signature_revisions_limits_chk/);

    // 3. GIN tsvector search indexes exist on forum_topics & forum_replies
    const ginRes = await handle.pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'app' AND indexname IN ('forum_topics_search_tsv_gin_idx', 'forum_replies_search_tsv_gin_idx') ORDER BY indexname`,
    );
    expect(ginRes.rows.map((r) => r.indexname)).toEqual([
      "forum_replies_search_tsv_gin_idx",
      "forum_topics_search_tsv_gin_idx",
    ]);
  });

  it("enforces Phase 8 Messaging & Communities schema invariants, constraints, and seed (0018)", async () => {
    const [uA] = await handle.db
      .insert(users)
      .values({
        username: "phase8_db_user_a",
        usernameNormalized: "phase8_db_user_a",
        displayName: "Phase 8 User A",
        accountStatus: "active",
      })
      .returning();

    const { seedPhase8CommunitiesAndMessaging, PHASE8_COMMUNITY_CATEGORY_SEEDS } =
      await import("./phase8-seed.js");
    await seedPhase8CommunitiesAndMessaging(handle.db, { localEligibilityMode: true });
    await seedPhase8CommunitiesAndMessaging(handle.db, { localEligibilityMode: true });

    const catCount = await handle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.community_categories`,
    );
    expect(catCount.rows[0]?.n).toBe(PHASE8_COMMUNITY_CATEGORY_SEEDS.length);

    // Enforce private_invite_only cannot have public content_visibility
    const catRow = await handle.pool.query<{ id: string }>(
      `SELECT id FROM app.community_categories LIMIT 1`,
    );
    await expect(
      handle.pool.query(
        `INSERT INTO app.communities (slug, name, category_id, owner_user_id, membership_model, content_visibility)
         VALUES ('private-bad', 'Private Bad', $1, $2, 'private_invite_only', 'public')`,
        [catRow.rows[0]!.id, uA!.id],
      ),
    ).rejects.toThrow(/communities_private_visibility_chk/);

    // Enforce direct_im requires direct_pair_key and enforces uniqueness
    const pairKey = `${uA!.id}:${uA!.id}`;
    await handle.pool.query(
      `INSERT INTO app.conversations (conversation_type, direct_pair_key, created_by_user_id)
       VALUES ('direct_im', $1, $2)`,
      [pairKey, uA!.id],
    );
    await expect(
      handle.pool.query(
        `INSERT INTO app.conversations (conversation_type, direct_pair_key, created_by_user_id)
         VALUES ('direct_im', $1, $2)`,
        [pairKey, uA!.id],
      ),
    ).rejects.toThrow(/conversations_direct_pair_uniq/);

    // Enforce forums.scope_type = 'community' requires community_id
    const groupRow = await handle.pool.query<{ id: string }>(
      `INSERT INTO app.forum_category_groups (group_key, name) VALUES ('comm_test_grp', 'Comm Group') RETURNING id`,
    );
    await expect(
      handle.pool.query(
        `INSERT INTO app.forums (group_id, slug, name, scope_type, community_id)
         VALUES ($1, 'orphan-comm-board', 'Orphan Board', 'community', NULL)`,
        [groupRow.rows[0]!.id],
      ),
    ).rejects.toThrow(/forums_scope_community_chk/);
  });
});
