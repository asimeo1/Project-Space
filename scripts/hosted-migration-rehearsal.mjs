#!/usr/bin/env node
/**
 * Hosted Supabase logical backup → isolated local PG 17.12 restore → migration rehearsal.
 *
 * Stage A: prepare only — NEVER connects to hosted Supabase.
 * Stage B: HOSTED_LOGICAL_BACKUP_APPROVED=1 + --execute — read-only dump, local restore/migrate.
 *
 * Secrets: ~/.config/project-space/hosted-backup-rehearsal.env (never printed).
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE_FILE = path.join(REPO_ROOT, "docker-compose.hosted-restore-rehearsal.yml");
const COMPOSE_PROJECT = "project_space_hosted_restore_rehearsal";
const SERVICE = "postgres_hosted_restore_rehearsal";
const CONFIG_DIR = path.join(homedir(), ".config", "project-space");
const ENV_FILE = path.join(CONFIG_DIR, "hosted-backup-rehearsal.env");
const CA_FILE = path.join(CONFIG_DIR, "supabase-prod-ca.crt");
const ARTIFACT_DIR = path.join(CONFIG_DIR, "hosted-backup-rehearsal");
const LOCAL_PORT = "55417";
const LOCAL_ADMIN_USER = "rehearsal_restore_admin";
const LOCAL_ADMIN_PASSWORD = "local_hosted_restore_rehearsal_only_change_me";
const DB_NAME = "retrosocial_test_hosted_rehearsal";
const PROJECT_REF = "tiwkuxgetostpherkpsp";
const POOLER_HOST = "aws-0-eu-west-1.pooler.supabase.com";
const EXPECTED_BASELINE_TABLES = 26;
const EXPECTED_BASELINE_MIGRATIONS = 4;
const EXPECTED_TARGET_TABLES = 229;
const EXPECTED_TARGET_MIGRATIONS = 31;
const BASELINE_HASH_PREFIXES = {
  "0000_famous_mongoose": "0fc74099c435be00",
  "0001_phase1b_rev1_hardening": "a41ffccea088b774",
  "0002_phase1b_rev2_hardening": "ddb7b007ff9e59ff",
  "0003_phase1bs_app_schema": "bcb5ddb9d6258caa",
};
const LOCAL_TEST_ROLE_PASSWORD = "local_test_only_change_me";

const argv = process.argv.slice(2);
const COMMAND = argv.find((a) => !a.startsWith("-")) ?? "prepare";
const EXECUTE = argv.includes("--execute");
const APPROVED = process.env.HOSTED_LOGICAL_BACKUP_APPROVED === "1";

function log(msg) {
  console.log(msg);
}

function fail(msg) {
  console.error(`hosted-migration-rehearsal: REFUSED/FAILED: ${msg}`);
  process.exit(1);
}

function run(cmd, args, { env = {}, cwd = REPO_ROOT, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: [input !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    if (input !== undefined) {
      child.stdin.write(input);
      child.stdin.end();
    }
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ out, err, code });
      else
        reject(
          new Error(
            `${cmd} ${args.join(" ")} exited ${code}: ${(err || out).trim().slice(0, 1200)}`,
          ),
        );
    });
  });
}

/** Like run(), but tolerates non-zero exit and returns code. */
function runAllowFail(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd ?? REPO_ROOT,
      env: { ...process.env, ...(opts.env ?? {}) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ out, err, code: code ?? 1 }));
  });
}

function requireApproval(action) {
  if (!APPROVED) {
    fail(`${action} requires HOSTED_LOGICAL_BACKUP_APPROVED=1 (Stage B owner approval).`);
  }
  if (!EXECUTE) fail(`${action} requires --execute.`);
}

function ensureConfigLayout() {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  mkdirSync(ARTIFACT_DIR, { recursive: true, mode: 0o700 });
  chmodSync(CONFIG_DIR, 0o700);
  chmodSync(ARTIFACT_DIR, 0o700);
}

