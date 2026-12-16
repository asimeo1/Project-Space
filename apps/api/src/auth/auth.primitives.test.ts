import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import { loadServerConfig } from "@retro-social/config";
import type { DbHandle } from "@retro-social/db/client";
import { AppModule } from "../app.module.js";
import { APP_DB_HANDLE } from "../tokens.js";
import { AUTH_DB_HANDLE } from "./auth.tokens.js";
import { RequestIdMiddleware } from "../request-id.middleware.js";
import {
  BoundedSemaphore,
  PasswordHashOverloadError,
  PasswordPolicyError,
  PasswordService,
  validateStoredArgon2Phc,
  type PasswordSecurityDiagnostic,
} from "./password.service.js";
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
  loginRequestSchema,
  passwordChangeRequestSchema,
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
  MfaVerificationNotImplementedError,
  Phase1CMfaBoundaryEvaluator,
} from "./providers/security-boundaries.js";

const FAST_TEST_ARGON2 = {
  memoryKiB: 19_456,
  timeCost: 2,
  parallelism: 1,
  maxConcurrency: 2,
  maxQueueWaitMs: 2_000,
  maxVerifyMemoryKiB: 131_072,
  maxVerifyTimeCost: 6,
  maxVerifyParallelism: 4,
  minPasswordLength: 15,
  maxPasswordLength: 128,
  maxPasswordBytes: 1024,
};

const VALID_SALT_B64 = Buffer.alloc(16, 0x41).toString("base64").replace(/=+$/, "");
const VALID_HASH_B64 = Buffer.alloc(32, 0x42).toString("base64").replace(/=+$/, "");

