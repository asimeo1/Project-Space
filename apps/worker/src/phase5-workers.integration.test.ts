import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedPhase5Catalogue } from "@retro-social/db";
import { createDb, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { PopularityMetricsWorker, SecurityRevocationWorker } from "./phase5-workers.js";

describe("Phase 5 Worker Processors (PopularityMetricsWorker & SecurityRevocationWorker)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(adminUrl);
    const rolePassword = "phase5_worker_test_password_2026";
    await provisionDatabaseRoles(adminUrl, { rolePassword });
    const workerUrl = buildRoleConnectionString(
      adminUrl,
      DATABASE_ROLES.workerRuntime,
      rolePassword,
    );
    workerDb = createDb({ connectionString: workerUrl, max: 4 });
  }, 60_000);

  afterAll(async () => {
    if (workerDb) await workerDb.close();
    if (adminDb) await adminDb.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPhase5Catalogue(adminDb.pool);
  });

  it("recomputes anti-gaming popularity scores under retro_worker_runtime least-privilege grants", async () => {
    const popWorker = new PopularityMetricsWorker(workerDb);
    const res = await popWorker.processBatch(new Date());
    expect(res.updatedLayouts).toBe(12);

    const check = await adminDb.pool.query<{ popularity_score: number }>(
      `SELECT popularity_score FROM app.community_layouts WHERE layout_kind = 'official' LIMIT 1`,
    );
    expect(check.rows[0]!.popularity_score).toBeGreaterThan(0);
  });

  it("processes pending security_revocations rows under retro_worker_runtime", async () => {
    // Seed a dummy user + pending policy revocation row
    const userRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.users (username, username_normalized, display_name, account_status)
       VALUES ('revworker', 'revworker', 'Rev Worker', 'active')
       RETURNING id`,
    );
    const userId = userRes.rows[0]!.id;

    await adminDb.pool.query(
      `INSERT INTO app.security_revocations (scope, target_id, reason, actor_user_id)
       VALUES ('security_policy', '2026-01-legacy', 'Test batch policy revocation', $1::uuid)`,
      [userId],
    );

    const revWorker = new SecurityRevocationWorker(workerDb);
    const res = await revWorker.processBatch(new Date());
    expect(res.processedRevocations).toBe(1);

    const check = await adminDb.pool.query<{ processed_at: string | null }>(
      `SELECT processed_at FROM app.security_revocations WHERE target_id = '2026-01-legacy'`,
    );
    expect(check.rows[0]!.processed_at).not.toBeNull();
  });
});