function writeEnvTemplateIfMissing() {
  ensureConfigLayout();
  if (existsSync(ENV_FILE)) {
    log(`Credential env already present (not overwritten): ${ENV_FILE}`);
    return;
  }
  writeFileSync(
    ENV_FILE,
    `# Hosted backup / local restore rehearsal — OUTSIDE git. chmod 600.
HOSTED_POOLER_HOST=${POOLER_HOST}
HOSTED_POOLER_PORT=5432
HOSTED_DATABASE=postgres
HOSTED_PROJECT_REF=${PROJECT_REF}
PGSSLMODE=verify-full
PGSSLROOTCERT=${CA_FILE}
RETRO_MIGRATOR_PASSWORD=
POSTGRES_ADMIN_PASSWORD=
RETRO_API_RUNTIME_PASSWORD=
RETRO_WORKER_RUNTIME_PASSWORD=
RETRO_OPS_READONLY_PASSWORD=
`,
    { mode: 0o600 },
  );
  chmodSync(ENV_FILE, 0o600);
}

function loadEnvFile() {
  if (!existsSync(ENV_FILE)) fail(`Missing ${ENV_FILE}`);
  const out = {};
  for (const line of readFileSync(ENV_FILE, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    out[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  }
  return out;
}

function redactedUrl(user, host, port, database) {
  return `postgresql://${user}@${host}:${port}/${database}?sslmode=verify-full`;
}

function composeArgs(...rest) {
  return ["compose", "-p", COMPOSE_PROJECT, "-f", COMPOSE_FILE, ...rest];
}

function printCredentialInstructions() {
  log(`See Stage A report. Edit ${ENV_FILE} in local Terminal only.`);
}

async function verifyLocalTools() {
  log((await run("docker", ["--version"])).out.trim());
  if (!existsSync(CA_FILE)) fail(`Missing CA at ${CA_FILE}`);
  const sha = createHash("sha256").update(readFileSync(CA_FILE)).digest("hex");
  log(`CA present sha256=${sha}`);
}

async function ensureIsolatedPostgres() {
  if (!existsSync(COMPOSE_FILE)) fail(`Missing ${COMPOSE_FILE}`);
  // Prefer an already-running Stage A container (avoids name/volume project conflicts).
  const ready = await runAllowFail("docker", [
    "exec",
    "project-space-pg17-hosted-restore-rehearsal",
    "pg_isready",
    "-U",
    LOCAL_ADMIN_USER,
    "-d",
    "postgres",
  ]);
  if (ready.code === 0) {
    log(`Isolated PG 17.12 already running on 127.0.0.1:${LOCAL_PORT}`);
    return;
  }
  await run("docker", composeArgs("up", "-d"));
  for (let i = 0; i < 40; i++) {
    try {
      await run(
        "docker",
        composeArgs("exec", "-T", SERVICE, "pg_isready", "-U", LOCAL_ADMIN_USER, "-d", "postgres"),
      );
      log(`Isolated PG 17.12 ready on 127.0.0.1:${LOCAL_PORT}`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  fail("Isolated PostgreSQL did not become ready");
}

/** Exec against the fixed container name (works across compose project renames). */
function containerExecArgs(...rest) {
  return ["exec", "-T", ...rest, "project-space-pg17-hosted-restore-rehearsal"];
}

function writeDockerSecretEnv(password) {
  ensureConfigLayout();
  const secretPath = path.join(
    ARTIFACT_DIR,
    `.pgpass-env-${process.pid}-${randomBytes(4).toString("hex")}`,
  );
  writeFileSync(
    secretPath,
    `PGSSLMODE=verify-full\nPGSSLROOTCERT=/ca/supabase-prod-ca.crt\nPGPASSWORD=${password}\n`,
    { mode: 0o600 },
  );
  chmodSync(secretPath, 0o600);
  return secretPath;
}

/** Remote pg_dump/pg_dumpall against hosted (bridge network; no --network host). */
async function dockerPgRemote(tool, args, { password }) {
  const secretPath = writeDockerSecretEnv(password);
  try {
    return await run("docker", [
      "run",
      "--rm",
      "--env-file",
      secretPath,
      "-v",
      `${CA_FILE}:/ca/supabase-prod-ca.crt:ro`,
      "-v",
      `${ARTIFACT_DIR}:/artifacts`,
      "postgres:17.12-alpine",
      tool,
      ...args,
    ]);
  } finally {
    try {
      rmSync(secretPath, { force: true });
    } catch {
      /* ignore */
    }
  }
}

function localAdminUrl(database = "postgres") {
  return `postgresql://${LOCAL_ADMIN_USER}:${LOCAL_ADMIN_PASSWORD}@127.0.0.1:${LOCAL_PORT}/${database}`;
}

function migratorUrl(password, database = DB_NAME) {
  return `postgresql://retro_migrator:${encodeURIComponent(password)}@127.0.0.1:${LOCAL_PORT}/${database}`;
}

function testRoleUrl(database = DB_NAME) {
  return `postgresql://retrosocial_test:${encodeURIComponent(LOCAL_TEST_ROLE_PASSWORD)}@127.0.0.1:${LOCAL_PORT}/${database}`;
}

async function psqlLocal(sql, database = "postgres") {
  return run("docker", [
    "exec",
    "-e",
    `PGPASSWORD=${LOCAL_ADMIN_PASSWORD}`,
    "project-space-pg17-hosted-restore-rehearsal",
    "psql",
    "-U",
    LOCAL_ADMIN_USER,
    "-d",
    database,
    "-v",
    "ON_ERROR_STOP=1",
    "-tAc",
    sql,
  ]);
}

async function psqlLocalFull(sql, database = "postgres") {
  return run("docker", [
    "exec",
    "-e",
    `PGPASSWORD=${LOCAL_ADMIN_PASSWORD}`,
    "project-space-pg17-hosted-restore-rehearsal",
    "psql",
    "-U",
    LOCAL_ADMIN_USER,
    "-d",
    database,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    sql,
  ]);
}

async function cmdPrepare() {
  log("=== Stage A prepare (no hosted connection) ===");
  await verifyLocalTools();
  writeEnvTemplateIfMissing();
  await ensureIsolatedPostgres();
  printCredentialInstructions();
  log("Stage A complete. STOP before hosted connect.");
}

async function cmdBackup() {
  requireApproval("backup");
  ensureConfigLayout();
  const env = loadEnvFile();
  const migratorPw = env.RETRO_MIGRATOR_PASSWORD;
  if (!migratorPw) fail("RETRO_MIGRATOR_PASSWORD is empty");
  const host = env.HOSTED_POOLER_HOST || POOLER_HOST;
  const port = env.HOSTED_POOLER_PORT || "5432";
  const database = env.HOSTED_DATABASE || "postgres";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dumpName = `app-drizzle-${stamp}.dump`;
  const dumpHostPath = path.join(ARTIFACT_DIR, dumpName);
  const migratorUser = `retro_migrator.${PROJECT_REF}`;

  log(`Read-only backup as ${migratorUser} @ ${host}:${port} (password not logged)`);
  const t0 = Date.now();
  await dockerPgRemote(
    "pg_dump",
    [
      "--format=custom",
      "--compress=9",
      "--schema=app",
      "--schema=drizzle",
      `--file=/artifacts/${dumpName}`,
      `postgresql://${migratorUser}@${host}:${port}/${database}`,
    ],
    { password: migratorPw },
  );
  const backupMs = Date.now() - t0;

  if (!existsSync(dumpHostPath)) fail("Dump file was not created");
  const dumpBytes = readFileSync(dumpHostPath);
  const dumpSha = createHash("sha256").update(dumpBytes).digest("hex");

  // Inventory from dump TOC (no second hosted connection)
  const list = await dockerPgRemote("pg_restore", ["-l", `/artifacts/${dumpName}`], {
    password: migratorPw,
  });
  const tocPath = path.join(ARTIFACT_DIR, `toc-${stamp}.txt`);
  writeFileSync(tocPath, list.out || list.err || "", { mode: 0o600 });
  const toc = list.out || "";
  const tableLines = toc.split("\n").filter((l) => /\bTABLE\b/.test(l) && /\bapp\b/.test(l));
  const meta = [
    `timestamp_utc=${new Date().toISOString()}`,
    `backup_duration_ms=${backupMs}`,
    `project_ref=${PROJECT_REF}`,
    `pooler_host=${host}`,
    `pooler_port=${port}`,
    `dump_file=${dumpName}`,
    `dump_bytes=${dumpBytes.length}`,
    `dump_sha256=${dumpSha}`,
    `dump_mode=custom_compress9_schemas_app_drizzle_with_owner_privileges`,
    `role=retro_migrator (session pooler, read-only dump)`,
    `connection=${redactedUrl(migratorUser, host, port, database)}`,
    `toc_app_table_lines=${tableLines.length}`,
  ].join("\n");
  writeFileSync(path.join(ARTIFACT_DIR, `backup-meta-${stamp}.txt`), `${meta}\n`, { mode: 0o600 });
  writeFileSync(path.join(ARTIFACT_DIR, "LATEST_BACKUP_STAMP"), stamp, { mode: 0o600 });
  log(`Backup OK sha256=${dumpSha} bytes=${dumpBytes.length} duration_ms=${backupMs}`);
  log(`TOC app TABLE lines≈${tableLines.length} (see toc file; restore validates exact counts)`);

  if (env.POSTGRES_ADMIN_PASSWORD) {
    const rolesName = `roles-only-${stamp}.sql`;
    await dockerPgRemote(
      "pg_dumpall",
      [
        "--roles-only",
        `--file=/artifacts/${rolesName}`,
        "-h",
        host,
        "-p",
        port,
        "-U",
        `postgres.${PROJECT_REF}`,
        "-d",
        database,
      ],
      { password: env.POSTGRES_ADMIN_PASSWORD },
    );
    const rolesSha = createHash("sha256")
      .update(readFileSync(path.join(ARTIFACT_DIR, rolesName)))
      .digest("hex");
    appendFileSync(
      path.join(ARTIFACT_DIR, `backup-meta-${stamp}.txt`),
      `roles_file=${rolesName}\nroles_sha256=${rolesSha}\n`,
    );
    log(`Roles-only OK sha256=${rolesSha}`);
  } else {
    log("POSTGRES_ADMIN_PASSWORD unset — skipping roles-only dump");
  }
}

async function ensureLocalRoles(env) {
  const migratorPw = env.RETRO_MIGRATOR_PASSWORD || `local_${randomBytes(8).toString("hex")}`;
  const apiPw = env.RETRO_API_RUNTIME_PASSWORD || migratorPw;
  const workerPw = env.RETRO_WORKER_RUNTIME_PASSWORD || migratorPw;
  const opsPw = env.RETRO_OPS_READONLY_PASSWORD || migratorPw;

  const roleSql = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retro_migrator') THEN
    CREATE ROLE retro_migrator LOGIN PASSWORD '${migratorPw.replace(/'/g, "''")}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE retro_migrator WITH LOGIN PASSWORD '${migratorPw.replace(/'/g, "''")}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retro_api_runtime') THEN
    CREATE ROLE retro_api_runtime LOGIN PASSWORD '${apiPw.replace(/'/g, "''")}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE retro_api_runtime WITH LOGIN PASSWORD '${apiPw.replace(/'/g, "''")}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retro_worker_runtime') THEN
    CREATE ROLE retro_worker_runtime LOGIN PASSWORD '${workerPw.replace(/'/g, "''")}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE retro_worker_runtime WITH LOGIN PASSWORD '${workerPw.replace(/'/g, "''")}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retro_ops_readonly') THEN
    CREATE ROLE retro_ops_readonly LOGIN PASSWORD '${opsPw.replace(/'/g, "''")}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE retro_ops_readonly WITH LOGIN PASSWORD '${opsPw.replace(/'/g, "''")}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retrosocial_test') THEN
    CREATE ROLE retrosocial_test LOGIN CREATEROLE NOSUPERUSER NOCREATEDB
      PASSWORD '${LOCAL_TEST_ROLE_PASSWORD.replace(/'/g, "''")}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retrosocial_ci') THEN
    CREATE ROLE retrosocial_ci LOGIN CREATEROLE NOSUPERUSER NOCREATEDB
      PASSWORD 'local_ci_only_change_me';
  END IF;
