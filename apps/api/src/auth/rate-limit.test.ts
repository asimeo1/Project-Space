import { describe, expect, it } from "vitest";
import type Redis from "ioredis";
import {
  AuthRateLimitService,
  RateLimitConfigurationError,
  RateLimitUnavailableError,
  buildRateLimitRedisKey,
} from "./rate-limit.service.js";

const DEFAULT_LIMITS = {
  registerPerIpHour: 10,
  loginPerIpHour: 30,
  loginPerIdentifier15m: 10,
  failedPasswordPerIdentifier15m: 8,
  passwordResetPerIpHour: 5,
  passwordResetPerIdentifierHour: 3,
  passwordResetSubmitPerIpHour: 20,
  emailVerifyPerIpHour: 20,
  emailVerifySubmitPerIpHour: 20,
  sessionCreatePerIpHour: 30,
  sensitiveChangePerAccountHour: 5,
  globalAuthPerMinute: 600,
};

const TEST_RL_SECRET = "test_only_rate_limit_hmac_secret_value_at_least_32_chars";
const OTHER_RL_SECRET = "different_rate_limit_hmac_secret_value_at_least_32_chars";

describe("AuthRateLimitService (unit)", () => {
  it("uses domain-separated HMAC-SHA256 with dedicated secret, preserves normalization, and isolates controls/secrets", () => {
    const k1 = buildRateLimitRedisKey(
      "login",
      "identifier",
      "  Alice@Example.COM ",
      TEST_RL_SECRET,
    );
    const k2 = buildRateLimitRedisKey("login", "identifier", "alice@example.com", TEST_RL_SECRET);
    expect(k1).toBe(k2);
    expect(k1).not.toContain("alice");
    expect(k1).not.toContain("example.com");
    expect(k1).toMatch(/^ps:rl:v2:login:identifier:[0-9a-f]{32}$/);

    // Domain separation: different control produces an unlinkable digest for the same identifier
    const kOtherControl = buildRateLimitRedisKey(
      "password_recovery_request",
      "identifier",
      "alice@example.com",
      TEST_RL_SECRET,
    );
    expect(kOtherControl.split(":").pop()).not.toBe(k1.split(":").pop());

    // Secret rotation produces distinct keys
    const kRotated = buildRateLimitRedisKey(
      "login",
      "identifier",
      "alice@example.com",
      OTHER_RL_SECRET,
    );
    expect(kRotated).not.toBe(k1);

    // Rejects short/missing key secret
    expect(() =>
      buildRateLimitRedisKey("login", "identifier", "alice@example.com", "short"),
    ).toThrow(RateLimitConfigurationError);
  });

  it("constructs properly ordered buckets across all 9 controls and avoids double-charging global_auth on secondary controls", () => {
    const fakeRedis = {} as Redis;
    const svc = new AuthRateLimitService(fakeRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
    const primaryControls = [
      "register",
      "login",
      "password_recovery_request",
      "email_verification_request",
      "email_verification_submit",
      "password_recovery_submit",
      "sensitive_account_change",
    ] as const;

    for (const control of primaryControls) {
      const buckets = svc.buildBucketsForControl(control, {
        ip: "203.0.113.10",
        normalizedIdentifier: "alice@example.com",
        accountId: "11111111-1111-4111-8111-111111111111",
        sessionId: "22222222-2222-4222-8222-222222222222",
      });
      // Global ceiling MUST be first, and any identifier bucket MUST come after global & IP
      expect(buckets[0]!.control).toBe("global_auth");
      const ipIdx = buckets.findIndex((b) => b.dimension === "ip");
      const idIdx = buckets.findIndex((b) => b.dimension === "identifier");
      if (ipIdx !== -1 && idIdx !== -1) {
        expect(ipIdx).toBeLessThan(idIdx);
      }
    }

    // Secondary in-request controls omit global_auth by default to prevent double consumption
    for (const secondary of ["failed_password", "session_create"] as const) {
      const buckets = svc.buildBucketsForControl(secondary, {
        ip: "203.0.113.10",
        normalizedIdentifier: "alice@example.com",
        accountId: "11111111-1111-4111-8111-111111111111",
      });
      expect(buckets.some((b) => b.control === "global_auth")).toBe(false);
    }
  });

  it("validates bucket parameters and bucket ordering strictly before touching Redis", async () => {
    let evalCalled = false;
    const spyRedis = {
      eval: async () => {
        evalCalled = true;
        return [1, 1, 0];
      },
    } as unknown as Redis;
    const svc = new AuthRateLimitService(spyRedis, DEFAULT_LIMITS, TEST_RL_SECRET);

    await expect(
      svc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "   ",
        limit: 10,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitConfigurationError);

    await expect(
      svc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.10",
        limit: 0,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitConfigurationError);

    await expect(
      svc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.10",
        limit: Number.NaN,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitConfigurationError);

    // Misordered buckets (identifier before global_auth) rejected
    await expect(
      svc.consumeBuckets([
        {
          control: "login",
          dimension: "identifier",
          subject: "alice",
          limit: 10,
          windowSeconds: 60,
        },
        {
          control: "global_auth",
          dimension: "global",
          subject: "all",
          limit: 600,
          windowSeconds: 60,
        },
      ]),
    ).rejects.toBeInstanceOf(RateLimitConfigurationError);

    expect(evalCalled).toBe(false);
  });

  it("rejects malformed Lua responses, enforces bounded deadlines, and fails closed on Redis errors", async () => {
    const malformedPayloads: unknown[] = [
      null,
      "OK",
      [1, 2],
      [1, 2, 0, 99],
      [2, 0, 0],
      [-1, 0, 0],
      [1, -1, 0],
      [1, 999, 0], // remaining > limit
      [1, 1, 500], // allowed with non-zero retryAfterMs
      ["not-a-number", 0, 0],
      [0, 0, 999_999_999], // retryAfterMs > windowMs
    ];

    for (const payload of malformedPayloads) {
      const badRedis = { eval: async () => payload } as unknown as Redis;
      const svc = new AuthRateLimitService(badRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
      await expect(
        svc.consumeSingleBucket({
          control: "login",
          dimension: "ip",
          subject: "203.0.113.10",
          limit: 5,
          windowSeconds: 60,
        }),
        `Should reject payload ${JSON.stringify(payload)}`,
      ).rejects.toBeInstanceOf(RateLimitUnavailableError);
    }

    // Bounded command deadline rejects hung Redis eval cleanly
    const hungRedis = {
      eval: () => new Promise(() => {}),
    } as unknown as Redis;
    const timeoutSvc = new AuthRateLimitService(hungRedis, DEFAULT_LIMITS, TEST_RL_SECRET, {
      commandTimeoutMs: 30,
    });
    await expect(
      timeoutSvc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.10",
        limit: 5,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitUnavailableError);
  });

  it("charges global_auth at most once per requestScope across multi-control invocations", async () => {
    const executedKeys: string[] = [];
    const mockRedis = {
      eval: async (_script: string, _numKeys: number, key: string) => {
        executedKeys.push(key);
        return [1, 4, 0];
      },
    } as unknown as Redis;

    const svc = new AuthRateLimitService(mockRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
    const requestScope = svc.createRequestScope();

    await svc.consumeControl(
      "login",
      { ip: "203.0.113.10", normalizedIdentifier: "alice@example.com" },
      { requestScope },
    );
    await svc.consumeControl(
      "failed_password",
      {
        normalizedIdentifier: "alice@example.com",
        accountId: "11111111-1111-4111-8111-111111111111",
      },
      { requestScope },
    );
    await svc.consumeControl("session_create", { ip: "203.0.113.10" }, { requestScope });

    const globalHits = executedKeys.filter((k) => k.includes(":global_auth:global:"));
    expect(globalHits).toHaveLength(1);
  });
});
