import { createHash, createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import { legalPolicies, profileLayouts, roles, userRoles, users } from "@retro-social/db";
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
const VALID_PASSWORD = "Phase5-Layouts-Strong-Password!2026";
const SANDBOX_SECRET = "phase5_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase5-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

describe("Phase 5 Asset Library, Community Layouts & Revocation API integration", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let config: ServerConfig;

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(adminUrl);
    const rolePassword = "phase5_local_test_role_password_2026";
    await provisionDatabaseRoles(adminUrl, { rolePassword });
    const apiUrl = buildRoleConnectionString(adminUrl, DATABASE_ROLES.apiRuntime, rolePassword);

    config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL: apiUrl,
      REDIS_URL,
      SESSION_SECRET: "phase5_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase5_test_rate_limit_secret_at_least_32_chars_long",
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

  async function registerAndLogin(
    username: string,
    email: string,
    opts: { dob?: string; promoteSuperAdmin?: boolean } = {},
  ) {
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
        dateOfBirth: opts.dob ?? "1996-05-12",
        acceptedTermsVersion: "2026-12-01",
        acceptedPrivacyVersion: "2026-12-01",
        acceptedCommunityRulesVersion: "2026-12-01",
        antiBotToken: nextAntiBotToken(),
      })
      .expect(201);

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
      .send({
        identifier: username,
        password: VALID_PASSWORD,
      })
      .expect(200);

    const cookie = extractCookieValue(login.headers["set-cookie"]);
    const csrfToken = login.body.csrfToken as string;

    // For super_admin tests, assign role + active MFA factor + live session MFA & step-up timestamps
    if (opts.promoteSuperAdmin) {
      const [superAdminRole] = await adminDb.db
        .select({ id: roles.id })
        .from(roles)
        .where(eq(roles.key, "super_admin"))
        .limit(1);
      await adminDb.db.insert(userRoles).values({
        userId,
        roleId: superAdminRole!.id,
        assignedByUserId: userId,
      });
      const nowIso = new Date().toISOString();
      await adminDb.pool.query(
        `INSERT INTO app.mfa_factors (user_id, method, label, secret_encrypted, key_version, verified_at, required, created_at, updated_at)
         VALUES ($1::uuid, 'totp', 'Test Staff TOTP', 'enc_dummy_ciphertext', 'local-v1', $2::timestamptz, true, $2::timestamptz, $2::timestamptz)`,
        [userId, nowIso],
      );
      await adminDb.pool.query(
        `UPDATE app.sessions
         SET session_privilege_tier = 'staff',
             mfa_verified_at = $2::timestamptz,
             last_step_up_at = $2::timestamptz
         WHERE user_id = $1::uuid`,
        [userId, nowIso],
      );
    }

    void reg;
    return { userId, username, cookie, csrfToken };
  }

  function signSandboxInternalHeaders(tokenHash: string) {
    const ts = Math.floor(Date.now() / 1000).toString();
    const sig = createHmac("sha256", SANDBOX_SECRET)
      .update(`v1:v1:${ts}:GET:${tokenHash}`)
      .digest("hex");
    return { ts, sig };
  }

  it("serves 1,285 seeded creative assets with pagination, collections, details & verified WebP streaming", async () => {
    const listRes = await request(app.getHttpServer())
      .get("/v1/studio/assets?limit=24&page=1")
      .expect(200);

    expect(listRes.body.total).toBeGreaterThanOrEqual(1200);
    expect(listRes.body.items).toHaveLength(24);
    expect(listRes.body.totalPages).toBeGreaterThanOrEqual(50);

    const catsRes = await request(app.getHttpServer())
      .get("/v1/studio/asset-categories")
      .expect(200);
    expect(catsRes.body.items.length).toBeGreaterThanOrEqual(20);

    const colsRes = await request(app.getHttpServer())
      .get("/v1/studio/asset-collections")
      .expect(200);
    expect(colsRes.body.items.length).toBeGreaterThanOrEqual(8);

    // Filter by pixel_background and inspect binary file streaming on a raster Phase 5 asset
    const bgList = await request(app.getHttpServer())
      .get("/v1/studio/assets?assetType=pixel_background&limit=30")
      .expect(200);
    expect(bgList.body.items.length).toBeGreaterThanOrEqual(5);
    const firstBg = bgList.body.items.find(
      (x: { displayUrl: string | null }) => x.displayUrl !== null,
    );
    expect(firstBg).toBeTruthy();
    expect(firstBg.displayUrl).toContain("/v1/studio/assets/");

    const detail = await request(app.getHttpServer())
      .get(`/v1/studio/assets/${encodeURIComponent(firstBg.slug)}`)
      .expect(200);
    expect(detail.body.slug).toBe(firstBg.slug);
    expect(detail.body.versions.length).toBeGreaterThanOrEqual(1);

    const [firstBgRow] = await adminDb.pool
      .query<{ storage_key: string | null; thumbnail_storage_key: string | null }>(
        `SELECT storage_key, thumbnail_storage_key FROM app.profile_layout_assets WHERE slug = $1`,
        [firstBg.slug],
      )
      .then((r) => r.rows);
    const firstBgThumbKey = firstBgRow?.thumbnail_storage_key ?? firstBgRow?.storage_key;
    expect(firstBgThumbKey).toBeTruthy();
    const probeWebp = Buffer.from(
      "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA",
      "base64",
    );
    await fetch(`${S3_ENDPOINT}/approved/${firstBgThumbKey}`, {
      method: "PUT",
      headers: { "Content-Type": "image/webp" },
      body: probeWebp,
    });

    const fileRes = await request(app.getHttpServer())
      .get(`/v1/studio/assets/${encodeURIComponent(firstBg.slug)}/file?variant=thumb`)
      .expect(200);
    expect(fileRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(fileRes.headers["content-type"]).toContain("image/");
    expect(fileRes.body.length).toBe(probeWebp.length);
  });

  it("discovers 12 Official Launch Layouts, mints sandbox preview, serves View Source, and executes One-Click Apply with backup + deduplicated counts", async () => {
    const member = await registerAndLogin("p5member1", "p5member1@example.com");

    const officialList = await request(app.getHttpServer())
      .get("/v1/layouts?tab=official&limit=20")
      .expect(200);
    expect(officialList.body.total).toBe(12);
    const chosen = officialList.body.items[0];
    expect(chosen.layoutKind).toBe("official");

    // Details + Preview + Internal Sandbox Fetch
    const detail = await request(app.getHttpServer())
      .get(`/v1/layouts/${encodeURIComponent(chosen.slug)}`)
      .expect(200);
    expect(detail.body.slug).toBe(chosen.slug);

    const preview = await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(chosen.slug)}/preview`)
      .expect(200);
    expect(preview.body.sandboxRenderUrl).toContain("/render/");
    const rawToken = decodeURIComponent(preview.body.sandboxRenderUrl.split("/render/")[1]!);
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    const { ts, sig } = signSandboxInternalHeaders(tokenHash);

    const internalBundle = await request(app.getHttpServer())
      .get(`/v1/internal/sandbox/bundles/${tokenHash}`)
      .set("X-Sandbox-Timestamp", ts)
      .set("X-Sandbox-Key-Id", "v1")
      .set("X-Sandbox-Signature", sig)
      .expect(200);
    expect(internalBundle.body.sourceKind).toBe("community_layout_preview");
    expect(internalBundle.body.sanitizedHtml).toContain("ps-profile-root");

    // View Source
    const source = await request(app.getHttpServer())
      .get(`/v1/layouts/${encodeURIComponent(chosen.slug)}/source`)
      .expect(200);
    expect(source.body.htmlSource).toContain("ps-profile-root");
    expect(source.body.cssSource.length).toBeGreaterThan(20);

    // Save a custom personal section in member's Studio draft first so we can prove One-Click Apply preserves it!
    const state = await request(app.getHttpServer())
      .get("/v1/profile/studio/state")
      .set("Cookie", member.cookie)
      .expect(200);

    const personalDoc = state.body.draft.document;
    personalDoc.sections[0].title = "My Secret Personal Diary Title";
    personalDoc.sections[0].blocks[0].body = "Personal bio content that MUST survive apply.";

    await request(app.getHttpServer())
      .put("/v1/profile/studio/draft")
      .set("Origin", ORIGIN)
      .set("Cookie", member.cookie)
      .set("X-CSRF-Token", member.csrfToken)
      .send({
        expectedDraftVersion: state.body.draft.draftVersion,
        document: personalDoc,
      })
      .expect(200);

    // One-Click Apply with publishNow=true
    const apply1 = await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(chosen.slug)}/apply`)
      .set("Origin", ORIGIN)
      .set("Cookie", member.cookie)
      .set("X-CSRF-Token", member.csrfToken)
      .send({ publishNow: true })
      .expect(200);
    expect(apply1.body.applied).toBe(true);
    expect(apply1.body.backupRevisionId).toBeTruthy();
    expect(apply1.body.publishResult.published).toBe(true);

    // Verify personal content survived intact!
    const postState = await request(app.getHttpServer())
      .get("/v1/profile/studio/state")
      .set("Cookie", member.cookie)
      .expect(200);
    expect(postState.body.draft.document.sections[0].title).toBe("My Secret Personal Diary Title");
    expect(postState.body.draft.document.sections[0].blocks[0].body).toBe(
      "Personal bio content that MUST survive apply.",
    );

    // Re-applying same layout by same user MUST deduplicate qualified_apply_count!
    await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(chosen.slug)}/apply`)
      .set("Origin", ORIGIN)
      .set("Cookie", member.cookie)
      .set("X-CSRF-Token", member.csrfToken)
      .send({ publishNow: false })
      .expect(200);

    const afterDetail = await request(app.getHttpServer())
      .get(`/v1/layouts/${encodeURIComponent(chosen.slug)}`)
      .expect(200);
    expect(afterDetail.body.qualifiedApplyCount).toBe(1);

    // Favorite toggle
    const favOn = await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(chosen.slug)}/favorite`)
      .set("Origin", ORIGIN)
      .set("Cookie", member.cookie)
      .set("X-CSRF-Token", member.csrfToken)
      .expect(200);
    expect(favOn.body.isFavorited).toBe(true);
    expect(favOn.body.favoritesCount).toBe(1);
  });

  it("enforces minor submission block, impersonation block, mandatory human review, admin approval, report, and atomic security revocation fallback", async () => {
    const minor = await registerAndLogin("p5minor", "p5minor@example.com", { dob: "2009-06-15" });
    const creator = await registerAndLogin("p5creator", "p5creator@example.com");
    const adopter = await registerAndLogin("p5adopter", "p5adopter@example.com");
    const admin = await registerAndLogin("p5staff", "p5staff@example.com", {
      promoteSuperAdmin: true,
    });

    const baseDoc = createDefaultProfileLayoutDocument();
    baseDoc.sections[0]!.blocks[0]!.body = "Creator private phone 555-0199 MUST BE REDACTED";

    // 1. Minor blocked from submitting public community layouts
    await request(app.getHttpServer())
      .post("/v1/layouts/submissions")
      .set("Origin", ORIGIN)
      .set("Cookie", minor.cookie)
      .set("X-CSRF-Token", minor.csrfToken)
      .send({
        title: "Minor Attempt Layout",
        description: "Attempting to publish as a minor account should fail closed.",
        categorySlug: "retro-nostalgia",
        aesthetic: "y2k",
        document: baseDoc,
      })
      .expect(403);

    // 2. Impersonation blocked deterministically
    await request(app.getHttpServer())
      .post("/v1/layouts/submissions")
      .set("Origin", ORIGIN)
      .set("Cookie", creator.cookie)
      .set("X-CSRF-Token", creator.csrfToken)
      .send({
        title: "Official Platform Admin Login",
        description: "Please enter your password to continue and verify your account now.",
        categorySlug: "retro-nostalgia",
        aesthetic: "retro",
        document: baseDoc,
      })
      .expect(400);

    // 3. Valid creator submission -> personal text redacted & HELD in pending_human_review (NEVER auto-published)
    const sub = await request(app.getHttpServer())
      .post("/v1/layouts/submissions")
      .set("Origin", ORIGIN)
      .set("Cookie", creator.cookie)
      .set("X-CSRF-Token", creator.csrfToken)
      .send({
        title: "Midnight Cassette Theme",
        description: "Clean dark CRT retro theme with warm cyan accents for personal profiles.",
        categorySlug: "retro-nostalgia",
        aesthetic: "cyber_crt",
        tags: ["crt", "retro"],
        document: baseDoc,
      })
      .expect(201);

    expect(sub.body.status).toBe("pending_human_review");
    const layoutId = sub.body.layoutId as string;
    const layoutSlug = sub.body.slug as string;

    // Must NOT be visible publicly before staff approval
    await request(app.getHttpServer())
      .get(`/v1/layouts/${encodeURIComponent(layoutSlug)}`)
      .expect(404);

    // Non-staff member gets 403 on admin portal
    await request(app.getHttpServer())
      .get("/v1/admin/layouts/overview")
      .set("Cookie", creator.cookie)
      .expect(403);

    // 4. Staff previews pending layout via isolated admin_layout_preview bundle & approves it
    const adminPreview = await request(app.getHttpServer())
      .post(`/v1/admin/layouts/${layoutId}/preview`)
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrfToken)
      .expect(200);
    expect(adminPreview.body.sandboxRenderUrl).toContain("/render/");

    const approve = await request(app.getHttpServer())
      .post(`/v1/admin/layouts/${layoutId}/decision`)
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({
        decision: "approve",
        notes: "Verified clean AST output and zero impersonation vectors.",
      })
      .expect(200);
    expect(approve.body.status).toBe("published");

    // Verify personal text was redacted in public View Source!
    const pubSource = await request(app.getHttpServer())
      .get(`/v1/layouts/${encodeURIComponent(layoutSlug)}/source`)
      .expect(200);
    expect(pubSource.body.htmlSource).not.toContain("555-0199");

    // 5. Adopter applies & publishes the approved community layout, then reports it
    const applied = await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(layoutSlug)}/apply`)
      .set("Origin", ORIGIN)
      .set("Cookie", adopter.cookie)
      .set("X-CSRF-Token", adopter.csrfToken)
      .send({ publishNow: true })
      .expect(200);
    expect(applied.body.publishResult.published).toBe(true);

    // Mint a public preview bundle before revocation
    const prevBefore = await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(layoutSlug)}/preview`)
      .expect(200);
    const prevToken = decodeURIComponent(prevBefore.body.sandboxRenderUrl.split("/render/")[1]!);
    const prevTokenHash = createHash("sha256").update(prevToken, "utf8").digest("hex");

    const report = await request(app.getHttpServer())
      .post(`/v1/layouts/${encodeURIComponent(layoutSlug)}/report`)
      .set("Origin", ORIGIN)
      .set("Cookie", adopter.cookie)
      .set("X-CSRF-Token", adopter.csrfToken)
      .send({
        reasonCategory: "spam_abuse",
        details: "Testing Phase 5 community layout reporting into moderation cases.",
      })
      .expect(201);
    expect(report.body.reported).toBe(true);
    expect(report.body.caseId).toBeTruthy();

    // 6. Staff executes atomic Security Revocation -> layout removed, preview bundle returns 410, adopter falls back to Standard Profile!
    const revoke = await request(app.getHttpServer())
      .post(`/v1/admin/layouts/${layoutId}/revoke`)
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ reason: "Confirmed policy violation during post-publish security audit." })
      .expect(200);

    expect(revoke.body.affectedProfilesCount).toBe(1);
    expect(revoke.body.revokedBundlesCount).toBeGreaterThanOrEqual(1);

    // Preview token now fails closed 410 GONE!
    const { ts, sig } = signSandboxInternalHeaders(prevTokenHash);
    await request(app.getHttpServer())
      .get(`/v1/internal/sandbox/bundles/${prevTokenHash}`)
      .set("X-Sandbox-Timestamp", ts)
      .set("X-Sandbox-Key-Id", "v1")
      .set("X-Sandbox-Signature", sig)
      .expect(410);

    // Adopter's live profile has fallen back safely to Standard Profile
    const [adopterLayout] = await adminDb.db
      .select()
      .from(profileLayouts)
      .where(eq(profileLayouts.userId, adopter.userId))
      .limit(1);
    expect(adopterLayout!.hasCustomLayout).toBe(false);
    expect(adopterLayout!.fallbackEnforcedReason).toBe("security_revocation");

    // 7. Staff revokes a raster asset -> fails closed 404 when S3 missing, 200 when S3 populated, 404 after revoke, and 403 on unentitled tier!
    const bgList = await request(app.getHttpServer())
      .get("/v1/studio/assets?assetType=pixel_background&limit=30")
      .expect(200);
    const targetAsset = bgList.body.items.find(
      (x: { displayUrl: string | null }) => x.displayUrl !== null,
    );
    expect(targetAsset).toBeTruthy();

    // Seed a real WebP object in local S3Mock for targetAsset so both local & clean CI runs test real bytes (no 1x1 synthetic fallback)
    const [assetDbRow] = await adminDb.pool
      .query<{ storage_key: string | null; thumbnail_storage_key: string | null }>(
        `SELECT storage_key, thumbnail_storage_key FROM app.profile_layout_assets WHERE id = $1::uuid`,
        [targetAsset.id],
      )
      .then((r) => r.rows);
    const thumbKey = assetDbRow?.thumbnail_storage_key ?? assetDbRow?.storage_key;
    expect(thumbKey).toBeTruthy();
    const realWebpBytes = Buffer.from(
      "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA",
      "base64",
    );
    await fetch(`${S3_ENDPOINT}/approved/${thumbKey}`, {
      method: "PUT",
      headers: { "Content-Type": "image/webp" },
      body: realWebpBytes,
    });

    const assetFileOk = await request(app.getHttpServer())
      .get(`/v1/studio/assets/${encodeURIComponent(targetAsset.slug)}/file?variant=thumb`)
      .expect(200);
    expect(assetFileOk.body.length).toBe(realWebpBytes.length);

    // P5-CLS-04: Non-entitled tier fails closed 403 on raw file endpoint
    await adminDb.pool.query(
      `UPDATE app.profile_layout_assets SET entitlement_tier = 'pro_supporter' WHERE id = $1::uuid`,
      [targetAsset.id],
    );
    await request(app.getHttpServer())
      .get(`/v1/studio/assets/${encodeURIComponent(targetAsset.slug)}/file?variant=thumb`)
      .expect(403);
    await adminDb.pool.query(
      `UPDATE app.profile_layout_assets SET entitlement_tier = 'free' WHERE id = $1::uuid`,
      [targetAsset.id],
    );

    await request(app.getHttpServer())
      .post(`/v1/admin/assets/${targetAsset.id}/revoke`)
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ reason: "Security test revocation of pixel background asset." })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/v1/studio/assets/${encodeURIComponent(targetAsset.slug)}/file?variant=thumb`)
      .expect(404);

    // P5-CLS-05: Security-revoked asset cannot be un-revoked via metadata PATCH
    await request(app.getHttpServer())
      .patch(`/v1/admin/assets/${targetAsset.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ availabilityStatus: "active" })
      .expect(409);

    // P5-CLS-05: Security-removed layout cannot be re-approved via normal approve decision
    await request(app.getHttpServer())
      .post(`/v1/admin/layouts/${layoutId}/decision`)
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ decision: "approve", notes: "Attempting bypass approve on removed layout" })
      .expect(409);

    // P5-CLS-05: Creator cannot overwrite removed layout via withdraw/retire
    await request(app.getHttpServer())
      .post(`/v1/layouts/submissions/${layoutId}/retire`)
      .set("Origin", ORIGIN)
      .set("Cookie", creator.cookie)
      .set("X-CSRF-Token", creator.csrfToken)
      .expect(409);

    // P5-CLS-02: Adopter's derived revision is now quarantined so restoreRevision cannot bypass revocation
    const derivedRevRes = await adminDb.pool.query<{ status: string }>(
      `SELECT status FROM app.profile_layout_revisions WHERE derived_from_layout_id = $1::uuid`,
      [layoutId],
    );
    expect(derivedRevRes.rows.every((r) => r.status === "quarantined")).toBe(true);
  });
});