END $$;
ALTER ROLE retro_migrator SET search_path = app, pg_catalog;
ALTER ROLE retro_api_runtime SET search_path = app, pg_catalog;
ALTER ROLE retro_worker_runtime SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly SET default_transaction_read_only = on;
`;
  await psqlLocalFull(roleSql, "postgres");
  return { migratorPw, apiPw, workerPw, opsPw };
}

async function cmdRestore() {
  requireApproval("restore");
  ensureConfigLayout();
  await ensureIsolatedPostgres();
  const env = loadEnvFile();
  const stamp = readFileSync(path.join(ARTIFACT_DIR, "LATEST_BACKUP_STAMP"), "utf8").trim();
  const dumpName = readdirSync(ARTIFACT_DIR).find(
    (f) => f.startsWith(`app-drizzle-${stamp}`) && f.endsWith(".dump"),
  );
  if (!dumpName) fail(`Dump for stamp ${stamp} not found`);

  const t0 = Date.now();
  log(`Creating DB ${DB_NAME}`);
  await psqlLocal(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB_NAME}' AND pid <> pg_backend_pid();`,
  ).catch(() => {});
  await psqlLocal(`DROP DATABASE IF EXISTS ${DB_NAME};`);
  await psqlLocal(`CREATE DATABASE ${DB_NAME};`);

  await ensureLocalRoles(env);

  // Copy dump into the Postgres container and restore there (avoids Docker Desktop host-network issues)
  const containerDump = `/tmp/${dumpName}`;
  await run("docker", [
    "cp",
    path.join(ARTIFACT_DIR, dumpName),
    `project-space-pg17-hosted-restore-rehearsal:${containerDump}`,
  ]);
  log(`pg_restore into ${DB_NAME}…`);
  const restoreResult = await runAllowFail("docker", [
    "exec",
    "-e",
    `PGPASSWORD=${LOCAL_ADMIN_PASSWORD}`,
    "project-space-pg17-hosted-restore-rehearsal",
    "pg_restore",
    "-U",
    LOCAL_ADMIN_USER,
    "-d",
    DB_NAME,
    "--verbose",
    containerDump,
  ]);
  // pg_restore returns 1 on warnings (e.g. role membership comments); treat as soft unless dump empty
  if (restoreResult.code > 1) {
    fail(`pg_restore failed: ${restoreResult.err.slice(0, 800)}`);
  }
  if (restoreResult.err) {
    writeFileSync(path.join(ARTIFACT_DIR, `restore-stderr-${stamp}.txt`), restoreResult.err, {
      mode: 0o600,
    });
  }

  const tables = (
    await psqlLocal(
      `SELECT count(*)::text FROM information_schema.tables WHERE table_schema='app' AND table_type='BASE TABLE'`,
      DB_NAME,
    )
  ).out.trim();
  const migs = (
    await psqlLocal(`SELECT count(*)::text FROM drizzle.__drizzle_migrations`, DB_NAME)
  ).out.trim();
  const hashes = (
    await psqlLocalFull(
      `SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at`,
      DB_NAME,
    )
  ).out;

  const restoreMs = Date.now() - t0;
  const report = [
    `restore_duration_ms=${restoreMs}`,
    `app_tables=${tables}`,
    `migration_rows=${migs}`,
    `pg_restore_exit=${restoreResult.code}`,
    `hashes_output=<<EOF`,
    hashes,
    `EOF`,
  ].join("\n");
  writeFileSync(path.join(ARTIFACT_DIR, `restore-result-${stamp}.txt`), report, { mode: 0o600 });
  log(`Restored app_tables=${tables} migrations=${migs} duration_ms=${restoreMs}`);

  if (tables !== String(EXPECTED_BASELINE_TABLES)) {
    fail(`Expected ${EXPECTED_BASELINE_TABLES} app tables after restore, got ${tables}`);
  }
  if (migs !== String(EXPECTED_BASELINE_MIGRATIONS)) {
    fail(`Expected ${EXPECTED_BASELINE_MIGRATIONS} migration rows after restore, got ${migs}`);
  }

  // Verify baseline hash prefixes against working-tree files
  const hashLines = hashes
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[0-9a-f]{64}$/i.test(l));
  if (hashLines.length !== 4) {
    // try alternate parse from psql table output
    const fromQuery = (
      await psqlLocal(
        `SELECT string_agg(hash, ',' ORDER BY created_at) FROM drizzle.__drizzle_migrations`,
        DB_NAME,
      )
    ).out.trim();
    const parts = fromQuery.split(",").filter(Boolean);
    if (parts.length !== 4) fail(`Expected 4 migration hashes, got ${parts.length}`);
    await verifyBaselineHashes(parts);
  } else {
    await verifyBaselineHashes(hashLines);
  }
  log("Baseline table count + migration hashes verified.");
}

