import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { DATABASE_ROLES, provisionDatabaseRoles } from "./roles.js";
import {
  assessPhase9Baseline,
  initializePhase9Baseline,
  PHASE9_BASELINE_EXPECTATIONS,
} from "./phase9-baseline.js";
import { createDb, type DbHandle } from "./client.js";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "./test-utils.js";
import { buildRoleConnectionString } from "./roles.js";

const { Pool } = pg;

const DISTINCT_TEST_PASSWORDS = {
  migrator: "local_test_migrator_pw_only_1234",
  apiRuntime: "local_test_api_runtime_pw_only_1234",
  workerRuntime: "local_test_worker_pw_only_1234",
  opsReadonly: "local_test_ops_readonly_pw_1234",
  testRunner: "local_test_runner_pw_only_1234",
} as const;

describe("Phase 9 baseline init (restricted roles)", () => {
  let adminHandle: DbHandle;
  let testUrl: string;
  let apiPool: pg.Pool;
  let workerPool: pg.Pool;

  beforeAll(async () => {
    testUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(testUrl);
    await truncateAllAppTables(adminHandle);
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
    });
    workerPool = new Pool({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.workerRuntime,
        DISTINCT_TEST_PASSWORDS.workerRuntime,
      ),
      max: 2,
    });
  }, 180_000);

  afterAll(async () => {
    await Promise.all([apiPool?.end(), workerPool?.end()]);
    await adminHandle?.close();
  });

  it("detects missing baseline on a fresh migrated database", async () => {
    const assessment = await assessPhase9Baseline(adminHandle.pool);
    expect(assessment.complete).toBe(false);
    expect(assessment.missing).toContain("xp_rule_versions");
  });

  it("initializes baseline as API role and is idempotent without overwrite", async () => {
    const apiDb = createDb({
      connectionString: buildRoleConnectionString(
        testUrl,
        DATABASE_ROLES.apiRuntime,
        DISTINCT_TEST_PASSWORDS.apiRuntime,
      ),
      max: 2,
      applicationName: "phase9-baseline-api-init",
    });
    try {
      const first = await initializePhase9Baseline(apiDb.db, apiPool);
      expect(["initialized", "already_complete"]).toContain(first.status);
      expect(first.assessmentAfter.complete).toBe(true);
      expect(first.assessmentAfter.counts.eventRules).toBe(PHASE9_BASELINE_EXPECTATIONS.eventRules);
      expect(first.assessmentAfter.hasApprovedProductionRules).toBe(false);

      // Mark a sentinel customization that must survive re-init
      await apiPool.query(
        `UPDATE app.xp_event_rules SET description = 'customized_keep_me'
         WHERE rule_key = 'onboarding.email_verified' AND rule_version = 1`,
      );

      const second = await initializePhase9Baseline(apiDb.db, apiPool);
      expect(second.status).toBe("already_complete");

      const desc = await apiPool.query<{ description: string }>(
        `SELECT description FROM app.xp_event_rules WHERE description = 'customized_keep_me' LIMIT 1`,
      );
      expect(desc.rowCount).toBeGreaterThan(0);
    } finally {
      await apiDb.close();
    }
  }, 180_000);

  it("denies worker INSERT into configuration catalogues and table access to ops events", async () => {
    await expect(
      workerPool.query(
        `INSERT INTO app.xp_rule_versions (version, status, is_active, daily_repeatable_cap, approved_for_production, change_reason)
         VALUES (99, 'active', false, 1, false, 'worker_forbidden')`,
      ),
    ).rejects.toMatchObject({ code: "42501" });

    await expect(
      workerPool.query(`SELECT 1 FROM app.ops_structured_events LIMIT 1`),
    ).rejects.toMatchObject({ code: "42501" });

    await expect(
      workerPool.query(
        `INSERT INTO app.ops_structured_events (severity, service, category, message, metadata_json, environment)
         VALUES ('info','worker','worker.heartbeat','x','{}'::jsonb,'test')`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("allows worker EXECUTE of emit_worker_heartbeat only", async () => {
    await workerPool.query(
      `SELECT app.emit_worker_heartbeat('test', 'Worker heartbeat.', '{}'::jsonb)`,
    );
    // Worker still cannot read the row back.
    await expect(
      workerPool.query(
        `SELECT category FROM app.ops_structured_events WHERE category = 'worker.heartbeat' LIMIT 1`,
      ),
    ).rejects.toMatchObject({ code: "42501" });

    const asApi = await apiPool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app.ops_structured_events
       WHERE service = 'worker' AND category = 'worker.heartbeat'`,
    );
    expect(Number(asApi.rows[0]!.n)).toBeGreaterThan(0);
  });
});
