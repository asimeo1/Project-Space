import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "./test-utils.js";
import type { DbHandle } from "./client.js";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  inspectRoleAttributes,
  provisionDatabaseRoles,
} from "./roles.js";
import { users, userEmails } from "./schema/users.js";
import { credentials } from "./schema/credentials.js";
import { sessions } from "./schema/sessions.js";
import { mfaFactors } from "./schema/mfa.js";
import { userAgeState } from "./schema/age.js";
import { hashTokenSha256 } from "./crypto-format.js";
import { enqueueOutboxEvent, recordAuditLog, recordSecurityEvent } from "./events.js";

const { Pool } = pg;

const DISTINCT_TEST_PASSWORDS = {
  migrator: "local_test_migrator_pw_only_1234",
  apiRuntime: "local_test_api_runtime_pw_only_1234",
  workerRuntime: "local_test_worker_pw_only_1234",
  opsReadonly: "local_test_ops_readonly_pw_1234",
  testRunner: "local_test_runner_pw_only_1234",
} as const;

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null) {
    const rec = err as { code?: unknown; cause?: { code?: unknown } };
    if (typeof rec.code === "string") return rec.code;
    if (typeof rec.cause?.code === "string") return rec.cause.code;
  }
  return undefined;
}

async function expectInsufficientPrivilege(promise: Promise<unknown>, desc: string): Promise<void> {
  try {
    await promise;
    expect.unreachable(`Expected PostgreSQL 42501 insufficient_privilege for: ${desc}`);
  } catch (err) {
    expect(getPgErrorCode(err), `Expected SQLSTATE 42501 for: ${desc}`).toBe("42501");
  }
}

/**
 * Assert a write is denied by table privileges (42501), not merely by the ops role's
 * `default_transaction_read_only=on` GUC (25006). Clears the session GUC for the probe,
 * then restores it so later ops checks keep the hosted read-only contract.
 */
async function expectOpsWriteDeniedByPrivilege(
  pool: pg.Pool,
  sql: string,
  desc: string,
): Promise<void> {
  await pool.query(`SET SESSION default_transaction_read_only TO off`);
  try {
    await expectInsufficientPrivilege(pool.query(sql), desc);
  } finally {
    await pool.query(`SET SESSION default_transaction_read_only TO on`);
  }
}

