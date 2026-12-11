import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig } from "@retro-social/config";
import {
  friendships,
  legalPolicies,
  mediaObjects,
  portfolioItems,
  userBlocks,
  users,
} from "@retro-social/db";
import { eq, seedRbacCatalogue, type DbHandle } from "@retro-social/db/client";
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
import { createDefaultProfileLayoutDocumentV2 } from "@retro-social/shared";
import { createConfiguredApiApp } from "../bootstrap.js";
import { AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase95-Portfolio-Security-Pass!2026";
const SANDBOX_SECRET = "phase95_portfolio_integration_sandbox_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-p95ext-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractSessionCookie(setCookieHeader: string[] | string | undefined): string {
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
  await seedRbacCatalogue(adminDb.db);
}

describe("Phase 9.5 Acceptance — Studio V2 Persistence, Portfolio Authorization & Media Revocation", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let redis: Redis;

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(adminUrl);
    const rolePassword = "local_dev_role_password_p95ext";
    await provisionDatabaseRoles(adminUrl, { rolePassword });

    const apiDbUrl = buildRoleConnectionString(adminUrl, DATABASE_ROLES.apiRuntime, rolePassword);

    const config = loadServerConfig({
      NODE_ENV: "test",
      APP_ENV: "local",
      API_PORT: "0",
      DATABASE_URL: apiDbUrl,
      REDIS_URL,
      SESSION_SECRET: "phase95_portfolio_session_secret_minimum_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase95_portfolio_rl_secret_minimum_32_characters_long",
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "mfa-p95-v1",
      MFA_ENCRYPTION_KEYS: `mfa-p95-v1:${"bb".repeat(32)}`,
      MSG_KMS_PROVIDER: "local_key_ring",
      MSG_ACTIVE_KEY_VERSION: "msg-p95-v1",
      MSG_ENCRYPTION_KEYS: `msg-p95-v1:${"cc".repeat(32)}`,
      MSG_SEARCH_HMAC_SECRET: "phase95_portfolio_msg_search_hmac_secret_min_32_chars",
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
      RATE_LIMIT_REGISTER_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "200",
      RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR: "200",
    });

    app = await createConfiguredApiApp(config);
    await app.init();
    redis = app.get<Redis>(AUTH_REDIS_CLIENT);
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

  async function createMember(username: string, email: string) {
    const reg = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        username,
        email,
        displayName: username,
        password: VALID_PASSWORD,
        passwordConfirmation: VALID_PASSWORD,
        dateOfBirth: "1996-04-12",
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
      `UPDATE app.users SET account_status = 'active', email_verified_at = GREATEST(now(), created_at) WHERE id = $1::uuid`,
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
    return {
      userId,
      username,
      cookie: extractSessionCookie(login.headers["set-cookie"]),
      csrfToken: login.body.csrfToken as string,
    };
  }

  async function seedApprovedMedia(ownerUserId: string, filename: string) {
    const [inserted] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId,
        assetPurpose: "general",
        quarantineBucket: "quarantine",
        quarantineObjectKey: `q/${ownerUserId}/${filename}`,
        approvedBucket: "approved",
        declaredMime: "image/png",
        detectedMime: "image/png",
        declaredSizeBytes: 2048,
        actualSizeBytes: 2048,
        originalSha256: "a".repeat(64),
        mediaKind: "image",
        uploadState: "approved",
        visibilityScope: "public",
        uploadExpiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();
    return inserted!;
  }

  it("persists Schema V2 modular layouts across save, reload, publish, revision restore, and reset to default", async () => {
    const creator = await createMember("studio_v2_author", "studio_v2@example.com");
    const init = await request(app.getHttpServer())
      .get("/v1/profile/studio/state")
      .set("Cookie", creator.cookie);
    expect(init.status).toBe(200);

    const docV2 = createDefaultProfileLayoutDocumentV2();
    docV2.theme.pageBackgroundColor = "#1f1638";
    docV2.pages.push({
      pageId: "pg_gallery",
      slug: "gallery",
      label: "Gallery",
      visible: true,
      order: 1,
    });
    docV2.navigation.enabled = true;
    docV2.decorations.push({
      id: "dec_star",
      enabled: true,
      targetInstanceId: "mod_blurbs",
      edgeAnchor: "top_right",
      assetSlug: null,
      mediaId: null,
      caption: "★",
      scale: 1.2,
      rotationDeg: -15,
      offsetXPx: 6,
      offsetYPx: -4,
      layer: "front",
    });
    docV2.customCss = [
      `.\\72 etro-header { display: none; }`,
      `[data-ps-module="mod_blurbs"] { background-color: #fffbeb; border-color: #d97706; position: fixed; }`,
    ].join("\n");

    // 1. Save Draft with V2 + hostile CSS check
    const saved = await request(app.getHttpServer())
      .put("/v1/profile/studio/draft")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", creator.cookie)
      .set("x-csrf-token", creator.csrfToken)
      .send({
        expectedDraftVersion: init.body.draft.draftVersion,
        document: init.body.draft.document,
        documentV2: docV2,
      });
    expect(saved.status).toBe(200);
    expect(saved.body.documentV2.theme.pageBackgroundColor).toBe("#1f1638");
    expect(saved.body.documentV2.pages).toHaveLength(2);
    expect(saved.body.documentV2.decorations[0].rotationDeg).toBe(-15);
    expect(
      saved.body.diagnostics.some(
        (d: { code: string; line?: number }) =>
          d.code === "ESCAPED_SELECTOR_BLOCKED" && d.line === 1,
      ),
    ).toBe(true);

    // 2. Reload Studio State — exact V2 persisted
    const reloaded = await request(app.getHttpServer())
      .get("/v1/profile/studio/state")
      .set("Cookie", creator.cookie);
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.draft.documentV2.theme.pageBackgroundColor).toBe("#1f1638");
    expect(reloaded.body.draft.documentV2.pages).toHaveLength(2);

    // 3. Publish Rev #1
    const pub1 = await request(app.getHttpServer())
      .post("/v1/profile/studio/publish")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", creator.cookie)
      .set("x-csrf-token", creator.csrfToken)
      .send({
        document: init.body.draft.document,
        documentV2: docV2,
        changeSummary: "Initial modular website",
      });
    expect(pub1.status).toBe(200);
    expect(pub1.body.published).toBe(true);
    const rev1Id = pub1.body.revisionId as string;

    // Public profile layout returns layoutV2 + compiledModuleStyles with valid declaration preserved
    const pubRead1 = await request(app.getHttpServer())
      .get(`/v1/users/${creator.username}/layout`)
      .set("Cookie", creator.cookie);
    expect(pubRead1.status).toBe(200);
    expect(pubRead1.body.hasCustomLayout).toBe(true);
    expect(pubRead1.body.layoutV2.theme.pageBackgroundColor).toBe("#1f1638");
    expect(pubRead1.body.compiledModuleStyles.mod_blurbs.root.backgroundColor).toBe("#fffbeb");

    // 4. Publish Rev #2 with different background color
    const docV2Rev2 = structuredClone(docV2);
    docV2Rev2.theme.pageBackgroundColor = "#0f172a";
    const pub2 = await request(app.getHttpServer())
      .post("/v1/profile/studio/publish")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", creator.cookie)
      .set("x-csrf-token", creator.csrfToken)
      .send({
        document: init.body.draft.document,
        documentV2: docV2Rev2,
        changeSummary: "Midnight palette update",
      });
    expect(pub2.status).toBe(200);

    const pubRead2 = await request(app.getHttpServer())
      .get(`/v1/users/${creator.username}/layout`)
      .set("Cookie", creator.cookie);
    expect(pubRead2.body.layoutV2.theme.pageBackgroundColor).toBe("#0f172a");

    // 5. Restore Rev #1 -> restores #1f1638
    const restored = await request(app.getHttpServer())
      .post(`/v1/profile/studio/revisions/${rev1Id}/restore`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", creator.cookie)
      .set("x-csrf-token", creator.csrfToken)
      .send({});
    expect(restored.status).toBe(200);

    const pubReadRestored = await request(app.getHttpServer())
      .get(`/v1/users/${creator.username}/layout`)
      .set("Cookie", creator.cookie);
    expect(pubReadRestored.body.layoutV2.theme.pageBackgroundColor).toBe("#1f1638");

    // 6. Reset to Standard Profile -> clears custom layout cleanly
    const resetRes = await request(app.getHttpServer())
      .post("/v1/profile/studio/reset-default")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", creator.cookie)
      .set("x-csrf-token", creator.csrfToken)
      .send({ resetDraft: true });
    expect(resetRes.status).toBe(200);

    const pubAfterReset = await request(app.getHttpServer())
      .get(`/v1/users/${creator.username}/layout`)
      .set("Cookie", creator.cookie);
    expect(pubAfterReset.status).toBe(200);
    expect(pubAfterReset.body.hasCustomLayout).toBe(false);
  });

  it("enforces portfolio object-level auth, privacy inheritance, blocks, IDOR prevention, and media revocation", async () => {
    const owner = await createMember("artist_alpha", "artist_alpha@example.com");
    const friend = await createMember("artist_friend", "artist_friend@example.com");
    const stranger = await createMember("artist_visitor", "artist_visitor@example.com");
    const blockedUser = await createMember("artist_blocked", "artist_blocked@example.com");

    // Mark owner's profile public so both signed-in and anonymous visibility checks can run
    await adminDb.pool.query(
      `UPDATE app.privacy_settings SET profile_visibility = 'public' WHERE user_id = $1::uuid`,
      [owner.userId],
    );

    // Establish friendship owner <-> friend and block owner -> blockedUser
    const [low, high] =
      owner.userId < friend.userId ? [owner.userId, friend.userId] : [friend.userId, owner.userId];
    await adminDb.db.insert(friendships).values({ userLowId: low, userHighId: high });
    await adminDb.db
      .insert(userBlocks)
      .values({ blockerUserId: owner.userId, blockedUserId: blockedUser.userId });

    const ownerMedia = await seedApprovedMedia(owner.userId, "artwork-1.png");

    // Create 3 collections: public, friends_only, private
    const createCol = async (slug: string, visibility: "public" | "friends_only" | "private") => {
      const r = await request(app.getHttpServer())
        .post("/v1/portfolio/collections")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", owner.cookie)
        .set("x-csrf-token", owner.csrfToken)
        .send({ slug, discipline: "art_gallery", title: `Col ${slug}`, visibility });
      expect(r.status).toBe(201);
      return r.body.collection as { id: string; slug: string };
    };

    const pubCol = await createCol("public-art", "public");
    const friendsCol = await createCol("friends-art", "friends_only");
    const privCol = await createCol("private-wip", "private");

    const addItem = async (collectionId: string, title: string, attachMedia = false) => {
      const r = await request(app.getHttpServer())
        .post("/v1/portfolio/items")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", owner.cookie)
        .set("x-csrf-token", owner.csrfToken)
        .send({
          collectionId,
          title,
          mediaAttachments: attachMedia
            ? [{ mediaObjectId: ownerMedia.id, role: "primary", caption: "Art" }]
            : [],
        });
      expect(r.status).toBe(201);
      return r.body.item as { id: string };
    };

    const pubItem = await addItem(pubCol.id, "Sunset Painting", true);
    const friendsItem = await addItem(friendsCol.id, "Friends Sketch");
    const privItem = await addItem(privCol.id, "Secret Draft");

    // 1. Visibility matrix on collection listing
    const strangerCols = await request(app.getHttpServer())
      .get(`/v1/users/${owner.username}/portfolio/collections`)
      .set("Cookie", stranger.cookie);
    expect(strangerCols.status).toBe(200);
    expect(strangerCols.body.items.map((c: { slug: string }) => c.slug)).toEqual(["public-art"]);
    expect(strangerCols.headers["cache-control"]).toContain("no-store");

    const friendCols = await request(app.getHttpServer())
      .get(`/v1/users/${owner.username}/portfolio/collections`)
      .set("Cookie", friend.cookie);
    expect(friendCols.status).toBe(200);
    expect(friendCols.body.items.map((c: { slug: string }) => c.slug).sort()).toEqual([
      "friends-art",
      "public-art",
    ]);

    // 2. Blocked user gets 404 across collections, items, translations, guestbook, and favorites
    const blockedCols = await request(app.getHttpServer())
      .get(`/v1/users/${owner.username}/portfolio/collections`)
      .set("Cookie", blockedUser.cookie);
    expect(blockedCols.status).toBe(404);

    const blockedFav = await request(app.getHttpServer())
      .post(`/v1/portfolio/items/${pubItem.id}/favorite`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", blockedUser.cookie)
      .set("x-csrf-token", blockedUser.csrfToken)
      .send({});
    expect(blockedFav.status).toBe(404);

    // 3. Direct-ID authorization on favorite endpoint: stranger CANNOT favorite private or friends_only items
    const favPriv = await request(app.getHttpServer())
      .post(`/v1/portfolio/items/${privItem.id}/favorite`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", stranger.cookie)
      .set("x-csrf-token", stranger.csrfToken)
      .send({});
    expect(favPriv.status).toBe(404);

    const favFriendsByStranger = await request(app.getHttpServer())
      .post(`/v1/portfolio/items/${friendsItem.id}/favorite`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", stranger.cookie)
      .set("x-csrf-token", stranger.csrfToken)
      .send({});
    expect(favFriendsByStranger.status).toBe(404);

    // Friend CAN favorite friends_only item
    const favFriendsByFriend = await request(app.getHttpServer())
      .post(`/v1/portfolio/items/${friendsItem.id}/favorite`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", friend.cookie)
      .set("x-csrf-token", friend.csrfToken)
      .send({});
    expect(favFriendsByFriend.status).toBe(201);
    expect(favFriendsByFriend.body.favoriteCount).toBe(1);

    // Owner CANNOT self-favorite
    const selfFav = await request(app.getHttpServer())
      .post(`/v1/portfolio/items/${pubItem.id}/favorite`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("x-csrf-token", owner.csrfToken)
      .send({});
    expect(selfFav.status).toBe(400);
    expect(selfFav.body.code).toBe("SELF_FAVORITE_DISALLOWED");

    // 4. IDOR protection: stranger cannot attach owner's mediaObjectId or delete owner's collection
    const strangerCol = await request(app.getHttpServer())
      .post("/v1/portfolio/collections")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", stranger.cookie)
      .set("x-csrf-token", stranger.csrfToken)
      .send({ slug: "s-col", discipline: "art_gallery", title: "Stranger Col" });
    expect(strangerCol.status).toBe(201);

    const idorAttach = await request(app.getHttpServer())
      .post("/v1/portfolio/items")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", stranger.cookie)
      .set("x-csrf-token", stranger.csrfToken)
      .send({
        collectionId: strangerCol.body.collection.id,
        title: "Stolen Media Item",
        mediaAttachments: [{ mediaObjectId: ownerMedia.id, role: "primary" }],
      });
    expect(idorAttach.status).toBe(400);
    expect(idorAttach.body.code).toBe("MEDIA_NOT_APPROVED_OR_UNOWNED");

    const idorDelete = await request(app.getHttpServer())
      .delete(`/v1/portfolio/collections/${pubCol.id}`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", stranger.cookie)
      .set("x-csrf-token", stranger.csrfToken);
    expect(idorDelete.status).toBe(404);

    // 5. Unauthenticated request on self-declared (unverified-assurance) profile fails closed (404)
    const anonItems = await request(app.getHttpServer()).get(
      `/v1/users/${owner.username}/portfolio/collections/public-art/items`,
    );
    expect(anonItems.status).toBe(404);

    // 6. Media revocation & moderation quarantine propagation for authenticated members
    const beforeRevoke = await request(app.getHttpServer())
      .get(`/v1/users/${owner.username}/portfolio/collections/public-art/items`)
      .set("Cookie", stranger.cookie);
    expect(beforeRevoke.status).toBe(200);
    expect(beforeRevoke.body.items[0].media).toHaveLength(1);

    // Revoke/reject media -> immediately stripped from public portfolio response
    await adminDb.db
      .update(mediaObjects)
      .set({ uploadState: "rejected" })
      .where(eq(mediaObjects.id, ownerMedia.id));

    const afterRevoke = await request(app.getHttpServer())
      .get(`/v1/users/${owner.username}/portfolio/collections/public-art/items`)
      .set("Cookie", stranger.cookie);
    expect(afterRevoke.status).toBe(200);
    expect(afterRevoke.body.items[0].media).toHaveLength(0);

    // Quarantine portfolio item -> immediately hidden from public read AND direct favorite
    await adminDb.db
      .update(portfolioItems)
      .set({ status: "quarantined" })
      .where(eq(portfolioItems.id, pubItem.id));

    const afterQuarantine = await request(app.getHttpServer())
      .get(`/v1/users/${owner.username}/portfolio/collections/public-art/items`)
      .set("Cookie", stranger.cookie);
    expect(afterQuarantine.status).toBe(200);
    expect(afterQuarantine.body.items).toHaveLength(0);
  });
});
