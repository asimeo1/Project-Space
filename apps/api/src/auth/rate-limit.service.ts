import { createHash, randomBytes } from "node:crypto";
import type Redis from "ioredis";
import type { ServerConfig } from "@retro-social/config";

export type AuthRateLimitControl =
  | "register"
  | "login"
  | "failed_password"
  | "password_recovery_request"
  | "email_verification_request"
  | "email_verification_submit"
  | "password_recovery_submit"
  | "session_create"
  | "sensitive_account_change"
  | "global_auth";

export type RateLimitDimension = "ip" | "identifier" | "account" | "session" | "global";

export interface RateLimitBucket {
  control: AuthRateLimitControl;
  dimension: RateLimitDimension;
  /** Raw subject value (hashed with SHA-256 before forming the Redis key so PII never leaks). */
  subject: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  control: AuthRateLimitControl;
  dimension: RateLimitDimension;
  remaining: number;
  retryAfterSeconds: number;
}

export class RateLimitUnavailableError extends Error {
  readonly code = "AUTH_TEMPORARILY_UNAVAILABLE";

  constructor(cause?: unknown) {
    super("Rate limiting service unavailable; failing closed for authentication safety");
    this.name = "RateLimitUnavailableError";
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

/**
 * Atomic Redis sliding-window log rate limiter (Lua script).
 * Uses millisecond timestamps in a ZSET with unique member IDs so concurrent requests
 * within the same millisecond are accurately counted and expired automatically.
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', nowMs - windowMs)
local current = redis.call('ZCARD', key)
if current >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryMs = windowMs
  if oldest[2] then
    retryMs = math.max(1000, windowMs - (nowMs - tonumber(oldest[2])))
  end
  return {0, 0, retryMs}
end

redis.call('ZADD', key, nowMs, member)
redis.call('PEXPIRE', key, windowMs + 1000)
return {1, limit - current - 1, 0}
`;

export function buildRateLimitRedisKey(
  control: AuthRateLimitControl,
  dimension: RateLimitDimension,
  rawSubject: string,
  keyPrefix = "ps:rl:v1",
): string {
  const normalizedSubject = rawSubject.trim().toLowerCase();
  const digest = createHash("sha256")
    .update(`${dimension}:${normalizedSubject}`, "utf8")
    .digest("hex")
    .slice(0, 32);
  return `${keyPrefix}:${control}:${dimension}:${digest}`;
}

export class AuthRateLimitService {
  private readonly keyPrefix: string;

  constructor(
    private readonly redis: Redis,
    private readonly limits: ServerConfig["rateLimits"],
    options?: { keyPrefix?: string },
  ) {
    this.keyPrefix = options?.keyPrefix ?? "ps:rl:v1";
  }

  /**
   * Consume one attempt across an ordered list of buckets.
   * - Stops on the first denied bucket and returns `retryAfterSeconds`.
   * - Fails CLOSED (`RateLimitUnavailableError`) if Redis is unreachable or errors.
   */
  async consumeBuckets(
    buckets: readonly RateLimitBucket[],
    nowMs: number = Date.now(),
  ): Promise<RateLimitDecision> {
    if (buckets.length === 0) {
      throw new Error("At least one rate-limit bucket is required");
    }

    let lastDecision: RateLimitDecision | null = null;

    for (const bucket of buckets) {
      const decision = await this.consumeSingleBucket(bucket, nowMs);
      lastDecision = decision;
      if (!decision.allowed) {
        return decision;
      }
    }

    return lastDecision!;
  }

  async consumeSingleBucket(
    bucket: RateLimitBucket,
    nowMs: number = Date.now(),
  ): Promise<RateLimitDecision> {
    const key = buildRateLimitRedisKey(
      bucket.control,
      bucket.dimension,
      bucket.subject,
      this.keyPrefix,
    );
    const windowMs = bucket.windowSeconds * 1000;
    const member = `${nowMs}:${randomBytes(6).toString("hex")}`;

    let rawResult: unknown;
    try {
      if (this.redis.status === "wait") {
        await this.redis.connect();
      }
      rawResult = await this.redis.eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(nowMs),
        String(windowMs),
        String(bucket.limit),
        member,
      );
    } catch (err) {
      throw new RateLimitUnavailableError(err);
    }

    if (!Array.isArray(rawResult) || rawResult.length < 3) {
      throw new RateLimitUnavailableError(new Error("Unexpected Redis rate-limit script response"));
    }

    const allowed = Number(rawResult[0]) === 1;
    const remaining = Math.max(0, Number(rawResult[1]));
    const retryAfterMs = Math.max(0, Number(rawResult[2]));

    return {
      allowed,
      control: bucket.control,
      dimension: bucket.dimension,
      remaining,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  /** Build canonical bucket lists for each of the 9 authentication controls + global ceiling. */
  buildBucketsForControl(
    control: Exclude<AuthRateLimitControl, "global_auth">,
    subjects: {
      ip?: string | null;
      normalizedIdentifier?: string | null;
      accountId?: string | null;
      sessionId?: string | null;
    },
  ): RateLimitBucket[] {
    const buckets: RateLimitBucket[] = [
      {
        control: "global_auth",
        dimension: "global",
        subject: "all",
        limit: this.limits.globalAuthPerMinute,
        windowSeconds: 60,
      },
    ];

    const ip = subjects.ip ?? "unknown";

    switch (control) {
      case "register":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.registerPerIpHour,
          windowSeconds: 3600,
        });
        if (subjects.normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: subjects.normalizedIdentifier,
            limit: 5,
            windowSeconds: 3600,
          });
        }
        break;

