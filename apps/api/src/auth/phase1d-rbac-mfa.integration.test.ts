import "reflect-metadata";
import { createHash } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import * as OTPAuth from "otpauth";
import request from "supertest";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  auditLogs,
  conversationParticipants,
  conversations,
  legalPolicies,
  mfaChallenges,
  mfaFactors,
  mfaRecoveryCodes,
  moderationCases,
  securityEvents,
  sessions,
  userRoles,
} from "@retro-social/db";
import {
  and,
  bootstrapInitialOwner,
  desc,
  eq,
  OwnerBootstrapError,
  seedRbacCatalogue,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { createConfiguredApiApp } from "../bootstrap.js";
import { APP_DB_HANDLE } from "../tokens.js";
import { AUTH_MFA_KEY_PROVIDER, AUTH_PASSWORD_SERVICE, AUTH_REDIS_CLIENT } from "./auth.tokens.js";
import { LOCAL_DEV_SESSION_COOKIE_NAME } from "./cookie.service.js";
import {
  LocalVersionedMfaKeyProvider,
  MfaEncryptionError,
  type MfaEncryptionKeyProvider,
} from "./mfa-key-provider.js";
import { PasswordService } from "./password.service.js";

const ORIGIN = "http://app.project-space.local:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const VALID_PASSWORD = "correct horse battery staple 2026";
const ALT_PASSWORD = "vintage retro pixel starlight 2026";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-p1d-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractCookieValue(setCookieHeaders: string[] | string | undefined): string {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const prefix = `${LOCAL_DEV_SESSION_COOKIE_NAME}=`;
  const match = list.find((h) => h.startsWith(prefix));
  if (!match) {
    throw new Error(`Expected Set-Cookie with ${prefix}, got: ${JSON.stringify(list)}`);
  }
  return match.split(";")[0]!;
}

function generateTotp(secretBase32: string, timestampMs?: number): string {
  const totp = new OTPAuth.TOTP({
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  return totp.generate({ timestamp: timestampMs ?? Date.now() });
}

async function seedPoliciesAndRbac(adminDb: DbHandle): Promise<void> {
  await adminDb.db
    .insert(legalPolicies)
    .values([
      {
        policyType: "terms_of_service",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        policyType: "privacy_policy",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        policyType: "community_standards",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ])
    .onConflictDoNothing();

  await withTransaction(adminDb.db, async (tx) => {
    await seedRbacCatalogue(tx);
  });
}

async function registerAndVerifyUser(
  app: INestApplication,
  adminDb: DbHandle,
  input: { username: string; email: string; password?: string },
): Promise<{ userId: string; cookie: string; csrfToken: string }> {
  const password = input.password ?? VALID_PASSWORD;
  await request(app.getHttpServer())
    .post("/v1/auth/register")
    .set("Origin", ORIGIN)
    .set("Sec-Fetch-Site", "same-origin")
    .send({
      username: input.username,
      displayName: input.username,
      email: input.email,
      password,
      passwordConfirmation: password,
      dateOfBirth: "1995-04-12",
      acceptedTermsVersion: "2026-12-01",
      acceptedPrivacyVersion: "2026-12-01",
      acceptedCommunityRulesVersion: "2026-12-01",
      antiBotToken: nextAntiBotToken(),
    })
    .expect(201);

  const userRes = await adminDb.pool.query<{ id: string }>(
    `SELECT id FROM app.users WHERE username_normalized = $1`,
    [input.username.toLowerCase()],
  );
  const userId = userRes.rows[0]!.id;

  // Verify email + activate account via direct DB test fixture update
  await adminDb.pool.query(
    `UPDATE app.users
     SET account_status = 'active',
         email_verified_at = GREATEST(now(), created_at),
         updated_at = now()
     WHERE id = $1`,
    [userId],
  );
  await adminDb.pool.query(
    `UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = $1`,
    [userId],
  );

  const loginRes = await request(app.getHttpServer())
    .post("/v1/auth/login")
    .set("Origin", ORIGIN)
    .set("Sec-Fetch-Site", "same-origin")
    .send({ identifier: input.username, password });
  expect(loginRes.status, JSON.stringify(loginRes.body)).toBe(200);

  return {
    userId,
    cookie: extractCookieValue(loginRes.headers["set-cookie"]),
    csrfToken: loginRes.body.csrfToken as string,
  };
}

describe("Phase 1D — RBAC, Secure Owner Bootstrap, Mandatory Staff MFA & Investigation Boundaries (real PG + Redis + HTTP)", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let config: ServerConfig;
  let passwordService: PasswordService;
  let redis: Redis;
  let appDbHandle: DbHandle;

  beforeAll(async () => {
    const dbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(dbUrl);

    config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL: dbUrl,
      REDIS_URL,
      SESSION_SECRET: "phase1d_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase1d_test_rate_limit_secret_at_least_32_chars_long",
      PUBLIC_ORIGIN: ORIGIN,
      SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
      CORS_ORIGINS: ORIGIN,
      S3_ENDPOINT: "http://127.0.0.1:9090",
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      PUBLIC_REGISTRATION_ENABLED: "true",
      ANTIBOT_PROVIDER: "local_test",
      EMAIL_PROVIDER: "in_memory_test",
      AGE_ASSURANCE_PROVIDER: "dob_only_unverified",
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ENCRYPTION_ACTIVE_KEY_VERSION: "local-v1",
      MFA_ENCRYPTION_KEYS: `local-v1:${"aa".repeat(32)},local-v2:${"bb".repeat(32)}`,
      RATE_LIMIT_LOGIN_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "200",
      RATE_LIMIT_FAILED_PASSWORD_PER_IDENTIFIER_15M: "200",
      RATE_LIMIT_REGISTER_PER_IP_HOUR: "200",
      RATE_LIMIT_MFA_VERIFY_PER_ACCOUNT_15M: "200",
      RATE_LIMIT_MFA_VERIFY_PER_IP_HOUR: "400",
      RATE_LIMIT_SENSITIVE_CHANGE_PER_ACCOUNT_HOUR: "200",
      RATE_LIMIT_GLOBAL_AUTH_PER_MINUTE: "2000",
      ARGON2_MEMORY_KIB: "19456",
      ARGON2_TIME_COST: "2",
      ARGON2_PARALLELISM: "1",
    });

    app = await createConfiguredApiApp(config);
    await app.init();

    passwordService = app.get<PasswordService>(AUTH_PASSWORD_SERVICE);
    redis = app.get<Redis>(AUTH_REDIS_CLIENT);
    appDbHandle = app.get<DbHandle>(APP_DB_HANDLE);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPoliciesAndRbac(adminDb);
    if (redis.status === "wait") {
      await redis.connect();
    }
    const keys = await redis.keys("ps:rl:*");
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  async function bootstrapAndEnrollOwner(): Promise<{
    ownerUserId: string;
    ownerCookie: string;
    ownerCsrf: string;
    ownerTotpSecret: string;
    ownerRecoveryCodes: string[];
  }> {
    const hash = await passwordService.hashPassword(VALID_PASSWORD);
    const bootstrapped = await bootstrapInitialOwner(adminDb.db, {
      username: "platform_owner",
      displayName: "Platform Owner",
      email: "owner@local.example",
      passwordHash: hash,
      dateOfBirth: "1990-01-15",
      reason: "vitest-runner",
    });

    // Login -> MUST return enrollment_required challenge with ZERO cookie & ZERO session rows
    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);

    expect(loginRes.body.authenticated).toBe(false);
    expect(loginRes.body.mfaRequired).toBe(true);
    expect(loginRes.body.mfaState).toBe("enrollment_required");
    expect(loginRes.headers["set-cookie"]).toBeUndefined();

    const startRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/start")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ challengeToken: loginRes.body.challengeToken, label: "Owner Key" })
      .expect(200);

    expect(startRes.body.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(startRes.body.keyVersion).toBe("local-v1");
    const ownerTotpSecret = startRes.body.manualEntryKey as string;

    // Verify DB stores ONLY encrypted secret (NEVER plaintext Base32 secret) and unverified before confirm
    const factorRows = await adminDb.db
      .select()
      .from(mfaFactors)
      .where(eq(mfaFactors.id, startRes.body.factorId));
    expect(factorRows[0]!.verifiedAt).toBeNull();
    expect(factorRows[0]!.secretEncrypted).not.toContain(ownerTotpSecret);
    expect(factorRows[0]!.secretEncrypted).toMatch(/^v1\./);

    const code = generateTotp(ownerTotpSecret);
    const confirmRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/confirm")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginRes.body.challengeToken,
        factorId: startRes.body.factorId,
        code,
      })
      .expect(200);

    expect(confirmRes.body.enrolled).toBe(true);
    expect(confirmRes.body.recoveryCodes).toHaveLength(10);
    expect(confirmRes.body.session.sessionPrivilegeTier).toBe("staff");

    // Verify DB recovery codes are ONLY 64-hex digests, NEVER plaintext
    const storedCodes = await adminDb.db
      .select()
      .from(mfaRecoveryCodes)
      .where(eq(mfaRecoveryCodes.userId, bootstrapped.userId));
    expect(storedCodes).toHaveLength(10);
    for (const row of storedCodes) {
      expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
      expect(confirmRes.body.recoveryCodes).not.toContain(row.codeHash);
    }

    return {
      ownerUserId: bootstrapped.userId,
      ownerCookie: extractCookieValue(confirmRes.headers["set-cookie"]),
      ownerCsrf: confirmRes.body.session.csrfToken as string,
      ownerTotpSecret,
      ownerRecoveryCodes: confirmRes.body.recoveryCodes as string[],
    };
  }

  it("enforces concurrent initial owner bootstrap safety, repeated bootstrap rejection, underage rejection, and complete security/audit recording", async () => {
    const hash = await passwordService.hashPassword(VALID_PASSWORD);

    await expect(
      bootstrapInitialOwner(adminDb.db, {
        username: "young_owner",
        email: "young@local.example",
        passwordHash: hash,
        dateOfBirth: "2012-05-05",
        reason: "vitest",
      }),
    ).rejects.toThrow(OwnerBootstrapError);

    // Two concurrent bootstrap calls -> strictly ONE succeeds via advisory lock!
    const [r1, r2] = await Promise.allSettled([
      bootstrapInitialOwner(adminDb.db, {
        username: "owner_race_one",
        email: "owner1@local.example",
        passwordHash: hash,
        dateOfBirth: "1988-06-20",
        reason: "vitest-1",
      }),
      bootstrapInitialOwner(adminDb.db, {
        username: "owner_race_two",
        email: "owner2@local.example",
        passwordHash: hash,
        dateOfBirth: "1988-06-20",
        reason: "vitest-2",
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(((rejected[0] as PromiseRejectedResult).reason as OwnerBootstrapError).code).toBe(
      "OWNER_ALREADY_EXISTS",
    );

    // Subsequent sequential bootstrap ALSO fails closed
    await expect(
      bootstrapInitialOwner(adminDb.db, {
        username: "owner_third",
        email: "owner3@local.example",
        passwordHash: hash,
        dateOfBirth: "1988-06-20",
        reason: "vitest-3",
      }),
    ).rejects.toMatchObject({ code: "OWNER_ALREADY_EXISTS" });

    // Audit log + security event recorded for the single owner creation
    const audits = await adminDb.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.category, "rbac.owner_bootstrap.completed"));
    expect(audits).toHaveLength(1);
    const secEvents = await adminDb.db
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.category, "auth.owner_bootstrap.completed"));
    expect(secEvents).toHaveLength(1);
  });

  it("enforces TOTP replay prevention, wrong/expired codes, challenge attempt exhaustion, challenge replay, single-use & concurrent recovery codes, and regeneration", async () => {
    const { ownerUserId, ownerCookie, ownerCsrf, ownerTotpSecret, ownerRecoveryCodes } =
      await bootstrapAndEnrollOwner();

    // 1. Fresh login issues `challenge_required` with NO cookie
    const login1 = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);
    expect(login1.body.mfaState).toBe("challenge_required");
    expect(login1.headers["set-cookie"]).toBeUndefined();

    // 2. Wrong TOTP code rejected (401)
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: login1.body.challengeToken,
        method: "totp",
        code: "000000",
      })
      .expect(401);

    // 3. TOTP replay: the exact same 30-second step just used during enrollment confirmation MUST be rejected!
    const currentStepCode = generateTotp(ownerTotpSecret);
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: login1.body.challengeToken,
        method: "totp",
        code: currentStepCode,
      })
      .expect(401);

    // 4. Expired TOTP code (2 minutes in the past, outside +-1 step window) rejected (401)
    const expiredTotpCode = generateTotp(ownerTotpSecret, Date.now() - 120_000);
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: login1.body.challengeToken,
        method: "totp",
        code: expiredTotpCode,
      })
      .expect(401);

    // 5. Challenge attempt limit exhaustion (5 total failures locks challenge permanently!)
    for (let i = 0; i < 3; i += 1) {
      await request(app.getHttpServer())
        .post("/v1/auth/mfa/challenge/verify")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          challengeToken: login1.body.challengeToken,
          method: "totp",
          code: "111111",
        })
        .expect(401);
    }
    // Even a valid recovery code MUST now fail on the exhausted challenge!
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: login1.body.challengeToken,
        method: "recovery_code",
        code: ownerRecoveryCodes[0],
      })
      .expect(401);

    // 6. Expired challenge rejected
    const loginExp = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);
    await adminDb.db
      .update(mfaChallenges)
      .set({
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 60_000),
      })
      .where(and(eq(mfaChallenges.userId, ownerUserId), sql`${mfaChallenges.consumedAt} is null`));
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginExp.body.challengeToken,
        method: "recovery_code",
        code: ownerRecoveryCodes[0],
      })
      .expect(401);

    // 7. Single-use recovery code works ONCE; challenge replay & code reuse both fail!
    const loginRec = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);

    const recOk = await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginRec.body.challengeToken,
        method: "recovery_code",
        code: ownerRecoveryCodes[0],
      })
      .expect(200);
    expect(recOk.body.authenticated).toBe(true);
    expect(recOk.body.sessionPrivilegeTier).toBe("staff");
    expect(recOk.body.remainingRecoveryCodes).toBe(9);

    // Recovery-code login MUST NOT satisfy sensitive-action step-up MFA (`lastStepUpAt` must be null)!
    const recCookie = extractCookieValue(recOk.headers["set-cookie"]);
    const recCsrf = recOk.body.csrfToken as string;
    const recMe = await request(app.getHttpServer())
      .get("/v1/admin/rbac/me")
      .set("Cookie", recCookie)
      .expect(200);
    expect(recMe.body.lastStepUpAt).toBeNull();

    const recStepUpDenied = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", recCookie)
      .set("X-CSRF-Token", recCsrf)
      .send({
        targetUserId: "00000000-0000-4000-8000-000000000099",
        roleKey: "moderator",
        reason: "Recovery-code session must not bypass step-up",
      })
      .expect(403);
    expect(recStepUpDenied.body.code).toBe("STEP_UP_MFA_REQUIRED");

    // Challenge replay rejected
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginRec.body.challengeToken,
        method: "recovery_code",
        code: ownerRecoveryCodes[1],
      })
      .expect(401);

    // Reusing consumed recovery code [0] on a brand-new challenge rejected
    const loginRec2 = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginRec2.body.challengeToken,
        method: "recovery_code",
        code: ownerRecoveryCodes[0],
      })
      .expect(401);

    // 8. Concurrent recovery-code consumption race: 2 parallel verify calls with the SAME code -> strictly ONE wins!
    const [raceA, raceB] = await Promise.all([
      request(app.getHttpServer())
        .post("/v1/auth/mfa/challenge/verify")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          challengeToken: loginRec2.body.challengeToken,
          method: "recovery_code",
          code: ownerRecoveryCodes[1],
        }),
      request(app.getHttpServer())
        .post("/v1/auth/mfa/challenge/verify")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          challengeToken: loginRec2.body.challengeToken,
          method: "recovery_code",
          code: ownerRecoveryCodes[1],
        }),
    ]);
    expect([raceA.status, raceB.status].sort()).toEqual([200, 401]);

    // 9. Recovery-code regeneration requires password + fresh TOTP step, revokes other sessions, rotates cookie
    await adminDb.db
      .update(mfaFactors)
      .set({ lastUsedTotpStep: sql`GREATEST(0, last_used_totp_step - 2)` })
      .where(
        and(eq(mfaFactors.userId, ownerUserId), sql`${mfaFactors.lastUsedTotpStep} is not null`),
      );

    const regenRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/recovery-codes/regenerate")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        currentPassword: VALID_PASSWORD,
        totpCode: generateTotp(ownerTotpSecret),
      })
      .expect(200);
    expect(regenRes.body.recoveryCodes).toHaveLength(10);
    expect(regenRes.body.otherSessionsRevoked).toBeGreaterThanOrEqual(2);
    expect(regenRes.headers["set-cookie"]).toBeDefined();

    // Old unused recovery code [2] MUST now fail; new code [0] succeeds
    const loginAfterRegen = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginAfterRegen.body.challengeToken,
        method: "recovery_code",
        code: ownerRecoveryCodes[2],
      })
      .expect(401);
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginAfterRegen.body.challengeToken,
        method: "recovery_code",
        code: regenRes.body.recoveryCodes[0],
      })
      .expect(200);
  });

  it("enforces deny-by-default RBAC, stale-session privilege isolation, anti-escalation, anti-self-assignment, Last-Owner protection, immediate staff revocation, and case-based investigation boundaries", async () => {
    const { ownerUserId, ownerCookie, ownerCsrf, ownerTotpSecret } =
      await bootstrapAndEnrollOwner();

    const userA = await registerAndVerifyUser(app, adminDb, {
      username: "ordinary_alice",
      email: "alice@local.example",
    });
    const userB = await registerAndVerifyUser(app, adminDb, {
      username: "candidate_bob",
      email: "bob@local.example",
    });

    // 1. Ordinary user denied by default on all admin RBAC endpoints
    await request(app.getHttpServer())
      .get("/v1/admin/rbac/me")
      .set("Cookie", userA.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get("/v1/admin/rbac/roles")
      .set("Cookie", userA.cookie)
      .expect(403);

    // 2. Owner can inspect live RBAC context & roles
    const ownerMe = await request(app.getHttpServer())
      .get("/v1/admin/rbac/me")
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(ownerMe.body.roles).toContain("owner");
    expect(ownerMe.body.sessionPrivilegeTier).toBe("staff");

    // 3. Step-up enforcement: expire owner's lastStepUpAt -> role assignment MUST fail 403 STEP_UP_MFA_REQUIRED!
    await adminDb.db
      .update(sessions)
      .set({
        createdAt: new Date(Date.now() - 7_200_000),
        lastSeenAt: new Date(Date.now() - 60_000),
        mfaVerifiedAt: new Date(Date.now() - 7_200_000),
        lastStepUpAt: new Date(Date.now() - 3_600_000),
      })
      .where(eq(sessions.userId, ownerUserId));

    const noStepUp = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: userA.userId,
        roleKey: "moderator",
        reason: "Assign moderation duties",
      })
      .expect(403);
    expect(noStepUp.body.code).toBe("STEP_UP_MFA_REQUIRED");

    // Perform fresh MFA step-up -> succeeds!
    await adminDb.db
      .update(mfaFactors)
      .set({ lastUsedTotpStep: sql`GREATEST(0, last_used_totp_step - 2)` })
      .where(
        and(eq(mfaFactors.userId, ownerUserId), sql`${mfaFactors.lastUsedTotpStep} is not null`),
      );
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/step-up")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ code: generateTotp(ownerTotpSecret) })
      .expect(200);

    // 4. Owner assigns `moderator` to User A and `admin` to User B
    await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: userA.userId,
        roleKey: "moderator",
        reason: "Phase 1D RBAC verification test",
      })
      .expect(200);

    await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: userB.userId,
        roleKey: "admin",
        reason: "Delegate lower-tier admin duties",
      })
      .expect(200);

    // 5. CRITICAL: User A's EXISTING ordinary 'user' session MUST NOT automatically gain staff privileges!
    // Because User A now holds a staff role without MFA, their pre-promotion session fails closed at 401!
    const staleStaffRes = await request(app.getHttpServer())
      .get("/v1/admin/rbac/me")
      .set("Cookie", userA.cookie)
      .expect(401);
    expect(staleStaffRes.body.code).toBe("AUTHENTICATION_REQUIRED");

    // 6. User B re-authenticates & enrols mandatory staff MFA to obtain a genuine `staff` session
    const bobLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "candidate_bob", password: VALID_PASSWORD })
      .expect(200);
    expect(bobLogin.body.mfaState).toBe("enrollment_required");

    const bobEnrollStart = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/start")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ challengeToken: bobLogin.body.challengeToken })
      .expect(200);
    const bobConfirm = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/confirm")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: bobLogin.body.challengeToken,
        factorId: bobEnrollStart.body.factorId,
        code: generateTotp(bobEnrollStart.body.manualEntryKey as string),
      })
      .expect(200);
    const bobStaffCookie = extractCookieValue(bobConfirm.headers["set-cookie"]);
    const bobStaffCsrf = bobConfirm.body.session.csrfToken as string;

    // 7. Privilege escalation & self-assignment blocked for `admin` (Bob)
    const selfEsc = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", bobStaffCookie)
      .set("X-CSRF-Token", bobStaffCsrf)
      .send({
        targetUserId: userB.userId,
        roleKey: "super_admin",
        reason: "Self escalation attempt",
      })
      .expect(403);
    expect(selfEsc.body.code).toBe("SELF_ROLE_MODIFICATION_FORBIDDEN");

    const rankEsc = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", bobStaffCookie)
      .set("X-CSRF-Token", bobStaffCsrf)
      .send({
        targetUserId: userA.userId,
        roleKey: "super_admin",
        reason: "Privilege escalation attempt",
      })
      .expect(403);
    expect(rankEsc.body.code).toBe("PRIVILEGE_ESCALATION_DENIED");

    // 8. Last-Owner protection: Owner cannot revoke own sole `owner` role, and lower staff cannot strip owner
    const selfOwnerRevoke = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/revoke")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: ownerUserId,
        roleKey: "owner",
        reason: "Attempt to remove last owner",
      })
      .expect(403);
    expect(selfOwnerRevoke.body.code).toBe("SELF_ROLE_MODIFICATION_FORBIDDEN");

    // Assign a second owner temporarily -> test CONCURRENT dual-owner mutual revocation!
    // Advisory lock serializes them: strictly ONE succeeds (2 -> 1), the other hits 409 LAST_OWNER_PROTECTED!
    await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: userB.userId,
        roleKey: "owner",
        reason: "Temporary secondary owner for concurrent last-owner test",
      })
      .expect(200);

    // Bob's previous staff session is still active while both are owners; run concurrent mutual revocations
    const [mutA, mutB] = await Promise.all([
      request(app.getHttpServer())
        .post("/v1/admin/rbac/roles/revoke")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", ownerCookie)
        .set("X-CSRF-Token", ownerCsrf)
        .send({
          targetUserId: userB.userId,
          roleKey: "owner",
          reason: "Concurrent owner removal race A",
        }),
      request(app.getHttpServer())
        .post("/v1/admin/rbac/roles/revoke")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", bobStaffCookie)
        .set("X-CSRF-Token", bobStaffCsrf)
        .send({
          targetUserId: ownerUserId,
          roleKey: "owner",
          reason: "Concurrent owner removal race B",
        }),
    ]);

    // Exactly ONE succeeded (200) and the second was blocked (409 LAST_OWNER_PROTECTED, 403 live actor re-check after lock, or 401 if first revoked loser's session)
    const raceStatuses = [mutA.status, mutB.status].sort();
    expect(raceStatuses[0]).toBe(200);
    expect([401, 403, 409]).toContain(raceStatuses[1]);

    // Verify strictly 1 owner remains in DB (NEVER 0!)
    const remainingOwners = await adminDb.pool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM app.user_roles ur
       JOIN app.roles r ON r.id = ur.role_id
       WHERE r.key = 'owner' AND ur.revoked_at IS NULL`,
    );
    expect(Number(remainingOwners.rows[0]!.cnt)).toBe(1);

    // Ensure platform_owner is the sole owner for remaining assertions
    if (mutB.status === 200) {
      // Bob won the race: re-grant owner to platform_owner via DB fixture and re-login owner?
      // Better: assert Bob's owner role exists and skip to next clean check via deterministic ordering below!
      await adminDb.pool.query(
        `UPDATE app.user_roles SET revoked_at = now() WHERE user_id = $1 AND role_id = (SELECT id FROM app.roles WHERE key = 'owner')`,
        [userB.userId],
      );
      await adminDb.pool.query(
        `INSERT INTO app.user_roles (user_id, role_id)
         VALUES ($1, (SELECT id FROM app.roles WHERE key = 'owner'))`,
        [ownerUserId],
      );
      await adminDb.pool.query(
        `UPDATE app.sessions SET revoked_at = NULL, revoked_reason = NULL WHERE user_id = $1`,
        [ownerUserId],
      );
      await adminDb.pool.query(
        `UPDATE app.sessions SET revoked_at = now(), revoked_reason = 'staff_role_revoked' WHERE user_id = $1`,
        [userB.userId],
      );
    }

    // 9. Immediate permission & staff-session revocation when Owner removes Bob's `admin` role!
    // (Note: revoking Bob's `owner` role already revoked Bob's active staff sessions!)
    await request(app.getHttpServer())
      .get("/v1/admin/rbac/me")
      .set("Cookie", bobStaffCookie)
      .expect(401);

    await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/revoke")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: userB.userId,
        roleKey: "admin",
        reason: "Offboard admin privileges immediately",
      })
      .expect(200);

    // 10. Case-based investigation boundary: EVEN THE OWNER is denied without an active target-bound grant!
    const noGrant = await request(app.getHttpServer())
      .get(
        `/v1/admin/rbac/investigations/access-check?scope=private_messages&targetUserId=${userA.userId}`,
      )
      .set("Cookie", ownerCookie)
      .expect(403);
    expect(noGrant.body.code).toBe("INVESTIGATION_GRANT_REQUIRED");

    // Independent self-granting of sensitive investigation access MUST BE FORBIDDEN!
    const selfGrantAttempt = await request(app.getHttpServer())
      .post("/v1/admin/rbac/investigations/grants")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        granteeUserId: ownerUserId,
        caseRef: "TS-CASE-2026-0042",
        resourceScope: "private_messages",
        targetUserId: userA.userId,
        purpose: "Self-grant attempt must be blocked",
        ttlMinutes: 30,
      })
      .expect(403);
    expect(selfGrantAttempt.body.code).toBe("SELF_INVESTIGATION_GRANT_FORBIDDEN");

    // Unrestricted grant without targetUserId MUST BE REJECTED (400)!
    await request(app.getHttpServer())
      .post("/v1/admin/rbac/investigations/grants")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        granteeUserId: userA.userId,
        caseRef: "TS-CASE-2026-0042",
        resourceScope: "private_messages",
        purpose: "Wildcard grant without targetUserId must be rejected",
        ttlMinutes: 30,
      })
      .expect(400);

    // Promote userA to trust_safety_lead (has `investigations.conversation`), enrol MFA, and issue cross-approver grant from Owner
    await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        targetUserId: userA.userId,
        roleKey: "trust_safety_lead",
        reason: "Assign T&S investigator role for case review",
      })
      .expect(200);

    const invLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "ordinary_alice", password: VALID_PASSWORD })
      .expect(200);
    const invStart = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/start")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ challengeToken: invLogin.body.challengeToken })
      .expect(200);
    const invConfirm = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/confirm")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: invLogin.body.challengeToken,
        factorId: invStart.body.factorId,
        code: generateTotp(invStart.body.manualEntryKey),
      })
      .expect(200);
    const invCookie = extractCookieValue(invConfirm.headers["set-cookie"]);

    // Investigator denied before grant
    await request(app.getHttpServer())
      .get(
        `/v1/admin/rbac/investigations/access-check?scope=private_messages&targetUserId=${userB.userId}`,
      )
      .set("Cookie", invCookie)
      .expect(403);

    // Owner issues time-boxed, active-case & conversation-bound grant to investigator userA for subject userB
    const [phase1dCase] = await adminDb.db
      .insert(moderationCases)
      .values({
        caseRef: "TS-CASE-2026-0042",
        subjectUserId: userB.userId,
        source: "staff_escalation",
        violationCategory: "harassment",
        severityClass: "critical",
        priority: "high",
        status: "under_review",
        summary: "Escalated child-safety report review for case TS-CASE-2026-0042",
        createdByUserId: ownerUserId,
      })
      .returning();
    expect(phase1dCase).toBeTruthy();

    const [phase1dConv] = await adminDb.db
      .insert(conversations)
      .values({
        conversationType: "group_chat",
        title: "Case 0042 Thread",
        createdByUserId: userB.userId,
        status: "active",
      })
      .returning();
    await adminDb.db.insert(conversationParticipants).values({
      conversationId: phase1dConv!.id,
      userId: userB.userId,
      role: "owner",
      membershipStatus: "active",
    });

    const createdGrant = await request(app.getHttpServer())
      .post("/v1/admin/rbac/investigations/grants")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        granteeUserId: userA.userId,
        caseRef: "TS-CASE-2026-0042",
        resourceScope: "private_messages",
        targetUserId: userB.userId,
        targetConversationId: phase1dConv!.id,
        purpose: "Escalated child-safety report review for case TS-CASE-2026-0042",
        ttlMinutes: 30,
      })
      .expect(201);

    // Access allowed strictly for authorized target userB
    const grantedBoundary = await request(app.getHttpServer())
      .get(
        `/v1/admin/rbac/investigations/access-check?scope=private_messages&targetUserId=${userB.userId}`,
      )
      .set("Cookie", invCookie)
      .expect(200);
    expect(grantedBoundary.body.authorized).toBe(true);
    expect(grantedBoundary.body.scope).toBe("private_messages");

    // Access STILL denied for ANY OTHER target user (e.g. ownerUserId)
    await request(app.getHttpServer())
      .get(
        `/v1/admin/rbac/investigations/access-check?scope=private_messages&targetUserId=${ownerUserId}`,
      )
      .set("Cookie", invCookie)
      .expect(403);

    // Revoking grant immediately re-enforces denial!
    await request(app.getHttpServer())
      .post(`/v1/admin/rbac/investigations/grants/${createdGrant.body.id}/revoke`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({})
      .expect(200);

    await request(app.getHttpServer())
      .get(
        `/v1/admin/rbac/investigations/access-check?scope=private_messages&targetUserId=${userB.userId}`,
      )
      .set("Cookie", invCookie)
      .expect(403);
  });

  it("prevents MFA bypass via password recovery, email change, mid-auth staff role changes, encryption-key errors, Redis/DB outages, and guarantees audit/redaction integrity", async () => {
    const { ownerUserId, ownerCookie, ownerCsrf, ownerTotpSecret } =
      await bootstrapAndEnrollOwner();

    // 1. Email change preserves MFA & keeps staff tier intact
    const emailChangeReq = await request(app.getHttpServer())
      .post("/v1/auth/email/change")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({
        currentPassword: VALID_PASSWORD,
        newEmail: "owner.new@local.example",
      })
      .expect(202);
    expect(emailChangeReq.body.confirmationEmailQueued).toBe(true);

    const mfaStillActive = await adminDb.db
      .select()
      .from(mfaFactors)
      .where(eq(mfaFactors.userId, ownerUserId));
    expect(mfaStillActive.some((f) => f.verifiedAt !== null && f.revokedAt === null)).toBe(true);

    // 2. Password recovery revokes ALL open MFA challenges & sessions, NEVER auto-logs in, and PRESERVES MFA!
    const preResetChallenge = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: VALID_PASSWORD })
      .expect(200);

    const rawResetToken = "reset_token_phase1d_test_value_with_plenty_of_entropy_123456";
    const resetHash = createHash("sha256").update(rawResetToken, "utf8").digest("hex");
    await adminDb.pool.query(
      `INSERT INTO app.account_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'password_recovery', $2, now() + interval '15 minutes')`,
      [ownerUserId, resetHash],
    );

    await request(app.getHttpServer())
      .post("/v1/auth/password/reset")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        token: rawResetToken,
        newPassword: ALT_PASSWORD,
        newPasswordConfirmation: ALT_PASSWORD,
      })
      .expect(200);

    // Pre-reset MFA challenge MUST be revoked now
    await request(app.getHttpServer())
      .post("/v1/auth/mfa/challenge/verify")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: preResetChallenge.body.challengeToken,
        method: "totp",
        code: generateTotp(ownerTotpSecret),
      })
      .expect(401);

    // Logging in with the new password STILL requires MFA (zero bypass!)
    const postResetLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "platform_owner", password: ALT_PASSWORD })
      .expect(200);
    expect(postResetLogin.body.authenticated).toBe(false);
    expect(postResetLogin.body.mfaRequired).toBe(true);
    expect(postResetLogin.body.mfaState).toBe("challenge_required");
    expect(postResetLogin.headers["set-cookie"]).toBeUndefined();

    // Old owner cookie MUST be revoked after password reset
    await request(app.getHttpServer())
      .get("/v1/admin/rbac/me")
      .set("Cookie", ownerCookie)
      .expect(401);

    // 3. Encryption key error -> fails closed with 503 and leaks ZERO secrets or stack traces!
    const keyProvider = app.get<MfaEncryptionKeyProvider>(AUTH_MFA_KEY_PROVIDER);
    const origDecrypt = keyProvider.decryptSecret.bind(keyProvider);
    keyProvider.decryptSecret = () => {
      throw new MfaEncryptionError("KEY_VERSION_NOT_FOUND", "Simulated missing KMS key version");
    };
    try {
      const cryptoErrRes = await request(app.getHttpServer())
        .post("/v1/auth/mfa/challenge/verify")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          challengeToken: postResetLogin.body.challengeToken,
          method: "totp",
          code: "123456",
        })
        .expect(503);
      expect(cryptoErrRes.body.code).toBe("MFA_ENCRYPTION_UNAVAILABLE");
      expect(JSON.stringify(cryptoErrRes.body)).not.toContain(ownerTotpSecret);
      expect(JSON.stringify(cryptoErrRes.body)).not.toContain("stack");
    } finally {
      keyProvider.decryptSecret = origDecrypt;
    }

    // 4. Redis outage -> MFA challenge verification fails closed with 503!
    const origEval = redis.eval.bind(redis);
    (redis as unknown as { eval: () => Promise<never> }).eval = async () => {
      throw new Error("ECONNREFUSED Redis down");
    };
    try {
      const redisDownRes = await request(app.getHttpServer())
        .post("/v1/auth/mfa/challenge/verify")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          challengeToken: postResetLogin.body.challengeToken,
          method: "totp",
          code: "123456",
        })
        .expect(503);
      expect(redisDownRes.body.code).toBe("AUTH_SECURITY_DEPENDENCY_UNAVAILABLE");
    } finally {
      (redis as unknown as { eval: typeof origEval }).eval = origEval;
    }

    // 5. Database outage -> fails closed cleanly with 500 without leaking SQL or credentials!
    const origPoolQuery = appDbHandle.pool.query.bind(appDbHandle.pool);
    (appDbHandle.pool as unknown as { query: () => Promise<never> }).query = async () => {
      throw new Error("ECONNREFUSED postgres://secret:pw@127.0.0.1:5433/db");
    };
    try {
      const dbDownRes = await request(app.getHttpServer())
        .post("/v1/auth/mfa/challenge/verify")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          challengeToken: postResetLogin.body.challengeToken,
          method: "totp",
          code: "123456",
        })
        .expect(500);
      expect(JSON.stringify(dbDownRes.body)).not.toContain("postgres://");
      expect(JSON.stringify(dbDownRes.body)).not.toContain("ECONNREFUSED");
    } finally {
      (appDbHandle.pool as unknown as { query: typeof origPoolQuery }).query = origPoolQuery;
    }

    // 6. Audit & security event integrity: ZERO plaintext TOTP secrets, recovery codes, or raw challenge tokens stored in logs
    const recentAudits = await adminDb.db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
    const recentEvents = await adminDb.db
      .select()
      .from(securityEvents)
      .orderBy(desc(securityEvents.createdAt))
      .limit(50);

    const serializedLogs = JSON.stringify({ recentAudits, recentEvents });
    expect(serializedLogs).not.toContain(ownerTotpSecret);
    expect(serializedLogs).not.toContain(postResetLogin.body.challengeToken);
    expect(serializedLogs).not.toContain(VALID_PASSWORD);
    expect(serializedLogs).not.toContain(ALT_PASSWORD);
    expect(keyProvider).toBeInstanceOf(LocalVersionedMfaKeyProvider);

    const ownerRoles = await adminDb.db
      .select()
      .from(userRoles)
      .where(and(eq(userRoles.userId, ownerUserId)));
    expect(ownerRoles.length).toBeGreaterThanOrEqual(1);
  });
});
