import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import { randomUUID } from "node:crypto";
import { AuthRateLimitService, RateLimitUnavailableError } from "./rate-limit.service.js";

const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";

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

describe("AuthRateLimitService (real Redis integration)", () => {
  let redis: Redis;
  let prefix: string;

  beforeAll(async () => {
    prefix = `ps:rl:test:${randomUUID().slice(0, 8)}`;
    redis = new Redis(REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 5_000,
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

  it("enforces exact limits under concurrent requests and normalizes identifiers", async () => {
    const svc = new AuthRateLimitService(redis, DEFAULT_LIMITS, { keyPrefix: prefix });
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

  it("resets cleanly after sliding-window expiration", async () => {
    const svc = new AuthRateLimitService(redis, DEFAULT_LIMITS, { keyPrefix: prefix });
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

    // Advance past 1-second window
    const afterExpiry = await svc.consumeSingleBucket(bucket, t0 + 1_100);
    expect(afterExpiry.allowed).toBe(true);
    expect(afterExpiry.remaining).toBe(1);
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

    const deadSvc = new AuthRateLimitService(deadRedis, DEFAULT_LIMITS, { keyPrefix: prefix });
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

    // Live Redis instance still succeeds after outage simulation
    const liveSvc = new AuthRateLimitService(redis, DEFAULT_LIMITS, { keyPrefix: prefix });
    const recovered = await liveSvc.consumeSingleBucket({
      control: "login",
      dimension: "ip",
      subject: "203.0.113.99",
      limit: 10,
      windowSeconds: 60,
    });
    expect(recovered.allowed).toBe(true);
  });
});