async function verifyBaselineHashes(hashes) {
  const files = [
    "0000_famous_mongoose",
    "0001_phase1b_rev1_hardening",
    "0002_phase1b_rev2_hardening",
    "0003_phase1bs_app_schema",
  ];
  for (let i = 0; i < 4; i++) {
    const tag = files[i];
    const prefix = BASELINE_HASH_PREFIXES[tag];
    const h = hashes[i].toLowerCase();
    if (!h.startsWith(prefix)) {
      fail(`Baseline hash mismatch for ${tag}: expected prefix ${prefix}, got ${h.slice(0, 16)}…`);
    }
    // Also compare to file sha256 (Drizzle stores sha256 of migration file contents)
    const filePath = path.join(
      REPO_ROOT,
      "packages/db/migrations",
      readdirSync(path.join(REPO_ROOT, "packages/db/migrations")).find((f) => f.startsWith(tag)),
    );
    const fileSha = createHash("sha256").update(readFileSync(filePath)).digest("hex");
    if (fileSha !== h) {
      fail(`Baseline hash for ${tag} does not match working-tree file sha256`);
    }
    log(`Hash OK ${tag} ${h.slice(0, 16)}…`);
  }
}

async function cmdMigrate() {
  requireApproval("migrate");
  const env = loadEnvFile();
  const { migratorPw } = await ensureLocalRoles(env);
  const databaseUrl = migratorUrl(migratorPw, DB_NAME);

  // Ensure migrator can connect / own schemas
  await psqlLocalFull(
    `GRANT CONNECT ON DATABASE ${DB_NAME} TO retro_migrator, retro_api_runtime, retro_worker_runtime, retro_ops_readonly, retrosocial_test;
     GRANT ALL ON DATABASE ${DB_NAME} TO retro_migrator;`,
    "postgres",
  );
  await psqlLocalFull(
    `GRANT USAGE, CREATE ON SCHEMA app TO retro_migrator;
     GRANT USAGE, CREATE ON SCHEMA drizzle TO retro_migrator;
     GRANT ALL ON ALL TABLES IN SCHEMA app TO retro_migrator;
     GRANT ALL ON ALL TABLES IN SCHEMA drizzle TO retro_migrator;
     GRANT ALL ON ALL SEQUENCES IN SCHEMA app TO retro_migrator;
     GRANT ALL ON ALL SEQUENCES IN SCHEMA drizzle TO retro_migrator;`,
    DB_NAME,
  );

  log("Applying remaining Drizzle migrations as local retro_migrator…");
  const t0 = Date.now();
  const mig = await run("pnpm", ["--filter", "@retro-social/db", "db:migrate"], {
    env: {
      APP_ENV: "test",
      DATABASE_URL: databaseUrl,
      ALLOW_INSECURE_DB_URL: "1",
      NODE_ENV: "test",
    },
  });
  const durationMs = Date.now() - t0;
  log(mig.out);
  if (mig.err) log(mig.err);

  const status = await run("pnpm", ["--filter", "@retro-social/db", "db:status"], {
    env: {
      APP_ENV: "test",
      DATABASE_URL: databaseUrl,
      ALLOW_INSECURE_DB_URL: "1",
      NODE_ENV: "test",
    },
  });
  log(status.out);

  const tables = (
    await psqlLocal(
      `SELECT count(*)::text FROM information_schema.tables WHERE table_schema='app' AND table_type='BASE TABLE'`,
      DB_NAME,
    )
  ).out.trim();
  const migs = (
    await psqlLocal(`SELECT count(*)::text FROM drizzle.__drizzle_migrations`, DB_NAME)
  ).out.trim();
  writeFileSync(
    path.join(ARTIFACT_DIR, "migrate-result.txt"),
    `duration_ms=${durationMs}\napp_tables=${tables}\nmigration_rows=${migs}\nstatus=${JSON.stringify(status.out)}\n`,
    { mode: 0o600 },
  );
  log(`Migrate done duration_ms=${durationMs} tables=${tables} migrations=${migs}`);
  if (tables !== String(EXPECTED_TARGET_TABLES)) {
    fail(`Expected ${EXPECTED_TARGET_TABLES} app tables after migrate, got ${tables}`);
  }
  if (migs !== String(EXPECTED_TARGET_MIGRATIONS)) {
    fail(`Expected ${EXPECTED_TARGET_MIGRATIONS} migration rows after migrate, got ${migs}`);
  }
}

