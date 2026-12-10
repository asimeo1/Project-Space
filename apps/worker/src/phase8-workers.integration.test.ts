import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  conversationParticipants,
  conversations,
  messageBodies,
  messages,
  messageSearchTokens,
  moderationItemRevisions,
  moderationItems,
  moderationJobs,
  notifications,
  realtimeOutboxEvents,
  users,
} from "@retro-social/db";
import { createDb, eq, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { S3MediaStorageClient } from "@retro-social/moderation";
import { ModerationJobProcessor } from "./moderation-processor.js";
import {
  MessagingNotificationWorker,
  purgePhase8ExpiredRecords,
  RealtimeOutboxWorker,
} from "./phase8-workers.js";

const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";

describe("Phase 8 Workers & Least-Privilege Worker Isolation (retro_worker_runtime)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;
  let redis: Redis;
  let config: ServerConfig;

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase8_w_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const workerUrl = buildRoleConnectionString(
      testDbUrl,
      DATABASE_ROLES.workerRuntime,
      rolePassword,
    );
    workerDb = createDb({ connectionString: workerUrl });
    redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });

    config = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: workerUrl,
      REDIS_URL,
      SESSION_SECRET: "phase8_worker_test_session_secret_0123456789abcd",
      RATE_LIMIT_KEY_SECRET: "phase8_worker_test_rl_secret_0123456789abcdef01",
      MESSAGE_SEARCH_KEY: "ee".repeat(32),
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090",
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
    });
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
  });

  afterAll(async () => {
    await redis?.quit();
    await workerDb?.close();
    await adminDb?.close();
  });

  async function seedUser(username: string): Promise<string> {
    const [u] = await adminDb.db
      .insert(users)
      .values({
        username,
        usernameNormalized: username.toLowerCase(),
        displayName: username,
        accountStatus: "active",
        emailVerifiedAt: new Date(),
      })
      .returning();
    return u!.id;
  }

  it("1. retro_worker_runtime has ZERO SELECT/INSERT/UPDATE/DELETE privilege on app.message_bodies", async () => {
    await expect(workerDb.pool.query(`SELECT count(*) FROM app.message_bodies`)).rejects.toThrow(
      /permission denied/i,
    );
  });

  it("2. ModerationJobProcessor promotes pending message under retro_worker_runtime, populates blind-index tokens, and RealtimeOutboxWorker dispatches to Redis", async () => {
    const aliceId = await seedUser("p8w_alice");
    const bobId = await seedUser("p8w_bob");

    const convId = randomUUID();
    const msgId = randomUUID();
    await adminDb.db.insert(conversations).values({
      id: convId,
      conversationType: "direct_im",
      directPairKey: [aliceId, bobId].sort().join(":"),
      createdByUserId: aliceId,
      status: "active",
      lastSeq: 1,
    });
    await adminDb.db.insert(conversationParticipants).values([
      { conversationId: convId, userId: aliceId, role: "member", membershipStatus: "active" },
      { conversationId: convId, userId: bobId, role: "member", membershipStatus: "active" },
    ]);
    await adminDb.db.insert(messages).values({
      id: msgId,
      conversationId: convId,
      seq: 1,
      clientIdempotencyKey: `idem-${msgId}`,
      senderUserId: aliceId,
      status: "pending_moderation",
      contentSha256: createHash("sha256").update("pending").digest("hex"),
    });

    const text = "Hello Bob from synthwave retro messenger";
    const [item] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "private_message",
        externalRefId: `message:${msgId}`,
        authorUserId: aliceId,
        visibilityScope: "private",
        lifecycleState: "pending_automated_assessment",
        currentRevisionNumber: 1,
      })
      .returning();
    await adminDb.db
      .update(messages)
      .set({ moderationItemId: item!.id })
      .where(eq(messages.id, msgId));

    const [rev] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: item!.id,
        revisionNumber: 1,
        contentSha256: createHash("sha256").update(text).digest("hex"),
        originalText: text,
        normalizedSummary: {},
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: aliceId,
      })
      .returning();
    await adminDb.db.insert(moderationJobs).values({
      itemId: item!.id,
      revisionId: rev!.id,
      revisionNumber: 1,
      jobType: "text_and_link_assess",
      dedupeKey: `p8w:${item!.id}:1`,
      policyVersion: "synthetic-local-baseline-v1:links-v1",
      status: "queued",
      priority: "normal",
    });

    const s3 = new S3MediaStorageClient(config.s3);
    const processor = new ModerationJobProcessor(workerDb, config, s3);
    const processed = await processor.processBatch();
    expect(processed.completed).toBe(1);

    const [updatedMsg] = await adminDb.db
      .select()
      .from(messages)
      .where(eq(messages.id, msgId))
      .limit(1);
    expect(updatedMsg!.status).toBe("approved");

    const tokens = await adminDb.db
      .select()
      .from(messageSearchTokens)
      .where(eq(messageSearchTokens.messageId, msgId));
    expect(tokens.length).toBeGreaterThanOrEqual(3);

    // Subscribe to Redis ps:rt:events and run RealtimeOutboxWorker
    const sub = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });
    const received: string[] = [];
    await sub.subscribe("ps:rt:events");
    sub.on("message", (_ch, payload) => received.push(payload));

    const outboxWorker = new RealtimeOutboxWorker(workerDb, redis);
    const outboxResult = await outboxWorker.runBatch();
    expect(outboxResult.dispatched).toBeGreaterThanOrEqual(1);

    await new Promise((r) => setTimeout(r, 100));
    expect(received.some((p) => p.includes(msgId))).toBe(true);
    await sub.quit();

    // MessagingNotificationWorker creates zero-plaintext notification for Bob (not Alice)
    const notifWorker = new MessagingNotificationWorker(workerDb);
    const notifResult = await notifWorker.runBatch();
    expect(notifResult.notified).toBeGreaterThanOrEqual(1);

    const bobNotifs = await adminDb.db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, bobId));
    expect(bobNotifs.length).toBe(1);
    expect(bobNotifs[0]!.safeSummary).not.toContain("synthwave");
  });

  it("3. Retention purge fails closed by default (zero message body deletions), and when explicitly enabled preserves both message-level and conversation-level legal holds", async () => {
    const aliceId = await seedUser("p8w_ret_alice");
    const convHeld = randomUUID();
    const convExpired = randomUUID();
    const past = new Date(Date.now() - 86400_000);
    const oldOutbox = new Date(Date.now() - 48 * 3_600_000);

    await adminDb.db.insert(conversations).values([
      {
        id: convHeld,
        conversationType: "group_chat",
        title: "Held Group",
        createdByUserId: aliceId,
        status: "active",
        legalHold: true,
      },
      {
        id: convExpired,
        conversationType: "group_chat",
        title: "Expired Group",
        createdByUserId: aliceId,
        status: "active",
        legalHold: false,
      },
    ]);

    const heldMsgId = randomUUID();
    const convHeldMsgId = randomUUID();
    const expMsgId = randomUUID();
    await adminDb.db.insert(messages).values([
      {
        id: heldMsgId,
        conversationId: convExpired,
        seq: 1,
        clientIdempotencyKey: `idem-${heldMsgId}`,
        senderUserId: aliceId,
        status: "approved",
        contentSha256: createHash("sha256").update("held").digest("hex"),
        legalHold: true,
        retentionExpiresAt: past,
      },
      {
        id: convHeldMsgId,
        conversationId: convHeld,
        seq: 1,
        clientIdempotencyKey: `idem-${convHeldMsgId}`,
        senderUserId: aliceId,
        status: "approved",
        contentSha256: createHash("sha256").update("conv-held").digest("hex"),
        // Even with message.legalHold = false, conversation.legalHold = true MUST preserve it!
        legalHold: false,
        retentionExpiresAt: past,
      },
      {
        id: expMsgId,
        conversationId: convExpired,
        seq: 2,
        clientIdempotencyKey: `idem-${expMsgId}`,
        senderUserId: aliceId,
        status: "approved",
        contentSha256: createHash("sha256").update("expired").digest("hex"),
        legalHold: false,
        retentionExpiresAt: past,
      },
    ]);
    await adminDb.db.insert(messageBodies).values([
      {
        messageId: heldMsgId,
        keyVersion: "msg-local-v1",
        bodyCiphertext: "v1:ct:held",
        charCount: 10,
      },
      {
        messageId: convHeldMsgId,
        keyVersion: "msg-local-v1",
        bodyCiphertext: "v1:ct:conv-held",
        charCount: 15,
      },
      {
        messageId: expMsgId,
        keyVersion: "msg-local-v1",
        bodyCiphertext: "v1:ct:expired",
        charCount: 13,
      },
    ]);

    // Seed old dispatched outbox row (should purge) and old dead DLQ row (must remain)
    const oldDispatchedId = randomUUID();
    const oldDeadId = randomUUID();
    await adminDb.db.insert(realtimeOutboxEvents).values([
      {
        id: oldDispatchedId,
        eventType: "message.new",
        targetRoom: `conv:${convExpired}`,
        payloadJson: { conversationId: convExpired },
        status: "dispatched",
        dispatchedAt: oldOutbox,
        createdAt: oldOutbox,
      },
      {
        id: oldDeadId,
        eventType: "message.new",
        targetRoom: `conv:${convExpired}`,
        payloadJson: { conversationId: convExpired },
        status: "dead",
        attemptCount: 5,
        lastError: "redis_down",
        createdAt: oldOutbox,
      },
    ]);

    // A. Default call (allowMessageBodyPurge omitted -> false): MUST NOT delete any message/body!
    const safeDefault = await purgePhase8ExpiredRecords(workerDb, new Date());
    expect(safeDefault.messagePurgeSkippedDisabled).toBe(true);
    expect(safeDefault.purgedMessages).toBe(0);
    expect(safeDefault.purgedOutboxEvents).toBe(1);

    // ExpMsg and its encrypted body MUST still exist when purge is disabled
    const [stillThere] = await adminDb.db
      .select()
      .from(messageBodies)
      .where(eq(messageBodies.messageId, expMsgId))
      .limit(1);
    expect(stillThere).toBeTruthy();

    // Dead-letter outbox row MUST be preserved for operator triage
    const [deadRow] = await adminDb.db
      .select()
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.id, oldDeadId))
      .limit(1);
    expect(deadRow).toBeTruthy();

    // B. Explicit allowMessageBodyPurge: true -> purges ONLY expired non-held message while preserving BOTH holds
    const explicitResult = await purgePhase8ExpiredRecords(adminDb, new Date(), {
      allowMessageBodyPurge: true,
    });
    expect(explicitResult.messagePurgeSkippedDisabled).toBe(false);
    expect(explicitResult.purgedMessages).toBe(1);

    const [heldRow] = await adminDb.db
      .select()
      .from(messages)
      .where(eq(messages.id, heldMsgId))
      .limit(1);
    expect(heldRow).toBeTruthy();

    const [convHeldRow] = await adminDb.db
      .select()
      .from(messages)
      .where(eq(messages.id, convHeldMsgId))
      .limit(1);
    expect(convHeldRow).toBeTruthy();

    const [expRow] = await adminDb.db
      .select()
      .from(messages)
      .where(eq(messages.id, expMsgId))
      .limit(1);
    expect(expRow).toBeUndefined();
  });

  it("4. RealtimeOutboxWorker two-phase safety: PG finalize failure after Redis accept recovers via lease expiry with stable eventId (at-least-once) and transitions to DLQ after maxAttempts", async () => {
    const aliceId = await seedUser("p8w_outbox_alice");
    const convId = randomUUID();
    const okMsgId = randomUUID();
    const failMsgId = randomUUID();

    await adminDb.db.insert(conversations).values({
      id: convId,
      conversationType: "group_chat",
      title: "Outbox Resilience Group",
      createdByUserId: aliceId,
      status: "active",
      lastSeq: 2,
    });
    await adminDb.db.insert(messages).values([
      {
        id: failMsgId,
        conversationId: convId,
        seq: 1,
        clientIdempotencyKey: `idem-${failMsgId}`,
        senderUserId: aliceId,
        status: "approved",
        contentSha256: createHash("sha256").update("m1").digest("hex"),
      },
      {
        id: okMsgId,
        conversationId: convId,
        seq: 2,
        clientIdempotencyKey: `idem-${okMsgId}`,
        senderUserId: aliceId,
        status: "approved",
        contentSha256: createHash("sha256").update("m2").digest("hex"),
      },
    ]);

    const failOutboxId = randomUUID();
    const okOutboxId = randomUUID();
    const stableEventId = randomUUID();
    const t0 = new Date();
    await adminDb.db.insert(realtimeOutboxEvents).values([
      {
        id: failOutboxId,
        eventId: stableEventId,
        eventType: "message.new",
        targetRoom: `conv:${convId}`,
        payloadJson: { conversationId: convId, messageId: failMsgId, seq: 1 },
        status: "pending",
        nextAttemptAt: t0,
        createdAt: t0,
      },
      {
        id: okOutboxId,
        eventType: "message.new",
        targetRoom: `conv:${convId}`,
        payloadJson: { conversationId: convId, messageId: okMsgId, seq: 2 },
        status: "pending",
        nextAttemptAt: t0,
        createdAt: new Date(t0.getTime() + 10),
      },
    ]);

    const sub = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });
    const received: Array<{ eventId: string; payload: { messageId?: string } }> = [];
    await sub.subscribe("ps:rt:events");
    sub.on("message", (_ch, raw) => {
      received.push(JSON.parse(raw) as { eventId: string; payload: { messageId?: string } });
    });

    // Attempt 1: Redis accepts BOTH events, then PG finalize fails ONLY on failOutboxId
    const faultWorker = new RealtimeOutboxWorker(workerDb, redis, {
      maxAttempts: 2,
      leaseDurationMs: 5_000,
      onBeforeFinalizeDispatched: (rowId) => {
        if (rowId === failOutboxId) {
          throw new Error("simulated_pg_commit_failure_after_redis_publish");
        }
      },
    });
    const batch1 = await faultWorker.runBatch(t0);
    expect(batch1.claimed).toBe(2);
    expect(batch1.dispatched).toBe(1);
    expect(batch1.finalizeFailed).toBe(1);

    // Sibling row okOutboxId MUST be dispatched cleanly (NOT rolled back by failOutboxId)
    const [okAfter1] = await adminDb.db
      .select()
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.id, okOutboxId));
    expect(okAfter1!.status).toBe("dispatched");

    // failOutboxId remains in 'processing' with attemptCount = 1 until lease expires
    const [failAfter1] = await adminDb.db
      .select()
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.id, failOutboxId));
    expect(failAfter1!.status).toBe("processing");
    expect(failAfter1!.attemptCount).toBe(1);

    // Attempt 2 AFTER lease expires -> recovers lease and redelivers exact same eventId cleanly!
    const healthyWorker = new RealtimeOutboxWorker(workerDb, redis, {
      maxAttempts: 2,
      leaseDurationMs: 5_000,
    });
    const tAfterLease = new Date(t0.getTime() + 6_000);
    const batch2 = await healthyWorker.runBatch(tAfterLease);
    expect(batch2.recoveredLeases).toBe(1);
    expect(batch2.dispatched).toBe(1);

    await new Promise((r) => setTimeout(r, 100));
    const deliveredForFail = received.filter((e) => e.payload?.messageId === failMsgId);
    expect(deliveredForFail.length).toBe(2);
    // Both deliveries carry the exact same deterministic eventId so clients deduplicate cleanly
    expect(deliveredForFail[0]!.eventId).toBe(stableEventId);
    expect(deliveredForFail[1]!.eventId).toBe(stableEventId);

    const [failAfter2] = await adminDb.db
      .select()
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.id, failOutboxId));
    expect(failAfter2!.status).toBe("dispatched");

    // Verify stale-lease dead-lettering when maxAttempts is exhausted
    const exhaustedId = randomUUID();
    await adminDb.db.insert(realtimeOutboxEvents).values({
      id: exhaustedId,
      eventType: "message.new",
      targetRoom: `conv:${convId}`,
      payloadJson: { conversationId: convId, messageId: okMsgId, seq: 2 },
      status: "processing",
      attemptCount: 2,
      leaseExpiresAt: new Date(t0.getTime() - 1_000),
      createdAt: t0,
    });
    const dlqBatch = await healthyWorker.runBatch(new Date(t0.getTime() + 10_000));
    expect(dlqBatch.deadLettered).toBe(1);
    const [dlqRow] = await adminDb.db
      .select()
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.id, exhaustedId));
    expect(dlqRow!.status).toBe("dead");

    await sub.quit();
  });

  it("5. RealtimeOutboxWorker suppresses stale message.new events for removed or quarantined messages on retry/replay", async () => {
    const aliceId = await seedUser("p8w_suppress_alice");
    const convId = randomUUID();
    const removedMsgId = randomUUID();

    await adminDb.db.insert(conversations).values({
      id: convId,
      conversationType: "group_chat",
      title: "Suppression Test",
      createdByUserId: aliceId,
      status: "active",
      lastSeq: 1,
    });
    await adminDb.db.insert(messages).values({
      id: removedMsgId,
      conversationId: convId,
      seq: 1,
      clientIdempotencyKey: `idem-${removedMsgId}`,
      senderUserId: aliceId,
      status: "removed",
      contentSha256: createHash("sha256").update("removed").digest("hex"),
    });

    const outboxId = randomUUID();
    await adminDb.db.insert(realtimeOutboxEvents).values({
      id: outboxId,
      eventType: "message.new",
      targetRoom: `conv:${convId}`,
      payloadJson: { conversationId: convId, messageId: removedMsgId, seq: 1 },
      status: "pending",
      nextAttemptAt: new Date(Date.now() - 1_000),
    });

    const sub = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });
    const received: string[] = [];
    await sub.subscribe("ps:rt:events");
    sub.on("message", (_ch, raw) => received.push(raw));

    const outboxWorker = new RealtimeOutboxWorker(workerDb, redis);
    const res = await outboxWorker.runBatch();
    expect(res.suppressed).toBe(1);
    expect(res.dispatched).toBe(0);

    await new Promise((r) => setTimeout(r, 100));
    expect(received.some((p) => p.includes(removedMsgId))).toBe(false);
    await sub.quit();
  });
});
