#!/usr/bin/env node
/**
 * Build and start the DISPOSABLE production-like rehearsal stack
 * (docker-compose.production-like.yml), wait for health, and print the next steps.
 *
 * This is NOT a staging/production deploy tool. It only ever talks to the local Docker daemon
 * and 127.0.0.1 ports; it never reads or writes hosted credentials.
 *
 * Usage:
 *   node scripts/production-like-up.mjs                # build images, start stack, wait, print next steps
 *   node scripts/production-like-up.mjs --no-build     # reuse existing images
 *   node scripts/production-like-up.mjs --migrate      # also apply migrations (host pnpm) before app services start
 *   node scripts/production-like-up.mjs --down         # destroy the stack AND its volumes (disposable)
 *   node scripts/production-like-up.mjs --timeout=240  # per-service health wait in seconds (default 180)
 */
import { spawnSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = "docker-compose.production-like.yml";
const compose = ["compose", "-f", composeFile];

// Host-side loopback ports (must match docker-compose.production-like.yml).
const HOST = "127.0.0.1";
const PORTS = {
  postgres: 55433,
  redis: 56379,
  s3mock: 59090,
  api: 53001,
  web: 53000,
  sandbox: 53005,
};

// Disposable rehearsal credentials. Must match docker-compose.production-like.yml /
// docker/postgres/init-production-like.sql. Throwaway values; never reuse anywhere else.
const REHEARSAL_DATABASE_URL = `postgres://retrosocial_test:production_like_test_db_pw_rehearsal_only_8f3a1c@${HOST}:${PORTS.postgres}/retrosocial_test_prodlike_rehearsal`;

const args = new Set(process.argv.slice(2));
const timeoutArg = process.argv.slice(2).find((a) => a.startsWith("--timeout="));
const waitSeconds = timeoutArg ? Number(timeoutArg.split("=")[1]) : 180;
if (!Number.isFinite(waitSeconds) || waitSeconds <= 0) {
  fail("--timeout must be a positive number of seconds");
}

function log(msg) {
  console.log(`[production-like] ${msg}`);
}

function fail(msg) {
  console.error(`[production-like] ERROR: ${msg}`);
  process.exit(1);
}

function run(cmd, cmdArgs, extra = {}) {
  log(`$ ${cmd} ${cmdArgs.join(" ")}`);
  const res = spawnSync(cmd, cmdArgs, { cwd: repoRoot, stdio: "inherit", ...extra });
  if (res.error) fail(`${cmd} failed to start: ${res.error.message}`);
  if (res.status !== 0) fail(`${cmd} ${cmdArgs[0] ?? ""} exited with code ${res.status}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function tcpOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(2_000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

async function httpOk(url, accept = (s) => s >= 200 && s < 400) {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3_000) });
    return accept(res.status);
  } catch {
    return false;
  }
}

function composeHealth(service) {
  const res = spawnSync(
    "docker",
    [...compose, "ps", "--format", "{{.Health}}|{{.State}}", service],
    {
      cwd: repoRoot,
      encoding: "utf8",
    },
  );
  return (res.stdout ?? "").trim();
}

async function waitFor(label, probe) {
  const deadline = Date.now() + waitSeconds * 1000;
  process.stdout.write(`[production-like] waiting for ${label} `);
  while (Date.now() < deadline) {
    if (await probe()) {
      process.stdout.write("OK\n");
      return;
    }
    process.stdout.write(".");
    await sleep(2_000);
  }
  process.stdout.write("TIMEOUT\n");
  console.error(`[production-like] ${label} did not become healthy within ${waitSeconds}s.`);
  console.error(`[production-like] Inspect: docker ${compose.join(" ")} logs --tail=100`);
  process.exit(1);
}

function checkDocker() {
  const res = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (res.error || res.status !== 0) {
    fail("Docker daemon is not reachable. Start Docker Desktop / dockerd and retry.");
  }
}

async function main() {
  checkDocker();

  if (args.has("--down")) {
    log("Destroying disposable rehearsal stack and volumes");
    run("docker", [...compose, "down", "--volumes", "--remove-orphans"]);
    return;
  }

  if (!args.has("--no-build")) {
    log("Building images from monorepo root context (api, web, worker, sandbox)");
    run("docker", [...compose, "build"]);
  }

  // Stage 1 — datastores first so migrations can run before application services.
  log("Starting datastores (postgres, redis, s3mock)");
  run("docker", [...compose, "up", "-d", "postgres", "redis", "s3mock"]);
  await waitFor("postgres", () => composeHealth("postgres").startsWith("healthy"));
  await waitFor("redis", () => composeHealth("redis").startsWith("healthy"));
  await waitFor("s3mock", () => tcpOpen(PORTS.s3mock));

  if (args.has("--migrate")) {
    log("Applying migrations from the host (APP_ENV=test, disposable DB guard enforced)");
    run("pnpm", ["db:migrate"], {
      env: { ...process.env, APP_ENV: "test", DATABASE_URL: REHEARSAL_DATABASE_URL },
    });
  }

  // Stage 2 — application services.
  log("Starting application services (api, sandbox, web, worker)");
  run("docker", [...compose, "up", "-d", "api", "sandbox", "web", "worker"]);

  await waitFor(`api (http://${HOST}:${PORTS.api}/v1/health/ready)`, () =>
    httpOk(`http://${HOST}:${PORTS.api}/v1/health/ready`, (s) => s === 200),
  );
  await waitFor(`sandbox (http://${HOST}:${PORTS.sandbox}/health)`, () =>
    httpOk(`http://${HOST}:${PORTS.sandbox}/health`, (s) => s === 200),
  );
  await waitFor(`web (http://${HOST}:${PORTS.web}/)`, () =>
    httpOk(`http://${HOST}:${PORTS.web}/`, (s) => s < 500),
  );
  await waitFor("worker (container running)", () => composeHealth("worker").endsWith("|running"));

  console.log(`
[production-like] Rehearsal stack is up (disposable; APP_ENV=local config, loopback only).

  web      http://${HOST}:${PORTS.web}
  api      http://${HOST}:${PORTS.api}/v1/health/ready
  sandbox  http://${HOST}:${PORTS.sandbox}/health
  postgres ${HOST}:${PORTS.postgres}  (db retrosocial_test_prodlike_rehearsal, role retrosocial_test)
  redis    ${HOST}:${PORTS.redis}
  s3mock   http://${HOST}:${PORTS.s3mock}

Next steps:
  1. Apply migrations (skip if you used --migrate). Run from the repo root on the host:
       APP_ENV=test \\
       DATABASE_URL='${REHEARSAL_DATABASE_URL}' \\
       pnpm db:migrate
     (APP_ENV=test engages the disposable-database guard; it refuses any non-rehearsal target.)
  2. Verify:  APP_ENV=test DATABASE_URL='...same...' pnpm db:status
  3. Restart app services so they pick up the schema cleanly:
       docker ${compose.join(" ")} restart api worker
  4. Follow docs/runbooks/DEPLOYMENT_REHEARSAL.md for smoke checks and teardown.
  5. Destroy when done:  node scripts/production-like-up.mjs --down
`);
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
});
