import { createHmac, randomBytes } from "node:crypto";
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
  | "mfa_verify"
  | "global_auth"
  | "social_write"
  | "social_read_signal"
  | "social_report"
  | "social_search"
  | "media_stream"
  | "forum_write"
  | "forum_search"
  | "messaging_write"
  | "messaging_invite"
  | "messaging_search"
  | "realtime_ticket"
  | "community_write"
  | "community_invite"
  | "community_search";

export type RateLimitDimension = "ip" | "identifier" | "account" | "session" | "global";

const VALID_CONTROLS = new Set<AuthRateLimitControl>([
  "register",
  "login",
  "failed_password",
  "password_recovery_request",
  "email_verification_request",
  "email_verification_submit",
  "password_recovery_submit",
  "session_create",
  "sensitive_account_change",
  "mfa_verify",
  "global_auth",
  "social_write",
  "social_read_signal",
  "social_report",
  "social_search",
  "media_stream",
  "forum_write",
  "forum_search",
  "messaging_write",
  "messaging_invite",
  "messaging_search",
  "realtime_ticket",
  "community_write",
  "community_invite",
  "community_search",
]);

const VALID_DIMENSIONS = new Set<RateLimitDimension>([
  "ip",
  "identifier",
  "account",
  "session",
  "global",
]);

/** Secondary controls invoked during an already-counted HTTP auth request. */
const SECONDARY_IN_REQUEST_CONTROLS = new Set<AuthRateLimitControl>([
  "failed_password",
  "session_create",
]);

const MAX_BUCKET_LIMIT = 100_000;
const MAX_BUCKET_WINDOW_SECONDS = 86_400;
const MAX_SUBJECT_LENGTH = 512;
const MIN_KEY_SECRET_LENGTH = 32;
const DEFAULT_CONNECT_TIMEOUT_MS = 2_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 2_000;

export interface RateLimitBucket {
  control: AuthRateLimitControl;
  dimension: RateLimitDimension;
  /**
   * Raw subject value (pseudonymised with domain-separated HMAC-SHA256 using dedicated
   * `RATE_LIMIT_KEY_SECRET` before forming the Redis key; treated as pseudonymised personal data).
   */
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

export interface RateLimitRequestScope {
  /** Ensures global authentication allowance is consumed at most once per HTTP request. */
  globalConsumed: boolean;
}

export class RateLimitConfigurationError extends Error {
  readonly code = "AUTH_RATE_LIMIT_MISCONFIGURED";

  constructor(message: string) {
    super(message);
    this.name = "RateLimitConfigurationError";
  }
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

/**
 * Read-only sliding-window check (does NOT add an entry) used to enforce prior
 * `failed_password` limits on subsequent login attempts without burning a failure slot
 * on a legitimate retry.
 */
const PEEK_SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])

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

