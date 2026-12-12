#!/usr/bin/env node
/**
 * Phase 12 — Disposable backup/restore drill (LOCAL ONLY).
 *
 * Takes a logical `pg_dump` (custom format) of the disposable test database, restores it into a
 * brand-new throwaway database on the same local server, and verifies that the restored database
 * has the same table count (schemas `app` + `drizzle`) and migration-journal row count as the
 * source. The throwaway database is dropped afterwards.
 *
 * SAFETY (fail closed):
 * - DEFAULT IS DRY-RUN. Nothing is connected to, dumped or created unless `--execute` is passed.
 * - Source must be `TEST_DATABASE_URL` (no `DATABASE_URL` fallback) on 127.0.0.1/localhost:5433 with
 *   an exact database name matching /^retrosocial_test(_[a-z0-9_]{1,40})?$/.
 * - The disposable restore target is always named `retrosocial_test_drill_<hex>` and is only ever
 *   created/dropped via an admin URL that must ALSO be loopback:5433.
 * - Hosted Supabase, staging and production URLs are rejected. This script never reads secrets
 *   other than the two local URLs and never prints passwords.
 *
 * IMPORTANT LIMITS: this is a *logical* dump/restore drill with `--no-owner --no-privileges`. It
 * does NOT prove role ownership / privilege reconstruction (PRR #4), PITR, encrypted offsite
 * backups, or RPO/RTO on real infrastructure. See docs/runbooks/BACKUP_RESTORE.md.
 *
 * Usage:
 *   node scripts/backup-restore-drill.mjs                 # dry-run: validate + print plan
 *   node scripts/backup-restore-drill.mjs --execute       # run the drill
 *   node scripts/backup-restore-drill.mjs --execute --tool-mode=docker   # force docker compose exec
 *   node scripts/backup-restore-drill.mjs --execute --tool-mode=local    # force host pg_* tools
 *   node scripts/backup-restore-drill.mjs --json          # machine-readable summary on stdout
 *
 * Environment:
 *   TEST_DATABASE_URL        source DB (default: the local docker-compose test URL)
 *   DRILL_ADMIN_DATABASE_URL superuser URL allowed to CREATE/DROP the throwaway DB
 *                            (default: the local docker-compose dev superuser URL on :5433)
 *   DRILL_DOCKER_SERVICE     compose service name for docker mode (default: postgres)
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, createReadStream, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_TEST_URL =
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";
const DEFAULT_ADMIN_URL =
  "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev";
const TEST_DB_NAME_RE = /^retrosocial_test(?:_[a-z0-9_]{1,40})?$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const REQUIRED_PORT = "5433";
const COUNTED_SCHEMAS = ["app", "drizzle"];

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);

const EXECUTE = flag("--execute");
const JSON_OUT = flag("--json");
const TOOL_MODE = opt("--tool-mode") ?? "auto";
const DOCKER_SERVICE = process.env.DRILL_DOCKER_SERVICE ?? "postgres";

function log(msg) {
  if (!JSON_OUT) console.log(msg);
}

function fail(msg) {
  console.error(`backup-restore-drill: REFUSED/FAILED: ${msg}`);
  process.exit(1);
}

/** Strictly parse and validate a loopback:5433 Postgres URL. Never returns the password in logs. */
function parseLocalUrl(raw, label, { requireTestDbName }) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    fail(`${label} is not a valid URL.`);
  }
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
    fail(`${label} must use postgres://.`);
  }
  if (!LOOPBACK_HOSTS.has(u.hostname)) {
    fail(`${label} host must be loopback (127.0.0.1/localhost); got "${u.hostname}".`);
  }
  if ((u.port || "5432") !== REQUIRED_PORT) {
    fail(`${label} must target the local docker Postgres on port ${REQUIRED_PORT}.`);
  }
  const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (!db) fail(`${label} has no database name.`);
  if (requireTestDbName && !TEST_DB_NAME_RE.test(db)) {
    fail(`${label} database "${db}" must match ${TEST_DB_NAME_RE}.`);
  }
  for (const key of u.searchParams.keys()) {
    if (!["sslmode", "application_name", "connect_timeout"].includes(key)) {
      fail(`${label} has a disallowed query parameter "${key}".`);
    }
  }
  return {
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    host: u.hostname === "localhost" ? "127.0.0.1" : u.hostname.replace(/^\[|\]$/g, ""),
    port: u.port || "5432",
    database: db,
  };
}

