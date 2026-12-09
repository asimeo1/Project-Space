import { eq } from "drizzle-orm";
import { pathToFileURL } from "node:url";
import { createDb } from "../client.js";
import { assertSeedTargetDatabaseUrl, verifyConnectedDatabaseIdentity } from "../db-guard.js";
import { evaluateAgeState } from "../age.js";
import { normalizeEmail, normalizeUsername } from "../identity.js";
import { permissions, roles, rolePermissions, userRoles } from "../schema/rbac.js";
import { credentials } from "../schema/credentials.js";
import { reservedUsernames, userEmails, users } from "../schema/users.js";
import { privacySettings } from "../schema/privacy.js";
import { userAgeState } from "../schema/age.js";
import { withTransaction } from "../tx.js";

/**
 * Non-authenticable synthetic fixture marker (P1B-05).
 * Rejected by Argon2id verification — can NEVER become a usable login credential.
 */
export const SYNTHETIC_DISABLED_CREDENTIAL = {
  passwordAlgo: "synthetic_disabled" as const,
  passwordHash: "!disabled:synthetic_dev_fixture_not_for_auth",
};

const PERMISSION_SEEDS: Array<{ key: string; description: string }> = [
  { key: "users.lookup.basic", description: "Username/id/status lookup" },
  { key: "users.lookup.pii", description: "Email and sensitive fields" },
  { key: "users.sessions.revoke", description: "Revoke user sessions" },
  { key: "staff.roles.assign", description: "Assign roles" },
  { key: "audit.read", description: "Read audit logs" },
  { key: "platform.config", description: "Platform settings" },
];

const ROLE_SEEDS: Array<{ key: string; name: string; permissions: string[] }> = [
  { key: "user", name: "User", permissions: [] },
  {
    key: "moderator",
    name: "Moderator",
    permissions: ["users.lookup.basic"],
  },
  {
    key: "admin",
    name: "Admin",
    permissions: [
      "users.lookup.basic",
      "users.lookup.pii",
      "users.sessions.revoke",
      "staff.roles.assign",
      "audit.read",
    ],
  },
];

const RESERVED = [
  "admin",
  "administrator",
  "owner",
  "support",
  "mod",
  "moderator",
  "system",
  "root",
];

/**
 * Fail-closed, idempotent development seed (P1B-05).
 *
 * Safeguards:
 * - Requires APP_ENV === "local" (retrosocial_dev) or APP_ENV === "test" (disposable retrosocial_test*).
 * - Rejects missing, unknown, staging, or production environments.
 * - Verifies parsed DB target AND live PostgreSQL connected database/role identity.
 * - Never creates a production Owner or usable authentication credentials.
 * - Never mutates permissions on pre-existing roles or modifies real user accounts.
 */
export async function seedDevelopment(
  connectionString: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const { target, allowedRolePattern } = assertSeedTargetDatabaseUrl(connectionString, env);

  const { db, pool, close } = createDb({
    connectionString: connectionString!,
    applicationName: "retro-social-seed",
    max: 2,
  });

  try {
    // Disposable test targets require non-superuser; local Docker dev bootstrap role may be superuser.
    await verifyConnectedDatabaseIdentity(pool, target.database, allowedRolePattern, {
      allowSuperuser: env.APP_ENV?.trim() === "local",
    });

    const now = new Date();
    const seededAgeState = evaluateAgeState({
      dateOfBirth: "1990-01-15",
      asOfDate: now,
      ageAssuranceStatus: "self_declared",
    });

    await withTransaction(db, async (tx) => {
      for (const p of PERMISSION_SEEDS) {
        await tx.insert(permissions).values(p).onConflictDoNothing();
      }

      for (const r of ROLE_SEEDS) {
        const existing = await tx.select().from(roles).where(eq(roles.key, r.key)).limit(1);
        // Never modify permissions of an existing role configuration.
        if (existing[0]) {
          continue;
        }
        const inserted = await tx
          .insert(roles)
          .values({ key: r.key, name: r.name, description: `${r.name} bundle` })
          .returning({ id: roles.id });
        const roleId = inserted[0]!.id;
        for (const key of r.permissions) {
          await tx
            .insert(rolePermissions)
            .values({ roleId, permissionKey: key })
            .onConflictDoNothing();
        }
      }

      for (const name of RESERVED) {
        await tx
          .insert(reservedUsernames)
          .values({
            usernameNormalized: normalizeUsername(name),
            reason: "platform_reserved",
          })
          .onConflictDoNothing();
      }

      const username = "dev_user_one";
      const usernameNormalized = normalizeUsername(username);
      const existingUser = await tx
        .select()
        .from(users)
        .where(eq(users.usernameNormalized, usernameNormalized))
        .limit(1);

      if (!existingUser[0]) {
        const inserted = await tx
          .insert(users)
          .values({
            username,
            usernameNormalized,
            displayName: "Dev User One",
            accountStatus: "active",
            emailVerifiedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: users.id });
        const userId = inserted[0]!.id;

        await tx.insert(userEmails).values({
          userId,
          email: "dev.user.one@example.test",
          emailNormalized: normalizeEmail("dev.user.one@example.test"),
          isPrimary: true,
          verifiedAt: now,
          createdAt: now,
          updatedAt: now,
        });

        await tx.insert(credentials).values({
          userId,
          passwordHash: SYNTHETIC_DISABLED_CREDENTIAL.passwordHash,
          passwordAlgo: SYNTHETIC_DISABLED_CREDENTIAL.passwordAlgo,
        });

        await tx.insert(userAgeState).values({
          userId,
          dateOfBirth: seededAgeState.dateOfBirth,
          ageEligibility: seededAgeState.ageEligibility,
          ageBand: seededAgeState.ageBand,
          ageAssuranceStatus: seededAgeState.ageAssuranceStatus,
          ageAssuranceConfidence: seededAgeState.ageAssuranceConfidence,
          ageRestrictions: seededAgeState.ageRestrictions,
          manualAgeLock: seededAgeState.manualAgeLock,
          reconciledAt: now,
        });

        await tx.insert(privacySettings).values({
          userId,
          searchEngineIndexingAllowed: false,
          showcaseEligible: false,
          socialHandlesPublic: false,
          allowUnsolicitedMessages: false,
        });

        const userRole = await tx.select().from(roles).where(eq(roles.key, "user")).limit(1);
        if (userRole[0]) {
          await tx.insert(userRoles).values({
            userId,
            roleId: userRole[0].id,
          });
        }
      }
    });
  } finally {
    await close();
  }
}

async function main(): Promise<void> {
  const appEnv = process.env.APP_ENV?.trim();
  const url =
    appEnv === "test"
      ? process.env.TEST_DATABASE_URL
      : appEnv === "local"
        ? (process.env.SEED_DATABASE_URL ?? process.env.DATABASE_URL)
        : undefined;

  await seedDevelopment(url, process.env);
  console.log("Development seed complete (synthetic disabled fixtures only)");
}

const isCliEntry =
  typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry && process.env.RUN_DB_SEED === "1") {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
