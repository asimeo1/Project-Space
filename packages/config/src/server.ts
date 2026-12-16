import { z } from "zod";
import { loadPublicConfig, type PublicConfig } from "./public.js";
import {
  assertStagingAccessConfig,
  loadStagingAccessConfig,
  type StagingAccessConfig,
} from "./staging-access.js";

const DEV_DB_MARKERS = [
  "local_dev_only_change_me",
  "retrosocial_dev:local_dev_only",
  "postgres://retrosocial:retrosocial@",
];

const DEV_REDIS_MARKERS = ["local_dev_only_redis"];

const DEV_S3_MARKERS = [
  "local_dev_only_minio",
  "minio_local_dev",
  "minio12345",
  "local_dev_only_s3",
];

const PLACEHOLDER_SECRETS = [
  "change-me",
  "replace_with_long_random_local_secret",
  "secret",
  "password",
  "local_dev_only",
];

export const authConfigSchema = z
  .object({
    argon2: z
      .object({
        /** Memory cost in KiB (OWASP minimum 19456 KiB; proposed default 65536 KiB = 64 MiB). */
        memoryKiB: z.number().int().min(19_456).max(262_144),
        timeCost: z.number().int().min(2).max(10),
        parallelism: z.number().int().min(1).max(4),
        /** Bounded concurrency cap to prevent Argon2id computational/memory DoS. */
        maxConcurrency: z.number().int().min(1).max(32),
        /** Maximum time (ms) a queued password-hash request waits before failing with overload. */
        maxQueueWaitMs: z.number().int().min(100).max(30_000),
        /** Explicit upper resource bounds accepted when verifying stored PHC hashes. */
        maxVerifyMemoryKiB: z.number().int().min(19_456).max(262_144),
        maxVerifyTimeCost: z.number().int().min(2).max(10),
        maxVerifyParallelism: z.number().int().min(1).max(4),
        /** Proposed default: 15 Unicode codepoints for new password-only credentials. */
        minPasswordLength: z.number().int().min(15).max(64),
        maxPasswordLength: z.number().int().min(64).max(256),
        maxPasswordBytes: z.number().int().min(128).max(4096),
      })
      .refine((a) => a.maxPasswordLength >= a.minPasswordLength, {
        message: "maxPasswordLength must be >= minPasswordLength",
      })
      .refine((a) => a.maxVerifyMemoryKiB >= a.memoryKiB, {
        message: "maxVerifyMemoryKiB must be >= memoryKiB",
      })
      .refine((a) => a.maxVerifyTimeCost >= a.timeCost, {
        message: "maxVerifyTimeCost must be >= timeCost",
      })
      .refine((a) => a.maxVerifyParallelism >= a.parallelism, {
        message: "maxVerifyParallelism must be >= parallelism",
      }),
    sessions: z
      .object({
        idleTtlSeconds: z.number().int().min(300).max(2_592_000),
        absoluteTtlSeconds: z.number().int().min(900).max(7_776_000),
        restrictedIdleTtlSeconds: z.number().int().min(300).max(86_400),
        restrictedAbsoluteTtlSeconds: z.number().int().min(900).max(604_800),
        staffIdleTtlSeconds: z.number().int().min(300).max(28_800),
        staffAbsoluteTtlSeconds: z.number().int().min(900).max(86_400),
        staffStepUpWindowSeconds: z.number().int().min(60).max(3_600),
        stepUpWindowSeconds: z.number().int().min(60).max(3_600),
        lastSeenUpdateThrottleSeconds: z.number().int().min(30).max(3_600),
      })
      .refine((s) => s.absoluteTtlSeconds >= s.idleTtlSeconds, {
        message: "absoluteTtlSeconds must be >= idleTtlSeconds",
      })
      .refine((s) => s.restrictedAbsoluteTtlSeconds >= s.restrictedIdleTtlSeconds, {
        message: "restrictedAbsoluteTtlSeconds must be >= restrictedIdleTtlSeconds",
      })
      .refine((s) => s.staffAbsoluteTtlSeconds >= s.staffIdleTtlSeconds, {
        message: "staffAbsoluteTtlSeconds must be >= staffIdleTtlSeconds",
      }),
    mfa: z.object({
      challengeTtlSeconds: z.number().int().min(60).max(900),
      challengeMaxAttempts: z.number().int().min(3).max(10),
      totpWindowSteps: z.number().int().min(0).max(2),
      recoveryCodeCount: z.number().int().min(6).max(16),
      encryptionProvider: z.enum(["local_key_ring", "kms_unconfigured"]),
      activeKeyVersion: z.string().min(1).max(64),
      localKeyRing: z.record(z.string(), z.string()),
    }),
    outboxEncryption: z.object({
      provider: z.enum(["local_key_ring", "kms_unconfigured"]),
      activeKeyVersion: z.string().min(1).max(64),
      localKeyRing: z.record(z.string(), z.string()),
    }),
    tokens: z.object({
      emailVerifyTtlSeconds: z.number().int().min(300).max(172_800),
      passwordResetTtlSeconds: z.number().int().min(300).max(7_200),
      emailChangeTtlSeconds: z.number().int().min(300).max(7_200),
    }),
    antiBot: z.object({
      provider: z.enum(["unconfigured", "local_test", "turnstile"]),
      siteKey: z.string(),
      secretKey: z.string(),
      expectedHostname: z.string(),
    }),
    email: z.object({
      provider: z.enum(["unconfigured", "in_memory_test", "local_mailpit", "postmark", "resend"]),
      fromAddress: z.string().min(3),
      smtpHost: z.string(),
      smtpPort: z.number().int().min(1).max(65_535),
      mailpitApiUrl: z.string(),
      /** Resend API key — never logged; empty means adapter fails closed at send time. */
      resendApiKey: z.string(),
      resendApiBaseUrl: z.string().min(1),
      /**
       * Svix webhook signing secret (`whsec_…`). Empty means the webhook HTTP endpoint
       * fails closed (503) — never processes unsigned events. Live delivery remains inactive.
       */
      resendWebhookSecret: z.string(),
    }),
    breachedPassword: z.object({
      mode: z.enum(["disabled_local", "hibp_k_anonymity"]),
    }),
    ageAssurance: z.object({
      provider: z.enum(["dob_only_unverified", "local_test_stub", "external_unconfigured"]),
    }),
  })
  .strict();

