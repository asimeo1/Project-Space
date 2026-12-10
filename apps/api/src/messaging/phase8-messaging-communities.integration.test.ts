import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { io, type Socket } from "socket.io-client";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  communityCategories,
  communityConfig,
  evidenceAccessHistory,
  investigationAccessGrants,
  legalPolicies,
  messageBodies,
  messagingAdminActions,
  messagingConfig,
  roles,
  seedPhase7ForumCatalogue,
  userRoles,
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
import { createConfiguredApiApp } from "../bootstrap.js";
import { AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase8-Messaging-Strong-Password!2026";
const SANDBOX_SECRET = "phase8_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase8-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

async function seedPoliciesRbacAndPhase8(adminDb: DbHandle): Promise<void> {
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
  await seedPhase7ForumCatalogue(adminDb.pool);

  await adminDb.db
    .insert(communityCategories)
    .values([
      {
        slug: "retro-web",
        name: "Retro Web",
        description: "Classic web tinkering & geocities nostalgia",
        sortOrder: 1,
        isActive: true,
      },
      {
        slug: "gaming",
        name: "Classic Gaming",
        description: "90s and 2000s gaming clubs",
        sortOrder: 2,
        isActive: true,
      },
    ])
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
      defaultRetentionDays: 365,
      changeReason: "Phase 8 test baseline",
    })
    .onConflictDoNothing();

  await adminDb.db
    .insert(communityConfig)
    .values({
      version: 1,
      isActive: true,
      eligibilityMode: "local_trust_only",
      minAccountAgeDays: 0,
      maxOwnedCommunitiesPerUser: 3,
      maxCommunityInvitesPerDay: 25,
      requireHumanApprovalForPublic: false,
      changeReason: "Phase 8 test baseline",
    })
    .onConflictDoNothing();
}

interface TestUser {
  id: string;
  username: string;
  cookie: string;
  csrf: string;
  sessionId: string;
}

