#!/usr/bin/env node
/**
 * Phase 1G Browser-Level Integration Test Orchestrator.
 *
 * - Operates strictly against disposable local/CI TEST_DATABASE_URL, Redis, and loopback Mailpit.
 * - Never touches hosted Supabase, never uses real user data, never modifies existing .env files.
 * - Spawns built API (`apps/api/dist/main.mjs`), built Worker (`apps/worker/dist/main.mjs`),
 *   and built Next.js Web (`apps/web`, `next start`), executes Playwright Chromium tests,
 *   and cleanly terminates all child processes on exit.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const MAILPIT_API_URL = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const SMTP_HOST = process.env.LOCAL_SMTP_HOST ?? "127.0.0.1";
const SMTP_PORT = process.env.LOCAL_SMTP_PORT ?? "1025";

const OWNER_USERNAME = "e2e_owner_01";
const OWNER_EMAIL = "e2e_owner_01@example.test";
const OWNER_PASSWORD = "Owner_Phase1G_Secure_Passphrase_2026!";
const FORUM_MOD_USERNAME = "e2e_forum_mod";
const FORUM_MOD_EMAIL = "e2e_forum_mod@example.test";
const FORUM_MOD_PASSWORD = "ForumMod_Phase7_Secure_Pass_2026!";
const P8_ADMIN_USERNAME = "e2e_p8_admin";
const P8_ADMIN_EMAIL = "e2e_p8_admin@example.test";
const P8_ADMIN_PASSWORD = "Phase8Admin_Secure_Pass_2026!";
const P10_SUPPORTER_USERNAME = "e2e_p10_supporter";
const P10_SUPPORTER_EMAIL = "e2e_p10_supporter@example.test";
const P10_SUPPORTER_PASSWORD = "Phase10Supporter_Secure_Pass_2026!";
const P10_FINANCE_USERNAME = "e2e_p10_finance";
const P10_FINANCE_EMAIL = "e2e_p10_finance@example.test";
const P10_FINANCE_PASSWORD = "Phase10Finance_Secure_Pass_2026!";
const P10_MOD_USERNAME = "e2e_p10_mod";
const P10_MOD_EMAIL = "e2e_p10_mod@example.test";
const P10_MOD_PASSWORD = "Phase10Mod_Secure_Pass_2026!";
const P11_ADMIN_USERNAME = "e2e_p11_admin";
const P11_ADMIN_EMAIL = "e2e_p11_admin@example.test";
const P11_ADMIN_PASSWORD = "Phase11Admin_Secure_Pass_2026!";
const P11_MOD_USERNAME = "e2e_p11_mod";
const P11_MOD_EMAIL = "e2e_p11_mod@example.test";
const P11_MOD_PASSWORD = "Phase11Mod_Secure_Pass_2026!";
const P12_OWNER_USERNAME = "e2e_p12_owner";
const P12_OWNER_EMAIL = "e2e_p12_owner@example.test";
const P12_OWNER_PASSWORD = "Phase12Owner_Secure_Pass_2026!";
const P12_MOD_USERNAME = "e2e_p12_mod";
const P12_MOD_EMAIL = "e2e_p12_mod@example.test";
const P12_MOD_PASSWORD = "Phase12Mod_Secure_Pass_2026!";

const SHARED_ENV = {
  ...process.env,
  APP_ENV: "local",
  NODE_ENV: "development",
  DATABASE_URL: TEST_DATABASE_URL,
  TEST_DATABASE_URL,
  REDIS_URL,
  SESSION_SECRET: "e2e_local_only_session_secret_0123456789abcdef",
  RATE_LIMIT_KEY_SECRET: `e2e_rl_${randomBytes(20).toString("hex")}`,
  OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
  OUTBOX_ACTIVE_KEY_VERSION: "outbox-e2e-v1",
  OUTBOX_ENCRYPTION_KEYS: `outbox-e2e-v1:${"aa".repeat(32)}`,
  MFA_ENCRYPTION_PROVIDER: "local_key_ring",
  MFA_ACTIVE_KEY_VERSION: "mfa-e2e-v1",
  MFA_ENCRYPTION_KEYS: `mfa-e2e-v1:${"bb".repeat(32)}`,
  MSG_KMS_PROVIDER: "local_key_ring",
  MSG_ACTIVE_KEY_VERSION: "msg-e2e-v1",
  MSG_ENCRYPTION_KEYS: `msg-e2e-v1:${"cc".repeat(32)}`,
  MSG_SEARCH_HMAC_SECRET: "e2e_local_only_msg_search_hmac_secret_0123456789abcdef",
  COMMUNITY_CREATION_ELIGIBILITY_MODE: "local_trust_only",
  REALTIME_OUTBOX_WORKER_INTERVAL_MS: "500",
  MODERATION_WORKER_INTERVAL_MS: "500",
  PUBLIC_ORIGIN: "http://127.0.0.1:3100",
  SANDBOX_ORIGIN: "http://127.0.0.1:3005",
  NEXT_PUBLIC_SANDBOX_ORIGIN: "http://127.0.0.1:3005",
  SANDBOX_PORT: "3005",
  SANDBOX_API_INTERNAL_ORIGIN: "http://127.0.0.1:3001",
  SANDBOX_FRAME_ANCESTORS:
    "'self' http://127.0.0.1:3100 http://localhost:3100 http://127.0.0.1:3000",
  SANDBOX_IMG_SRC_ORIGINS:
    "'self' http://127.0.0.1:3001 http://127.0.0.1:3100 http://127.0.0.1:9090",
  SANDBOX_RENDER_SIGNING_SECRET: "e2e_local_only_sandbox_render_signing_secret_0123456789abcdef",
  API_PUBLIC_ORIGIN: "http://127.0.0.1:3001",
  CORS_ORIGINS: "http://127.0.0.1:3100",
  API_INTERNAL_ORIGIN: "http://127.0.0.1:3001",
  API_PORT: "3001",
  S3_ENDPOINT: "http://127.0.0.1:9090",
  S3_ACCESS_KEY_ID: "local_dev_only_s3",
  S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
  MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
  EMAIL_PROVIDER: "local_mailpit",
  LOCAL_SMTP_HOST: SMTP_HOST,
  LOCAL_SMTP_PORT: SMTP_PORT,
  LOCAL_MAILPIT_API_URL: MAILPIT_API_URL,
  PUBLIC_REGISTRATION_ENABLED: "true",
  RETENTION_PURGE_ENABLED: "false",
  COOKIE_SECURE: "false",
  RATE_LIMIT_REGISTER_PER_IP_HOUR: "100",
  RATE_LIMIT_LOGIN_PER_IP_HOUR: "200",
  RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "100",
  RATE_LIMIT_PASSWORD_RESET_PER_IP_HOUR: "50",
  RATE_LIMIT_PASSWORD_RESET_PER_IDENTIFIER_HOUR: "50",
  RATE_LIMIT_EMAIL_VERIFY_SUBMIT_PER_IP_HOUR: "100",
  RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR: "200",
  RATE_LIMIT_MFA_VERIFY_PER_IP_HOUR: "100",
  RATE_LIMIT_MFA_VERIFY_PER_ACCOUNT_15M: "50",
  E2E_BASE_URL: "http://127.0.0.1:3100",
  E2E_OWNER_USERNAME: OWNER_USERNAME,
  E2E_OWNER_PASSWORD: OWNER_PASSWORD,
  E2E_FORUM_MOD_USERNAME: FORUM_MOD_USERNAME,
  E2E_FORUM_MOD_PASSWORD: FORUM_MOD_PASSWORD,
  E2E_P8_ADMIN_USERNAME: P8_ADMIN_USERNAME,
  E2E_P8_ADMIN_PASSWORD: P8_ADMIN_PASSWORD,
  E2E_P10_SUPPORTER_USERNAME: P10_SUPPORTER_USERNAME,
  E2E_P10_SUPPORTER_PASSWORD: P10_SUPPORTER_PASSWORD,
  E2E_P10_FINANCE_USERNAME: P10_FINANCE_USERNAME,
  E2E_P10_FINANCE_PASSWORD: P10_FINANCE_PASSWORD,
  E2E_P10_MOD_USERNAME: P10_MOD_USERNAME,
  E2E_P10_MOD_PASSWORD: P10_MOD_PASSWORD,
  E2E_P11_ADMIN_USERNAME: P11_ADMIN_USERNAME,
  E2E_P11_ADMIN_PASSWORD: P11_ADMIN_PASSWORD,
  E2E_P11_MOD_USERNAME: P11_MOD_USERNAME,
  E2E_P11_MOD_PASSWORD: P11_MOD_PASSWORD,
  E2E_P12_OWNER_USERNAME: P12_OWNER_USERNAME,
  E2E_P12_OWNER_PASSWORD: P12_OWNER_PASSWORD,
  E2E_P12_MOD_USERNAME: P12_MOD_USERNAME,
  E2E_P12_MOD_PASSWORD: P12_MOD_PASSWORD,
  NEXT_TELEMETRY_DISABLED: "1",
};

function runCmd(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: REPO_ROOT,
      env: SHARED_ENV,
      stdio: ["pipe", "inherit", "inherit"],
      ...opts,
    });
    if (opts.stdinInput) {
      child.stdin.write(opts.stdinInput);
      child.stdin.end();
    }
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

async function waitForHttp(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function clearMailpit() {
  try {
    await fetch(`${MAILPIT_API_URL}/api/v1/messages`, { method: "DELETE" });
  } catch {
    // non-fatal if Mailpit has no messages
  }
}

async function main() {
  const children = [];
  const cleanup = () => {
    for (const c of children) {
      if (!c.killed) {
        c.kill("SIGTERM");
      }
    }
  };
  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(143);
  });

  try {
    console.log(
      "[e2e] 1/4 Preparing disposable test DB (migrate + truncate + seed policies + owner bootstrap)...",
    );
    await clearMailpit();
    await runCmd(
      "pnpm",
      [
        "--filter",
        "@retro-social/db",
        "exec",
        "tsx",
        "-e",
        `
      import { createMigratedTestDb, truncateAllAppTables } from "./src/test-utils.ts";
      import { legalPolicies } from "./src/index.ts";
      import { seedRbacCatalogue } from "./src/client.ts";
      import { seedPhase5Catalogue } from "./src/phase5-seed.ts";
      import { seedPhase6Catalogue } from "./src/phase6-seed.ts";
      import { seedPhase7ForumCatalogue } from "./src/phase7-seed.ts";
      import { seedPhase8CommunitiesAndMessaging } from "./src/phase8-seed.ts";
      import { seedPhase9Progression } from "./src/phase9-seed.ts";
      import { seedPhase10Catalogue } from "./src/phase10-seed.ts";
      (async () => {
        const db = await createMigratedTestDb(process.env.TEST_DATABASE_URL);
        await truncateAllAppTables(db);
        await seedRbacCatalogue(db.db);
        await seedPhase5Catalogue(db.pool);
        await seedPhase6Catalogue(db.pool);
        await seedPhase7ForumCatalogue(db.pool);
        await seedPhase8CommunitiesAndMessaging(db.db, { localEligibilityMode: true });
        await seedPhase9Progression(db.db);
        await seedPhase10Catalogue(db.db, { environment: "local" });
        await db.db.insert(legalPolicies).values([
          { policyType: "terms_of_service", policyVersion: "2026-12-01", effectiveAt: new Date("2026-12-01T00:00:00Z") },
          { policyType: "privacy_policy", policyVersion: "2026-12-01", effectiveAt: new Date("2026-12-01T00:00:00Z") },
          { policyType: "community_standards", policyVersion: "2026-12-01", effectiveAt: new Date("2026-12-01T00:00:00Z") }
        ]).onConflictDoNothing();
        await db.close();
      })().catch((err) => { console.error(err); process.exit(1); });
      `,
      ],
      { env: { ...SHARED_ENV, APP_ENV: "test", NODE_ENV: "test" } },
    );

    await runCmd(
      "pnpm",
      [
        "--filter",
        "@retro-social/api",
        "owner:bootstrap",
        "--username",
        OWNER_USERNAME,
        "--email",
        OWNER_EMAIL,
        "--dob",
        "1989-03-10",
        "--display-name",
        "E2E Platform Owner",
        "--password-stdin",
      ],
      {
        env: { ...SHARED_ENV, APP_ENV: "test", NODE_ENV: "test" },
        stdinInput: `${OWNER_PASSWORD}\n`,
      },
    );

    await runCmd(
      "pnpm",
      [
        "--filter",
        "@retro-social/api",
        "exec",
        "tsx",
        "-e",
        `
      import { createDb, eq } from "@retro-social/db/client";
      import { ageAssuranceRecords, credentials, evaluateAgeState, mfaFactors, roleAssignmentHistory, roles, userAgeState, userEmails, userRoles, users } from "@retro-social/db";
      import { PasswordService } from "./src/auth/password.service.ts";
      (async () => {
        const db = createDb({ connectionString: process.env.TEST_DATABASE_URL });
        const pwService = new PasswordService({
          memoryKiB: 19456,
          timeCost: 2,
          parallelism: 1,
          maxConcurrency: 4,
          maxQueueWaitMs: 5000,
          maxVerifyMemoryKiB: 131072,
          maxVerifyTimeCost: 6,
          maxVerifyParallelism: 4,
          minPasswordLength: 15,
          maxPasswordLength: 128,
          maxPasswordBytes: 1024,
        });
        const passwordHash = await pwService.hashPassword(process.env.E2E_FORUM_MOD_PASSWORD);
        const now = new Date();
        const ageEval = evaluateAgeState({ dateOfBirth: "1990-05-15", asOfDate: now, manualAgeLock: false });
        const [modRole] = await db.db.select().from(roles).where(eq(roles.key, "moderator")).limit(1);
        const [u] = await db.db.insert(users).values({
          username: process.env.E2E_FORUM_MOD_USERNAME,
          usernameNormalized: process.env.E2E_FORUM_MOD_USERNAME.toLowerCase(),
          displayName: "E2E Forum Moderator",
          accountStatus: "active",
          emailVerifiedAt: now,
          createdAt: now,
          updatedAt: now,
        }).returning({ id: users.id });
        await db.db.insert(userEmails).values({
          userId: u.id,
          email: "${FORUM_MOD_EMAIL}",
          emailNormalized: "${FORUM_MOD_EMAIL}",
          isPrimary: true,
          verifiedAt: now,
          createdAt: now,
          updatedAt: now,
        });
        await db.db.insert(userAgeState).values({
          userId: u.id,
          dateOfBirth: "1990-05-15",
          ageEligibility: ageEval.ageEligibility,
          ageBand: ageEval.ageBand,
          ageAssuranceStatus: "self_declared",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: ageEval.ageRestrictions,
          manualAgeLock: false,
          reconciledAt: now,
          createdAt: now,
          updatedAt: now,
        });
        await db.db.insert(credentials).values({
          userId: u.id,
          passwordHash,
          passwordAlgo: "argon2id",
          passwordChangedAt: now,
          failedLoginCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        await db.db.insert(userRoles).values({
          userId: u.id,
          roleId: modRole.id,
          assignedAt: now,
          assignedByUserId: null,
        });
        await db.db.insert(roleAssignmentHistory).values({
          actorUserId: null,
          subjectUserId: u.id,
          roleId: modRole.id,
          action: "grant",
          reason: "e2e_phase7_forum_moderator_seed",
          createdAt: now,
        });
        await db.db.insert(mfaFactors).values({
          userId: u.id,
          method: "totp",
          secretEncrypted: null,
          keyVersion: null,
          verifiedAt: null,
          required: true,
          createdAt: now,
          updatedAt: now,
        });
        // Seed dedicated Phase 8 E2E Admin (independent of Phase 1 owner & Phase 7 mod MFA state)
        const p8PasswordHash = await pwService.hashPassword(process.env.E2E_P8_ADMIN_PASSWORD);
        const [adminRole] = await db.db.select().from(roles).where(eq(roles.key, "admin")).limit(1);
        const [p8u] = await db.db.insert(users).values({
          username: process.env.E2E_P8_ADMIN_USERNAME,
          usernameNormalized: process.env.E2E_P8_ADMIN_USERNAME.toLowerCase(),
          displayName: "E2E Phase 8 Admin",
          accountStatus: "active",
          emailVerifiedAt: now,
          createdAt: now,
          updatedAt: now,
        }).returning({ id: users.id });
        await db.db.insert(userEmails).values({
          userId: p8u.id,
          email: "${P8_ADMIN_EMAIL}",
          emailNormalized: "${P8_ADMIN_EMAIL}",
          isPrimary: true,
          verifiedAt: now,
          createdAt: now,
          updatedAt: now,
        });
        await db.db.insert(userAgeState).values({
          userId: p8u.id,
          dateOfBirth: "1990-05-15",
          ageEligibility: ageEval.ageEligibility,
          ageBand: ageEval.ageBand,
          ageAssuranceStatus: "self_declared",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: ageEval.ageRestrictions,
          manualAgeLock: false,
          reconciledAt: now,
          createdAt: now,
          updatedAt: now,
        });
        await db.db.insert(credentials).values({
          userId: p8u.id,
          passwordHash: p8PasswordHash,
          passwordAlgo: "argon2id",
          passwordChangedAt: now,
          failedLoginCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        await db.db.insert(userRoles).values({
          userId: p8u.id,
          roleId: adminRole.id,
          assignedAt: now,
          assignedByUserId: null,
        });
        await db.db.insert(roleAssignmentHistory).values({
          actorUserId: null,
          subjectUserId: p8u.id,
          roleId: adminRole.id,
          action: "grant",
          reason: "e2e_phase8_admin_seed",
          createdAt: now,
        });
        await db.db.insert(mfaFactors).values({
          userId: p8u.id,
          method: "totp",
          secretEncrypted: null,
          keyVersion: null,
          verifiedAt: null,
          required: true,
          createdAt: now,
          updatedAt: now,
        });
        // Seed Phase 10 independent E2E accounts (verified adult supporter, owner finance admin, non-finance moderator)
        const [ownerRole] = await db.db.select().from(roles).where(eq(roles.key, "owner")).limit(1);
        const seedP10User = async (opts) => {
          const hash = await pwService.hashPassword(opts.password);
          const [row] = await db.db.insert(users).values({
            username: opts.username,
            usernameNormalized: opts.username.toLowerCase(),
            displayName: opts.displayName,
            accountStatus: "active",
            emailVerifiedAt: now,
            createdAt: now,
            updatedAt: now,
          }).returning({ id: users.id });
          await db.db.insert(userEmails).values({
            userId: row.id,
            email: opts.email,
            emailNormalized: opts.email,
            isPrimary: true,
            verifiedAt: now,
            createdAt: now,
            updatedAt: now,
          });
          const [assurance] = await db.db.insert(ageAssuranceRecords).values({
            userId: row.id,
            provider: "synthetic_local",
            status: "verified",
            confidence: 99,
            evidenceMeta: { e2e: true },
          }).returning({ id: ageAssuranceRecords.id });
          const verifiedAgeEval = evaluateAgeState({
            dateOfBirth: "1990-05-15",
            ageAssuranceStatus: "verified",
            ageAssuranceConfidence: 99,
            verifiedAssuranceRecordId: assurance.id,
            asOfDate: now,
            manualAgeLock: false,
          });
          await db.db.insert(userAgeState).values({
            userId: row.id,
            dateOfBirth: "1990-05-15",
            ageEligibility: verifiedAgeEval.ageEligibility,
            ageBand: verifiedAgeEval.ageBand,
            ageAssuranceStatus: verifiedAgeEval.ageAssuranceStatus,
            ageAssuranceConfidence: verifiedAgeEval.ageAssuranceConfidence,
            verifiedAssuranceRecordId: assurance.id,
            ageRestrictions: verifiedAgeEval.ageRestrictions,
            manualAgeLock: false,
            reconciledAt: now,
            createdAt: now,
            updatedAt: now,
          });
          await db.db.insert(credentials).values({
            userId: row.id,
            passwordHash: hash,
            passwordAlgo: "argon2id",
            passwordChangedAt: now,
            failedLoginCount: 0,
            createdAt: now,
            updatedAt: now,
          });
          if (opts.roleId) {
            await db.db.insert(userRoles).values({
              userId: row.id,
              roleId: opts.roleId,
              assignedAt: now,
              assignedByUserId: null,
            });
            await db.db.insert(mfaFactors).values({
              userId: row.id,
              method: "totp",
              secretEncrypted: null,
              keyVersion: null,
              verifiedAt: null,
              required: true,
              createdAt: now,
              updatedAt: now,
            });
          }
        };
        await seedP10User({
          username: process.env.E2E_P10_SUPPORTER_USERNAME,
          email: "${P10_SUPPORTER_EMAIL}",
          displayName: "E2E Phase 10 Supporter",
          password: process.env.E2E_P10_SUPPORTER_PASSWORD,
          roleId: null,
        });
        await seedP10User({
          username: process.env.E2E_P10_FINANCE_USERNAME,
          email: "${P10_FINANCE_EMAIL}",
          displayName: "E2E Phase 10 Finance Owner",
          password: process.env.E2E_P10_FINANCE_PASSWORD,
          roleId: ownerRole.id,
        });
        await seedP10User({
          username: process.env.E2E_P10_MOD_USERNAME,
          email: "${P10_MOD_EMAIL}",
          displayName: "E2E Phase 10 Moderator",
          password: process.env.E2E_P10_MOD_PASSWORD,
          roleId: modRole.id,
        });
        // Phase 11 admin-expansion E2E accounts (dedicated so MFA enrolment is not shared with Phase 10 specs)
        await seedP10User({
          username: process.env.E2E_P11_ADMIN_USERNAME,
          email: "${P11_ADMIN_EMAIL}",
          displayName: "E2E Phase 11 Owner",
          password: process.env.E2E_P11_ADMIN_PASSWORD,
          roleId: ownerRole.id,
        });
        await seedP10User({
          username: process.env.E2E_P11_MOD_USERNAME,
          email: "${P11_MOD_EMAIL}",
          displayName: "E2E Phase 11 Moderator",
          password: process.env.E2E_P11_MOD_PASSWORD,
          roleId: modRole.id,
        });
        // Phase 12 operational-departments E2E accounts (dedicated MFA enrolment, same reason as above)
        await seedP10User({
          username: process.env.E2E_P12_OWNER_USERNAME,
          email: "${P12_OWNER_EMAIL}",
          displayName: "E2E Phase 12 Owner",
          password: process.env.E2E_P12_OWNER_PASSWORD,
          roleId: ownerRole.id,
        });
        await seedP10User({
          username: process.env.E2E_P12_MOD_USERNAME,
          email: "${P12_MOD_EMAIL}",
          displayName: "E2E Phase 12 Moderator",
          password: process.env.E2E_P12_MOD_PASSWORD,
          roleId: modRole.id,
        });
        await db.close();
      })().catch((err) => { console.error(err); process.exit(1); });
      `,
      ],
      { env: { ...SHARED_ENV, APP_ENV: "test", NODE_ENV: "test" } },
    );

    console.log("[e2e] 2/4 Starting built API, Worker, and Next.js Web servers...");
    const apiProc = spawn("node", ["apps/api/dist/main.mjs"], {
      cwd: REPO_ROOT,
      env: SHARED_ENV,
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.push(apiProc);
    apiProc.stderr.on("data", (d) => process.stderr.write(`[api:err] ${d}`));
    apiProc.stdout.on("data", (d) => {
      const s = String(d);
      if (s.includes('"severity":"error"') || s.includes('"severity":"warn"')) {
        process.stderr.write(`[api] ${s}`);
      }
    });

    const workerProc = spawn("node", ["apps/worker/dist/main.mjs"], {
      cwd: REPO_ROOT,
      env: SHARED_ENV,
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.push(workerProc);
    workerProc.stderr.on("data", (d) => process.stderr.write(`[worker:err] ${d}`));
    workerProc.stdout.on("data", (d) => {
      const s = String(d);
      if (s.includes('"severity":"error"') || s.includes('"severity":"warn"')) {
        process.stderr.write(`[worker] ${s}`);
      }
    });

    const sandboxProc = spawn("node", ["apps/sandbox-renderer/dist/server.js"], {
      cwd: REPO_ROOT,
      env: SHARED_ENV,
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.push(sandboxProc);
    sandboxProc.stderr.on("data", (d) => process.stderr.write(`[sandbox:err] ${d}`));

    const webProc = spawn(
      "pnpm",
      ["--filter", "@retro-social/web", "exec", "next", "start", "-H", "127.0.0.1", "-p", "3100"],
      {
        cwd: REPO_ROOT,
        env: SHARED_ENV,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    children.push(webProc);
    webProc.stderr.on("data", (d) => process.stderr.write(`[web] ${d}`));

    await waitForHttp("http://127.0.0.1:3001/v1/health");
    await waitForHttp("http://127.0.0.1:3005/health");
    await waitForHttp("http://127.0.0.1:3100/");

    console.log("[e2e] 3/4 Running Playwright headless Chromium E2E suite...");
    await runCmd("pnpm", [
      "--filter",
      "@retro-social/web",
      "exec",
      "playwright",
      "test",
      ...process.argv.slice(2),
    ]);

    console.log("[e2e] 4/4 Browser E2E suite passed!");
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error("[e2e] FAILED:", err);
  process.exit(1);
});
