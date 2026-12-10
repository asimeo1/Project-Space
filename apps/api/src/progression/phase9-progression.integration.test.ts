import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  achievementDefinitions,
  auditLogs,
  communityCategories,
  communityConfig,
  communityLayoutApplications,
  communityLayoutRevisions,
  communityLayouts,
  featureUnlockRules,
  legalPolicies,
  progressionAdminActions,
  roles,
  seedPhase7ForumCatalogue,
  seedPhase9Progression,
  userBlocks,
  userProgressionState,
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
import { STUDIO_ASSETS_SERVICE } from "../studio/studio.tokens.js";
import type { StudioAssetsService } from "../studio/studio-assets.service.js";
import {
  ACHIEVEMENTS_SERVICE,
  LEADERBOARDS_SERVICE,
  PROGRESSION_LEDGER_SERVICE,
  TRUST_ELIGIBILITY_SERVICE,
} from "./progression.tokens.js";
import type { ProgressionLedgerService } from "./progression-ledger.service.js";
import type { AchievementsService } from "./achievements.service.js";
import type { LeaderboardsService } from "./leaderboards.service.js";
import type { TrustEligibilityService } from "./trust-eligibility.service.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase9-Progression-Strong-Password!2026";
const SANDBOX_SECRET = "phase9_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase9-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

async function seedBaseFixtures(adminDb: DbHandle): Promise<void> {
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
  await seedPhase9Progression(adminDb.db);
  await adminDb.db
    .insert(communityCategories)
    .values({
      slug: "retro-web",
      name: "Retro Web",
      description: "Classic web nostalgia",
      sortOrder: 1,
    })
    .onConflictDoNothing();
}

