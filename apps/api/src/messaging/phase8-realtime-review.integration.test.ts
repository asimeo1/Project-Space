import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { io, type Socket } from "socket.io-client";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  accountEnforcements,
  communities,
  communityCategories,
  communityConfig,
  communityMembers,
  conversationParticipants,
  conversations,
  legalPolicies,
  messagingConfig,
  seedPhase7ForumCatalogue,
  users,
} from "@retro-social/db";
import {
  eq,
  seedRbacCatalogue,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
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
import type {
  ConversationRemovedEvent,
  PresenceHeartbeatAck,
  PresenceSubscribeAck,
  PresenceUpdateEvent,
  RealtimeReadyEvent,
  TypingUpdateEvent,
} from "@retro-social/shared";
import { createConfiguredApiApp } from "../bootstrap.js";
import { AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";
import { REALTIME_EVENTS_CHANNEL } from "./realtime-bus.service.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase8-Realtime-Review-Password!2026";
const SANDBOX_SECRET = "phase8_rt_review_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-p8rt-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractCookieValue(setCookieHeader: string[] | string | undefined): string {
  const arr = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const raw = arr.find((c) => c.startsWith("ps_session") || c.startsWith("__Host-ps_session"));
  if (!raw) throw new Error(`Missing ps_session cookie: ${JSON.stringify(arr)}`);
  return raw.split(";")[0]!;
}

async function seedBaseline(adminDb: DbHandle): Promise<void> {
  await withTransaction(adminDb.db, async (tx) => {
    await seedRbacCatalogue(tx);
  });
  await seedPhase7ForumCatalogue(adminDb.pool);
  await adminDb.db
    .insert(legalPolicies)
    .values([
      {
        policyType: "terms_of_service",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00Z"),
      },
      {
        policyType: "privacy_policy",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00Z"),
      },
      {
        policyType: "community_standards",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00Z"),
      },
    ])
    .onConflictDoNothing();

  await adminDb.db
    .insert(communityCategories)
    .values({
      slug: "retro-computing",
      name: "Retro Computing",
      description: "Vintage hardware",
      sortOrder: 1,
    })
    .onConflictDoNothing();

  await adminDb.db
    .insert(messagingConfig)
    .values({
      version: 1,
      isActive: true,
      maxGroupParticipants: 25,
      maxGroupInvitesPerDay: 20,
      maxWsConnectionsPerUser: 5,
      maxImBodyChars: 4000,
      maxMailBodyChars: 16000,
      maxAttachmentsPerMessage: 4,
      defaultRetentionDays: null,
      messageBodyPurgeEnabled: false,
      changeReason: "Phase 8 realtime review baseline",
    })
    .onConflictDoNothing();

  await adminDb.db
    .insert(communityConfig)
    .values({
      version: 1,
      isActive: true,
      eligibilityMode: "local_trust_only",
      minAccountAgeDays: 0,
      maxOwnedCommunitiesPerUser: 5,
      maxCommunityInvitesPerDay: 20,
      changeReason: "Phase 8 realtime review baseline",
    })
    .onConflictDoNothing();
}

function waitForEvent<T>(
  socket: Socket,
  eventName: string,
  predicate?: (payload: T) => boolean,
  timeoutMs = 5_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for socket event "${eventName}"`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!predicate || predicate(payload)) {
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve(payload);
      }
    };
    socket.on(eventName, handler);
  });
}

function emitWithAck<T>(socket: Socket, eventName: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(eventName, payload, (ack: T) => resolve(ack));
  });
}

describe("Phase 8 Final Review — Multi-Instance Realtime Contracts (P8-REV-01/02), Live Authz & Cross-Instance Control Bus", () => {
  let adminDb: DbHandle;
  let appA: INestApplication;
  let appB: INestApplication;
  let redis: Redis;
  let portA: number;
  let portB: number;
  let configA: ServerConfig;

  const openSockets: Socket[] = [];

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase8_rt_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const apiRuntimeUrl = buildRoleConnectionString(
      testDbUrl,
      DATABASE_ROLES.apiRuntime,
      rolePassword,
    );

    const makeConfig = (): ServerConfig =>
      loadServerConfig({
        APP_ENV: "local",
        NODE_ENV: "test",
        DATABASE_URL: apiRuntimeUrl,
        REDIS_URL,
        CORS_ORIGINS: ORIGIN,
        SESSION_SECRET: "phase8_rt_session_secret_test_only_0123456789abc",
        RATE_LIMIT_KEY_SECRET: "phase8_rt_rl_secret_test_only_0123456789abcdef01",
        PUBLIC_REGISTRATION_ENABLED: "true",
        MFA_KMS_PROVIDER: "local_key_ring",
        MFA_ACTIVE_KEY_VERSION: "mfa-local-v1",
        MFA_ENCRYPTION_KEYS: `mfa-local-v1:${"11".repeat(32)}`,
        OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
        OUTBOX_ACTIVE_KEY_VERSION: "outbox-local-v1",
        OUTBOX_ENCRYPTION_KEYS: `outbox-local-v1:${"22".repeat(32)}`,
        MSG_KMS_PROVIDER: "local_key_ring",
        MSG_ACTIVE_KEY_VERSION: "msg-local-v1",
        MSG_ENCRYPTION_KEYS: `msg-local-v1:${"33".repeat(32)}`,
        MSG_SEARCH_HMAC_SECRET: "phase8_rt_search_hmac_secret_distinct_0123456789",
        COMMUNITY_CREATION_ELIGIBILITY_MODE: "local_trust_only",
        S3_ENDPOINT,
        S3_REGION: "us-east-1",
        S3_ACCESS_KEY_ID: "test",
        S3_SECRET_ACCESS_KEY: "test",
        S3_BUCKET_QUARANTINE: "quarantine",
        S3_BUCKET_APPROVED: "approved",
        S3_FORCE_PATH_STYLE: "true",
        MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
        SANDBOX_RENDERER_ORIGIN: "http://127.0.0.1:4100",
        SANDBOX_SIGNING_SECRET: SANDBOX_SECRET,
      });

    // Spin up TWO real NestJS + Socket.IO gateway instances backed by the same Redis & PostgreSQL
    configA = makeConfig();
    appA = await createConfiguredApiApp(configA);
    await appA.listen(0, "127.0.0.1");
    portA = (appA.getHttpServer().address() as { port: number }).port;

    appB = await createConfiguredApiApp(makeConfig());
    await appB.listen(0, "127.0.0.1");
    portB = (appB.getHttpServer().address() as { port: number }).port;

    redis = appA.get<Redis>(AUTH_REDIS_CLIENT);
    if (redis.status === "wait") {
      await redis.connect();
    }
  }, 60_000);

  beforeEach(async () => {
    for (const s of openSockets.splice(0)) {
      s.disconnect();
    }
    await truncateAllAppTables(adminDb);
    await seedBaseline(adminDb);
    const keys = await redis.keys("ps:*");
    if (keys.length > 0) await redis.del(...keys);
  });

  afterAll(async () => {
    for (const s of openSockets.splice(0)) {
      s.disconnect();
    }
    await appB?.close();
    await appA?.close();
    await adminDb?.close();
  });

  async function registerUser(username: string, dob = "1990-05-15") {
    const email = `${username}@example.test`;
    const reg = await request(appA.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        username,
        displayName: username,
        email,
        password: VALID_PASSWORD,
        passwordConfirmation: VALID_PASSWORD,
        dateOfBirth: dob,
        acceptedTermsVersion: "2026-12-01",
        acceptedPrivacyVersion: "2026-12-01",
        acceptedCommunityRulesVersion: "2026-12-01",
        antiBotToken: nextAntiBotToken(),
      });
    expect(reg.status, JSON.stringify(reg.body)).toBe(201);

    const [userRow] = await adminDb.db
      .select()
      .from(users)
      .where(eq(users.usernameNormalized, username.toLowerCase()))
      .limit(1);

    await adminDb.db.execute(
      sql`UPDATE app.users SET email_verified_at = GREATEST(now(), created_at), account_status = 'active', updated_at = now() WHERE id = ${userRow!.id}::uuid`,
    );
    await adminDb.db.execute(
      sql`UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = ${userRow!.id}::uuid`,
    );

    const loginRes = await request(appA.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: username, password: VALID_PASSWORD });
    expect(loginRes.status).toBe(200);
    return {
      id: userRow!.id,
      username,
      cookie: extractCookieValue(loginRes.headers["set-cookie"]),
      csrf: loginRes.body.csrfToken as string,
    };
  }

  async function loginAdditionalDevice(username: string) {
    const loginRes = await request(appA.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: username, password: VALID_PASSWORD });
    expect(loginRes.status).toBe(200);
    return {
      cookie: extractCookieValue(loginRes.headers["set-cookie"]),
      csrf: loginRes.body.csrfToken as string,
    };
  }

  async function makeFriends(a: { id: string }, b: { id: string }) {
    const [u1, u2] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
    await adminDb.db.execute(
      sql`INSERT INTO app.friendships (user_low_id, user_high_id) VALUES (${u1}::uuid, ${u2}::uuid) ON CONFLICT DO NOTHING`,
    );
  }

  async function connectSocket(
    user: { cookie: string; csrf: string },
    targetPort: number,
  ): Promise<{ socket: Socket; ready: RealtimeReadyEvent }> {
    const ticketRes = await request(appA.getHttpServer())
      .post("/v1/realtime/ticket")
      .set("Origin", ORIGIN)
      .set("Cookie", user.cookie)
      .set("X-CSRF-Token", user.csrf);
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.body.wsOrigin).toBe(configA.apiPublicOrigin.replace(/\/+$/, ""));
    expect(ticketRes.body.wsPath).toBe("/socket.io");

    const socket = io(`http://127.0.0.1:${targetPort}`, {
      path: "/socket.io",
      transports: ["websocket"],
      extraHeaders: { origin: ORIGIN },
      auth: { ticket: ticketRes.body.ticket },
      reconnection: false,
    });
    openSockets.push(socket);

    const ready = await waitForEvent<RealtimeReadyEvent>(socket, "realtime.ready");
    return { socket, ready };
  }

  it("P8-REV-01: canonical typing.update contract (isTyping, username, expiresAt), stop, disconnect, conversation switch, privacy & block isolation across instances", async () => {
    const alice = await registerUser("rt_typ_alice");
    const bob = await registerUser("rt_typ_bob");
    const carol = await registerUser("rt_typ_carol");
    await makeFriends(alice, bob);
    await makeFriends(alice, carol);
    await makeFriends(bob, carol);

    // Open direct chat (Alice <-> Bob) and group chat (Alice, Bob, Carol)
    const directRes = await request(appA.getHttpServer())
      .post("/v1/conversations/direct")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ targetUserId: bob.id });
    expect(directRes.status).toBe(201);
    const convDirect = directRes.body.conversationId as string;

    const grpRes = await request(appA.getHttpServer())
      .post("/v1/conversations/group")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ title: "Typing Test Group", inviteUserIds: [bob.id, carol.id] });
    expect(grpRes.status).toBe(201);
    const convGroup = grpRes.body.conversationId as string;
    await adminDb.db.insert(conversationParticipants).values([
      { conversationId: convGroup, userId: bob.id, role: "member", membershipStatus: "active" },
      { conversationId: convGroup, userId: carol.id, role: "member", membershipStatus: "active" },
    ]);

    // Connect Alice on Instance A, Bob & Carol on Instance B (proves cross-instance Redis adapter!)
    const { socket: aliceSock } = await connectSocket(alice, portA);
    const { socket: bobSock } = await connectSocket(bob, portB);
    const { socket: carolSock } = await connectSocket(carol, portB);

    expect(
      await emitWithAck(aliceSock, "conversation.subscribe", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });
    expect(
      await emitWithAck(bobSock, "conversation.subscribe", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });

    // 1. Typing start -> Bob receives canonical { conversationId, userId, username, isTyping: true, expiresAt }
    const typingStartP = waitForEvent<TypingUpdateEvent>(
      bobSock,
      "typing.update",
      (e) => e.isTyping === true,
    );
    expect(
      await emitWithAck(aliceSock, "typing.start", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });
    const startEvt = await typingStartP;
    expect(startEvt.conversationId).toBe(convDirect);
    expect(startEvt.userId).toBe(alice.id);
    expect(startEvt.username).toBe(alice.username);
    expect(startEvt.isTyping).toBe(true);
    expect(Date.parse(startEvt.expiresAt)).toBeGreaterThan(Date.now());

    // 2. Typing stop -> Bob receives canonical isTyping: false
    const typingStopP = waitForEvent<TypingUpdateEvent>(
      bobSock,
      "typing.update",
      (e) => e.isTyping === false,
    );
    expect(
      await emitWithAck(aliceSock, "typing.stop", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });
    const stopEvt = await typingStopP;
    expect(stopEvt.isTyping).toBe(false);

    // 3. Conversation switch (conversation.unsubscribe while typing) -> auto-emits typing.stop
    await new Promise((r) => setTimeout(r, 1_050));
    expect(
      await emitWithAck(aliceSock, "typing.start", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });
    const switchStopP = waitForEvent<TypingUpdateEvent>(
      bobSock,
      "typing.update",
      (e) => e.isTyping === false,
    );
    await emitWithAck(aliceSock, "conversation.unsubscribe", { conversationId: convDirect });
    expect((await switchStopP).isTyping).toBe(false);

    // 4. Privacy preference (typingIndicatorsEnabled = false) suppresses typing broadcast
    await request(appA.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ typingIndicatorsEnabled: false });
    expect(
      await emitWithAck(aliceSock, "conversation.subscribe", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 1_050));
    const suppressedAck = await emitWithAck<{ ok: boolean; suppressed?: boolean }>(
      aliceSock,
      "typing.start",
      { conversationId: convDirect },
    );
    expect(suppressedAck).toMatchObject({ ok: true, suppressed: true });

    // Re-enable Alice's typing indicators for disconnect + block + removal tests
    await request(appA.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ typingIndicatorsEnabled: true });

    // 5. Disconnect while typing -> Bob receives automatic isTyping: false!
    await new Promise((r) => setTimeout(r, 1_050));
    expect(
      await emitWithAck(aliceSock, "typing.start", { conversationId: convDirect }),
    ).toMatchObject({ ok: true });
    const disconnectStopP = waitForEvent<TypingUpdateEvent>(
      bobSock,
      "typing.update",
      (e) => e.isTyping === false,
    );
    aliceSock.disconnect();
    expect((await disconnectStopP).isTyping).toBe(false);

    // 6. Bidirectional block prevents blocked peer from receiving typing in shared group chat!
    const { socket: aliceSock2 } = await connectSocket(alice, portA);
    expect(
      await emitWithAck(aliceSock2, "conversation.subscribe", { conversationId: convGroup }),
    ).toMatchObject({ ok: true });
    expect(
      await emitWithAck(bobSock, "conversation.subscribe", { conversationId: convGroup }),
    ).toMatchObject({ ok: true });
    expect(
      await emitWithAck(carolSock, "conversation.subscribe", { conversationId: convGroup }),
    ).toMatchObject({ ok: true });

    await request(appA.getHttpServer())
      .post(`/v1/blocks/${bob.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({});

    const bobReceivedWhileBlocked: TypingUpdateEvent[] = [];
    bobSock.on("typing.update", (evt: TypingUpdateEvent) => bobReceivedWhileBlocked.push(evt));
    const carolTypingP = waitForEvent<TypingUpdateEvent>(
      carolSock,
      "typing.update",
      (e) => e.conversationId === convGroup && e.isTyping === true,
    );
    expect(
      await emitWithAck(aliceSock2, "typing.start", { conversationId: convGroup }),
    ).toMatchObject({ ok: true });
    expect((await carolTypingP).username).toBe(alice.username);
    await new Promise((r) => setTimeout(r, 150));
    expect(bobReceivedWhileBlocked.length).toBe(0);

    // 7. Membership removal: remove Carol from group -> Carol's subsequent typing.start is rejected (FORBIDDEN)
    await adminDb.db.execute(
      sql`UPDATE app.conversation_participants SET membership_status = 'removed' WHERE conversation_id = ${convGroup}::uuid AND user_id = ${carol.id}::uuid`,
    );
    const carolRemovedTyping = await emitWithAck<{ ok: boolean; error?: string }>(
      carolSock,
      "typing.start",
      { conversationId: convGroup },
    );
    expect(carolRemovedTyping.ok).toBe(false);
    expect(carolRemovedTyping.error).toBe("FORBIDDEN");
  });

  it("P8-REV-02: canonical presence.heartbeat/update contract, Invisible never flashes Online on reconnect, multi-device cross-instance, privacy, block, logout, revocation & suspension", async () => {
    const alice = await registerUser("rt_pres_alice");
    const bob = await registerUser("rt_pres_bob");
    await makeFriends(alice, bob);

    const { socket: aliceDev1 } = await connectSocket(alice, portA);
    const { socket: bobSock } = await connectSocket(bob, portB);

    // Privacy-first default: new users default to showOnlineStatus=false -> Bob observes "offline"
    const subDefault = await emitWithAck<PresenceSubscribeAck>(bobSock, "presence.subscribe", {
      userIds: [alice.id],
    });
    expect(subDefault).toMatchObject({ ok: true });
    if (subDefault.ok) {
      expect(subDefault.presence[0]).toEqual({ userId: alice.id, status: "offline" });
    }

    // Alice opts into sharing online status via PATCH /v1/me/privacy -> cross-instance privacy.updated pushes "online"
    const optInOnlineP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "online",
    );
    const optInRes = await request(appA.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ showOnlineStatus: true });
    expect(optInRes.status).toBe(200);
    expect((await optInOnlineP).status).toBe("online");

    // Bob re-subscribes to Alice's presence -> observes "online"
    const sub1 = await emitWithAck<PresenceSubscribeAck>(bobSock, "presence.subscribe", {
      userIds: [alice.id],
    });
    expect(sub1).toMatchObject({ ok: true });
    if (sub1.ok) {
      expect(sub1.presence[0]).toEqual({ userId: alice.id, status: "online" });
    }

    // Legacy malformed payload `{ mode: "invisible" }` MUST be rejected — NEVER silently coerced to "online"!
    const malformedAck = await emitWithAck<PresenceHeartbeatAck>(aliceDev1, "presence.heartbeat", {
      mode: "invisible",
    });
    expect(malformedAck.ok).toBe(false);

    // Switch to Away -> Bob receives canonical { userId, status: "away" }
    const awayUpdateP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "away",
    );
    const awayAck = await emitWithAck<PresenceHeartbeatAck>(aliceDev1, "presence.heartbeat", {
      status: "away",
    });
    expect(awayAck).toEqual({ ok: true, status: "away" });
    expect((await awayUpdateP).status).toBe("away");

    // Switch to Invisible -> Bob observes "offline" (NEVER "invisible" or "online")
    const invUpdateP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "offline",
    );
    const invAck = await emitWithAck<PresenceHeartbeatAck>(aliceDev1, "presence.heartbeat", {
      status: "invisible",
    });
    expect(invAck).toEqual({ ok: true, status: "invisible" });
    expect((await invUpdateP).status).toBe("offline");

    // Reconnect while Invisible -> Alice's new socket starts in "invisible" AND Bob NEVER receives "online"!
    const bobSawOnlineOnReconnect: PresenceUpdateEvent[] = [];
    const onlineWatch = (e: PresenceUpdateEvent) => {
      if (e.userId === alice.id && e.status === "online") bobSawOnlineOnReconnect.push(e);
    };
    bobSock.on("presence.update", onlineWatch);
    aliceDev1.disconnect();
    await new Promise((r) => setTimeout(r, 150));

    const { socket: aliceReconnected, ready: reconnReady } = await connectSocket(alice, portB);
    expect(reconnReady.presenceStatus).toBe("invisible");
    await new Promise((r) => setTimeout(r, 150));
    expect(bobSawOnlineOnReconnect.length).toBe(0);
    bobSock.off("presence.update", onlineWatch);

    const subWhileInv = await emitWithAck<PresenceSubscribeAck>(bobSock, "presence.subscribe", {
      userIds: [alice.id],
    });
    expect(subWhileInv.ok && subWhileInv.presence[0]?.status).toBe("offline");

    // Switch back to Online & connect second device on Instance A (multi-device across 2 instances!)
    const onlineAgainP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "online",
    );
    await emitWithAck<PresenceHeartbeatAck>(aliceReconnected, "presence.heartbeat", {
      status: "online",
    });
    expect((await onlineAgainP).status).toBe("online");

    const aliceDev2Creds = await loginAdditionalDevice(alice.username);
    const { socket: aliceDev2 } = await connectSocket(aliceDev2Creds, portA);

    // Disconnect Device 1 (Instance B) -> Alice MUST STAY "online" via Device 2 (Instance A)!
    aliceReconnected.disconnect();
    await new Promise((r) => setTimeout(r, 200));
    const subAfterDev1Drop = await emitWithAck<PresenceSubscribeAck>(
      bobSock,
      "presence.subscribe",
      { userIds: [alice.id] },
    );
    expect(subAfterDev1Drop.ok && subAfterDev1Drop.presence[0]?.status).toBe("online");

    // Privacy setting: showOnlineStatus = false -> immediately projects "offline" to Bob
    const privOfflineP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "offline",
    );
    await request(appA.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ showOnlineStatus: false });
    expect((await privOfflineP).status).toBe("offline");

    // Re-enable showOnlineStatus -> back to "online"
    const privOnlineP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "online",
    );
    await request(appA.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ showOnlineStatus: true });
    expect((await privOnlineP).status).toBe("online");

    // Logout Device 2 via Instance A -> cross-instance Redis control bus disconnects Device 2 & notifies Bob "offline"
    const dev2RevokedP = waitForEvent(aliceDev2, "session.revoked");
    const logoutOfflineP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "offline",
    );
    const logoutRes = await request(appA.getHttpServer())
      .post("/v1/auth/logout")
      .set("Origin", ORIGIN)
      .set("Cookie", aliceDev2Creds.cookie)
      .set("X-CSRF-Token", aliceDev2Creds.csrf);
    expect(logoutRes.status).toBe(200);
    await dev2RevokedP;
    expect((await logoutOfflineP).status).toBe("offline");

    // Account suspension -> cross-instance control bus disconnects Alice on Instance B & projects Offline
    const aliceCreds3 = await loginAdditionalDevice(alice.username);
    const { socket: aliceSuspSock } = await connectSocket(aliceCreds3, portB);
    const suspDisconnectedP = waitForEvent(aliceSuspSock, "account.restricted");
    const suspOfflineP = waitForEvent<PresenceUpdateEvent>(
      bobSock,
      "presence.update",
      (e) => e.userId === alice.id && e.status === "offline",
    );
    await adminDb.db.insert(accountEnforcements).values({
      userId: alice.id,
      enforcementType: "temporary_suspension",
      status: "active",
      violationCategory: "harassment",
      severityClass: "moderate",
      policyReason: "Test suspension enforcement",
      decisionRef: `ENF-${randomUUID().slice(0, 8)}`,
      issuedByUserId: bob.id,
      startsAt: new Date(Date.now() - 1_000),
      endsAt: new Date(Date.now() + 3_600_000),
    });
    await redis.publish(
      "ps:rt:control",
      JSON.stringify({
        type: "user.enforced",
        userId: alice.id,
        reason: "temporary_suspension",
      }),
    );
    await suspDisconnectedP;
    expect((await suspOfflineP).status).toBe("offline");
  });

  it("Cross-instance live authz revalidation: zero duplicate outbox delivery across 2 instances, stale room eviction on block/group/community removal", async () => {
    const alice = await registerUser("rt_authz_alice");
    const bob = await registerUser("rt_authz_bob");
    const carol = await registerUser("rt_authz_carol");
    await makeFriends(alice, bob);
    await makeFriends(alice, carol);

    // Create a community + community chat conversation
    const commId = randomUUID();
    const commChatId = randomUUID();
    await adminDb.db.insert(communities).values({
      id: commId,
      slug: "rt-authz-comm",
      name: "RT Authz Community",
      description: "Community chat authz test",
      categoryId: (await adminDb.db.select().from(communityCategories).limit(1))[0]!.id,
      ownerUserId: alice.id,
      status: "active",
      membershipModel: "public",
      contentVisibility: "public",
    });
    await adminDb.db.insert(communityMembers).values([
      { communityId: commId, userId: alice.id, role: "owner", status: "active" },
      { communityId: commId, userId: bob.id, role: "member", status: "active" },
    ]);
    await adminDb.db.insert(conversations).values({
      id: commChatId,
      conversationType: "community_chat",
      communityId: commId,
      title: "Community Chat",
      createdByUserId: alice.id,
      status: "active",
      lastSeq: 1,
    });
    await adminDb.db.insert(conversationParticipants).values([
      { conversationId: commChatId, userId: alice.id, role: "owner", membershipStatus: "active" },
      { conversationId: commChatId, userId: bob.id, role: "member", membershipStatus: "active" },
    ]);

    // Connect Alice on Instance A and Bob on Instance B, both subscribed to commChatId
    const { socket: aliceSock } = await connectSocket(alice, portA);
    const { socket: bobSock } = await connectSocket(bob, portB);
    expect(
      await emitWithAck(aliceSock, "conversation.subscribe", { conversationId: commChatId }),
    ).toMatchObject({ ok: true });
    expect(
      await emitWithAck(bobSock, "conversation.subscribe", { conversationId: commChatId }),
    ).toMatchObject({ ok: true });

    // 1. Outbox delivery across 2 instances -> Bob receives `message.new` EXACTLY ONCE (zero N-way duplication!)
    const bobMsgs: Array<{ eventId?: string; messageId?: string }> = [];
    bobSock.on("message.new", (p: { eventId?: string; messageId?: string }) => bobMsgs.push(p));

    const evtId1 = randomUUID();
    await redis.publish(
      REALTIME_EVENTS_CHANNEL,
      JSON.stringify({
        eventId: evtId1,
        eventType: "message.new",
        targetRoom: `conv:${commChatId}`,
        payload: {
          conversationId: commChatId,
          messageId: randomUUID(),
          seq: 1,
          senderUserId: alice.id,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 200));
    expect(bobMsgs.length).toBe(1);
    expect(bobMsgs[0]!.eventId).toBe(evtId1);

    // 2. Remove Bob from community_members WITHOUT sending a control event (simulates stale room!)
    //    Outbox delivery MUST revalidate live DB membership, evict Bob, and NOT deliver the event!
    await adminDb.db.execute(
      sql`UPDATE app.community_members SET status = 'banned' WHERE community_id = ${commId}::uuid AND user_id = ${bob.id}::uuid`,
    );
    await redis.publish(
      REALTIME_EVENTS_CHANNEL,
      JSON.stringify({
        eventId: randomUUID(),
        eventType: "message.new",
        targetRoom: `conv:${commChatId}`,
        payload: {
          conversationId: commChatId,
          messageId: randomUUID(),
          seq: 2,
          senderUserId: alice.id,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 200));
    expect(bobMsgs.length).toBe(1); // Still 1 — stale room did NOT preserve access!

    // Bob's message.ack on that community chat MUST also fail live authz
    const badAck = await emitWithAck<{ ok: boolean; error?: string }>(bobSock, "message.ack", {
      conversationId: commChatId,
      readSeq: 2,
    });
    expect(badAck.ok).toBe(false);
    expect(badAck.error).toBe("FORBIDDEN");

    // 3. Cross-instance conversation.kicked control message evicts Carol on Instance B
    const grpRes = await request(appA.getHttpServer())
      .post("/v1/conversations/group")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({ title: "Kick Eviction Group", inviteUserIds: [carol.id] });
    const grpId = grpRes.body.conversationId as string;
    await adminDb.db.insert(conversationParticipants).values({
      conversationId: grpId,
      userId: carol.id,
      role: "member",
      membershipStatus: "active",
    });

    const { socket: carolSock } = await connectSocket(carol, portB);
    expect(
      await emitWithAck(carolSock, "conversation.subscribe", { conversationId: grpId }),
    ).toMatchObject({ ok: true });

    const kickedP = waitForEvent<ConversationRemovedEvent>(carolSock, "conversation.removed");
    const kickRes = await request(appA.getHttpServer())
      .delete(`/v1/conversations/${grpId}/members/${carol.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf);
    expect(kickRes.status).toBe(200);
    expect((await kickedP).conversationId).toBe(grpId);
  });
});
