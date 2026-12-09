import { z } from "zod";
import { loadPublicConfig, type PublicConfig } from "./public.js";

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

export const serverConfigSchema = z.object({
  public: z.custom<PublicConfig>(),
  databaseUrl: z.string().min(1),
  redisUrl: z.string().min(1),
  sessionSecret: z.string().min(32),
  cookieSecure: z.boolean(),
  cookieSameSite: z.enum(["lax", "strict", "none"]),
  trustedProxyHops: z.number().int().min(0).max(5),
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
    passwordResetPerIpHour: z.number().int().positive(),
    emailVerifyPerIpHour: z.number().int().positive(),
  }),
  logLevel: z.enum(["debug", "info", "warn", "error"]),
  publicRegistrationEnabled: z.boolean(),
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

function assertSafeProduction(cfg: ServerConfig): void {
  if (cfg.public.appEnv !== "production") return;

  const failures: string[] = [];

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
  if (!cfg.cookieSecure) {
    failures.push("Authentication cookies must be Secure in production");
  }
  if (!cfg.public.publicOrigin.startsWith("https://")) {
    failures.push("PUBLIC_ORIGIN must be https in production");
  }
  if (!cfg.public.sandboxOrigin.startsWith("https://")) {
    failures.push("SANDBOX_ORIGIN must be https in production");
  }
  try {
    const pub = new URL(cfg.public.publicOrigin);
    const sand = new URL(cfg.public.sandboxOrigin);
    if (pub.hostname === sand.hostname) {
      failures.push("SANDBOX_ORIGIN must not share the authenticated app hostname");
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
        failures.push("DATABASE_URL must enforce verified TLS (sslmode=verify-full) in production");
      }
    }
  } catch {
    failures.push("DATABASE_URL is not a valid URL");
  }
  if (cfg.publicRegistrationEnabled) {
    failures.push(
      "PUBLIC_REGISTRATION_ENABLED must remain false until age-assurance/legal approval",
    );
  }

  if (failures.length > 0) {
    // Never include secret values in the error message
    throw new ConfigValidationError(`Unsafe production configuration:\n- ${failures.join("\n- ")}`);
  }
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const publicConfig = loadPublicConfig(env);
  const corsRaw = env.CORS_ORIGINS ?? env.PUBLIC_ORIGIN ?? "";
  const corsOrigins = corsRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const cfg = serverConfigSchema.parse({
    public: publicConfig,
    databaseUrl: env.DATABASE_URL ?? "",
    redisUrl: env.REDIS_URL ?? "",
    sessionSecret: env.SESSION_SECRET ?? "",
    cookieSecure:
      (env.COOKIE_SECURE ?? (publicConfig.appEnv === "production" ? "true" : "false")) === "true",
    cookieSameSite: (env.COOKIE_SAMESITE ?? "lax") as "lax" | "strict" | "none",
    trustedProxyHops: Number(env.TRUSTED_PROXY_HOPS ?? "0"),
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
      passwordResetPerIpHour: Number(env.RATE_LIMIT_PASSWORD_RESET_PER_IP_HOUR ?? "5"),
      emailVerifyPerIpHour: Number(env.RATE_LIMIT_EMAIL_VERIFY_PER_IP_HOUR ?? "20"),
    },
    logLevel: (env.LOG_LEVEL ?? "info") as ServerConfig["logLevel"],
    publicRegistrationEnabled: (env.PUBLIC_REGISTRATION_ENABLED ?? "false") === "true",
  });

  assertSafeProduction(cfg);
  return cfg;
}

export { loadPublicConfig } from "./public.js";
export type { PublicConfig } from "./public.js";