describe("PasswordService (Argon2id hardening)", () => {
  it("hashes and verifies valid 15+ char passwords, detects outdated parameters, and uses unique salts", async () => {
    const svc = new PasswordService(FAST_TEST_ARGON2);
    const h1 = await svc.hashPassword("correct-horse-battery-staple");
    const h2 = await svc.hashPassword("correct-horse-battery-staple");
    expect(h1).not.toBe(h2);
    expect(h1).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);

    const ok = await svc.verifyPassword("correct-horse-battery-staple", "argon2id", h1);
    expect(ok).toEqual({ valid: true, needsRehash: false });

    const wrong = await svc.verifyPassword("wrong-horse-battery-staple", "argon2id", h1);
    expect(wrong).toEqual({ valid: false, needsRehash: false });

    // Legitimate older hash within approved verify bounds verifies and signals needsRehash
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

  it("enforces 15-codepoint new-password minimum without composition rules while still verifying existing shorter credentials", async () => {
    const svc = new PasswordService(FAST_TEST_ARGON2);
    // 14-char new password rejected
    await expect(svc.hashPassword("fourteen-chars")).rejects.toBeInstanceOf(PasswordPolicyError);
    // 15-char lowercase-only password accepted (no arbitrary composition rules)
    const h15 = await svc.hashPassword("alllowercaseabc");
    expect((await svc.verifyPassword("alllowercaseabc", "argon2id", h15)).valid).toBe(true);

    // 129-char password rejected without silent truncation
    await expect(svc.hashPassword("a".repeat(129))).rejects.toThrow(/128 characters/);

    // Multi-byte UTF-8 byte ceiling enforced without silent truncation
    const tightBytes = new PasswordService({ ...FAST_TEST_ARGON2, maxPasswordBytes: 128 });
    await expect(tightBytes.hashPassword("😀".repeat(40))).rejects.toThrow(/byte limit/);

    // Existing legitimate credential created under a prior 12-char policy remains verifiable
    const legacyPolicySvc = new PasswordService({ ...FAST_TEST_ARGON2, minPasswordLength: 12 });
    const legacyHash = await legacyPolicySvc.hashPassword("legacy12char");
    const verifyLegacy = await svc.verifyPassword("legacy12char", "argon2id", legacyHash);
    expect(verifyLegacy).toEqual({ valid: true, needsRehash: false });
  });

  it("rejects excessive, malformed, or unsupported PHC parameters BEFORE invoking native verify() and emits hash-free diagnostics", async () => {
    const diagnostics: PasswordSecurityDiagnostic[] = [];
    const seenHashes: string[] = [];
    const verifySpy = vi.fn(
      async (stored: string | Uint8Array, _candidate: string | Uint8Array) => {
        seenHashes.push(typeof stored === "string" ? stored : Buffer.from(stored).toString("utf8"));
        return false;
      },
    );

    const svc = new PasswordService(FAST_TEST_ARGON2, {
      onSecurityDiagnostic: (d) => diagnostics.push(d),
      verifyFn: verifySpy,
    });
    await svc.warmUpDummyHash();
    verifySpy.mockClear();
    seenHashes.length = 0;

    const hostileHashes: Array<{ label: string; hash: string; expectedReason: string }> = [
      {
        label: "excessive memory cost (4 GiB)",
        hash: `$argon2id$v=19$m=4194304,t=2,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "memory_cost_out_of_bounds",
      },
      {
        label: "memory below OWASP floor",
        hash: `$argon2id$v=19$m=1024,t=2,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "memory_cost_out_of_bounds",
      },
      {
        label: "excessive time cost",
        hash: `$argon2id$v=19$m=19456,t=999,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "time_cost_out_of_bounds",
      },
      {
        label: "excessive parallelism",
        hash: `$argon2id$v=19$m=19456,t=2,p=64$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "parallelism_out_of_bounds",
      },
      {
        label: "unsupported argon2i algorithm",
        hash: `$argon2i$v=19$m=19456,t=2,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "unsupported_algorithm",
      },
      {
        label: "unsupported version v=16",
        hash: `$argon2id$v=16$m=19456,t=2,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "unsupported_version",
      },
      {
        label: "overflowing parameter integer",
        hash: `$argon2id$v=19$m=999999999999999999999,t=2,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`,
        expectedReason: "invalid_parameter_syntax",
      },
      {
        label: "padded base64 salt",
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${VALID_SALT_B64}==$${VALID_HASH_B64}`,
        expectedReason: "invalid_salt_encoding",
      },
      {
        label: "too-short salt (4 bytes)",
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${Buffer.alloc(4, 1).toString("base64").replace(/=+$/, "")}$${VALID_HASH_B64}`,
        expectedReason: "salt_length_out_of_bounds",
      },
      {
        label: "too-short digest (4 bytes)",
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${VALID_SALT_B64}$${Buffer.alloc(4, 2).toString("base64").replace(/=+$/, "")}`,
        expectedReason: "hash_length_out_of_bounds",
      },
      {
        label: "oversized PHC string (> 512 chars)",
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(300)}$${"B".repeat(300)}`,
        expectedReason: "phc_too_long",
      },
    ];

    for (const tc of hostileHashes) {
      const check = validateStoredArgon2Phc(tc.hash, {
        maxVerifyMemoryKiB: FAST_TEST_ARGON2.maxVerifyMemoryKiB,
        maxVerifyTimeCost: FAST_TEST_ARGON2.maxVerifyTimeCost,
        maxVerifyParallelism: FAST_TEST_ARGON2.maxVerifyParallelism,
      });
      expect(check.ok, tc.label).toBe(false);
      if (!check.ok) {
        expect(check.reason, tc.label).toBe(tc.expectedReason);
      }

      const res = await svc.verifyPassword("candidate-password-15", "argon2id", tc.hash);
      expect(res, tc.label).toEqual({ valid: false, needsRehash: false });
      // Hostile stored hash MUST NEVER be passed to native verify()
      expect(seenHashes, tc.label).not.toContain(tc.hash);
    }

    // Bounded dummy verify ran once per hostile input for timing balance
    expect(verifySpy).toHaveBeenCalledTimes(hostileHashes.length);
    // Diagnostics recorded without ever including any PHC string, salt, or digest
    expect(diagnostics).toHaveLength(hostileHashes.length);
    const serializedDiag = JSON.stringify(diagnostics);
    expect(serializedDiag).not.toContain("$argon2");
    expect(serializedDiag).not.toContain(VALID_SALT_B64);
    expect(serializedDiag).not.toContain(VALID_HASH_B64);
  });

  it("never authenticates synthetic_disabled fixtures", async () => {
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

  it("recovers cleanly after a failed or overloaded dummy hash initialisation and deduplicates concurrent init", async () => {
    const diagnostics: PasswordSecurityDiagnostic[] = [];
    let hashCalls = 0;
    const validPhc = `$argon2id$v=19$m=19456,t=2,p=1$${VALID_SALT_B64}$${VALID_HASH_B64}`;

    const svc = new PasswordService(FAST_TEST_ARGON2, {
      onSecurityDiagnostic: (d) => diagnostics.push(d),
      hashFn: async () => {
        hashCalls += 1;
        if (hashCalls === 1) {
          throw new Error("Simulated transient native hash failure");
        }
        await new Promise((r) => setTimeout(r, 20));
        return validPhc;
      },
      verifyFn: async () => false,
    });

    // First attempt fails -> must NOT permanently poison future calls
    await expect(svc.verifyDummy("candidate-password-15")).rejects.toThrow(
      /Simulated transient native hash failure/,
    );
    expect(diagnostics).toContainEqual({ kind: "dummy_hash_init_failed", reason: "hash_error" });

    // Concurrent follow-up calls share a single-flight initialisation and both succeed
    const [r1, r2] = await Promise.all([
      svc.verifyDummy("candidate-password-15"),
      svc.verifyDummy("another-password-15"),
    ]);
    expect(r1).toBe(false);
    expect(r2).toBe(false);
    // 1 failed attempt + 1 single-flight successful init = 2 total hash calls
    expect(hashCalls).toBe(2);

    // Subsequent calls reuse cached dummy hash without calling hashFn again
    await svc.verifyDummy("third-password-15");
    expect(hashCalls).toBe(2);
  });

  it("hardens BoundedSemaphore: strict concurrency cap, queue saturation, bounded timeout without releasing active permits, permit transfer, exception release, and recovery", async () => {
    const sem = new BoundedSemaphore(2, 2, 40);
    let currentRunning = 0;
    let peakRunning = 0;
    const releases: Array<() => void> = [];

    const startControlledTask = (shouldFail = false) =>
      sem.run(async () => {
        currentRunning += 1;
        peakRunning = Math.max(peakRunning, currentRunning);
        try {
          await new Promise<void>((resolve, reject) => {
            releases.push(() => (shouldFail ? reject(new Error("boom")) : resolve()));
          });
          return "ok";
        } finally {
          currentRunning -= 1;
        }
      });

    // Fill 2 active slots + 2 queued slots
    const active1 = startControlledTask(true); // will throw on release
    const active2 = startControlledTask(false);
    const queued1 = startControlledTask(false);
    const queued2 = startControlledTask(false);

    // Wait a tick for active tasks to enter
    await new Promise((r) => setTimeout(r, 5));
    expect(sem.getActiveCount()).toBe(2);
    expect(sem.getQueuedCount()).toBe(2);
    expect(peakRunning).toBe(2);

    // 5th arrival immediately rejected with queue_full
    try {
      await sem.run(async () => "rejected");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(PasswordHashOverloadError);
      expect((err as PasswordHashOverloadError).reason).toBe("queue_full");
    }

    // Let queued1 and queued2 time out while active1 & active2 are STILL running
    await expect(queued1).rejects.toBeInstanceOf(PasswordHashOverloadError);
    await expect(queued2).rejects.toMatchObject({
      name: "PasswordHashOverloadError",
      reason: "queue_timeout",
    });

    // CRITICAL INVARIANT: queue timeout MUST NOT release active permits while native ops still run
    expect(sem.getActiveCount()).toBe(2);
    expect(sem.getQueuedCount()).toBe(0);

    // Enqueue a fresh healthy waiter before active1 fails -> should get direct permit transfer
    const queuedHealthy = startControlledTask(false);
    expect(sem.getQueuedCount()).toBe(1);

    // Fail active1 -> permit transfers directly to queuedHealthy (active stays 2, queued becomes 0)
    releases[0]!();
    await expect(active1).rejects.toThrow("boom");
    await new Promise((r) => setTimeout(r, 5));
    expect(sem.getActiveCount()).toBe(2);
    expect(sem.getQueuedCount()).toBe(0);
    expect(peakRunning).toBe(2);

    // Complete active2 and queuedHealthy -> full clean recovery
    releases[1]!();
    releases[2]!();
    expect(await active2).toBe("ok");
    expect(await queuedHealthy).toBe("ok");
    expect(sem.getActiveCount()).toBe(0);
    expect(sem.getQueuedCount()).toBe(0);

    // Subsequent operation succeeds cleanly after recovery
    expect(await sem.run(async () => "recovered")).toBe("recovered");
    expect(sem.getActiveCount()).toBe(0);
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
      staffIdleTtlSeconds: 1800,
      staffAbsoluteTtlSeconds: 28800,
      staffStepUpWindowSeconds: 600,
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

  it("enforces __Host- production cookies, isolates local HTTP exception, and rejects all cookie smuggling variants", () => {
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

    // Duplicate session cookies (single header & split across multiple headers) fail closed
    expect(
      prodCookies.extractSessionCookie(
        `${PROD_SESSION_COOKIE_NAME}=${token}; ${PROD_SESSION_COOKIE_NAME}=${token}`,
      ),
    ).toBeNull();
    expect(
      prodCookies.extractSessionCookie([
        `${PROD_SESSION_COOKIE_NAME}=${token}`,
        `${PROD_SESSION_COOKIE_NAME}=${token}`,
      ]),
    ).toBeNull();
    // Simultaneous prod + local dev cookie names fail closed (downgrade confusion)
    expect(
      prodCookies.extractSessionCookie(
        `${PROD_SESSION_COOKIE_NAME}=${token}; ${LOCAL_DEV_SESSION_COOKIE_NAME}=${token}`,
      ),
    ).toBeNull();
    // Oversized Cookie header (> 16 KiB) fails closed
    expect(
      prodCookies.extractSessionCookie(
        `pad=${"x".repeat(17_000)}; ${PROD_SESSION_COOKIE_NAME}=${token}`,
      ),
    ).toBeNull();
    // Valid single cookie succeeds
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

  it("verifies session-bound CSRF tokens and strict same-origin validation for authenticated & unauthenticated mutations", () => {
    const csrf = new CsrfService("a".repeat(48));
    const sid = "11111111-1111-4111-8111-111111111111";
    const tok = csrf.generateTokenForSession(sid);
    expect(csrf.verifyTokenForSession(sid, tok)).toBe(true);
    expect(csrf.verifyTokenForSession("22222222-2222-4222-8222-222222222222", tok)).toBe(false);
    expect(csrf.verifyTokenForSession(sid, "bad")).toBe(false);

    // Unauthenticated login/register mutations require strict same-origin validation
    expect(
      csrf.verifyUnauthenticatedMutation({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "same-origin",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(true);
    expect(
      csrf.verifyUnauthenticatedMutation({
        method: "POST",
        origin: "null",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);
    expect(
      csrf.verifyUnauthenticatedMutation({
        method: "POST",
        origin: "https://www.example.com/smuggled-path",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);
    // Sibling subdomain (e.g. sandbox) sending Sec-Fetch-Site: same-site is rejected
    expect(
      csrf.verifyUnauthenticatedMutation({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "same-site",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);
    expect(
      csrf.verifyUnauthenticatedMutation({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "none",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);
    expect(
      csrf.verifyUnauthenticatedMutation({
        method: "POST",
        origin: "https://evil.example",
        referer: "https://www.example.com/login",
        allowedOrigins: ["https://www.example.com"],
      }).allowed,
    ).toBe(false);

    // Authenticated mutations require BOTH same-origin AND valid session-bound CSRF token
    expect(
      csrf.verifyAuthenticatedMutation({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "same-origin",
        allowedOrigins: ["https://www.example.com"],
        sessionId: sid,
        csrfToken: tok,
      }).allowed,
    ).toBe(true);
    expect(
      csrf.verifyAuthenticatedMutation({
        method: "POST",
        origin: "https://www.example.com",
        secFetchSite: "same-origin",
        allowedOrigins: ["https://www.example.com"],
        sessionId: sid,
        csrfToken: undefined,
      }).allowed,
    ).toBe(false);
  });
});

describe("Identity policy, trusted proxy IP/CF-IPCountry, redirect, and UA summary", () => {
  it("enforces strict ASCII usernames, blocks homoglyphs/reserved/impersonation, and preserves email aliases", () => {
    expect(validateUsernameCandidate("Retro_User05")).toEqual({
      ok: true,
      username: "Retro_User05",
      usernameNormalized: "retro_user05",
    });
    expect(validateUsernameCandidate("\u0430lice_01").ok).toBe(false);
    expect(validateUsernameCandidate("\uFF21lice_01").ok).toBe(false);
    expect(validateUsernameCandidate("admin").ok).toBe(false);
    expect(validateUsernameCandidate("cool_moderator").ok).toBe(false);
    expect(validateUsernameCandidate("official_space").ok).toBe(false);
    expect(validateUsernameCandidate("_leading").ok).toBe(false);
    expect(validateUsernameCandidate("double__under").ok).toBe(false);

    expect(validateDisplayName("Alex ✦ 2005").ok).toBe(true);
    expect(validateDisplayName("bad\u202Ename").ok).toBe(false);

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

  it("defends against X-Forwarded-For and CF-IPCountry spoofing and sanitizes redirects", () => {
    const spoofedReq = {
      headers: {
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "cf-ipcountry": "DE",
      },
      socket: { remoteAddress: "::FFFF:127.0.0.1" },
    };
    // trustedProxyHops = 0 ignores all proxy headers
    expect(resolveTrustedClientIp(spoofedReq, 0)).toBe("127.0.0.1");
    expect(resolveTrustedCountryApprox(spoofedReq, 0, true)).toBeNull();

    // trustedProxyHops = 1 selects rightmost trusted hop, ignores attacker leftmost 1.2.3.4
    expect(resolveTrustedClientIp(spoofedReq, 1)).toBe("5.6.7.8");

    // trustedProxyHops > chain.length refuses to trust attacker leftmost entry, falls back to socket
    const shortChainReq = {
      headers: { "X-Forwarded-For": "1.2.3.4" },
      socket: { remoteAddress: "10.0.0.5" },
    };
    expect(resolveTrustedClientIp(shortChainReq, 2)).toBe("10.0.0.5");

    // CF-IPCountry is ONLY trusted when BOTH trustedProxyHops > 0 AND trustCloudflareHeaders === true
    expect(resolveTrustedCountryApprox(spoofedReq, 1, false)).toBeNull();
    expect(resolveTrustedCountryApprox(spoofedReq, 1, true)).toBe("DE");
    expect(
      resolveTrustedCountryApprox(
        { headers: { "cf-ipcountry": ["DE", "US"] }, socket: { remoteAddress: "10.0.0.1" } },
        1,
        true,
      ),
    ).toBeNull();
    expect(
      resolveTrustedCountryApprox(
        { headers: { "cf-ipcountry": "T1" }, socket: { remoteAddress: "10.0.0.1" } },
        1,
        true,
      ),
    ).toBeNull();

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

describe("Contracts, 18 allowlisted security events, providers, DB pool check, and Stage 1C.1 boundary", () => {
  it("validates strict DTOs with 15-char new-password policy while permitting shorter existing credentials on login/change", () => {
    // 14-char new password rejected by register DTO
    expect(
      registerRequestSchema.safeParse({
        username: "alice_05",
        email: "alice@example.com",
        password: "fourteen-chars",
        passwordConfirmation: "fourteen-chars",
        dateOfBirth: "2005-05-01",
        acceptedTermsVersion: "2026-01",
        acceptedPrivacyVersion: "2026-01",
        acceptedCommunityRulesVersion: "2026-01",
        antiBotToken: "local-pass-1",
      }).success,
    ).toBe(false);

    // 15-char new password with matching confirmation accepted
    expect(
      registerRequestSchema.safeParse({
        username: "alice_05",
        email: "alice@example.com",
        password: "fifteen-char-pw",
        passwordConfirmation: "fifteen-char-pw",
        dateOfBirth: "2005-05-01",
        acceptedTermsVersion: "2026-01",
        acceptedPrivacyVersion: "2026-01",
        acceptedCommunityRulesVersion: "2026-01",
        antiBotToken: "local-pass-1",
      }).success,
    ).toBe(true);

    // Existing shorter credential still accepted on login & currentPassword
    expect(
      loginRequestSchema.safeParse({
        identifier: "alice_05",
        password: "legacy12char",
      }).success,
    ).toBe(true);
    expect(
      passwordChangeRequestSchema.safeParse({
        currentPassword: "legacy12char",
        newPassword: "brand-new-fifteen-char-passphrase",
        newPasswordConfirmation: "brand-new-fifteen-char-passphrase",
      }).success,
    ).toBe(true);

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

  it("enforces strict allowlisted metadata across all 25 auth.* security event categories", () => {
    expect(Object.keys(AUTH_SECURITY_EVENT_SCHEMAS)).toHaveLength(25);

    const mfaMeta = validateAuthSecurityEventMeta("auth.mfa.failed", {
      method: "totp",
      reason: "invalid_code",
    });
    expect(mfaMeta.reason).toBe("invalid_code");

    const rbacMeta = validateAuthSecurityEventMeta("auth.rbac.role_assigned", {
      roleKey: "moderator",
      targetUserId: "00000000-0000-4000-8000-000000000001",
    });
    expect(rbacMeta.roleKey).toBe("moderator");

    const valid = validateAuthSecurityEventMeta("auth.login.failed", {
      identifierKind: "email",
      reason: "invalid_credentials",
    });
    expect(valid.reason).toBe("invalid_credentials");

    const unsafePhc = validateAuthSecurityEventMeta("auth.activity.suspicious", {
      signal: "unsafe_stored_password_hash",
      severity: "high",
    });
    expect(unsafePhc.signal).toBe("unsafe_stored_password_hash");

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

  it("enforces fail-closed provider boundaries, strict Turnstile checks, and fail-closed Phase 1C MFA boundary", async () => {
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
    const replay = await localAntiBot.verifyChallenge({
      token: "local-pass-nonce1:login:app.project-space.local",
      remoteIp: "127.0.0.1",
      expectedHostname: "app.project-space.local",
      expectedAction: "login",
    });
    expect(replay).toEqual({ ok: false, provider: "local_test", reason: "replayed_token" });

    // Turnstile requires hostname, action, and valid challenge_ts (rejects missing fields)
    const missingFieldsTurnstile = new TurnstileAntiBotProvider(
      "secret-key",
      "www.example.com",
      async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    expect(
      await missingFieldsTurnstile.verifyChallenge({
        token: "cf-tok",
        remoteIp: "1.2.3.4",
        expectedHostname: "www.example.com",
        expectedAction: "login",
      }),
    ).toEqual({ ok: false, provider: "turnstile", reason: "hostname_mismatch" });

    const wrongActionTurnstile = new TurnstileAntiBotProvider(
      "secret-key",
      "www.example.com",
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            hostname: "www.example.com",
            action: "register",
            challenge_ts: new Date().toISOString(),
          }),
          { status: 200 },
        ),
    );
    expect(
      await wrongActionTurnstile.verifyChallenge({
        token: "cf-tok",
        remoteIp: "1.2.3.4",
        expectedHostname: "www.example.com",
        expectedAction: "login",
      }),
    ).toEqual({ ok: false, provider: "turnstile", reason: "action_mismatch" });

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
    expect(
      await new DobOnlyAgeAssuranceProvider().assessInitialRegistration({
        dateOfBirth: "1990-01-01",
      }),
    ).toEqual({
      provider: "dob_only_unverified",
      status: "self_declared",
      confidence: null,
    });

    // Fail-closed Phase 1C MFA boundary: MFA-required or staff accounts NEVER bypass MFA
    const mfa = new Phase1CMfaBoundaryEvaluator();
    expect(
      await mfa.evaluateForLogin({
        userId: "11111111-1111-4111-8111-111111111111",
        hasEnrolledMfaFactor: false,
        isStaffAccount: false,
      }),
    ).toEqual({
      status: "not_required",
      required: false,
      mfaSatisfied: false,
      reason: "no_mfa_policy",
    });
    expect(
      await mfa.evaluateForLogin({
        userId: "22222222-2222-4222-8222-222222222222",
        hasEnrolledMfaFactor: true,
        isStaffAccount: false,
      }),
    ).toEqual({
      status: "blocked_unimplemented",
      required: true,
      mfaSatisfied: false,
      reason: "user_totp_enabled",
    });
    expect(
      await mfa.evaluateForLogin({
        userId: "33333333-3333-4333-8333-333333333333",
        hasEnrolledMfaFactor: false,
        isStaffAccount: true,
      }),
    ).toEqual({
      status: "blocked_unimplemented",
      required: true,
      mfaSatisfied: false,
      reason: "staff_mfa_mandatory",
    });
    await expect(
      mfa.verifyChallenge({
        userId: "33333333-3333-4333-8333-333333333333",
        challengeToken: "any",
        code: "123456",
      }),
    ).rejects.toBeInstanceOf(MfaVerificationNotImplementedError);

    // HIBP k-anonymity sends only 5-char SHA-1 prefix
    let requestedUrl = "";
    const hibp = new HibpKAnonymityBreachedPasswordChecker(async (url) => {
      requestedUrl = String(url);
      return new Response("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:5\n", { status: 200 });
    });
    const breachRes = await hibp.checkPassword("unique-unbreached-passphrase-2026");
    expect(requestedUrl).toMatch(/^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/);
    expect(breachRes.checked).toBe(true);
    expect(breachRes.breached).toBe(false);
  });

  it("shares ONE PostgreSQL pool between AppModule and AuthModule with Phase 1B-S TLS, app schema, and clean shutdown, and protects Phase 1C auth routes", async () => {
    const config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL:
        "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev",
      REDIS_URL: "redis://:local_dev_only_redis@127.0.0.1:6379",
      SESSION_SECRET: "local_dev_only_but_long_enough_secret_value_32",
      RATE_LIMIT_KEY_SECRET: "local_dev_only_distinct_rate_limit_hmac_key_32",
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

    const appDb = app.get<DbHandle>(APP_DB_HANDLE);
    const authDb = app.get<DbHandle>(AUTH_DB_HANDLE);
    try {
      // Strictly ONE shared API DB pool (no accidental second pool)
      expect(authDb).toBe(appDb);
      expect(appDb.pool.options.max).toBe(8);
      expect(appDb.pool.options.application_name).toBe("project-space-api");
      expect(appDb.pool.options.options).toBe("-c search_path=app,pg_catalog");

      const healthRes = await request(app.getHttpServer())
        .get("/v1/health")
        .set("x-request-id", "invalid header with spaces & $secret")
        .expect(200);
      expect(healthRes.headers["x-request-id"]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
      expect(healthRes.headers["x-request-id"]).not.toContain("invalid header");

      // Stage 1C.3 routes are registered and fail closed on missing Origin (403 CSRF_ORIGIN_INVALID)
      await request(app.getHttpServer()).post("/v1/auth/email/verify").send({}).expect(403);
      await request(app.getHttpServer()).post("/v1/auth/password/forgot").send({}).expect(403);
      await request(app.getHttpServer()).post("/v1/auth/password/reset").send({}).expect(403);
      await request(app.getHttpServer()).post("/v1/auth/email/change").send({}).expect(401);

      // GET /v1/auth/session works cleanly without an authenticated cookie
      const sessionRes = await request(app.getHttpServer()).get("/v1/auth/session").expect(200);
      expect(sessionRes.body).toEqual({
        authenticated: false,
        publicRegistrationEnabled: false,
        inviteOnlyRegistrationEnabled: false,
        csrfToken: null,
        sessionScope: null,
        account: null,
      });
    } finally {
      await app.close();
    }

    // Clean shutdown closed the single shared DB pool
    expect(appDb.pool.ended).toBe(true);
  }, 30_000);

  it("enforces Phase 1B-S verified TLS on non-loopback API pool configuration without connecting to hosted DB", async () => {
    const prodConfig = loadServerConfig({
      APP_ENV: "production",
      DATABASE_URL:
        "postgresql://retro_api_runtime.exampleproj:strong_prod_pw@db.example.com:5432/postgres?sslmode=verify-full",
      REDIS_URL: "rediss://:strong_prod_redis@redis.example.com:6379",
      SESSION_SECRET: "a".repeat(48),
      RATE_LIMIT_KEY_SECRET: "b".repeat(48),
      SANDBOX_RENDER_SIGNING_SECRET: "c".repeat(48),
      MSG_SEARCH_HMAC_SECRET: "d".repeat(48),
      COOKIE_SECURE: "true",
      PUBLIC_ORIGIN: "https://www.example.com",
      SANDBOX_ORIGIN: "https://sandbox.example.net",
      API_PUBLIC_ORIGIN: "https://api.example.com",
      S3_ENDPOINT: "https://s3.example.com",
      S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
      S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
      CORS_ORIGINS: "https://www.example.com",
      PUBLIC_REGISTRATION_ENABLED: "false",
    });
    const app = await NestFactory.create(AppModule.forRoot(prodConfig), { logger: false });
    try {
      const dbHandle = app.get<DbHandle>(APP_DB_HANDLE);
      expect(dbHandle.pool.options.host).toBe("db.example.com");
      expect(dbHandle.pool.options.user).toBe("retro_api_runtime.exampleproj");
      expect(dbHandle.pool.options.options).toBe("-c search_path=app,pg_catalog");
      const ssl = dbHandle.pool.options.ssl as Record<string, unknown>;
      expect(ssl).toBeTruthy();
      expect(ssl.rejectUnauthorized).toBe(true);
      expect(ssl.servername).toBe("db.example.com");
      expect(typeof ssl.checkServerIdentity).toBe("function");
    } finally {
      await app.close();
    }
  }, 30_000);
});