async function cmdValidate() {
  requireApproval("validate");
  const checks = [
    `SELECT count(*)::int AS app_tables FROM information_schema.tables WHERE table_schema='app' AND table_type='BASE TABLE'`,
    `SELECT count(*)::int AS public_tables FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`,
    `SELECT count(*)::int AS migration_rows FROM drizzle.__drizzle_migrations`,
    `SELECT left(hash,16) AS hash_prefix FROM drizzle.__drizzle_migrations ORDER BY created_at LIMIT 4`,
    `SELECT n.nspname, r.rolname AS owner,
        has_schema_privilege('retro_api_runtime', n.nspname, 'USAGE') AS api_usage,
        has_schema_privilege('retro_worker_runtime', n.nspname, 'USAGE') AS worker_usage,
        has_schema_privilege('retro_ops_readonly', n.nspname, 'USAGE') AS ops_usage,
        has_schema_privilege('retro_migrator', n.nspname, 'CREATE') AS migrator_create
      FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner
      WHERE n.nspname IN ('app','drizzle')`,
  ];
  let out = "";
  for (const sql of checks) {
    const r = await psqlLocalFull(sql, DB_NAME);
    out += `\n---\n${sql}\n${r.out}\n`;
    log(`---\n${sql}\n${r.out}`);
  }
  writeFileSync(path.join(ARTIFACT_DIR, "validate-result.txt"), out, { mode: 0o600 });
}