describe("Phase 8 Messaging, Instant Messenger, Realtime & Communities Adversarial Security Suite", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let redis: Redis;
  let config: ServerConfig;
  let baseUrl: string;

  async function registerUser(
    username: string,
    email: string,
    dob = "1996-05-15",
    opts?: { ageBandOverride?: "adult" | "minor_13_17" | "unverified" },
  ): Promise<TestUser> {
    const reg = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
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
    expect(reg.status).toBe(201);

    const [row] = await adminDb.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, username.toLowerCase()))
      .limit(1);
    const userId = row!.id;

    await adminDb.pool.query(
      `UPDATE app.users SET account_status = 'active', email_verified_at = GREATEST(now(), created_at), updated_at = now() WHERE id = $1::uuid`,
      [userId],
    );
    await adminDb.pool.query(
      `UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = $1::uuid`,
      [userId],
    );
    const login = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: username, password: VALID_PASSWORD });
    expect(login.status).toBe(200);

    if (opts?.ageBandOverride === "unverified") {
      await adminDb.pool.query(
        `UPDATE app.user_age_state
         SET age_eligibility = 'unresolved',
             age_band = 'unknown',
             age_assurance_status = 'self_declared',
             verified_assurance_record_id = NULL
         WHERE user_id = $1::uuid`,
        [userId],
      );
    }
    const cookie = extractCookieValue(login.headers["set-cookie"]);
    const sess = await request(app.getHttpServer()).get("/v1/auth/session").set("Cookie", cookie);
    expect(sess.status).toBe(200);

    const sessRows = await adminDb.db.execute(
      sql`SELECT id FROM app.sessions WHERE user_id = ${userId}::uuid AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
    );
    const sessionId = (sessRows.rows[0] as { id: string }).id;

    return {
      id: userId,
      username,
      cookie,
      csrf: sess.body.csrfToken as string,
      sessionId,
    };
  }

  async function makeFriends(a: TestUser, b: TestUser): Promise<void> {
    const reqRes = await request(app.getHttpServer())
      .post("/v1/friends/requests")
      .set("Origin", ORIGIN)
      .set("Cookie", a.cookie)
      .set("X-CSRF-Token", a.csrf)
      .send({ targetUserId: b.id });
    expect(reqRes.status).toBe(201);
    const acceptRes = await request(app.getHttpServer())
      .post(`/v1/friends/requests/${reqRes.body.requestId}/accept`)
      .set("Origin", ORIGIN)
      .set("Cookie", b.cookie)
      .set("X-CSRF-Token", b.csrf);
    expect(acceptRes.status).toBe(200);
  }

  async function grantStaffRole(
    user: TestUser,
    roleKey: string,
    opts?: { stepUpFresh?: boolean },
  ): Promise<void> {
    const [r] = await adminDb.db.select().from(roles).where(eq(roles.key, roleKey)).limit(1);
    expect(r).toBeTruthy();
    await adminDb.db
      .insert(userRoles)
      .values({ userId: user.id, roleId: r!.id })
      .onConflictDoNothing();
    const nowIso = new Date().toISOString();
    await adminDb.pool.query(
      `INSERT INTO app.mfa_factors (user_id, method, label, secret_encrypted, key_version, verified_at, required, created_at, updated_at)
       VALUES ($1::uuid, 'totp', 'Test Staff TOTP', 'enc_dummy_ciphertext', 'local-v1', $2::timestamptz, true, $2::timestamptz, $2::timestamptz)
       ON CONFLICT DO NOTHING`,
      [user.id, nowIso],
    );
    await adminDb.db.execute(
      sql`UPDATE app.sessions
          SET session_privilege_tier = 'staff',
              mfa_verified_at = now(),
              last_step_up_at = ${opts?.stepUpFresh ? sql`now()` : sql`NULL`}
          WHERE id = ${user.sessionId}::uuid`,
    );
  }

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase8_api_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const apiUrl = buildRoleConnectionString(testDbUrl, DATABASE_ROLES.apiRuntime, rolePassword);

    config = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: apiUrl,
      REDIS_URL,
      SESSION_SECRET: "a".repeat(48),
      RATE_LIMIT_KEY_SECRET: "b".repeat(48),
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "outbox-p8-v1",
      OUTBOX_ENCRYPTION_KEYS: `outbox-p8-v1:${"aa".repeat(32)}`,
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "mfa-p8-v1",
      MFA_ENCRYPTION_KEYS: `mfa-p8-v1:${"bb".repeat(32)}`,
      MESSAGE_ENCRYPTION_PROVIDER: "local_key_ring",
      MESSAGE_ACTIVE_KEY_VERSION: "msg-p8-v1",
      MESSAGE_ENCRYPTION_KEYS: `msg-p8-v1:${"cc".repeat(32)}`,
      MESSAGE_SEARCH_KEY: "dd".repeat(32),
      PUBLIC_ORIGIN: ORIGIN,
      CORS_ORIGINS: ORIGIN,
      REALTIME_ALLOWED_ORIGINS: ORIGIN,
      SANDBOX_ORIGIN: "http://127.0.0.1:3002",
      SANDBOX_RENDER_SIGNING_SECRET: SANDBOX_SECRET,
      S3_ENDPOINT,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
      PUBLIC_REGISTRATION_ENABLED: "true",
      COOKIE_SECURE: "false",
      RATE_LIMIT_REGISTER_PER_IP_HOUR: "500",
      RATE_LIMIT_LOGIN_PER_IP_HOUR: "500",
      RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "500",
      RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR: "500",
    });

    app = await createConfiguredApiApp(config);
    await app.listen(0, "127.0.0.1");
    const addr = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
    redis = app.get(AUTH_REDIS_CLIENT);
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    if (redis.status === "wait") await redis.connect();
    if (redis.status === "ready") await redis.flushdb();
    await seedPoliciesRbacAndPhase8(adminDb);
  });

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
  });

  it("1-2. Fail-closed age boundaries: unverified cannot message/create; adult cannot DM/mail/invite minor", async () => {
    const adult = await registerUser("p8_adult1", "p8_adult1@example.test", "1994-03-12");
    const minor = await registerUser("p8_minor1", "p8_minor1@example.test", "2010-08-20");
    const unverified = await registerUser("p8_unver1", "p8_unver1@example.test", "1995-01-01", {
      ageBandOverride: "unverified",
    });

    // Unverified cannot compose mail or create community
    const unvMail = await request(app.getHttpServer())
      .post("/v1/messages/mail")
      .set("Origin", ORIGIN)
      .set("Cookie", unverified.cookie)
      .set("X-CSRF-Token", unverified.csrf)
      .send({ recipientUserId: adult.id, subject: "Hello", body: "Testing unverified block" });
    expect([401, 403]).toContain(unvMail.status);

    const unvComm = await request(app.getHttpServer())
      .post("/v1/communities")
      .set("Origin", ORIGIN)
      .set("Cookie", unverified.cookie)
      .set("X-CSRF-Token", unverified.csrf)
      .send({ name: "Blocked Club", description: "Should be denied for unverified age" });
    expect([401, 403]).toContain(unvComm.status);

    // Adult cannot send Private Mail or start IM with minor
    const adultToMinorMail = await request(app.getHttpServer())
      .post("/v1/messages/mail")
      .set("Origin", ORIGIN)
      .set("Cookie", adult.cookie)
      .set("X-CSRF-Token", adult.csrf)
      .send({ recipientUserId: minor.id, subject: "Hi", body: "Should fail closed" });
    expect(adultToMinorMail.status).toBe(403);

    const adultToMinorIm = await request(app.getHttpServer())
      .post("/v1/conversations/direct")
      .set("Origin", ORIGIN)
      .set("Cookie", adult.cookie)
      .set("X-CSRF-Token", adult.csrf)
      .send({ targetUserId: minor.id });
    expect(adultToMinorIm.status).toBe(403);

    // ContactPanel eligibility reflects real privacy & friendship boundaries
    const adult2 = await registerUser("p8_adult2", "p8_adult2@example.test", "1993-07-04");
    await request(app.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", adult2.cookie)
      .set("X-CSRF-Token", adult2.csrf)
      .send({ profileVisibility: "members_only", privateMailPolicy: "friends_only" })
      .expect(200);
    const profBefore = await request(app.getHttpServer())
      .get(`/v1/users/${adult2.username}`)
      .set("Cookie", adult.cookie);
    expect(profBefore.status).toBe(200);
    expect(profBefore.body.viewerRelation.canSendPrivateMail).toBe(false);
    expect(profBefore.body.viewerRelation.canStartInstantMessage).toBe(false);

    await makeFriends(adult, adult2);
    const profAfter = await request(app.getHttpServer())
      .get(`/v1/users/${adult2.username}`)
      .set("Cookie", adult.cookie);
    expect(profAfter.status).toBe(200);
    expect(profAfter.body.viewerRelation.canSendPrivateMail).toBe(true);
    expect(profAfter.body.viewerRelation.canStartInstantMessage).toBe(true);
  });

  it("3-4 & 7-8 & 19. Private Mail, AES-256-GCM encryption at rest, non-participant IDOR, blind-index search isolation, per-user delete copy", async () => {
    const alice = await registerUser("p8_alice", "p8_alice@example.test");
    const bob = await registerUser("p8_bob", "p8_bob@example.test");
    const eve = await registerUser("p8_eve", "p8_eve@example.test");
    await makeFriends(alice, bob);

    const testPhrase = "vintage-geocities-telescope-1999";
    const sendRes = await request(app.getHttpServer())
      .post("/v1/messages/mail")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({
        recipientUserId: bob.id,
        subject: "Retro Astronomy Club",
        body: `Hey Bob, remember ${testPhrase}?`,
      });
    expect(sendRes.status).toBe(201);
    const convId = sendRes.body.conversationId as string;
    const msgId = (sendRes.body.message?.id ?? sendRes.body.messageId) as string;

    // 19. Verify AES-256-GCM ciphertext stored in PG (no plaintext in message_bodies!)
    const [bodyRow] = await adminDb.db
      .select()
      .from(messageBodies)
      .where(eq(messageBodies.messageId, msgId))
      .limit(1);
    expect(bodyRow).toBeTruthy();
    expect(bodyRow!.keyVersion.startsWith("msg-")).toBe(true);
    expect(bodyRow!.bodyCiphertext).not.toContain(testPhrase);
    expect(bodyRow!.bodyCiphertext.length).toBeGreaterThan(32);

    // 4. Non-participant IDOR denied
    const eveMail = await request(app.getHttpServer())
      .get(`/v1/messages/mail/${convId}`)
      .set("Cookie", eve.cookie);
    expect([403, 404]).toContain(eveMail.status);

    const eveSearch = await request(app.getHttpServer())
      .get(`/v1/conversations/${convId}/search?q=telescope`)
      .set("Cookie", eve.cookie);
    expect([403, 404]).toContain(eveSearch.status);

    // 7. Blind-index search finds approved message for participant Bob
    const bobSearch = await request(app.getHttpServer())
      .get(`/v1/conversations/${convId}/search?q=telescope`)
      .set("Cookie", bob.cookie);
    expect(bobSearch.status).toBe(200);
    expect(bobSearch.body.items.length).toBe(1);
    expect(bobSearch.body.items[0].body).toContain(testPhrase);

    // 8. Per-user delete copy hides Alice's copy while Bob still sees it intact
    const delAlice = await request(app.getHttpServer())
      .delete(`/v1/messages/mail/${convId}/my-copy`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf);
    expect(delAlice.status).toBe(200);

    const aliceThread = await request(app.getHttpServer())
      .get(`/v1/messages/mail/${convId}`)
      .set("Cookie", alice.cookie);
    expect(aliceThread.status).toBe(200);
    expect(aliceThread.body.items.length).toBe(0);

    const bobThread = await request(app.getHttpServer())
      .get(`/v1/messages/mail/${convId}`)
      .set("Cookie", bob.cookie);
    expect(bobThread.status).toBe(200);
    expect(bobThread.body.items.length).toBe(1);
    expect(bobThread.body.items[0].body).toContain(testPhrase);
  });

  it("5. Realtime WebSocket ticket single-use, strict Origin check, and live disconnect on session revocation", async () => {
    const alice = await registerUser("p8_ws_alice", "p8_ws_alice@example.test");

    const tRes = await request(app.getHttpServer())
      .post("/v1/realtime/ticket")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf);
    expect(tRes.status).toBe(200);
    const ticket = tRes.body.ticket as string;
    expect(ticket.length).toBeGreaterThan(20);

    // Wrong Origin must be rejected
    await new Promise<void>((resolve, reject) => {
      const badSock: Socket = io(baseUrl, {
        path: "/socket.io",
        transports: ["websocket"],
        auth: { ticket },
        extraHeaders: { Origin: "https://evil.example" },
        reconnection: false,
      });
      badSock.on("connect", () => {
        badSock.disconnect();
        reject(new Error("Should not connect with disallowed origin"));
      });
      badSock.on("connect_error", () => {
        badSock.disconnect();
        resolve();
      });
    });

    // Get a fresh ticket (in case wrong origin didn't consume or did consume) and connect validly
    const tRes2 = await request(app.getHttpServer())
      .post("/v1/realtime/ticket")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf);
    expect(tRes2.status).toBe(200);
    const validTicket = tRes2.body.ticket as string;

    const sock: Socket = io(baseUrl, {
      path: "/socket.io",
      transports: ["websocket"],
      auth: { ticket: validTicket },
      extraHeaders: { Origin: ORIGIN },
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      sock.on("connect", () => resolve());
      sock.on("connect_error", (err) => reject(err));
    });

    // Replaying the exact same single-use ticket must fail
    await new Promise<void>((resolve, reject) => {
      const replay: Socket = io(baseUrl, {
        path: "/socket.io",
        transports: ["websocket"],
        auth: { ticket: validTicket },
        extraHeaders: { Origin: ORIGIN },
        reconnection: false,
      });
      replay.on("connect", () => {
        replay.disconnect();
        reject(new Error("Single-use ticket replay should fail"));
      });
      replay.on("connect_error", () => {
        replay.disconnect();
        resolve();
      });
    });

    // Logging out (revoking session) must immediately sever live WebSocket via ps:rt:control
    const disconnectedPromise = new Promise<void>((resolve) => {
      sock.on("disconnect", () => resolve());
    });

    const logoutRes = await request(app.getHttpServer())
      .post("/v1/auth/logout")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf);
    expect(logoutRes.status).toBe(200);

    await Promise.race([
      disconnectedPromise,
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error("Live socket was not disconnected on logout")), 5000),
      ),
    ]);
    sock.disconnect();
  });

  it("3 & 9-10. Group chats: invitations, anti-escalation, last-owner protection, ownership transfer, kick, and block redaction", async () => {
    const owner = await registerUser("p8_g_host", "p8_g_host@example.test");
    const bob = await registerUser("p8_g_bob", "p8_g_bob@example.test");
    const carol = await registerUser("p8_g_carol", "p8_g_carol@example.test");
    await makeFriends(owner, bob);
    await makeFriends(owner, carol);

    const createRes = await request(app.getHttpServer())
      .post("/v1/conversations/group")
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .send({ title: "Classic Synth Club", inviteUserIds: [bob.id, carol.id] });
    expect(createRes.status).toBe(201);
    const groupId = createRes.body.conversationId as string;

    // Both accept invitations
    const bobInvs = await request(app.getHttpServer())
      .get("/v1/conversations/invitations")
      .set("Cookie", bob.cookie);
    expect(bobInvs.body.items.length).toBe(1);
    await request(app.getHttpServer())
      .post(`/v1/conversations/invitations/${bobInvs.body.items[0].id}/respond`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrf)
      .send({ decision: "accept" })
      .expect(200);

    const carolInvs = await request(app.getHttpServer())
      .get("/v1/conversations/invitations")
      .set("Cookie", carol.cookie);
    await request(app.getHttpServer())
      .post(`/v1/conversations/invitations/${carolInvs.body.items[0].id}/respond`)
      .set("Origin", ORIGIN)
      .set("Cookie", carol.cookie)
      .set("X-CSRF-Token", carol.csrf)
      .send({ decision: "accept" })
      .expect(200);

    // Anti-escalation: Bob (member) cannot promote himself or kick Owner
    const escRes = await request(app.getHttpServer())
      .patch(`/v1/conversations/${groupId}/members/${bob.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrf)
      .send({ role: "admin" });
    expect(escRes.status).toBe(403);

    // Last-owner protection: Owner cannot leave while sole owner
    const leaveOwner = await request(app.getHttpServer())
      .delete(`/v1/conversations/${groupId}/members/${owner.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf);
    expect(leaveOwner.status).toBe(409);

    // Carol posts a message, then Bob blocks Carol -> Bob sees redacted placeholder in group chat
    await request(app.getHttpServer())
      .post(`/v1/conversations/${groupId}/messages`)
      .set("Origin", ORIGIN)
      .set("Cookie", carol.cookie)
      .set("X-CSRF-Token", carol.csrf)
      .send({ body: "Hello synth friends from Carol" })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/v1/blocks/${carol.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrf)
      .send({})
      .expect(201);

    const bobView = await request(app.getHttpServer())
      .get(`/v1/conversations/${groupId}/messages`)
      .set("Cookie", bob.cookie);
    expect(bobView.status).toBe(200);
    const carolMsg = bobView.body.items.find(
      (m: { senderUserId: string }) => m.senderUserId === carol.id,
    );
    expect(carolMsg.redacted).toBe(true);
    expect(carolMsg.body).not.toContain("Hello synth friends");

    // Atomic ownership transfer Owner -> Bob, then Owner can leave
    await request(app.getHttpServer())
      .post(`/v1/conversations/${groupId}/transfer-ownership`)
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .send({ newOwnerUserId: bob.id })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/v1/conversations/${groupId}/members/${owner.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .expect(200);

    // After leaving, Owner cannot read group messages
    const oldOwnerRead = await request(app.getHttpServer())
      .get(`/v1/conversations/${groupId}/messages`)
      .set("Cookie", owner.cookie);
    expect([403, 404]).toContain(oldOwnerRead.status);
  });

  it("11-15. Communities: private 404 isolation, strict Phase 7 forum isolation, theme injection rejection, eligibility fail-closed", async () => {
    const owner = await registerUser("p8_c_host", "p8_c_host@example.test");
    const outsider = await registerUser("p8_c_out", "p8_c_out@example.test");

    // 13. Theme CSS/script injection rejected
    const badTheme = await request(app.getHttpServer())
      .post("/v1/communities")
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Bad Theme Club",
        description: "Attempting CSS injection",
        themeConfig: { bannerBgHex: "url(javascript:alert(1))", customCss: "body{display:none}" },
      });
    expect(badTheme.status).toBe(400);

    // 11. Create private_invite_only community
    const privRes = await request(app.getHttpServer())
      .post("/v1/communities")
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Secret Cassette Society",
        slug: "secret-cassette-society",
        description: "Private invite-only tape club",
        membershipModel: "private_invite_only",
        categorySlug: "retro-web",
        themeConfig: { headerColor: "#dce7f6", accentColor: "#2f5c99", borderStyle: "ridge" },
      });
    expect(privRes.status).toBe(201);

    // Must NEVER appear in public directory
    const dirRes = await request(app.getHttpServer()).get("/v1/communities?q=Cassette");
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.items.length).toBe(0);

    // Outsider gets 404 on detail & discussions
    const outDetail = await request(app.getHttpServer())
      .get("/v1/communities/secret-cassette-society")
      .set("Cookie", outsider.cookie);
    expect(outDetail.status).toBe(404);

    // 12. Create a topic inside the community discussion board & verify zero leakage to Phase 7 /v1/forums/*
    const topicRes = await request(app.getHttpServer())
      .post("/v1/communities/secret-cassette-society/discussions")
      .set("Origin", ORIGIN)
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        title: "UniqueSecretCassetteTopic8842",
        body: "This community thread must never leak into platform forums.",
      });
    expect(topicRes.status).toBe(201);
    const topicId = topicRes.body.id as string;

    const platformForumsIndex = await request(app.getHttpServer()).get("/v1/forums");
    expect(platformForumsIndex.status).toBe(200);
    expect(JSON.stringify(platformForumsIndex.body)).not.toContain("secret-cassette-society");

    const platformSearch = await request(app.getHttpServer()).get(
      "/v1/forums/search?q=UniqueSecretCassetteTopic8842",
    );
    expect(platformSearch.status).toBe(200);
    expect(platformSearch.body.topics?.length ?? 0).toBe(0);

    const directForumTopic = await request(app.getHttpServer())
      .get(`/v1/forums/topics/${topicId}`)
      .set("Cookie", outsider.cookie);
    expect(directForumTopic.status).toBe(404);

    // 15. Phase 9 progression eligibility fails closed (never fabricates XP/ranks)
    await adminDb.db
      .update(communityConfig)
      .set({ eligibilityMode: "phase9_progression_required" })
      .where(eq(communityConfig.isActive, true));

    const eligRes = await request(app.getHttpServer())
      .get("/v1/communities/creation-eligibility")
      .set("Cookie", outsider.cookie);
    expect(eligRes.status).toBe(200);
    expect(eligRes.body.eligible).toBe(false);
    expect(eligRes.body.mode).toBe("phase9_progression_required");
  });

  it("16-18 & 21. Messaging & Communities Admin RBAC, Step-Up MFA + target-bound grant investigation context, audit logs", async () => {
    const alice = await registerUser("p8_inv_alice", "p8_inv_alice@example.test");
    const bob = await registerUser("p8_inv_bob", "p8_inv_bob@example.test");
    const regularMod = await registerUser("p8_reg_mod", "p8_reg_mod@example.test");
    const tsLead = await registerUser("p8_ts_lead", "p8_ts_lead@example.test");
    await makeFriends(alice, bob);

    // Alice sends Bob a private mail
    const sendRes = await request(app.getHttpServer())
      .post("/v1/messages/mail")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrf)
      .send({
        recipientUserId: bob.id,
        subject: "Investigation Anchor Test",
        body: "Evidence line alpha for scoped T&S review.",
      });
    expect(sendRes.status).toBe(201);
    const convId = sendRes.body.conversationId as string;
    const msgId = (sendRes.body.message?.id ?? sendRes.body.messageId) as string;

    // 16. Non-staff Alice is denied Messaging & Communities Admin
    const aliceAdmin = await request(app.getHttpServer())
      .get("/v1/admin/messaging/overview")
      .set("Cookie", alice.cookie);
    expect(aliceAdmin.status).toBe(403);

    // Regular moderator without investigations.conversation is denied context inspection
    await grantStaffRole(regularMod, "moderator", { stepUpFresh: true });
    const modInspect = await request(app.getHttpServer())
      .post(`/v1/admin/messaging/investigations/conversations/${convId}/context`)
      .set("Origin", ORIGIN)
      .set("Cookie", regularMod.cookie)
      .set("X-CSRF-Token", regularMod.csrf)
      .send({ grantId: randomUUID(), reason: "Moderator trying to read private messages" });
    expect(modInspect.status).toBe(403);

    // 17. T&S Lead (trust_safety_lead has investigations.conversation) WITHOUT Step-Up MFA -> denied
    await grantStaffRole(tsLead, "trust_safety_lead", { stepUpFresh: false });
    const [grant] = await adminDb.db
      .insert(investigationAccessGrants)
      .values({
        granteeUserId: tsLead.id,
        grantedByUserId: tsLead.id,
        targetUserId: alice.id,
        resourceScope: "private_messages",
        caseRef: "CASE-P8-001",
        purpose: "Reported harassment investigation",
        expiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();

    const noStepUp = await request(app.getHttpServer())
      .post(`/v1/admin/messaging/investigations/conversations/${convId}/context`)
      .set("Origin", ORIGIN)
      .set("Cookie", tsLead.cookie)
      .set("X-CSRF-Token", tsLead.csrf)
      .send({
        grantId: grant!.id,
        anchorMessageId: msgId,
        reason: "Testing step-up MFA enforcement",
      });
    expect(noStepUp.status).toBe(403);

    // 18. With fresh Step-Up MFA + valid target-bound grant -> succeeds & writes immutable evidence_access_history
    await grantStaffRole(tsLead, "trust_safety_lead", { stepUpFresh: true });
    await grantStaffRole(tsLead, "super_admin", { stepUpFresh: true });

    // Wrong conversation ID with same grant must fail
    const wrongTarget = await request(app.getHttpServer())
      .post(`/v1/admin/messaging/investigations/conversations/${randomUUID()}/context`)
      .set("Origin", ORIGIN)
      .set("Cookie", tsLead.cookie)
      .set("X-CSRF-Token", tsLead.csrf)
      .send({
        grantId: grant!.id,
        reason: "Attempting cross-conversation grant reuse",
      });
    expect([403, 404]).toContain(wrongTarget.status);

    const okInspect = await request(app.getHttpServer())
      .post(`/v1/admin/messaging/investigations/conversations/${convId}/context`)
      .set("Origin", ORIGIN)
      .set("Cookie", tsLead.cookie)
      .set("X-CSRF-Token", tsLead.csrf)
      .send({
        grantId: grant!.id,
        anchorMessageId: msgId,
        reason: "Authorized T&S review under CASE-P8-001",
      });
    expect(okInspect.status, JSON.stringify(okInspect.body)).toBe(200);
    expect(okInspect.body.messages.length).toBe(1);
    expect(okInspect.body.messages[0].body).toContain("Evidence line alpha");

    const histRows = await adminDb.db
      .select()
      .from(evidenceAccessHistory)
      .where(eq(evidenceAccessHistory.grantId, grant!.id));
    expect(histRows.length).toBe(1);

    const adminActionRows = await adminDb.db
      .select()
      .from(messagingAdminActions)
      .where(eq(messagingAdminActions.targetId, convId));
    expect(adminActionRows.length).toBeGreaterThanOrEqual(1);

    // 21. Verify Messaging Admin & Communities Admin overview + legal hold endpoints work on live DB
    const msgOverview = await request(app.getHttpServer())
      .get("/v1/admin/messaging/overview")
      .set("Cookie", tsLead.cookie);
    expect(msgOverview.status).toBe(200);
    expect(msgOverview.body.messagesLast24h).toBeGreaterThanOrEqual(1);

    const holdRes = await request(app.getHttpServer())
      .post("/v1/admin/messaging/retention/legal-holds")
      .set("Origin", ORIGIN)
      .set("Cookie", tsLead.cookie)
      .set("X-CSRF-Token", tsLead.csrf)
      .send({
        targetType: "conversation",
        targetId: convId,
        legalHold: true,
        reason: "Preserve evidence for CASE-P8-001",
      });
    expect(holdRes.status).toBe(200);

    const commOverview = await request(app.getHttpServer())
      .get("/v1/admin/communities/overview")
      .set("Cookie", tsLead.cookie);
    expect(commOverview.status).toBe(200);

    const commAnalytics = await request(app.getHttpServer())
      .get("/v1/admin/communities/analytics")
      .set("Cookie", tsLead.cookie);
    expect(commAnalytics.status).toBe(200);
  });
});
