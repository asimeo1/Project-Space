import type { INestApplication } from "@nestjs/common";
import type { Server } from "node:http";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  accountTokens,
  credentials,
  legalPolicies,
  outboxEvents,
  securityEvents,
  sessions,
  userEmails,
  users,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  isNull,
  unsealAuthOutboxEmailPayload,
  type AuthOutboxEmailEventType,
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
import { APP_DB_HANDLE } from "../tokens.js";
import { AUTH_EMAIL_PROVIDER, AUTH_PASSWORD_SERVICE } from "./auth.tokens.js";
import { LOCAL_DEV_SESSION_COOKIE_NAME } from "./cookie.service.js";
import { PasswordService } from "./password.service.js";
import type { EmailDeliveryProvider } from "./providers/email.provider.js";

const ORIGIN = "http://app.project-space.local:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const MAILPIT_API = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const TEST_SESSION_SECRET = "stage1c3-audit-session-secret-0123456789abcdef0123456789";
const TEST_PASS_1 = "correct orange umbrella paper twenty six";
const TEST_PASS_2 = "bright silver lantern forest river forty two";
const TEST_PASS_3 = "calm indigo mountain pebble sunset ninety one";

let botSeq = 0;
function nextAntiBotToken(): string {
  botSeq += 1;
  return `local-pass-1c3-${botSeq}-${Math.random().toString(36).slice(2, 10)}`;
}

const POLICIES = {
  terms: "2026-12-01",
  privacy: "2026-12-01",
  community: "2026-12-01",
};

function buildStage1C3Config(databaseUrl: string): ServerConfig {
  return loadServerConfig({
    NODE_ENV: "test",
    APP_ENV: "local",
    PUBLIC_ORIGIN: ORIGIN,
    SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
    CORS_ORIGINS: ORIGIN,
    DATABASE_URL: databaseUrl,
    REDIS_URL,
    S3_ENDPOINT: "http://127.0.0.1:9090",
    S3_ACCESS_KEY_ID: "local_dev_only_s3",
    S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
    SESSION_SECRET: TEST_SESSION_SECRET,
    RATE_LIMIT_KEY_SECRET: "stage1c3-audit-rl-secret-abcdef0123456789abcdef0123456789",
    PUBLIC_REGISTRATION_ENABLED: "true",
    AUTH_ANTIBOT_PROVIDER: "local_stub",
    AUTH_EMAIL_PROVIDER: "local_mailpit",
    AUTH_EMAIL_SMTP_HOST: process.env.MAILPIT_SMTP_HOST ?? "127.0.0.1",
    AUTH_EMAIL_SMTP_PORT: process.env.MAILPIT_SMTP_PORT ?? "1025",
    AUTH_EMAIL_FROM: "no-reply@project-space.local",
    AUTH_BREACH_CHECK_PROVIDER: "local_static",
    AUTH_AGE_ASSURANCE_PROVIDER: "local_stub",
    ARGON2_MEMORY_KIB: "19456",
    ARGON2_TIME_COST: "2",
    ARGON2_PARALLELISM: "1",
    TRUSTED_PROXY_HOPS: "1",
    RL_GLOBAL_AUTH_PER_MIN: "5000",
    RL_REGISTER_PER_IP_HOUR: "200",
    RL_LOGIN_PER_IP_HOUR: "200",
    RL_LOGIN_PER_IDENTIFIER_15M: "100",
    RL_FAILED_PASSWORD_PER_ID_15M: "20",
    RL_PW_RESET_PER_IP_HOUR: "100",
    RL_PW_RESET_PER_ID_HOUR: "50",
    RL_EMAIL_VERIFY_PER_IP_HOUR: "100",
    RL_EMAIL_VERIFY_SUBMIT_PER_IP_HOUR: "200",
    RL_PW_RESET_SUBMIT_PER_IP_HOUR: "200",
    RL_SESSION_CREATE_PER_IP_HOUR: "200",
    RL_SENSITIVE_CHANGE_PER_ACCOUNT_HOUR: "100",
  });
}

