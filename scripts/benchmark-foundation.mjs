#!/usr/bin/env node
/**
 * Phase 1G — Bounded Local Foundation Benchmarks (Section 13).
 *
 * IMPORTANT: Results reflect local developer workstation hardware against disposable
 * local Docker PostgreSQL + Redis and are NOT production capacity estimates.
 */
import { performance } from "node:perf_hooks";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";

const script = `
import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import {
  createMigratedTestDb,
  truncateAllAppTables,
} from "../../packages/db/src/test-utils.ts";
import {
  users,
  userEmails,
  userAgeState,
  userRoles,
  roles,
  accountEnforcements,
  accountAbuseSignals,
} from "../../packages/db/src/index.ts";
import { sealAuthOutboxEmailPayload } from "../../packages/db/src/outbox-email.ts";
import { seedRbacCatalogue } from "../../packages/db/src/client.ts";
import { PasswordService } from "../../apps/api/src/auth/password.service.ts";
import { TokenService } from "../../apps/api/src/auth/token.service.ts";
import { AccountEligibilityService } from "../../apps/api/src/auth/account-eligibility.service.ts";
import { SessionService } from "../../apps/api/src/auth/session.service.ts";
import { RbacService } from "../../apps/api/src/rbac/rbac.service.ts";
import { AdminPortalService } from "../../apps/api/src/admin/admin.service.ts";
import { AccountEnforcementService } from "../../apps/api/src/safety/account-enforcement.service.ts";
import { RetentionPurgeWorker } from "../../apps/worker/src/retention-purge.ts";
import { loadServerConfig } from "../../packages/config/src/server.ts";
import { eq, sql } from "drizzle-orm";

function summarize(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  return {
    n: sorted.length,
    avgMs: Number((sum / sorted.length).toFixed(2)),
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
  };
}

async function run() {
  const config = loadServerConfig({
    APP_ENV: "local",
    NODE_ENV: "development",
    DATABASE_URL: process.env.TEST_DATABASE_URL!,
    REDIS_URL: "redis://:local_dev_only_redis@127.0.0.1:6379",
    SESSION_SECRET: "bench_local_only_session_secret_0123456789abcdef",
    RATE_LIMIT_KEY_SECRET: "bench_local_only_rate_limit_hmac_key_0123456789",
    OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
    OUTBOX_ACTIVE_KEY_VERSION: "bench-v1",
    OUTBOX_ENCRYPTION_KEYS: "bench-v1:" + "aa".repeat(32),
    MFA_ENCRYPTION_PROVIDER: "local_key_ring",
    MFA_ACTIVE_KEY_VERSION: "mfa-bench-v1",
    MFA_ENCRYPTION_KEYS: "mfa-bench-v1:" + "bb".repeat(32),
    PUBLIC_ORIGIN: "http://127.0.0.1:3100",
    SANDBOX_ORIGIN: "http://127.0.0.1:3005",
    CORS_ORIGINS: "http://127.0.0.1:3100",
    S3_ENDPOINT: "http://127.0.0.1:9090",
    S3_ACCESS_KEY_ID: "local_dev_only_s3",
    S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
    EMAIL_PROVIDER: "local_mailpit",
  });

  const dbHandle = await createMigratedTestDb(process.env.TEST_DATABASE_URL!);
  try {
    await truncateAllAppTables(dbHandle);
    await seedRbacCatalogue(dbHandle.db);

    // 1. Argon2id hash/verify & bounded concurrency (maxConcurrency = 4)
    const passwordService = new PasswordService(config.auth.argon2);
    const argonSamples: number[] = [];
    let sampleHash = "";
    for (let i = 0; i < 6; i++) {
      const t0 = performance.now();
      sampleHash = await passwordService.hashPassword("Bench_Passphrase_Phase1G_2026_" + i);
      argonSamples.push(performance.now() - t0);
    }
    const tConc0 = performance.now();
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        passwordService.verifyPassword(sampleHash, "Bench_Passphrase_Phase1G_2026_5"),
      ),
    );
    const argon8ConcurrentMs = Number((performance.now() - tConc0).toFixed(2));

    // Seed 200 synthetic users + 1 owner + overlapping enforcements + expired abuse signals
    const now = new Date();
    const syntheticUsers = Array.from({ length: 200 }, (_, i) => ({
      id: randomUUID(),
      username: "bench_user_" + String(i).padStart(3, "0"),
      usernameNormalized: "bench_user_" + String(i).padStart(3, "0"),
      displayName: "Bench User " + i,
      accountStatus: "active",
      emailVerifiedAt: now,
    }));
    await dbHandle.db.insert(users).values(syntheticUsers);
    const ownerUser = syntheticUsers[0]!;
    const targetUser = syntheticUsers[1]!;

    const [ownerRole] = await dbHandle.db.select().from(roles).where(eq(roles.key, "owner")).limit(1);
    await dbHandle.db.insert(userRoles).values({
      userId: ownerUser.id,
      roleId: ownerRole!.id,
      assignedBy: ownerUser.id,
    });
    await dbHandle.db.insert(userEmails).values({
      userId: ownerUser.id,
      email: "bench_owner@example.test",
      emailNormalized: "bench_owner@example.test",
      isPrimary: true,
      verifiedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await dbHandle.db.insert(userAgeState).values({
      userId: ownerUser.id,
      dateOfBirth: "1990-01-01",
      ageBand: "adult",
      ageEligibility: "eligible_16_plus",
      ageAssuranceStatus: "self_declared",
    });

    // Seed 5 overlapping enforcements on targetUser
    await dbHandle.db.insert(accountEnforcements).values([
      {
        userId: targetUser.id,
        enforcementType: "warning",
        status: "active",
        violationCategory: "harassment",
        severityClass: "moderate",
        policyReason: "Bench warning",
        decisionRef: "ENF-BENCH-1",
        issuedByUserId: ownerUser.id,
        appealEligible: true,
        startsAt: now,
      },
      {
        userId: targetUser.id,
        enforcementType: "temporary_mute",
        status: "active",
        violationCategory: "harassment",
        severityClass: "moderate",
        policyReason: "Bench mute",
        decisionRef: "ENF-BENCH-2",
        issuedByUserId: ownerUser.id,
        appealEligible: true,
        startsAt: now,
        endsAt: new Date(now.getTime() + 3600_000),
      },
    ]);

    // 2. Session validation benchmark (50 iterations)
    const tokenService = new TokenService(config.auth.sessionSecret);
    const eligibility = new AccountEligibilityService({
      evaluateForLogin: async () => ({ required: false }),
    });
    const sessionService = new SessionService(dbHandle, tokenService, eligibility, config);
    const created = await dbHandle.db.transaction((tx) =>
      sessionService.createSessionInTx(tx, {
        userId: ownerUser.id,
        privilegeTier: "staff",
        scope: "standard",
        ip: "127.0.0.1",
        userAgent: "bench/1.0",
        mfaVerifiedAt: now,
        lastStepUpAt: now,
      }),
    );

    const sessionSamples: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      const validated = await sessionService.validateSession(created.rawToken);
      if (!validated) throw new Error("Session validation failed in benchmark");
      sessionSamples.push(performance.now() - t0);
    }

    // 3. RBAC live permission check benchmark (50 iterations)
    const rbacService = new RbacService(dbHandle, config);
    const rbacSamples: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      const snap = await rbacService.getLiveAuthorizationSnapshot(dbHandle.db, ownerUser.id);
      if (!snap.permissions.has("reports.queue")) throw new Error("Missing expected permission");
      rbacSamples.push(performance.now() - t0);
    }

    // 4. Admin account pagination benchmark (25 iterations across 200 accounts)
    const adminService = new AdminPortalService(dbHandle, config, rbacService, sessionService);
    const adminPageSamples: number[] = [];
    for (let i = 0; i < 25; i++) {
      const t0 = performance.now();
      const page = await adminService.searchAccounts({ q: "bench_user_", limit: 25, offset: (i % 4) * 25 });
      if (page.items.length !== 25) throw new Error("Unexpected page size");
      adminPageSamples.push(performance.now() - t0);
    }

    // 5. Enforcement effective-restriction resolution benchmark (50 iterations)
    const enforcementService = new AccountEnforcementService(dbHandle, config, rbacService);
    const enfSamples: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      const eff = await enforcementService.getEffectiveRestrictions(targetUser.id);
      if (eff.effectiveStatus !== "muted" && eff.activeEnforcements.length === 0) throw new Error("Expected muted effective restriction");
      enfSamples.push(performance.now() - t0);
    }

    // 6. Worker outbox v2 encryption + Retention purge batch benchmark (100 expired abuse signals)
    const outboxEncSamples: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      sealAuthOutboxEmailPayload({
        eventType: "auth.email_verification",
        idempotencyKey: "bench-outbox-" + i,
        outboxKeyRing: config.auth.outboxEncryption,
        content: {
          to: "bench@example.test",
          subject: "Bench",
          text: "Body " + i,
        },
      });
      outboxEncSamples.push(performance.now() - t0);
    }

    const createdEarlier = new Date(now.getTime() - 120_000);
    const expiredAt = new Date(now.getTime() - 60_000);
    await dbHandle.db.insert(accountAbuseSignals).values(
      Array.from({ length: 100 }, (_, i) => ({
        userId: syntheticUsers[i % 50]!.id,
        signalType: "shared_network_context",
        confidenceBand: "low",
        requiresHumanReview: true,
        autoActionProhibited: true,
        signalMeta: { bench: i },
        createdAt: createdEarlier,
        retentionExpiresAt: expiredAt,
        legalHold: false,
      })),
    );
    const purgeWorker = new RetentionPurgeWorker(dbHandle, { batchSize: 100 });
    const tPurge0 = performance.now();
    const purgeResult = await purgeWorker.processBatch(now);
    const purge100Ms = Number((performance.now() - tPurge0).toFixed(2));

    // 7. PostgreSQL connection pool utilization snapshot
    const poolStats = {
      totalCount: dbHandle.pool.totalCount,
      idleCount: dbHandle.pool.idleCount,
      waitingCount: dbHandle.pool.waitingCount,
    };
    const [pgConnRow] = await dbHandle.db.execute(
      sql\`SELECT count(*)::int AS active_conns FROM pg_stat_activity WHERE datname = current_database()\`,
    ).then((r) => r.rows as Array<{ active_conns: number }>);

    console.log(JSON.stringify({
      environment: "local_workstation_disposable_docker_pg_redis",
      disclaimer: "Local bounded benchmark ONLY — NOT a production capacity estimate.",
      argon2idSingleHash: summarize(argonSamples),
      argon2id8ConcurrentVerificationsTotalMs: argon8ConcurrentMs,
      sessionValidation: summarize(sessionSamples),
      rbacLivePermissionCheck: summarize(rbacSamples),
      adminAccountPagination25of200: summarize(adminPageSamples),
      enforcementEffectiveRestrictions: summarize(enfSamples),
      outboxV2AesGcmEncrypt: summarize(outboxEncSamples),
      retentionPurge100ExpiredSignals: {
        durationMs: purge100Ms,
        abuseSignalsDeleted: purgeResult.abuseSignalsDeleted,
        auditRecorded: purgeResult.auditRecorded,
      },
      databasePoolUtilization: {
        ...poolStats,
        pgStatActivityConns: pgConnRow?.active_conns ?? null,
      },
    }, null, 2));
  } finally {
    await dbHandle.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

const child = spawn("pnpm", ["--filter", "@retro-social/api", "exec", "tsx", "-e", script], {
  cwd: REPO_ROOT,
  env: {
    ...process.env,
    APP_ENV: "test",
    NODE_ENV: "test",
    TEST_DATABASE_URL,
    DATABASE_URL: TEST_DATABASE_URL,
  },
  stdio: "inherit",
});

child.on("close", (code) => process.exit(code ?? 1));
