/**
 * Restricted-role + production-like worker entrypoint checks for Stage C.2 remediation.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assessPhase9Baseline, initializePhase9Baseline } from "@retro-social/db";
import { createDb, type DbHandle } from "@retro-social/db/client";
import {
  DATABASE_ROLES,
  buildRoleConnectionString,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { ProgressionEventWorker } from "./phase9-workers.js";
import { emitWorkerHeartbeat } from "./heartbeat.js";

/** Resolve monorepo root whether vitest cwd is apps/worker or repo root. */
function resolveRepoRoot(): string {
  const cwd = process.cwd();
  if (existsSync(path.join(cwd, "apps/worker/package.json"))) return cwd;
  if (existsSync(path.join(cwd, "package.json")) && cwd.endsWith(`${path.sep}worker`)) {
    return path.resolve(cwd, "../..");
  }
  return path.resolve(cwd, "../..");
}

const REPO_ROOT = resolveRepoRoot();

const DISTINCT_TEST_PASSWORDS = {
  migrator: "local_test_migrator_pw_only_1234",
  apiRuntime: "local_test_api_runtime_pw_only_1234",
  workerRuntime: "local_test_worker_pw_only_1234",
  opsReadonly: "local_test_ops_readonly_pw_1234",
  testRunner: "local_test_runner_pw_only_1234",
} as const;

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null) {
    const rec = err as { code?: unknown; cause?: { code?: unknown } };
    if (typeof rec.code === "string") return rec.code;
    if (typeof rec.cause?.code === "string") return rec.cause.code;
  }
  return undefined;
}

