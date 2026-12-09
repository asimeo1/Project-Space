import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import { loadServerConfig } from "@retro-social/config";
import { AppModule } from "../app.module.js";
import { RequestIdMiddleware } from "../request-id.middleware.js";
import { PasswordPolicyError, PasswordService } from "./password.service.js";
import { TokenService } from "./token.service.js";
import {
  CookieService,
  LOCAL_DEV_SESSION_COOKIE_NAME,
  PROD_SESSION_COOKIE_NAME,
} from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import {
  classifyLoginIdentifier,
  validateAndNormalizeEmail,
  validateDisplayName,
  validateUsernameCandidate,
} from "./identity-policy.js";
import { resolveTrustedClientIp, resolveTrustedCountryApprox } from "./client-ip.js";
import { sanitizeSafeRedirectPath, summarizeUserAgent } from "./redirect.js";
import {
  emailVerifyRequestSchema,
  passwordResetRequestSchema,
  registerRequestSchema,
} from "./contracts/auth.contracts.js";
import {
  AUTH_SECURITY_EVENT_SCHEMAS,
  validateAuthSecurityEventMeta,
  type AuthSecurityEventCategory,
} from "./security-events.js";
import {
  LocalTestAntiBotProvider,
  TurnstileAntiBotProvider,
  UnconfiguredAntiBotProvider,
} from "./providers/antibot.provider.js";
import {
  InMemoryCaptureEmailProvider,
  LocalMailpitEmailProvider,
  UnconfiguredEmailProvider,
} from "./providers/email.provider.js";
import {
  DobOnlyAgeAssuranceProvider,
  HibpKAnonymityBreachedPasswordChecker,
  LocalTestAgeAssuranceStub,
} from "./providers/security-boundaries.js";

const FAST_TEST_ARGON2 = {
  memoryKiB: 19_456,
  timeCost: 2,
  parallelism: 1,
  maxConcurrency: 2,
  minPasswordLength: 12,
  maxPasswordLength: 128,
  maxPasswordBytes: 1024,
};

describe("PasswordService (Argon2id)", () => {
  it("hashes and verifies valid passwords, detects outdated parameters, and uses unique salts", async () => {
    const svc = new PasswordService(FAST_TEST_ARGON2);
    const h1 = await svc.hashPassword("correct-horse-battery-staple");
    const h2 = await svc.hashPassword("correct-horse-battery-staple");
    expect(h1).not.toBe(h2);
    expect(h1).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);

    const ok = await svc.verifyPassword("correct-horse-battery-staple", "argon2id", h1);
    expect(ok).toEqual({ valid: true, needsRehash: false });

    const wrong = await svc.verifyPassword("wrong-horse-battery-staple", "argon2id", h1);
    expect(wrong).toEqual({ valid: false, needsRehash: false });

    const upgradedSvc = new PasswordService({
      ...FAST_TEST_ARGON2,
      memoryKiB: 65_536,
      timeCost: 3,
    });
    const upgradeCheck = await upgradedSvc.verifyPassword(
      "correct-horse-battery-staple",
      "argon2id",
      h1,
    );
    expect(upgradeCheck).toEqual({ valid: true, needsRehash: true });
  });

  it("enforces explicit password length and byte limits without silent truncation", async () => {
    const svc = new PasswordService(FAST_TEST_ARGON2);
    await expect(svc.hashPassword("short-11chr")).rejects.toBeInstanceOf(PasswordPolicyError);
    await expect(svc.hashPassword("a".repeat(129))).rejects.toThrow(/128 characters/);

    const tightBytes = new PasswordService({ ...FAST_TEST_ARGON2, maxPasswordBytes: 128 });
    // 40 emoji characters are <= 128 codepoints but 160 UTF-8 bytes
    await expect(tightBytes.hashPassword("😀".repeat(40))).rejects.toThrow(/byte limit/);
  });

  it("never authenticates synthetic_disabled fixtures or malformed hashes", async () => {
    const svc = new PasswordService(FAST_TEST_ARGON2);
    const res1 = await svc.verifyPassword(
      "any-candidate-password",
      "synthetic_disabled",
      "!disabled:dev_seed_fixture_01",
    );
    expect(res1).toEqual({ valid: false, needsRehash: false });

    const res2 = await svc.verifyPassword(
      "any-candidate-password",
      "argon2id",
      "!disabled:dev_seed_fixture_01",
    );
    expect(res2).toEqual({ valid: false, needsRehash: false });
  });
});