export type AuthConfig = z.infer<typeof authConfigSchema>;

export const serverConfigSchema = z
  .object({
    public: z.custom<PublicConfig>(),
    /**
     * Browser-reachable API origin used for Socket.IO tickets and absolute media URLs.
     * Distinct from `API_INTERNAL_ORIGIN` (Next.js server-side rewrite target).
     */
    apiPublicOrigin: z.string(),
    databaseUrl: z.string().min(1),
    databaseSslCa: z.string().optional(),
    databaseSslCaPath: z.string().optional(),
    redisUrl: z.string().min(1),
    sessionSecret: z.string().min(32),
    /** Dedicated HMAC secret for pseudonymising Redis rate-limit identifiers (never reuse SESSION_SECRET). */
    rateLimitKeySecret: z.string().min(32),
    /** Dedicated HMAC secret for signing API <-> isolated sandbox-renderer bundle requests. */
    sandboxRenderSigningSecret: z.string().min(32),
    /** Active key ID and key ring supporting zero-downtime HMAC key rotation for sandbox renderer. */
    sandboxRenderActiveKeyId: z.string().min(1).max(32),
    sandboxRenderSigningKeys: z.record(z.string(), z.string().min(32)),
    cookieSecure: z.boolean(),
    cookieSameSite: z.enum(["lax", "strict", "none"]),
    trustedProxyHops: z.number().int().min(0).max(5),
    /** True only when Cloudflare is directly in front of the trusted proxy chain. */
    trustCloudflareHeaders: z.boolean(),
    corsOrigins: z.array(z.string()),
    s3: z.object({
      endpoint: z.string().min(1),
      region: z.string().min(1),
      accessKeyId: z.string().min(1),
      secretAccessKey: z.string().min(1),
      bucketApproved: z.string().min(1),
      bucketQuarantine: z.string().min(1),
      forcePathStyle: z.boolean(),
    }),
    rateLimits: z.object({
      registerPerIpHour: z.number().int().positive(),
      loginPerIpHour: z.number().int().positive(),
      loginPerIdentifier15m: z.number().int().positive(),
      failedPasswordPerIdentifier15m: z.number().int().positive(),
      passwordResetPerIpHour: z.number().int().positive(),
      passwordResetPerIdentifierHour: z.number().int().positive(),
      passwordResetSubmitPerIpHour: z.number().int().positive(),
      emailVerifyPerIpHour: z.number().int().positive(),
      emailVerifySubmitPerIpHour: z.number().int().positive(),
      sessionCreatePerIpHour: z.number().int().positive(),
      sensitiveChangePerAccountHour: z.number().int().positive(),
      mfaVerifyPerAccount15m: z.number().int().positive(),
      mfaVerifyPerIpHour: z.number().int().positive(),
      globalAuthPerMinute: z.number().int().positive(),
    }),
    auth: authConfigSchema,
    logLevel: z.enum(["debug", "info", "warn", "error"]),
    publicRegistrationEnabled: z.boolean(),
    /** Controlled launch path; independent of PUBLIC_REGISTRATION_ENABLED. */
    inviteOnlyRegistrationEnabled: z.boolean(),
    retention: z.object({
      purgeEnabled: z.boolean(),
      purgeBatchSize: z.number().int().min(1).max(500),
      purgeIntervalMs: z.number().int().min(5_000).max(86_400_000),
    }),
    moderation: z.object({
      providerMode: z.enum(["unconfigured", "synthetic_local_adapter", "external_configured"]),
      blogQualityProviderMode: z.enum([
        "unconfigured",
        "synthetic_local_adapter",
        "external_configured",
      ]),
      officialPlatformHosts: z.array(z.string()),
      maxUploadBytes: z.number().int().min(1024).max(10_485_760),
      maxUploadsPerAccountPerHour: z.number().int().min(1).max(500),
      workerBatchSize: z.number().int().min(1).max(100),
      workerIntervalMs: z.number().int().min(500).max(60_000),
      jobTimeoutMs: z.number().int().min(1_000).max(120_000),
      mediaRetentionDays: z.number().int().min(1).max(90),
    }),
    messaging: z.object({
      encryption: z.object({
        provider: z.enum(["local_key_ring", "kms_unconfigured"]),
        activeKeyVersion: z.string().min(1).max(64),
        localKeyRing: z.record(z.string(), z.string()),
      }),
      searchHmacSecret: z.string().min(32),
      realtimeTicketTtlSeconds: z.number().int().min(10).max(120),
      maxConnectionsPerUser: z.number().int().min(1).max(20),
      outboxWorkerIntervalMs: z.number().int().min(250).max(30_000),
      messagePurgeEnabled: z.boolean(),
    }),
    communities: z.object({
      creationEligibilityMode: z.enum([
        "local_trust_only",
        "phase9_progression_required",
        "staff_only",
      ]),
    }),
    stagingAccess: z.custom<StagingAccessConfig>(),
  })
  .refine((c) => c.rateLimitKeySecret !== c.sessionSecret, {
    message: "RATE_LIMIT_KEY_SECRET must be distinct from SESSION_SECRET",
    path: ["rateLimitKeySecret"],
  })
  .refine((c) => c.sandboxRenderSigningSecret !== c.sessionSecret, {
    message: "SANDBOX_RENDER_SIGNING_SECRET must be distinct from SESSION_SECRET",
    path: ["sandboxRenderSigningSecret"],
  })
  .refine((c) => c.messaging.searchHmacSecret !== c.sessionSecret, {
    message: "MSG_SEARCH_HMAC_SECRET must be distinct from SESSION_SECRET",
    path: ["messaging", "searchHmacSecret"],
  });

