import { describe, expect, it } from "vitest";
import { ConfigValidationError, loadServerConfig } from "./server.js";

const localEnv = {
  APP_ENV: "local",
  DATABASE_URL:
    "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev",
  REDIS_URL: "redis://:local_dev_only_redis@127.0.0.1:6379",
  SESSION_SECRET: "local_dev_only_but_long_enough_secret_value_32",
  PUBLIC_ORIGIN: "http://app.project-space.local:3000",
  SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
  S3_ENDPOINT: "http://127.0.0.1:9090",
  S3_ACCESS_KEY_ID: "local_dev_only_s3",
  S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
  CORS_ORIGINS: "http://app.project-space.local:3000",
  PUBLIC_REGISTRATION_ENABLED: "false",
};

describe("loadServerConfig", () => {
  it("accepts valid local configuration", () => {
    const cfg = loadServerConfig(localEnv);
    expect(cfg.public.appEnv).toBe("local");
    expect(cfg.rateLimits.loginPerIpHour).toBeGreaterThan(0);
    expect(cfg.publicRegistrationEnabled).toBe(false);
  });

  it("rejects production with development database credentials", () => {
    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "production",
        SESSION_SECRET: "a".repeat(48),
        COOKIE_SECURE: "true",
        PUBLIC_ORIGIN: "https://www.example.com",
        SANDBOX_ORIGIN: "https://sandbox.example.net",
        CORS_ORIGINS: "https://www.example.com",
        DATABASE_URL: "postgres://retrosocial_dev:local_dev_only_change_me@db/prod",
        REDIS_URL: "redis://:prod-strong-secret@redis:6379",
        S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
        S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
        ALLOW_INSECURE_DB_URL: "1",
      }),
    ).toThrow(ConfigValidationError);
  });

  it("rejects production placeholder session secrets without leaking them", () => {
    try {
      loadServerConfig({
        ...localEnv,
        APP_ENV: "production",
        SESSION_SECRET: "change-me-but-make-it-long-enough-32chars",
        COOKIE_SECURE: "true",
        PUBLIC_ORIGIN: "https://www.example.com",
        SANDBOX_ORIGIN: "https://sandbox.example.net",
        CORS_ORIGINS: "https://www.example.com",
        DATABASE_URL: "postgres://app:strong_prod_password@db:5432/app?sslmode=require",
        REDIS_URL: "rediss://:strong_prod_redis@redis:6379",
        S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
        S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      const message = String(err);
      expect(message).not.toContain("change-me-but-make-it-long-enough-32chars");
      expect(message).toMatch(/SESSION_SECRET|placeholder|inadequately/i);
    }
  });

  it("rejects wildcard CORS in production", () => {
    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "production",
        SESSION_SECRET: "a".repeat(48),
        COOKIE_SECURE: "true",
        PUBLIC_ORIGIN: "https://www.example.com",
        SANDBOX_ORIGIN: "https://sandbox.example.net",
        CORS_ORIGINS: "*",
        DATABASE_URL: "postgres://app:strong_prod_password@db:5432/app?sslmode=require",
        REDIS_URL: "rediss://:strong_prod_redis@redis:6379",
        S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
        S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
      }),
    ).toThrow(/Wildcard CORS/i);
  });

  it("keeps public config free of secrets", () => {
    const cfg = loadServerConfig(localEnv);
    const json = JSON.stringify(cfg.public);
    expect(json).not.toContain("SESSION_SECRET");
    expect(json).not.toContain(cfg.sessionSecret);
    expect(json).not.toContain(cfg.databaseUrl);
  });

  it("enforces sslmode=verify-full in production and rejects sslmode=require or ALLOW_INSECURE_DB_URL overrides", () => {
    const validProdEnv = {
      ...localEnv,
      APP_ENV: "production",
      SESSION_SECRET: "a".repeat(48),
      COOKIE_SECURE: "true",
      PUBLIC_ORIGIN: "https://www.example.com",
      SANDBOX_ORIGIN: "https://sandbox.example.net",
      CORS_ORIGINS: "https://www.example.com",
      DATABASE_URL:
        "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      REDIS_URL: "rediss://:strong_prod_redis@redis.example.com:6379",
      S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
      S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
    };

    expect(loadServerConfig(validProdEnv).public.appEnv).toBe("production");

    const insecureDbUrls = [
      "postgresql://app:strong_prod_pw@db.example.com:5432/postgres",
      "postgresql://app:strong_prod_pw@db.example.com:5432/postgres?sslmode=disable",
      "postgresql://app:strong_prod_pw@db.example.com:5432/postgres?sslmode=require",
      "postgresql://app:strong_prod_pw@db.example.com:5432/postgres?sslmode=verify-ca",
    ];

    for (const badDbUrl of insecureDbUrls) {
      expect(
        () =>
          loadServerConfig({
            ...validProdEnv,
            DATABASE_URL: badDbUrl,
            ALLOW_INSECURE_DB_URL: "1",
          }),
        `Should reject ${badDbUrl}`,
      ).toThrow(/sslmode=verify-full/i);
    }
  });

  it("rejects malformed PUBLIC_ORIGIN or SANDBOX_ORIGIN under Zod v4 validation", () => {
    expect(() =>
      loadServerConfig({
        ...localEnv,
        PUBLIC_ORIGIN: "not-a-valid-url",
      }),
    ).toThrow();
  });

  it("rejects local/test anti-bot, email, and age-assurance adapters in staging and production", () => {
    const validProdEnv = {
      ...localEnv,
      APP_ENV: "production",
      SESSION_SECRET: "a".repeat(48),
      COOKIE_SECURE: "true",
      PUBLIC_ORIGIN: "https://www.example.com",
      SANDBOX_ORIGIN: "https://sandbox.example.net",
      CORS_ORIGINS: "https://www.example.com",
      DATABASE_URL:
        "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      REDIS_URL: "rediss://:strong_prod_redis@redis.example.com:6379",
      S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
      S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
    };

    expect(() => loadServerConfig({ ...validProdEnv, ANTIBOT_PROVIDER: "local_test" })).toThrow(
      /ANTIBOT_PROVIDER=local_test/i,
    );

    expect(() =>
      loadServerConfig({ ...validProdEnv, AGE_ASSURANCE_PROVIDER: "local_test_stub" }),
    ).toThrow(/AGE_ASSURANCE_PROVIDER=local_test_stub/i);

    expect(() => loadServerConfig({ ...validProdEnv, EMAIL_PROVIDER: "local_mailpit" })).toThrow(
      /EMAIL_PROVIDER=local_mailpit/i,
    );

    expect(() => loadServerConfig({ ...validProdEnv, COOKIE_SAMESITE: "none" })).toThrow(
      /SameSite=None/i,
    );

    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        ANTIBOT_PROVIDER: "local_test",
      }),
    ).toThrow(/Unsafe staging configuration/i);
  });

  it("enforces Argon2id memory/time floor and session TTL ordering", () => {
    expect(() => loadServerConfig({ ...localEnv, ARGON2_MEMORY_KIB: "4096" })).toThrow();
    expect(() =>
      loadServerConfig({
        ...localEnv,
        SESSION_IDLE_TTL_SECONDS: "86400",
        SESSION_ABSOLUTE_TTL_SECONDS: "3600",
      }),
    ).toThrow();
  });
});
