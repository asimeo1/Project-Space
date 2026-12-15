import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { HOSTED_MIGRATOR_ROLE_RE, parsePostgresUrl } from "./db-guard.js";
import { applyMigrations, MIGRATIONS_FOLDER } from "./migrate.js";
import { resetTestDatabase } from "./reset-test-db.js";
import { buildRoleConnectionString, DATABASE_ROLES } from "./roles.js";
import { requireDisposableTestDatabaseUrl } from "./test-utils.js";
import { buildPostgresPoolConfig } from "./tls.js";

const { Pool } = pg;

const MIGRATOR_TEST_PW = "RetroMigrator_TestOnly_Pass_2026!";

/**
 * Bootstrap a clean disposable DB with a restricted non-superuser `retro_migrator` role:
 * - NO SUPERUSER, NO CREATEDB, NO CREATEROLE, NOINHERIT
 * - Role-level default `search_path = app, pg_catalog` (matching Stage B hosted config)
 * - Pre-provisioned `app` and `drizzle` schemas owned by `retro_migrator` (no DB-wide CREATE)
 * - Temporary `USAGE, CREATE ON SCHEMA public` ONLY during the 0000 -> 0003 transition window
 */
async function bootstrapCleanForRestrictedMigrator(adminUrl: string): Promise<string> {
  const target = parsePostgresUrl(adminUrl);
  const dbIdent = `"${target.database}"`;
  const migrator = DATABASE_ROLES.migrator;
  const adminPool = new Pool(
    buildPostgresPoolConfig(adminUrl, { max: 1, applicationName: "retro-migrator-test-setup" }),
  );

  try {
    await adminPool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${migrator}') THEN
          CREATE ROLE "${migrator}" LOGIN NOINHERIT NOCREATEROLE PASSWORD '${MIGRATOR_TEST_PW}';
        ELSE
          ALTER ROLE "${migrator}" LOGIN NOINHERIT NOCREATEROLE PASSWORD '${MIGRATOR_TEST_PW}';
        END IF;
      END $$;
    `);

    // In PG 16/17, a non-superuser CREATEROLE receives ADMIN OPTION with SET FALSE on created roles.
    // Temporarily grant SET membership to drop/re-own pre-provisioned schemas, then immediately revoke it.
    await adminPool.query(`GRANT "${migrator}" TO CURRENT_USER WITH SET TRUE`);
    try {
      await adminPool.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await adminPool.query(`DROP SCHEMA IF EXISTS app CASCADE`);
      await adminPool.query(`DROP SCHEMA IF EXISTS public CASCADE`);
      await adminPool.query(`CREATE SCHEMA public`);
      await adminPool.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);

      // Ensure zero database-wide CREATE privilege; grant CONNECT only
      await adminPool.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM "${migrator}"`);
      await adminPool.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO "${migrator}"`);
      await adminPool.query(`ALTER ROLE "${migrator}" SET search_path = app, pg_catalog`);

      await adminPool.query(`CREATE SCHEMA app AUTHORIZATION "${migrator}"`);
      await adminPool.query(`REVOKE ALL ON SCHEMA app FROM PUBLIC`);
      await adminPool.query(`CREATE SCHEMA drizzle AUTHORIZATION "${migrator}"`);
      await adminPool.query(`REVOKE ALL ON SCHEMA drizzle FROM PUBLIC`);
    } finally {
      await adminPool.query(`REVOKE "${migrator}" FROM CURRENT_USER`);
    }

    // Temporary public privileges strictly for legacy 0000..0003 transition window
    await adminPool.query(`GRANT USAGE, CREATE ON SCHEMA public TO "${migrator}"`);

    return buildRoleConnectionString(adminUrl, migrator, MIGRATOR_TEST_PW);
  } finally {
    await adminPool.end();
  }
}

async function cleanupMigratorOwnedSchemas(adminUrl: string): Promise<void> {
  const migrator = DATABASE_ROLES.migrator;
  const adminPool = new Pool(
    buildPostgresPoolConfig(adminUrl, { max: 1, applicationName: "retro-migrator-test-cleanup" }),
  );
  try {
    await adminPool.query(`GRANT "${migrator}" TO CURRENT_USER WITH SET TRUE`);
    try {
      await adminPool.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await adminPool.query(`DROP SCHEMA IF EXISTS app CASCADE`);
    } finally {
      await adminPool.query(`REVOKE "${migrator}" FROM CURRENT_USER`);
    }
  } finally {
    await adminPool.end();
  }
}

async function revokeTemporaryPublicPrivileges(adminUrl: string): Promise<void> {
  const migrator = DATABASE_ROLES.migrator;
  const adminPool = new Pool(
    buildPostgresPoolConfig(adminUrl, { max: 1, applicationName: "retro-migrator-test-lockdown" }),
  );
  try {
    await adminPool.query(`REVOKE CREATE, USAGE ON SCHEMA public FROM "${migrator}"`);
  } finally {
    await adminPool.end();
  }
}

describe("Phase 1B-S Stage A Rev 1: restricted retro_migrator execution & deterministic search_path", () => {
  const testUrl = requireDisposableTestDatabaseUrl();

  afterAll(async () => {
    // Restore standard disposable test DB ownership so subsequent suites run cleanly
    await cleanupMigratorOwnedSchemas(testUrl);
    await resetTestDatabase(testUrl);
  });

  it("executes fresh 0000 -> 0003 install directly as restricted retro_migrator, revokes public privileges, and runs post-0003 migrations with zero public access", async () => {
    const migratorUrl = await bootstrapCleanForRestrictedMigrator(testUrl);

    // 1. Fresh install 0000 -> 0003 directly as restricted `retro_migrator` (whose role default search_path is `app, pg_catalog`)
    await applyMigrations(migratorUrl);

    // 2. Immediately revoke temporary public CREATE/USAGE after 0003 completes
    await revokeTemporaryPublicPrivileges(testUrl);

    // 3. Verify live schema state, ownership, privileges, and role attributes
    const verifyPool = new Pool(
      buildPostgresPoolConfig(migratorUrl, { max: 1, applicationName: "retro-migrator-verify" }),
    );
    try {
      const appTables = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'app'`,
      );
      expect(appTables.rows[0]?.n).toBe(229);

      const pubTables = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`,
      );
      expect(pubTables.rows[0]?.n).toBe(0);

      const migs = await verifyPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      );
      expect(migs.rows[0]?.n).toBe(32);

      const owners = await verifyPool.query<{ tableowner: string }>(
        `SELECT DISTINCT tableowner FROM pg_tables WHERE schemaname = 'app'`,
      );
      expect(owners.rows.map((r) => r.tableowner)).toEqual([DATABASE_ROLES.migrator]);

      const privs = await verifyPool.query<{
        pub_create: boolean;
        pub_usage: boolean;
        db_create: boolean;
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
      }>(
        `SELECT
           has_schema_privilege('${DATABASE_ROLES.migrator}', 'public', 'CREATE') AS pub_create,
           has_schema_privilege('${DATABASE_ROLES.migrator}', 'public', 'USAGE') AS pub_usage,
           has_database_privilege('${DATABASE_ROLES.migrator}', current_database(), 'CREATE') AS db_create,
           r.rolsuper,
           r.rolcreatedb,
           r.rolcreaterole
         FROM pg_roles r WHERE r.rolname = '${DATABASE_ROLES.migrator}'`,
      );
      expect(privs.rows[0]).toEqual({
        pub_create: false,
        pub_usage: false,
        db_create: false,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
      });
    } finally {
      await verifyPool.end();
    }

    // 4. Idempotent re-run AND synthetic post-0004 (0005) app-schema migration succeed as `retro_migrator` with ZERO public access
    await expect(applyMigrations(migratorUrl)).resolves.toBeUndefined();

    const tmpFutureDir = mkdtempSync(path.join(os.tmpdir(), "retro-0005-future-"));
    try {
      cpSync(MIGRATIONS_FOLDER, tmpFutureDir, { recursive: true });
      const journalPath = path.join(tmpFutureDir, "meta", "_journal.json");
      const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
        entries: Array<Record<string, unknown>>;
      };
      journal.entries.push({
        idx: journal.entries.length,
        version: "7",
        when: 1797200100000,
        tag: "0008_synthetic_app_only_check",
        breakpoints: true,
      });
      writeFileSync(journalPath, JSON.stringify(journal, null, 2));
      writeFileSync(
        path.join(tmpFutureDir, "0008_synthetic_app_only_check.sql"),
        `CREATE TABLE "app"."_phase1bs_future_mig_probe" ("id" uuid PRIMARY KEY);\n--> statement-breakpoint\nDROP TABLE "app"."_phase1bs_future_mig_probe";\n`,
      );

      await expect(
        applyMigrations(migratorUrl, { migrationsFolder: tmpFutureDir }),
      ).resolves.toBeUndefined();
    } finally {
      rmSync(tmpFutureDir, { recursive: true, force: true });
    }
  });

  it("upgrades cleanly from migration 0002 to 0003 directly as restricted retro_migrator preserving data", async () => {
    const migratorUrl = await bootstrapCleanForRestrictedMigrator(testUrl);
    const tmp0002Dir = mkdtempSync(path.join(os.tmpdir(), "retro-0002-only-"));

    try {
      mkdirSync(path.join(tmp0002Dir, "meta"), { recursive: true });
      for (const file of [
        "0000_famous_mongoose.sql",
        "0001_phase1b_rev1_hardening.sql",
        "0002_phase1b_rev2_hardening.sql",
      ]) {
        cpSync(path.join(MIGRATIONS_FOLDER, file), path.join(tmp0002Dir, file));
      }
      const journal = JSON.parse(
        readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8"),
      ) as { entries: unknown[] };
      journal.entries = journal.entries.slice(0, 3);
      writeFileSync(
        path.join(tmp0002Dir, "meta", "_journal.json"),
        JSON.stringify(journal, null, 2),
      );

      // Apply 0000 -> 0002 directly as restricted `retro_migrator`
      await applyMigrations(migratorUrl, { migrationsFolder: tmp0002Dir });

      // Seed a row in `public.users` at migration 0002
      const migPool = new Pool(
        buildPostgresPoolConfig(migratorUrl, { max: 1, applicationName: "retro-0002-seed" }),
      );
      let userId = "";
      try {
        const res = await migPool.query<{ id: string }>(
          `INSERT INTO public.users (username, username_normalized, display_name, account_status)
           VALUES ('migrator_0002_user', 'migrator_0002_user', 'Migrator 0002', 'active')
           RETURNING id`,
        );
        userId = res.rows[0]!.id;
      } finally {
        await migPool.end();
      }

      // Now upgrade 0002 -> 0003 directly as restricted `retro_migrator`
      await applyMigrations(migratorUrl);
      await revokeTemporaryPublicPrivileges(testUrl);

      const checkPool = new Pool(
        buildPostgresPoolConfig(migratorUrl, { max: 1, applicationName: "retro-0003-check" }),
      );
      try {
        const row = await checkPool.query<{ username: string }>(
          `SELECT username FROM app.users WHERE id = $1`,
          [userId],
        );
        expect(row.rows[0]?.username).toBe("migrator_0002_user");

        const pubCount = await checkPool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
        );
        expect(pubCount.rows[0]?.n).toBe(0);
      } finally {
        await checkPool.end();
      }
    } finally {
      rmSync(tmp0002Dir, { recursive: true, force: true });
    }
  });

  it("switches search_path to app, pg_catalog immediately after 0003 within a single fresh 0000->0005 batch (P1BS-R1-01)", async () => {
    const migratorUrl = await bootstrapCleanForRestrictedMigrator(testUrl);
    const target = parsePostgresUrl(testUrl);
    const tmpBatchDir = mkdtempSync(path.join(os.tmpdir(), "retro-0000-0005-batch-"));

    try {
      cpSync(MIGRATIONS_FOLDER, tmpBatchDir, { recursive: true });
      const journalPath = path.join(tmpBatchDir, "meta", "_journal.json");
      const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
        entries: Array<Record<string, unknown>>;
      };
      journal.entries.push({
        idx: journal.entries.length,
        version: "7",
        when: 1797300000000,
        tag: "0008_synthetic_unqualified_app_table",
        breakpoints: true,
      });
      writeFileSync(journalPath, JSON.stringify(journal, null, 2));
      // Unqualified CREATE TABLE MUST land in `app`, NOT `public`, even though 0000..0007 + 0008 run in ONE invocation
      writeFileSync(
        path.join(tmpBatchDir, "0008_synthetic_unqualified_app_table.sql"),
        `CREATE TABLE "_phase1bs_unqualified_0007_probe" (\n  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  "created_at" timestamptz NOT NULL DEFAULT now()\n);\n`,
      );

      await applyMigrations(migratorUrl, {
        migrationsFolder: tmpBatchDir,
        verifyIdentity: {
          expectedDatabase: target.database,
          allowedRolePattern: HOSTED_MIGRATOR_ROLE_RE,
          allowSuperuser: false,
          strictMigratorPrivileges: true,
        },
      });
      await revokeTemporaryPublicPrivileges(testUrl);

      const verifyPool = new Pool(
        buildPostgresPoolConfig(migratorUrl, { max: 1, applicationName: "retro-0007-batch-check" }),
      );
      try {
        const probeLoc = await verifyPool.query<{ schemaname: string; tableowner: string }>(
          `SELECT schemaname, tableowner FROM pg_tables WHERE tablename = '_phase1bs_unqualified_0007_probe'`,
        );
        expect(probeLoc.rows).toEqual([{ schemaname: "app", tableowner: DATABASE_ROLES.migrator }]);

        const pubTables = await verifyPool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`,
        );
        expect(pubTables.rows[0]?.n).toBe(0);

        const appTables = await verifyPool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'app'`,
        );
        expect(appTables.rows[0]?.n).toBe(230);

        const migCount = await verifyPool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
        );
        // Real journal migrations (0000–0031 = 32) plus one synthetic probe migration.
        expect(migCount.rows[0]?.n).toBe(33);
      } finally {
        await verifyPool.end();
      }
    } finally {
      rmSync(tmpBatchDir, { recursive: true, force: true });
    }
  });

  it("rejects wrong database identity, privileged admin roles, and runtime/ops roles BEFORE creating schemas or migration metadata (P1BS-R1-02)", async () => {
    const target = parsePostgresUrl(testUrl);
    const dbIdent = `"${target.database}"`;

    // Drop drizzle + app + public tables so we can prove ZERO metadata or schema creation occurs on rejection
    const adminPool = new Pool(
      buildPostgresPoolConfig(testUrl, { max: 1, applicationName: "retro-p1bs-r1-02-setup" }),
    );
    const apiPw = "RetroApi_NegTestOnly_Pass_2026!";
    const workerPw = "RetroWorker_NegTestOnly_Pass_2026!";
    const opsPw = "RetroOps_NegTestOnly_Pass_2026!";
    try {
      await cleanupMigratorOwnedSchemas(testUrl);
      await adminPool.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await adminPool.query(`DROP SCHEMA IF EXISTS app CASCADE`);
      await adminPool.query(`DROP SCHEMA IF EXISTS public CASCADE`);
      await adminPool.query(`CREATE SCHEMA public`);
      await adminPool.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);

      for (const [role, pw] of [
        [DATABASE_ROLES.migrator, MIGRATOR_TEST_PW],
        [DATABASE_ROLES.apiRuntime, apiPw],
        [DATABASE_ROLES.workerRuntime, workerPw],
        [DATABASE_ROLES.opsReadonly, opsPw],
      ] as const) {
        await adminPool.query(`
          DO $$
          BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
              CREATE ROLE "${role}" LOGIN NOINHERIT NOCREATEROLE PASSWORD '${pw}';
            ELSE
              ALTER ROLE "${role}" LOGIN NOINHERIT NOCREATEROLE PASSWORD '${pw}';
            END IF;
          END $$;
        `);
        await adminPool.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM "${role}"`);
        await adminPool.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO "${role}"`);
      }
    } finally {
      await adminPool.end();
    }

    const migratorUrl = buildRoleConnectionString(
      testUrl,
      DATABASE_ROLES.migrator,
      MIGRATOR_TEST_PW,
    );
    const apiUrl = buildRoleConnectionString(testUrl, DATABASE_ROLES.apiRuntime, apiPw);
    const workerUrl = buildRoleConnectionString(testUrl, DATABASE_ROLES.workerRuntime, workerPw);
    const opsUrl = buildRoleConnectionString(testUrl, DATABASE_ROLES.opsReadonly, opsPw);

    // 1. Incorrect expected database identity rejected before any DDL
    await expect(
      applyMigrations(migratorUrl, {
        verifyIdentity: {
          expectedDatabase: "wrong_database_identity",
          allowedRolePattern: HOSTED_MIGRATOR_ROLE_RE,
          allowSuperuser: false,
          strictMigratorPrivileges: true,
        },
      }),
    ).rejects.toThrow(/identity mismatch/i);

    // 2. Privileged administrator connection (`retrosocial_test` has CREATEROLE + DB owner/CREATE, simulating postgres)
    await expect(
      applyMigrations(testUrl, {
        verifyIdentity: {
          expectedDatabase: target.database,
          allowedRolePattern: HOSTED_MIGRATOR_ROLE_RE,
          allowSuperuser: false,
          strictMigratorPrivileges: true,
        },
      }),
    ).rejects.toThrow(/not authorized/i);

    // Even if allowedRolePattern matched the admin role name, strictMigratorPrivileges rejects CREATEROLE + DB CREATE
    await expect(
      applyMigrations(testUrl, {
        verifyIdentity: {
          expectedDatabase: target.database,
          allowedRolePattern: new RegExp(`^${target.username}$`),
          allowSuperuser: false,
          strictMigratorPrivileges: true,
        },
      }),
    ).rejects.toThrow(/prohibited privileges.*CREATEROLE.*CREATE ON DATABASE/i);

    // 3. API runtime, worker runtime, and operational read-only roles rejected (even with permissive regex)
    for (const [label, roleUrl] of [
      ["retro_api_runtime", apiUrl],
      ["retro_worker_runtime", workerUrl],
      ["retro_ops_readonly", opsUrl],
    ] as const) {
      await expect(
        applyMigrations(roleUrl, {
          verifyIdentity: {
            expectedDatabase: target.database,
            allowedRolePattern: HOSTED_MIGRATOR_ROLE_RE,
            allowSuperuser: false,
            strictMigratorPrivileges: true,
          },
        }),
        `Role pattern check should reject ${label}`,
      ).rejects.toThrow(/not authorized/i);

      await expect(
        applyMigrations(roleUrl, {
          verifyIdentity: {
            expectedDatabase: target.database,
            allowedRolePattern: /.+/,
            allowSuperuser: false,
            strictMigratorPrivileges: true,
          },
        }),
        `Prohibited hosted role list should reject ${label}`,
      ).rejects.toThrow(/prohibited PostgreSQL role/i);
    }

    // Prove ZERO schemas (`drizzle`, `app`) or tables were created by any rejected attempt
    const inspectPool = new Pool(
      buildPostgresPoolConfig(testUrl, { max: 1, applicationName: "retro-p1bs-r1-02-assert" }),
    );
    try {
      const schemas = await inspectPool.query<{ schema_name: string }>(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('drizzle', 'app')`,
      );
      expect(schemas.rows).toEqual([]);

      const tables = await inspectPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname IN ('public', 'app', 'drizzle')`,
      );
      expect(tables.rows[0]?.n).toBe(0);
    } finally {
      await inspectPool.end();
    }
  });

  it("upgrades cleanly from the hosted v0.1.0-foundation baseline (0000-0003) to 0008 under restricted retro_migrator with zero public privileges", async () => {
    const migratorUrl = await bootstrapCleanForRestrictedMigrator(testUrl);

    // 1. Apply strictly the hosted foundation baseline (`0000`–`0003`, 26 app tables)
    const tmpBaselineDir = mkdtempSync(path.join(os.tmpdir(), "retro-hosted-baseline-0003-"));
    try {
      cpSync(MIGRATIONS_FOLDER, tmpBaselineDir, { recursive: true });
      const journalPath = path.join(tmpBaselineDir, "meta", "_journal.json");
      const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
        entries: Array<{ idx: number; tag: string }>;
      };
      journal.entries = journal.entries.filter((e) => e.idx <= 3);
      writeFileSync(journalPath, JSON.stringify(journal, null, 2));

      await applyMigrations(migratorUrl, { migrationsFolder: tmpBaselineDir });
    } finally {
      rmSync(tmpBaselineDir, { recursive: true, force: true });
    }

    // 2. Lock down `public` exactly as hosted Supabase Stage B.3 leaves it post-0003
    await revokeTemporaryPublicPrivileges(testUrl);

    // 3. Verify hosted baseline state (`26` app tables, `4` migrations, `0` public tables)
    const checkPool = new Pool(
      buildPostgresPoolConfig(migratorUrl, { max: 1, applicationName: "retro-upgrade-check" }),
    );
    try {
      const baseTables = await checkPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'app'`,
      );
      const baseMigs = await checkPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      );
      expect(baseTables.rows[0]?.n).toBe(26);
      expect(baseMigs.rows[0]?.n).toBe(4);

      // 4. Execute forward upgrade (`0004`–`0008`) as restricted `retro_migrator` with ZERO public schema access
      await applyMigrations(migratorUrl);

      const finalTables = await checkPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'app'`,
      );
      const finalPubTables = await checkPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`,
      );
      const finalMigs = await checkPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      );
      expect(finalTables.rows[0]?.n).toBe(229);
      expect(finalPubTables.rows[0]?.n).toBe(0);
      expect(finalMigs.rows[0]?.n).toBe(32);
    } finally {
      await checkPool.end();
    }
  });
});
