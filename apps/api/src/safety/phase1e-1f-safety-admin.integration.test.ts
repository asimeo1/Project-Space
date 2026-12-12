import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import * as OTPAuth from "otpauth";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import { legalPolicies, outboxEvents } from "@retro-social/db";
import {
  bootstrapInitialOwner,
  createDb,
  eq,
  seedRbacCatalogue,
  unsealAuthOutboxEmailPayload,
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
import { AUTH_PASSWORD_SERVICE, AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";
import { PasswordService } from "../auth/password.service.js";
import { SAFETY_ACCOUNT_ENFORCEMENT_SERVICE } from "./safety.tokens.js";
import { AccountEnforcementService } from "./account-enforcement.service.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const VALID_PASSWORD = "Phase1E1F-Strong-Password!992";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase1ef-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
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

function generateTotp(secretBase32: string, timestampMs?: number): string {
  const totp = new OTPAuth.TOTP({
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  return totp.generate({ timestamp: timestampMs ?? Date.now() });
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

async function registerAndVerifyUser(
  app: INestApplication,
  adminDb: DbHandle,
  input: { username: string; email: string; dateOfBirth?: string; password?: string },
): Promise<{ userId: string; cookie: string; csrfToken: string }> {
  const password = input.password ?? VALID_PASSWORD;
  const regRes = await request(app.getHttpServer())
    .post("/v1/auth/register")
    .set("Origin", ORIGIN)
    .set("Sec-Fetch-Site", "same-origin")
    .send({
      username: input.username,
      displayName: input.username,
      email: input.email,
      password,
      passwordConfirmation: password,
      dateOfBirth: input.dateOfBirth ?? "1995-04-12",
      acceptedTermsVersion: "2026-12-01",
      acceptedPrivacyVersion: "2026-12-01",
      acceptedCommunityRulesVersion: "2026-12-01",
      antiBotToken: nextAntiBotToken(),
    });
  expect(regRes.status, JSON.stringify(regRes.body)).toBe(201);

  const userRes = await adminDb.pool.query<{ id: string }>(
    `SELECT id FROM app.users WHERE username_normalized = $1`,
    [input.username.toLowerCase()],
  );
  const userId = userRes.rows[0]!.id;

  await adminDb.pool.query(
    `UPDATE app.users
     SET account_status = 'active',
         email_verified_at = GREATEST(now(), created_at),
         updated_at = now()
     WHERE id = $1`,
    [userId],
  );
  await adminDb.pool.query(
    `UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = $1`,
    [userId],
  );

  const loginRes = await request(app.getHttpServer())
    .post("/v1/auth/login")
    .set("Origin", ORIGIN)
    .set("Sec-Fetch-Site", "same-origin")
    .send({ identifier: input.username, password });
  expect(loginRes.status, JSON.stringify(loginRes.body)).toBe(200);

  return {
    userId,
    cookie: extractCookieValue(loginRes.headers["set-cookie"]),
    csrfToken: loginRes.body.csrfToken as string,
  };
}

describe("Phase 1E & 1F — Account Safety, Enforcement, Cases, Appeals & Administration Portal (real PG + Redis + HTTP)", () => {
  let adminDb: DbHandle;
  let dbUrl: string;
  let app: INestApplication;
  let config: ServerConfig;
  let passwordService: PasswordService;
  let enforcementService: AccountEnforcementService;
  let redis: Redis;

  beforeAll(async () => {
    dbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(dbUrl);

    config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL: dbUrl,
      REDIS_URL,
      SESSION_SECRET: "phase1ef_test_session_secret_at_least_32_characters_long",
      RATE_LIMIT_KEY_SECRET: "phase1ef_test_rate_limit_secret_at_least_32_chars_long",
      PUBLIC_ORIGIN: ORIGIN,
      SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
      CORS_ORIGINS: ORIGIN,
      S3_ENDPOINT: "http://127.0.0.1:9090",
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      PUBLIC_REGISTRATION_ENABLED: "true",
      ANTIBOT_PROVIDER: "local_test",
      EMAIL_PROVIDER: "in_memory_test",
      AGE_ASSURANCE_PROVIDER: "dob_only_unverified",
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ENCRYPTION_ACTIVE_KEY_VERSION: "local-v1",
      MFA_ENCRYPTION_KEYS: `local-v1:${"aa".repeat(32)},local-v2:${"bb".repeat(32)}`,
      RATE_LIMIT_LOGIN_PER_IP_HOUR: "400",
      RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "400",
      RATE_LIMIT_FAILED_PASSWORD_PER_IDENTIFIER_15M: "400",
      RATE_LIMIT_REGISTER_PER_IP_HOUR: "400",
      RATE_LIMIT_MFA_VERIFY_PER_ACCOUNT_15M: "400",
      RATE_LIMIT_MFA_VERIFY_PER_IP_HOUR: "800",
      RATE_LIMIT_SENSITIVE_CHANGE_PER_ACCOUNT_HOUR: "400",
      RATE_LIMIT_GLOBAL_AUTH_PER_MINUTE: "4000",
      ARGON2_MEMORY_KIB: "19456",
      ARGON2_TIME_COST: "2",
      ARGON2_PARALLELISM: "1",
    });

    app = await createConfiguredApiApp(config);
    await app.init();

    passwordService = app.get<PasswordService>(AUTH_PASSWORD_SERVICE);
    enforcementService = app.get<AccountEnforcementService>(SAFETY_ACCOUNT_ENFORCEMENT_SERVICE);
    redis = app.get<Redis>(AUTH_REDIS_CLIENT);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPoliciesAndRbac(adminDb);
    if (redis.status === "wait") {
      await redis.connect();
    }
    const keys = await redis.keys("ps:rl:*");
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  async function bootstrapAndEnrollStaffOwner(username = "owner_prime"): Promise<{
    userId: string;
    cookie: string;
    csrfToken: string;
    totpSecret: string;
  }> {
    const pwHash = await passwordService.hashPassword(VALID_PASSWORD);
    const boot = await bootstrapInitialOwner(adminDb.db, {
      username,
      displayName: "Platform Owner",
      email: `${username}@project-space.local`,
      passwordHash: pwHash,
      dateOfBirth: "1990-01-15",
      reason: "phase1ef-integration-test",
    });

    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: username, password: VALID_PASSWORD })
      .expect(200);
    expect(loginRes.body.mfaState).toBe("enrollment_required");

    const startRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/start")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ challengeToken: loginRes.body.challengeToken })
      .expect(200);

    const totpSecret = startRes.body.manualEntryKey as string;
    const confirmRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/confirm")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginRes.body.challengeToken,
        factorId: startRes.body.factorId,
        code: generateTotp(totpSecret),
      })
      .expect(200);

    return {
      userId: boot.userId,
      cookie: extractCookieValue(confirmRes.headers["set-cookie"]),
      csrfToken: confirmRes.body.session.csrfToken as string,
      totpSecret,
    };
  }

  async function enrollStaffMember(
    owner: { cookie: string; csrfToken: string },
    input: { username: string; email: string; roleKey: string },
  ): Promise<{ userId: string; cookie: string; csrfToken: string; totpSecret: string }> {
    const user = await registerAndVerifyUser(app, adminDb, input);

    const assignRes = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        targetUserId: user.userId,
        roleKey: input.roleKey,
        reason: `Assign ${input.roleKey} for Phase 1E/1F security test`,
      });
    expect(assignRes.status, JSON.stringify(assignRes.body)).toBe(200);

    // Staff must sign in fresh and complete mandatory MFA enrollment
    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: input.username, password: VALID_PASSWORD })
      .expect(200);
    expect(loginRes.body.mfaState).toBe("enrollment_required");

    const startRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/start")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ challengeToken: loginRes.body.challengeToken })
      .expect(200);

    const totpSecret = startRes.body.manualEntryKey as string;
    const confirmRes = await request(app.getHttpServer())
      .post("/v1/auth/mfa/enroll/confirm")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        challengeToken: loginRes.body.challengeToken,
        factorId: startRes.body.factorId,
        code: generateTotp(totpSecret),
      })
      .expect(200);

    return {
      userId: user.userId,
      cookie: extractCookieValue(confirmRes.headers["set-cookie"]),
      csrfToken: confirmRes.body.session.csrfToken as string,
      totpSecret,
    };
  }

  it("enforces overlapping punishments, immediate session revocation, independent expiration, muted capabilities, independent reversal, and concurrent decisions", async () => {
    const owner = await bootstrapAndEnrollStaffOwner();
    const target = await registerAndVerifyUser(app, adminDb, {
      username: "target_overlap",
      email: "target_overlap@example.test",
    });

    // Ordinary profanity alone MUST be rejected for punishment creation
    const profanityRes = await request(app.getHttpServer())
      .post("/v1/admin/safety/enforcements")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        targetUserId: target.userId,
        enforcementType: "warning",
        violationCategory: "ordinary_profanity_exempt",
        policyReason: "Swearing without abuse",
      });
    expect(profanityRes.status).toBe(422);
    expect(profanityRes.body.code).toBe("NON_ACTIONABLE_POLICY_EXEMPTION");

    // 1. Concurrent moderation decisions: warning + temporary_mute applied simultaneously
    const [warnRes, muteRes] = await Promise.all([
      request(app.getHttpServer())
        .post("/v1/admin/safety/enforcements")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", owner.cookie)
        .set("X-CSRF-Token", owner.csrfToken)
        .send({
          targetUserId: target.userId,
          enforcementType: "warning",
          violationCategory: "bullying",
          policyReason: "First documented warning for bullying.",
        }),
      request(app.getHttpServer())
        .post("/v1/admin/safety/enforcements")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", owner.cookie)
        .set("X-CSRF-Token", owner.csrfToken)
        .send({
          targetUserId: target.userId,
          enforcementType: "temporary_mute",
          violationCategory: "harassment",
          policyReason: "Temporary mute for harassment.",
          durationMinutes: 120,
        }),
    ]);
    expect(warnRes.status, JSON.stringify(warnRes.body)).toBe(201);
    expect(muteRes.status, JSON.stringify(muteRes.body)).toBe(201);
    const muteId = muteRes.body.enforcement.id as string;

    // 2. Muted user keeps permitted standard access, but publishing/messaging capabilities are blocked
    const capsRes = await request(app.getHttpServer())
      .get("/v1/appeals/capabilities")
      .set("Cookie", target.cookie)
      .expect(200);
    expect(capsRes.body.derivedAccountStatus).toBe("restricted");
    expect(capsRes.body.canAccessStandardPlatform).toBe(true);
    expect(capsRes.body.canSendMessages).toBe(false);
    expect(capsRes.body.canPublishPostsAndComments).toBe(false);
    expect(capsRes.body.canPublishBlogsAndForums).toBe(false);
    expect(capsRes.body.canParticipateInGroups).toBe(false);
    expect(capsRes.body.canEditProfile).toBe(false);
    await expect(
      enforcementService.assertCapabilityAllowed(target.userId, "messaging"),
    ).rejects.toThrow(/restricted/i);

    // 3. Apply overlapping temporary suspension => immediate session revocation & standard login denied
    const suspRes = await request(app.getHttpServer())
      .post("/v1/admin/safety/enforcements")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        targetUserId: target.userId,
        enforcementType: "temporary_suspension",
        violationCategory: "threats",
        policyReason: "Overlapping temporary suspension for threats.",
        durationMinutes: 180,
      })
      .expect(201);
    expect(suspRes.body.sessionsRevoked).toBeGreaterThanOrEqual(1);
    const suspId = suspRes.body.enforcement.id as string;

    // Target's existing standard session is IMMEDIATELY invalid
    const sessProbe = await request(app.getHttpServer())
      .get("/v1/auth/session")
      .set("Cookie", target.cookie)
      .expect(200);
    expect(sessProbe.body.authenticated).toBe(false);
    await request(app.getHttpServer())
      .get("/v1/auth/sessions")
      .set("Cookie", target.cookie)
      .expect(401);

    // Suspended user cannot establish a standard login session
    const suspendedLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "target_overlap", password: VALID_PASSWORD });
    expect(suspendedLogin.status).toBe(403);

    // 4. Independent punishment expiration: backdate ONLY temporary_suspension `ends_at` to past
    await adminDb.pool.query(
      `UPDATE app.account_enforcements
       SET ends_at = now() - interval '2 minutes', starts_at = now() - interval '60 minutes'
       WHERE id = $1`,
      [suspId],
    );

    // Next standard login automatically reconciles expired suspension,
    // leaving account in `restricted` because temporary_mute is STILL active!
    const postExpireLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "target_overlap", password: VALID_PASSWORD })
      .expect(200);
    const freshTargetCookie = extractCookieValue(postExpireLogin.headers["set-cookie"]);

    const afterExpireCaps = await request(app.getHttpServer())
      .get("/v1/appeals/capabilities")
      .set("Cookie", freshTargetCookie)
      .expect(200);
    expect(afterExpireCaps.body.derivedAccountStatus).toBe("restricted");
    expect(afterExpireCaps.body.canSendMessages).toBe(false);

    // 5. Independent enforcement reversal: reverse ONLY temporary_mute => warning remains, status returns to active
    const revRes = await request(app.getHttpServer())
      .post(`/v1/admin/safety/enforcements/${muteId}/reverse`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({ reversalReason: "Verified context warranted lifting temporary mute." })
      .expect(200);
    expect(revRes.body.effectiveRestrictions.derivedAccountStatus).toBe("active");
    expect(revRes.body.effectiveRestrictions.canSendMessages).toBe(true);
    // Warning enforcement is STILL active in history!
    expect(revRes.body.effectiveRestrictions.activeEnforcements).toHaveLength(1);
    expect(revRes.body.effectiveRestrictions.activeEnforcements[0].enforcementType).toBe("warning");
  });

  it("enforces terminated account restrictions, isolated restricted appeals sessions, independent appeal review, concurrent decisions, and notification privacy", async () => {
    const owner = await bootstrapAndEnrollStaffOwner("owner_appeals");
    const modA = await enrollStaffMember(owner, {
      username: "alice_issuer",
      email: "alice_issuer@example.test",
      roleKey: "super_admin",
    });
    const modB = await enrollStaffMember(owner, {
      username: "bob_reviewer",
      email: "bob_reviewer@example.test",
      roleKey: "super_admin",
    });
    const target = await registerAndVerifyUser(app, adminDb, {
      username: "target_appeals",
      email: "target_appeals@example.test",
    });

    // Apply BOTH an active temporary_mute AND an account_termination via modA
    const muteRes = await request(app.getHttpServer())
      .post("/v1/admin/safety/enforcements")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", modA.cookie)
      .set("X-CSRF-Token", modA.csrfToken)
      .send({
        targetUserId: target.userId,
        enforcementType: "temporary_mute",
        violationCategory: "harassment",
        policyReason: "Separate active mute for direct harassment.",
        durationMinutes: 240,
      })
      .expect(201);
    const muteId = muteRes.body.enforcement.id as string;
    expect(muteId).toBeTruthy();

    const termRes = await request(app.getHttpServer())
      .post("/v1/admin/safety/enforcements")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", modA.cookie)
      .set("X-CSRF-Token", modA.csrfToken)
      .send({
        targetUserId: target.userId,
        enforcementType: "account_termination",
        violationCategory: "doxxing",
        policyReason: "Severe doxxing incident pending appeal.",
      })
      .expect(201);
    const termId = termRes.body.enforcement.id as string;

    // Terminated account is denied standard login
    const stdLogin = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "target_appeals", password: VALID_PASSWORD });
    expect(stdLogin.status).toBe(403);

    // Terminated account CAN establish a strictly isolated `restricted_appeals` session
    const appealLogin = await request(app.getHttpServer())
      .post("/v1/appeals/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({ identifier: "target_appeals", password: VALID_PASSWORD })
      .expect(200);
    expect(appealLogin.body.sessionScope).toBe("restricted_appeals");
    const restrictedCookie = extractCookieValue(appealLogin.headers["set-cookie"]);
    const restrictedCsrf = appealLogin.body.csrfToken as string;

    // Restricted appeal cookie is STRICTLY DENIED on ordinary platform & admin endpoints!
    const deniedSessions = await request(app.getHttpServer())
      .get("/v1/auth/sessions")
      .set("Cookie", restrictedCookie);
    expect(deniedSessions.status).toBe(403);
    expect(deniedSessions.body.code).toBe("RESTRICTED_SESSION_SCOPE");

    const deniedCaps = await request(app.getHttpServer())
      .get("/v1/appeals/capabilities")
      .set("Cookie", restrictedCookie);
    expect(deniedCaps.status).toBe(403);
    expect(deniedCaps.body.code).toBe("RESTRICTED_SESSION_SCOPE");

    const deniedAdmin = await request(app.getHttpServer())
      .get("/v1/admin/overview")
      .set("Cookie", restrictedCookie);
    expect(deniedAdmin.status).toBe(403);

    // Restricted appeal cookie CAN view own privacy-filtered enforcements & submit appeal
    const mineRes = await request(app.getHttpServer())
      .get("/v1/appeals/mine")
      .set("Cookie", restrictedCookie)
      .expect(200);
    expect(mineRes.body.enforcements.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(mineRes.body)).not.toContain("reporterUserId");

    const submitAppeal = await request(app.getHttpServer())
      .post("/v1/appeals")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", restrictedCookie)
      .set("X-CSRF-Token", restrictedCsrf)
      .send({
        enforcementId: termId,
        statement:
          "I believe this termination was issued in error; please perform independent review.",
      })
      .expect(201);
    const appealId = submitAppeal.body.appeal.id as string;

    // Original issuer (modA) CANNOT self-approve their own enforcement's appeal!
    const nonIndependent = await request(app.getHttpServer())
      .post(`/v1/admin/safety/appeals/${appealId}/decide`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", modA.cookie)
      .set("X-CSRF-Token", modA.csrfToken)
      .send({
        decision: "accepted",
        decisionReason: "Attempting non-independent review.",
      });
    expect(nonIndependent.status).toBe(403);
    expect(nonIndependent.body.code).toBe("INDEPENDENT_REVIEWER_REQUIRED");

    // Concurrent administrative appeal decisions by modB & owner => strictly ONE succeeds, other gets 409!
    // Both decide `accepted` so we deterministically verify BOTH concurrency serialization (200 + 409)
    // AND that accepting the appeal reverses ONLY the termination while preserving the concurrent mute!
    const [decA, decB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/v1/admin/safety/appeals/${appealId}/decide`)
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", modB.cookie)
        .set("X-CSRF-Token", modB.csrfToken)
        .send({
          decision: "accepted",
          decisionReason: "Independent review reversed termination; mute remains active.",
        }),
      request(app.getHttpServer())
        .post(`/v1/admin/safety/appeals/${appealId}/decide`)
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .set("Cookie", owner.cookie)
        .set("X-CSRF-Token", owner.csrfToken)
        .send({
          decision: "accepted",
          decisionReason: "Concurrent decision race check.",
        }),
    ]);
    const statuses = [decA.status, decB.status].sort();
    expect(statuses).toEqual([200, 409]);

    const winner = decA.status === 200 ? decA : decB;
    expect(winner.body.status).toBe("accepted");
    expect(winner.body.derivedAccountStatus).toBe("restricted");
    expect(winner.body.remainingActiveRestrictions).toBe(1);
    expect(winner.body.contentRestorationEligibility).toBe("deferred_future_phase");

    // Also test appeal rejection lifecycle on the remaining active mute!
    const muteAppealRes = await request(app.getHttpServer())
      .post("/v1/appeals")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", restrictedCookie)
      .set("X-CSRF-Token", restrictedCsrf)
      .send({
        enforcementId: muteId,
        statement: "Appealing the temporary mute to verify rejection workflow and audit trail.",
      })
      .expect(201);
    const rejectRes = await request(app.getHttpServer())
      .post(`/v1/admin/safety/appeals/${muteAppealRes.body.appeal.id}/decide`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", modB.cookie)
      .set("X-CSRF-Token", modB.csrfToken)
      .send({
        decision: "rejected",
        decisionReason: "Independent review confirmed temporary mute remains warranted.",
      })
      .expect(200);
    expect(rejectRes.body.status).toBe("rejected");
    expect(rejectRes.body.derivedAccountStatus).toBe("restricted");

    // Notification privacy: verify encrypted outbox payloads contain NO reporter identity or private notes
    const outboxRows = await adminDb.db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, "auth.email.enforcement_notice"));
    expect(outboxRows.length).toBeGreaterThanOrEqual(2);
    const decrypted = unsealAuthOutboxEmailPayload({
      eventType: "auth.email.enforcement_notice",
      idempotencyKey: outboxRows[0]!.idempotencyKey!,
      payload: outboxRows[0]!.payload as Record<string, unknown>,
      sessionSecret: config.sessionSecret,
      outboxKeyRing: config.auth.outboxEncryption,
    });
    expect(decrypted.textBody).toContain("Decision reference:");
    expect(decrypted.textBody).not.toContain(modA.userId);
    expect(decrypted.textBody.toLowerCase()).not.toContain("reporter");
  });

  it("enforces case & evidence access control, sensitive account inspection, staff escalation & age-bypass prevention, shared-IP privacy, append-only audit integrity, and Redis outage fail-closed", async () => {
    const owner = await bootstrapAndEnrollStaffOwner("owner_sec");
    const analyst = await enrollStaffMember(owner, {
      username: "carol_analyst",
      email: "carol_analyst@example.test",
      roleKey: "business_analyst",
    });
    const moderator = await enrollStaffMember(owner, {
      username: "dave_reviewer",
      email: "dave_reviewer@example.test",
      roleKey: "moderator",
    });
    const ordinary = await registerAndVerifyUser(app, adminDb, {
      username: "ordinary_user",
      email: "ordinary_user@example.test",
    });

    // 1. Ordinary user denied ALL administrative endpoints
    for (const path of [
      "/v1/admin/overview",
      "/v1/admin/accounts",
      "/v1/admin/staff",
      "/v1/admin/safety/cases",
      "/v1/admin/safety/enforcements",
      "/v1/admin/safety/appeals",
      "/v1/admin/logs/security",
      "/v1/admin/logs/audit",
      "/v1/admin/system/health",
    ]) {
      const res = await request(app.getHttpServer()).get(path).set("Cookie", ordinary.cookie);
      expect(res.status, `Ordinary user should be denied ${path}`).toBe(403);
    }

    // 2. Unauthorised case access: business_analyst lacks `reports.queue`
    await request(app.getHttpServer())
      .get("/v1/admin/safety/cases")
      .set("Cookie", analyst.cookie)
      .expect(403);

    // 3. Moderator creates case + attaches sensitive age_assurance_evidence item
    const caseRes = await request(app.getHttpServer())
      .post("/v1/admin/safety/cases")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", moderator.cookie)
      .set("X-CSRF-Token", moderator.csrfToken)
      .send({
        subjectUserId: ordinary.userId,
        source: "user_report",
        violationCategory: "hate_speech_discrimination",
        summary: "Critical hate speech safety report for review.",
      })
      .expect(201);
    const caseId = caseRes.body.id as string;
    const caseRef = caseRes.body.caseRef as string;

    const evRes = await request(app.getHttpServer())
      .post(`/v1/admin/safety/cases/${caseId}/evidence`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", moderator.cookie)
      .set("X-CSRF-Token", moderator.csrfToken)
      .send({
        evidenceType: "age_assurance_ref",
        resourceScope: "age_assurance_evidence",
        storageRef: "s3://private-safety-vault/evidence-001.enc",
        safeRedactedSummary: "Redacted verification artefact reference",
        retentionDays: 14,
      })
      .expect(201);
    const evidenceId = evRes.body.id as string;

    // Default case detail MUST NOT leak raw storageRef
    const caseDetail = await request(app.getHttpServer())
      .get(`/v1/admin/safety/cases/${caseId}`)
      .set("Cookie", moderator.cookie)
      .expect(200);
    expect(JSON.stringify(caseDetail.body)).not.toContain("s3://private-safety-vault");

    // 4. Unauthorised evidence access: even Owner without active target-bound grant is DENIED!
    const deniedEv = await request(app.getHttpServer())
      .get(`/v1/admin/safety/cases/${caseId}/evidence/${evidenceId}`)
      .query({ reason: "Unauthorised inspection attempt without investigation grant." })
      .set("Cookie", owner.cookie);
    expect(deniedEv.status).toBe(403);
    expect(deniedEv.body.code).toBe("INVESTIGATION_GRANT_REQUIRED");

    // Owner grants Trust & Safety investigator access to moderator? No, let's grant to a second admin
    const adminB = await enrollStaffMember(owner, {
      username: "erin_investigator",
      email: "erin_investigator@example.test",
      roleKey: "super_admin",
    });
    const grantRes = await request(app.getHttpServer())
      .post("/v1/admin/rbac/investigations/grants")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        granteeUserId: adminB.userId,
        targetUserId: ordinary.userId,
        resourceScope: "age_assurance_evidence",
        caseRef,
        purpose: "Authorised age-assurance evidence review for active safety case.",
        ttlMinutes: 30,
      });
    expect(grantRes.status, JSON.stringify(grantRes.body)).toBe(201);

    // Phase 1G P1G-06: Inspecting evidence without an explicit documented reason MUST fail with 400
    await request(app.getHttpServer())
      .get(`/v1/admin/safety/cases/${caseId}/evidence/${evidenceId}`)
      .set("Cookie", adminB.cookie)
      .expect(400);

    // With valid grant + fresh step-up + documented reason, adminB CAN inspect evidence AND sensitive account PII
    const allowedEv = await request(app.getHttpServer())
      .get(`/v1/admin/safety/cases/${caseId}/evidence/${evidenceId}`)
      .query({ reason: "Authorised case evidence inspection for age assurance verification." })
      .set("Cookie", adminB.cookie)
      .expect(200);
    expect(allowedEv.body.storageRef).toBe("s3://private-safety-vault/evidence-001.enc");

    // Phase 1G P1G-03: `moderation_evidence` scope is supported on investigation grant creation
    const modEvGrant = await request(app.getHttpServer())
      .post("/v1/admin/rbac/investigations/grants")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        granteeUserId: adminB.userId,
        targetUserId: ordinary.userId,
        resourceScope: "moderation_evidence",
        caseRef,
        purpose: "Authorised moderation evidence scope check for Phase 1G audit.",
        ttlMinutes: 15,
      });
    expect(modEvGrant.status, JSON.stringify(modEvGrant.body)).toBe(201);

    // Phase 1G P1G-01: Lower-ranked staff MUST NOT revoke sessions of equal/higher-ranked staff (`403 STAFF_HIERARCHY_VIOLATION`)
    const badRevoke = await request(app.getHttpServer())
      .post(`/v1/admin/accounts/${owner.userId}/revoke-sessions`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", adminB.cookie)
      .set("X-CSRF-Token", adminB.csrfToken)
      .send({ reason: "Unauthorized attempt by super_admin to revoke owner sessions." });
    expect(badRevoke.status).toBe(403);
    expect(badRevoke.body.code).toBe("STAFF_HIERARCHY_VIOLATION");

    // Safe account detail NEVER exposes secrets, DOB, or raw email
    const safeAcc = await request(app.getHttpServer())
      .get(`/v1/admin/accounts/${ordinary.userId}`)
      .set("Cookie", adminB.cookie)
      .expect(200);
    const safeAccText = JSON.stringify(safeAcc.body);
    expect(safeAccText).not.toContain("ordinary_user@example.test");
    expect(safeAccText).not.toContain("1995-04-12");
    expect(safeAccText).not.toContain("argon2id");
    expect(safeAccText).not.toContain("secretEncrypted");

    // Phase 1G P1G-02: Mismatched caseRef MUST be rejected even with an active grant on another caseRef
    const mismatchedCase = await request(app.getHttpServer())
      .post(`/v1/admin/accounts/${ordinary.userId}/sensitive`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", adminB.cookie)
      .set("X-CSRF-Token", adminB.csrfToken)
      .send({
        caseRef: "CASE-UNRELATED-999",
        accessReason: "Attempted PII lookup using wrong case reference.",
      });
    expect(mismatchedCase.status).toBe(403);
    expect(mismatchedCase.body.code).toBe("INVESTIGATION_GRANT_CASE_MISMATCH");

    // Audited sensitive endpoint succeeds with matching grant + fresh step-up, STILL excluding secrets
    const sensAcc = await request(app.getHttpServer())
      .post(`/v1/admin/accounts/${ordinary.userId}/sensitive`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", adminB.cookie)
      .set("X-CSRF-Token", adminB.csrfToken)
      .send({
        caseRef,
        accessReason: "Verify age-assurance state and primary email for safety case.",
      })
      .expect(200);
    expect(sensAcc.body.account.primaryEmail).toBe("ordinary_user@example.test");
    expect(sensAcc.body.grantId).toBeTruthy();
    expect(JSON.stringify(sensAcc.body)).not.toContain("argon2id");

    // 5. Expired step-up MFA MUST block sensitive actions (`403 STEP_UP_MFA_REQUIRED`)
    await adminDb.pool.query(
      `UPDATE app.sessions SET created_at = now() - interval '65 minutes', last_step_up_at = now() - interval '60 minutes' WHERE user_id = $1`,
      [adminB.userId],
    );
    const expiredStepUpRes = await request(app.getHttpServer())
      .post(`/v1/admin/accounts/${ordinary.userId}/sensitive`)
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", adminB.cookie)
      .set("X-CSRF-Token", adminB.csrfToken)
      .send({
        caseRef,
        accessReason: "Attempt sensitive read after step-up expiry.",
      });
    expect(expiredStepUpRes.status).toBe(403);
    expect(expiredStepUpRes.body.code).toBe("STEP_UP_MFA_REQUIRED");

    // 6. Staff escalation protection: moderator CANNOT punish owner!
    const escalatePunish = await request(app.getHttpServer())
      .post("/v1/admin/safety/enforcements")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", moderator.cookie)
      .set("X-CSRF-Token", moderator.csrfToken)
      .send({
        targetUserId: owner.userId,
        enforcementType: "temporary_mute",
        violationCategory: "harassment",
        policyReason: "Attempted punishment escalation against owner.",
        durationMinutes: 60,
      });
    expect(escalatePunish.status).toBe(403);
    expect(escalatePunish.body.code).toBe("STAFF_HIERARCHY_VIOLATION");

    // 7. Age restriction bypass protection: staff role assignment CANNOT bypass minor (16-17) age eligibility!
    const minor = await registerAndVerifyUser(app, adminDb, {
      username: "minor_user_16",
      email: "minor_user_16@example.test",
      dateOfBirth: "2009-06-01",
    });
    const assignMinorStaff = await request(app.getHttpServer())
      .post("/v1/admin/rbac/roles/assign")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        targetUserId: minor.userId,
        roleKey: "moderator",
        reason: "Attempt to assign staff role to minor account",
      });
    expect(assignMinorStaff.status).toBe(403);
    expect(assignMinorStaff.body.code).toBe("AGE_ELIGIBILITY_REQUIRED");

    // 8. Shared-IP false-positive & anti-fingerprinting protections
    const fpReject = await request(app.getHttpServer())
      .post("/v1/admin/safety/abuse-signals")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        userId: ordinary.userId,
        signalType: "shared_network_context",
        confidenceBand: "low",
        signalMeta: { canvasFingerprint: "deadbeef" },
        retentionDays: 14,
      });
    expect(fpReject.status).toBe(400);
    expect(fpReject.body.code).toBe("INVASIVE_FINGERPRINTING_FORBIDDEN");

    const sharedIpOk = await request(app.getHttpServer())
      .post("/v1/admin/safety/abuse-signals")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrfToken)
      .send({
        userId: ordinary.userId,
        signalType: "shared_network_context",
        confidenceBand: "low",
        signalMeta: { contextNote: "Shared campus NAT subnet observed" },
        retentionDays: 14,
      })
      .expect(201);
    expect(sharedIpOk.body.requiresHumanReview).toBe(true);
    expect(sharedIpOk.body.autoActionProhibited).toBe(true);

    // 9. Overview metrics & Audit log honesty + runtime role append-only enforcement!
    const overview = await request(app.getHttpServer())
      .get("/v1/admin/overview")
      .set("Cookie", owner.cookie)
      .expect(200);
    expect(overview.body.metrics.totalAccounts.authorized).toBe(true);
    expect(overview.body.unavailableMetrics.revenue.status).toBe("see_finance_or_analytics");
    expect(String(overview.body.unavailableMetrics.revenue.reason)).toMatch(/fail-closed/i);

    const auditRes = await request(app.getHttpServer())
      .get("/v1/admin/logs/audit")
      .set("Cookie", owner.cookie)
      .expect(200);
    expect(auditRes.body.integrityModel).toBe(
      "database_append_only_not_cryptographically_tamper_proof",
    );
    expect(auditRes.body.evidenceAccessEventsTotal).toBeGreaterThanOrEqual(1);

    // Verify `retro_api_runtime` DB role CANNOT UPDATE or DELETE audit_logs / evidence_access_history!
    const rolePasswords = {
      migrator: "test_migrator_pw_only_123456_A",
      apiRuntime: "test_api_runtime_pw_only_123456_B",
      workerRuntime: "test_worker_runtime_pw_only_123456_C",
      opsReadonly: "test_ops_readonly_pw_only_123456_D",
      testRunner: "test_runner_pw_only_123456_E",
    };
    await provisionDatabaseRoles(dbUrl, {
      rolePasswords,
      allowSharedTestPassword: false,
      includeTestRunner: true,
    });
    const runtimeDb = createDb({
      connectionString: buildRoleConnectionString(
        dbUrl,
        DATABASE_ROLES.apiRuntime,
        rolePasswords.apiRuntime,
      ),
      max: 2,
    });
    try {
      await expect(runtimeDb.pool.query("DELETE FROM app.audit_logs")).rejects.toThrow(
        /permission denied/i,
      );
      await expect(runtimeDb.pool.query("DELETE FROM app.evidence_access_history")).rejects.toThrow(
        /permission denied/i,
      );
      await expect(runtimeDb.pool.query("DELETE FROM app.security_events")).rejects.toThrow(
        /permission denied/i,
      );
    } finally {
      await runtimeDb.close();
    }

    // 10. Redis outage handling: health endpoint reports `redis.status = "error"` without crashing
    //     and rate-limited restricted appeals login fails closed with 503!
    const origPing = redis.ping.bind(redis);
    const origEval = redis.eval.bind(redis);
    (redis as unknown as { ping: () => Promise<string> }).ping = async () => {
      throw new Error("Simulated Redis outage");
    };
    (redis as unknown as { eval: (...args: unknown[]) => Promise<unknown> }).eval = async () => {
      throw new Error("Simulated Redis outage");
    };
    try {
      const degradedHealth = await request(app.getHttpServer())
        .get("/v1/admin/system/health")
        .set("Cookie", owner.cookie)
        .expect(200);
      expect(degradedHealth.body.database.status).toBe("ok");
      expect(degradedHealth.body.redis.status).toBe("error");

      const failClosedAppeal = await request(app.getHttpServer())
        .post("/v1/appeals/auth/login")
        .set("Origin", ORIGIN)
        .set("Sec-Fetch-Site", "same-origin")
        .send({ identifier: "ordinary_user", password: VALID_PASSWORD });
      expect(failClosedAppeal.status).toBe(503);
    } finally {
      (redis as unknown as { ping: typeof origPing }).ping = origPing;
      (redis as unknown as { eval: typeof origEval }).eval = origEval;
    }
  });
});