return {1, limit - current, 0}
`;

export function validateRateLimitBucket(bucket: RateLimitBucket, nowMs: number): void {
  if (!VALID_CONTROLS.has(bucket.control)) {
    throw new RateLimitConfigurationError(`Invalid rate-limit control: ${String(bucket.control)}`);
  }
  if (!VALID_DIMENSIONS.has(bucket.dimension)) {
    throw new RateLimitConfigurationError(
      `Invalid rate-limit dimension: ${String(bucket.dimension)}`,
    );
  }
  if (typeof bucket.subject !== "string") {
    throw new RateLimitConfigurationError("Rate-limit subject must be a string");
  }
  const trimmed = bucket.subject.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SUBJECT_LENGTH) {
    throw new RateLimitConfigurationError(
      `Rate-limit subject must be 1..${MAX_SUBJECT_LENGTH} characters after trimming`,
    );
  }
  if (!Number.isSafeInteger(bucket.limit) || bucket.limit < 1 || bucket.limit > MAX_BUCKET_LIMIT) {
    throw new RateLimitConfigurationError(
      `Rate-limit bucket limit must be an integer in 1..${MAX_BUCKET_LIMIT}`,
    );
  }
  if (
    !Number.isSafeInteger(bucket.windowSeconds) ||
    bucket.windowSeconds < 1 ||
    bucket.windowSeconds > MAX_BUCKET_WINDOW_SECONDS
  ) {
    throw new RateLimitConfigurationError(
      `Rate-limit bucket windowSeconds must be an integer in 1..${MAX_BUCKET_WINDOW_SECONDS}`,
    );
  }
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) {
    throw new RateLimitConfigurationError("Rate-limit nowMs must be a positive safe integer");
  }
}

/**
 * Derive a domain-separated HMAC-SHA256 pseudonymised Redis key for a rate-limit subject.
 *
 * Privacy & rotation notes:
 * - Uses dedicated `RATE_LIMIT_KEY_SECRET` (never `SESSION_SECRET`).
 * - Pseudonymised, NOT anonymous: keyed HMAC resists offline dictionary guessing of predictable
 *   emails/usernames/IPs if Redis memory is exposed, while remaining personal data under privacy law.
 * - Rotating `RATE_LIMIT_KEY_SECRET` changes derived Redis keys, resetting in-flight sliding-window
 *   counters; prior keys expire automatically via `PEXPIRE` within <= 60 minutes.
 */
export function buildRateLimitRedisKey(
  control: AuthRateLimitControl,
  dimension: RateLimitDimension,
  rawSubject: string,
  keySecret: string,
  keyPrefix = "ps:rl:v2",
): string {
  if (!keySecret || keySecret.length < MIN_KEY_SECRET_LENGTH) {
    throw new RateLimitConfigurationError(
      `RATE_LIMIT_KEY_SECRET must be at least ${MIN_KEY_SECRET_LENGTH} characters`,
    );
  }
  const normalizedSubject = rawSubject.trim().toLowerCase();
  if (normalizedSubject.length === 0 || normalizedSubject.length > MAX_SUBJECT_LENGTH) {
    throw new RateLimitConfigurationError(
      `Rate-limit subject must be 1..${MAX_SUBJECT_LENGTH} characters after trimming`,
    );
  }
  const digest = createHmac("sha256", keySecret)
    .update(`ps-rl-key-v2:${control}:${dimension}:${normalizedSubject}`, "utf8")
    .digest("hex")
    .slice(0, 32);
  return `${keyPrefix}:${control}:${dimension}:${digest}`;
}

function parseStrictLuaInteger(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && Number.isSafeInteger(value) ? value : null;
  }
  if (typeof value === "string" && /^-?(?:0|[1-9][0-9]{0,14})$/.test(value)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

async function withBoundedDeadline<T>(
  operation: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export interface AuthRateLimitServiceOptions {
  keyPrefix?: string;
  connectTimeoutMs?: number;
  commandTimeoutMs?: number;
}

export class AuthRateLimitService {
  private readonly keyPrefix: string;
  private readonly connectTimeoutMs: number;
  private readonly commandTimeoutMs: number;
  private connectPromise: Promise<void> | null = null;

  constructor(
    private readonly redis: Redis,
    private readonly limits: ServerConfig["rateLimits"],
    private readonly keySecret: string,
    options?: AuthRateLimitServiceOptions,
  ) {
    if (!keySecret || keySecret.length < MIN_KEY_SECRET_LENGTH) {
      throw new RateLimitConfigurationError(
        `AuthRateLimitService requires a dedicated rateLimitKeySecret of at least ${MIN_KEY_SECRET_LENGTH} characters`,
      );
    }
    this.keyPrefix = options?.keyPrefix ?? "ps:rl:v2";
    this.connectTimeoutMs = options?.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.commandTimeoutMs = options?.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    if (!Number.isFinite(this.connectTimeoutMs) || this.connectTimeoutMs <= 0) {
      throw new RateLimitConfigurationError("connectTimeoutMs must be > 0");
    }
    if (!Number.isFinite(this.commandTimeoutMs) || this.commandTimeoutMs <= 0) {
      throw new RateLimitConfigurationError("commandTimeoutMs must be > 0");
    }
  }

  /** Create a per-HTTP-request accounting scope so `global_auth` is charged at most once. */
  createRequestScope(): RateLimitRequestScope {
    return { globalConsumed: false };
  }

  /**
   * High-level per-request control evaluation.
   * - Uses `requestScope` to ensure multiple controls invoked during one HTTP request
   *   (e.g. `login` followed by `failed_password` or `session_create`) consume `global_auth`
   *   at most once.
   * - Evaluates `global_auth` and `ip` buckets BEFORE any attacker-controlled `identifier` bucket
   *   so identifier flooding cannot allocate unbounded Redis keys.
   */
  async consumeControl(
    control: Exclude<AuthRateLimitControl, "global_auth">,
    subjects: {
      ip?: string | null;
      normalizedIdentifier?: string | null;
      accountId?: string | null;
      sessionId?: string | null;
    },
    options?: {
      requestScope?: RateLimitRequestScope;
      includeGlobal?: boolean;
      nowMs?: number;
    },
  ): Promise<RateLimitDecision> {
    const scope = options?.requestScope;
    const defaultIncludeGlobal = !SECONDARY_IN_REQUEST_CONTROLS.has(control);
    const shouldIncludeGlobal =
      options?.includeGlobal !== undefined
        ? options.includeGlobal && !scope?.globalConsumed
        : defaultIncludeGlobal && !scope?.globalConsumed;

    const buckets = this.buildBucketsForControl(control, subjects, {
      includeGlobal: shouldIncludeGlobal,
    });

    if (buckets.length === 0) {
      throw new RateLimitConfigurationError(
        `No applicable rate-limit buckets could be constructed for control "${control}"`,
      );
    }

    const decision = await this.consumeBuckets(buckets, options?.nowMs ?? Date.now());
    if (shouldIncludeGlobal && scope) {
      // Global bucket is always evaluated first; once executed without throwing, it has been accounted.
      scope.globalConsumed = true;
    }
    return decision;
  }

  /**
   * Consume one attempt across an ordered list of buckets.
   * - Enforces ordering invariant: `global_auth` MUST precede attacker-controlled `identifier` buckets.
   * - Stops on the first denied bucket so subsequent buckets (including identifier keys) are NEVER
   *   allocated in Redis when global or IP ceilings have already triggered.
   * - Fails CLOSED (`RateLimitUnavailableError`) if Redis is unreachable, times out, or returns
   *   malformed Lua output.
   */
  async consumeBuckets(
    buckets: readonly RateLimitBucket[],
    nowMs: number = Date.now(),
  ): Promise<RateLimitDecision> {
    if (buckets.length === 0) {
      throw new RateLimitConfigurationError("At least one rate-limit bucket is required");
    }

    let seenNonGlobal = false;
    for (const bucket of buckets) {
      validateRateLimitBucket(bucket, nowMs);
      if (bucket.control === "global_auth" || bucket.dimension === "global") {
        if (seenNonGlobal) {
          throw new RateLimitConfigurationError(
            "Global rate-limit bucket must be evaluated before per-IP or identifier buckets",
          );
        }
      } else {
        seenNonGlobal = true;
      }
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
    validateRateLimitBucket(bucket, nowMs);

    const key = buildRateLimitRedisKey(
      bucket.control,
      bucket.dimension,
      bucket.subject,
      this.keySecret,
      this.keyPrefix,
    );
    const windowMs = bucket.windowSeconds * 1000;
    const member = `${nowMs}:${randomBytes(6).toString("hex")}`;

    let rawResult: unknown;
    try {
      await this.ensureConnected();
      rawResult = await withBoundedDeadline(
        this.redis.eval(
          SLIDING_WINDOW_LUA,
          1,
          key,
          String(nowMs),
          String(windowMs),
          String(bucket.limit),
          member,
        ),
        this.commandTimeoutMs,
        "Redis rate-limit eval",
      );
    } catch (err) {
      throw new RateLimitUnavailableError(err);
    }

    return this.parseLuaDecision(rawResult, bucket, windowMs);
  }

  /**
   * Read-only enforcement check for prior failed-password attempts (by normalized identifier
   * and/or resolved account ID) so repeated bad passwords actively throttle subsequent login attempts
   * without imposing permanent lockouts or prematurely consuming failure slots on valid logins.
   */
  async peekFailedPassword(
    subjects: { identifier?: string; accountId?: string },
    nowMs: number = Date.now(),
  ): Promise<RateLimitDecision> {
    const buckets: RateLimitBucket[] = [];
    if (subjects.accountId) {
      buckets.push({
        control: "failed_password",
        dimension: "account",
        subject: subjects.accountId,
        limit: this.limits.failedPasswordPerIdentifier15m,
        windowSeconds: 900,
      });
    }
    if (subjects.identifier) {
      buckets.push({
        control: "failed_password",
        dimension: "identifier",
        subject: subjects.identifier,
        limit: this.limits.failedPasswordPerIdentifier15m,
        windowSeconds: 900,
      });
    }
    if (buckets.length === 0) {
      throw new RateLimitConfigurationError(
        "peekFailedPassword requires at least an accountId or identifier",
      );
    }
    return this.peekBuckets(buckets, nowMs);
  }

  /**
   * Read-only sliding-window check across an ordered list of buckets (does NOT increment counters).
   * Used by login to enforce accumulated `failed_password` limits on subsequent attempts.
   * Fails closed (`RateLimitUnavailableError`) on Redis outage, timeout, or malformed response.
   */
  async peekBuckets(
    buckets: readonly RateLimitBucket[],
    nowMs: number = Date.now(),
  ): Promise<RateLimitDecision> {
    if (buckets.length === 0) {
      throw new RateLimitConfigurationError("At least one rate-limit bucket is required");
    }
    for (const bucket of buckets) {
      validateRateLimitBucket(bucket, nowMs);
    }

    let lastDecision: RateLimitDecision | null = null;
    for (const bucket of buckets) {
      const decision = await this.peekSingleBucket(bucket, nowMs);
      lastDecision = decision;
      if (!decision.allowed) {
        return decision;
      }
    }
    return lastDecision!;
  }

  async peekSingleBucket(
    bucket: RateLimitBucket,
    nowMs: number = Date.now(),
  ): Promise<RateLimitDecision> {
    validateRateLimitBucket(bucket, nowMs);

    const key = buildRateLimitRedisKey(
      bucket.control,
      bucket.dimension,
      bucket.subject,
      this.keySecret,
      this.keyPrefix,
    );
    const windowMs = bucket.windowSeconds * 1000;

    let rawResult: unknown;
    try {
      await this.ensureConnected();
      rawResult = await withBoundedDeadline(
        this.redis.eval(
          PEEK_SLIDING_WINDOW_LUA,
          1,
          key,
          String(nowMs),
          String(windowMs),
          String(bucket.limit),
        ),
        this.commandTimeoutMs,
        "Redis rate-limit peek",
      );
    } catch (err) {
      throw new RateLimitUnavailableError(err);
    }

    return this.parseLuaDecision(rawResult, bucket, windowMs);
  }

  private parseLuaDecision(
    rawResult: unknown,
    bucket: RateLimitBucket,
    windowMs: number,
  ): RateLimitDecision {
    if (!Array.isArray(rawResult) || rawResult.length !== 3) {
      throw new RateLimitUnavailableError(new Error("Malformed Redis rate-limit script response"));
    }

    const allowedFlag = parseStrictLuaInteger(rawResult[0]);
    const remaining = parseStrictLuaInteger(rawResult[1]);
    const retryAfterMs = parseStrictLuaInteger(rawResult[2]);

    if (
      (allowedFlag !== 0 && allowedFlag !== 1) ||
      remaining === null ||
      remaining < 0 ||
      remaining > bucket.limit ||
      retryAfterMs === null ||
      retryAfterMs < 0 ||
      retryAfterMs > windowMs
    ) {
      throw new RateLimitUnavailableError(
        new Error("Malformed Redis rate-limit script response values"),
      );
    }

    if (allowedFlag === 1 && retryAfterMs !== 0) {
      throw new RateLimitUnavailableError(
        new Error("Inconsistent Redis rate-limit response: allowed with non-zero retryAfterMs"),
      );
    }

    const allowed = allowedFlag === 1;
    return {
      allowed,
      control: bucket.control,
      dimension: bucket.dimension,
      remaining,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  /**
   * Build canonical bucket lists for each of the 9 authentication controls.
   * Ordering invariant: `global_auth` (when included) -> `ip` -> `account`/`session` -> `identifier`.
   * Secondary controls (`failed_password`, `session_create`) omit `global_auth` by default so
   * multi-control flows within a single HTTP request do not double-charge the global ceiling.
   */
  buildBucketsForControl(
    control: Exclude<AuthRateLimitControl, "global_auth">,
    subjects: {
      ip?: string | null;
      normalizedIdentifier?: string | null;
      accountId?: string | null;
      sessionId?: string | null;
    },
    options?: { includeGlobal?: boolean },
  ): RateLimitBucket[] {
    const includeGlobal = options?.includeGlobal ?? !SECONDARY_IN_REQUEST_CONTROLS.has(control);
    const buckets: RateLimitBucket[] = [];

    if (includeGlobal) {
      buckets.push({
        control: "global_auth",
        dimension: "global",
        subject: "all",
        limit: this.limits.globalAuthPerMinute,
        windowSeconds: 60,
      });
    }

    const ip = subjects.ip?.trim() || null;
    const normalizedIdentifier = subjects.normalizedIdentifier?.trim() || null;
    const accountId = subjects.accountId?.trim() || null;
    const sessionId = subjects.sessionId?.trim() || null;

    switch (control) {
      case "register":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.registerPerIpHour,
            windowSeconds: 3600,
          });
        }
        if (normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: normalizedIdentifier,
            limit: 5,
            windowSeconds: 3600,
          });
        }
        break;

      case "login":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.loginPerIpHour,
            windowSeconds: 3600,
          });
        }
        if (normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: normalizedIdentifier,
            limit: this.limits.loginPerIdentifier15m,
            windowSeconds: 900,
          });
        }
        break;

      case "failed_password":
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: this.limits.failedPasswordPerIdentifier15m,
            windowSeconds: 900,
          });
        }
        if (normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: normalizedIdentifier,
            limit: this.limits.failedPasswordPerIdentifier15m,
            windowSeconds: 900,
          });
        }
        break;

      case "password_recovery_request":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.passwordResetPerIpHour,
            windowSeconds: 3600,
          });
        }
        if (normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: normalizedIdentifier,
            limit: this.limits.passwordResetPerIdentifierHour,
            windowSeconds: 3600,
          });
        }
        break;

      case "email_verification_request":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.emailVerifyPerIpHour,
            windowSeconds: 3600,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: 5,
            windowSeconds: 3600,
          });
        } else if (normalizedIdentifier) {
          buckets.push({
            control,
            dimension: "identifier",
            subject: normalizedIdentifier,
            limit: 5,
            windowSeconds: 3600,
          });
        }
        break;

      case "email_verification_submit":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.emailVerifySubmitPerIpHour,
            windowSeconds: 3600,
          });
        }
        break;

      case "password_recovery_submit":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.passwordResetSubmitPerIpHour,
            windowSeconds: 3600,
          });
        }
        break;

      case "session_create":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.sessionCreatePerIpHour,
            windowSeconds: 3600,
          });
        }
        break;

      case "sensitive_account_change":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.sensitiveChangePerAccountHour * 2,
            windowSeconds: 3600,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: this.limits.sensitiveChangePerAccountHour,
            windowSeconds: 3600,
          });
        }
        if (sessionId) {
          buckets.push({
            control,
            dimension: "session",
            subject: sessionId,
            limit: this.limits.sensitiveChangePerAccountHour,
            windowSeconds: 3600,
          });
        }
        break;

      case "mfa_verify":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: this.limits.mfaVerifyPerIpHour,
            windowSeconds: 3600,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: this.limits.mfaVerifyPerAccount15m,
            windowSeconds: 900,
          });
        }
        break;

      case "social_write":
      case "forum_write":
      case "messaging_write":
      case "community_write":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 180,
            windowSeconds: 900,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: 120,
            windowSeconds: 900,
          });
        }
        break;

      case "messaging_invite":
      case "community_invite":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 60,
            windowSeconds: 3600,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: 30,
            windowSeconds: 3600,
          });
        }
        break;

      case "realtime_ticket":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 120,
            windowSeconds: 300,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: 60,
            windowSeconds: 300,
          });
        }
        break;

      case "social_read_signal":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 120,
            windowSeconds: 900,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: 60,
            windowSeconds: 900,
          });
        }
        break;

      case "social_report":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 40,
            windowSeconds: 3600,
          });
        }
        if (accountId) {
          buckets.push({
            control,
            dimension: "account",
            subject: accountId,
            limit: 25,
            windowSeconds: 3600,
          });
        }
        break;

      case "social_search":
      case "forum_search":
      case "messaging_search":
      case "community_search":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 180,
            windowSeconds: 300,
          });
        }
        break;

      case "media_stream":
        if (ip) {
          buckets.push({
            control,
            dimension: "ip",
            subject: ip,
            limit: 600,
            windowSeconds: 300,
          });
        }
        break;
    }

    return buckets;
  }

  /**
   * Single-flight lazy connection helper with bounded deadline and deterministic listener cleanup.
   * - Concurrent first requests share one in-flight connection promise.
   * - Connection deadlines immediately remove all temporary event listeners (`ready`, `error`,
   *   `end`, `close`) so repeated timeouts never accumulate listeners or leave orphaned waiters.
   * - Outages fail closed cleanly without hanging or leaking unhandled rejections.
   */
  private async ensureConnected(): Promise<void> {
    const status = this.redis.status;
    // Allow lightweight mock Redis objects in unit tests without a status/connect lifecycle.
    if (status === undefined || status === "ready") {
      return;
    }

    if (!this.connectPromise) {
      const tracked = this.connectWithDeadline(status).finally(() => {
        if (this.connectPromise === tracked) {
          this.connectPromise = null;
        }
      });

      this.connectPromise = tracked;
    }

    await this.connectPromise;
  }

  private connectWithDeadline(status: Redis["status"]): Promise<void> {
    if (status === "wait" || status === "close" || status === "end") {
      if (typeof this.redis.connect !== "function") {
        return Promise.resolve();
      }
      const rawConnect = this.redis.connect();
      // Suppress unhandled rejection if our bounded deadline rejects before the underlying socket settles.
      rawConnect.catch(() => {});
      return withBoundedDeadline(rawConnect, this.connectTimeoutMs, "Redis rate-limit connect");
    }

    // Already in "connecting" / "connect" / "reconnecting": wait for "ready" or error/end/close
    // with an integrated timer that removes ALL temporary listeners immediately on ANY exit path.
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const cleanup = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        this.redis.off?.("ready", onReady);
        this.redis.off?.("error", onError);
        this.redis.off?.("end", onEnd);
        this.redis.off?.("close", onClose);
      };

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onReady = () => finishResolve();
      const onError = (err: Error) => finishReject(err);
      const onEnd = () => finishReject(new Error("Redis connection ended before becoming ready"));
      const onClose = () =>
        finishReject(new Error("Redis connection closed before becoming ready"));

      this.redis.once?.("ready", onReady);
      this.redis.once?.("error", onError);
      this.redis.once?.("end", onEnd);
      this.redis.once?.("close", onClose);

      if (this.redis.status === "ready") {
        finishResolve();
        return;
      }

      timer = setTimeout(() => {
        finishReject(
          new Error(`Redis rate-limit connect timed out after ${this.connectTimeoutMs}ms`),
        );
      }, this.connectTimeoutMs);
    });
  }
}