async function cmdProbeRoles() {
  requireApproval("probe-roles");
  const env = loadEnvFile();
  const probes = [];
  const tryAs = async (role, password, sql) => {
    const url = `postgresql://${role}:${encodeURIComponent(password)}@127.0.0.1:${LOCAL_PORT}/${DB_NAME}`;
    const r = await runAllowFail("docker", [
      "exec",
      "-e",
      `PGPASSWORD=${password}`,
      "project-space-pg17-hosted-restore-rehearsal",
      "psql",
      "-U",
      role,
      "-d",
      DB_NAME,
      "-v",
      "ON_ERROR_STOP=1",
      "-tAc",
      sql,
    ]);
    void url;
    return {
      role,
      sql,
      code: r.code,
      out: (r.out || "").trim(),
      err: (r.err || "").trim().slice(0, 200),
    };
  };

  const apiPw = env.RETRO_API_RUNTIME_PASSWORD;
  const workerPw = env.RETRO_WORKER_RUNTIME_PASSWORD;
  const opsPw = env.RETRO_OPS_READONLY_PASSWORD;
  if (!apiPw || !workerPw || !opsPw) fail("Runtime role passwords required for probes");

  // Positive / negative probes
  probes.push(await tryAs("retro_api_runtime", apiPw, `SELECT count(*) FROM app.users`));
  probes.push(await tryAs("retro_api_runtime", apiPw, `CREATE TABLE app._probe_denied(id int)`));
  probes.push(
    await tryAs("retro_api_runtime", apiPw, `UPDATE app.audit_logs SET action='x' WHERE false`),
  );
  probes.push(
    await tryAs("retro_api_runtime", apiPw, `DELETE FROM app.security_events WHERE false`),
  );
  probes.push(
    await tryAs("retro_worker_runtime", workerPw, `SELECT token_hash FROM app.sessions LIMIT 1`),
  );
  probes.push(await tryAs("retro_ops_readonly", opsPw, `SELECT count(*) FROM app.roles`));
  probes.push(await tryAs("retro_ops_readonly", opsPw, `SELECT count(*) FROM app.users`));
  probes.push(
    await tryAs(
      "retro_ops_readonly",
      opsPw,
      `INSERT INTO app.roles(id, name) VALUES (gen_random_uuid(), 'x')`,
    ),
  );

  const text = probes.map((p) => JSON.stringify(p)).join("\n");
  writeFileSync(path.join(ARTIFACT_DIR, "role-probes.txt"), `${text}\n`, { mode: 0o600 });
  for (const p of probes) {
    log(
      `probe ${p.role}: code=${p.code} sql=${p.sql.slice(0, 60)}… out=${p.out.slice(0, 40)} err=${p.err.slice(0, 80)}`,
    );
  }
}

