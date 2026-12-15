/**
 * Local diagnostic: reproduce worker INSERT denials against canonical grants.
 * Disposable DB only. Does NOT touch hosted Supabase / Railway.
 *
 * Usage:
 *   APP_ENV=test pnpm exec tsx scripts/diag-worker-grant-mismatches.mts
 */
import pg from "../packages/db/node_modules/pg/lib/index.js";
import { DATABASE_ROLES, provisionDatabaseRoles } from "../packages/db/src/roles.ts";
import { applyMigrations } from "../packages/db/src/migrate.ts";
import { seedPhase9Progression } from "../packages/db/src/phase9-seed.ts";
import { createDb } from "../packages/db/src/client.ts";

const BOOTSTRAP_URL =
  process.env.DIAG_BOOTSTRAP_URL ??
  "postgresql://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev";
const TEST_ROLE = "retrosocial_test";
const TEST_PW = process.env.DIAG_TEST_PW ?? "local_test_only_change_me";
const DB = "retrosocial_test_worker_diag";
const WORKER_PW = "local_test_worker_diag_pw_only_1234";
const API_PW = "local_test_api_diag_pw_only_1234";
const OPS_PW = "local_test_ops_diag_pw_only_1234";
const MIG_PW = "local_test_mig_diag_pw_only_1234";
const RUNNER_PW = "local_test_runner_diag_pw_only_1234";

function redact(err: unknown): { code: string | null; message: string } {
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.code ?? e?.cause?.code ?? null;
  const raw = String(e?.message ?? e?.cause?.message ?? "unknown");
  const msg = raw.replace(/password=[^&\s]+/gi, "password=REDACTED").replace(/:[^:@/]+@/g, ":***@");
  return { code, message: msg.slice(0, 200) };
}