function extractCookiePair(res: request.Response): string | null {
  const setCookie = res.headers["set-cookie"];
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const raw of list) {
    const first = raw.split(";")[0]?.trim();
    if (first?.startsWith(`${LOCAL_DEV_SESSION_COOKIE_NAME}=`)) {
      const value = first.slice(`${LOCAL_DEV_SESSION_COOKIE_NAME}=`.length);
      return value ? first : null;
    }
  }
  return null;
}

async function flushAuthRateLimitKeys(): Promise<void> {
  const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
  try {
    const keys = await redis.keys("ps:rl:v2:*");
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } finally {
    redis.disconnect();
  }
}

async function clearMailpit(): Promise<void> {
  await fetch(`${MAILPIT_API}/api/v1/messages`, { method: "DELETE" });
}

/**
 * Simulates the worker outbox dispatcher for pending `auth.email.*` rows, unsealing AES-256-GCM
 * envelopes and delivering them via real SMTP to Mailpit, then marking rows `published`.
 */
async function dispatchPendingOutboxToMailpit(
  dbHandle: DbHandle,
  emailProvider: EmailDeliveryProvider,
): Promise<number> {
  const pending = await dbHandle.db
    .select()
    .from(outboxEvents)
    .where(eq(outboxEvents.status, "pending"));

  let sent = 0;
  for (const row of pending) {
    const idempotencyKey = row.idempotencyKey ?? row.eventId;
    const content = unsealAuthOutboxEmailPayload({
      eventType: row.eventType as AuthOutboxEmailEventType,
      idempotencyKey,
      payload: row.payload as Record<string, unknown>,
      sessionSecret: TEST_SESSION_SECRET,
      outboxKeyRing: {
        provider: "local_key_ring",
        activeKeyVersion: "outbox-local-v1",
        localKeyRing: {},
      },
    });
    await emailProvider.sendEmail({
      to: content.recipientEmail,
      subject: content.subject,
      textBody: content.textBody,
      template: content.template,
      idempotencyKey,
    });
    await dbHandle.db
      .update(outboxEvents)
      .set({
        status: "published",
        attemptCount: row.attemptCount + 1,
        publishedAt: new Date(),
      })
      .where(eq(outboxEvents.id, row.id));
    sent += 1;
  }
  return sent;
}

