import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { createDb } from "./client.js";
import { applyMigrations, MIGRATIONS_FOLDER } from "./migrate.js";
import { resetTestDatabase } from "./reset-test-db.js";
import { requireDisposableTestDatabaseUrl, truncateAllAppTables } from "./test-utils.js";
import { users } from "./schema/users.js";

const { Pool } = pg;

describe("P1B-01 & P1B-02 disposable database reset, rebuild, and 0000->0001 upgrade consistency", () => {
  it("resets both public and drizzle schemas, removes synthetic data, preserves all 26 tables/constraints/indexes, removes PUBLIC grant, and allows safe re-migration", async () => {
    const testUrl = requireDisposableTestDatabaseUrl();

    // 1. Ensure fresh migrated state and insert synthetic data
    await applyMigrations(testUrl);
    const beforeHandle = createDb({ connectionString: testUrl, max: 2 });
    try {
      await truncateAllAppTables(beforeHandle);
      await beforeHandle.db.insert(users).values({
        username: "pre_reset_synthetic",
        usernameNormalized: "pre_reset_synthetic",
        displayName: "Pre Reset",
        accountStatus: "active",
      });
      const countBefore = await beforeHandle.db.select().from(users);
      expect(countBefore).toHaveLength(1);
    } finally {
      await beforeHandle.close();
    }

    // 2. Perform approved reset & rebuild
    await resetTestDatabase(testUrl);

    // 3. Verify clean rebuilt state
    const afterHandle = createDb({ connectionString: testUrl, max: 2 });
    try {
      // Previous synthetic data is gone
      const usersAfter = await afterHandle.db.select().from(users);
      expect(usersAfter).toHaveLength(0);

      // All 28 application tables recreated in dedicated `app` schema (0 in `public`)
      const tablesRes = await afterHandle.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'app' AND table_type = 'BASE TABLE'`,
      );
      expect(tablesRes.rows[0]?.n).toBe(69);

      const publicTablesRes = await afterHandle.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      );
      expect(publicTablesRes.rows[0]?.n).toBe(0);

      // Drizzle migration metadata is consistent (0000, 0001, 0002, 0003, and 0004 applied)
      const migRes = await afterHandle.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      );
      expect(migRes.rows[0]?.n).toBe(14);

      // Key constraints and indexes remain present (including Revision 2 REV1-01/REV1-05 and 0004 session checks)
      const chkRes = await afterHandle.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_constraint WHERE conname IN (
          'user_age_state_consistency_chk',
          'user_age_state_restrictions_policy_chk',
          'user_age_state_verified_assurance_fk',
          'account_tokens_email_binding_chk',
          'sessions_expiry_order_chk',
          'sessions_scope_chk',
          'sessions_reauth_chk',
          'sessions_device_summary_chk',
          'sessions_country_approx_chk',
          'outbox_events_lifecycle_chk',
          'audit_logs_source_context_chk'
        )`,
      );
      expect(chkRes.rows[0]?.n).toBe(11);

      const idxRes = await afterHandle.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'app' AND indexname IN ('user_emails_one_primary_per_user_uidx', 'sessions_user_active_created_idx')`,
      );
      expect(idxRes.rows[0]?.n).toBe(2);

      // PUBLIC no longer has CREATE privilege on schema public or schema app
      const publicPriv = await afterHandle.pool.query<{
        pub_create: boolean;
        app_create: boolean;
        app_usage: boolean;
      }>(
        `SELECT
           has_schema_privilege('public', 'public', 'CREATE') AS pub_create,
           has_schema_privilege('public', 'app', 'CREATE') AS app_create,
           has_schema_privilege('public', 'app', 'USAGE') AS app_usage`,
      );
      expect(publicPriv.rows[0]?.pub_create).toBe(false);
      expect(publicPriv.rows[0]?.app_create).toBe(false);
      expect(publicPriv.rows[0]?.app_usage).toBe(false);

      // Truncation guard refuses non-test environment independently
      await expect(
        truncateAllAppTables(afterHandle, { APP_ENV: "production", TEST_DATABASE_URL: testUrl }),
      ).rejects.toThrow(/APP_ENV/);
    } finally {
      await afterHandle.close();
    }

    // 4. Re-applying migrations after reset is idempotent
    await applyMigrations(testUrl);
  });

  it("upgrades an existing 0000 database containing legacy seeded rows cleanly to 0001", async () => {
    const testUrl = requireDisposableTestDatabaseUrl();
    const tmpMigDir = mkdtempSync(path.join(os.tmpdir(), "retro-0000-only-"));

    try {
      mkdirSync(path.join(tmpMigDir, "meta"), { recursive: true });
      cpSync(
        path.join(MIGRATIONS_FOLDER, "0000_famous_mongoose.sql"),
        path.join(tmpMigDir, "0000_famous_mongoose.sql"),
      );
      const journal = JSON.parse(
        readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8"),
      ) as { entries: unknown[] };
      journal.entries = [journal.entries[0]];
      writeFileSync(
        path.join(tmpMigDir, "meta", "_journal.json"),
        JSON.stringify(journal, null, 2),
      );

      // Start empty and apply ONLY 0000_famous_mongoose.sql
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

      await applyMigrations(testUrl, { migrationsFolder: tmpMigDir });

      // Insert legacy Phase 1B v0 rows (`age_restrictions = '{}'`, old synthetic hash)
      const legacyPool = new Pool({ connectionString: testUrl, max: 1 });
      let uid = "";
      try {
        const u = await legacyPool.query<{ id: string }>(
          `INSERT INTO users (username, username_normalized, display_name, account_status)
           VALUES ('legacy_v0', 'legacy_v0', 'Legacy V0', 'active') RETURNING id`,
        );
        uid = u.rows[0]!.id;
        await legacyPool.query(
          `INSERT INTO user_age_state (user_id, date_of_birth, age_eligibility, age_band, age_restrictions)
           VALUES ($1, '1990-01-01', 'eligible_16_plus', 'adult', '{}'::jsonb)`,
          [uid],
        );
        await legacyPool.query(
          `INSERT INTO credentials (user_id, password_hash, password_algo)
           VALUES ($1, '$argon2id$v=19$m=65536,t=3,p=1$c3lbnRoZXRpY19zYWx0$c3lbnRoZXRpY19oYXNoX3ZhbHVlX29ubHk', 'argon2id')`,
          [uid],
        );
      } finally {
        await legacyPool.end();
      }

      // Now upgrade forward through 0001 -> 0002 -> 0003 (`app` schema)
      await applyMigrations(testUrl);

      const verifyPool = new Pool({ connectionString: testUrl, max: 1 });
      try {
        const ageRes = await verifyPool.query<{ age_restrictions: Record<string, boolean> }>(
          `SELECT age_restrictions FROM app.user_age_state WHERE user_id = $1`,
          [uid],
        );
        expect(ageRes.rows[0]?.age_restrictions.allowAdultCapabilities).toBe(false);

        const credRes = await verifyPool.query<{ password_algo: string; password_hash: string }>(
          `SELECT password_algo, password_hash FROM app.credentials WHERE user_id = $1`,
          [uid],
        );
        expect(credRes.rows[0]?.password_algo).toBe("synthetic_disabled");
        expect(credRes.rows[0]?.password_hash).toMatch(/^!disabled:/);

        const publicLeft = await verifyPool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
        );
        expect(publicLeft.rows[0]?.n).toBe(0);
      } finally {
        await verifyPool.end();
      }
    } finally {
      rmSync(tmpMigDir, { recursive: true, force: true });
    }
  });
});