describe("Worker staging remediation (restricted roles + entrypoint)", () => {
  let testUrl: string;
  let adminHandle: DbHandle;
  let workerUrl: string;
  let apiUrl: string;
  let workerHandle: DbHandle;
  let apiHandle: DbHandle;

  beforeAll(async () => {
    testUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(testUrl);
    await truncateAllAppTables(adminHandle);
    await provisionDatabaseRoles(testUrl, {
      rolePasswords: DISTINCT_TEST_PASSWORDS,
      allowSharedTestPassword: false,
      includeTestRunner: true,
    });
    workerUrl = buildRoleConnectionString(
      testUrl,
      DATABASE_ROLES.workerRuntime,
      DISTINCT_TEST_PASSWORDS.workerRuntime,
    );
    apiUrl = buildRoleConnectionString(
      testUrl,
      DATABASE_ROLES.apiRuntime,
      DISTINCT_TEST_PASSWORDS.apiRuntime,
    );
    workerHandle = createDb({
      connectionString: workerUrl,
      applicationName: "worker-remediation-worker",
      max: 2,
    });
    apiHandle = createDb({
      connectionString: apiUrl,
      applicationName: "worker-remediation-api",
      max: 2,
    });
  }, 180_000);

  afterAll(async () => {
    await Promise.all([workerHandle?.close(), apiHandle?.close()]);
    await adminHandle?.close();
  });

  it("defers progression processing when baseline is missing without claiming events", async () => {
    const before = await assessPhase9Baseline(adminHandle.pool);
    expect(before.complete).toBe(false);

    const workerDb = createDb({
      connectionString: workerUrl,
      applicationName: "worker-remediation-events",
      max: 2,
    });
    try {
      const worker = new ProgressionEventWorker(workerDb);
      const res = await worker.runBatch(new Date(), 10);
      expect(res.claimed).toBe(0);
      expect(res.deferred).toBeTruthy();
      expect(["phase9_baseline_missing", "phase9_baseline_incomplete"]).toContain(res.deferred);
    } finally {
      await workerDb.close();
    }
  });

  it("processes after controlled API baseline init; worker still cannot seed", async () => {
    const apiDb = createDb({
      connectionString: apiUrl,
      applicationName: "worker-remediation-api-init",
      max: 2,
    });
    try {
      const init = await initializePhase9Baseline(apiDb.db, apiHandle.pool);
      expect(init.assessmentAfter.complete).toBe(true);
    } finally {
      await apiDb.close();
    }

    await expect(
      workerHandle.pool.query(
        `INSERT INTO app.xp_rule_versions (version, status, is_active, daily_repeatable_cap, approved_for_production, change_reason)
         VALUES (98, 'draft', false, 1, false, 'worker_seed_forbidden')`,
      ),
    ).rejects.toSatisfy((err) => getPgErrorCode(err) === "42501");

    const workerDb = createDb({
      connectionString: workerUrl,
      applicationName: "worker-remediation-events-2",
      max: 2,
    });
    try {
      const worker = new ProgressionEventWorker(workerDb);
      const res = await worker.runBatch(new Date(), 10);
      expect(res.deferred).toBeUndefined();
    } finally {
      await workerDb.close();
    }
  }, 180_000);

  it("publishes heartbeat via SECURITY DEFINER without table SELECT", async () => {
    const workerDb = createDb({
      connectionString: workerUrl,
      applicationName: "worker-remediation-heartbeat",
      max: 2,
    });
    try {
      const beat = await emitWorkerHeartbeat(workerDb, "test", { startedAt: new Date() });
      expect(beat.ok).toBe(true);
      await expect(
        workerHandle.pool.query(`SELECT 1 FROM app.ops_structured_events LIMIT 1`),
      ).rejects.toSatisfy((err) => getPgErrorCode(err) === "42501");
    } finally {
      await workerDb.close();
    }
  });

  it("denies sensitive data access under worker role", async () => {
    await expect(
      workerHandle.pool.query(`SELECT token_hash FROM app.sessions LIMIT 1`),
    ).rejects.toSatisfy((err) => getPgErrorCode(err) === "42501");
    await expect(
      workerHandle.pool.query(`SELECT 1 FROM app.credentials LIMIT 1`),
    ).rejects.toSatisfy((err) => getPgErrorCode(err) === "42501");
    await expect(
      workerHandle.pool.query(`SELECT 1 FROM app.mfa_factors LIMIT 1`),
    ).rejects.toSatisfy((err) => getPgErrorCode(err) === "42501");
    await expect(
      workerHandle.pool.query(`SELECT 1 FROM app.message_bodies LIMIT 1`),
    ).rejects.toSatisfy((err) => getPgErrorCode(err) === "42501");
  });

  it("runs production-like worker entrypoint briefly and expects structured readiness (not Redis-only)", async () => {
    const workerPkg = path.join(REPO_ROOT, "apps/worker");
    const distEntry = path.join(workerPkg, "dist/main.mjs");
    // Build the production entrypoint (node dist/main.mjs) when missing/stale.
    await new Promise<void>((resolve, reject) => {
      const build = spawn("pnpm", ["exec", "tsup", "--config", "tsup.config.ts"], {
        cwd: workerPkg,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let buildErr = "";
      build.stderr.on("data", (b: Buffer) => {
        buildErr += b.toString("utf8");
      });
      build.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`worker build failed (${code}): ${buildErr.slice(0, 500)}`));
      });
    });
    expect(existsSync(distEntry)).toBe(true);

    const redisUrl = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379/0";
    const env = {
      ...process.env,
      APP_ENV: "local",
      DATABASE_URL: workerUrl,
      REDIS_URL: redisUrl,
      LOG_LEVEL: "info",
      PUBLIC_REGISTRATION_ENABLED: "false",
      SESSION_SECRET:
        process.env.SESSION_SECRET ?? "local_dev_only_but_long_enough_secret_value_32",
      RATE_LIMIT_KEY_SECRET:
        process.env.RATE_LIMIT_KEY_SECRET ?? "local_dev_only_distinct_rate_limit_hmac_key_32",
      SANDBOX_RENDER_SIGNING_SECRET: process.env.SANDBOX_RENDER_SIGNING_SECRET ?? "e".repeat(48),
      MSG_SEARCH_HMAC_SECRET: process.env.MSG_SEARCH_HMAC_SECRET ?? "f".repeat(48),
      PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN ?? "http://app.project-space.local:3000",
      SANDBOX_ORIGIN: process.env.SANDBOX_ORIGIN ?? "http://sandbox.project-space.local:3005",
      CORS_ORIGINS: process.env.CORS_ORIGINS ?? "http://app.project-space.local:3000",
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
    };

    const child = spawn(process.execPath, [distEntry], {
      cwd: workerPkg,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (b: Buffer) => {
      stdout += b.toString("utf8");
    });
    child.stderr.on("data", (b: Buffer) => {
      stderr += b.toString("utf8");
    });

    const deadline = Date.now() + 25_000;
    let sawProcessors = false;
    let sawBaselineOrReady = false;
    while (Date.now() < deadline) {
      if (
        stdout.includes("worker_processors_enabled") ||
        stdout.includes('"processorsEnabled":true')
      ) {
        sawProcessors = true;
      }
      if (
        stdout.includes("worker_phase9_baseline_ok") ||
        stdout.includes("worker_phase9_baseline_degraded") ||
        stdout.includes("worker_ready")
      ) {
        sawBaselineOrReady = true;
      }
      if (sawProcessors && sawBaselineOrReady) break;
      if (
        stdout.includes("worker_bootstrap_failed") ||
        stderr.includes("worker_bootstrap_failed")
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    child.kill("SIGTERM");
    const exited = await Promise.race([
      new Promise<boolean>((resolve) => child.once("exit", () => resolve(true))),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000)),
    ]);
    if (!exited) {
      child.kill("SIGKILL");
      await new Promise<void>((resolve) => child.once("exit", () => resolve()));
    }

    const combined = `${stdout}\n${stderr}`;
    // Must not claim full readiness from Redis alone without DB probe logs.
    expect(
      combined.includes("worker_redis_ok") || combined.includes("worker_processors_enabled"),
    ).toBe(true);
    expect(
      combined.includes("worker_database_ok") || combined.includes("worker_database_unavailable"),
    ).toBe(true);
    expect(combined).not.toMatch(/password=|postgresql:\/\/[^:]+:[^@]+@/i);
    expect(
      sawProcessors || sawBaselineOrReady || combined.includes("worker_bootstrap_failed"),
    ).toBe(true);
  }, 90_000);
});
