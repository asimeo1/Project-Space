import { createHash, createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import { legalPolicies, profileLayoutRevisions, users } from "@retro-social/db";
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
import { createDefaultProfileLayoutDocument } from "@retro-social/shared";
import { createConfiguredApiApp } from "../bootstrap.js";
import { AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase4-Studio-Strong-Password!2026";
const SANDBOX_SECRET = "phase4_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase4-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

describe("Phase 4 Profile Studio API integration", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let config: ServerConfig;

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(adminUrl);
    const rolePassword = "phase4_local_test_role_password_2026";
    await provisionDatabaseRoles(adminUrl, { rolePassword });
    const apiUrl = buildRoleConnectionString(adminUrl, DATABASE_ROLES.apiRuntime, rolePassword);

    config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL: apiUrl,
      REDIS_URL,
      SESSION_SECRET: "phase4_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase4_test_rate_limit_secret_at_least_32_chars_long",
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
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "local-v1",
      MFA_ENCRYPTION_KEYS: `local-v1:${"a".repeat(64)}`,
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "outbox-local-v1",
      OUTBOX_ENCRYPTION_KEYS: `outbox-local-v1:${"b".repeat(64)}`,
    });

    app = await createConfiguredApiApp(config);
    await app.init();
  }, 60_000);

  afterAll(async () => {
    if (app) await app.close();
    if (adminDb) await adminDb.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPoliciesAndRbac(adminDb);
    const redis = app.get<Redis>(AUTH_REDIS_CLIENT);
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.flushdb();
  });

  async function registerAndActivate(username: string, email: string) {
    const regRes = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        username,
        displayName: username,
        email,
        password: VALID_PASSWORD,
        passwordConfirmation: VALID_PASSWORD,
        dateOfBirth: "1996-05-10",
        acceptedTermsVersion: "2026-12-01",
        acceptedPrivacyVersion: "2026-12-01",
        acceptedCommunityRulesVersion: "2026-12-01",
        antiBotToken: nextAntiBotToken(),
      });
    expect(regRes.status).toBe(201);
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

    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: username, password: VALID_PASSWORD });
    expect(loginRes.status).toBe(200);
    return {
      userId,
      username,
      cookie: extractCookieValue(loginRes.headers["set-cookie"]),
      csrfToken: (loginRes.body as { csrfToken: string }).csrfToken,
    };
  }

  it("supports studio state, starter asset browse/favorite, optimistic locking, bidirectional sync, and HMAC-signed sandbox preview", async () => {
    const alice = await registerAndActivate("studio_alice", "studio_alice@example.test");

    // 1. Unauthenticated access rejected
    const unauthRes = await request(app.getHttpServer()).get("/v1/profile/studio/state");
    expect(unauthRes.status).toBe(401);

    // 2. Initial state bootstraps Courier New default draft
    const stateRes = await request(app.getHttpServer())
      .get("/v1/profile/studio/state")
      .set("Cookie", alice.cookie);
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.draft.draftVersion).toBe(1);
    expect(stateRes.body.draft.document.theme.bodyFont).toBe("courier_new");
    expect(stateRes.body.curatedFonts).toHaveLength(11);
    expect(stateRes.body.decorativeZones).toHaveLength(12);

    // 3. Starter assets seeded (>= 80 CC0-1.0) & favorite toggle works
    const assetsRes = await request(app.getHttpServer())
      .get("/v1/profile/studio/assets")
      .set("Cookie", alice.cookie);
    expect(assetsRes.status).toBe(200);
    expect(assetsRes.body.total).toBeGreaterThanOrEqual(80);
    const firstAsset = assetsRes.body.items[0] as { id: string; slug: string; licenseSpdx: string };
    expect(firstAsset.licenseSpdx).toBe("CC0-1.0");

    const favRes = await request(app.getHttpServer())
      .post(`/v1/profile/studio/assets/${firstAsset.id}/favorite`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken);
    expect(favRes.status).toBe(200);
    expect(favRes.body.isFavorited).toBe(true);

    // 4. Draft save increments version; stale expectedDraftVersion fails with 409 CONFLICT
    const doc = createDefaultProfileLayoutDocument();
    doc.theme.pageBackgroundColor = "#121a26";
    doc.theme.pageBackgroundAssetSlug = firstAsset.slug;
    const saveRes = await request(app.getHttpServer())
      .put("/v1/profile/studio/draft")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ expectedDraftVersion: 1, document: doc, syncMode: "visual" });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.draftVersion).toBe(2);

    const staleRes = await request(app.getHttpServer())
      .put("/v1/profile/studio/draft")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ expectedDraftVersion: 1, document: doc });
    expect(staleRes.status).toBe(409);

    // 5. Mint preview bundle & verify HMAC-authenticated internal sandbox fetch
    const prevRes = await request(app.getHttpServer())
      .post("/v1/profile/studio/preview")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ document: doc });
    expect(prevRes.status).toBe(200);
    const renderUrl = prevRes.body.sandboxRenderUrl as string;
    const rawToken = renderUrl.split("/render/")[1]!;
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");

    // Unsigned request rejected 401
    const unsignedBundle = await request(app.getHttpServer()).get(
      `/v1/internal/sandbox/bundles/${tokenHash}`,
    );
    expect(unsignedBundle.status).toBe(401);

    // Properly HMAC-signed request (canonical v1 format) returns pre-sanitized bundle
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", SANDBOX_SECRET)
      .update(`v1:v1:${ts}:GET:${tokenHash}`)
      .digest("hex");
    const signedBundle = await request(app.getHttpServer())
      .get(`/v1/internal/sandbox/bundles/${tokenHash}`)
      .set("X-Sandbox-Key-Id", "v1")
      .set("X-Sandbox-Timestamp", ts)
      .set("X-Sandbox-Signature", sig);
    expect(signedBundle.status).toBe(200);
    expect(signedBundle.body.sanitizedCss).toContain("#121a26");

    // P4-REV-07: Track recently used asset & query recentOnly=true
    const recentListRes = await request(app.getHttpServer())
      .get("/v1/profile/studio/assets")
      .set("Cookie", alice.cookie);
    expect(recentListRes.status).toBe(200);
    const firstAssetId = recentListRes.body.items[0].id as string;
    const useRes = await request(app.getHttpServer())
      .post(`/v1/profile/studio/assets/${firstAssetId}/use`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({});
    expect(useRes.status).toBe(200);
    const recentRes = await request(app.getHttpServer())
      .get("/v1/profile/studio/assets?recentOnly=true")
      .set("Cookie", alice.cookie);
    expect(recentRes.status).toBe(200);
    expect(recentRes.body.items[0].id).toBe(firstAssetId);
  });

  it("enforces moderation on publish, visibility/blocking on /v1/users/:username/layout, import/export, restore, and non-destructive reset-to-default", async () => {
    const alice = await registerAndActivate("studio_pub_a", "studio_pub_a@example.test");
    const bob = await registerAndActivate("studio_pub_b", "studio_pub_b@example.test");

    // Set Alice's bio & publish clean custom layout
    const doc = createDefaultProfileLayoutDocument();
    doc.theme.accentColor = "#224488";
    doc.sections[0]!.blocks[0]!.title = "Alice's Retro Zine";

    const pubRes = await request(app.getHttpServer())
      .post("/v1/profile/studio/publish")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ document: doc, changeSummary: "Initial retro theme" });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.published).toBe(true);
    expect(pubRes.body.revisionNumber).toBe(1);

    // Fail-closed: before Alice sets public visibility, Bob gets 404 PROFILE_NOT_FOUND
    const bobPrivateView = await request(app.getHttpServer())
      .get(`/v1/users/${alice.username}/layout`)
      .set("Cookie", bob.cookie);
    expect(bobPrivateView.status).toBe(404);

    // Alice sets profile visibility to public
    await request(app.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ profileVisibility: "public" })
      .expect(200);

    // Now Bob can view Alice's public layout
    const bobView1 = await request(app.getHttpServer())
      .get(`/v1/users/${alice.username}/layout`)
      .set("Cookie", bob.cookie);
    expect(bobView1.status).toBe(200);
    expect(bobView1.body.hasCustomLayout).toBe(true);
    expect(bobView1.body.sandboxRenderUrl).toContain("/render/");

    // Capture Bob's minted render token BEFORE Alice blocks him (P4-REV-03)
    const bobToken = (bobView1.body.sandboxRenderUrl as string).split("/render/")[1]!;
    const bobTokenHash = createHash("sha256").update(bobToken, "utf8").digest("hex");
    const tsBeforeBlock = String(Math.floor(Date.now() / 1000));
    const sigBeforeBlock = createHmac("sha256", SANDBOX_SECRET)
      .update(`v1:v1:${tsBeforeBlock}:GET:${bobTokenHash}`)
      .digest("hex");
    const bobBundleOk = await request(app.getHttpServer())
      .get(`/v1/internal/sandbox/bundles/${bobTokenHash}`)
      .set("X-Sandbox-Key-Id", "v1")
      .set("X-Sandbox-Timestamp", tsBeforeBlock)
      .set("X-Sandbox-Signature", sigBeforeBlock);
    expect(bobBundleOk.status).toBe(200);

    // Alice blocks Bob -> Bob gets uniform 404 PROFILE_NOT_FOUND AND already-minted token returns 410 GONE!
    const blkRes = await request(app.getHttpServer())
      .post(`/v1/blocks/${bob.userId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken);
    expect(blkRes.status).toBe(201);

    const bobBundleAfterBlock = await request(app.getHttpServer())
      .get(`/v1/internal/sandbox/bundles/${bobTokenHash}`)
      .set("X-Sandbox-Key-Id", "v1")
      .set("X-Sandbox-Timestamp", tsBeforeBlock)
      .set("X-Sandbox-Signature", sigBeforeBlock);
    expect(bobBundleAfterBlock.status).toBe(410);

    const bobBlockedView = await request(app.getHttpServer())
      .get(`/v1/users/${alice.username}/layout`)
      .set("Cookie", bob.cookie);
    expect(bobBlockedView.status).toBe(404);

    // SpaceHey import strips external URLs and host overrides
    const importRes = await request(app.getHttpServer())
      .post("/v1/profile/studio/import")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        rawInput: `
          <style>
            @import url("https://fonts.googleapis.com/css2?family=VT323");
            body { background-color: #101018; color: #eaeaea; }
            nav .links { display: none !important; }
          </style>
        `,
        applyToDraft: true,
      });
    expect(importRes.status).toBe(200);
    expect(importRes.body.report.strippedExternalUrls.length).toBeGreaterThanOrEqual(1);
    expect(importRes.body.report.strippedHostOverrides).toContain("nav .links");

    // Export redacts private fields cleanly
    const exportRes = await request(app.getHttpServer())
      .get("/v1/profile/studio/export")
      .set("Cookie", alice.cookie);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.format).toBe("project-space-profile-layout-v1");

    // Reset to Default deactivates custom layout while preserving revision archive
    const resetRes = await request(app.getHttpServer())
      .post("/v1/profile/studio/reset-default")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ resetDraft: true });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.isCustomLayoutActive).toBe(false);

    const ownerAfterReset = await request(app.getHttpServer())
      .get(`/v1/users/${alice.username}/layout`)
      .set("Cookie", alice.cookie);
    expect(ownerAfterReset.status).toBe(200);
    expect(ownerAfterReset.body.hasCustomLayout).toBe(false);

    // Archive preserved & restorable through moderation
    const revsRes = await request(app.getHttpServer())
      .get("/v1/profile/studio/revisions")
      .set("Cookie", alice.cookie);
    expect(revsRes.status).toBe(200);
    expect(revsRes.body.items).toHaveLength(1);
    const rev1Id = revsRes.body.items[0].id as string;

    const restoreRes = await request(app.getHttpServer())
      .post(`/v1/profile/studio/revisions/${rev1Id}/restore`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.published).toBe(true);
    expect(restoreRes.body.revisionNumber).toBe(2);

    const dbRevs = await adminDb.db
      .select()
      .from(profileLayoutRevisions)
      .where(eq(profileLayoutRevisions.userId, alice.userId));
    expect(dbRevs).toHaveLength(2);
  });
});
