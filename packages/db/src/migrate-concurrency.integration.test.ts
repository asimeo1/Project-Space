import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";
import {
  applyMigrations,
  MIGRATION_ADVISORY_LOCK_KEY_1,
  MIGRATION_ADVISORY_LOCK_KEY_2,
  MigrationLockTimeoutError,
} from "./migrate.js";
import { resetTestDatabase } from "./reset-test-db.js";
import { requireDisposableTestDatabaseUrl } from "./test-utils.js";

const { Pool } = pg;

describe("P1B-03 PostgreSQL migration concurrency control and failure recovery", () => {
  it("coordinates concurrent migration runners against a clean disposable DB without races", async () => {
    const testUrl = requireDisposableTestDatabaseUrl();

    // Start from completely empty schemas
    const setupPool = new Pool({ connectionString: testUrl, max: 1 });
    try {
      await setupPool.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await setupPool.query(`DROP SCHEMA IF EXISTS app CASCADE`);
      await setupPool.query(`DROP SCHEMA IF EXISTS public CASCADE`);
      await setupPool.query(`CREATE SCHEMA public`);
      await setupPool.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    } finally {
      await setupPool.end();
    }

    // Launch 5 concurrent migration runners racing simultaneously
    await Promise.all(
      Array.from({ length: 5 }, () => applyMigrations(testUrl, { lockTimeoutMs: 30_000 })),
    );

    const verifyPool = new Pool({ connectionString: testUrl, max: 1 });
    try {
      const tables = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'app' AND table_type = 'BASE TABLE'`,
      );
      expect(tables.rows[0]?.n).toBe(26);

      const migs = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      );
      expect(migs.rows[0]?.n).toBe(4);
    } finally {
      await verifyPool.end();
    }
  });

  it("fails cleanly with MigrationLockTimeoutError when another session holds the advisory lock", async () => {
    const testUrl = requireDisposableTestDatabaseUrl();
    const blockerPool = new Pool({ connectionString: testUrl, max: 1 });
    const blockerClient = await blockerPool.connect();

    try {
      const lockRes = await blockerClient.query<{ acquired: boolean }>(
        `SELECT pg_try_advisory_lock($1::int, $2::int) AS acquired`,
        [MIGRATION_ADVISORY_LOCK_KEY_1, MIGRATION_ADVISORY_LOCK_KEY_2],
      );
      expect(lockRes.rows[0]?.acquired).toBe(true);

      await expect(
        applyMigrations(testUrl, { lockTimeoutMs: 250, pollIntervalMs: 50 }),
      ).rejects.toBeInstanceOf(MigrationLockTimeoutError);
    } finally {
      await blockerClient.query(`SELECT pg_advisory_unlock($1::int, $2::int)`, [
        MIGRATION_ADVISORY_LOCK_KEY_1,
        MIGRATION_ADVISORY_LOCK_KEY_2,
      ]);
      blockerClient.release();
      await blockerPool.end();
    }
  });

  it("releases the advisory lock cleanly after a migration failure so subsequent runners succeed", async () => {
    const testUrl = requireDisposableTestDatabaseUrl();
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "retro-bad-mig-"));
    try {
      mkdirSync(path.join(tmpDir, "meta"), { recursive: true });
      writeFileSync(
        path.join(tmpDir, "meta", "_journal.json"),
        JSON.stringify({
          version: "7",
          dialect: "postgresql",
          entries: [
            {
              idx: 0,
              version: "7",
              when: Date.now() + 99_999_999,
              tag: "9999_intentionally_broken",
              breakpoints: true,
            },
          ],
        }),
      );
      writeFileSync(
        path.join(tmpDir, "9999_intentionally_broken.sql"),
        `THIS IS INVALID SQL TO FORCE MIGRATION FAILURE;`,
      );

      await expect(
        applyMigrations(testUrl, { migrationsFolder: tmpDir, lockTimeoutMs: 2_000 }),
      ).rejects.toThrow();

      // Lock MUST be released now: an immediate real migration succeeds without timeout
      await expect(applyMigrations(testUrl, { lockTimeoutMs: 500 })).resolves.toBeUndefined();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("coordinates concurrent resetTestDatabase and applyMigrations without races or deadlocks (REV1-04)", async () => {
    const testUrl = requireDisposableTestDatabaseUrl();

    // Race two resets and three migrations simultaneously under the shared advisory lock
    await Promise.all([
      resetTestDatabase(testUrl, process.env, { lockTimeoutMs: 30_000 }),
      applyMigrations(testUrl, { lockTimeoutMs: 30_000 }),
      resetTestDatabase(testUrl, process.env, { lockTimeoutMs: 30_000 }),
      applyMigrations(testUrl, { lockTimeoutMs: 30_000 }),
      applyMigrations(testUrl, { lockTimeoutMs: 30_000 }),
    ]);

    const verifyPool = new Pool({ connectionString: testUrl, max: 1 });
    try {
      const tables = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'app' AND table_type = 'BASE TABLE'`,
      );
      expect(tables.rows[0]?.n).toBe(26);

      const migs = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      );
      expect(migs.rows[0]?.n).toBe(4);
    } finally {
      await verifyPool.end();
    }

    // Verify resetTestDatabase also respects lock contention cleanly with MigrationLockTimeoutError
    const blockerPool = new Pool({ connectionString: testUrl, max: 1 });
    const blockerClient = await blockerPool.connect();
    try {
      await blockerClient.query(`SELECT pg_try_advisory_lock($1::int, $2::int)`, [
        MIGRATION_ADVISORY_LOCK_KEY_1,
        MIGRATION_ADVISORY_LOCK_KEY_2,
      ]);
      await expect(
        resetTestDatabase(testUrl, process.env, { lockTimeoutMs: 250, pollIntervalMs: 50 }),
      ).rejects.toBeInstanceOf(MigrationLockTimeoutError);
    } finally {
      await blockerClient.query(`SELECT pg_advisory_unlock($1::int, $2::int)`, [
        MIGRATION_ADVISORY_LOCK_KEY_1,
        MIGRATION_ADVISORY_LOCK_KEY_2,
      ]);
      blockerClient.release();
      await blockerPool.end();
    }
  });
});
