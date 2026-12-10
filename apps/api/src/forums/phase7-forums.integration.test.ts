import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  forumModerationActions,
  legalPolicies,
  roles,
  seedPhase7ForumCatalogue,
  userRoles,
  users,
} from "@retro-social/db";
import { eq, seedRbacCatalogue, withTransaction, type DbHandle } from "@retro-social/db/client";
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
const VALID_PASSWORD = "Phase7-Forums-Strong-Password!2026";
const SANDBOX_SECRET = "phase7_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase7-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

async function seedPoliciesRbacAndPhase7(adminDb: DbHandle): Promise<void> {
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
}

interface TestUser {
  id: string;
  username: string;
  cookie: string;
  csrf: string;
}

describe("Phase 7 Classic Forums API & Admin integration", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let redis: Redis;
  let config: ServerConfig;

  async function registerUser(
    username: string,
    email: string,
    dob = "1996-05-15",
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
    const [uRow] = await adminDb.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, username.toLowerCase()))
      .limit(1);
    const userId = uRow!.id;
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
    const cookie = extractCookieValue(login.headers["set-cookie"]);
    return {
      id: userId,
      username,
      cookie,
      csrf: login.body.csrfToken as string,
    };
  }

  async function promoteToSuperAdmin(user: TestUser): Promise<void> {
    const [role] = await adminDb.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, "super_admin"))
      .limit(1);
    await adminDb.db
      .insert(userRoles)
      .values({ userId: user.id, roleId: role!.id, assignedByUserId: user.id })
      .onConflictDoNothing();
    const nowIso = new Date().toISOString();
    await adminDb.pool.query(
      `INSERT INTO app.mfa_factors (user_id, method, label, secret_encrypted, key_version, verified_at, required, created_at, updated_at)
       VALUES ($1::uuid, 'totp', 'Test Staff TOTP', 'enc_dummy_ciphertext', 'local-v1', $2::timestamptz, true, $2::timestamptz, $2::timestamptz)`,
      [user.id, nowIso],
    );
    await adminDb.pool.query(
      `UPDATE app.sessions SET session_privilege_tier = 'staff', mfa_verified_at = $2::timestamptz WHERE user_id = $1::uuid`,
      [user.id, nowIso],
    );
  }

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase7_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const apiDbUrl = buildRoleConnectionString(testDbUrl, DATABASE_ROLES.apiRuntime, rolePassword);

    config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL: apiDbUrl,
      REDIS_URL,
      SESSION_SECRET: "phase7_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase7_test_rate_limit_secret_at_least_32_chars_long",
      SANDBOX_RENDER_SIGNING_SECRET: SANDBOX_SECRET,
      PUBLIC_ORIGIN: ORIGIN,
      SANDBOX_ORIGIN: "http://127.0.0.1:3005",
      CORS_ORIGINS: ORIGIN,
      COOKIE_SECURE: "false",
      COOKIE_SAMESITE: "lax",
      S3_ENDPOINT,
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      S3_BUCKET_APPROVED: "approved",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_FORCE_PATH_STYLE: "true",
      PUBLIC_REGISTRATION_ENABLED: "true",
      ANTIBOT_PROVIDER: "local_test",
      EMAIL_PROVIDER: "in_memory_test",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
      BLOG_QUALITY_PROVIDER_MODE: "synthetic_local_adapter",
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "local-v1",
      MFA_ENCRYPTION_KEYS: `local-v1:${"a".repeat(64)}`,
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "outbox-local-v1",
      OUTBOX_ENCRYPTION_KEYS: `outbox-local-v1:${"b".repeat(64)}`,
    });

    app = await createConfiguredApiApp(config);
    await app.init();
    redis = app.get<Redis>(AUTH_REDIS_CLIENT);
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    if (redis.status === "ready") {
      await redis.flushdb();
    }
    await seedPoliciesRbacAndPhase7(adminDb);
  });

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
  });

  it("serves 32 seeded forums, 6 groups, 48 emoticons, and blocks non-staff topics in #29 announcements", async () => {
    const indexRes = await request(app.getHttpServer()).get("/v1/forums");
    expect(indexRes.status).toBe(200);
    expect(indexRes.body.groups).toHaveLength(6);
    const totalForums = indexRes.body.groups.reduce(
      (sum: number, g: { forums: unknown[] }) => sum + g.forums.length,
      0,
    );
    expect(totalForums).toBe(32);

    const emoticonsRes = await request(app.getHttpServer()).get("/v1/forums/emoticons");
    expect(emoticonsRes.status).toBe(200);
    expect(emoticonsRes.body.emoticons).toHaveLength(48);

    const alice = await registerUser("alice_f7", "alice_f7@example.test");
    const forbidden = await request(app.getHttpServer())
      .post("/v1/forums/boards/announcements/topics")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        title: "Unauthorized announcement",
        contentFormat: "bbcode",
        rawSource: "[b]Hello[/b] everyone!",
      });
    expect(forbidden.status).toBe(403);
  });

  it("supports topic, poll voting, reply, quote, live quote redaction on removal/block, lock rejection, and signatures", async () => {
    const alice = await registerUser("alice_topic", "alice_topic@example.test");
    const bob = await registerUser("bob_reply", "bob_reply@example.test");
    const admin = await registerUser("carol_f7", "carol_f7@example.test");
    await promoteToSuperAdmin(admin);

    // 1. Alice creates a topic with BBCode and a poll
    const topicRes = await request(app.getHttpServer())
      .post("/v1/forums/boards/general-discussion/topics")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        title: "Best 2005 web forum memories?",
        contentFormat: "bbcode",
        rawSource: '[b]Welcome[/b] to the retro board! [code]10 PRINT "HI"[/code]',
        poll: {
          question: "Favorite era?",
          options: ["2003-2005", "2006-2008"],
        },
      });
    expect(topicRes.status).toBe(201);
    const topicId = (topicRes.body.topicId ?? topicRes.body.topic?.id) as string;

    // 2. Fetch topic detail and verify poll
    const detail1 = await request(app.getHttpServer())
      .get(`/v1/forums/topics/${topicId}`)
      .set("Cookie", bob.cookie);
    expect(detail1.status).toBe(200);
    expect(detail1.body.poll.question).toBe("Favorite era?");
    const optionId = detail1.body.poll.options[0].id as string;

    // 3. Bob votes once; duplicate vote rejected (409)
    const vote1 = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/poll/vote`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf)
      .send({ optionIds: [optionId] });
    expect(vote1.status).toBe(200);
    expect(vote1.body).toBeTruthy();

    const voteDup = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/poll/vote`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf)
      .send({ optionIds: [optionId] });
    expect(voteDup.status).toBe(409);

    // 4. Bob posts a reply, then Alice quotes Bob's reply
    const bobReply = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/replies`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf)
      .send({
        contentFormat: "bbcode",
        rawSource: "Definitely 2003-2005! Custom PHPBB skins were peak.",
      });
    expect(bobReply.status).toBe(201);
    expect(bobReply.body.replyNumber ?? bobReply.body.reply?.replyNumber).toBe(1);
    const bobReplyId = (bobReply.body.replyId ?? bobReply.body.reply?.id) as string;

    const aliceQuote = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/replies`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        contentFormat: "bbcode",
        rawSource: `[quote=${bob.username}]Definitely 2003-2005![/quote] Totally agree!`,
        quotes: [{ quoteIndex: 0, sourceType: "reply", sourceId: bobReplyId }],
      });
    expect(aliceQuote.status).toBe(201);
    expect(aliceQuote.body.replyNumber ?? aliceQuote.body.reply?.replyNumber).toBe(2);
    const aliceQuoteId = (aliceQuote.body.replyId ?? aliceQuote.body.reply?.id) as string;

    // 5. Bob deletes his reply -> Alice's quote must be live-redacted on read!
    const delBob = await request(app.getHttpServer())
      .delete(`/v1/forums/replies/${bobReplyId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf);
    expect(delBob.status).toBe(200);

    const detailAfterDel = await request(app.getHttpServer())
      .get(`/v1/forums/topics/${topicId}`)
      .set("Cookie", alice.cookie);
    expect(detailAfterDel.status).toBe(200);
    const quoteReplyRow = detailAfterDel.body.replies.find(
      (r: { id: string }) => r.id === aliceQuoteId,
    );
    expect(quoteReplyRow.sanitizedHtml).toContain("Quoted content is no longer available");

    // 6. Admin locks topic -> Bob cannot reply (409)
    const lockRes = await request(app.getHttpServer())
      .post(`/v1/admin/forums/topics/${topicId}/action`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", admin.cookie)
      .set("x-csrf-token", admin.csrf)
      .send({ action: "lock", reason: "Thread resolved" });
    expect([200, 201]).toContain(lockRes.status);

    const lockedReply = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/replies`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf)
      .send({ contentFormat: "bbcode", rawSource: "Trying to reply after lock" });
    expect([403, 409]).toContain(lockedReply.status);

    // 7. Signature update & read
    const sigRes = await request(app.getHttpServer())
      .put("/v1/forums/me/signature")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        contentFormat: "bbcode",
        rawSource: "[i]Stay retro.[/i]",
        isEnabled: true,
      });
    expect(sigRes.status).toBe(200);
    const sigGet = await request(app.getHttpServer())
      .get("/v1/forums/me/signature")
      .set("Cookie", alice.cookie);
    expect(sigGet.status).toBe(200);
    expect(sigGet.body.signature.sanitizedHtml).toContain("<em>Stay retro.</em>");

    // 8. Admin audit log recorded the lock action
    const auditRows = await adminDb.db.select().from(forumModerationActions);
    expect(auditRows.some((r) => r.actionType === "lock" && r.targetId === topicId)).toBe(true);
  });

  it("enforces admin RBAC (403 for regular member) and private drafts isolation", async () => {
    const alice = await registerUser("alice_priv", "alice_priv@example.test");
    const bob = await registerUser("bob_priv", "bob_priv@example.test");

    const forbiddenAdmin = await request(app.getHttpServer())
      .get("/v1/admin/forums/overview")
      .set("Cookie", alice.cookie);
    expect(forbiddenAdmin.status).toBe(403);

    const indexRes = await request(app.getHttpServer()).get("/v1/forums");
    const generalId = indexRes.body.groups[0].forums[0].id as string;
    const draftRes = await request(app.getHttpServer())
      .post("/v1/forums/drafts")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        draftKind: "topic",
        forumId: generalId,
        title: "Secret draft",
        rawSource: "Only Alice should see this",
      });
    expect(draftRes.status).toBe(201);

    const bobDrafts = await request(app.getHttpServer())
      .get("/v1/forums/drafts")
      .set("Cookie", bob.cookie);
    expect(bobDrafts.status).toBe(200);
    expect(bobDrafts.body.drafts).toHaveLength(0);
  });

  it("security regressions: OptionalAuthSessionGuard, admin overview SQL, bidirectional block fail-closed on poll/reactions/subscriptions, nested quote redaction, and concurrent poll vote integrity", async () => {
    const alice = await registerUser("alice_sec", "alice_sec@example.test");
    const bob = await registerUser("bob_sec", "bob_sec@example.test");
    const charlie = await registerUser("charlie_sec", "charlie_sec@example.test");
    const admin = await registerUser("diana_sec", "diana_sec@example.test");
    await promoteToSuperAdmin(admin);

    // 1. Admin overview works with live moderation_reports column (`target_resource_type`)
    const overviewRes = await request(app.getHttpServer())
      .get("/v1/admin/forums/overview")
      .set("Cookie", admin.cookie);
    expect(overviewRes.status).toBe(200);
    expect(typeof overviewRes.body.overview.openReports).toBe("number");

    // 2. OptionalAuthSessionGuard populates authenticated viewer state on public GET routes
    const anonBoard = await request(app.getHttpServer()).get(
      "/v1/forums/boards/general-discussion",
    );
    expect(anonBoard.status).toBe(200);
    expect(anonBoard.body.forum.canCreateTopic).toBe(false);

    const authBoard = await request(app.getHttpServer())
      .get("/v1/forums/boards/general-discussion")
      .set("Cookie", alice.cookie);
    expect(authBoard.status).toBe(200);
    expect(authBoard.body.forum.canCreateTopic).toBe(true);

    // 3. Create topic with single-choice poll
    const createRes = await request(app.getHttpServer())
      .post("/v1/forums/boards/general-discussion/topics")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        title: "Security Poll and Nested Quote Thread",
        contentFormat: "bbcode",
        rawSource: "Testing poll concurrency, blocks, and nested quotes.",
        poll: {
          question: "Pick one option?",
          options: ["Alpha", "Beta"],
          allowMultiple: false,
        },
      });
    expect(createRes.status).toBe(201);
    const topicId = createRes.body.topicId as string;

    const threadRes = await request(app.getHttpServer())
      .get(`/v1/forums/topics/${topicId}`)
      .set("Cookie", charlie.cookie);
    expect(threadRes.status).toBe(200);
    const [optA, optB] = threadRes.body.poll.options as Array<{ id: string }>;

    // 4. Concurrent single-choice poll vote attempt by Charlie -> strictly 1 succeeds, 1 returns 409
    const [vote1, vote2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/v1/forums/topics/${topicId}/poll/vote`)
        .set("Origin", ORIGIN)
        .set("Cookie", charlie.cookie)
        .set("x-csrf-token", charlie.csrf)
        .send({ optionIds: [optA!.id] }),
      request(app.getHttpServer())
        .post(`/v1/forums/topics/${topicId}/poll/vote`)
        .set("Origin", ORIGIN)
        .set("Cookie", charlie.cookie)
        .set("x-csrf-token", charlie.csrf)
        .send({ optionIds: [optB!.id] }),
    ]);
    const voteStatuses = [vote1.status, vote2.status].sort();
    expect(voteStatuses).toEqual([200, 409]);

    const afterVotes = await request(app.getHttpServer())
      .get(`/v1/forums/topics/${topicId}`)
      .set("Cookie", charlie.cookie);
    expect(afterVotes.body.poll.totalVotes).toBe(1);

    // 5. Bidirectional block: Alice blocks Bob -> Bob gets 404 on poll vote, reaction, subscribe, favorite
    await adminDb.pool.query(
      `INSERT INTO "app"."user_blocks" ("blocker_user_id", "blocked_user_id") VALUES ($1::uuid, $2::uuid)`,
      [alice.id, bob.id],
    );

    const blockedVote = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/poll/vote`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf)
      .send({ optionIds: [optA!.id] });
    expect(blockedVote.status).toBe(404);

    const blockedReact = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/reactions`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf)
      .send({ reactionType: "like" });
    expect(blockedReact.status).toBe(404);

    const blockedSub = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/subscribe`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf);
    expect(blockedSub.status).toBe(404);

    const blockedFav = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/favorite`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("x-csrf-token", bob.csrf);
    expect(blockedFav.status).toBe(404);

    // 6. Nested quote redaction: Charlie posts reply, Alice quotes Charlie with a nested quote inside -> Charlie deletes -> zero leakage!
    const charlieReply = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/replies`)
      .set("Origin", ORIGIN)
      .set("Cookie", charlie.cookie)
      .set("x-csrf-token", charlie.csrf)
      .send({ contentFormat: "bbcode", rawSource: "SENSITIVE_CHARLIE_TEXT" });
    expect(charlieReply.status).toBe(201);
    const charlieReplyId = charlieReply.body.replyId as string;

    const nestedQuoteReply = await request(app.getHttpServer())
      .post(`/v1/forums/topics/${topicId}/replies`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("x-csrf-token", alice.csrf)
      .send({
        contentFormat: "bbcode",
        rawSource: `[quote="charlie_sec" reply="${charlieReplyId}"][quote="inner_user"]INNER_SECRET[/quote]TRAILING_OUTER_SECRET[/quote]\nClean commentary`,
        quotes: [
          {
            sourceType: "reply",
            sourceId: charlieReplyId,
            excerptText: "INNER_SECRET TRAILING_OUTER_SECRET",
            quoteDepth: 1,
          },
        ],
      });
    expect(nestedQuoteReply.status).toBe(201);
    const nestedQuoteId = nestedQuoteReply.body.replyId as string;

    const delCharlie = await request(app.getHttpServer())
      .delete(`/v1/forums/replies/${charlieReplyId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", charlie.cookie)
      .set("x-csrf-token", charlie.csrf);
    expect(delCharlie.status).toBe(200);

    const threadAfterNestedDel = await request(app.getHttpServer())
      .get(`/v1/forums/topics/${topicId}`)
      .set("Cookie", alice.cookie);
    const nestedRow = threadAfterNestedDel.body.replies.find(
      (r: { id: string }) => r.id === nestedQuoteId,
    );
    expect(nestedRow.sanitizedHtml).toContain("Quoted content is no longer available");
    expect(nestedRow.sanitizedHtml).not.toContain("INNER_SECRET");
    expect(nestedRow.sanitizedHtml).not.toContain("TRAILING_OUTER_SECRET");
    expect(nestedRow.sanitizedHtml).toContain("Clean commentary");
  });
});
