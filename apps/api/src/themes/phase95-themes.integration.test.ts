import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig } from "@retro-social/config";
import {
  globalThemeAssets,
  legalPolicies,
  roles,
  sessions,
  userRoles,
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
import {
  APPEARANCE_COOKIE_NAME,
  serializeAppearanceCookie,
  getDefaultAppearancePreferences,
} from "@retro-social/themes";
import { createConfiguredApiApp } from "../bootstrap.js";
import { AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase95-Global-Themes-Strong-Pass!2026";
const SANDBOX_SECRET = "phase95_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase95-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

describe("Phase 9.5 Global Theme Engine, Appearance Preferences, Asset Revocation & Admin RBAC", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let redis: Redis;

  beforeAll(async () => {
    const adminDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(adminDbUrl);
    const rolePassword = "local_dev_role_password_phase95";
    await provisionDatabaseRoles(adminDbUrl, { rolePassword });

    const apiDbUrl = buildRoleConnectionString(adminDbUrl, DATABASE_ROLES.apiRuntime, rolePassword);

    const config = loadServerConfig({
      NODE_ENV: "test",
      APP_ENV: "local",
      API_PORT: "0",
      DATABASE_URL: apiDbUrl,
      REDIS_URL,
      SESSION_SECRET: "phase95_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase95_test_rate_limit_key_secret_at_least_32_chars",
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "mfa-p95-v1",
      MFA_ENCRYPTION_KEYS: `mfa-p95-v1:${"bb".repeat(32)}`,
      MSG_KMS_PROVIDER: "local_key_ring",
      MSG_ACTIVE_KEY_VERSION: "msg-p95-v1",
      MSG_ENCRYPTION_KEYS: `msg-p95-v1:${"cc".repeat(32)}`,
      MSG_SEARCH_HMAC_SECRET: "phase95_test_msg_search_hmac_secret_at_least_32_chars",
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
    const cookie = extractSessionCookie(login.headers["set-cookie"]);
    return {
      userId,
      cookie,
      csrfToken: login.body.csrfToken as string,
    };
  }

  async function promoteToSuperAdmin(userId: string, withStepUp: boolean) {
    const [roleRow] = await adminDb.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, "super_admin"))
      .limit(1);
    expect(roleRow).toBeDefined();

    await adminDb.db
      .insert(userRoles)
      .values({ userId, roleId: roleRow!.id })
      .onConflictDoNothing();

    const now = new Date();
    await adminDb.pool.query(
      `INSERT INTO app.mfa_factors (user_id, method, label, secret_encrypted, key_version, verified_at, required, created_at, updated_at)
       VALUES ($1::uuid, 'totp', 'Test Staff TOTP', 'enc_dummy_ciphertext', 'local-v1', $2::timestamptz, true, $2::timestamptz, $2::timestamptz)
       ON CONFLICT DO NOTHING`,
      [userId, now.toISOString()],
    );
    await adminDb.db
      .update(sessions)
      .set({
        sessionPrivilegeTier: "staff",
        mfaVerifiedAt: now,
        lastStepUpAt: withStepUp ? now : null,
      })
      .where(eq(sessions.userId, userId));
  }

  it("serves all 12 official free themes, 49 environments, and ETag-validated manifests without exposing private vault paths", async () => {
    const catalog = await request(app.getHttpServer()).get("/v1/themes");
    expect(catalog.status).toBe(200);
    expect(catalog.body.themes).toHaveLength(12);
    expect(catalog.body.environments).toHaveLength(49);
    expect(catalog.body.themes.every((t: { isFree: boolean }) => t.isFree === true)).toBe(true);
    expect(JSON.stringify(catalog.body)).not.toContain("THEME_MASTER_VAULT_DIR");
    expect(JSON.stringify(catalog.body)).not.toContain("project-space-theme-vault");

    const manifestRes = await request(app.getHttpServer()).get("/v1/themes/cyberwave/manifest");
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.body.themeKey).toBe("cyberwave");
    expect(manifestRes.body.approvedForProduction).toBe(false);
    expect(manifestRes.headers["cache-control"]).toContain("must-revalidate");
    expect(manifestRes.headers.etag).toBeTruthy();

    const notModified = await request(app.getHttpServer())
      .get("/v1/themes/cyberwave/manifest")
      .set("If-None-Match", manifestRes.headers.etag as string);
    expect(notModified.status).toBe(304);
  });

  it("persists authenticated preferences, resolves guest vs account conflicts safely, and resets cleanly", async () => {
    const member = await createMember("themefan1", "themefan1@example.test");

    // Untouched account adopts valid guest cookie preference
    const guestPrefs = {
      ...getDefaultAppearancePreferences("aero-paradise"),
      environmentKey: "coral-reef",
      reducedMotionMode: "reduced" as const,
    };
    const guestCookieHeader = `${APPEARANCE_COOKIE_NAME}=${serializeAppearanceCookie(guestPrefs)}`;
    const adopted = await request(app.getHttpServer())
      .get("/v1/appearance/preferences")
      .set("Cookie", `${member.cookie}; ${guestCookieHeader}`);
    expect(adopted.status).toBe(200);
    expect(adopted.body.preferences.themeKey).toBe("aero-paradise");
    expect(adopted.body.resolution.winner).toBe("guest_adopted");

    // Explicit authenticated save overrides incompatible cross-theme combinations cleanly
    const saved = await request(app.getHttpServer())
      .put("/v1/appearance/preferences")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", member.cookie)
      .set("x-csrf-token", member.csrfToken)
      .send({
        themeKey: "sugar-exe",
        environmentKey: "cyber-orbital-station", // incompatible with sugar-exe
        soundEffectsEnabled: true,
        highContrastMode: "enhanced",
      });
    expect(saved.status).toBe(200);
    expect(saved.body.preferences.themeKey).toBe("sugar-exe");
    expect(saved.body.preferences.environmentKey).toBe("ichigo-exe");
    expect(saved.body.preferences.highContrastMode).toBe("enhanced");

    // Saved account wins over a different guest cookie
    const conflictCheck = await request(app.getHttpServer())
      .get("/v1/appearance/preferences")
      .set("Cookie", `${member.cookie}; ${guestCookieHeader}`);
    expect(conflictCheck.status).toBe(200);
    expect(conflictCheck.body.preferences.themeKey).toBe("sugar-exe");
    expect(conflictCheck.body.resolution.winner).toBe("account");
    expect(conflictCheck.body.resolution.hasConflict).toBe(true);

    // Reset returns to classic defaults
    const resetRes = await request(app.getHttpServer())
      .post("/v1/appearance/preferences/reset")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", member.cookie)
      .set("x-csrf-token", member.csrfToken);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.preferences.themeKey).toBe("classic");
    expect(resetRes.body.preferences.soundEffectsEnabled).toBe(false);
  });

  it("enforces RBAC & step-up MFA on /v1/admin/themes, protects classic baseline, falls back disabled themes while preserving a11y, and revokes assets with 410 Gone", async () => {
    const member = await createMember("regularuser95", "regular95@example.test");
    const staff = await createMember("themestaff95", "themestaff95@example.test");

    // Regular member blocked from admin overview
    const denied = await request(app.getHttpServer())
      .get("/v1/admin/themes/overview")
      .set("Cookie", member.cookie);
    expect(denied.status).toBe(403);

    // Staff WITHOUT step-up MFA can read overview but CANNOT mutate availability
    await promoteToSuperAdmin(staff.userId, false);
    const overviewOk = await request(app.getHttpServer())
      .get("/v1/admin/themes/overview")
      .set("Cookie", staff.cookie);
    expect(overviewOk.status).toBe(200);
    expect(overviewOk.body.themes).toHaveLength(12);
    expect(overviewOk.body.securityBoundaries.masterVaultPathsExposed).toBe(false);

    const noStepUp = await request(app.getHttpServer())
      .post("/v1/admin/themes/metro-pulse/availability")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", staff.cookie)
      .set("x-csrf-token", staff.csrfToken)
      .send({ availabilityStatus: "disabled", reason: "Testing step-up MFA requirement" });
    expect(noStepUp.status).toBe(403);

    // Promote staff session with fresh step-up MFA
    await promoteToSuperAdmin(staff.userId, true);

    // Classic baseline cannot be disabled
    const classicProtected = await request(app.getHttpServer())
      .post("/v1/admin/themes/classic/availability")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", staff.cookie)
      .set("x-csrf-token", staff.csrfToken)
      .send({ availabilityStatus: "disabled", reason: "Attempting illegal classic disable" });
    expect(classicProtected.status).toBe(400);

    // Disable metro-pulse and verify guest falls back to classic while preserving reduced motion & high contrast
    const disabledRes = await request(app.getHttpServer())
      .post("/v1/admin/themes/metro-pulse/availability")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", staff.cookie)
      .set("x-csrf-token", staff.csrfToken)
      .send({ availabilityStatus: "disabled", reason: "Temporary creative review hold" });
    expect(disabledRes.status).toBe(200);
    expect(disabledRes.body.purgeEvent.surrogateKeys).toContain("theme-manifest:metro-pulse");

    const metroGuest = {
      ...getDefaultAppearancePreferences("metro-pulse"),
      reducedMotionMode: "reduced" as const,
      highContrastMode: "enhanced" as const,
      textScale: "125" as const,
    };
    const fallbackRes = await request(app.getHttpServer())
      .get("/v1/appearance/preferences")
      .set("Cookie", `${APPEARANCE_COOKIE_NAME}=${serializeAppearanceCookie(metroGuest)}`);
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.preferences.themeKey).toBe("classic");
    expect(fallbackRes.body.resolution.fellBackToDefault).toBe(true);
    expect(fallbackRes.body.preferences.reducedMotionMode).toBe("reduced");
    expect(fallbackRes.body.preferences.highContrastMode).toBe("enhanced");
    expect(fallbackRes.body.preferences.textScale).toBe("125");

    // Seed a synthetic asset row and revoke it -> must disappear from manifest AND return 410 Gone + no-store
    await adminDb.db.insert(globalThemeAssets).values({
      assetKey: "cyberwave-test-emblem-001",
      themeKey: "cyberwave",
      environmentKey: "cyber-orbital-station",
      category: "icon",
      department: "global",
      slot: "badge_test",
      storageKey: "cyberwave/test.svg",
      mimeType: "image/svg+xml",
      sha256Hash: "a".repeat(64),
      byteLength: 120,
      width: 64,
      height: 64,
      altText: "Test orbital emblem",
      decorative: false,
      licenseSpdx: "LicenseRef-ProjectSpace-Original",
      provenanceJson: { summary: "Integration test asset" },
      productionLane: "lane_c_vector",
      countsAsDistinctOriginal: true,
      visualReviewStatus: "pending_owner_review",
      availabilityStatus: "active",
      cachePolicy: "revalidated_short",
    });

    const beforeRevokeManifest = await request(app.getHttpServer()).get(
      "/v1/themes/cyberwave/manifest",
    );
    expect(
      beforeRevokeManifest.body.assets.some(
        (a: { assetKey: string }) => a.assetKey === "cyberwave-test-emblem-001",
      ),
    ).toBe(true);

    const revokeRes = await request(app.getHttpServer())
      .post("/v1/admin/themes/assets/cyberwave-test-emblem-001/revoke")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", staff.cookie)
      .set("x-csrf-token", staff.csrfToken)
      .send({ reason: "Revocation verification test" });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.asset.availabilityStatus).toBe("revoked");

    const afterRevokeManifest = await request(app.getHttpServer()).get(
      "/v1/themes/cyberwave/manifest",
    );
    expect(
      afterRevokeManifest.body.assets.some(
        (a: { assetKey: string }) => a.assetKey === "cyberwave-test-emblem-001",
      ),
    ).toBe(false);
    expect(afterRevokeManifest.headers.etag).not.toBe(beforeRevokeManifest.headers.etag);

    const revokedAssetFile = await request(app.getHttpServer()).get(
      "/v1/themes/assets/cyberwave-test-emblem-001/file",
    );
    expect(revokedAssetFile.status).toBe(410);
    expect(revokedAssetFile.headers["cache-control"]).toContain("no-store");

    // Audit log recorded all actions
    const auditRes = await request(app.getHttpServer())
      .get("/v1/admin/themes/audit")
      .set("Cookie", staff.cookie);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.items.length).toBeGreaterThanOrEqual(2);
  });
});
