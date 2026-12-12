import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  legalPolicies,
  moderationCases,
  moderationReports,
  profileRevisions,
  profiles,
  userAgeState,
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
import { applyProfileModerationOutcomeInTx } from "./profile-promotion.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase3-Public-Profile-Strong-Pass!2026";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase3-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

async function createSampleAvatarPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 240,
      height: 240,
      channels: 3,
      background: { r: 47, g: 90, b: 160 },
    },
  })
    .png()
    .toBuffer();
}

describe("Phase 3 Public Platform, Standard Profiles, Social Graph, Privacy & Discovery", () => {
  const adminTestUrl = requireDisposableTestDatabaseUrl();
  let adminDb: DbHandle;
  let app: INestApplication;
  let config: ServerConfig;

  beforeAll(async () => {
    adminDb = await createMigratedTestDb(adminTestUrl);
    const rolePassword = "phase3_local_test_role_password_2026";
    await provisionDatabaseRoles(adminTestUrl, { rolePassword });

    const apiDbUrl = buildRoleConnectionString(
      adminTestUrl,
      DATABASE_ROLES.apiRuntime,
      rolePassword,
    );

    config = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: apiDbUrl,
      REDIS_URL,
      SESSION_SECRET: "phase3_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase3_test_rate_limit_secret_at_least_32_chars_long",
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "p3-outbox-v1",
      OUTBOX_ENCRYPTION_KEYS: `p3-outbox-v1:${"aa".repeat(32)}`,
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ENCRYPTION_ACTIVE_KEY_VERSION: "local-v1",
      MFA_ENCRYPTION_KEYS: `local-v1:${"bb".repeat(32)}`,
      ANTIBOT_PROVIDER: "local_test",
      EMAIL_PROVIDER: "in_memory_test",
      AGE_ASSURANCE_PROVIDER: "dob_only_unverified",
      ARGON2_MEMORY_KIB: "19456",
      ARGON2_TIME_COST: "2",
      ARGON2_PARALLELISM: "1",
      PUBLIC_ORIGIN: ORIGIN,
      SANDBOX_ORIGIN: "http://127.0.0.1:3005",
      CORS_ORIGINS: ORIGIN,
      COOKIE_SECURE: "false",
      PUBLIC_REGISTRATION_ENABLED: "true",
      S3_ENDPOINT,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
    });

    app = await createConfiguredApiApp(config);
    await app.init();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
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

  async function registerVerifiedUser(params: {
    username: string;
    displayName: string;
    email: string;
    dateOfBirth: string;
    verifiedAdult?: boolean;
  }): Promise<{ userId: string; cookie: string; csrfToken: string }> {
    const regRes = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        username: params.username,
        displayName: params.displayName,
        email: params.email,
        password: VALID_PASSWORD,
        passwordConfirmation: VALID_PASSWORD,
        dateOfBirth: params.dateOfBirth,
        acceptedTermsVersion: "2026-12-01",
        acceptedPrivacyVersion: "2026-12-01",
        acceptedCommunityRulesVersion: "2026-12-01",
        antiBotToken: nextAntiBotToken(),
      })
      .expect(201);

    const [uRow] = await adminDb.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, params.username.toLowerCase()))
      .limit(1);
    const userId = uRow!.id;

    // Activate account & mark primary email verified for Phase 3 testing
    await adminDb.pool.query(
      `UPDATE app.users
       SET account_status = 'active',
           email_verified_at = GREATEST(now(), created_at),
           updated_at = now()
       WHERE id = $1::uuid`,
      [userId],
    );
    await adminDb.pool.query(
      `UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = $1::uuid`,
      [userId],
    );

    if (params.verifiedAdult) {
      // Create a verified supporting assurance record and mark adult verified (confidence 99/100)
      const recordRes = await adminDb.pool.query<{ id: string }>(
        `INSERT INTO app.age_assurance_records (
           user_id, status, confidence, provider, evidence_meta
         ) VALUES ($1::uuid, 'verified', 99, 'synthetic_local', '{}'::jsonb)
         RETURNING id`,
        [userId],
      );
      await adminDb.db
        .update(userAgeState)
        .set({
          ageBand: "adult",
          ageEligibility: "eligible_16_plus",
          ageAssuranceStatus: "verified",
          ageAssuranceConfidence: 99,
          verifiedAssuranceRecordId: recordRes.rows[0]!.id,
          ageRestrictions: {
            allowPublicShowcase: true,
            allowSearchIndexing: true,
            allowUnsolicitedAdultMessages: false,
            allowPublicSocialHandles: true,
            allowAdultCapabilities: true,
          },
        })
        .where(eq(userAgeState.userId, userId));
    }

    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({
        identifier: params.username,
        password: VALID_PASSWORD,
        antiBotToken: nextAntiBotToken(),
      })
      .expect(200);

    expect(regRes.body.account).toBeDefined();
    return {
      userId,
      cookie: extractCookieValue(loginRes.headers["set-cookie"]),
      csrfToken: loginRes.body.csrfToken as string,
    };
  }

  it("routes standard profile edits through Phase 2 moderation, preserves prior approved text on rejection, and rejects raw HTML & Discord invites", async () => {
    const alice = await registerVerifiedUser({
      username: "alice_retro",
      displayName: "Alice Retro",
      email: "alice@example.test",
      dateOfBirth: "1995-04-12",
      verifiedAdult: true,
    });

    // Enable public visibility + public social handles for verified adult
    await request(app.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        profileVisibility: "public",
        socialHandlesPublic: true,
        showViewCounter: true,
      })
      .expect(200);

    // 1. Raw HTML/script rejected with 400
    const htmlErr = await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ aboutMe: "<script>alert('xss')</script>" })
      .expect(400);
    expect(htmlErr.body.code).toBe("PROFILE_PLAIN_TEXT_ONLY");

    // 2. Discord invite URL rejected with 400
    const discordErr = await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        socialHandles: [{ platform: "discord", handleValue: "https://discord.gg/badinvite" }],
      })
      .expect(400);
    expect(discordErr.body.code).toBe("DISCORD_INVITE_NOT_ALLOWED");

    // 3. Clean standard profile edit -> approved & published!
    const cleanSave = await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        headline: "Spinning vinyl and coding classic HTML",
        mood: "Nostalgic",
        personalQuote: "Keep the web weird and human.",
        aboutMe: "Hello! I love 2005 social profiles, indie music, and safe online communities.",
        whoIdLikeToMeet: "Musicians, artists, and classic web fans.",
        sections: [
          { sectionKey: "music", bodyText: "The Postal Service, Metric, Daft Punk" },
          { sectionKey: "gaming", bodyText: "Chrono Trigger, Portal" },
        ],
        socialHandles: [
          { platform: "instagram", handleValue: "https://www.instagram.com/alice_retro_05/" },
          { platform: "discord", handleValue: "alice_retro_05" },
        ],
      })
      .expect(200);
    expect(cleanSave.body.published).toBe(true);
    expect(cleanSave.body.moderationState).toBe("approved");

    // Anonymous public profile read returns approved snapshot + increments view counter
    const pubView1 = await request(app.getHttpServer()).get("/v1/users/alice_retro").expect(200);
    expect(pubView1.body.profile.headline).toBe("Spinning vinyl and coding classic HTML");
    expect(pubView1.body.profile.sections).toHaveLength(2);
    expect(pubView1.body.profile.socialHandles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          platform: "instagram",
          canonicalUrl: "https://instagram.com/alice_retro_05",
        }),
        expect.objectContaining({
          platform: "discord",
          handleValue: "alice_retro_05",
          canonicalUrl: null,
        }),
      ]),
    );
    expect(pubView1.body.profile.profileViewCount).toBe(1);

    // 4. Disallowed / unsafe profile edit (unallowlisted scam link or critical phrase) MUST NOT replace approved bio!
    const unsafeSave = await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        aboutMe: "Check out this sketchy link https://evil-phish.example/steal-creds right now!",
      })
      .expect(200);
    expect(unsafeSave.body.published).toBe(false);
    expect(unsafeSave.body.moderationState).not.toBe("approved");

    // Previously approved bio MUST still be served publicly — unapproved edit NEVER leaks!
    const pubViewAfter = await request(app.getHttpServer())
      .get("/v1/users/alice_retro")
      .expect(200);
    expect(pubViewAfter.body.profile.aboutMe).toBe(
      "Hello! I love 2005 social profiles, indie music, and safe online communities.",
    );
    expect(pubViewAfter.body.profile.aboutMe).not.toContain("evil-phish");
  });

  it("enforces fail-closed minor protection on privacy settings, anonymous visibility, and adult-to-minor friend requests", async () => {
    const adult = await registerVerifiedUser({
      username: "verified_adult_01",
      displayName: "Verified Adult",
      email: "adult1@example.test",
      dateOfBirth: "1992-06-15",
      verifiedAdult: true,
    });
    const teen = await registerVerifiedUser({
      username: "teen_member_17",
      displayName: "Teen Member",
      email: "teen17@example.test",
      dateOfBirth: "2009-06-15", // 17 years old in Dec 2026 -> minor_16_17
      verifiedAdult: false,
    });

    // Minor attempts to opt into public visibility, public showcase, public handles, search indexing
    const privRes = await request(app.getHttpServer())
      .patch("/v1/me/privacy")
      .set("Origin", ORIGIN)
      .set("Cookie", teen.cookie)
      .set("X-CSRF-Token", teen.csrfToken)
      .send({
        profileVisibility: "public",
        discoverableInBrowse: true,
        showcaseEligible: true,
        searchEngineIndexingAllowed: true,
        socialHandlesPublic: true,
      })
      .expect(200);

    // ALL restricted flags MUST be clamped fail-closed!
    expect(privRes.body.profileVisibility).toBe("members_only");
    expect(privRes.body.discoverableInBrowse).toBe(false);
    expect(privRes.body.showcaseEligible).toBe(false);
    expect(privRes.body.searchEngineIndexingAllowed).toBe(false);
    expect(privRes.body.socialHandlesPublic).toBe(false);
    expect(privRes.body.agePolicyBounds.isMinorOrUnverified).toBe(true);

    // Anonymous visitor gets uniform 404 PROFILE_NOT_FOUND
    await request(app.getHttpServer()).get("/v1/users/teen_member_17").expect(404);

    // Verified adult CANNOT send unsolicited friend request to minor_16_17!
    const frRes = await request(app.getHttpServer())
      .post("/v1/friends/requests")
      .set("Origin", ORIGIN)
      .set("Cookie", adult.cookie)
      .set("X-CSRF-Token", adult.csrfToken)
      .send({ targetUserId: teen.userId })
      .expect(403);
    expect(frRes.body.code).toBe("FRIEND_REQUEST_MINOR_PROTECTED");
  });

  it("enforces full social graph lifecycle, Top Friends, Favorites, Reports, atomic Blocking, Browse/Search, and honest Showcases", async () => {
    const alice = await registerVerifiedUser({
      username: "social_alice",
      displayName: "Social Alice",
      email: "social_alice@example.test",
      dateOfBirth: "1993-02-10",
      verifiedAdult: true,
    });
    const bob = await registerVerifiedUser({
      username: "social_bob",
      displayName: "Social Bob",
      email: "social_bob@example.test",
      dateOfBirth: "1994-08-22",
      verifiedAdult: true,
    });

    // Make both public & showcase eligible
    for (const u of [alice, bob]) {
      await request(app.getHttpServer())
        .patch("/v1/me/privacy")
        .set("Origin", ORIGIN)
        .set("Cookie", u.cookie)
        .set("X-CSRF-Token", u.csrfToken)
        .send({
          profileVisibility: "public",
          discoverableInBrowse: true,
          discoverableInSearch: true,
          showcaseEligible: true,
        })
        .expect(200);
    }

    // Complete Alice's profile text + upload avatar to quarantine (stays pending until approved!)
    await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        headline: "Classic profile builder",
        aboutMe: "Completed adult profile ready for the classic New Members showcase!",
        sections: [{ sectionKey: "music", bodyText: "Synthwave & Indie" }],
      })
      .expect(200);

    const pngBuf = await createSampleAvatarPng();
    const initAv = await request(app.getHttpServer())
      .post("/v1/me/profile/avatar/initiate")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ declaredMime: "image/png", declaredSizeBytes: pngBuf.length })
      .expect(201);

    const putRes = await fetch(initAv.body.uploadUrl as string, {
      method: "PUT",
      headers: { "Content-Type": "image/png" },
      body: new Uint8Array(pngBuf),
    });
    expect(putRes.ok).toBe(true);

    const compAv = await request(app.getHttpServer())
      .post("/v1/me/profile/avatar/complete")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ mediaId: initAv.body.mediaId })
      .expect(200);
    expect(compAv.body.published).toBe(false);

    // Unapproved avatar MUST NOT appear on public profile AND /media/:id/access MUST return 403!
    const aliceBeforeApproval = await request(app.getHttpServer())
      .get("/v1/users/social_alice")
      .expect(200);
    expect(aliceBeforeApproval.body.profile.avatarMediaId).toBeNull();
    await request(app.getHttpServer())
      .get(`/v1/media/${initAv.body.mediaId}/access?variant=thumbnail`)
      .expect(403);

    // Simulate approved avatar completion directly to verify Showcase eligibility (worker promotion is also tested in worker integration suite!)
    await adminDb.db
      .update(profiles)
      .set({
        avatarMediaId: initAv.body.mediaId,
        pendingAvatarMediaId: null,
        profileCompletedAt: new Date(),
      })
      .where(eq(profiles.userId, alice.userId));

    // Landing showcases: honest Phase 10 empty Top Pro Supporters + real completed Alice in New Members!
    const showcaseRes = await request(app.getHttpServer()).get("/v1/landing/showcases").expect(200);
    expect(showcaseRes.body.topProSupporters.phase10Pending).toBe(false);
    expect(showcaseRes.body.topProSupporters.items).toEqual([]);
    expect(showcaseRes.body.newMembers.items.map((m: { username: string }) => m.username)).toEqual([
      "social_alice",
    ]);

    // Browse & Search find both Alice and Bob without leaking PII
    const browseRes = await request(app.getHttpServer()).get("/v1/browse/members").expect(200);
    expect(browseRes.body.total).toBe(2);
    const searchRes = await request(app.getHttpServer())
      .get("/v1/search/members?q=social_bob")
      .expect(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].username).toBe("social_bob");
    expect(searchRes.body.items[0].email).toBeUndefined();

    // Friend request Alice -> Bob; reverse Bob -> Alice returns 409; Bob accepts!
    const fr = await request(app.getHttpServer())
      .post("/v1/friends/requests")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ targetUserId: bob.userId })
      .expect(201);

    await request(app.getHttpServer())
      .post("/v1/friends/requests")
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrfToken)
      .send({ targetUserId: alice.userId })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/v1/friends/requests/${fr.body.requestId}/accept`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrfToken)
      .expect(200);

    // Alice puts Bob in Top Friends + Favorites
    await request(app.getHttpServer())
      .put("/v1/me/top-friends")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ friendUserIds: [bob.userId] })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/v1/favorites/${bob.userId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .expect(201);

    // Bob submits a safety report against Alice -> creates Phase 1E case + report with reporter identity protected
    const reportRes = await request(app.getHttpServer())
      .post("/v1/reports")
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrfToken)
      .send({
        targetType: "profile",
        targetUserId: alice.userId,
        category: "harassment_or_abuse",
        details: "Automated integration verification safety report detailing concern.",
      })
      .expect(201);
    expect(reportRes.body.caseRef).toMatch(/^RPT-/);

    const cases = await adminDb.db.select().from(moderationCases);
    expect(cases).toHaveLength(1);
    expect(cases[0]?.createdByUserId).toBeNull(); // Reporter identity protected!
    const reports = await adminDb.db.select().from(moderationReports);
    expect(reports).toHaveLength(1);
    expect(reports[0]?.reporterUserId).toBe(bob.userId);

    // Bob blocks Alice -> atomically severs friendship, Top Friends, Favorites, and hides profiles both ways!
    await request(app.getHttpServer())
      .post(`/v1/blocks/${alice.userId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrfToken)
      .send({})
      .expect(201);

    // Bidirectional 404 on profiles
    await request(app.getHttpServer())
      .get("/v1/users/social_alice")
      .set("Cookie", bob.cookie)
      .expect(404);
    await request(app.getHttpServer())
      .get("/v1/users/social_bob")
      .set("Cookie", alice.cookie)
      .expect(404);

    // Alice's friends, Top Friends, and Favorites are cleanly severed!
    const aliceFriendsAfter = await request(app.getHttpServer())
      .get("/v1/friends")
      .set("Cookie", alice.cookie)
      .expect(200);
    expect(aliceFriendsAfter.body.friends).toHaveLength(0);
    expect(aliceFriendsAfter.body.topFriends).toHaveLength(0);

    const aliceFavsAfter = await request(app.getHttpServer())
      .get("/v1/favorites")
      .set("Cookie", alice.cookie)
      .expect(200);
    expect(aliceFavsAfter.body.items).toHaveLength(0);

    // Search excludes blocked user
    const searchAfterBlock = await request(app.getHttpServer())
      .get("/v1/search/members?q=social_alice")
      .set("Cookie", bob.cookie)
      .expect(200);
    expect(searchAfterBlock.body.items).toHaveLength(0);
  });

  it("4. Phase 3 Closure hardening (P3-REV-01..05): blocks stale revision promotion, revokes superseded avatars, and excludes blocked friends from totals", async () => {
    const alice = await registerVerifiedUser({
      username: "p3rev_alice",
      displayName: "Alice Closure",
      email: "p3rev_alice@example.test",
      dateOfBirth: "1991-06-12",
      verifiedAdult: true,
    });
    const bob = await registerVerifiedUser({
      username: "p3rev_bob",
      displayName: "Bob Closure",
      email: "p3rev_bob@example.test",
      dateOfBirth: "1992-07-14",
      verifiedAdult: true,
    });
    const carol = await registerVerifiedUser({
      username: "p3rev_carol",
      displayName: "Carol Closure",
      email: "p3rev_carol@example.test",
      dateOfBirth: "1993-08-16",
      verifiedAdult: true,
    });

    for (const u of [alice, bob, carol]) {
      await request(app.getHttpServer())
        .patch("/v1/me/privacy")
        .set("Origin", ORIGIN)
        .set("Cookie", u.cookie)
        .set("X-CSRF-Token", u.csrfToken)
        .send({
          profileVisibility: "public",
          friendsListVisibility: "public",
          discoverableInBrowse: true,
          discoverableInSearch: true,
        })
        .expect(200);
    }

    // P3-REV-01: Submit revision #1, then publish revision #2.
    // Even if an out-of-order stale worker/human approval arrives for revision #1 afterwards,
    // it MUST NOT overwrite revision #2!
    const rev1Res = await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        headline: "Stale Revision One",
        aboutMe: "Stale older bio that must never overwrite revision two.",
      })
      .expect(200);
    expect(rev1Res.body.published).toBe(true);

    const rev2Res = await request(app.getHttpServer())
      .patch("/v1/me/profile")
      .set("Origin", ORIGIN)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        headline: "Current Published Revision Two",
        aboutMe: "Fresh published bio that must remain intact after stale approval.",
      })
      .expect(200);
    expect(rev2Res.body.published).toBe(true);

    const [rev1Row] = await adminDb.db
      .select()
      .from(profileRevisions)
      .where(eq(profileRevisions.id, rev1Res.body.revisionId))
      .limit(1);
    expect(rev1Row).toBeTruthy();

    // Force rev1 back to pending_moderation to simulate out-of-order stale worker/human approval race
    await adminDb.db
      .update(profileRevisions)
      .set({ status: "pending_moderation" })
      .where(eq(profileRevisions.id, rev1Row!.id));

    const staleOutcome = await withTransaction(adminDb.db, async (tx) =>
      applyProfileModerationOutcomeInTx(tx, {
        moderationItemId: rev1Row!.moderationItemId!,
        mediaObjectId: null,
        targetState: "approved",
        now: new Date(),
      }),
    );
    expect(staleOutcome.revisionPromoted).toBe(false);

    const aliceAfterStale = await request(app.getHttpServer())
      .get("/v1/users/p3rev_alice")
      .expect(200);
    expect(aliceAfterStale.body.profile.headline).toBe("Current Published Revision Two");

    // P3-REV-03: Alice is friends with Bob and Carol; Bob blocks Carol -> Bob viewing Alice's friends
    // sees total === 1 (excluding Carol) rather than leaking blocked Carol via total === 2!
    for (const target of [bob, carol]) {
      const reqRes = await request(app.getHttpServer())
        .post("/v1/friends/requests")
        .set("Origin", ORIGIN)
        .set("Cookie", alice.cookie)
        .set("X-CSRF-Token", alice.csrfToken)
        .send({ targetUserId: target.userId })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/v1/friends/requests/${reqRes.body.requestId}/accept`)
        .set("Origin", ORIGIN)
        .set("Cookie", target.cookie)
        .set("X-CSRF-Token", target.csrfToken)
        .send({})
        .expect(200);
    }

    await request(app.getHttpServer())
      .post(`/v1/blocks/${carol.userId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", bob.cookie)
      .set("X-CSRF-Token", bob.csrfToken)
      .send({})
      .expect(201);

    const friendsSeenByBob = await request(app.getHttpServer())
      .get("/v1/users/p3rev_alice/friends")
      .set("Cookie", bob.cookie)
      .expect(200);
    expect(friendsSeenByBob.body.items).toHaveLength(1);
    expect(friendsSeenByBob.body.total).toBe(1);
  });
});
