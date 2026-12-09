import { describe, expect, it } from "vitest";
import type Redis from "ioredis";
import {
  AuthRateLimitService,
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

describe("AuthRateLimitService (unit)", () => {
  it("hashes subjects into Redis keys without leaking raw PII and normalizes casing/whitespace", () => {
    const k1 = buildRateLimitRedisKey("login", "identifier", "  Alice@Example.COM ");
    const k2 = buildRateLimitRedisKey("login", "identifier", "alice@example.com");
    expect(k1).toBe(k2);
    expect(k1).not.toContain("alice");
    expect(k1).not.toContain("example.com");
    expect(k1).toMatch(/^ps:rl:v1:login:identifier:[0-9a-f]{32}$/);
  });

  it("constructs distinct buckets for all 9 auth controls plus global ceiling", () => {
    const fakeRedis = {} as Redis;
    const svc = new AuthRateLimitService(fakeRedis, DEFAULT_LIMITS);
    const controls = [
      "register",
      "login",
      "failed_password",
      "password_recovery_request",
      "email_verification_request",
      "email_verification_submit",
      "password_recovery_submit",
      "session_create",
      "sensitive_account_change",
    ] as const;

    for (const control of controls) {
      const buckets = svc.buildBucketsForControl(control, {
        ip: "203.0.113.10",
        normalizedIdentifier: "alice@example.com",
        accountId: "11111111-1111-4111-8111-111111111111",
        sessionId: "22222222-2222-4222-8222-222222222222",
      });
      expect(buckets.some((b) => b.control === "global_auth")).toBe(true);
      expect(buckets.some((b) => b.control === control)).toBe(true);
    }
  });

  it("fails closed with RateLimitUnavailableError when Redis throws", async () => {
    const failingRedis = {
      eval: async () => {
        throw new Error("ECONNREFUSED");
      },
    } as unknown as Redis;

    const svc = new AuthRateLimitService(failingRedis, DEFAULT_LIMITS);
    await expect(
      svc.consumeSingleBucket({
        control: "login",
        dimension: "ip",
        subject: "203.0.113.10",
        limit: 5,
        windowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(RateLimitUnavailableError);
  });
});
