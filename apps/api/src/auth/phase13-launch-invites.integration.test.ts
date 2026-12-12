import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import { launchInviteRedemptions, launchInvites, legalPolicies, users } from "@retro-social/db";
import { eq, type DbHandle } from "@retro-social/db/client";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { createConfiguredApiApp } from "../bootstrap.js";
import { APP_DB_HANDLE } from "../tokens.js";

const ORIGIN = "http://app.project-space.local:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const VALID_PASSWORD = "purple monkey dishwasher test phrase";
const POLICY = "2026-12-01";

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
    PUBLIC_REGISTRATION_ENABLED: "false",
    INVITE_ONLY_REGISTRATION_ENABLED: "true",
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

function registerPayload(overrides: Record<string, unknown> = {}) {
  const suffix = Math.random().toString(36).slice(2, 8);
  return {
    username: `inv_${suffix}`,
    displayName: "Invite Tester",
    email: `invite.${suffix}@example.com`,
    password: VALID_PASSWORD,
    passwordConfirmation: VALID_PASSWORD,
    dateOfBirth: "1998-06-15",
    acceptedTermsVersion: POLICY,
    acceptedPrivacyVersion: POLICY,
    acceptedCommunityRulesVersion: POLICY,
    antiBotToken: `local-pass-p13-${suffix}`,
    ...overrides,
  };
}

describe("Phase 13 launch invite registration", () => {
  let testUrl: string;
  let adminDbHandle: DbHandle;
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
  }, 120_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDbHandle);
    const effectiveAt = new Date("2026-01-01T00:00:00.000Z");
    await adminDbHandle.db.insert(legalPolicies).values([
      { policyType: "terms_of_service", policyVersion: POLICY, effectiveAt },
      { policyType: "privacy_policy", policyVersion: POLICY, effectiveAt },
      { policyType: "community_standards", policyVersion: POLICY, effectiveAt },
    ]);
    const keys = await redisCleanup.keys("ps:rl:v2:*");
    if (keys.length > 0) await redisCleanup.del(...keys);
  });

  afterAll(async () => {
    if (adminDbHandle) await adminDbHandle.close();
    if (redisCleanup) redisCleanup.disconnect();
  });

  it("requires an invite token when invite-only mode is enabled", async () => {
    const app: INestApplication = await createConfiguredApiApp(buildTestConfig(testUrl));
    await app.init();
    try {
      const res = await request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload())
        .expect(403);
      expect(res.body.code).toBe("INVITE_REQUIRED");
      expect(await adminDbHandle.db.select().from(users)).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it("redeems a valid invite once and rejects replay", async () => {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    const [invite] = await adminDbHandle.db
      .insert(launchInvites)
      .values({
        tokenHash,
        maxUses: 1,
        useCount: 0,
        expiresAt: new Date(Date.now() + 3_600_000),
        label: "phase13-test",
      })
      .returning({ id: launchInvites.id });

    const app: INestApplication = await createConfiguredApiApp(buildTestConfig(testUrl));
    await app.init();
    const dbHandle = app.get<DbHandle>(APP_DB_HANDLE);
    try {
      const res = await request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ inviteToken: rawToken }))
        .expect(201);
      expect(res.body.registered).toBe(true);

      const [updated] = await dbHandle.db
        .select()
        .from(launchInvites)
        .where(eq(launchInvites.id, invite!.id));
      expect(updated?.useCount).toBe(1);
      expect(await dbHandle.db.select().from(launchInviteRedemptions)).toHaveLength(1);

      const replay = await request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ inviteToken: rawToken }))
        .expect(403);
      expect(replay.body.code).toBe("INVITE_INVALID");
    } finally {
      await app.close();
    }
  });

  it("rejects concurrent double-redeem races for maxUses=1 (at most one account)", async () => {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    await adminDbHandle.db.insert(launchInvites).values({
      tokenHash,
      maxUses: 1,
      useCount: 0,
      expiresAt: new Date(Date.now() + 3_600_000),
      label: "phase13-race",
    });

    const app: INestApplication = await createConfiguredApiApp(buildTestConfig(testUrl));
    await app.init();
    try {
      const payloads = [
        registerPayload({ inviteToken: rawToken }),
        registerPayload({ inviteToken: rawToken }),
      ];
      const results = await Promise.all(
        payloads.map((body) =>
          request(app.getHttpServer())
            .post("/v1/auth/register")
            .set("Origin", ORIGIN)
            .set("Sec-Fetch-Site", "same-origin")
            .send(body),
        ),
      );
      const successes = results.filter((r) => r.status === 201);
      const failures = results.filter((r) => r.status !== 201);
      expect(successes).toHaveLength(1);
      expect(failures.length).toBeGreaterThanOrEqual(1);
      expect(failures.every((r) => r.status === 403)).toBe(true);
      expect(await adminDbHandle.db.select().from(users)).toHaveLength(1);
      expect(await adminDbHandle.db.select().from(launchInviteRedemptions)).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("rejects revoked invites before registration", async () => {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    const createdAt = new Date(Date.now() - 60_000);
    await adminDbHandle.db.insert(launchInvites).values({
      tokenHash,
      maxUses: 5,
      useCount: 0,
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt,
      revokedAt: new Date(),
      label: "phase13-revoked",
    });

    const app: INestApplication = await createConfiguredApiApp(buildTestConfig(testUrl));
    await app.init();
    try {
      const res = await request(app.getHttpServer())
        .post("/v1/auth/register")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send(registerPayload({ inviteToken: rawToken }))
        .expect(403);
      expect(res.body.code).toBe("INVITE_INVALID");
      expect(await adminDbHandle.db.select().from(users)).toHaveLength(0);
    } finally {
      await app.close();
    }
  });
});