export type ServerConfig = z.infer<typeof serverConfigSchema>;

export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigValidationError";
  }
}

function includesAny(value: string, markers: string[]): boolean {
  const lower = value.toLowerCase();
  return markers.some((m) => lower.includes(m.toLowerCase()));
}

const FINANCE_ENV_PREFIX = /^(STRIPE|PAYPAL|FINANCE|CRYPTO|PAYMENT|PAYMENTS|DISCORD)_/i;
const LOCAL_SETTLEMENT_ENV_NAME =
  /(LOCAL_SETTLEMENT|LOCAL_SIMULAT|SYNTHETIC_(PAYMENT|FINANCE|SETTLEMENT)|PAYMENTS?_SIMULAT|SIMULATE_(PAYMENT|SETTLEMENT))/i;
const SYNTHETIC_FINANCE_MARKERS = [
  "synthetic",
  "local_dev_only",
  "whsec_local",
  "ppwh_local",
  "acct_local",
  "local-dev-only",
];
/** Finance/Discord envelope keys read directly by API services; must be strong if provided. */
const FINANCE_KEY_ENV_NAMES = ["FINANCE_DESCRIPTOR_ENCRYPTION_KEY", "DISCORD_TOKEN_ENCRYPTION_KEY"];

function isTruthyFlag(value: string | undefined): boolean {
  const v = value?.trim().toLowerCase() ?? "";
  return v !== "" && v !== "0" && v !== "false" && v !== "no" && v !== "off";
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
}

/** Loopback, unspecified, `.local`/`.localhost`, or Docker-host aliases — never valid outside local. */
function hostIsLocalOnly(host: string): boolean {
  if (!host) return false;
  return (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host === "host.docker.internal" ||
    /^127\./.test(host) ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host === "local"
  );
}

