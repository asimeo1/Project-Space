import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import { randomUUID } from "node:crypto";
import {
  AuthRateLimitService,
  RateLimitUnavailableError,
  buildRateLimitRedisKey,
} from "./rate-limit.service.js";

const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const TEST_RL_SECRET = "integration_test_rate_limit_hmac_secret_at_least_32_chars";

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

describe("AuthRateLimitService (real Redis integration)", () => {
  let redis: Redis;
  let prefix: string;

  beforeAll(async () => {
    prefix = `ps:rl:test:${randomUUID().slice(0, 8)}`;
    redis = new Redis(REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      commandTimeout: 2_000,
    });
    await redis.connect();
    const pong = await redis.ping();
    expect(pong).toBe("PONG");
  });

  afterAll(async () => {
    if (redis) {
      const keys = await redis.keys(`${prefix}:*`).catch(() => []);
      if (keys.length > 0) {
        await redis.del(...keys).catch(() => {});
      }
      redis.disconnect();
    }
  });

  it("handles concurrent first requests on a fresh lazyConnect client without connection race", async () => {
    const freshRedis = new Redis(REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      commandTimeout: 2_000,
    });
    freshRedis.on("error", () => {});

    try {
      const svc = new AuthRateLimitService(freshRedis, DEFAULT_LIMITS, TEST_RL_SECRET, {
        keyPrefix: `${prefix}:cold`,
      });
      // Fire 10 concurrent requests BEFORE connect() has ever been called
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          svc.consumeSingleBucket({
            control: "login",
            dimension: "ip",
            subject: "198.51.100.42",
            limit: 6,
            windowSeconds: 30,
          }),
        ),
      );
      expect(results.filter((r) => r.allowed)).toHaveLength(6);
      expect(results.filter((r) => !r.allowed)).toHaveLength(4);
    } finally {
      const keys = await freshRedis.keys(`${prefix}:cold:*`).catch(() => []);
      if (keys.length > 0) await freshRedis.del(...keys).catch(() => {});
      freshRedis.disconnect();
    }
  });

  it("enforces exact limits under concurrent requests and normalizes HMAC-pseudonymised identifiers", async () => {
    const svc = new AuthRateLimitService(redis, DEFAULT_LIMITS, TEST_RL_SECRET, {
      keyPrefix: prefix,
    });
    const subjectVariants = [
      "User@Example.COM",
      "user@example.com",
      "  USER@example.com  ",
      "user@EXAMPLE.com",
      "user@example.com",
      "User@example.com",
      "user@example.com",
      "user@example.com",
    ];

    const results = await Promise.all(
      subjectVariants.map((subject) =>
        svc.consumeSingleBucket({
          control: "login",
          dimension: "identifier",
          subject,
          limit: 5,
          windowSeconds: 30,
        }),
      ),
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const denied = results.filter((r) => !r.allowed);
    expect(allowedCount).toBe(5);
    expect(denied).toHaveLength(3);
    expect(denied[0]!.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("evaluates global protection BEFORE allocating attacker-controlled identifier keys and charges global_auth once per request", async () => {
    const tightPrefix = `${prefix}:global`;
    const svc = new AuthRateLimitService(
      redis,
      { ...DEFAULT_LIMITS, globalAuthPerMinute: 2 },
      TEST_RL_SECRET,
      { keyPrefix: tightPrefix },
    );

    // Request 1 invokes login + failed_password + session_create under ONE requestScope -> 1 global hit
    const scope1 = svc.createRequestScope();
    const d1 = await svc.consumeControl(
      "login",
      { ip: "203.0.113.1", normalizedIdentifier: "victim1@example.com" },
      { requestScope: scope1 },
    );
    expect(d1.allowed).toBe(true);
    await svc.consumeControl(
      "failed_password",
      { normalizedIdentifier: "victim1@example.com" },
      { requestScope: scope1 },
    );
    await svc.consumeControl("session_create", { ip: "203.0.113.1" }, { requestScope: scope1 });

    // Verify exact ZCARD on global_auth is 1 (not 3!)
    const globalKey = buildRateLimitRedisKey(
      "global_auth",
      "global",
      "all",
      TEST_RL_SECRET,
      tightPrefix,
    );
    expect(await redis.zcard(globalKey)).toBe(1);

    // Request 2 consumes the 2nd (final) global slot
    const scope2 = svc.createRequestScope();
    const d2 = await svc.consumeControl(
      "login",
      { ip: "203.0.113.2", normalizedIdentifier: "victim2@example.com" },
      { requestScope: scope2 },
    );
    expect(d2.allowed).toBe(true);
    expect(await redis.zcard(globalKey)).toBe(2);

    // Request 3 with an attacker-flooded unique identifier MUST be blocked by global_auth
    // WITHOUT allocating the attacker identifier key in Redis
    const floodedIdentifier = `flood-${randomUUID()}@attacker.example`;
    const scope3 = svc.createRequestScope();
    const d3 = await svc.consumeControl(
      "login",
      { ip: "203.0.113.3", normalizedIdentifier: floodedIdentifier },
      { requestScope: scope3 },
    );
    expect(d3.allowed).toBe(false);
    expect(d3.control).toBe("global_auth");

    const floodedKey = buildRateLimitRedisKey(
      "login",
      "identifier",
      floodedIdentifier,
      TEST_RL_SECRET,
      tightPrefix,
    );
    expect(await redis.exists(floodedKey)).toBe(0);
  });

  it("resets cleanly after sliding-window expiration", async () => {
    const svc = new AuthRateLimitService(redis, DEFAULT_LIMITS, TEST_RL_SECRET, {
      keyPrefix: prefix,
    });
    const bucket = {
      control: "login" as const,
      dimension: "ip" as const,
      subject: `198.51.100.${Math.floor(Math.random() * 200) + 1}`,
      limit: 2,
      windowSeconds: 1,
    };

    const t0 = Date.now();
    expect((await svc.consumeSingleBucket(bucket, t0)).allowed).toBe(true);
    expect((await svc.consumeSingleBucket(bucket, t0 + 10)).allowed).toBe(true);
    expect((await svc.consumeSingleBucket(bucket, t0 + 20)).allowed).toBe(false);

    const afterExpiry = await svc.consumeSingleBucket(bucket, t0 + 1_100);
    expect(afterExpiry.allowed).toBe(true);
    expect(afterExpiry.remaining).toBe(1);
  });

  it("rejects malformed Lua output and enforces bounded command timeout", async () => {
    const malformedProxy = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === "eval") {
          return async () => ["bad", "payload", "shape"];
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const badSvc = new AuthRateLimitService(malformedProxy, DEFAULT_LIMITS, TEST_RL_SECRET, {
      keyPrefix: prefix,
    });
    await expect(
      badSvc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.77",
        limit: 5,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitUnavailableError);

    const slowProxy = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === "eval") {
          return () => new Promise(() => {});
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const slowSvc = new AuthRateLimitService(slowProxy, DEFAULT_LIMITS, TEST_RL_SECRET, {
      keyPrefix: prefix,
      commandTimeoutMs: 40,
    });
    await expect(
      slowSvc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.78",
        limit: 5,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitUnavailableError);
  });

  it("fails closed during Redis outage and recovers once reconnected", async () => {
    const deadRedis = new Redis("redis://127.0.0.1:6399", {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      connectTimeout: 500,
      retryStrategy: () => null,
    });
    deadRedis.on("error", () => {});

    const deadSvc = new AuthRateLimitService(deadRedis, DEFAULT_LIMITS, TEST_RL_SECRET, {
      keyPrefix: prefix,
      connectTimeoutMs: 500,
    });
    await expect(
      deadSvc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.99",
        limit: 10,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitUnavailableError);
    deadRedis.disconnect();

    const liveSvc = new AuthRateLimitService(redis, DEFAULT_LIMITS, TEST_RL_SECRET, {
      keyPrefix: prefix,
    });
    const recovered = await liveSvc.consumeSingleBucket({
      control: "login",
      dimension: "ip",
      subject: "203.0.113.99",
      limit: 10,
      windowSeconds: 60,
    });
    expect(recovered.allowed).toBe(true);
  });

  it("cleans up temporary connection listeners across repeated dead-socket deadlines and concurrent requests (Stage 1C.1 residual fix)", async () => {
    // Use an unreachable port with retryStrategy returning a long delay so ioredis stays in
    // "reconnecting" / "connecting" states across multiple bounded deadlines.
    const stalledRedis = new Redis("redis://127.0.0.1:6398", {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      connectTimeout: 5_000,
      retryStrategy: () => 5_000,
    });
    stalledRedis.on("error", () => {});

    const baselineReady = stalledRedis.listenerCount("ready");
    const baselineError = stalledRedis.listenerCount("error");
    const baselineEnd = stalledRedis.listenerCount("end");
    const baselineClose = stalledRedis.listenerCount("close");

    try {
      const svc = new AuthRateLimitService(stalledRedis, DEFAULT_LIMITS, TEST_RL_SECRET, {
        keyPrefix: `${prefix}:listener-cleanup`,
        connectTimeoutMs: 40,
        commandTimeoutMs: 40,
      });

      // Repeat deadlines sequentially + concurrently and assert listener counts NEVER accumulate
      for (let i = 0; i < 5; i += 1) {
        const batch = await Promise.allSettled(
          Array.from({ length: 4 }, () =>
            svc.consumeSingleBucket({
              control: "login",
              dimension: "ip",
              subject: "203.0.113.100",
              limit: 10,
              windowSeconds: 60,
            }),
          ),
        );
        expect(batch.every((r) => r.status === "rejected")).toBe(true);
        expect(stalledRedis.listenerCount("ready")).toBe(baselineReady);
        expect(stalledRedis.listenerCount("error")).toBe(baselineError);
        expect(stalledRedis.listenerCount("end")).toBe(baselineEnd);
        expect(stalledRedis.listenerCount("close")).toBe(baselineClose);
      }
    } finally {
      stalledRedis.disconnect();
    }
  });
});