function run(cmd, args, { env = {}, stdin, stdout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
      stdio: [stdin ? "pipe" : "ignore", stdout ? "pipe" : "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const pipes = [];
    if (stdin) pipes.push(pipeline(createReadStream(stdin), child.stdin).catch(() => {}));
    if (stdout) pipes.push(pipeline(child.stdout, createWriteStream(stdout)).catch(() => {}));
    else child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", async (code) => {
      await Promise.all(pipes);
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd} ${args[0] ?? ""} exited ${code}: ${err.trim().slice(0, 500)}`));
    });
  });
}

async function hasLocalTool(name) {
  try {
    await run(name, ["--version"]);
    return true;
  } catch {
    return false;
  }
}

async function hasDocker() {
  try {
    await run("docker", ["compose", "ps", "--status", "running", "-q", DOCKER_SERVICE]).then(
      (r) => {
        if (!r.out.trim()) throw new Error("service not running");
      },
    );
    return true;
  } catch {
    return false;
  }
}

async function resolveToolMode() {
  const localOk =
    (await hasLocalTool("pg_dump")) &&
    (await hasLocalTool("pg_restore")) &&
    (await hasLocalTool("psql"));
  if (TOOL_MODE === "local") return localOk ? "local" : null;
  if (TOOL_MODE === "docker") return (await hasDocker()) ? "docker" : null;
  if (TOOL_MODE !== "auto") fail(`Unknown --tool-mode=${TOOL_MODE} (auto|local|docker).`);
  if (localOk) return "local";
  if (await hasDocker()) return "docker";
  return null;
}

/**
 * Builds a command for a pg_* tool. In docker mode the tool runs INSIDE the compose container and
 * connects to the container-local server (host 127.0.0.1:5432), so only the loopback-validated
 * credentials are used and no data leaves the machine.
 */
function pgCommand(mode, tool, conn, args) {
  const connArgs =
    mode === "local"
      ? ["-h", conn.host, "-p", conn.port, "-U", conn.user]
      : ["-h", "127.0.0.1", "-p", "5432", "-U", conn.user];
  if (mode === "local") {
    return { cmd: tool, args: [...connArgs, ...args], env: { PGPASSWORD: conn.password } };
  }
  return {
    cmd: "docker",
    args: [
      "compose",
      "exec",
      "-T",
      "-e",
      `PGPASSWORD=${conn.password}`,
      DOCKER_SERVICE,
      tool,
      ...connArgs,
      ...args,
    ],
    env: {},
  };
}

async function psqlScalar(mode, conn, database, sql) {
  const c = pgCommand(mode, "psql", conn, [
    "-X",
    "-A",
    "-t",
    "-v",
    "ON_ERROR_STOP=1",
    "-d",
    database,
    "-c",
    sql,
  ]);
  const r = await run(c.cmd, c.args, { env: c.env });
  return r.out.trim();
}

async function countState(mode, conn, database) {
  const inList = COUNTED_SCHEMAS.map((s) => `'${s}'`).join(",");
  const tables = Number(
    await psqlScalar(
      mode,
      conn,
      database,
      `select count(*) from information_schema.tables where table_type='BASE TABLE' and table_schema in (${inList})`,
    ),
  );
  const appTables = Number(
    await psqlScalar(
      mode,
      conn,
      database,
      `select count(*) from information_schema.tables where table_type='BASE TABLE' and table_schema='app'`,
    ),
  );
  const publicTables = Number(
    await psqlScalar(
      mode,
      conn,
      database,
      `select count(*) from information_schema.tables where table_type='BASE TABLE' and table_schema='public'`,
    ),
  );
  const journalExists =
    (await psqlScalar(
      mode,
      conn,
      database,
      `select to_regclass('drizzle.__drizzle_migrations') is not null`,
    )) === "t";
  const migrations = journalExists
    ? Number(
        await psqlScalar(mode, conn, database, `select count(*) from drizzle.__drizzle_migrations`),
      )
    : 0;
  return { tables, appTables, publicTables, migrations };
}

async function main() {
  const sourceRaw = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_URL;
  const adminRaw = process.env.DRILL_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_URL;
  const source = parseLocalUrl(sourceRaw, "TEST_DATABASE_URL", { requireTestDbName: true });
  const admin = parseLocalUrl(adminRaw, "DRILL_ADMIN_DATABASE_URL", { requireTestDbName: false });
  const target = `retrosocial_test_drill_${randomBytes(4).toString("hex")}`;
  if (!TEST_DB_NAME_RE.test(target)) fail("Generated drill database name failed validation.");

  const summary = {
    mode: EXECUTE ? "execute" : "dry-run",
    startedAt: new Date().toISOString(),
    source: { host: source.host, port: source.port, database: source.database, user: source.user },
    admin: { host: admin.host, port: admin.port, user: admin.user },
    target,
    toolMode: null,
    steps: [],
    result: "not_run",
    disclaimer:
      "Logical dump/restore with --no-owner --no-privileges on a disposable local PostgreSQL. Does not prove ownership/privilege restore, PITR, offsite encryption, or production RPO/RTO.",
  };

  const mode = await resolveToolMode();
  summary.toolMode = mode;
  log(`Backup/restore drill (${summary.mode})`);
  log(`  source : ${source.user}@${source.host}:${source.port}/${source.database}`);
  log(`  target : ${target} (created and dropped via admin ${admin.user})`);
  log(
    `  tools  : ${mode ?? "NONE AVAILABLE (need host pg_dump/pg_restore/psql or running docker compose postgres)"}`,
  );

  const plan = [
    "count tables/migrations in source",
    `pg_dump -Fc --no-owner --no-privileges ${source.database} -> temp file (0700 dir)`,
    `CREATE DATABASE ${target}`,
    `pg_restore --no-owner --no-privileges -> ${target}`,
    "count tables/migrations in restored database and compare",
    `DROP DATABASE ${target}; delete temp dump`,
  ];
  summary.steps = plan;

  if (!EXECUTE) {
    summary.result = "dry_run_ok";
    if (JSON_OUT) console.log(JSON.stringify(summary, null, 2));
    else {
      log("\nPlan:");
      plan.forEach((s, i) => log(`  ${i + 1}. ${s}`));
      log(
        "\nDry run only — no database was contacted. Re-run with --execute to perform the drill.",
      );
      if (!mode)
        log(
          "WARNING: no usable pg tools detected; --execute would fail until `pnpm infra:up` or pg client tools are available.",
        );
    }
    return;
  }

  if (!mode)
    fail("No pg_dump/pg_restore/psql on PATH and no running docker compose postgres service.");

  const dir = mkdtempSync(path.join(tmpdir(), "ps-restore-drill-"));
  const dumpFile = path.join(dir, "drill.dump");
  let created = false;
  let exitCode = 0;
  try {
    const before = await countState(mode, source, source.database);
    log(
      `Source: ${before.tables} tables in {${COUNTED_SCHEMAS}} (app=${before.appTables}, public=${before.publicTables}), ${before.migrations} migrations`,
    );
    if (before.tables === 0)
      fail(
        "Source database has no app/drizzle tables; run `pnpm db:migrate` against the disposable test DB first.",
      );

    const dump = pgCommand(mode, "pg_dump", source, [
      "-Fc",
      "--no-owner",
      "--no-privileges",
      "-d",
      source.database,
    ]);
    await run(dump.cmd, dump.args, { env: dump.env, stdout: dumpFile });
    log("Dump complete.");

    const create = pgCommand(mode, "psql", admin, [
      "-X",
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      "postgres",
      "-c",
      `CREATE DATABASE "${target}"`,
    ]);
    await run(create.cmd, create.args, { env: create.env });
    created = true;

    const restore = pgCommand(mode, "pg_restore", admin, [
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      "-d",
      target,
    ]);
    // pg_restore reads the archive from stdin in docker mode; local mode passes the file path.
    if (mode === "local") {
      await run(restore.cmd, [...restore.args, dumpFile], { env: restore.env });
    } else {
      await run(restore.cmd, restore.args, { env: restore.env, stdin: dumpFile });
    }
    log("Restore complete.");

    const after = await countState(mode, admin, target);
    log(
      `Restored: ${after.tables} tables (app=${after.appTables}, public=${after.publicTables}), ${after.migrations} migrations`,
    );

    const ok =
      after.tables === before.tables &&
      after.appTables === before.appTables &&
      after.publicTables === before.publicTables &&
      after.migrations === before.migrations;
    summary.verification = { before, after, match: ok };
    summary.result = ok ? "pass" : "fail";
    if (!ok) exitCode = 2;
  } catch (err) {
    summary.result = "error";
    summary.error = String(err instanceof Error ? err.message : err).slice(0, 500);
    exitCode = 1;
  } finally {
    if (created) {
      try {
        const drop = pgCommand(mode, "psql", admin, [
          "-X",
          "-v",
          "ON_ERROR_STOP=1",
          "-d",
          "postgres",
          "-c",
          `DROP DATABASE IF EXISTS "${target}"`,
        ]);
        await run(drop.cmd, drop.args, { env: drop.env });
        log(`Dropped ${target}.`);
      } catch (e) {
        console.error(
          `WARNING: failed to drop ${target}; drop it manually. ${String(e).slice(0, 200)}`,
        );
        exitCode ||= 1;
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }

  summary.finishedAt = new Date().toISOString();
  if (JSON_OUT) console.log(JSON.stringify(summary, null, 2));
  else
    log(
      `\nResult: ${summary.result.toUpperCase()}${summary.error ? ` — ${summary.error}` : ""}\n${summary.disclaimer}`,
    );
  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