async function main() {
  process.env.APP_ENV = "test";

  const boot = new pg.Client({ connectionString: BOOTSTRAP_URL });
  await boot.connect();
  await boot
    .query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [DB],
    )
    .catch(() => undefined);
  await boot.query(`DROP DATABASE IF EXISTS ${DB}`);
  await boot.query(`CREATE DATABASE ${DB} OWNER ${TEST_ROLE}`);
  await boot.end();

  const testUrl = `postgresql://${TEST_ROLE}:${encodeURIComponent(TEST_PW)}@127.0.0.1:5433/${DB}`;
  process.env.TEST_DATABASE_URL = testUrl;

  await applyMigrations(testUrl, {
    verifyIdentity: {
      expectedDatabase: DB,
      allowedRolePattern: /^(?:retrosocial_test|retrosocial_ci|retro_test_runner|retro_migrator)$/,
      allowSuperuser: false,
    },
  });

  await provisionDatabaseRoles(testUrl, {
    rolePasswords: {
      migrator: MIG_PW,
      apiRuntime: API_PW,
      workerRuntime: WORKER_PW,
      opsReadonly: OPS_PW,
      testRunner: RUNNER_PW,
    },
    allowSharedTestPassword: false,
    includeTestRunner: true,
  });

  const workerCs = `postgresql://${DATABASE_ROLES.workerRuntime}:${encodeURIComponent(WORKER_PW)}@127.0.0.1:5433/${DB}`;
  const apiCs = `postgresql://${DATABASE_ROLES.apiRuntime}:${encodeURIComponent(API_PW)}@127.0.0.1:5433/${DB}`;

  const probes: Array<{
    label: string;
    role: "worker" | "api";
    sql: string;
    params?: unknown[];
  }> = [
    {
      label: "worker_insert_xp_rule_versions",
      role: "worker",
      sql: `insert into "app"."xp_rule_versions"
("version", "status", "is_active", "daily_repeatable_cap",
"approved_for_production", "change_reason", "created_by_user_id",
"approved_by_user_id", "created_at")
values ($1, $2, $3, $4, $5, $6, default, default, default)
on conflict do nothing`,
      params: [1, "active", true, 150, false, "phase9_provisional_v1_baseline"],
    },
    {
      label: "worker_insert_ops_structured_events",
      role: "worker",
      sql: `INSERT INTO app.ops_structured_events
        (severity, service, category, message, metadata_json, environment)
       VALUES ('info','worker','worker.heartbeat','Worker heartbeat.','{}'::jsonb,'staging')`,
    },
    {
      label: "worker_emit_worker_heartbeat",
      role: "worker",
      sql: `SELECT app.emit_worker_heartbeat($1::text, $2::text, $3::jsonb)`,
      params: ["local", "Worker heartbeat.", JSON.stringify({ probe: true })],
    },
    {
      label: "worker_select_ops_structured_events",
      role: "worker",
      sql: `SELECT 1 FROM app.ops_structured_events LIMIT 1`,
    },
    {
      label: "worker_select_xp_rule_versions",
      role: "worker",
      sql: `SELECT EXISTS (SELECT 1 FROM app.xp_rule_versions LIMIT 1) AS ok`,
    },
    {
      label: "worker_insert_xp_event_rules",
      role: "worker",
      sql: `INSERT INTO app.xp_event_rules
        (rule_version, rule_key, category, description, xp_amount, is_one_time, is_enabled)
       VALUES (1, 'diag_probe', 'onboarding', 'diag', 1, true, true)
       ON CONFLICT DO NOTHING`,
    },
    {
      label: "worker_insert_achievement_definitions",
      role: "worker",
      sql: `INSERT INTO app.achievement_definitions
        (slug, name, description, category, achievement_type, rarity_tier, xp_bonus, artwork_slug, criteria_json, status, sort_order)
       VALUES ('diag','d','d','social','one_time','common',0,'ach_diag','{}'::jsonb,'active',1)
       ON CONFLICT DO NOTHING`,
    },
    {
      label: "api_insert_xp_rule_versions",
      role: "api",
      sql: `insert into "app"."xp_rule_versions"
("version", "status", "is_active", "daily_repeatable_cap",
"approved_for_production", "change_reason")
values (1, 'active', true, 150, false, 'phase9_provisional_v1_baseline')
on conflict do nothing`,
    },
    {
      label: "api_insert_ops_structured_events",
      role: "api",
      sql: `INSERT INTO app.ops_structured_events
        (severity, service, category, message, metadata_json, environment)
       VALUES ('info','api','api.diag','diag','{}'::jsonb,'staging')`,
    },
  ];

  const results: Array<Record<string, unknown>> = [];

  for (const p of probes) {
    const cs = p.role === "worker" ? workerCs : apiCs;
    const c = new pg.Client({ connectionString: cs });
    await c.connect();
    try {
      await c.query(p.sql, p.params);
      results.push({ label: p.label, role: p.role, ok: true, code: null });
    } catch (err) {
      results.push({ label: p.label, role: p.role, ok: false, ...redact(err) });
    } finally {
      await c.end();
    }
  }

  const handle = createDb({
    connectionString: workerCs,
    applicationName: "diag-worker-seed",
    max: 2,
  });
  try {
    await seedPhase9Progression(handle.db);
    results.push({ label: "worker_seedPhase9Progression", role: "worker", ok: true, code: null });
  } catch (err) {
    results.push({
      label: "worker_seedPhase9Progression",
      role: "worker",
      ok: false,
      ...redact(err),
    });
  } finally {
    await handle.close();
  }

  const catalogClient = new pg.Client({ connectionString: testUrl });
  await catalogClient.connect();
  const tables = [
    "xp_rule_versions",
    "xp_event_rules",
    "progression_level_configs",
    "progression_rank_configs",
    "achievement_artwork_assets",
    "achievement_definitions",
    "feature_unlock_rules",
    "leaderboard_definitions",
    "ops_structured_events",
  ];
  const matrix = (
    await catalogClient.query(
      `
    SELECT t.tablename,
           has_table_privilege('retro_worker_runtime', format('app.%I', t.tablename), 'SELECT') AS w_sel,
           has_table_privilege('retro_worker_runtime', format('app.%I', t.tablename), 'INSERT') AS w_ins,
           has_table_privilege('retro_worker_runtime', format('app.%I', t.tablename), 'UPDATE') AS w_upd,
           has_table_privilege('retro_api_runtime', format('app.%I', t.tablename), 'INSERT') AS a_ins
    FROM unnest($1::text[]) AS t(tablename)
    ORDER BY 1`,
      [tables],
    )
  ).rows;
  await catalogClient.end();

  // cleanup disposable DB
  const boot2 = new pg.Client({ connectionString: BOOTSTRAP_URL });
  await boot2.connect();
  await boot2
    .query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [DB],
    )
    .catch(() => undefined);
  await boot2.query(`DROP DATABASE IF EXISTS ${DB}`);
  await boot2.end();

  console.log(
    JSON.stringify(
      {
        note: "Local reproduction only; passwords not printed; disposable DB dropped",
        privilege_matrix: matrix,
        probes: results,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(JSON.stringify({ fatal: redact(e) }));
  process.exit(1);
});