describe("P1B-07 & REV1-03 PostgreSQL privilege separation and column-level least privilege", () => {
  let adminHandle: DbHandle;
  let testUrl: string;
  let apiPool: pg.Pool;
  let workerPool: pg.Pool;
  let opsPool: pg.Pool;

  beforeAll(async () => {
    testUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(testUrl);

    await provisionDatabaseRoles(testUrl, {
      rolePasswords: DISTINCT_TEST_PASSWORDS,
      allowSharedTestPassword: false,
      includeTestRunner: true,
    });

    apiPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.apiRuntime,
        DISTINCT_TEST_PASSWORDS.apiRuntime,
      ),
      max: 2,
      application_name: "retro-social-test-api-role",
    });

    workerPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.workerRuntime,
        DISTINCT_TEST_PASSWORDS.workerRuntime,
      ),
      max: 2,
      application_name: "retro-social-test-worker-role",
    });

    opsPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.opsReadonly,
        DISTINCT_TEST_PASSWORDS.opsReadonly,
      ),
      max: 2,
      application_name: "retro-social-test-ops-role",
    });
  });

  afterAll(async () => {
    await Promise.all([apiPool?.end(), workerPool?.end(), opsPool?.end()]);
    await adminHandle?.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminHandle);
  });

  it("enforces NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS, NOINHERIT and zero inherited memberships on all managed roles", async () => {
    const attrs = await inspectRoleAttributes(testUrl);
    expect(attrs.length).toBeGreaterThanOrEqual(4);
    for (const role of attrs) {
      expect(role.rolsuper).toBe(false);
      expect(role.rolcreatedb).toBe(false);
      expect(role.rolcreaterole).toBe(false);
      expect(role.rolreplication).toBe(false);
      expect(role.rolbypassrls).toBe(false);
      expect(role.rolinherit).toBe(false);
      expect(role.inheritedRoles).toEqual([]);
    }
  });

  it("revokes CREATE and USAGE privileges on schemas public and app from PUBLIC", async () => {
    const res = await adminHandle.pool.query<{
      pub_create: boolean;
      app_create: boolean;
      app_usage: boolean;
    }>(
      `SELECT
         has_schema_privilege('public', 'public', 'CREATE') AS pub_create,
         has_schema_privilege('public', 'app', 'CREATE') AS app_create,
         has_schema_privilege('public', 'app', 'USAGE') AS app_usage`,
    );
    expect(res.rows[0]?.pub_create).toBe(false);
    expect(res.rows[0]?.app_create).toBe(false);
    expect(res.rows[0]?.app_usage).toBe(false);
  });

  it("blocks retro_api_runtime from DDL and from modifying or deleting audit_logs", async () => {
    const [u] = await adminHandle.db
      .insert(users)
      .values({
        username: "role_test_user",
        usernameNormalized: "role_test_user",
        displayName: "Role Test",
        accountStatus: "active",
      })
      .returning();

    const logRow = await recordAuditLog(adminHandle.db, {
      category: "staff.role.assign",
      actorUserId: u!.id,
      targetUserId: u!.id,
      outcome: "success",
      meta: { roleKey: "moderator" },
    });

    const readRes = await apiPool.query(`SELECT id FROM app.audit_logs WHERE id = $1`, [logRow.id]);
    expect(readRes.rowCount).toBe(1);

    await apiPool.query(
      `INSERT INTO app.audit_logs (category, outcome, meta) VALUES ('staff.audit.read', 'success', '{}'::jsonb)`,
    );

    await expectInsufficientPrivilege(
      apiPool.query(`CREATE TABLE app.unauthorized_ddl_test (id int)`),
      "api CREATE TABLE",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`ALTER TABLE app.users ADD COLUMN unauthorized_col text`),
      "api ALTER TABLE",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.audit_logs SET outcome = 'failure' WHERE id = $1`, [logRow.id]),
      "api UPDATE audit_logs",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.audit_logs WHERE id = $1`, [logRow.id]),
      "api DELETE audit_logs",
    );
  });

  it("enforces strict table and column-level limits on retro_worker_runtime (no session token digests, identity PII, DOB mutation, or secrets)", async () => {
    const [u] = await adminHandle.db
      .insert(users)
      .values({
        username: "worker_scope_user",
        usernameNormalized: "worker_scope_user",
        displayName: "Worker Scope",
        accountStatus: "active",
      })
      .returning();

    await adminHandle.db.insert(userEmails).values({
      userId: u!.id,
      email: "worker.test@example.test",
      emailNormalized: "worker.test@example.test",
      isPrimary: true,
    });

    await adminHandle.db.insert(credentials).values({
      userId: u!.id,
      passwordHash: "!disabled:synthetic_dev_fixture_not_for_auth",
      passwordAlgo: "synthetic_disabled",
    });

    await adminHandle.db.insert(mfaFactors).values({
      userId: u!.id,
      method: "totp",
      secretEncrypted: "ciphertext_placeholder",
      keyVersion: "v1",
    });

    const now = new Date();
    await adminHandle.db.insert(sessions).values({
      userId: u!.id,
      tokenHash: hashTokenSha256("worker-cannot-read-this-token"),
      createdAt: now,
      lastSeenAt: now,
      idleExpiresAt: new Date(now.getTime() + 3600_000),
      absoluteExpiresAt: new Date(now.getTime() + 86400_000),
      ip: "203.0.113.10",
    });

    await adminHandle.db.insert(userAgeState).values({
      userId: u!.id,
      dateOfBirth: "2000-01-01",
      ageEligibility: "eligible_16_plus",
      ageBand: "adult",
      ageAssuranceStatus: "self_declared",
    });

    // Allowed: worker can query non-sensitive columns on sessions/users/outbox and insert security_events
    expect(
      (await workerPool.query(`SELECT id, idle_expires_at, revoked_at FROM app.sessions`)).rowCount,
    ).toBe(1);
    expect((await workerPool.query(`SELECT id, account_status FROM app.users`)).rowCount).toBe(1);
    await workerPool.query(
      `INSERT INTO app.security_events (category, outcome, meta) VALUES ('worker.job.checked', 'success', '{}'::jsonb)`,
    );
    await workerPool.query(
      `UPDATE app.user_age_state SET reconciled_at = NOW() WHERE user_id = $1`,
      [u!.id],
    );

    // Prohibited (REV1-03): worker CANNOT read session token digests, IPs, user PII, emails, credentials, MFA, or audit logs
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT token_hash FROM app.sessions`),
      "worker SELECT sessions.token_hash",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT ip FROM app.sessions`),
      "worker SELECT sessions.ip",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT username, display_name FROM app.users`),
      "worker SELECT users PII",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.user_emails`),
      "worker SELECT user_emails",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.credentials`),
      "worker SELECT credentials",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.mfa_factors`),
      "worker SELECT mfa_factors",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.mfa_recovery_codes`),
      "worker SELECT mfa_recovery_codes",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.audit_logs`),
      "worker SELECT audit_logs",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.security_events`),
      "worker SELECT security_events",
    );

    // Prohibited (REV1-03): worker CANNOT mutate date_of_birth or manual_age_lock or run DDL
    await expectInsufficientPrivilege(
      workerPool.query(
        `UPDATE app.user_age_state SET date_of_birth = '1990-01-01' WHERE user_id = $1`,
        [u!.id],
      ),
      "worker UPDATE user_age_state.date_of_birth",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`UPDATE app.user_age_state SET manual_age_lock = false WHERE user_id = $1`, [
        u!.id,
      ]),
      "worker UPDATE user_age_state.manual_age_lock",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`CREATE TABLE app.worker_ddl_forbidden (id int)`),
      "worker CREATE TABLE",
    );
    // Phase 6 least-privilege: worker MUST have ZERO access to private user drafts
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.post_drafts`),
      "worker SELECT post_drafts",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.blog_drafts`),
      "worker SELECT blog_drafts",
    );
    // Phase 9 least-privilege & append-only: worker CANNOT mutate/delete xp_ledger, CANNOT read private message_bodies/drafts
    await expectInsufficientPrivilege(
      workerPool.query(`UPDATE app.xp_ledger SET xp_delta = 9999`),
      "worker UPDATE xp_ledger",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`DELETE FROM app.xp_ledger`),
      "worker DELETE xp_ledger",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.message_bodies`),
      "worker SELECT message_bodies",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.message_drafts`),
      "worker SELECT message_drafts",
    );
    // API runtime also CANNOT mutate/delete append-only xp_ledger or progression_admin_actions
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.xp_ledger SET xp_delta = 9999`),
      "api UPDATE xp_ledger",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.xp_ledger`),
      "api DELETE xp_ledger",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.progression_admin_actions SET reason = 'tampered'`),
      "api UPDATE progression_admin_actions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.progression_admin_actions`),
      "api DELETE progression_admin_actions",
    );
    // Phase 9.5 least-privilege & append-only checks:
    // - retro_api_runtime CANNOT UPDATE or DELETE append-only app.theme_admin_actions
    // - retro_worker_runtime has ZERO access to user_appearance_preferences or theme_admin_actions
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.theme_admin_actions SET reason = 'tampered'`),
      "api UPDATE theme_admin_actions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.theme_admin_actions`),
      "api DELETE theme_admin_actions",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.user_appearance_preferences`),
      "worker SELECT user_appearance_preferences",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.theme_admin_actions`),
      "worker SELECT theme_admin_actions",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.user_appearance_preferences`),
      "ops SELECT user_appearance_preferences",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.theme_admin_actions`),
      "ops SELECT theme_admin_actions",
    );
  });

  it("restricts retro_ops_readonly to non-PII operational metadata and blocks audit/security/user/payload reads and all writes", async () => {
    const [u] = await adminHandle.db
      .insert(users)
      .values({
        username: "ops_hidden_user",
        usernameNormalized: "ops_hidden_user",
        displayName: "Ops Hidden",
        accountStatus: "active",
      })
      .returning();

    await recordSecurityEvent(adminHandle.db, {
      category: "auth.login.failed",
      userId: u!.id,
      outcome: "failure",
      ip: "203.0.113.55",
      meta: {},
    });
    await enqueueOutboxEvent(adminHandle.db, {
      eventType: "user.registered",
      payload: { userId: u!.id },
    });

    // Allowed: ops can read non-PII metadata and non-payload outbox status columns
    const outboxStatus = await opsPool.query(
      `SELECT id, event_type, status, attempt_count FROM app.outbox_events`,
    );
    expect(outboxStatus.rowCount).toBe(1);
    expect((await opsPool.query(`SELECT id, key FROM app.roles`)).rowCount).toBe(0);

    // Prohibited (REV1-03): ops CANNOT read audit_logs, security_events, users, credentials, sessions, DOB, or outbox payloads
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.audit_logs`),
      "ops SELECT audit_logs",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.security_events`),
      "ops SELECT security_events",
    );
    await expectInsufficientPrivilege(opsPool.query(`SELECT * FROM app.users`), "ops SELECT users");
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT payload FROM app.outbox_events`),
      "ops SELECT outbox_events.payload",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.credentials`),
      "ops SELECT credentials",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.sessions`),
      "ops SELECT sessions",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.user_age_state`),
      "ops SELECT user_age_state",
    );
    // Catalog contract: ops has SELECT only on platform_settings (no DML/TRUNCATE).
    // Independently of default_transaction_read_only (which yields 25006 first when on).
    const opsPlatformPriv = await adminHandle.pool.query<{
      ins: boolean;
      upd: boolean;
      del: boolean;
      trunc: boolean;
      sel: boolean;
    }>(
      `SELECT
         has_table_privilege('retro_ops_readonly', 'app.platform_settings', 'INSERT') AS ins,
         has_table_privilege('retro_ops_readonly', 'app.platform_settings', 'UPDATE') AS upd,
         has_table_privilege('retro_ops_readonly', 'app.platform_settings', 'DELETE') AS del,
         has_table_privilege('retro_ops_readonly', 'app.platform_settings', 'TRUNCATE') AS trunc,
         has_table_privilege('retro_ops_readonly', 'app.platform_settings', 'SELECT') AS sel`,
    );
    expect(opsPlatformPriv.rows[0]).toEqual({
      ins: false,
      upd: false,
      del: false,
      trunc: false,
      sel: true,
    });

    // Defense-in-depth: with role-default read-only left on, writes fail closed as 25006.
    try {
      await opsPool.query(
        `INSERT INTO app.platform_settings (key, value) VALUES ('x_ro', '{}'::jsonb)`,
      );
      expect.unreachable("Expected read-only denial for ops INSERT with GUC on");
    } catch (err) {
      expect(getPgErrorCode(err), "ops INSERT under default_transaction_read_only").toBe("25006");
    }

    // Privilege contract: after clearing the session GUC, writes still fail as 42501.
    await expectOpsWriteDeniedByPrivilege(
      opsPool,
      `INSERT INTO app.platform_settings (key, value) VALUES ('x', '{}'::jsonb)`,
      "ops INSERT platform_settings",
    );
    await expectOpsWriteDeniedByPrivilege(
      opsPool,
      `UPDATE app.platform_settings SET value = '{}'::jsonb WHERE false`,
      "ops UPDATE platform_settings",
    );
    await expectOpsWriteDeniedByPrivilege(
      opsPool,
      `DELETE FROM app.platform_settings WHERE false`,
      "ops DELETE platform_settings",
    );
    await expectOpsWriteDeniedByPrivilege(
      opsPool,
      `TRUNCATE app.platform_settings`,
      "ops TRUNCATE platform_settings",
    );

    // Phase 2 append-only boundary: NEITHER api NOR worker runtime roles may UPDATE or DELETE app.moderation_decisions
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.moderation_decisions SET verdict = 'allow'`),
      "api UPDATE moderation_decisions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.moderation_decisions`),
      "api DELETE moderation_decisions",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`UPDATE app.moderation_decisions SET verdict = 'allow'`),
      "worker UPDATE moderation_decisions",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`DELETE FROM app.moderation_decisions`),
      "worker DELETE moderation_decisions",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.moderation_decisions`),
      "ops SELECT moderation_decisions",
    );

    // Phase 7 least-privilege checks:
    // - retro_worker_runtime has ZERO grants on private forum_drafts
    // - forum_moderation_actions is append-only for retro_api_runtime (no UPDATE/DELETE)
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.forum_drafts`),
      "worker SELECT forum_drafts",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`DELETE FROM app.forum_drafts`),
      "worker DELETE forum_drafts",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.forum_moderation_actions SET reason = 'tampered'`),
      "api UPDATE forum_moderation_actions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.forum_moderation_actions`),
      "api DELETE forum_moderation_actions",
    );

    // Phase 8 least-privilege & append-only checks:
    // - retro_worker_runtime has ZERO grants on message_drafts, message_bodies, or conversations.subject_ciphertext
    // - retro_ops_readonly has ZERO grants on message_bodies, message_drafts, or realtime_outbox_events.payload_json
    // - messaging_admin_actions & community_moderation_actions are append-only for retro_api_runtime
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.message_drafts`),
      "worker SELECT message_drafts",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM app.message_bodies`),
      "worker SELECT message_bodies",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT subject_ciphertext FROM app.conversations`),
      "worker SELECT conversations.subject_ciphertext",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.message_bodies`),
      "ops SELECT message_bodies",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM app.message_drafts`),
      "ops SELECT message_drafts",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT payload_json FROM app.realtime_outbox_events`),
      "ops SELECT realtime_outbox_events.payload_json",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.messaging_admin_actions SET reason = 'tampered'`),
      "api UPDATE messaging_admin_actions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.messaging_admin_actions`),
      "api DELETE messaging_admin_actions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE app.community_moderation_actions SET reason = 'tampered'`),
      "api UPDATE community_moderation_actions",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM app.community_moderation_actions`),
      "api DELETE community_moderation_actions",
    );
  });

  it("removes stale grants cleanly on re-provisioning and fails safely if a managed role has unexpected elevated privileges", async () => {
    // Grant an extraneous stale privilege to retro_ops_readonly and verify re-provisioning revokes it
    await adminHandle.pool.query(
      `GRANT SELECT ON app.audit_logs TO "${DATABASE_ROLES.opsReadonly}"`,
    );
    expect((await opsPool.query(`SELECT id FROM app.audit_logs`)).rowCount).toBe(0);

    await provisionDatabaseRoles(testUrl, {
      rolePasswords: DISTINCT_TEST_PASSWORDS,
      allowSharedTestPassword: false,
      includeTestRunner: true,
    });

    await expectInsufficientPrivilege(
      opsPool.query(`SELECT id FROM app.audit_logs`),
      "ops SELECT audit_logs after stale grant cleanup",
    );

    // Temporarily elevate a managed role with CREATEROLE; provisionDatabaseRoles MUST fail closed
    await adminHandle.pool.query(`ALTER ROLE "${DATABASE_ROLES.opsReadonly}" CREATEROLE`);
    try {
      await expect(
        provisionDatabaseRoles(testUrl, {
          rolePasswords: DISTINCT_TEST_PASSWORDS,
          allowSharedTestPassword: false,
          includeTestRunner: true,
        }),
      ).rejects.toThrow(/unexpected elevated privileges/i);
    } finally {
      await adminHandle.pool.query(`ALTER ROLE "${DATABASE_ROLES.opsReadonly}" NOCREATEROLE`);
    }
  });
});
