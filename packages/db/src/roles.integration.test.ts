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
import { users } from "./schema/users.js";
import { credentials } from "./schema/credentials.js";
import { mfaFactors } from "./schema/mfa.js";
import { recordAuditLog } from "./events.js";

const { Pool } = pg;

const LOCAL_TEST_ROLE_PASSWORD = "local_test_role_password_only_123";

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

describe("P1B-07 PostgreSQL privilege separation", () => {
  let adminHandle: DbHandle;
  let testUrl: string;
  let apiPool: pg.Pool;
  let workerPool: pg.Pool;
  let opsPool: pg.Pool;

  beforeAll(async () => {
    testUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(testUrl);

    await provisionDatabaseRoles(testUrl, {
      rolePassword: LOCAL_TEST_ROLE_PASSWORD,
      includeTestRunner: true,
    });

    apiPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.apiRuntime,
        LOCAL_TEST_ROLE_PASSWORD,
      ),
      max: 2,
      application_name: "retro-social-test-api-role",
    });

    workerPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.workerRuntime,
        LOCAL_TEST_ROLE_PASSWORD,
      ),
      max: 2,
      application_name: "retro-social-test-worker-role",
    });

    opsPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.opsReadonly,
        LOCAL_TEST_ROLE_PASSWORD,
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

  it("ensures no managed application role has superuser, createdb, createrole, or bypassrls", async () => {
    const attrs = await inspectRoleAttributes(testUrl);
    expect(attrs.length).toBeGreaterThanOrEqual(4);
    for (const role of attrs) {
      expect(role.rolsuper).toBe(false);
      expect(role.rolcreatedb).toBe(false);
      expect(role.rolcreaterole).toBe(false);
      expect(role.rolbypassrls).toBe(false);
    }
  });

  it("revokes CREATE privilege on schema public from PUBLIC", async () => {
    const res = await adminHandle.pool.query<{ can_create: boolean }>(
      `SELECT has_schema_privilege('public', 'public', 'CREATE') AS can_create`,
    );
    expect(res.rows[0]?.can_create).toBe(false);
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

    // Allowed: API runtime can SELECT and INSERT into audit_logs
    const readRes = await apiPool.query(`SELECT id FROM public.audit_logs WHERE id = $1`, [
      logRow.id,
    ]);
    expect(readRes.rowCount).toBe(1);

    await apiPool.query(
      `INSERT INTO public.audit_logs (category, outcome, meta) VALUES ('staff.audit.read', 'success', '{}'::jsonb)`,
    );

    // Prohibited: API runtime cannot run DDL (CREATE TABLE / ALTER TABLE)
    await expectInsufficientPrivilege(
      apiPool.query(`CREATE TABLE public.unauthorized_ddl_test (id int)`),
      "api CREATE TABLE",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`ALTER TABLE public.users ADD COLUMN unauthorized_col text`),
      "api ALTER TABLE",
    );

    // Prohibited: API runtime cannot UPDATE or DELETE privileged audit_logs
    await expectInsufficientPrivilege(
      apiPool.query(`UPDATE public.audit_logs SET outcome = 'failure' WHERE id = $1`, [logRow.id]),
      "api UPDATE audit_logs",
    );
    await expectInsufficientPrivilege(
      apiPool.query(`DELETE FROM public.audit_logs WHERE id = $1`, [logRow.id]),
      "api DELETE audit_logs",
    );
  });

  it("blocks retro_worker_runtime from reading credentials, MFA secrets, or audit_logs and from DDL", async () => {
    const [u] = await adminHandle.db
      .insert(users)
      .values({
        username: "worker_scope_user",
        usernameNormalized: "worker_scope_user",
        displayName: "Worker Scope",
        accountStatus: "active",
      })
      .returning();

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

    // Allowed: worker can query outbox_events and insert security_events
    const outboxRes = await workerPool.query(`SELECT id FROM public.outbox_events LIMIT 1`);
    expect(outboxRes.rowCount).toBe(0);

    await workerPool.query(
      `INSERT INTO public.security_events (category, outcome, meta) VALUES ('worker.job.checked', 'success', '{}'::jsonb)`,
    );

    // Prohibited: worker has ZERO access to credentials, mfa_factors, mfa_recovery_codes, audit_logs
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM public.credentials`),
      "worker SELECT credentials",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM public.mfa_factors`),
      "worker SELECT mfa_factors",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM public.mfa_recovery_codes`),
      "worker SELECT mfa_recovery_codes",
    );
    await expectInsufficientPrivilege(
      workerPool.query(`SELECT * FROM public.audit_logs`),
      "worker SELECT audit_logs",
    );

    // Prohibited: worker cannot run DDL
    await expectInsufficientPrivilege(
      workerPool.query(`CREATE TABLE public.worker_ddl_forbidden (id int)`),
      "worker CREATE TABLE",
    );
  });

  it("restricts retro_ops_readonly to non-secret read-only access and blocks all writes/secret reads", async () => {
    // Allowed: ops can read audit_logs
    const auditRes = await opsPool.query(`SELECT id FROM public.audit_logs LIMIT 1`);
    expect(auditRes.rowCount).toBe(0);

    // Prohibited: ops cannot read credentials, sessions, or user_age_state (DOB)
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM public.credentials`),
      "ops SELECT credentials",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM public.sessions`),
      "ops SELECT sessions",
    );
    await expectInsufficientPrivilege(
      opsPool.query(`SELECT * FROM public.user_age_state`),
      "ops SELECT user_age_state",
    );

    // Prohibited: ops cannot write to audit_logs
    await expectInsufficientPrivilege(
      opsPool.query(
        `INSERT INTO public.audit_logs (category, outcome, meta) VALUES ('ops.write.attempt', 'denied', '{}'::jsonb)`,
      ),
      "ops INSERT audit_logs",
    );
  });
});
