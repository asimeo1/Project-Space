import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { createMigratedTestDb, truncateAllAppTables } from "./test-utils.js";
import type { DbHandle } from "./client.js";
import { checkDatabaseHealth } from "./health.js";
import { normalizeEmail, normalizeUsername } from "./identity.js";
import { consumeAccountToken } from "./tokens.js";
import { withTransaction } from "./tx.js";
import { applyMigrations } from "./migrate.js";
import { users, userEmails, reservedUsernames } from "./schema/users.js";
import { credentials } from "./schema/credentials.js";
import { sessions } from "./schema/sessions.js";
import { accountTokens } from "./schema/tokens.js";
import { permissions, roles, userRoles } from "./schema/rbac.js";
import { userAgeState } from "./schema/age.js";
import { outboxEvents } from "./schema/outbox.js";
import { auditLogs } from "./schema/audit.js";
import { seedDevelopment } from "./seed/dev.js";

function requireTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("TEST_DATABASE_URL or DATABASE_URL required for integration tests");
  }
  if (!/(_test|retrosocial_test)\b/i.test(url) && process.env.ALLOW_DESTRUCTIVE_DB_RESET !== "1") {
    throw new Error("Refusing integration tests against non-test DATABASE_URL");
  }
  return url;
}

function tokenHash(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

describe("Phase 1B database foundation", () => {
  let handle: DbHandle;
  let url: string;

  beforeAll(async () => {
    url = requireTestDatabaseUrl();
    handle = await createMigratedTestDb(url);
  });

  afterAll(async () => {
    await handle.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(handle);
  });

  it("reports healthy connectivity", async () => {
    const health = await checkDatabaseHealth(handle.pool);
    expect(health).toEqual({ ok: true });
  });

  it("is idempotent when migrations are re-applied", async () => {
    await applyMigrations(url);
    await applyMigrations(url);
    const tables = await handle.pool.query(
      `select count(*)::int as n from information_schema.tables where table_schema='public'`,
    );
    expect(tables.rows[0]?.n).toBeGreaterThanOrEqual(20);
  });

  it("enforces username and email uniqueness", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "Alice",
        usernameNormalized: normalizeUsername("Alice"),
        displayName: "Alice",
        accountStatus: "active",
      })
      .returning();

    await expect(
      handle.db.insert(users).values({
        username: "alice",
        usernameNormalized: normalizeUsername("alice"),
        displayName: "Other",
        accountStatus: "active",
      }),
    ).rejects.toThrow();

    await handle.db.insert(userEmails).values({
      userId: u!.id,
      email: "A@Example.Test",
      emailNormalized: normalizeEmail("A@Example.Test"),
      isPrimary: true,
    });

    await expect(
      handle.db.insert(userEmails).values({
        userId: u!.id,
        email: "a@example.test",
        emailNormalized: normalizeEmail("a@example.test"),
        isPrimary: false,
      }),
    ).rejects.toThrow();
  });

  it("stores credentials separately and rejects missing user FK", async () => {
    await expect(
      handle.db.insert(credentials).values({
        userId: crypto.randomUUID(),
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=1$abc$def",
      }),
    ).rejects.toThrow();

    const [u] = await handle.db
      .insert(users)
      .values({
        username: "cred_user",
        usernameNormalized: "cred_user",
        displayName: "Cred",
        accountStatus: "active",
      })
      .returning();

    await handle.db.insert(credentials).values({
      userId: u!.id,
      passwordHash: "$argon2id$v=19$m=65536,t=3,p=1$abc$def",
      passwordAlgo: "argon2id",
    });

    const rows = await handle.db.select().from(credentials).where(eq(credentials.userId, u!.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.passwordHash.startsWith("$argon2id$")).toBe(true);
  });

  it("enforces unique session token hashes and expiration columns", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "sess_user",
        usernameNormalized: "sess_user",
        displayName: "Sess",
        accountStatus: "active",
      })
      .returning();

    const hash = tokenHash("session-raw-token");
    const now = new Date();
    await handle.db.insert(sessions).values({
      userId: u!.id,
      tokenHash: hash,
      idleExpiresAt: new Date(now.getTime() + 3600_000),
      absoluteExpiresAt: new Date(now.getTime() + 86400_000),
    });

    await expect(
      handle.db.insert(sessions).values({
        userId: u!.id,
        tokenHash: hash,
        idleExpiresAt: new Date(now.getTime() + 3600_000),
        absoluteExpiresAt: new Date(now.getTime() + 86400_000),
      }),
    ).rejects.toThrow();
  });

  it("consumes account tokens atomically and only once", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "token_user",
        usernameNormalized: "token_user",
        displayName: "Token",
        accountStatus: "pending_verification",
      })
      .returning();

    const raw = randomBytes(32).toString("hex");
    const hash = tokenHash(raw);
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "email_verification",
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const first = await consumeAccountToken(handle.db, hash, "email_verification");
    const second = await consumeAccountToken(handle.db, hash, "email_verification");
    expect(first?.userId).toBe(u!.id);
    expect(second).toBeNull();
  });

  it("prevents concurrent double-consumption of the same token", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "race_user",
        usernameNormalized: "race_user",
        displayName: "Race",
        accountStatus: "pending_verification",
      })
      .returning();

    const hash = tokenHash("race-token");
    await handle.db.insert(accountTokens).values({
      userId: u!.id,
      purpose: "password_recovery",
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const results = await Promise.all(
      Array.from({ length: 8 }, () => consumeAccountToken(handle.db, hash, "password_recovery")),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("enforces active role assignment uniqueness and revocation representation", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "rbac_user",
        usernameNormalized: "rbac_user",
        displayName: "Rbac",
        accountStatus: "active",
      })
      .returning();

    await handle.db.insert(permissions).values({
      key: "users.lookup.basic",
      description: "basic lookup",
    });
    const [role] = await handle.db
      .insert(roles)
      .values({ key: "moderator", name: "Moderator" })
      .returning();

    const [assignment] = await handle.db
      .insert(userRoles)
      .values({ userId: u!.id, roleId: role!.id })
      .returning();

    await expect(
      handle.db.insert(userRoles).values({ userId: u!.id, roleId: role!.id }),
    ).rejects.toThrow();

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

  it("keeps age-assurance state consistent with checks", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "age_user",
        usernameNormalized: "age_user",
        displayName: "Age",
        accountStatus: "active",
      })
      .returning();

    await handle.db.insert(userAgeState).values({
      userId: u!.id,
      dateOfBirth: "2008-06-01",
      ageEligibility: "eligible_16_plus",
      ageBand: "minor_16_17",
      ageAssuranceStatus: "self_declared",
      ageRestrictions: { showcaseEligible: false },
    });

    const [u2] = await handle.db
      .insert(users)
      .values({
        username: "age_user_2",
        usernameNormalized: "age_user_2",
        displayName: "Age2",
        accountStatus: "active",
      })
      .returning();

    await expect(
      handle.db.insert(userAgeState).values({
        userId: u2!.id,
        dateOfBirth: "2000-01-01",
        ageEligibility: "not_a_real_value",
        ageBand: "adult",
        ageAssuranceStatus: "self_declared",
      }),
    ).rejects.toThrow();
  });

  it("rolls back transactions and commits outbox atomically with user create", async () => {
    await expect(
      withTransaction(handle.db, async (tx) => {
        await tx.insert(users).values({
          username: "tx_user",
          usernameNormalized: "tx_user",
          displayName: "Tx",
          accountStatus: "active",
        });
        throw new Error("force rollback");
      }),
    ).rejects.toThrow("force rollback");

    const leftover = await handle.db
      .select()
      .from(users)
      .where(eq(users.usernameNormalized, "tx_user"));
    expect(leftover).toHaveLength(0);

    await withTransaction(handle.db, async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          username: "outbox_user",
          usernameNormalized: "outbox_user",
          displayName: "Outbox",
          accountStatus: "active",
        })
        .returning();
      await tx.insert(outboxEvents).values({
        eventId: crypto.randomUUID(),
        eventType: "user.created",
        payload: { userId: u!.id },
        status: "pending",
      });
    });

    const events = await handle.db.select().from(outboxEvents);
    expect(events).toHaveLength(1);
    expect(events[0]?.status).toBe("pending");
  });

  it("stores audit metadata safely and blocks user delete while credentials exist", async () => {
    const [u] = await handle.db
      .insert(users)
      .values({
        username: "audit_user",
        usernameNormalized: "audit_user",
        displayName: "Audit",
        accountStatus: "active",
      })
      .returning();

    await handle.db.insert(auditLogs).values({
      category: "staff.role.assign",
      actorUserId: u!.id,
      targetUserId: u!.id,
      outcome: "success",
      meta: { role: "moderator" },
      requestId: "req_test",
    });

    const logs = await handle.db.select().from(auditLogs);
    expect(logs[0]?.meta).toEqual({ role: "moderator" });
    expect(JSON.stringify(logs[0]?.meta)).not.toMatch(/password|token|secret/i);

    await handle.db.insert(credentials).values({
      userId: u!.id,
      passwordHash: "$argon2id$v=19$m=65536,t=3,p=1$abc$def",
    });

    await expect(handle.db.delete(users).where(eq(users.id, u!.id))).rejects.toThrow();
  });

  it("seeds development fixtures safely and idempotently", async () => {
    await seedDevelopment(url);
    await seedDevelopment(url);
    const seeded = await handle.db
      .select()
      .from(users)
      .where(eq(users.usernameNormalized, "dev_user_one"));
    expect(seeded).toHaveLength(1);
    const reserved = await handle.db.select().from(reservedUsernames);
    expect(reserved.length).toBeGreaterThan(0);
  });

  it("rejects invalid account status via check constraint", async () => {
    await expect(
      handle.db.insert(users).values({
        username: "bad_status",
        usernameNormalized: "bad_status",
        displayName: "Bad",
        accountStatus: "totally_invalid",
      }),
    ).rejects.toThrow();
  });
});