describe("Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards API Integration", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let redis: Redis;
  let ledgerService: ProgressionLedgerService;
  let achievementsService: AchievementsService;
  let leaderboardsService: LeaderboardsService;
  let eligibilityService: TrustEligibilityService;
  let studioAssetsService: StudioAssetsService;

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase9_api_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const runtimeUrl = buildRoleConnectionString(
      testDbUrl,
      DATABASE_ROLES.apiRuntime,
      rolePassword,
    );

    const config: ServerConfig = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: runtimeUrl,
      REDIS_URL,
      SESSION_SECRET: "phase9_test_session_secret_at_least_32_chars_long",
      RATE_LIMIT_KEY_SECRET: "phase9_test_rate_limit_secret_at_least_32_chars_long",
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "outbox-p9-v1",
      OUTBOX_ENCRYPTION_KEYS: `outbox-p9-v1:${"aa".repeat(32)}`,
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "mfa-p9-v1",
      MFA_ENCRYPTION_KEYS: `mfa-p9-v1:${"bb".repeat(32)}`,
      MSG_KMS_PROVIDER: "local_key_ring",
      MSG_ACTIVE_KEY_VERSION: "msg-p9-v1",
      MSG_ENCRYPTION_KEYS: `msg-p9-v1:${"cc".repeat(32)}`,
      MSG_SEARCH_HMAC_SECRET: "phase9_test_msg_search_hmac_secret_at_least_32_chars",
      PUBLIC_ORIGIN: ORIGIN,
      CORS_ORIGINS: ORIGIN,
      SANDBOX_ORIGIN: "http://127.0.0.1:3005",
      SANDBOX_RENDER_SIGNING_SECRET: SANDBOX_SECRET,
      S3_ENDPOINT,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
      PUBLIC_REGISTRATION_ENABLED: "true",
      COOKIE_SECURE: "false",
      COMMUNITY_CREATION_ELIGIBILITY_MODE: "phase9_progression_required",
      RATE_LIMIT_REGISTER_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "200",
      RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR: "200",
    });

    app = await createConfiguredApiApp(config);
    await app.init();
    redis = app.get<Redis>(AUTH_REDIS_CLIENT);
    ledgerService = app.get<ProgressionLedgerService>(PROGRESSION_LEDGER_SERVICE);
    achievementsService = app.get<AchievementsService>(ACHIEVEMENTS_SERVICE);
    leaderboardsService = app.get<LeaderboardsService>(LEADERBOARDS_SERVICE);
    eligibilityService = app.get<TrustEligibilityService>(TRUST_ELIGIBILITY_SERVICE);
    studioAssetsService = app.get<StudioAssetsService>(STUDIO_ASSETS_SERVICE);
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    if (redis.status !== "ready") {
      await new Promise<void>((resolve) => {
        redis.once("ready", () => resolve());
        setTimeout(resolve, 1500);
      });
    }
    if ((redis.status as string) === "ready") {
      await redis.flushdb();
    }
    await seedBaseFixtures(adminDb);
  });

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
  });

  async function registerUser(opts: {
    username: string;
    email: string;
    dob?: string;
    verifyEmail?: boolean;
    accountAgeDays?: number;
  }): Promise<{ userId: string; cookie: string; csrfToken: string }> {
    const reg = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        username: opts.username,
        displayName: opts.username,
        email: opts.email,
        password: VALID_PASSWORD,
        passwordConfirmation: VALID_PASSWORD,
        dateOfBirth: opts.dob ?? "1992-05-15",
        acceptedTermsVersion: "2026-12-01",
        acceptedPrivacyVersion: "2026-12-01",
        acceptedCommunityRulesVersion: "2026-12-01",
        antiBotToken: nextAntiBotToken(),
      });
    expect(reg.status).toBe(201);

    const [row] = await adminDb.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, opts.username.toLowerCase()))
      .limit(1);
    const userId = row!.id;

    if (opts.accountAgeDays && opts.accountAgeDays > 0) {
      await adminDb.pool.query(
        `UPDATE app.users SET created_at = now() - ($2::int * interval '1 day') WHERE id = $1::uuid`,
        [userId, opts.accountAgeDays],
      );
    }
    if (opts.verifyEmail !== false) {
      await adminDb.pool.query(
        `UPDATE app.users SET account_status = 'active', email_verified_at = GREATEST(now(), created_at) WHERE id = $1::uuid`,
        [userId],
      );
      await adminDb.pool.query(
        `UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = $1::uuid`,
        [userId],
      );
    }

    const login = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: opts.username, password: VALID_PASSWORD });
    expect(login.status).toBe(200);
    const cookie = extractCookieValue(login.headers["set-cookie"]);
    const csrfToken = login.body.csrfToken as string;
    return { userId, cookie, csrfToken };
  }

  async function grantRoleAndStepUp(
    userId: string,
    roleName: string,
    cookie: string,
  ): Promise<void> {
    const [roleRow] = await adminDb.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, roleName))
      .limit(1);
    if (!roleRow) throw new Error(`Missing role ${roleName}`);
    await adminDb.db
      .insert(userRoles)
      .values({ userId, roleId: roleRow.id, assignedByUserId: userId })
      .onConflictDoNothing();

    const nowIso = new Date().toISOString();
    await adminDb.pool.query(
      `INSERT INTO app.mfa_factors (user_id, method, label, secret_encrypted, key_version, verified_at, required, created_at, updated_at)
       VALUES ($1::uuid, 'totp', 'Test Staff TOTP', 'enc_dummy_ciphertext', 'local-v1', $2::timestamptz, true, $2::timestamptz, $2::timestamptz)
       ON CONFLICT DO NOTHING`,
      [userId, nowIso],
    );
    await adminDb.pool.query(
      `UPDATE app.sessions
          SET mfa_verified_at = now(),
              last_step_up_at = now(),
              session_privilege_tier = 'staff'
        WHERE user_id = $1::uuid`,
      [userId],
    );
    const sessionRes = await request(app.getHttpServer())
      .get("/v1/auth/session")
      .set("Cookie", cookie);
    expect(sessionRes.status).toBe(200);
  }

  async function awardDirectXp(userId: string, xpDelta: number, reasonText: string): Promise<void> {
    await withTransaction(adminDb.db, async (tx) => {
      await ledgerService.appendDirectLedgerEntryInTx(tx, {
        userId,
        entryType: "admin_adjustment",
        sourceEventType: "admin.adjustment",
        sourceEntityType: "admin_adjustment",
        sourceEntityId: randomUUID(),
        xpDelta,
        reasonCode: "test_fixture",
        reasonText,
        idempotencyKey: `test_adj:${randomUUID()}`,
      });
    });
  }

  it("1. Server-authoritative XP awards, idempotency, cooldown/daily caps, and zero client award endpoint", async () => {
    const alice = await registerUser({ username: "p9_alice", email: "p9_alice@example.test" });

    // Zero client-controlled XP award endpoints exist
    const fakeAward = await request(app.getHttpServer())
      .post("/v1/progression/award")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ xp: 99999 });
    expect([404, 405]).toContain(fakeAward.status);

    const entityId = randomUUID();
    const ev1 = await ledgerService.enqueueEvent({
      userId: alice.userId,
      eventType: "blog.published_discoverable",
      sourceEntityType: "blog_post",
      sourceEntityId: entityId,
      idempotencyKey: `blog_pub:${entityId}`,
    });
    expect(ev1.enqueued).toBe(true);
    await ledgerService.processPendingEvents(20);

    // Replay with exact same idempotencyKey -> 0 extra XP
    const evDup = await ledgerService.enqueueEvent({
      userId: alice.userId,
      eventType: "blog.published_discoverable",
      sourceEntityType: "blog_post",
      sourceEntityId: entityId,
      idempotencyKey: `blog_pub:${entityId}`,
    });
    expect(evDup.enqueued).toBe(false);

    const me1 = await request(app.getHttpServer())
      .get("/v1/progression/me")
      .set("Cookie", alice.cookie);
    expect(me1.status).toBe(200);
    expect(me1.body.totalXp).toBe(70); // blog.published_discoverable = 70 XP
    expect(me1.body.entitlementContract.paidXpMultiplier).toBe(1);
    expect(me1.body.entitlementContract.proSupporterActive).toBe(false);

    // Cooldown & daily cap enforcement: 2nd blog immediately yields 0 XP
    const entity2 = randomUUID();
    await ledgerService.enqueueEvent({
      userId: alice.userId,
      eventType: "blog.published_discoverable",
      sourceEntityType: "blog_post",
      sourceEntityId: entity2,
      idempotencyKey: `blog_pub:${entity2}`,
    });
    await ledgerService.processPendingEvents(20);
    const me2 = await request(app.getHttpServer())
      .get("/v1/progression/me")
      .set("Cookie", alice.cookie);
    expect(me2.body.totalXp).toBe(70);

    // Daily cap enforcement: layout.qualified_favorite has 0s cooldown, +5 XP, dailyCap 5 (max +25 XP/day)
    for (let i = 0; i < 10; i += 1) {
      const fid = randomUUID();
      await ledgerService.enqueueEvent({
        userId: alice.userId,
        eventType: "layout.qualified_favorite",
        sourceEntityType: "community_layout",
        sourceEntityId: fid,
        idempotencyKey: `lfav:${fid}`,
      });
    }
    await ledgerService.processPendingEvents(30);
    const me3 = await request(app.getHttpServer())
      .get("/v1/progression/me")
      .set("Cookie", alice.cookie);
    expect(me3.body.totalXp).toBe(70 + 25);
  });

  it("2. 48h pending hold, hold release, moderation full reversal, <24h anti-churn reversal, and forbidden message/report sources", async () => {
    const bob = await registerUser({ username: "p9_bob", email: "p9_bob@example.test" });

    // Forbidden private messaging & moderation report sources yield 0 XP and are never queued
    const msgEv = await ledgerService.enqueueEvent({
      userId: bob.userId,
      eventType: "message.sent",
      sourceEntityType: "message",
      sourceEntityId: randomUUID(),
      idempotencyKey: `msg:${randomUUID()}`,
    });
    expect(msgEv.enqueued).toBe(false);

    const reportEv = await ledgerService.enqueueEvent({
      userId: bob.userId,
      eventType: "moderation.report_submitted",
      sourceEntityType: "moderation_report",
      sourceEntityId: randomUUID(),
      idempotencyKey: `rep:${randomUUID()}`,
    });
    expect(reportEv.enqueued).toBe(false);

    // 48h pending hold: layout.qualified_adoption (+15 pending) with real retained layout application
    const adopter = await registerUser({
      username: "p9_adopter",
      email: "p9_adopter@example.test",
    });
    const [layoutRow] = await adminDb.db
      .insert(communityLayouts)
      .values({
        slug: `p9-test-layout-${randomUUID().slice(0, 8)}`,
        title: "Phase 9 Test Layout",
        category: "retro",
        creatorUserId: bob.userId,
        status: "published",
      })
      .returning({ id: communityLayouts.id });
    const [layoutRev] = await adminDb.db
      .insert(communityLayoutRevisions)
      .values({
        layoutId: layoutRow!.id,
        revisionNumber: 1,
        status: "published",
        canonicalDocumentJson: { mode: "classic" },
        sanitizedHtml: "<div>Retro</div>",
        sanitizedCss: "body { color: navy; }",
        securityPolicyVersion: "phase4-v1",
        payloadSha256: "a".repeat(64),
      })
      .returning({ id: communityLayoutRevisions.id });
    const [appRow] = await adminDb.db
      .insert(communityLayoutApplications)
      .values({
        layoutId: layoutRow!.id,
        layoutRevisionId: layoutRev!.id,
        userId: adopter.userId,
        isSelfApply: false,
      })
      .returning({ id: communityLayoutApplications.id });
    const layoutAdoptId = appRow!.id;
    await ledgerService.enqueueEvent({
      userId: bob.userId,
      eventType: "layout.qualified_adoption",
      sourceEntityType: "community_layout_adoption",
      sourceEntityId: layoutAdoptId,
      idempotencyKey: `adopt:${layoutAdoptId}`,
    });
    await ledgerService.processPendingEvents(20);

    let summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(0);
    expect(summary.pendingXp).toBe(15);

    // Fast-forward hold release 49 hours and release matured holds
    const releaseRes = await ledgerService.releaseMaturedPendingHolds(
      new Date(Date.now() + 49 * 3600 * 1000),
    );
    expect(releaseRes.released).toBe(1);

    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(15);
    expect(summary.pendingXp).toBe(0);

    // Moderation removal -> full XP reversal regardless of age
    const modBlogId = randomUUID();
    await ledgerService.enqueueEvent({
      userId: bob.userId,
      eventType: "blog.published_discoverable",
      sourceEntityType: "blog_post",
      sourceEntityId: modBlogId,
      idempotencyKey: `blog:${modBlogId}`,
    });
    await ledgerService.processPendingEvents(20);
    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(85);

    await ledgerService.reverseLedgerEntriesForSource({
      sourceEntityType: "blog_post",
      sourceEntityId: modBlogId,
      reasonCode: "moderation_removed",
      reasonText: "Removed by moderation",
    });
    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(15);

    // Voluntary deletion < 24h -> anti-churn reversal
    const churnTopicId = randomUUID();
    await ledgerService.enqueueEvent({
      userId: bob.userId,
      eventType: "forum.topic_approved",
      sourceEntityType: "forum_topic",
      sourceEntityId: churnTopicId,
      idempotencyKey: `topic:${churnTopicId}`,
    });
    await ledgerService.processPendingEvents(20);
    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(50);

    await ledgerService.reverseLedgerEntriesForSource({
      sourceEntityType: "forum_topic",
      sourceEntityId: churnTopicId,
      reasonCode: "voluntary_delete_within_24h",
      reasonText: "Deleted within 24h anti-churn window",
      maxAgeHours: 24,
      now: new Date(Date.now() + 2 * 3600 * 1000),
    });
    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(15);

    // Voluntary deletion > 24h -> NO reversal
    const oldReplyId = randomUUID();
    await ledgerService.enqueueEvent({
      userId: bob.userId,
      eventType: "forum.reply_meaningful",
      sourceEntityType: "forum_post",
      sourceEntityId: oldReplyId,
      idempotencyKey: `reply:${oldReplyId}`,
    });
    await ledgerService.processPendingEvents(20);
    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(30);

    await ledgerService.reverseLedgerEntriesForSource({
      sourceEntityType: "forum_post",
      sourceEntityId: oldReplyId,
      reasonCode: "voluntary_delete_within_24h",
      reasonText: "Deleted after 24h window",
      maxAgeHours: 24,
      now: new Date(Date.now() + 30 * 3600 * 1000),
    });
    summary = await ledgerService.getMyProgressionSummary(bob.userId);
    expect(summary.totalXp).toBe(30);
  });

  it("3. Achievements (104 seeded + 8 BLOG-ACHIEVEMENTS), hidden masking, <100 honest rate, featured slots, and 64x64 PNG artwork", async () => {
    const carol = await registerUser({ username: "p9_carol", email: "p9_carol@example.test" });

    // Directory check
    const dirRes = await request(app.getHttpServer())
      .get("/v1/achievements?tab=all&limit=150")
      .set("Cookie", carol.cookie);
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.totalCatalogCount).toBeGreaterThanOrEqual(104);

    // All 8 preserved BLOG-ACHIEVEMENTS present verbatim
    const names = new Set((dirRes.body.items as Array<{ name: string }>).map((a) => a.name));
    for (const requiredBlogAch of [
      "First Chapter",
      "Storyteller",
      "The Writer",
      "Reader's Favourite",
      "Conversation Starter",
      "The Archivist",
      "Rising Author",
      "Featured Writer",
    ]) {
      expect(names.has(requiredBlogAch)).toBe(true);
    }

    // Honest completion rate: < 100 active users -> null
    expect(dirRes.body.items[0].observedCompletionRatePercent).toBeNull();

    // Hidden achievement masking before earning
    const hiddenRes = await request(app.getHttpServer())
      .get("/v1/achievements?tab=hidden&limit=50")
      .set("Cookie", carol.cookie);
    expect(hiddenRes.status).toBe(200);
    expect(hiddenRes.body.items.length).toBeGreaterThan(0);
    expect(hiddenRes.body.items[0].isMasked).toBe(true);
    expect(hiddenRes.body.items[0].name).toBe("Hidden Achievement");

    // Artwork endpoint streams real lossless 64x64 PNG bytes
    const pngRes = await request(app.getHttpServer()).get(
      "/v1/progression/artwork/rank_guestbook_signer",
    );
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers["content-type"]).toContain("image/png");
    expect(
      (pngRes.body as Buffer).subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    ).toBe(true);

    // Evaluate achievements for verified email user -> unlocks first achievement + XP bonus
    const evalRes = await achievementsService.evaluateUserAchievements(carol.userId);
    expect(evalRes.unlockedSlugs.length).toBeGreaterThanOrEqual(1);

    const earnedRes = await request(app.getHttpServer())
      .get("/v1/achievements?tab=mine")
      .set("Cookie", carol.cookie);
    expect(earnedRes.status).toBe(200);
    expect(earnedRes.body.items.length).toBeGreaterThanOrEqual(1);
    const earnedId = earnedRes.body.items[0].id as string;

    // Cannot feature an unearned achievement
    const [unearnedRow] = await adminDb.db
      .select({ id: achievementDefinitions.id })
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.slug, "blog_the_writer"))
      .limit(1);
    const badFeature = await request(app.getHttpServer())
      .put("/v1/progression/me/featured-achievements")
      .set("Origin", ORIGIN)
      .set("Cookie", carol.cookie)
      .set("X-CSRF-Token", carol.csrfToken)
      .send({ achievementIds: [unearnedRow!.id] });
    expect(badFeature.status).toBe(403);

    // Can feature an earned achievement & appears on host-controlled public profile
    const okFeature = await request(app.getHttpServer())
      .put("/v1/progression/me/featured-achievements")
      .set("Origin", ORIGIN)
      .set("Cookie", carol.cookie)
      .set("X-CSRF-Token", carol.csrfToken)
      .send({ achievementIds: [earnedId] });
    expect(okFeature.status).toBe(200);
    expect(okFeature.body.featuredAchievements).toHaveLength(1);

    // Host-controlled profile progression visibility & block filtering
    await adminDb.pool.query(
      `UPDATE app.privacy_settings
          SET profile_visibility = 'public',
              progression_visibility = 'public'
        WHERE user_id = $1::uuid`,
      [carol.userId],
    );
    const dave = await registerUser({ username: "p9_dave", email: "p9_dave@example.test" });
    const pubProfile1 = await request(app.getHttpServer())
      .get("/v1/users/p9_carol")
      .set("Cookie", dave.cookie);
    expect(pubProfile1.status).toBe(200);
    expect(pubProfile1.body.progression).toBeTruthy();
    expect(pubProfile1.body.progression.featuredAchievements).toHaveLength(1);

    // Set progressionVisibility to private -> hidden from Dave
    const privPatch = await request(app.getHttpServer())
      .patch("/v1/progression/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", carol.cookie)
      .set("X-CSRF-Token", carol.csrfToken)
      .send({ progressionVisibility: "private" });
    expect(privPatch.status).toBe(200);

    const pubProfile2 = await request(app.getHttpServer())
      .get("/v1/users/p9_carol")
      .set("Cookie", dave.cookie);
    expect(pubProfile2.status).toBe(200);
    expect(pubProfile2.body.progression).toBeNull();
  });

  it("4. Community creation gate (phase9_progression_required), non-deletion on level drop, and fail-closed unapproved prod gate", async () => {
    const eve = await registerUser({
      username: "p9_eve",
      email: "p9_eve@example.test",
      accountAgeDays: 20,
    });

    await adminDb.pool.query(`DELETE FROM app.community_config`);
    await adminDb.db.insert(communityConfig).values({
      version: 1,
      isActive: true,
      eligibilityMode: "phase9_progression_required",
      minAccountAgeDays: 7,
      maxOwnedCommunitiesPerUser: 3,
      minCreationLevel: 5,
    });

    // Level 1 Eve is blocked from creating a community
    const eligBefore = await request(app.getHttpServer())
      .get("/v1/communities/creation-eligibility")
      .set("Cookie", eve.cookie);
    expect(eligBefore.status).toBe(200);
    expect(eligBefore.body.eligible).toBe(false);

    const deniedCreate = await request(app.getHttpServer())
      .post("/v1/communities")
      .set("Origin", ORIGIN)
      .set("Cookie", eve.cookie)
      .set("X-CSRF-Token", eve.csrfToken)
      .send({
        name: "Eve Blocked Club",
        description: "Should fail because Eve is level 1.",
        membershipModel: "public_open",
      });
    expect(deniedCreate.status).toBe(403);

    // Promote Eve past Level 5 (>= 800 XP)
    await awardDirectXp(eve.userId, 1200, "Promote Eve past Level 5");

    const eligAfter = await request(app.getHttpServer())
      .get("/v1/communities/creation-eligibility")
      .set("Cookie", eve.cookie);
    expect(eligAfter.status).toBe(200);
    expect(eligAfter.body.eligible).toBe(true);

    // Create community succeeds
    const created = await request(app.getHttpServer())
      .post("/v1/communities")
      .set("Origin", ORIGIN)
      .set("Cookie", eve.cookie)
      .set("X-CSRF-Token", eve.csrfToken)
      .send({
        name: "Eve Retro Synth Club",
        slug: "eve-retro-synth-club",
        categorySlug: "retro-web",
        description: "Classic retro synth trackers and MIDI.",
        membershipModel: "public_open",
      });
    expect(created.status).toBe(201);
    const createdSlug = created.body.slug as string;

    // Even if Eve later loses XP below level 5, her existing community is NOT deleted
    await awardDirectXp(eve.userId, -1150, "Drop XP below Level 5");

    const existingComm = await request(app.getHttpServer())
      .get(`/v1/communities/${createdSlug}`)
      .set("Cookie", eve.cookie);
    expect(existingComm.status).toBe(200);
    expect(existingComm.body.slug).toBe(createdSlug);

    // Fail-closed rule check when isEnabled=false or unapproved
    await adminDb.db
      .update(featureUnlockRules)
      .set({ isEnabled: false })
      .where(eq(featureUnlockRules.unlockKey, "community.create"));
    const disabledEval = await eligibilityService.evaluateFeature(eve.userId, "community.create");
    expect(disabledEval.eligible).toBe(false);
  });

  it("5. Leaderboards opt-in, minor exclusion, privacy/block filtering, deterministic tie-breaking, and 7 boards", async () => {
    const adult1 = await registerUser({
      username: "lb_alpha",
      email: "lb_alpha@example.test",
      dob: "1990-01-01",
    });
    const adult2 = await registerUser({
      username: "lb_beta",
      email: "lb_beta@example.test",
      dob: "1990-02-02",
    });
    const minor = await registerUser({
      username: "lb_minor",
      email: "lb_minor@example.test",
      dob: "2010-03-03",
    });

    // Minor cannot opt in to leaderboards
    const minorOptIn = await request(app.getHttpServer())
      .patch("/v1/progression/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", minor.cookie)
      .set("X-CSRF-Token", minor.csrfToken)
      .send({ leaderboardOptIn: true });
    expect(minorOptIn.status).toBe(403);

    await awardDirectXp(adult1.userId, 500, "Alpha leaderboard XP");
    await awardDirectXp(adult2.userId, 800, "Beta leaderboard XP");

    for (const u of [adult1, adult2]) {
      const opt = await request(app.getHttpServer())
        .patch("/v1/progression/me/privacy")
        .set("Origin", ORIGIN)
        .set("Cookie", u.cookie)
        .set("X-CSRF-Token", u.csrfToken)
        .send({ leaderboardOptIn: true, progressionVisibility: "public" });
      expect(opt.status).toBe(200);
    }

    // Generate snapshots across all 7 boards
    const snapRes = await leaderboardsService.refreshAllSnapshots();
    expect(snapRes).toHaveLength(7);

    const boardsRes = await request(app.getHttpServer()).get("/v1/leaderboards");
    expect(boardsRes.status).toBe(200);
    expect(boardsRes.body.items).toHaveLength(7);

    // Query general_overall -> Beta (#1, 800 XP), Alpha (#2, 500 XP)
    const overall = await request(app.getHttpServer())
      .get("/v1/leaderboards/general_overall")
      .set("Cookie", adult1.cookie);
    expect(overall.status).toBe(200);
    expect(overall.body.entries.map((e: { username: string }) => e.username)).toEqual([
      "lb_beta",
      "lb_alpha",
    ]);
    expect(overall.body.topThree[0].medal).toBe("gold");
    expect(overall.body.topThree[1].medal).toBe("silver");

    // Bidirectional block immediately hides blocked user at query time
    await adminDb.db.insert(userBlocks).values({
      blockerUserId: adult1.userId,
      blockedUserId: adult2.userId,
    });
    const afterBlock = await request(app.getHttpServer())
      .get("/v1/leaderboards/general_overall")
      .set("Cookie", adult1.cookie);
    expect(afterBlock.status).toBe(200);
    expect(afterBlock.body.entries.map((e: { username: string }) => e.username)).toEqual([
      "lb_alpha",
    ]);
  });

  it("6. Admin RBAC, Step-Up MFA, anti-self-award, bounded +/-5000 XP cap, level curve grandfathering, reconciliation, and Studio asset entitlement", async () => {
    const regularUser = await registerUser({ username: "p9_reg", email: "p9_reg@example.test" });
    const adminUser = await registerUser({
      username: "p9_staff01",
      email: "p9_staff01@example.test",
    });
    const targetUser = await registerUser({
      username: "p9_target",
      email: "p9_target@example.test",
    });

    // Non-admin denied access to /v1/admin/progression/overview
    const deniedAdmin = await request(app.getHttpServer())
      .get("/v1/admin/progression/overview")
      .set("Cookie", regularUser.cookie);
    expect(deniedAdmin.status).toBe(403);

    // Grant super_admin + step-up MFA
    await grantRoleAndStepUp(adminUser.userId, "super_admin", adminUser.cookie);

    const overview = await request(app.getHttpServer())
      .get("/v1/admin/progression/overview")
      .set("Cookie", adminUser.cookie);
    expect(overview.status).toBe(200);
    expect(overview.body.metrics.achievementsCatalogCount).toBeGreaterThanOrEqual(103);

    // Anti-self-award: admin CANNOT adjust their own XP
    const selfAward = await request(app.getHttpServer())
      .post("/v1/admin/progression/adjustments")
      .set("Origin", ORIGIN)
      .set("Cookie", adminUser.cookie)
      .set("X-CSRF-Token", adminUser.csrfToken)
      .send({
        targetUserId: adminUser.userId,
        xpDelta: 100,
        reason: "Trying to award myself XP",
      });
    expect(selfAward.status).toBe(403);

    // Bounded cap: > 5000 XP rejected
    const overCap = await request(app.getHttpServer())
      .post("/v1/admin/progression/adjustments")
      .set("Origin", ORIGIN)
      .set("Cookie", adminUser.cookie)
      .set("X-CSRF-Token", adminUser.csrfToken)
      .send({
        targetUserId: targetUser.userId,
        xpDelta: 9000,
        reason: "Over max single adjustment cap",
      });
    expect(overCap.status).toBe(400);

    // Legitimate bounded adjustment writes both audit_logs & progression_admin_actions
    const okAdjust = await request(app.getHttpServer())
      .post("/v1/admin/progression/adjustments")
      .set("Origin", ORIGIN)
      .set("Cookie", adminUser.cookie)
      .set("X-CSRF-Token", adminUser.csrfToken)
      .send({
        targetUserId: targetUser.userId,
        xpDelta: 650,
        reason: "Verified migration credit for beta testing",
      });
    expect(okAdjust.status).toBe(200);
    expect(okAdjust.body.projection.totalXp).toBe(650);
    expect(okAdjust.body.projection.level).toBeGreaterThanOrEqual(4);

    const actions = await adminDb.db
      .select()
      .from(progressionAdminActions)
      .where(eq(progressionAdminActions.targetUserId, targetUser.userId));
    expect(actions.length).toBeGreaterThanOrEqual(1);
    const audits = await adminDb.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.targetUserId, targetUser.userId));
    expect(audits.length).toBeGreaterThanOrEqual(1);

    // Non-regressive level curve grandfathering: raising level thresholds never drops targetUser's level
    const levelBefore = okAdjust.body.projection.level as number;
    const curveUpdate = await request(app.getHttpServer())
      .post("/v1/admin/progression/levels/versions")
      .set("Origin", ORIGIN)
      .set("Cookie", adminUser.cookie)
      .set("X-CSRF-Token", adminUser.csrfToken)
      .send({
        levels: [
          { level: 1, cumulativeXp: 0, xpToNext: 5000 },
          { level: 2, cumulativeXp: 5000, xpToNext: 10000 },
          { level: 3, cumulativeXp: 15000, xpToNext: 20000 },
          { level: 4, cumulativeXp: 35000, xpToNext: 30000 },
          { level: 5, cumulativeXp: 65000, xpToNext: 40000 },
        ],
        reason: "Testing non-regressive grandfathering policy",
      });
    expect(curveUpdate.status).toBe(200);

    const afterCurve = await ledgerService.getMyProgressionSummary(targetUser.userId);
    expect(afterCurve.currentLevel).toBeGreaterThanOrEqual(levelBefore);
    expect(afterCurve.grandfatheredMinLevel).toBeGreaterThanOrEqual(levelBefore);

    // Reconciliation detects and repairs corrupted projection drift
    await adminDb.db
      .update(userProgressionState)
      .set({ totalXp: 123456 })
      .where(eq(userProgressionState.userId, targetUser.userId));
    const reconRes = await request(app.getHttpServer())
      .post("/v1/admin/progression/reconciliation/run")
      .set("Origin", ORIGIN)
      .set("Cookie", adminUser.cookie)
      .set("X-CSRF-Token", adminUser.csrfToken)
      .send({ reason: "Repair simulated projection drift" });
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.repairedUsers).toBeGreaterThanOrEqual(1);

    const afterRecon = await ledgerService.getMyProgressionSummary(targetUser.userId);
    expect(afterRecon.totalXp).toBe(650);

    // Achievement cosmetic asset entitlement: pro_supporter stays fail-closed (Phase 10)
    const proSupporterEntitled = await studioAssetsService.isAssetEntitledForUser(
      "pro_supporter",
      targetUser.userId,
      "any_pro_badge",
    );
    expect(proSupporterEntitled).toBe(false);

    // Grant achievement with cosmetic reward -> unlocks that achievement-tier asset
    const [achWithCosmetic] = await adminDb.db
      .select({ id: achievementDefinitions.id, slug: achievementDefinitions.slug })
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.slug, "member_verified"))
      .limit(1);
    expect(achWithCosmetic).toBeTruthy();

    await adminDb.db
      .update(achievementDefinitions)
      .set({ rewardCosmeticSlug: "retro_medal_border_v1" })
      .where(eq(achievementDefinitions.id, achWithCosmetic!.id));

    expect(
      await studioAssetsService.isAssetEntitledForUser(
        "achievement",
        targetUser.userId,
        "retro_medal_border_v1",
      ),
    ).toBe(false);

    await achievementsService.evaluateUserAchievements(targetUser.userId);
    expect(
      await studioAssetsService.isAssetEntitledForUser(
        "achievement",
        targetUser.userId,
        "retro_medal_border_v1",
      ),
    ).toBe(true);
  });
});