function assertSafeNonLocalConfig(cfg: ServerConfig, env_: NodeJS.ProcessEnv = {}): void {
  const env = cfg.public.appEnv;

  if (env === "staging" || env === "production") {
    const nonLocalFailures: string[] = [];
    if (cfg.auth.antiBot.provider === "local_test") {
      nonLocalFailures.push("ANTIBOT_PROVIDER=local_test is forbidden in staging/production");
    }
    if (cfg.auth.ageAssurance.provider === "local_test_stub") {
      nonLocalFailures.push(
        "AGE_ASSURANCE_PROVIDER=local_test_stub is forbidden in staging/production",
      );
    }
    if (cfg.auth.mfa.encryptionProvider === "local_key_ring") {
      nonLocalFailures.push(
        "MFA_ENCRYPTION_PROVIDER=local_key_ring is forbidden in staging/production (production KMS pending owner approval)",
      );
    }
    if (cfg.auth.outboxEncryption.provider === "local_key_ring") {
      nonLocalFailures.push(
        "OUTBOX_ENCRYPTION_PROVIDER=local_key_ring is forbidden in staging/production (production KMS pending owner approval)",
      );
    }
    if (cfg.messaging.encryption.provider === "local_key_ring") {
      nonLocalFailures.push(
        "MSG_KMS_PROVIDER=local_key_ring is forbidden in staging/production (production messaging KMS pending owner approval)",
      );
    }
    if (cfg.communities.creationEligibilityMode === "local_trust_only") {
      nonLocalFailures.push(
        "COMMUNITY_CREATION_ELIGIBILITY_MODE=local_trust_only is forbidden in staging/production until Phase 9 progression & COMMUNITY-LEVEL approval",
      );
    }
    if (
      includesAny(cfg.messaging.searchHmacSecret, PLACEHOLDER_SECRETS) ||
      cfg.messaging.searchHmacSecret.length < 32
    ) {
      nonLocalFailures.push(
        "MSG_SEARCH_HMAC_SECRET is missing, placeholder, or inadequately generated",
      );
    }
    if (cfg.retention.purgeEnabled) {
      nonLocalFailures.push(
        "RETENTION_PURGE_ENABLED=true is forbidden in staging/production until legal retention schedules are approved (Decision Register RETENTION)",
      );
    }
    if (cfg.messaging.messagePurgeEnabled) {
      nonLocalFailures.push(
        "MSG_BODY_PURGE_ENABLED=true is forbidden in staging/production until message retention schedules are approved (Decision Register MSG-LIMITS-AND-RETENTION)",
      );
    }
    if (cfg.moderation.providerMode === "synthetic_local_adapter") {
      nonLocalFailures.push(
        "MODERATION_PROVIDER_MODE=synthetic_local_adapter is forbidden in staging/production (Decision Register MOD-VENDOR / AI-MODEL)",
      );
    }
    if (cfg.moderation.blogQualityProviderMode === "synthetic_local_adapter") {
      nonLocalFailures.push(
        "BLOG_QUALITY_PROVIDER_MODE=synthetic_local_adapter is forbidden in staging/production (Decision Register BLOG-QUALITY-AI-PROVIDER)",
      );
    }
    if (
      cfg.auth.email.provider === "in_memory_test" ||
      cfg.auth.email.provider === "local_mailpit"
    ) {
      nonLocalFailures.push(
        `EMAIL_PROVIDER=${cfg.auth.email.provider} is forbidden in staging/production`,
      );
    }
    if (
      cfg.auth.antiBot.provider === "turnstile" &&
      (!cfg.auth.antiBot.secretKey || !cfg.auth.antiBot.expectedHostname)
    ) {
      nonLocalFailures.push(
        "ANTIBOT_PROVIDER=turnstile requires ANTIBOT_SECRET_KEY and ANTIBOT_EXPECTED_HOSTNAME",
      );
    }
    if (
      includesAny(cfg.rateLimitKeySecret, PLACEHOLDER_SECRETS) ||
      cfg.rateLimitKeySecret.length < 32
    ) {
      nonLocalFailures.push(
        "RATE_LIMIT_KEY_SECRET is missing, placeholder, or inadequately generated",
      );
    }
    if (
      includesAny(cfg.sandboxRenderSigningSecret, PLACEHOLDER_SECRETS) ||
      cfg.sandboxRenderSigningSecret.length < 32
    ) {
      nonLocalFailures.push(
        "SANDBOX_RENDER_SIGNING_SECRET is missing, placeholder, or inadequately generated",
      );
    }
    if (cfg.sandboxRenderSigningSecret === cfg.sessionSecret) {
      nonLocalFailures.push("SANDBOX_RENDER_SIGNING_SECRET must not reuse SESSION_SECRET");
    }
    for (const [kId, kSecret] of Object.entries(cfg.sandboxRenderSigningKeys)) {
      if (includesAny(kSecret, PLACEHOLDER_SECRETS) || kSecret.length < 32) {
        nonLocalFailures.push(
          `SANDBOX_RENDER_SIGNING_KEYS entry "${kId}" is missing, placeholder, or shorter than 32 chars`,
        );
      }
      if (kSecret === cfg.sessionSecret) {
        nonLocalFailures.push(
          `SANDBOX_RENDER_SIGNING_KEYS entry "${kId}" must not reuse SESSION_SECRET`,
        );
      }
    }
    if (cfg.rateLimitKeySecret === cfg.sessionSecret) {
      nonLocalFailures.push("RATE_LIMIT_KEY_SECRET must not reuse SESSION_SECRET");
    }
    if (cfg.publicRegistrationEnabled) {
      nonLocalFailures.push(
        "PUBLIC_REGISTRATION_ENABLED must remain false in staging/production until age-assurance/legal approval",
      );
    }
    // Phase 12 Workstream B: staging is production-like. Every check below applies to BOTH
    // staging and production (fail closed); only the error label differs.
    const failures: string[] = nonLocalFailures;

    if (includesAny(cfg.databaseUrl, DEV_DB_MARKERS)) {
      failures.push("DATABASE_URL looks like a development credential");
    }
    if (includesAny(cfg.redisUrl, DEV_REDIS_MARKERS)) {
      failures.push("REDIS_URL looks like a development credential");
    }
    if (
      includesAny(cfg.s3.accessKeyId, DEV_S3_MARKERS) ||
      includesAny(cfg.s3.secretAccessKey, DEV_S3_MARKERS)
    ) {
      failures.push("Object storage credentials look like development values");
    }
    if (includesAny(cfg.sessionSecret, PLACEHOLDER_SECRETS) || cfg.sessionSecret.length < 32) {
      failures.push("SESSION_SECRET is missing, placeholder, or inadequately generated");
    }
    if (cfg.corsOrigins.includes("*")) {
      failures.push("Wildcard CORS origin is forbidden with credentialed auth");
    }
    if (cfg.corsOrigins.length === 0) {
      failures.push("CORS_ORIGINS (or PUBLIC_ORIGIN) must list at least one explicit https origin");
    }
    for (const origin of cfg.corsOrigins) {
      if (origin === "*") continue;
      if (origin.toLowerCase() === "null") {
        failures.push("CORS_ORIGINS must not include the opaque 'null' origin");
        continue;
      }
      if (!origin.startsWith("https://")) {
        failures.push("CORS_ORIGINS entries must be https origins in staging/production");
      }
      if (hostIsLocalOnly(hostOf(origin))) {
        failures.push(
          "CORS_ORIGINS must not include loopback or .local origins in staging/production",
        );
      }
      if (cfg.public.sandboxOrigin && origin === cfg.public.sandboxOrigin) {
        failures.push("SANDBOX_ORIGIN must never be a credentialed CORS origin");
      }
    }
    if (!cfg.cookieSecure) {
      failures.push("Authentication cookies must be Secure in staging/production");
    }
    if (cfg.cookieSameSite === "none") {
      failures.push("SameSite=None cookies are forbidden for first-party same-origin auth");
    }
    if (!cfg.public.publicOrigin.startsWith("https://")) {
      failures.push("PUBLIC_ORIGIN must be https in staging/production");
    }
    if (!cfg.public.sandboxOrigin.startsWith("https://")) {
      failures.push("SANDBOX_ORIGIN must be https in staging/production");
    }
    if (hostIsLocalOnly(hostOf(cfg.public.publicOrigin))) {
      failures.push("PUBLIC_ORIGIN must not be a loopback or .local host in staging/production");
    }
    if (hostIsLocalOnly(hostOf(cfg.public.sandboxOrigin))) {
      failures.push("SANDBOX_ORIGIN must not be a loopback or .local host in staging/production");
    }
    if (!cfg.apiPublicOrigin.trim()) {
      failures.push("API_PUBLIC_ORIGIN is required in staging/production");
    } else {
      try {
        const apiPublic = new URL(cfg.apiPublicOrigin);
        if (apiPublic.protocol !== "https:") {
          failures.push("API_PUBLIC_ORIGIN must be https in staging/production");
        }
        if (hostIsLocalOnly(apiPublic.hostname.toLowerCase().replace(/^\[|\]$/g, ""))) {
          failures.push(
            "API_PUBLIC_ORIGIN must not be a loopback or .local host in staging/production",
          );
        }
        if (cfg.public.sandboxOrigin && cfg.apiPublicOrigin === cfg.public.sandboxOrigin) {
          failures.push("API_PUBLIC_ORIGIN must not equal SANDBOX_ORIGIN");
        }
      } catch {
        failures.push("API_PUBLIC_ORIGIN is not a valid URL");
      }
    }
    if (isTruthyFlag(env_.ALLOW_INSECURE_DB_URL)) {
      failures.push("ALLOW_INSECURE_DB_URL is forbidden in staging/production");
    }

    // Local-only datastore / object-storage endpoints (S3Mock, loopback Postgres/Redis)
    if (hostIsLocalOnly(hostOf(cfg.s3.endpoint)) || /s3mock/i.test(cfg.s3.endpoint)) {
      failures.push(
        "S3_ENDPOINT points at a loopback/.local/S3Mock endpoint (local object storage is forbidden in staging/production)",
      );
    } else if (!cfg.s3.endpoint.startsWith("https://")) {
      failures.push("S3_ENDPOINT must be https in staging/production");
    }
    if (hostIsLocalOnly(hostOf(cfg.databaseUrl))) {
      failures.push("DATABASE_URL host is loopback/.local (local database forbidden)");
    }
    if (hostIsLocalOnly(hostOf(cfg.redisUrl))) {
      failures.push("REDIS_URL host is loopback/.local (local Redis forbidden)");
    }

    // Mailpit / local SMTP leakage outside local (explicit env only; defaults are harmless when
    // the provider is unconfigured/postmark but explicit values signal copied local config).
    for (const name of ["LOCAL_SMTP_HOST", "LOCAL_SMTP_PORT", "LOCAL_MAILPIT_API_URL"] as const) {
      if (env_[name]?.trim()) {
        failures.push(`${name} (Mailpit/local SMTP) must not be set in staging/production`);
      }
    }
    if (
      (cfg.auth.email.provider === "postmark" || cfg.auth.email.provider === "resend") &&
      hostIsLocalOnly(cfg.auth.email.fromAddress.split("@").pop()?.trim().toLowerCase() ?? "")
    ) {
      failures.push("EMAIL_FROM_ADDRESS must use a real sending domain, not a .local address");
    }
    if (cfg.auth.email.provider === "resend" && !cfg.auth.email.resendApiKey.trim()) {
      // Allowed to load config without a key so staging images can boot fail-closed;
      // the Resend adapter refuses to send until RESEND_API_KEY is present.
      failures.push(
        "EMAIL_PROVIDER=resend requires RESEND_API_KEY in staging/production (adapter remains inactive without owner-supplied credentials)",
      );
    }

    // Synthetic finance / local settlement markers (Phase 10 fail-closed carry-forward)
    for (const [name, rawValue] of Object.entries(env_)) {
      const value = rawValue?.trim() ?? "";
      if (!value) continue;
      if (LOCAL_SETTLEMENT_ENV_NAME.test(name)) {
        // Boolean-style switch: only an enabling value is a violation (explicit "false" is fine).
        if (!isTruthyFlag(value)) continue;
        failures.push(
          `${name} enables synthetic/local settlement and is forbidden in staging/production`,
        );
        continue;
      }
      if (FINANCE_ENV_PREFIX.test(name)) {
        if (/_LOCAL_/i.test(name)) {
          failures.push(`${name} is a local-only synthetic finance variable and must not be set`);
        } else if (includesAny(value, SYNTHETIC_FINANCE_MARKERS)) {
          failures.push(`${name} contains a synthetic/local finance marker`);
        }
      }
    }
    for (const name of FINANCE_KEY_ENV_NAMES) {
      const value = env_[name]?.trim();
      if (value && (value.length < 32 || includesAny(value, PLACEHOLDER_SECRETS))) {
        failures.push(`${name} is placeholder or shorter than 32 chars`);
      }
    }
    try {
      const pub = new URL(cfg.public.publicOrigin);
      const sand = new URL(cfg.public.sandboxOrigin);
      const pubHost = pub.hostname.toLowerCase();
      const sandHost = sand.hostname.toLowerCase();
      if (pubHost === sandHost) {
        failures.push("SANDBOX_ORIGIN must not share the authenticated app hostname");
      } else {
        // P4-REC-04: Enforce distinct registrable domain (different eTLD+1) so cookies cannot be scoped across subdomains
        const registrableTail = (host: string): string => {
          const parts = host.split(".").filter(Boolean);
          if (parts.length <= 2) return host;
          const lastTwo = parts.slice(-2).join(".");
          const multiPartTlds = new Set([
            "co.uk",
            "org.uk",
            "com.au",
            "co.jp",
            "co.nz",
            "com.br",
            "co.in",
          ]);
          if (multiPartTlds.has(lastTwo) && parts.length >= 3) {
            return parts.slice(-3).join(".");
          }
          return lastTwo;
        };
        if (registrableTail(pubHost) === registrableTail(sandHost)) {
          failures.push(
            "SANDBOX_ORIGIN must use a separate untrusted registrable domain (distinct eTLD+1) from PUBLIC_ORIGIN in production",
          );
        }
      }
    } catch {
      failures.push("PUBLIC_ORIGIN or SANDBOX_ORIGIN is not a valid URL");
    }
    try {
      const dbUrl = new URL(cfg.databaseUrl);
      if (dbUrl.protocol !== "postgres:" && dbUrl.protocol !== "postgresql:") {
        failures.push("DATABASE_URL must use postgres:// or postgresql:// protocol in production");
      } else {
        const sslMode = dbUrl.searchParams.get("sslmode")?.trim().toLowerCase();
        if (sslMode !== "verify-full") {
          failures.push(
            "DATABASE_URL must enforce verified TLS (sslmode=verify-full) in production",
          );
        }
        const dbUser = decodeURIComponent(dbUrl.username).trim().toLowerCase();
        const baseRole = dbUser.split(".")[0] ?? "";
        if (baseRole === "postgres" || baseRole === "retro_migrator") {
          failures.push(
            "DATABASE_URL in runtime config must use a least-privilege runtime role, not postgres or retro_migrator",
          );
        }
      }
    } catch {
      failures.push("DATABASE_URL is not a valid URL");
    }
    failures.push(...assertStagingAccessConfig(cfg.stagingAccess, env));
    if (failures.length > 0) {
      // Never include secret values in the error message
      throw new ConfigValidationError(`Unsafe ${env} configuration:\n- ${failures.join("\n- ")}`);
    }
  } else {
    const localFailures = assertStagingAccessConfig(cfg.stagingAccess, cfg.public.appEnv);
    if (localFailures.length > 0) {
      throw new ConfigValidationError(
        `Unsafe local configuration:\n- ${localFailures.join("\n- ")}`,
      );
    }
  }
}