async function cmdIntegration() {
  requireApproval("integration");
  const env = loadEnvFile();
  await ensureLocalRoles(env);

  // Give retrosocial_test enough rights to run the suite against the migrated restore DB
  await psqlLocalFull(
    `GRANT CONNECT ON DATABASE ${DB_NAME} TO retrosocial_test, retrosocial_ci;
     GRANT retrosocial_test TO rehearsal_restore_admin;
     GRANT ALL ON SCHEMA app, drizzle, public TO retrosocial_test;
     GRANT ALL ON ALL TABLES IN SCHEMA app TO retrosocial_test;
     GRANT ALL ON ALL TABLES IN SCHEMA drizzle TO retrosocial_test;
     GRANT ALL ON ALL SEQUENCES IN SCHEMA app TO retrosocial_test;
     GRANT ALL ON ALL SEQUENCES IN SCHEMA drizzle TO retrosocial_test;
     GRANT ALL ON ALL FUNCTIONS IN SCHEMA app TO retrosocial_test;
     ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app GRANT ALL ON TABLES TO retrosocial_test;
     ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA drizzle GRANT ALL ON TABLES TO retrosocial_test;`,
    DB_NAME,
  );

  // Ensure companion services for API/worker tests
  await runAllowFail("docker", [
    "compose",
    "-f",
    "docker-compose.yml",
    "up",
    "-d",
    "redis",
    "mailpit",
    "s3",
  ]);

  const testUrl = testRoleUrl(DB_NAME);
  const commonEnv = {
    APP_ENV: "test",
    NODE_ENV: "test",
    TEST_DATABASE_URL: testUrl,
    DATABASE_URL: testUrl,
    ALLOW_INSECURE_DB_URL: "1",
    REDIS_URL: process.env.REDIS_URL || "redis://:local_dev_only_redis@127.0.0.1:6379",
  };

  log("Running DB integration against restored+migrated PG17…");
  const t0 = Date.now();
  const dbInt = await runAllowFail("pnpm", ["--filter", "@retro-social/db", "test:integration"], {
    env: commonEnv,
  });
  const dbMs = Date.now() - t0;
  writeFileSync(
    path.join(ARTIFACT_DIR, "integration-db.txt"),
    `exit=${dbInt.code}\nduration_ms=${dbMs}\nout=${JSON.stringify(dbInt.out)}\nerr=${JSON.stringify(dbInt.err)}\n`,
    { mode: 0o600 },
  );
  log(`DB integration exit=${dbInt.code} duration_ms=${dbMs}`);

  log("Running API integration…");
  const t1 = Date.now();
  const apiInt = await runAllowFail("pnpm", ["test:api:integration"], { env: commonEnv });
  const apiMs = Date.now() - t1;
  writeFileSync(
    path.join(ARTIFACT_DIR, "integration-api.txt"),
    `exit=${apiInt.code}\nduration_ms=${apiMs}\nout_tail=${JSON.stringify(apiInt.out.slice(-4000))}\nerr_tail=${JSON.stringify(apiInt.err.slice(-4000))}\n`,
    { mode: 0o600 },
  );
  log(`API integration exit=${apiInt.code} duration_ms=${apiMs}`);

  log("Running worker integration…");
  const t2 = Date.now();
  const workerInt = await runAllowFail("pnpm", ["test:worker:integration"], { env: commonEnv });
  const workerMs = Date.now() - t2;
  writeFileSync(
    path.join(ARTIFACT_DIR, "integration-worker.txt"),
    `exit=${workerInt.code}\nduration_ms=${workerMs}\nout_tail=${JSON.stringify(workerInt.out.slice(-4000))}\nerr_tail=${JSON.stringify(workerInt.err.slice(-4000))}\n`,
    { mode: 0o600 },
  );
  log(`Worker integration exit=${workerInt.code} duration_ms=${workerMs}`);

  if (dbInt.code !== 0 || apiInt.code !== 0 || workerInt.code !== 0) {
    fail(
      `Integration checks failed (db=${dbInt.code}, api=${apiInt.code}, worker=${workerInt.code}). See ~/.config/project-space/hosted-backup-rehearsal/integration-*.txt`,
    );
  }
}

async function main() {
  switch (COMMAND) {
    case "prepare":
      await cmdPrepare();
      break;
    case "print-credential-instructions":
      printCredentialInstructions();
      break;
    case "backup":
      await cmdBackup();
      break;
    case "restore":
      await cmdRestore();
      break;
    case "migrate":
      await cmdMigrate();
      break;
    case "validate":
      await cmdValidate();
      break;
    case "probe-roles":
      await cmdProbeRoles();
      break;
    case "integration":
      await cmdIntegration();
      break;
    default:
      fail(
        `Unknown command "${COMMAND}". Use prepare|backup|restore|migrate|validate|probe-roles|integration`,
      );
  }
}

main().catch((err) => {
  console.error(String(err?.stack || err));
  process.exit(1);
});