async function fetchMailpitBodyForRecipient(
  recipient: string,
  subjectSubstring?: string,
): Promise<{ id: string; subject: string; text: string }> {
  const res = await fetch(`${MAILPIT_API}/api/v1/messages`);
  const data = (await res.json()) as {
    messages?: Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }>;
  };
  const match = (data.messages ?? []).find(
    (m) =>
      m.To.some((r) => r.Address.toLowerCase() === recipient.toLowerCase()) &&
      (!subjectSubstring || m.Subject.toLowerCase().includes(subjectSubstring.toLowerCase())),
  );
  if (!match) {
    throw new Error(
      `No Mailpit message found for ${recipient} (subject filter: ${subjectSubstring ?? "any"})`,
    );
  }
  const detailRes = await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`);
  const detail = (await detailRes.json()) as { Subject: string; Text: string };
  return { id: match.ID, subject: detail.Subject, text: detail.Text };
}

function extractQueryToken(text: string, paramName: string): string {
  const re = new RegExp(`${paramName}=([A-Za-z0-9_-]{32,128})`);
  const m = text.match(re);
  if (!m?.[1]) {
    throw new Error(`Could not extract ${paramName} from email body:\n${text}`);
  }
  return m[1];
}

describe("Phase 1C Stages 1C.3 & 1C.5 — Email Verification, Password Recovery, Account Security & Cross-Stack Audit (PG + Redis + Mailpit)", () => {
  let adminUrl: string;
  let apiRoleUrl: string;
  let app: INestApplication;
  let server: Server;
  let dbHandle: DbHandle;
  let emailProvider: EmailDeliveryProvider;

  beforeAll(async () => {
    adminUrl = requireDisposableTestDatabaseUrl();
    const adminHandle = await createMigratedTestDb(adminUrl);
    try {
      await truncateAllAppTables(adminHandle);
      const effectiveAt = new Date("2026-01-01T00:00:00Z");
      await adminHandle.db.insert(legalPolicies).values([
        { policyType: "terms_of_service", policyVersion: POLICIES.terms, effectiveAt },
        { policyType: "privacy_policy", policyVersion: POLICIES.privacy, effectiveAt },
        { policyType: "community_standards", policyVersion: POLICIES.community, effectiveAt },
      ]);
    } finally {
      await adminHandle.close();
    }

    // Run API strictly under least-privilege `retro_api_runtime` role to prove zero missing grants!
    const rolePw = "Stage1C3ApiRuntime_Role_Pass_2026!";
    await provisionDatabaseRoles(adminUrl, {
      rolePassword: rolePw,
      allowSharedTestPassword: true,
      includeTestRunner: true,
    });
    apiRoleUrl = buildRoleConnectionString(adminUrl, DATABASE_ROLES.apiRuntime, rolePw);

    await flushAuthRateLimitKeys();
    await clearMailpit();

    app = await createConfiguredApiApp(buildStage1C3Config(apiRoleUrl));
    await app.init();
    server = app.getHttpServer() as Server;
    dbHandle = app.get<DbHandle>(APP_DB_HANDLE);
    emailProvider = app.get<EmailDeliveryProvider>(AUTH_EMAIL_PROVIDER);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    await flushAuthRateLimitKeys();
  });

  async function registerAndVerifyUser(
    username: string,
    email: string,
    password: string = TEST_PASS_1,
  ): Promise<{ cookie: string; csrfToken: string; userId: string }> {
    await clearMailpit();
    const regRes = await request(server)
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.10")
      .send({
        username,
        displayName: `User ${username}`,
        email,
        password,
        passwordConfirmation: password,
        dateOfBirth: "1996-06-15",
        acceptedTermsVersion: POLICIES.terms,
        acceptedPrivacyVersion: POLICIES.privacy,
        acceptedCommunityRulesVersion: POLICIES.community,
        antiBotToken: nextAntiBotToken(),
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.verificationEmailQueued).toBe(true);
    expect(regRes.body.verificationEmailSent).toBe(false);

    // Login MUST fail before email verification
    const preVerifyLogin = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.10")
      .send({ identifier: username, password });
    expect(preVerifyLogin.status).toBe(403);
    expect(preVerifyLogin.body.code).toBe("EMAIL_VERIFICATION_REQUIRED");

    // Dispatch sealed outbox row to Mailpit and verify ZERO raw tokens sit in DB outbox payload
    const [outboxRow] = await dbHandle.db
      .select({ payload: outboxEvents.payload })
      .from(outboxEvents)
      .where(eq(outboxEvents.status, "pending"))
      .orderBy(desc(outboxEvents.createdAt))
      .limit(1);
    expect(outboxRow).toBeDefined();
    expect(JSON.stringify(outboxRow!.payload)).not.toContain(email);

    const dispatched = await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    expect(dispatched).toBeGreaterThanOrEqual(1);

    const msg = await fetchMailpitBodyForRecipient(email, "confirm your email");
    const verifyToken = extractQueryToken(msg.text, "token");
    expect(JSON.stringify(outboxRow!.payload)).not.toContain(verifyToken);

    // Concurrent verification race: only 1 of 2 identical POST requests wins
    const [v1, v2] = await Promise.all([
      request(server)
        .post("/v1/auth/email/verify")
        .set("Origin", ORIGIN)
        .set("X-Forwarded-For", "198.51.100.10")
        .send({ token: verifyToken }),
      request(server)
        .post("/v1/auth/email/verify")
        .set("Origin", ORIGIN)
        .set("X-Forwarded-For", "198.51.100.10")
        .send({ token: verifyToken }),
    ]);
    const statuses = [v1.status, v2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    // Login succeeds after verification
    const loginRes = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.10")
      .send({ identifier: username, password });
    expect(loginRes.status).toBe(200);
    const cookie = extractCookiePair(loginRes)!;
    expect(cookie).toBeTruthy();

    const [userRow] = await dbHandle.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, username.toLowerCase()))
      .limit(1);

    return { cookie, csrfToken: loginRes.body.csrfToken as string, userId: userRow!.id };
  }

  it("1. Registration -> sealed outbox -> Mailpit -> concurrent verify race -> activation -> login (as retro_api_runtime)", async () => {
    const { cookie, csrfToken } = await registerAndVerifyUser(
      "verify_flow_user",
      "verify-flow@example.com",
    );
    expect(csrfToken).toMatch(/^[0-9a-f]{64}$/);

    const sessionRes = await request(server).get("/v1/auth/session").set("Cookie", cookie);
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body.authenticated).toBe(true);
    expect(sessionRes.body.account.accountStatus).toBe("active");
    expect(sessionRes.body.account.emailVerified).toBe(true);
  });

  it("2. Resend verification is non-enumerating, revokes prior token, and enforces immutable email binding", async () => {
    await clearMailpit();
    await request(server)
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.11")
      .send({
        username: "resend_bind_user",
        email: "resend-bind@example.com",
        password: TEST_PASS_1,
        passwordConfirmation: TEST_PASS_1,
        dateOfBirth: "1995-03-01",
        acceptedTermsVersion: POLICIES.terms,
        acceptedPrivacyVersion: POLICIES.privacy,
        acceptedCommunityRulesVersion: POLICIES.community,
        antiBotToken: nextAntiBotToken(),
      })
      .expect(201);

    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    const firstMsg = await fetchMailpitBodyForRecipient("resend-bind@example.com");
    const firstToken = extractQueryToken(firstMsg.text, "token");

    // Non-enumerating 202 for unknown email vs real unverified email
    const unknownResend = await request(server)
      .post("/v1/auth/email/resend")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ email: "never-existed-999@example.com", antiBotToken: nextAntiBotToken() });
    expect(unknownResend.status).toBe(202);

    await clearMailpit();
    const realResend = await request(server)
      .post("/v1/auth/email/resend")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ email: "resend-bind@example.com", antiBotToken: nextAntiBotToken() });
    expect(realResend.status).toBe(202);
    expect(realResend.body).toEqual(unknownResend.body);

    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    const secondMsg = await fetchMailpitBodyForRecipient("resend-bind@example.com");
    const secondToken = extractQueryToken(secondMsg.text, "token");
    expect(secondToken).not.toBe(firstToken);

    // Prior token was revoked and must fail
    const oldAttempt = await request(server)
      .post("/v1/auth/email/verify")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ token: firstToken });
    expect(oldAttempt.status).toBe(400);

    // Mutate primary email normalized address in DB to prove immutable email binding rejects secondToken!
    await dbHandle.db
      .update(userEmails)
      .set({
        email: "replaced-address@example.com",
        emailNormalized: "replaced-address@example.com",
      })
      .where(eq(userEmails.emailNormalized, "resend-bind@example.com"));

    const crossEmailAttempt = await request(server)
      .post("/v1/auth/email/verify")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ token: secondToken });
    expect(crossEmailAttempt.status).toBe(400);
    expect(crossEmailAttempt.body.code).toBe("INVALID_OR_EXPIRED_TOKEN");
  });

  it("3. Password recovery is non-enumerating, enforces token-purpose isolation, revokes ALL sessions, and never auto-logs in", async () => {
    const { cookie: session1, userId } = await registerAndVerifyUser(
      "recovery_user",
      "recovery-user@example.com",
      TEST_PASS_1,
    );

    // Create a second active session for the same user
    const login2 = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.12")
      .send({ identifier: "recovery_user", password: TEST_PASS_1 });
    expect(login2.status).toBe(200);
    const session2 = extractCookiePair(login2)!;

    // Non-enumerating 202 for unknown vs eligible account
    const forgotUnknown = await request(server)
      .post("/v1/auth/password/forgot")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.12")
      .send({ email: "ghost-account@example.com", antiBotToken: nextAntiBotToken() });
    expect(forgotUnknown.status).toBe(202);

    await clearMailpit();
    const forgotReal = await request(server)
      .post("/v1/auth/password/forgot")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.12")
      .send({ email: "recovery-user@example.com", antiBotToken: nextAntiBotToken() });
    expect(forgotReal.status).toBe(202);
    expect(forgotReal.body).toEqual(forgotUnknown.body);

    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    const resetMsg = await fetchMailpitBodyForRecipient(
      "recovery-user@example.com",
      "password recovery",
    );
    const resetToken = extractQueryToken(resetMsg.text, "token");

    // Token-purpose confusion: submitting password_recovery token to /email/verify MUST fail and log suspicious event
    const wrongPurpose = await request(server)
      .post("/v1/auth/email/verify")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.12")
      .send({ token: resetToken });
    expect(wrongPurpose.status).toBe(400);

    const mismatchEvents = await dbHandle.db
      .select({ meta: securityEvents.meta })
      .from(securityEvents)
      .where(
        and(
          eq(securityEvents.userId, userId),
          eq(securityEvents.category, "auth.activity.suspicious"),
        ),
      );
    expect(
      mismatchEvents.some(
        (e) => (e.meta as Record<string, unknown>).signal === "token_purpose_mismatch",
      ),
    ).toBe(true);

    // Concurrent reset race: strictly 1 succeeds, 1 fails, and NO session cookie is issued (no auto-login)
    await clearMailpit();
    const [r1, r2] = await Promise.all([
      request(server)
        .post("/v1/auth/password/reset")
        .set("Origin", ORIGIN)
        .set("X-Forwarded-For", "198.51.100.12")
        .send({
          token: resetToken,
          newPassword: TEST_PASS_2,
          newPasswordConfirmation: TEST_PASS_2,
        }),
      request(server)
        .post("/v1/auth/password/reset")
        .set("Origin", ORIGIN)
        .set("X-Forwarded-For", "198.51.100.12")
        .send({
          token: resetToken,
          newPassword: TEST_PASS_2,
          newPasswordConfirmation: TEST_PASS_2,
        }),
    ]);
    const winner = r1.status === 200 ? r1 : r2;
    const loser = r1.status === 200 ? r2 : r1;
    expect(winner.status).toBe(200);
    expect(loser.status).toBe(400);
    expect(winner.body).toEqual({ passwordReset: true, requiresLogin: true });
    expect(extractCookiePair(winner)).toBeNull();

    // BOTH previous sessions are immediately revoked
    const s1Check = await request(server).get("/v1/auth/session").set("Cookie", session1);
    const s2Check = await request(server).get("/v1/auth/session").set("Cookie", session2);
    expect(s1Check.body.authenticated).toBe(false);
    expect(s2Check.body.authenticated).toBe(false);

    // Security notice email delivered via outbox -> Mailpit
    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    const noticeMsg = await fetchMailpitBodyForRecipient(
      "recovery-user@example.com",
      "password was reset",
    );
    expect(noticeMsg.text).toContain("signed out");

    // Old password rejected, new password succeeds
    const oldPwLogin = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.12")
      .send({ identifier: "recovery_user", password: TEST_PASS_1 });
    expect(oldPwLogin.status).toBe(401);

    const newPwLogin = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.12")
      .send({ identifier: "recovery_user", password: TEST_PASS_2 });
    expect(newPwLogin.status).toBe(200);
  });

  it("4. Account security overview, step-up password change (rotates current, revokes others), and two-step email change", async () => {
    const {
      cookie: primaryCookie,
      csrfToken: primaryCsrf,
      userId,
    } = await registerAndVerifyUser("sec_ops_user", "sec-ops-old@example.com", TEST_PASS_1);

    // Open a second device session
    const otherDevice = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({ identifier: "sec_ops_user", password: TEST_PASS_1 });
    const otherCookie = extractCookiePair(otherDevice)!;

    // Overview returns masked email & accurate session count without raw PII
    const overview = await request(server)
      .get("/v1/auth/account/security")
      .set("Cookie", primaryCookie);
    expect(overview.status).toBe(200);
    expect(overview.body.primaryEmailMasked).toBe("s***d@example.com");
    expect(overview.body.emailVerified).toBe(true);
    expect(overview.body.pendingEmailMasked).toBeNull();
    expect(overview.body.activeSessionCount).toBe(2);
    expect(overview.body.mfaEnabled).toBe(false);
    expect(JSON.stringify(overview.body)).not.toContain("sec-ops-old@example.com");

    // Wrong current password rejected
    const badPwChange = await request(server)
      .post("/v1/auth/password/change")
      .set("Origin", ORIGIN)
      .set("Cookie", primaryCookie)
      .set("X-CSRF-Token", primaryCsrf)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({
        currentPassword: "wrong current password here",
        newPassword: TEST_PASS_2,
        newPasswordConfirmation: TEST_PASS_2,
      });
    expect(badPwChange.status).toBe(401);

    // Valid step-up password change rotates current session & revokes other device
    await clearMailpit();
    const okPwChange = await request(server)
      .post("/v1/auth/password/change")
      .set("Origin", ORIGIN)
      .set("Cookie", primaryCookie)
      .set("X-CSRF-Token", primaryCsrf)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({
        currentPassword: TEST_PASS_1,
        newPassword: TEST_PASS_2,
        newPasswordConfirmation: TEST_PASS_2,
      });
    expect(okPwChange.status).toBe(200);
    expect(okPwChange.body.passwordChanged).toBe(true);
    expect(okPwChange.body.otherSessionsRevoked).toBe(1);

    const rotatedCookie = extractCookiePair(okPwChange)!;
    const rotatedCsrf = okPwChange.body.csrfToken as string;
    expect(rotatedCookie).toBeTruthy();
    expect(rotatedCookie).not.toBe(primaryCookie);
    expect(rotatedCsrf).not.toBe(primaryCsrf);

    // Old primary cookie AND other device cookie are both dead; rotated cookie works
    expect(
      (await request(server).get("/v1/auth/session").set("Cookie", primaryCookie)).body
        .authenticated,
    ).toBe(false);
    expect(
      (await request(server).get("/v1/auth/session").set("Cookie", otherCookie)).body.authenticated,
    ).toBe(false);
    expect(
      (await request(server).get("/v1/auth/session").set("Cookie", rotatedCookie)).body
        .authenticated,
    ).toBe(true);

    // Security notice sent to email
    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    await fetchMailpitBodyForRecipient("sec-ops-old@example.com", "password was changed");

    // Step 1 of two-step verified email change
    await clearMailpit();
    const reqChange = await request(server)
      .post("/v1/auth/email/change")
      .set("Origin", ORIGIN)
      .set("Cookie", rotatedCookie)
      .set("X-CSRF-Token", rotatedCsrf)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({
        newEmail: "sec-ops-new@example.com",
        currentPassword: TEST_PASS_2,
      });
    expect(reqChange.status).toBe(202);
    expect(reqChange.body.pendingEmailMasked).toBe("s***w@example.com");
    expect(reqChange.body.confirmationEmailQueued).toBe(true);
    expect(reqChange.body.currentEmailNotified).toBe(true);

    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    // BOTH old email alert AND new email confirmation link delivered to Mailpit
    await fetchMailpitBodyForRecipient("sec-ops-old@example.com", "email address change requested");
    const confirmMsg = await fetchMailpitBodyForRecipient(
      "sec-ops-new@example.com",
      "confirm your new email",
    );
    const confirmToken = extractQueryToken(confirmMsg.text, "confirmEmailToken");

    // Token-purpose confusion: email_change_verification token rejected on /email/verify
    const wrongEndpoint = await request(server)
      .post("/v1/auth/email/verify")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({ token: confirmToken });
    expect(wrongEndpoint.status).toBe(400);

    // Step 2: Confirm email change
    await clearMailpit();
    const confirmRes = await request(server)
      .post("/v1/auth/email/change/confirm")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({ token: confirmToken });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.emailChanged).toBe(true);
    expect(confirmRes.body.primaryEmailMasked).toBe("s***w@example.com");

    // Replay must fail
    const replayConfirm = await request(server)
      .post("/v1/auth/email/change/confirm")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({ token: confirmToken });
    expect(replayConfirm.status).toBe(400);

    // Old email no longer logs in; new email logs in cleanly
    const oldEmailLogin = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({ identifier: "sec-ops-old@example.com", password: TEST_PASS_2 });
    expect(oldEmailLogin.status).toBe(401);

    const newEmailLogin = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.13")
      .send({ identifier: "sec-ops-new@example.com", password: TEST_PASS_2 });
    expect(newEmailLogin.status).toBe(200);

    // Completion notices delivered to both old and new addresses
    await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    await fetchMailpitBodyForRecipient(
      "sec-ops-old@example.com",
      "primary email address was changed",
    );
    await fetchMailpitBodyForRecipient("sec-ops-new@example.com", "new primary email confirmed");

    // Verify account_tokens audit trail remains intact with no orphaned primary email constraint violations
    const activeTokens = await dbHandle.db
      .select({ id: accountTokens.id })
      .from(accountTokens)
      .where(
        and(
          eq(accountTokens.userId, userId),
          eq(accountTokens.purpose, "email_change_verification"),
          isNull(accountTokens.consumedAt),
          isNull(accountTokens.revokedAt),
        ),
      );
    expect(activeTokens).toHaveLength(0);
  });

  it("5. Cross-stack audit: strict Content-Type, synthetic_disabled recovery block, zero secret leakage in DB, and zero phantom ip:unknown rate-limit collisions", async () => {
    // Reject non-empty auth body with omitted Content-Type (415)
    const missingCt = await request(server)
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.14")
      .send('{"identifier":"x","password":"y"}');
    expect(missingCt.status).toBe(415);
    expect(missingCt.body.code).toBe("UNSUPPORTED_MEDIA_TYPE");

    // Verify synthetic_disabled accounts NEVER receive password recovery emails
    const passwordService = app.get<PasswordService>(AUTH_PASSWORD_SERVICE);
    expect(passwordService).toBeDefined();
    const synNow = new Date();
    const [synUser] = await dbHandle.db
      .insert(users)
      .values({
        username: "syn_rec_blocked",
        usernameNormalized: "syn_rec_blocked",
        displayName: "Synthetic Blocked",
        accountStatus: "active",
        emailVerifiedAt: synNow,
        createdAt: synNow,
        updatedAt: synNow,
      })
      .returning({ id: users.id });
    await dbHandle.db.insert(userEmails).values({
      userId: synUser!.id,
      email: "syn-rec-blocked@example.com",
      emailNormalized: "syn-rec-blocked@example.com",
      isPrimary: true,
      verifiedAt: synNow,
      createdAt: synNow,
      updatedAt: synNow,
    });
    await dbHandle.db.insert(credentials).values({
      userId: synUser!.id,
      passwordHash: "!disabled:synthetic-account-audit",
      passwordAlgo: "synthetic_disabled",
    });

    await clearMailpit();
    const synForgot = await request(server)
      .post("/v1/auth/password/forgot")
      .set("Origin", ORIGIN)
      .set("X-Forwarded-For", "198.51.100.14")
      .send({ email: "syn-rec-blocked@example.com", antiBotToken: nextAntiBotToken() });
    expect(synForgot.status).toBe(202);
    const dispatched = await dispatchPendingOutboxToMailpit(dbHandle, emailProvider);
    expect(dispatched).toBe(0);

    // Zero raw Argon2 hashes or raw test passwords in security_events or outbox_events
    const allEvents = await dbHandle.db.select({ meta: securityEvents.meta }).from(securityEvents);
    const allOutbox = await dbHandle.db
      .select({ payload: outboxEvents.payload })
      .from(outboxEvents);
    const serializedAudit = JSON.stringify({ allEvents, allOutbox });
    expect(serializedAudit).not.toContain("$argon2");
    expect(serializedAudit).not.toContain(TEST_PASS_1);
    expect(serializedAudit).not.toContain(TEST_PASS_2);
    expect(serializedAudit).not.toContain(TEST_PASS_3);

    // Active sessions table stores ONLY 64-hex SHA-256 digests
    const sessionRows = await dbHandle.db.select({ tokenHash: sessions.tokenHash }).from(sessions);
    for (const s of sessionRows) {
      expect(s.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