describe("TokenService, CookieService & CsrfService", () => {
  it("generates 256-bit tokens, hashes to canonical SHA-256, and enforces session expiries", () => {
    const tokens = new TokenService();
    const t = tokens.generateOpaqueToken();
    expect(t.rawToken.length).toBeGreaterThanOrEqual(43);
    expect(t.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens.hashToken(t.rawToken)).toBe(t.tokenHash);
    expect(tokens.constantTimeEqualDigests(t.tokenHash, tokens.hashToken(t.rawToken))).toBe(true);
    expect(tokens.constantTimeEqualDigests(t.tokenHash, "0".repeat(64))).toBe(false);
    expect(() => tokens.generateOpaqueToken(16)).toThrow(/256 bits/);

    const now = new Date("2026-12-09T12:00:00.000Z");
    const sched = tokens.computeSessionExpirations(now, "standard", {
      idleTtlSeconds: 3600,
      absoluteTtlSeconds: 86400,
      restrictedIdleTtlSeconds: 600,
      restrictedAbsoluteTtlSeconds: 3600,
      stepUpWindowSeconds: 900,
      lastSeenUpdateThrottleSeconds: 300,
    });
    expect(tokens.isSessionActive({ revokedAt: null, ...sched }, now)).toBe(true);
    expect(tokens.isSessionActive({ revokedAt: now, ...sched }, now)).toBe(false);
    expect(
      tokens.isSessionActive({ revokedAt: null, ...sched }, new Date(now.getTime() + 3601 * 1000)),
    ).toBe(false);
    expect(tokens.isRecentAuthValid(now, new Date(now.getTime() + 600 * 1000), 900)).toBe(true);
    expect(tokens.isRecentAuthValid(now, new Date(now.getTime() + 901 * 1000), 900)).toBe(false);
  });

  it("enforces __Host- production cookies, isolates local HTTP exception, and rejects cookie smuggling", () => {
    const prodCookies = new CookieService({
      public: {
        appEnv: "production",
        brandDisplayName: "",
        brandSlogan: "",
        publicOrigin: "https://www.example.com",
        apiPublicPath: "/api",
        sandboxOrigin: "https://sandbox.example.net",
      },
      cookieSecure: true,
      cookieSameSite: "lax",
    });
    expect(prodCookies.descriptor.name).toBe(PROD_SESSION_COOKIE_NAME);
    const token = new TokenService().generateOpaqueToken().rawToken;
    const header = prodCookies.serializeSetCookie(token, 3600);
    expect(header).toContain(`${PROD_SESSION_COOKIE_NAME}=${token}`);
    expect(header).toContain("Secure");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).not.toMatch(/Domain=/i);

    // Duplicate session cookie smuggling fails closed
    expect(
      prodCookies.extractSessionCookie(
        `${PROD_SESSION_COOKIE_NAME}=${token}; ${PROD_SESSION_COOKIE_NAME}=${token}`,
      ),
    ).toBeNull();
    expect(prodCookies.extractSessionCookie(`other=1; ${PROD_SESSION_COOKIE_NAME}=${token}`)).toBe(
      token,
    );

    // Non-local insecure cookie fails closed
    expect(
      () =>
        new CookieService({
          public: {
            appEnv: "production",
            brandDisplayName: "",
            brandSlogan: "",
            publicOrigin: "https://www.example.com",
            apiPublicPath: "/api",
            sandboxOrigin: "https://sandbox.example.net",
          },
          cookieSecure: false,
          cookieSameSite: "lax",
        }),
    ).toThrow(/Secure=true/i);

    const localCookies = new CookieService({
      public: {
        appEnv: "local",
        brandDisplayName: "",
        brandSlogan: "",
        publicOrigin: "http://app.project-space.local:3000",
        apiPublicPath: "/api",
        sandboxOrigin: "http://sandbox.project-space.local:3005",
      },
      cookieSecure: false,
      cookieSameSite: "lax",
    });
    expect(localCookies.descriptor.name).toBe(LOCAL_DEV_SESSION_COOKIE_NAME);
  });

  it("verifies session-bound CSRF tokens and same-origin headers", () => {
    const csrf = new CsrfService("a".repeat(48));
    const sid = "11111111-1111-4111-8111-111111111111";
    const tok = csrf.generateTokenForSession(sid);
    expect(csrf.verifyTokenForSession(sid, tok)).toBe(true);
    expect(csrf.verifyTokenForSession("22222222-2222-4222-8222-222222222222", tok)).toBe(false);
    expect(csrf.verifyTokenForSession(sid, "bad")).toBe(false);

    expect(
      csrf.verifySameOrigin({
        method: "GET",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(true);
    expect(
      csrf.verifySameOrigin({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "same-origin",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(true);
    expect(
      csrf.verifySameOrigin({
        method: "POST",
        origin: "https://evil.example",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);
    expect(
      csrf.verifySameOrigin({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "cross-site",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);
  });
});

describe("Identity policy, client IP, redirect, and UA summary", () => {
  it("enforces strict ASCII usernames, blocks homoglyphs/reserved/impersonation, and preserves email aliases", () => {
    expect(validateUsernameCandidate("Retro_User05")).toEqual({
      ok: true,
      username: "Retro_User05",
      usernameNormalized: "retro_user05",
    });
    // Cyrillic 'а' homoglyph rejected
    expect(validateUsernameCandidate("\u0430lice_01").ok).toBe(false);
    // Fullwidth 'Ａ' rejected
    expect(validateUsernameCandidate("\uFF21lice_01").ok).toBe(false);
    // Reserved & impersonation rejected
    expect(validateUsernameCandidate("admin").ok).toBe(false);
    expect(validateUsernameCandidate("cool_moderator").ok).toBe(false);
    expect(validateUsernameCandidate("official_space").ok).toBe(false);
    expect(validateUsernameCandidate("_leading").ok).toBe(false);
    expect(validateUsernameCandidate("double__under").ok).toBe(false);

    // Display name allows Unicode but rejects bidi override
    expect(validateDisplayName("Alex ✦ 2005").ok).toBe(true);
    expect(validateDisplayName("bad\u202Ename").ok).toBe(false);

    // Email preserves Gmail dots & +alias without provider merging
    expect(validateAndNormalizeEmail("  A.User+tag@Gmail.COM  ")).toEqual({
      ok: true,
      email: "A.User+tag@Gmail.COM",
      emailNormalized: "a.user+tag@gmail.com",
    });
    expect(validateAndNormalizeEmail("not-an-email").ok).toBe(false);
    expect(validateAndNormalizeEmail("a@b").ok).toBe(false);

    expect(classifyLoginIdentifier("Retro_User05")).toEqual({
      kind: "username",
      normalized: "retro_user05",
    });
    expect(classifyLoginIdentifier("User@Example.COM")).toEqual({
      kind: "email",
      normalized: "user@example.com",
    });
  });

  it("ignores spoofed proxy headers when trustedProxyHops is 0 and sanitizes redirects", () => {
    const spoofedReq = {
      headers: {
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "cf-ipcountry": "DE",
      },
      socket: { remoteAddress: "::ffff:127.0.0.1" },
    };
    expect(resolveTrustedClientIp(spoofedReq, 0)).toBe("127.0.0.1");
    expect(resolveTrustedCountryApprox(spoofedReq, 0)).toBeNull();
    expect(resolveTrustedClientIp(spoofedReq, 1)).toBe("5.6.7.8");
    expect(resolveTrustedCountryApprox(spoofedReq, 1)).toBe("DE");

    expect(sanitizeSafeRedirectPath("/account/security?tab=sessions")).toBe(
      "/account/security?tab=sessions",
    );
    expect(sanitizeSafeRedirectPath("//evil.example/phish")).toBe("/");
    expect(sanitizeSafeRedirectPath("/\\evil.example")).toBe("/");
    expect(sanitizeSafeRedirectPath("https://evil.example")).toBe("/");
    expect(sanitizeSafeRedirectPath("javascript:alert(1)")).toBe("/");

    expect(
      summarizeUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      ),
    ).toBe("Chrome on macOS");
    expect(summarizeUserAgent(undefined)).toBe("Unknown browser");
  });
});

describe("Contracts, 18 allowlisted security events, providers, and Stage 1C.1 boundary", () => {
  it("validates strict DTOs and rejects unknown fields or mismatched confirmations", () => {
    expect(
      registerRequestSchema.safeParse({
        username: "alice_05",
        email: "alice@example.com",
        password: "correct-horse-battery-staple",
        passwordConfirmation: "mismatch",
        dateOfBirth: "2005-05-01",
        acceptedTermsVersion: "2026-01",
        acceptedPrivacyVersion: "2026-01",
        acceptedCommunityRulesVersion: "2026-01",
        antiBotToken: "local-pass-1",
      }).success,
    ).toBe(false);

    expect(
      emailVerifyRequestSchema.safeParse({
        token: "A".repeat(43),
        extraUnexpectedField: true,
      }).success,
    ).toBe(false);

    expect(
      passwordResetRequestSchema.safeParse({
        token: "B".repeat(43),
        newPassword: "correct-horse-battery-staple",
        newPasswordConfirmation: "correct-horse-battery-staple",
      }).success,
    ).toBe(true);
  });

  it("enforces strict allowlisted metadata across all 18 auth.* security event categories", () => {
    expect(Object.keys(AUTH_SECURITY_EVENT_SCHEMAS)).toHaveLength(18);

    const valid = validateAuthSecurityEventMeta("auth.login.failed", {
      identifierKind: "email",
      reason: "invalid_credentials",
    });
    expect(valid.reason).toBe("invalid_credentials");

    // Unknown or secret-carrying metadata keys MUST be rejected
    expect(() =>
      validateAuthSecurityEventMeta("auth.login.failed", {
        identifierKind: "email",
        reason: "invalid_credentials",
        password: "leaked",
      }),
    ).toThrow();

    const categories = Object.keys(AUTH_SECURITY_EVENT_SCHEMAS) as AuthSecurityEventCategory[];
    for (const cat of categories) {
      expect(cat).toMatch(/^auth\.[a-z0-9_]+(\.[a-z0-9_]+)+$/);
    }
  });

  it("enforces fail-closed provider boundaries and blocks local adapters outside local env", async () => {
    const unconfAntiBot = new UnconfiguredAntiBotProvider();
    expect(
      await unconfAntiBot.verifyChallenge({
        token: "anything",
        remoteIp: "127.0.0.1",
        expectedHostname: "app.project-space.local",
        expectedAction: "login",
      }),
    ).toEqual({ ok: false, provider: "unconfigured", reason: "provider_unavailable" });

    expect(() => new LocalTestAntiBotProvider("production")).toThrow(/forbidden/);
    const localAntiBot = new LocalTestAntiBotProvider("local");
    const first = await localAntiBot.verifyChallenge({
      token: "local-pass-nonce1:login:app.project-space.local",
      remoteIp: "127.0.0.1",
      expectedHostname: "app.project-space.local",
      expectedAction: "login",
    });
    expect(first.ok).toBe(true);
    // Replay rejected
    const replay = await localAntiBot.verifyChallenge({
      token: "local-pass-nonce1:login:app.project-space.local",
      remoteIp: "127.0.0.1",
      expectedHostname: "app.project-space.local",
      expectedAction: "login",
    });
    expect(replay).toEqual({ ok: false, provider: "local_test", reason: "replayed_token" });

    // Turnstile validates hostname & action against mocked response
    const turnstile = new TurnstileAntiBotProvider(
      "secret-key",
      "www.example.com",
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            hostname: "wrong-host.example",
            action: "login",
            challenge_ts: new Date().toISOString(),
          }),
          { status: 200 },
        ),
    );
    expect(
      await turnstile.verifyChallenge({
        token: "cf-tok",
        remoteIp: "1.2.3.4",
        expectedHostname: "www.example.com",
        expectedAction: "login",
      }),
    ).toEqual({ ok: false, provider: "turnstile", reason: "hostname_mismatch" });

    // Email & Age Assurance local adapters blocked in production
    expect(() => new InMemoryCaptureEmailProvider("production")).toThrow(/forbidden/);
    expect(
      () => new LocalMailpitEmailProvider("local", "smtp.external.example", 1025, "a@b.local"),
    ).toThrow(/loopback/);
    await expect(
      new UnconfiguredEmailProvider().sendEmail({
        to: "a@example.com",
        subject: "test",
        textBody: "test",
        template: "security_notice",
        idempotencyKey: "k1",
      }),
    ).rejects.toThrow(/No production email provider/);

    expect(() => new LocalTestAgeAssuranceStub("production")).toThrow(/forbidden/);
    expect(await new DobOnlyAgeAssuranceProvider().assessInitialRegistration()).toEqual({
      provider: "dob_only_unverified",
      status: "self_declared",
      confidence: null,
    });

    // HIBP k-anonymity sends only 5-char SHA-1 prefix
    let requestedUrl = "";
    const hibp = new HibpKAnonymityBreachedPasswordChecker(async (url) => {
      requestedUrl = String(url);
      // SHA-1("password123456") = 0C7A... -> test matching suffix
      return new Response("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:5\n", { status: 200 });
    });
    const breachRes = await hibp.checkPassword("unique-unbreached-passphrase-2026");
    expect(requestedUrl).toMatch(/^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/);
    expect(breachRes.checked).toBe(true);
    expect(breachRes.breached).toBe(false);
  });

  it("sanitizes hostile X-Request-Id headers and exposes zero functional auth routes in Stage 1C.1", async () => {
    const config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL:
        "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev",
      REDIS_URL: "redis://:local_dev_only_redis@127.0.0.1:6379",
      SESSION_SECRET: "local_dev_only_but_long_enough_secret_value_32",
      PUBLIC_ORIGIN: "http://app.project-space.local:3000",
      SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
      S3_ENDPOINT: "http://127.0.0.1:9090",
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      CORS_ORIGINS: "http://app.project-space.local:3000",
      PUBLIC_REGISTRATION_ENABLED: "false",
    });
    const app = await NestFactory.create(AppModule.forRoot(config), { logger: false });
    app.setGlobalPrefix("v1");
    app.use(new RequestIdMiddleware().use.bind(new RequestIdMiddleware()));
    await app.init();

    try {
      const healthRes = await request(app.getHttpServer())
        .get("/v1/health")
        .set("x-request-id", "invalid header with spaces & $secret")
        .expect(200);
      expect(healthRes.headers["x-request-id"]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
      expect(healthRes.headers["x-request-id"]).not.toContain("invalid header");

      // Stage 1C.1 MUST NOT expose functional registration, login, or password recovery routes yet
      await request(app.getHttpServer()).post("/v1/auth/register").send({}).expect(404);
      await request(app.getHttpServer()).post("/v1/auth/login").send({}).expect(404);
      await request(app.getHttpServer()).post("/v1/auth/password/forgot").send({}).expect(404);
    } finally {
      await app.close();
    }
  });
});
