import { eq } from "drizzle-orm";
import { createDb } from "../client.js";
import { normalizeEmail, normalizeUsername } from "../identity.js";
import { permissions, roles, rolePermissions, userRoles } from "../schema/rbac.js";
import { credentials } from "../schema/credentials.js";
import { reservedUsernames, userEmails, users } from "../schema/users.js";
import { privacySettings } from "../schema/privacy.js";
import { userAgeState } from "../schema/age.js";
import { withTransaction } from "../tx.js";

/** Synthetic Argon2id-shaped placeholder — NOT a real password hash for auth (Phase 1C). */
const SYNTHETIC_PASSWORD_HASH =
  "$argon2id$v=19$m=65536,t=3,p=1$c3lbnRoZXRpY19zYWx0$c3lbnRoZXRpY19oYXNoX3ZhbHVlX29ubHk";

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
 * Idempotent development seed. Synthetic identities only.
 * Does NOT create a production Owner. Never run against production.
 */
export async function seedDevelopment(connectionString: string): Promise<void> {
  if (process.env.APP_ENV === "production") {
    throw new Error("Refusing to seed development data when APP_ENV=production");
  }

  const { db, close } = createDb({
    connectionString,
    applicationName: "retro-social-seed",
    max: 2,
  });

  try {
    await withTransaction(db, async (tx) => {
      for (const p of PERMISSION_SEEDS) {
        await tx.insert(permissions).values(p).onConflictDoNothing();
      }

      for (const r of ROLE_SEEDS) {
        const existing = await tx.select().from(roles).where(eq(roles.key, r.key)).limit(1);
        let roleId = existing[0]?.id;
        if (!roleId) {
          const inserted = await tx
            .insert(roles)
            .values({ key: r.key, name: r.name, description: `${r.name} bundle` })
            .returning({ id: roles.id });
          roleId = inserted[0]!.id;
        }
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

      let userId = existingUser[0]?.id;
      if (!userId) {
        const inserted = await tx
          .insert(users)
          .values({
            username,
            usernameNormalized,
            displayName: "Dev User One",
            accountStatus: "active",
            emailVerifiedAt: new Date(),
          })
          .returning({ id: users.id });
        userId = inserted[0]!.id;

        await tx.insert(userEmails).values({
          userId,
          email: "dev.user.one@example.test",
          emailNormalized: normalizeEmail("dev.user.one@example.test"),
          isPrimary: true,
          verifiedAt: new Date(),
        });

        await tx.insert(credentials).values({
          userId,
          passwordHash: SYNTHETIC_PASSWORD_HASH,
          passwordAlgo: "argon2id",
        });

        await tx.insert(userAgeState).values({
          userId,
          dateOfBirth: "1990-01-15",
          ageEligibility: "eligible_16_plus",
          ageBand: "adult",
          ageAssuranceStatus: "self_declared",
          ageRestrictions: {},
          reconciledAt: new Date(),
        });

        await tx.insert(privacySettings).values({
          userId,
          searchEngineIndexingAllowed: true,
          showcaseEligible: false,
          socialHandlesPublic: false,
          allowUnsolicitedMessages: true,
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
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  await seedDevelopment(url);
  console.log("Development seed complete (synthetic only)");
}

if (process.env.RUN_DB_SEED === "1") {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