function parseLocalMfaKeyRing(raw: string | undefined): Record<string, string> {
  if (!raw || !raw.trim()) return {};
  const ring: Record<string, string> = {};
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const sep = trimmed.indexOf(":");
    if (sep <= 0) {
      throw new ConfigValidationError("MFA_ENCRYPTION_KEYS entries must follow 'version:hex64'");
    }
    const version = trimmed.slice(0, sep).trim();
    const keyHex = trimmed.slice(sep + 1).trim();
    if (!/^[a-zA-Z0-9._-]{1,64}$/.test(version) || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
      throw new ConfigValidationError(
        `Invalid MFA_ENCRYPTION_KEYS entry for version "${version}" (requires 64-char hex 256-bit key)`,
      );
    }
    ring[version] = keyHex.toLowerCase();
  }
  return ring;
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const publicConfig = loadPublicConfig(env);
  const isLocal = publicConfig.appEnv === "local";
  const corsRaw = env.CORS_ORIGINS ?? env.PUBLIC_ORIGIN ?? "";
  const corsOrigins = corsRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const sandboxActiveKeyId = (env.SANDBOX_RENDER_ACTIVE_KEY_ID ?? "v1").trim() || "v1";
  const sandboxPrimarySecret =
    env.SANDBOX_RENDER_SIGNING_SECRET ??
    (isLocal ? "local_dev_only_sandbox_render_hmac_signing_key_v1_change_in_prod" : "");
  const sandboxKeyRing: Record<string, string> = {};
  if (env.SANDBOX_RENDER_SIGNING_KEYS?.trim()) {
    for (const pair of env.SANDBOX_RENDER_SIGNING_KEYS.split(",")) {
      const idx = pair.indexOf(":");
      if (idx > 0) {
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        if (k && v) sandboxKeyRing[k] = v;
      }
    }
  }
  if (!sandboxKeyRing[sandboxActiveKeyId] && sandboxPrimarySecret) {
    sandboxKeyRing[sandboxActiveKeyId] = sandboxPrimarySecret;
  }

  const apiPort = (env.API_PORT ?? env.PORT ?? "3001").trim() || "3001";
  const configuredApiPublicOrigin = env.API_PUBLIC_ORIGIN?.trim().replace(/\/+$/, "") ?? "";
  const apiPublicOrigin =
    configuredApiPublicOrigin || (isLocal ? `http://127.0.0.1:${apiPort}` : "");

  const cfg = serverConfigSchema.parse({
    public: publicConfig,
    apiPublicOrigin,
    databaseUrl: env.DATABASE_URL ?? "",
    databaseSslCa: env.DATABASE_SSL_CA?.trim() || undefined,
    databaseSslCaPath: env.DATABASE_SSL_CA_PATH?.trim() || undefined,
    redisUrl: env.REDIS_URL ?? "",
    sessionSecret: env.SESSION_SECRET ?? "",
    rateLimitKeySecret: env.RATE_LIMIT_KEY_SECRET ?? "",
    sandboxRenderSigningSecret: sandboxPrimarySecret,
    sandboxRenderActiveKeyId: sandboxActiveKeyId,
    sandboxRenderSigningKeys: sandboxKeyRing,
    cookieSecure: (env.COOKIE_SECURE ?? (isLocal ? "false" : "true")) === "true",
    cookieSameSite: (env.COOKIE_SAMESITE ?? "lax") as "lax" | "strict" | "none",
    trustedProxyHops: Number(env.TRUSTED_PROXY_HOPS ?? "0"),
    trustCloudflareHeaders: (env.TRUST_CLOUDFLARE_HEADERS ?? "false") === "true",
    corsOrigins,
    s3: {
      endpoint: env.S3_ENDPOINT ?? "",
      region: env.S3_REGION ?? "us-east-1",
      accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
      bucketApproved: env.S3_BUCKET_APPROVED ?? "approved",
      bucketQuarantine: env.S3_BUCKET_QUARANTINE ?? "quarantine",
      forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? "true") === "true",
    },
    rateLimits: {
      registerPerIpHour: Number(env.RATE_LIMIT_REGISTER_PER_IP_HOUR ?? "10"),
      loginPerIpHour: Number(env.RATE_LIMIT_LOGIN_PER_IP_HOUR ?? "30"),
      loginPerIdentifier15m: Number(env.RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M ?? "10"),
      failedPasswordPerIdentifier15m: Number(
        env.RATE_LIMIT_FAILED_PASSWORD_PER_IDENTIFIER_15M ?? "8",
      ),
      passwordResetPerIpHour: Number(env.RATE_LIMIT_PASSWORD_RESET_PER_IP_HOUR ?? "5"),
      passwordResetPerIdentifierHour: Number(
        env.RATE_LIMIT_PASSWORD_RESET_PER_IDENTIFIER_HOUR ?? "3",
      ),
      passwordResetSubmitPerIpHour: Number(
        env.RATE_LIMIT_PASSWORD_RESET_SUBMIT_PER_IP_HOUR ?? "20",
      ),
      emailVerifyPerIpHour: Number(env.RATE_LIMIT_EMAIL_VERIFY_PER_IP_HOUR ?? "20"),
      emailVerifySubmitPerIpHour: Number(env.RATE_LIMIT_EMAIL_VERIFY_SUBMIT_PER_IP_HOUR ?? "20"),
      sessionCreatePerIpHour: Number(env.RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR ?? "30"),
      sensitiveChangePerAccountHour: Number(
        env.RATE_LIMIT_SENSITIVE_CHANGE_PER_ACCOUNT_HOUR ?? "5",
      ),
      mfaVerifyPerAccount15m: Number(env.RATE_LIMIT_MFA_VERIFY_PER_ACCOUNT_15M ?? "10"),
      mfaVerifyPerIpHour: Number(env.RATE_LIMIT_MFA_VERIFY_PER_IP_HOUR ?? "30"),
      globalAuthPerMinute: Number(env.RATE_LIMIT_GLOBAL_AUTH_PER_MINUTE ?? "600"),
    },
    auth: {
      argon2: {
        memoryKiB: Number(env.ARGON2_MEMORY_KIB ?? "65536"),
        timeCost: Number(env.ARGON2_TIME_COST ?? "3"),
        parallelism: Number(env.ARGON2_PARALLELISM ?? "1"),
        maxConcurrency: Number(env.ARGON2_MAX_CONCURRENCY ?? "4"),
        maxQueueWaitMs: Number(env.ARGON2_MAX_QUEUE_WAIT_MS ?? "5000"),
        maxVerifyMemoryKiB: Number(env.ARGON2_MAX_VERIFY_MEMORY_KIB ?? "131072"),
        maxVerifyTimeCost: Number(env.ARGON2_MAX_VERIFY_TIME_COST ?? "6"),
        maxVerifyParallelism: Number(env.ARGON2_MAX_VERIFY_PARALLELISM ?? "4"),
        minPasswordLength: Number(env.AUTH_MIN_PASSWORD_LENGTH ?? "15"),
        maxPasswordLength: Number(env.AUTH_MAX_PASSWORD_LENGTH ?? "128"),
        maxPasswordBytes: Number(env.AUTH_MAX_PASSWORD_BYTES ?? "1024"),
      },
      sessions: {
        idleTtlSeconds: Number(env.SESSION_IDLE_TTL_SECONDS ?? "604800"),
        absoluteTtlSeconds: Number(env.SESSION_ABSOLUTE_TTL_SECONDS ?? "2592000"),
        restrictedIdleTtlSeconds: Number(env.SESSION_RESTRICTED_IDLE_TTL_SECONDS ?? "7200"),
        restrictedAbsoluteTtlSeconds: Number(
          env.SESSION_RESTRICTED_ABSOLUTE_TTL_SECONDS ?? "86400",
        ),
        staffIdleTtlSeconds: Number(env.STAFF_SESSION_IDLE_TTL_SECONDS ?? "1800"),
        staffAbsoluteTtlSeconds: Number(env.STAFF_SESSION_ABSOLUTE_TTL_SECONDS ?? "28800"),
        staffStepUpWindowSeconds: Number(env.STAFF_SESSION_STEP_UP_WINDOW_SECONDS ?? "600"),
        stepUpWindowSeconds: Number(env.SESSION_STEP_UP_WINDOW_SECONDS ?? "900"),
        lastSeenUpdateThrottleSeconds: Number(
          env.SESSION_LAST_SEEN_UPDATE_THROTTLE_SECONDS ?? "300",
        ),
      },
      mfa: {
        challengeTtlSeconds: Number(env.MFA_CHALLENGE_TTL_SECONDS ?? "300"),
        challengeMaxAttempts: Number(env.MFA_CHALLENGE_MAX_ATTEMPTS ?? "5"),
        totpWindowSteps: Number(env.MFA_TOTP_WINDOW_STEPS ?? "1"),
        recoveryCodeCount: Number(env.MFA_RECOVERY_CODE_COUNT ?? "10"),
        encryptionProvider: (env.MFA_ENCRYPTION_PROVIDER ??
          (isLocal ? "local_key_ring" : "kms_unconfigured")) as
          "local_key_ring" | "kms_unconfigured",
        activeKeyVersion: env.MFA_ACTIVE_KEY_VERSION?.trim() || "local-v1",
        localKeyRing: parseLocalMfaKeyRing(env.MFA_ENCRYPTION_KEYS),
      },
      outboxEncryption: {
        provider: (env.OUTBOX_ENCRYPTION_PROVIDER ??
          (isLocal ? "local_key_ring" : "kms_unconfigured")) as
          "local_key_ring" | "kms_unconfigured",
        activeKeyVersion: env.OUTBOX_ACTIVE_KEY_VERSION?.trim() || "outbox-local-v1",
        localKeyRing: parseLocalMfaKeyRing(env.OUTBOX_ENCRYPTION_KEYS),
      },
      tokens: {
        emailVerifyTtlSeconds: Number(env.EMAIL_VERIFY_TOKEN_TTL_SECONDS ?? "86400"),
        passwordResetTtlSeconds: Number(env.PASSWORD_RESET_TOKEN_TTL_SECONDS ?? "3600"),
        emailChangeTtlSeconds: Number(env.EMAIL_CHANGE_TOKEN_TTL_SECONDS ?? "3600"),
      },
      antiBot: {
        provider: (env.ANTIBOT_PROVIDER ?? (isLocal ? "local_test" : "unconfigured")) as
          "unconfigured" | "local_test" | "turnstile",
        siteKey: env.ANTIBOT_SITE_KEY ?? "",
        secretKey: env.ANTIBOT_SECRET_KEY ?? "",
        expectedHostname: env.ANTIBOT_EXPECTED_HOSTNAME ?? "",
      },
      email: {
        provider: (env.EMAIL_PROVIDER ?? (isLocal ? "local_mailpit" : "unconfigured")) as
          "unconfigured" | "in_memory_test" | "local_mailpit" | "postmark" | "resend",
        fromAddress: env.EMAIL_FROM_ADDRESS ?? "no-reply@project-space.local",
        smtpHost: env.LOCAL_SMTP_HOST ?? "127.0.0.1",
        smtpPort: Number(env.LOCAL_SMTP_PORT ?? "1025"),
        mailpitApiUrl: env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025",
        resendApiKey: env.RESEND_API_KEY ?? "",
        resendApiBaseUrl: env.RESEND_API_BASE_URL ?? "https://api.resend.com",
        resendWebhookSecret: env.RESEND_WEBHOOK_SECRET ?? "",
      },
      breachedPassword: {
        mode: (env.BREACHED_PASSWORD_CHECK_MODE ?? "disabled_local") as
          "disabled_local" | "hibp_k_anonymity",
      },
      ageAssurance: {
        provider: (env.AGE_ASSURANCE_PROVIDER ?? "dob_only_unverified") as
          "dob_only_unverified" | "local_test_stub" | "external_unconfigured",
      },
    },
    logLevel: (env.LOG_LEVEL ?? "info") as ServerConfig["logLevel"],
    publicRegistrationEnabled: (env.PUBLIC_REGISTRATION_ENABLED ?? "false") === "true",
    /**
     * Invite-only registration may be enabled without flipping PUBLIC_REGISTRATION_ENABLED.
     * Staging/production still reject PUBLIC_REGISTRATION_ENABLED=true; invite-only is the
     * controlled-launch path (Decision Register PUBLIC-REGISTRATION remains Unset).
     */
    inviteOnlyRegistrationEnabled: (env.INVITE_ONLY_REGISTRATION_ENABLED ?? "false") === "true",
    retention: {
      purgeEnabled: (env.RETENTION_PURGE_ENABLED ?? "false") === "true",
      purgeBatchSize: Number(env.RETENTION_PURGE_BATCH_SIZE ?? "50"),
      purgeIntervalMs: Number(env.RETENTION_PURGE_INTERVAL_MS ?? "60000"),
    },
    moderation: {
      providerMode: (env.MODERATION_PROVIDER_MODE ??
        (isLocal ? "synthetic_local_adapter" : "unconfigured")) as
        "unconfigured" | "synthetic_local_adapter" | "external_configured",
      blogQualityProviderMode: (env.BLOG_QUALITY_PROVIDER_MODE ??
        (isLocal ? "synthetic_local_adapter" : "unconfigured")) as
        "unconfigured" | "synthetic_local_adapter" | "external_configured",
      officialPlatformHosts: (env.MODERATION_OFFICIAL_PLATFORM_HOSTS ?? "")
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length > 0),
      maxUploadBytes: Number(env.MEDIA_MAX_UPLOAD_BYTES ?? String(10 * 1024 * 1024)),
      maxUploadsPerAccountPerHour: Number(env.MEDIA_MAX_UPLOADS_PER_ACCOUNT_HOUR ?? "30"),
      workerBatchSize: Number(env.MODERATION_WORKER_BATCH_SIZE ?? "20"),
      workerIntervalMs: Number(env.MODERATION_WORKER_INTERVAL_MS ?? "2000"),
      jobTimeoutMs: Number(env.MODERATION_JOB_TIMEOUT_MS ?? "15000"),
      mediaRetentionDays: Number(env.MEDIA_RETENTION_DAYS ?? "30"),
    },
    messaging: {
      encryption: (() => {
        const activeKeyVersion = env.MSG_ACTIVE_KEY_VERSION?.trim() || "msg-local-v1";
        const parsedRing = parseLocalMfaKeyRing(env.MSG_ENCRYPTION_KEYS);
        if (isLocal && Object.keys(parsedRing).length === 0) {
          parsedRing[activeKeyVersion] =
            "5f4dcc3b5aa765d61d8327deb882cf99a1b2c3d4e5f60718293a4b5c6d7e8f90";
        }
        return {
          provider: (env.MSG_KMS_PROVIDER ?? (isLocal ? "local_key_ring" : "kms_unconfigured")) as
            "local_key_ring" | "kms_unconfigured",
          activeKeyVersion,
          localKeyRing: parsedRing,
        };
      })(),
      searchHmacSecret:
        env.MSG_SEARCH_HMAC_SECRET ??
        (isLocal ? "local_dev_only_msg_search_hmac_secret_v1_change_in_prod_01234567" : ""),
      realtimeTicketTtlSeconds: Number(env.REALTIME_TICKET_TTL_SECONDS ?? "30"),
      maxConnectionsPerUser: Number(env.REALTIME_MAX_CONNECTIONS_PER_USER ?? "5"),
      outboxWorkerIntervalMs: Number(env.REALTIME_OUTBOX_WORKER_INTERVAL_MS ?? "1000"),
      messagePurgeEnabled: (env.MSG_BODY_PURGE_ENABLED ?? "false") === "true",
    },
    communities: {
      creationEligibilityMode: (env.COMMUNITY_CREATION_ELIGIBILITY_MODE ??
        (isLocal ? "local_trust_only" : "phase9_progression_required")) as
        "local_trust_only" | "phase9_progression_required" | "staff_only",
    },
    stagingAccess: loadStagingAccessConfig(env, publicConfig.appEnv),
  });

  assertSafeNonLocalConfig(cfg, env);
  return cfg;
}

export { loadPublicConfig } from "./public.js";
export type { PublicConfig } from "./public.js";
