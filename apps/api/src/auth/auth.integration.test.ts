import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import Redis from "ioredis";
import { hash as argon2Hash, Algorithm } from "@node-rs/argon2";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  credentials,
  DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS,
  legalConsentRecords,
  legalPolicies,
  mfaFactors,
  privacySettings,
  reservedUsernames,
  roles,
  securityEvents,
  sessions,
  userAgeState,
  userEmails,
  userRoles,
  users,
} from "@retro-social/db";
import { and, eq, type DbHandle } from "@retro-social/db/client";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { createLogger } from "@retro-social/logger";
import { createConfiguredApiApp } from "../bootstrap.js";
import { APP_DB_HANDLE } from "../tokens.js";
import { AUTH_PASSWORD_SERVICE, AUTH_SESSION_SERVICE } from "./auth.tokens.js";
import { LOCAL_DEV_SESSION_COOKIE_NAME } from "./cookie.service.js";
import { PasswordService } from "./password.service.js";
import { SessionService } from "./session.service.js";

const ORIGIN = "http://app.project-space.local:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const VALID_PASSWORD = "purple monkey dishwasher test phrase";
let antiBotTokenCounter = 0;
function nextAntiBotToken(): string {
  antiBotTokenCounter += 1;
  return `local-pass-stage1c2-${antiBotTokenCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

const TEST_POLICY_VERSIONS = {
  terms: "2026-12-01",
  privacy: "2026-12-01",
  community: "2026-12-01",
};

function buildTestConfig(
  databaseUrl: string,
  overrides: Record<string, string> = {},
): ServerConfig {
  return loadServerConfig({
    APP_ENV: "local",
    DATABASE_URL: databaseUrl,
    REDIS_URL,
    SESSION_SECRET: "integration_test_session_secret_value_at_least_32_chars",
    RATE_LIMIT_KEY_SECRET: `rl_secret_${Math.random().toString(36).slice(2)}_${"x".repeat(32)}`,
    PUBLIC_ORIGIN: ORIGIN,
    SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
    CORS_ORIGINS: ORIGIN,
    S3_ENDPOINT: "http://127.0.0.1:9090",
    S3_ACCESS_KEY_ID: "local_dev_only_s3",
    S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
    COOKIE_SECURE: "false",
    COOKIE_SAMESITE: "lax",
    TRUSTED_PROXY_HOPS: "0",
    TRUST_CLOUDFLARE_HEADERS: "false",
    PUBLIC_REGISTRATION_ENABLED: "true",
    ANTIBOT_PROVIDER: "local_test",
    EMAIL_PROVIDER: "local_mailpit",
    AGE_ASSURANCE_PROVIDER: "dob_only_unverified",
    RATE_LIMIT_REGISTER_PER_IP_HOUR: "200",
    RATE_LIMIT_LOGIN_PER_IP_HOUR: "200",
    RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "20",
    RATE_LIMIT_FAILED_PASSWORD_PER_IDENTIFIER_15M: "4",
    RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR: "200",
    RATE_LIMIT_GLOBAL_AUTH_PER_MINUTE: "1000",
    ...overrides,
  });
}

function extractCookiePair(setCookieHeader: string | string[] | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const first = list[0];
  if (!first) return "";
  return first.split(";")[0] ?? "";
}

function extractRawCookieToken(cookiePair: string): string {
  const idx = cookiePair.indexOf("=");
  return idx === -1 ? "" : cookiePair.slice(idx + 1);
}

function assertAuthHeaders(headers: Record<string, string | string[] | undefined>): void {
  expect(headers["cache-control"]).toBe("no-store");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
}

async function seedPolicies(dbHandle: DbHandle): Promise<void> {
  const effectiveAt = new Date("2026-01-01T00:00:00.000Z");
  await dbHandle.db.insert(legalPolicies).values([
    {
      policyType: "terms_of_service",
      policyVersion: TEST_POLICY_VERSIONS.terms,
      effectiveAt,
    },
    {
      policyType: "privacy_policy",
      policyVersion: TEST_POLICY_VERSIONS.privacy,
      effectiveAt,
    },
    {
      policyType: "community_standards",
      policyVersion: TEST_POLICY_VERSIONS.community,
      effectiveAt,
    },
  ]);
}

async function createActiveVerifiedUser(
  dbHandle: DbHandle,
  passwordService: PasswordService,
  opts: {
    username: string;
    email: string;
    password?: string;
    accountStatus?:
      "active" | "restricted" | "suspended" | "terminated" | "deleted" | "pending_verification";
    emailVerified?: boolean;
    passwordAlgo?: "argon2id" | "synthetic_disabled";
    customPasswordHash?: string;
    dateOfBirth?: string;
    ageBand?: "minor_16_17" | "adult";
    staffRoleKey?: string;
    enrollMfa?: boolean;
  },
): Promise<{ userId: string; passwordHash: string }> {
  const now = new Date();
  const status = opts.accountStatus ?? "active";
  const emailVerified = opts.emailVerified ?? status !== "pending_verification";
  const algo = opts.passwordAlgo ?? "argon2id";
  const passwordHash =
    opts.customPasswordHash ??
    (algo === "synthetic_disabled"
      ? "!disabled:dev_seed_fixture_user"
      : await passwordService.hashPassword(opts.password ?? VALID_PASSWORD));

  const [userRow] = await dbHandle.db
    .insert(users)
    .values({
      username: opts.username,
      usernameNormalized: opts.username.toLowerCase(),
      displayName: `Display ${opts.username}`,
      accountStatus: status,
      emailVerifiedAt: emailVerified ? now : null,
      deletedAt: status === "deleted" ? now : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: users.id });

  const userId = userRow!.id;

  await dbHandle.db.insert(userEmails).values({
    userId,
    email: opts.email,
    emailNormalized: opts.email.toLowerCase(),
    isPrimary: true,
    verifiedAt: emailVerified ? now : null,
    createdAt: now,
    updatedAt: now,
  });

  await dbHandle.db.insert(credentials).values({
    userId,
    passwordHash,
    passwordAlgo: algo,
    passwordChangedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  await dbHandle.db.insert(userAgeState).values({
    userId,
    dateOfBirth: opts.dateOfBirth ?? "1995-05-15",
    ageEligibility: "eligible_16_plus",
    ageBand: opts.ageBand ?? "adult",
    ageAssuranceStatus: "self_declared",
    ageAssuranceConfidence: null,
    verifiedAssuranceRecordId: null,
    ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
    manualAgeLock: false,
    reconciledAt: now,
    createdAt: now,
    updatedAt: now,
  });

  await dbHandle.db.insert(privacySettings).values({
    userId,
    createdAt: now,
    updatedAt: now,
  });

  if (opts.staffRoleKey) {
    const [existingRole] = await dbHandle.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, opts.staffRoleKey))
      .limit(1);
    const roleId =
      existingRole?.id ??
      (
        await dbHandle.db
          .insert(roles)
          .values({ key: opts.staffRoleKey, name: opts.staffRoleKey })
          .returning({ id: roles.id })
      )[0]!.id;
    await dbHandle.db.insert(userRoles).values({
      userId,
      roleId,
      assignedAt: now,
    });
  }

  if (opts.enrollMfa) {
    await dbHandle.db.insert(mfaFactors).values({
      userId,
      method: "totp",
      secretEncrypted: "enc:v1:ciphertext_placeholder",
      keyVersion: "v1",
      verifiedAt: now,
      required: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  return { userId, passwordHash };
}

describe("Phase 1C Stage 1C.2 — Real PostgreSQL, Redis & HTTP Auth Integration Suite", () => {
  let testUrl: string;
  let adminDbHandle: DbHandle;
  let app: INestApplication;
  let dbHandle: DbHandle;
  let passwordService: PasswordService;
  let sessionService: SessionService;
  let redisCleanup: Redis;

  beforeAll(async () => {
    testUrl = requireDisposableTestDatabaseUrl();
    adminDbHandle = await createMigratedTestDb(testUrl);

    redisCleanup = new Redis(REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    await redisCleanup.connect();
    expect(await redisCleanup.ping()).toBe("PONG");

    const config = buildTestConfig(testUrl);
    app = await createConfiguredApiApp(config);
    await app.init();

    dbHandle = app.get<DbHandle>(APP_DB_HANDLE);
    passwordService = app.get<PasswordService>(AUTH_PASSWORD_SERVICE);
    sessionService = app.get<SessionService>(AUTH_SESSION_SERVICE);
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDbHandle);
    await seedPolicies(adminDbHandle);
    // Clear rate-limit keys created under ps:rl:v2:* so tests stay deterministic
    const keys = await redisCleanup.keys("ps:rl:v2:*");
    if (keys.length > 0) {
      await redisCleanup.del(...keys);
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (adminDbHandle) await adminDbHandle.close();
    if (redisCleanup) redisCleanup.disconnect();
  });

  function registerPayload(overrides: Record<string, unknown> = {}) {
    return {
      username: "retro_kid_2005",
      displayName: "Retro Kid ✨",
      email: "Retro.Kid@Example.COM",
      password: VALID_PASSWORD,
      passwordConfirmation: VALID_PASSWORD,
      dateOfBirth: "1998-06-15",
      acceptedTermsVersion: TEST_POLICY_VERSIONS.terms,
      acceptedPrivacyVersion: TEST_POLICY_VERSIONS.privacy,
      acceptedCommunityRulesVersion: TEST_POLICY_VERSIONS.community,
      antiBotToken: nextAntiBotToken(),
      ...overrides,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Registration disabled + isolated local registration + underage + races + atomic rollback + unverified adult
  // ---------------------------------------------------------------------------

  it("blocks registration with 403 REGISTRATION_DISABLED when PUBLIC_REGISTRATION_ENABLED=false", async () => {
    const disabledApp = await createConfiguredApiApp(
      buildTestConfig(testUrl, { PUBLIC_REGISTRATION_ENABLED: "false" }),
    );
    await disabledApp.init();
    try {
      const res = await request(disabledApp.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload())
        .expect(403);

      assertAuthHeaders(res.headers);
      expect(res.body.code).toBe("REGISTRATION_DISABLED");
      expect(res.headers["set-cookie"]).toBeUndefined();
      expect(await dbHandle.db.select().from(users)).toHaveLength(0);
    } finally {
      await disabledApp.close();
    }
  });

  it("completes isolated local registration atomically in pending_verification without false email-sent claim or adult capabilities", async () => {
    const res = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send(registerPayload())
      .expect(201);

    assertAuthHeaders(res.headers);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(res.body.registered).toBe(true);
    expect(res.body.accountStatus).toBe("pending_verification");
    expect(res.body.emailVerificationRequired).toBe(true);
    expect(res.body.verificationEmailQueued).toBe(true);
    expect(res.body.verificationEmailSent).toBe(false);
    expect(res.body.account.username).toBe("retro_kid_2005");
    expect(res.body.account.displayName).toBe("Retro Kid ✨");
    expect(res.body.account.emailVerified).toBe(false);
    expect(res.body.account.ageAssuranceStatus).toBe("self_declared");
    // Self-declared 18+ adult NEVER receives adult capabilities from DOB alone
    expect(res.body.account.effectiveAgeRestrictions.allowAdultCapabilities).toBe(false);
    expect(res.body.account.effectiveAgeRestrictions.allowPublicShowcase).toBe(false);

    // Response must NEVER leak DOB, password hash, or raw tokens
    const rawBody = JSON.stringify(res.body);
    expect(rawBody).not.toContain("1998-06-15");
    expect(rawBody).not.toContain("$argon2id$");
    expect(rawBody).not.toContain(VALID_PASSWORD);

    // Verify all 6 account tables + security event were created atomically
    expect(await dbHandle.db.select().from(users)).toHaveLength(1);
    const emailRows = await dbHandle.db.select().from(userEmails);
    expect(emailRows).toHaveLength(1);
    expect(emailRows[0]!.emailNormalized).toBe("retro.kid@example.com");
    expect(emailRows[0]!.verifiedAt).toBeNull();
    expect(await dbHandle.db.select().from(credentials)).toHaveLength(1);
    expect(await dbHandle.db.select().from(userAgeState)).toHaveLength(1);
    expect(await dbHandle.db.select().from(privacySettings)).toHaveLength(1);
    expect(await dbHandle.db.select().from(legalConsentRecords)).toHaveLength(3);

    const regEvents = await dbHandle.db
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.category, "auth.registration.completed"));
    expect(regEvents).toHaveLength(1);
    expect((regEvents[0]!.meta as Record<string, unknown>).verificationEmailQueued).toBe(true);

    // Unverified newly registered account CANNOT log in for ordinary platform access
    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "retro_kid_2005", password: VALID_PASSWORD })
      .expect(403);
    expect(loginRes.body.code).toBe("EMAIL_VERIFICATION_REQUIRED");
    expect(loginRes.headers["set-cookie"]).toBeUndefined();
    expect(await dbHandle.db.select().from(sessions)).toHaveLength(0);
  });

  it("rejects underage (<16) registration without creating or activating any account", async () => {
    const res = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send(registerPayload({ dateOfBirth: "2014-05-01" }))
      .expect(403);

    assertAuthHeaders(res.headers);
    expect(res.body.code).toBe("AGE_INELIGIBLE");
    expect(await dbHandle.db.select().from(users)).toHaveLength(0);
    expect(await dbHandle.db.select().from(credentials)).toHaveLength(0);
    expect(await dbHandle.db.select().from(userAgeState)).toHaveLength(0);
  });

  it("handles concurrent duplicate username and email registration races via PostgreSQL unique constraints", async () => {
    // 1. Concurrent identical username race
    const usernameRace = await Promise.all([
      request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ username: "race_user_1", email: "race1a@example.com" })),
      request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ username: "RACE_USER_1", email: "race1b@example.com" })),
    ]);
    const usernameStatuses = usernameRace.map((r) => r.status).sort();
    expect(usernameStatuses).toEqual([201, 409]);

    // 2. Concurrent identical email race
    const emailRace = await Promise.all([
      request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ username: "race_email_a", email: "shared@example.com" })),
      request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ username: "race_email_b", email: "SHARED@EXAMPLE.COM" })),
    ]);
    const emailStatuses = emailRace.map((r) => r.status).sort();
    expect(emailStatuses).toEqual([201, 409]);
  });

  it("rolls back account creation atomically on policy mismatch or DB reserved username", async () => {
    await dbHandle.db.insert(reservedUsernames).values({
      usernameNormalized: "reserved_brand_name",
      reason: "reserved_trademark",
    });

    const reservedRes = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send(registerPayload({ username: "reserved_brand_name" }))
      .expect(400);
    expect(reservedRes.body.code).toBe("USERNAME_RESERVED");

    const badPolicyRes = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send(registerPayload({ acceptedTermsVersion: "9999-99-99" }))
      .expect(400);
    expect(badPolicyRes.body.code).toBe("POLICY_VERSION_INVALID");

    // Zero partial/orphaned rows in any account table
    expect(await dbHandle.db.select().from(users)).toHaveLength(0);
    expect(await dbHandle.db.select().from(userEmails)).toHaveLength(0);
    expect(await dbHandle.db.select().from(credentials)).toHaveLength(0);
    expect(await dbHandle.db.select().from(userAgeState)).toHaveLength(0);
    expect(await dbHandle.db.select().from(privacySettings)).toHaveLength(0);
    expect(await dbHandle.db.select().from(legalConsentRecords)).toHaveLength(0);
  });

  // ---------------------------------------------------------------------------
  // 2. Login: username/email, invalid password, unknown, synthetic_disabled, rehash, concurrent replacement, failed-password limit
  // ---------------------------------------------------------------------------

  it("authenticates by canonical username or email, neutralizes open redirects, and stores only SHA-256 session digests", async () => {
    const { userId } = await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "alice_2004",
      email: "alice@example.com",
    });

    // Login via username + open-redirect attempt
    const res1 = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Firefox/130.0")
      .send({
        identifier: "ALICE_2004",
        password: VALID_PASSWORD,
        redirectTo: "https://evil.example.com/phish",
      })
      .expect(200);

    assertAuthHeaders(res1.headers);
    expect(res1.body.authenticated).toBe(true);
    expect(res1.body.redirectTo).toBe("/"); // Open redirect neutralized!
    expect(res1.body.csrfToken).toMatch(/^[0-9a-f]{64}$/);
    expect(res1.body.account.username).toBe("alice_2004");
    expect(res1.body.account.effectiveAgeRestrictions.allowAdultCapabilities).toBe(false);

    const setCookie = res1.headers["set-cookie"] as unknown as string[];
    expect(setCookie?.[0]).toContain(`${LOCAL_DEV_SESSION_COOKIE_NAME}=`);
    expect(setCookie?.[0]).toContain("HttpOnly");
    expect(setCookie?.[0]).toContain("SameSite=Lax");
    expect(setCookie?.[0]).not.toContain("Domain=");

    const cookiePair = extractCookiePair(setCookie);
    const rawToken = extractRawCookieToken(cookiePair);
    expect(rawToken.length).toBeGreaterThanOrEqual(43);

    // DB stores ONLY 64-hex SHA-256 digest, NEVER raw token
    const storedSessions = await dbHandle.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, userId));
    expect(storedSessions).toHaveLength(1);
    expect(storedSessions[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(storedSessions[0]!.tokenHash).not.toBe(rawToken);
    expect(JSON.stringify(res1.body)).not.toContain(rawToken);
    expect(JSON.stringify(res1.body)).not.toContain(storedSessions[0]!.tokenHash);

    // Login via canonical email + safe relative redirect
    const res2 = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        identifier: "  ALICE@EXAMPLE.COM ",
        password: VALID_PASSWORD,
        redirectTo: "/settings/security",
      })
      .expect(200);
    expect(res2.body.redirectTo).toBe("/settings/security");
  });

  it("returns identical generic 401 INVALID_CREDENTIALS for invalid password, unknown account, and synthetic_disabled credentials", async () => {
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "real_user",
      email: "real@example.com",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "seeded_disabled",
      email: "seeded@example.com",
      passwordAlgo: "synthetic_disabled",
    });

    const badPw = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "real_user", password: "wrong-password-123456" })
      .expect(401);

    const unknown = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "nobody_here_404", password: "wrong-password-123456" })
      .expect(401);

    const synthetic = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "seeded_disabled", password: VALID_PASSWORD })
      .expect(401);

    expect(badPw.body.code).toBe("INVALID_CREDENTIALS");
    expect(unknown.body.code).toBe("INVALID_CREDENTIALS");
    expect(synthetic.body.code).toBe("INVALID_CREDENTIALS");
    expect(badPw.body.message).toBe(unknown.body.message);
    expect(synthetic.body.message).toBe(unknown.body.message);
  });

  it("transparently rehashes weaker legacy Argon2id hashes and never overwrites a concurrently replaced password", async () => {
    const legacyHash = await argon2Hash(VALID_PASSWORD, {
      algorithm: Algorithm.Argon2id,
      memoryCost: 32_768,
      timeCost: 2,
      parallelism: 1,
      outputLen: 32,
    });
    const { userId } = await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "legacy_hash_user",
      email: "legacy@example.com",
      customPasswordHash: legacyHash,
    });

    await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "legacy_hash_user", password: VALID_PASSWORD })
      .expect(200);

    const [updatedCred] = await dbHandle.db
      .select()
      .from(credentials)
      .where(eq(credentials.userId, userId));
    expect(updatedCred!.passwordHash).not.toBe(legacyHash);
    expect(updatedCred!.passwordHash).toContain("m=65536,t=3,p=1");

    // Concurrent credential replacement race:
    // Lock `users` row from a concurrent DB transaction, replace the password inside that tx,
    // and verify the waiting login request detects the concurrent replacement, aborts session
    // creation (401), and does NOT overwrite the newly set password!
    const oldLegacyHash = await argon2Hash(VALID_PASSWORD, {
      algorithm: Algorithm.Argon2id,
      memoryCost: 32_768,
      timeCost: 2,
      parallelism: 1,
      outputLen: 32,
    });
    const { userId: raceUserId } = await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "cred_race_user",
      email: "credrace@example.com",
      customPasswordHash: oldLegacyHash,
    });
    const brandNewHash = await passwordService.hashPassword("brand-new-replacement-password-2026");

    const client = await adminDbHandle.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM app.users WHERE id = $1 FOR UPDATE", [raceUserId]);

      const loginPromise = request(app.getHttpServer())
        .post("/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({ identifier: "cred_race_user", password: VALID_PASSWORD });

      // Give login time to pass Argon2id verify and block on users FOR UPDATE
      await new Promise((r) => setTimeout(r, 350));

      // Concurrently replace credential & commit
      await client.query(
        `UPDATE app.credentials
         SET password_hash = $1, password_changed_at = now() + interval '1 second', updated_at = now()
         WHERE user_id = $2`,
        [brandNewHash, raceUserId],
      );
      await client.query("COMMIT");

      const raceRes = await loginPromise;
      expect(raceRes.status).toBe(401);
      expect(raceRes.headers["set-cookie"]).toBeUndefined();

      // New password hash MUST remain intact (NOT overwritten by stale rehash!) and ZERO sessions created
      const [finalCred] = await dbHandle.db
        .select()
        .from(credentials)
        .where(eq(credentials.userId, raceUserId));
      expect(finalCred!.passwordHash).toBe(brandNewHash);
      const raceSessions = await dbHandle.db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, raceUserId));
      expect(raceSessions).toHaveLength(0);
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      client.release();
    }
  });

  it("actively enforces failed-password limits on subsequent login attempts (including cross-identifier username->email) without permanent lockout", async () => {
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "throttle_victim",
      email: "throttle_victim@example.com",
    });

    // Limit is configured to 4 failed passwords in 15m
    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post("/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({ identifier: "throttle_victim", password: `wrong-attempt-${i}-padding` })
        .expect(401);
    }

    // 5th attempt with the CORRECT password via username MUST be actively blocked (429 + Retry-After)
    const blockedByUsername = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "throttle_victim", password: VALID_PASSWORD })
      .expect(429);
    expect(blockedByUsername.body.code).toBe("RATE_LIMITED");
    expect(Number(blockedByUsername.headers["retry-after"])).toBeGreaterThanOrEqual(1);

    // Switching from username to email for the SAME account is ALSO blocked by failed_password:account!
    const blockedByEmail = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "throttle_victim@example.com", password: VALID_PASSWORD })
      .expect(429);
    expect(blockedByEmail.body.code).toBe("RATE_LIMITED");
  });

  // ---------------------------------------------------------------------------
  // 3. Redis outage & Argon2id overload fail-closed responses
  // ---------------------------------------------------------------------------

  it("fails closed with 503 during Redis outage and Argon2id concurrency overload", async () => {
    // 1. Redis outage
    const offlineApp = await createConfiguredApiApp(
      buildTestConfig(testUrl, { REDIS_URL: "redis://127.0.0.1:6397" }),
    );
    await offlineApp.init();
    try {
      const redisDownRes = await request(offlineApp.getHttpServer())
        .post("/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({ identifier: "anyone", password: VALID_PASSWORD })
        .expect(503);
      assertAuthHeaders(redisDownRes.headers);
      expect(redisDownRes.body.code).toBe("AUTH_SECURITY_DEPENDENCY_UNAVAILABLE");
      expect(redisDownRes.headers["retry-after"]).toBeTruthy();
    } finally {
      await offlineApp.close();
    }

    // 2. Argon2id overload
    const tightArgonApp = await createConfiguredApiApp(
      buildTestConfig(testUrl, {
        ARGON2_MAX_CONCURRENCY: "1",
        ARGON2_MAX_QUEUE_WAIT_MS: "100",
      }),
    );
    await tightArgonApp.init();
    try {
      const tightDb = tightArgonApp.get<DbHandle>(APP_DB_HANDLE);
      const tightPw = tightArgonApp.get<PasswordService>(AUTH_PASSWORD_SERVICE);
      await createActiveVerifiedUser(tightDb, tightPw, {
        username: "overload_user",
        email: "overload@example.com",
      });

      // Fire 10 simultaneous logins against concurrency=1 + 50ms queue wait -> overload must return 503 cleanly
      const burst = await Promise.all(
        Array.from({ length: 10 }, () =>
          request(tightArgonApp.getHttpServer())
            .post("/v1/auth/login")
            .set("Origin", ORIGIN)
            .set("Sec-Fetch-Site", "same-origin")
            .send({ identifier: "overload_user", password: VALID_PASSWORD }),
        ),
      );
      expect(burst.some((r) => r.status === 503 && r.body.code === "AUTH_OVERLOADED")).toBe(true);
      expect(burst.every((r) => r.status === 200 || r.status === 503)).toBe(true);
    } finally {
      await tightArgonApp.close();
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Sessions: fixation, expiration, absolute cap, concurrent activity/revocation, logout, logout-all, cross-account
  // ---------------------------------------------------------------------------

  it("prevents session fixation by rotating and revoking any pre-existing session cookie on login", async () => {
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "fixation_user",
      email: "fixation@example.com",
    });

    const firstLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "fixation_user", password: VALID_PASSWORD })
      .expect(200);
    const oldCookie = extractCookiePair(firstLogin.headers["set-cookie"]);

    // Second login supplying old cookie MUST issue a brand-new cookie and revoke the old session
    const secondLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", oldCookie)
      .send({ identifier: "fixation_user", password: VALID_PASSWORD })
      .expect(200);
    const newCookie = extractCookiePair(secondLogin.headers["set-cookie"]);
    expect(newCookie).not.toBe(oldCookie);

    // Old cookie is immediately rejected
    const oldCheck = await request(app.getHttpServer())
      .get("/v1/auth/session")
      .set("Cookie", oldCookie)
      .expect(200);
    expect(oldCheck.body.authenticated).toBe(false);

    // New cookie is valid
    const newCheck = await request(app.getHttpServer())
      .get("/v1/auth/session")
      .set("Cookie", newCookie)
      .expect(200);
    expect(newCheck.body.authenticated).toBe(true);
  });

  it("enforces idle expiration, absolute expiration ceiling, concurrent activity monotonicity, and prevents revoking-race reactivation", async () => {
    const { userId } = await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "session_lifecycle",
      email: "lifecycle@example.com",
    });

    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "session_lifecycle", password: VALID_PASSWORD })
      .expect(200);
    const cookie = extractCookiePair(loginRes.headers["set-cookie"]);
    const rawToken = extractRawCookieToken(cookie);
    const [sessionRow] = await dbHandle.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, userId));
    const sessionId = sessionRow!.id;

    // 1. Move `last_seen_at` back past throttle (10 min ago) AND set `absolute_expires_at` to 2 min from now
    const now = new Date();
    const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000);
    const absSoon = new Date(now.getTime() + 2 * 60 * 1000);
    const idleSoon = new Date(now.getTime() + 60 * 1000);
    await dbHandle.db
      .update(sessions)
      .set({
        createdAt: new Date(now.getTime() - 20 * 60 * 1000),
        lastSeenAt: tenMinAgo,
        idleExpiresAt: idleSoon,
        absoluteExpiresAt: absSoon,
      })
      .where(eq(sessions.id, sessionId));

    // Fire 6 concurrent activity requests -> idle_expires_at MUST NOT exceed absolute_expires_at!
    const concurrentActivity = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(app.getHttpServer()).get("/v1/auth/session").set("Cookie", cookie),
      ),
    );
    expect(concurrentActivity.every((r) => r.status === 200 && r.body.authenticated === true)).toBe(
      true,
    );

    const [afterTouch] = await dbHandle.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId));
    expect(afterTouch!.lastSeenAt.getTime()).toBeGreaterThan(tenMinAgo.getTime());
    expect(afterTouch!.idleExpiresAt.getTime()).toBeLessThanOrEqual(absSoon.getTime());

    // 2. Idle expiration -> rejected & cookie cleared
    await dbHandle.db
      .update(sessions)
      .set({
        idleExpiresAt: new Date(now.getTime() - 1_000),
      })
      .where(eq(sessions.id, sessionId));
    const idleExpiredRes = await request(app.getHttpServer())
      .get("/v1/auth/session")
      .set("Cookie", cookie)
      .expect(200);
    expect(idleExpiredRes.body.authenticated).toBe(false);
    expect(idleExpiredRes.headers["set-cookie"]?.[0]).toContain("Max-Age=0");

    // 3. Absolute expiration -> rejected even if idle wasn't earlier
    const past = new Date(now.getTime() - 5_000);
    await dbHandle.db
      .update(sessions)
      .set({
        idleExpiresAt: past,
        absoluteExpiresAt: past,
      })
      .where(eq(sessions.id, sessionId));
    expect(await sessionService.validateSession(rawToken)).toBeNull();

    // 4. Revoked session CANNOT be reactivated by a concurrent activity update
    const futureIdle = new Date(now.getTime() + 3600 * 1000);
    const futureAbs = new Date(now.getTime() + 7200 * 1000);
    await dbHandle.db
      .update(sessions)
      .set({
        lastSeenAt: tenMinAgo,
        idleExpiresAt: futureIdle,
        absoluteExpiresAt: futureAbs,
        revokedAt: now,
        revokedReason: "user_logout",
      })
      .where(eq(sessions.id, sessionId));

    const postRevokeChecks = await Promise.all(
      Array.from({ length: 5 }, () => sessionService.validateSession(rawToken)),
    );
    expect(postRevokeChecks.every((r) => r === null)).toBe(true);
    const [stillRevoked] = await dbHandle.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId));
    expect(stillRevoked!.revokedAt).not.toBeNull();
    expect(stillRevoked!.lastSeenAt.getTime()).toBe(tenMinAgo.getTime());
  });

  it("enforces individual revocation, global logout-all, safe expired-cookie logout, and strict cross-account ownership", async () => {
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "user_alpha",
      email: "alpha@example.com",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "user_beta",
      email: "beta@example.com",
    });

    // Create 3 distinct sessions for user_alpha
    const alphaLogins = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await request(app.getHttpServer())
        .post("/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({ identifier: "user_alpha", password: VALID_PASSWORD })
        .expect(200);
      alphaLogins.push({
        cookie: extractCookiePair(r.headers["set-cookie"]),
        csrf: r.body.csrfToken as string,
      });
    }

    // Create 1 session for user_beta
    const betaLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "user_beta", password: VALID_PASSWORD })
      .expect(200);
    const betaCookie = extractCookiePair(betaLogin.headers["set-cookie"]);
    const betaCsrf = betaLogin.body.csrfToken as string;

    // GET /v1/auth/sessions returns ONLY alpha's 3 sessions with safe metadata (no token hashes or IPs)
    const alphaList = await request(app.getHttpServer())
      .get("/v1/auth/sessions")
      .set("Cookie", alphaLogins[0]!.cookie)
      .expect(200);
    expect(alphaList.body.sessions).toHaveLength(3);
    expect(alphaList.body.sessions.filter((s: { isCurrent: boolean }) => s.isCurrent)).toHaveLength(
      1,
    );
    const otherAlphaSessionId = alphaList.body.sessions.find(
      (s: { isCurrent: boolean }) => !s.isCurrent,
    ).id as string;
    expect(JSON.stringify(alphaList.body)).not.toContain("tokenHash");
    expect(JSON.stringify(alphaList.body)).not.toContain("127.0.0.1");

    // Cross-account access rejection: user_beta CANNOT revoke user_alpha's session
    await request(app.getHttpServer())
      .delete(`/v1/auth/sessions/${otherAlphaSessionId}`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", betaCookie)
      .set("X-CSRF-Token", betaCsrf)
      .expect(404);

    // user_alpha revokes one of its own non-current sessions
    await request(app.getHttpServer())
      .delete(`/v1/auth/sessions/${otherAlphaSessionId}`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", alphaLogins[0]!.cookie)
      .set("X-CSRF-Token", alphaLogins[0]!.csrf)
      .expect(200);

    // Remaining count for user_alpha is 2; logout-all revokes both and clears cookie
    const logoutAllRes = await request(app.getHttpServer())
      .post("/v1/auth/logout-all")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", alphaLogins[0]!.cookie)
      .set("X-CSRF-Token", alphaLogins[0]!.csrf)
      .expect(200);
    expect(logoutAllRes.body.revokedCount).toBe(2);
    expect(logoutAllRes.headers["set-cookie"]?.[0]).toContain("Max-Age=0");

    // All 3 alpha sessions are now rejected immediately
    for (const s of alphaLogins) {
      await request(app.getHttpServer())
        .get("/v1/auth/sessions")
        .set("Cookie", s.cookie)
        .expect(401);
    }

    // user_beta's session was completely unaffected, and normal logout revokes it + clears cookie
    await request(app.getHttpServer())
      .get("/v1/auth/sessions")
      .set("Cookie", betaCookie)
      .expect(200);

    const betaLogout = await request(app.getHttpServer())
      .post("/v1/auth/logout")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", betaCookie)
      .set("X-CSRF-Token", betaCsrf)
      .expect(200);
    expect(betaLogout.body).toEqual({ loggedOut: true });
    expect(betaLogout.headers["set-cookie"]?.[0]).toContain("Max-Age=0");

    // Logout with an ALREADY revoked/invalid cookie MUST still safely clear the cookie and return 200
    const staleLogout = await request(app.getHttpServer())
      .post("/v1/auth/logout")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", `${LOCAL_DEV_SESSION_COOKIE_NAME}=${"A".repeat(43)}`)
      .expect(200);
    expect(staleLogout.body).toEqual({ loggedOut: true });
    expect(staleLogout.headers["set-cookie"]?.[0]).toContain("Max-Age=0");
  });

  // ---------------------------------------------------------------------------
  // 5. Account eligibility: suspended, terminated, deleted, restricted (mute), status-change race, staff MFA
  // ---------------------------------------------------------------------------

  it("enforces suspended, terminated, deleted, restricted (global mute), staff MFA, and mid-login suspension races", async () => {
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "suspended_user",
      email: "suspended@example.com",
      accountStatus: "suspended",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "terminated_user",
      email: "terminated@example.com",
      accountStatus: "terminated",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "deleted_user",
      email: "deleted@example.com",
      accountStatus: "deleted",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "muted_user",
      email: "muted@example.com",
      accountStatus: "restricted",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "staff_mod",
      email: "mod@example.com",
      staffRoleKey: "moderator",
    });
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "totp_user",
      email: "totp@example.com",
      enrollMfa: true,
    });

    // Suspended -> 403 ACCOUNT_SUSPENDED, no session
    const susp = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "suspended_user", password: VALID_PASSWORD })
      .expect(403);
    expect(susp.body.code).toBe("ACCOUNT_SUSPENDED");
    expect(susp.headers["set-cookie"]).toBeUndefined();

    // Terminated -> 403 ACCOUNT_TERMINATED, no session
    const term = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "terminated_user", password: VALID_PASSWORD })
      .expect(403);
    expect(term.body.code).toBe("ACCOUNT_TERMINATED");

    // Deleted -> generic 401 INVALID_CREDENTIALS
    const del = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "deleted_user", password: VALID_PASSWORD })
      .expect(401);
    expect(del.body.code).toBe("INVALID_CREDENTIALS");

    // Restricted (global mute) -> NOT treated as termination; authenticates with accountStatus='restricted'
    const muted = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "muted_user", password: VALID_PASSWORD })
      .expect(200);
    expect(muted.body.account.accountStatus).toBe("restricted");

    // Phase 1D: Staff account without verified MFA receives `enrollment_required` challenge (NO session cookie!)
    const staffRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "staff_mod", password: VALID_PASSWORD })
      .expect(200);
    expect(staffRes.body.authenticated).toBe(false);
    expect(staffRes.body.mfaRequired).toBe(true);
    expect(staffRes.body.mfaState).toBe("enrollment_required");
    expect(typeof staffRes.body.challengeToken).toBe("string");
    expect(staffRes.headers["set-cookie"]).toBeUndefined();

    // MFA-enrolled account receives `challenge_required` challenge (NO session cookie!)
    const totpRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "totp_user", password: VALID_PASSWORD })
      .expect(200);
    expect(totpRes.body.authenticated).toBe(false);
    expect(totpRes.body.mfaRequired).toBe(true);
    expect(totpRes.body.mfaState).toBe("challenge_required");
    expect(typeof totpRes.body.challengeToken).toBe("string");
    expect(totpRes.headers["set-cookie"]).toBeUndefined();

    // Concurrent account suspension during session creation (`FOR UPDATE` race protection)
    const { userId: raceStatusUserId } = await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "suspend_race",
      email: "suspend_race@example.com",
    });

    const lockClient = await adminDbHandle.pool.connect();
    try {
      await lockClient.query("BEGIN");
      await lockClient.query("SELECT id FROM app.users WHERE id = $1 FOR UPDATE", [
        raceStatusUserId,
      ]);

      const loginPromise = request(app.getHttpServer())
        .post("/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({ identifier: "suspend_race", password: VALID_PASSWORD });

      await new Promise((r) => setTimeout(r, 350));
      await lockClient.query(
        `UPDATE app.users SET account_status = 'suspended', updated_at = now() WHERE id = $1`,
        [raceStatusUserId],
      );
      await lockClient.query("COMMIT");

      const raceResult = await loginPromise;
      expect(raceResult.status).toBe(403);
      expect(raceResult.body.code).toBe("ACCOUNT_SUSPENDED");
      expect(raceResult.headers["set-cookie"]).toBeUndefined();
      expect(
        await dbHandle.db.select().from(sessions).where(eq(sessions.userId, raceStatusUserId)),
      ).toHaveLength(0);
    } finally {
      await lockClient.query("ROLLBACK").catch(() => {});
      lockClient.release();
    }

    // Suspending an ALREADY authenticated user immediately invalidates their existing session on next request!
    const { userId: liveRevokeUserId } = await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "live_suspend",
      email: "livesuspend@example.com",
    });
    const activeLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "live_suspend", password: VALID_PASSWORD })
      .expect(200);
    const activeCookie = extractCookiePair(activeLogin.headers["set-cookie"]);

    await dbHandle.db
      .update(users)
      .set({ accountStatus: "suspended" })
      .where(eq(users.id, liveRevokeUserId));

    await request(app.getHttpServer())
      .get("/v1/auth/sessions")
      .set("Cookie", activeCookie)
      .expect(401);
  });

  // ---------------------------------------------------------------------------
  // 6. HTTP Security: CSRF, spoofed forwarding headers, duplicate cookies, 16 KiB body cap, headers & logging
  // ---------------------------------------------------------------------------

  it("enforces CSRF origin/token checks, ignores spoofed forwarding headers, rejects duplicate cookies & oversized (>16 KiB) bodies, and redacts sensitive logs", async () => {
    await createActiveVerifiedUser(dbHandle, passwordService, {
      username: "http_sec_user",
      email: "httpsec@example.com",
    });

    // 1. CSRF rejection on unauthenticated mutation (cross-origin & same-site sibling subdomain)
    await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", "https://evil.example.net")
      .set("Sec-Fetch-Site", "cross-site")
      .send({ identifier: "http_sec_user", password: VALID_PASSWORD })
      .expect(403);

    await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-site")
      .send({ identifier: "http_sec_user", password: VALID_PASSWORD })
      .expect(403);

    // Authenticate cleanly to test authenticated CSRF + duplicate cookies
    const okLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "http_sec_user", password: VALID_PASSWORD })
      .expect(200);
    const goodCookie = extractCookiePair(okLogin.headers["set-cookie"]);

    // Authenticated mutation without X-CSRF-Token -> 403 CSRF_TOKEN_INVALID
    const badCsrf = await request(app.getHttpServer())
      .post("/v1/auth/logout-all")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", goodCookie)
      .expect(403);
    expect(badCsrf.body.code).toBe("CSRF_TOKEN_INVALID");

    // 2. Duplicate session cookies rejected fail-closed & suspicious security event recorded
    await request(app.getHttpServer())
      .get("/v1/auth/sessions")
      .set("Cookie", `${goodCookie}; ${LOCAL_DEV_SESSION_COOKIE_NAME}=${"B".repeat(43)}`)
      .expect(401);

    const smuggleEvents = await dbHandle.db
      .select()
      .from(securityEvents)
      .where(and(eq(securityEvents.category, "auth.activity.suspicious")));
    expect(
      smuggleEvents.some(
        (e) => (e.meta as Record<string, unknown>).signal === "cookie_smuggling_detected",
      ),
    ).toBe(true);

    // 3. Oversized (> 16 KiB) auth request rejected 413 PAYLOAD_TOO_LARGE before parsing/crypto
    const oversized = JSON.stringify({
      identifier: "http_sec_user",
      password: "a".repeat(17_000),
    });
    const tooLargeRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Content-Type", "application/json")
      .send(oversized)
      .expect(413);
    assertAuthHeaders(tooLargeRes.headers);
    expect(tooLargeRes.body.code).toBe("PAYLOAD_TOO_LARGE");

    // 4. Spoofed X-Forwarded-For / CF-IPCountry headers CANNOT bypass IP rate limit when trustedProxyHops=0
    const strictIpApp = await createConfiguredApiApp(
      buildTestConfig(testUrl, {
        TRUSTED_PROXY_HOPS: "0",
        TRUST_CLOUDFLARE_HEADERS: "false",
        RATE_LIMIT_LOGIN_PER_IP_HOUR: "2",
      }),
    );
    await strictIpApp.init();
    try {
      for (let i = 0; i < 2; i += 1) {
        await request(strictIpApp.getHttpServer())
          .post("/v1/auth/login")
          .set("Origin", ORIGIN)
          .set("Sec-Fetch-Site", "same-origin")
          .set("X-Forwarded-For", `198.51.100.${i + 1}`)
          .set("CF-IPCountry", "US")
          .send({ identifier: `nobody_${i}`, password: "wrong-password-123456" })
          .expect(401);
      }
      // 3rd request with a DIFFERENT spoofed X-Forwarded-For MUST STILL hit the 2/hr IP limit on 127.0.0.1!
      const spoofed3 = await request(strictIpApp.getHttpServer())
        .post("/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("X-Forwarded-For", "203.0.113.99")
        .set("CF-IPCountry", "GB")
        .send({ identifier: "nobody_3", password: "wrong-password-123456" })
        .expect(429);
      expect(spoofed3.body.code).toBe("RATE_LIMITED");
    } finally {
      await strictIpApp.close();
    }

    // 5. Structured logger redaction check: passwords, cookies, token hashes, and DOB are redacted
    const capturedLines: string[] = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((line?: unknown) => {
      capturedLines.push(String(line ?? ""));
    });
    try {
      const testLogger = createLogger({
        service: "api",
        env: "local",
        level: "info",
      });
      testLogger.info("auth_audit_probe", {
        password: VALID_PASSWORD,
        cookie: goodCookie,
        tokenHash: "a".repeat(64),
        dateOfBirth: "1995-05-15",
        safeField: "ok",
      });
    } finally {
      logSpy.mockRestore();
    }
    expect(capturedLines).toHaveLength(1);
    expect(capturedLines[0]).not.toContain(VALID_PASSWORD);
    expect(capturedLines[0]).not.toContain(extractRawCookieToken(goodCookie));
    expect(capturedLines[0]).not.toContain("a".repeat(64));
    expect(capturedLines[0]).not.toContain("1995-05-15");
    expect(capturedLines[0]).toContain("ok");
  });
});