      case "login":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.loginPerIpHour,
          windowSeconds: 3600,
        });
        if (subjects.normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: subjects.normalizedIdentifier,
            limit: this.limits.loginPerIdentifier15m,
            windowSeconds: 900,
          });
        }
        break;

      case "failed_password":
        if (subjects.normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: subjects.normalizedIdentifier,
            limit: this.limits.failedPasswordPerIdentifier15m,
            windowSeconds: 900,
          });
        }
        if (subjects.accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: subjects.accountId,
            limit: this.limits.failedPasswordPerIdentifier15m,
            windowSeconds: 900,
          });
        }
        break;

      case "password_recovery_request":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.passwordResetPerIpHour,
          windowSeconds: 3600,
        });
        if (subjects.normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: subjects.normalizedIdentifier,
            limit: this.limits.passwordResetPerIdentifierHour,
            windowSeconds: 3600,
          });
        }
        break;

      case "email_verification_request":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.emailVerifyPerIpHour,
          windowSeconds: 3600,
        });
        if (subjects.accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: subjects.accountId,
            limit: 5,
            windowSeconds: 3600,
          });
        } else if (subjects.normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: subjects.normalizedIdentifier,
            limit: 5,
            windowSeconds: 3600,
          });
        }
        break;

      case "email_verification_submit":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.emailVerifySubmitPerIpHour,
          windowSeconds: 3600,
        });
        break;

      case "password_recovery_submit":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.passwordResetSubmitPerIpHour,
          windowSeconds: 3600,
        });
        break;

      case "session_create":
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.sessionCreatePerIpHour,
          windowSeconds: 3600,
        });
        break;

      case "sensitive_account_change":
        if (subjects.accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: subjects.accountId,
            limit: this.limits.sensitiveChangePerAccountHour,
            windowSeconds: 3600,
          });
        }
        if (subjects.sessionId) {
          buckets.push({
            control,
            dimension: "session",
            subject: subjects.sessionId,
            limit: this.limits.sensitiveChangePerAccountHour,
            windowSeconds: 3600,
          });
        }
        buckets.push({
          control,
          dimension: "ip",
          subject: ip,
          limit: this.limits.sensitiveChangePerAccountHour * 2,
          windowSeconds: 3600,
        });
        break;
    }

    return buckets;
  }
}
