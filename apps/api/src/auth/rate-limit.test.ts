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
  mfaVerifyPerAccount15m: 10,
  mfaVerifyPerIpHour: 40,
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

  it("never allocates a shared phantom ip:unknown bucket when ip is omitted in identifier-only consumeControl calls", async () => {
    const executedKeys: string[] = [];
    const mockRedis = {
      eval: async (_script: string, _numKeys: number, key: string) => {
        executedKeys.push(key);
        return [1, 4, 0];
      },
    } as unknown as Redis;

    const svc = new AuthRateLimitService(mockRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
    const requestScope = svc.createRequestScope();

    // Stage 1 (guard): IP + global_auth
    await svc.consumeControl("login", { ip: "198.51.100.7" }, { requestScope });
    // Stage 2 (service): identifier only — MUST NOT charge any :ip: bucket again!
    await svc.consumeControl("login", { normalizedIdentifier: "alice" }, { requestScope });

    const ipHits = executedKeys.filter((k) => k.includes(":login:ip:"));
    const idHits = executedKeys.filter((k) => k.includes(":login:identifier:"));
    expect(ipHits).toHaveLength(1);
    expect(idHits).toHaveLength(1);
  });

  it("removes all temporary Redis connection listeners on repeated timeouts, handles concurrent waiters, and recovers cleanly", async () => {
    const { EventEmitter } = await import("node:events");
    const emitter = new EventEmitter();
    let evalCount = 0;

    const fakeRedis = Object.assign(emitter, {
      status: "reconnecting" as string,
      eval: async () => {
        evalCount += 1;
        return [1, 9, 0];
      },
    }) as unknown as Redis;

    const svc = new AuthRateLimitService(fakeRedis, DEFAULT_LIMITS, TEST_RL_SECRET, {
      connectTimeoutMs: 25,
      commandTimeoutMs: 50,
    });

    const bucket = {
      control: "login" as const,
      dimension: "ip" as const,
      subject: "203.0.113.55",
      limit: 10,
      windowSeconds: 60,
    };

    // 1. Prolonged connection failure with repeated deadlines: listeners MUST return to 0 after every timeout.
    for (let round = 0; round < 6; round += 1) {
      await expect(svc.consumeSingleBucket(bucket)).rejects.toBeInstanceOf(
        RateLimitUnavailableError,
      );
      expect(emitter.listenerCount("ready")).toBe(0);
      expect(emitter.listenerCount("error")).toBe(0);
      expect(emitter.listenerCount("end")).toBe(0);
      expect(emitter.listenerCount("close")).toBe(0);
    }

    // 2. Concurrent requests during a stalled connection share a single waiter (max 1 listener per event)
    // and leave 0 listeners after the shared deadline fires.
    const concurrentFails = Array.from({ length: 8 }, () => svc.consumeSingleBucket(bucket));
    expect(emitter.listenerCount("ready")).toBe(1);
    expect(emitter.listenerCount("error")).toBe(1);
    expect(emitter.listenerCount("end")).toBe(1);
    expect(emitter.listenerCount("close")).toBe(1);

    const results = await Promise.allSettled(concurrentFails);
    for (const r of results) {
      expect(r.status).toBe("rejected");
      if (r.status === "rejected") {
        expect(r.reason).toBeInstanceOf(RateLimitUnavailableError);
      }
    }
    expect(emitter.listenerCount("ready")).toBe(0);
    expect(emitter.listenerCount("error")).toBe(0);
    expect(emitter.listenerCount("end")).toBe(0);
    expect(emitter.listenerCount("close")).toBe(0);

    // 3. Successful recovery: concurrent waiters resolve when Redis emits "ready" before deadline.
    const recoveryCalls = Array.from({ length: 5 }, () => svc.consumeSingleBucket(bucket));
    expect(emitter.listenerCount("ready")).toBe(1);
    (fakeRedis as unknown as { status: string }).status = "ready";
    emitter.emit("ready");

    const recovered = await Promise.all(recoveryCalls);
    expect(recovered.every((d) => d.allowed)).toBe(true);
    expect(evalCount).toBe(5);
    expect(emitter.listenerCount("ready")).toBe(0);
    expect(emitter.listenerCount("error")).toBe(0);
    expect(emitter.listenerCount("end")).toBe(0);
    expect(emitter.listenerCount("close")).toBe(0);
  });

  it("peekFailedPassword reads without incrementing and fails closed on Redis outage", async () => {
    const scriptsExecuted: string[] = [];
    const mockRedis = {
      eval: async (script: string) => {
        scriptsExecuted.push(script);
        return [0, 0, 12_000];
      },
    } as unknown as Redis;

    const svc = new AuthRateLimitService(mockRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
    const decision = await svc.peekFailedPassword({ identifier: "alice@example.com" });
    expect(decision.allowed).toBe(false);
    expect(decision.control).toBe("failed_password");
    expect(decision.retryAfterSeconds).toBe(12);
    expect(scriptsExecuted[0]).not.toContain("ZADD");

    const brokenRedis = {
      eval: async () => {
        throw new Error("ECONNREFUSED");
      },
    } as unknown as Redis;
    const brokenSvc = new AuthRateLimitService(brokenRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
    await expect(
      brokenSvc.peekFailedPassword({ identifier: "alice@example.com" }),
    ).rejects.toBeInstanceOf(RateLimitUnavailableError);
  });
});

/**
 * Phase 12 Workstream G: staging/production must keep the same fail-closed Redis contract.
 * Config validation already rejects local Redis markers outside local/test; this suite asserts
 * the rate-limiter itself never degrades to allow-on-outage regardless of APP_ENV label.
 */
describe("Phase 12 rate-limit fail-closed (staging/production contract)", () => {
  for (const appEnv of ["staging", "production"] as const) {
    it(`${appEnv}: Redis outage remains RateLimitUnavailableError (never allow)`, async () => {
      void appEnv;
      const brokenRedis = {
        eval: async () => {
          throw new Error("READONLY You can't write against a read only replica.");
        },
      } as unknown as Redis;
      const svc = new AuthRateLimitService(brokenRedis, DEFAULT_LIMITS, TEST_RL_SECRET);
      await expect(
        svc.consumeSingleBucket({
          control: "login",
          dimension: "ip",
          subject: "198.51.100.20",
          limit: 30,
          windowSeconds: 3600,
        }),
      ).rejects.toBeInstanceOf(RateLimitUnavailableError);
      await expect(
        svc.peekFailedPassword({ identifier: "ops@example.com" }),
      ).rejects.toBeInstanceOf(RateLimitUnavailableError);
    });
  }
});
