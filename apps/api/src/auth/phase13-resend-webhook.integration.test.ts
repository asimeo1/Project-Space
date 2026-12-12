import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import { emailSuppressions, emailWebhookEvents, outboxEvents } from "@retro-social/db";
import { eq, type DbHandle } from "@retro-social/db/client";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { createConfiguredApiApp } from "../bootstrap.js";
import { APP_DB_HANDLE } from "../tokens.js";
import {
  bounceEventFixture,
  buildResendWebhookHeaders,
  complaintEventFixture,
  deliveredEventFixture,
  RESEND_WEBHOOK_TEST_SECRET,
} from "./resend-webhook.fixtures.js";

const ORIGIN = "http://app.project-space.local:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";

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
    INVITE_ONLY_REGISTRATION_ENABLED: "false",
    ANTIBOT_PROVIDER: "local_test",
    EMAIL_PROVIDER: "local_mailpit",
    RESEND_WEBHOOK_SECRET: RESEND_WEBHOOK_TEST_SECRET,
    AGE_ASSURANCE_PROVIDER: "dob_only_unverified",
    ...overrides,
  });
}

async function startApp(cfg: ServerConfig): Promise<{
  app: INestApplication;
  db: DbHandle;
}> {
  const app = await createConfiguredApiApp(cfg);
  await app.init();
  const db = app.get<DbHandle>(APP_DB_HANDLE);
  return { app, db };
}

describe("Phase 13 Resend webhook HTTP endpoint", () => {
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
  });

  afterAll(async () => {
    await redisCleanup.quit().catch(() => undefined);
    await adminDbHandle.close();
  });

  it("fails closed with 503 when webhook secret is unset", async () => {
    const cfg = buildTestConfig(testUrl, { RESEND_WEBHOOK_SECRET: "" });
    const { app } = await startApp(cfg);
    try {
      const payload = JSON.stringify(bounceEventFixture());
      const headers = buildResendWebhookHeaders({ payload, svixId: "msg_inactive_1" });
      const res = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(headers)
        .send(payload);
      expect(res.status).toBe(503);
      expect(res.body.code).toBe("EMAIL_WEBHOOK_INACTIVE");
    } finally {
      await app.close();
    }
  });

  it("rejects forged signatures", async () => {
    const cfg = buildTestConfig(testUrl);
    const { app } = await startApp(cfg);
    try {
      const payload = JSON.stringify(bounceEventFixture());
      const res = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set({
          "svix-id": "msg_forged_1",
          "svix-timestamp": String(Math.floor(Date.now() / 1000)),
          "svix-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
          "content-type": "application/json",
        })
        .send(payload);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe("EMAIL_WEBHOOK_SIGNATURE_INVALID");
    } finally {
      await app.close();
    }
  });

  it("rejects replayed / expired timestamps", async () => {
    const cfg = buildTestConfig(testUrl);
    const { app } = await startApp(cfg);
    try {
      const payload = JSON.stringify(bounceEventFixture());
      const staleTs = String(Math.floor(Date.now() / 1000) - 10_000);
      const headers = buildResendWebhookHeaders({
        payload,
        svixId: "msg_replay_1",
        svixTimestamp: staleTs,
      });
      const res = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(headers)
        .send(payload);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe("EMAIL_WEBHOOK_REPLAY_REJECTED");
    } finally {
      await app.close();
    }
  });

  it("rejects malformed JSON and schema-invalid events after valid signature", async () => {
    const cfg = buildTestConfig(testUrl);
    const { app } = await startApp(cfg);
    try {
      const malformed = "{not-json";
      const malformedHeaders = buildResendWebhookHeaders({
        payload: malformed,
        svixId: "msg_malformed_1",
      });
      const badJson = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(malformedHeaders)
        .send(malformed);
      // Body middleware may reject invalid JSON before controller; accept 400 either way.
      expect(badJson.status).toBe(400);

      const invalid = JSON.stringify({
        type: "email.opened",
        created_at: "2024-01-15T12:00:00.000Z",
        data: { email_id: "x" },
      });
      const invalidHeaders = buildResendWebhookHeaders({
        payload: invalid,
        svixId: "msg_schema_1",
      });
      const badSchema = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(invalidHeaders)
        .send(invalid);
      expect(badSchema.status).toBe(400);
      expect(badSchema.body.code).toBe("EMAIL_WEBHOOK_SCHEMA_INVALID");
    } finally {
      await app.close();
    }
  });

  it("ingests bounce/complaint idempotently, suppresses recipients, reconciles outbox, and never mutates users", async () => {
    const cfg = buildTestConfig(testUrl);
    const { app, db } = await startApp(cfg);
    try {
      const messageId = "ae2014de-c168-4c61-8267-70d2662a1ce1";
      const publishedAt = new Date();
      await db.db.insert(outboxEvents).values({
        eventId: "11111111-1111-4111-8111-111111111111",
        eventType: "auth.email.security_notice",
        payloadVersion: 1,
        payload: { sealed: true },
        status: "published",
        attemptCount: 1,
        createdAt: publishedAt,
        publishedAt,
        providerMessageId: messageId,
      });

      const bouncePayload = JSON.stringify(bounceEventFixture());
      const bounceHeaders = buildResendWebhookHeaders({
        payload: bouncePayload,
        svixId: "msg_bounce_1",
      });

      const first = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(bounceHeaders)
        .send(bouncePayload);
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ ok: true, status: "processed" });
      expect(JSON.stringify(first.body)).not.toContain("Welcome to Acme");

      const dup = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(bounceHeaders)
        .send(bouncePayload);
      expect(dup.status).toBe(200);
      expect(dup.body.status).toBe("duplicate");

      const events = await db.db.select().from(emailWebhookEvents);
      expect(events).toHaveLength(1);
      expect(JSON.stringify(events[0]!.metadataJson)).not.toContain("Welcome to Acme");

      const suppressions = await db.db
        .select()
        .from(emailSuppressions)
        .where(eq(emailSuppressions.emailNormalized, "bounce@example.com"));
      expect(suppressions).toHaveLength(1);
      expect(suppressions[0]!.active).toBe(true);
      expect(suppressions[0]!.reason).toBe("bounce");

      const outbox = await db.db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.providerMessageId, messageId));
      expect(outbox[0]!.deliveryOutcome).toBe("bounced");
      expect(outbox[0]!.status).toBe("published");

      const complaintPayload = JSON.stringify(complaintEventFixture());
      const complaintHeaders = buildResendWebhookHeaders({
        payload: complaintPayload,
        svixId: "msg_complaint_1",
      });
      const complaint = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(complaintHeaders)
        .send(complaintPayload);
      expect(complaint.status).toBe(200);

      const complaintSuppress = await db.db
        .select()
        .from(emailSuppressions)
        .where(eq(emailSuppressions.emailNormalized, "complaint@example.com"));
      expect(complaintSuppress.some((r) => r.active && r.reason === "complaint")).toBe(true);

      // Delivered event should not create suppressions or touch users table via webhook.
      const deliveredPayload = JSON.stringify(deliveredEventFixture());
      const deliveredHeaders = buildResendWebhookHeaders({
        payload: deliveredPayload,
        svixId: "msg_delivered_1",
      });
      const delivered = await request(app.getHttpServer())
        .post("/v1/webhooks/email/resend")
        .set(deliveredHeaders)
        .send(deliveredPayload);
      expect(delivered.status).toBe(200);

      const userCount = await db.pool.query(`SELECT count(*)::int AS n FROM app.users`);
      expect(userCount.rows[0].n).toBe(0);
    } finally {
      await app.close();
    }
  });
});
