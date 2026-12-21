import { describe, expect, it } from "vitest";
import { ConfigValidationError, loadServerConfig } from "./server.js";

const localEnv = {
  APP_ENV: "local",
  DATABASE_URL:
    "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev",
  REDIS_URL: "redis://:local_dev_only_redis@127.0.0.1:6379",
  SESSION_SECRET: "local_dev_only_but_long_enough_secret_value_32",
  RATE_LIMIT_KEY_SECRET: "local_dev_only_distinct_rate_limit_hmac_key_32",
  SANDBOX_RENDER_SIGNING_SECRET: "e".repeat(48),
  MSG_SEARCH_HMAC_SECRET: "f".repeat(48),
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
    expect(cfg.apiPublicOrigin).toBe("http://127.0.0.1:3001");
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
        API_PUBLIC_ORIGIN: "https://api.example.com",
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
        API_PUBLIC_ORIGIN: "https://api.example.com",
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
        API_PUBLIC_ORIGIN: "https://api.example.com",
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
      RATE_LIMIT_KEY_SECRET: "b".repeat(48),
      COOKIE_SECURE: "true",
      PUBLIC_ORIGIN: "https://www.example.com",
      SANDBOX_ORIGIN: "https://sandbox.example.net",
      API_PUBLIC_ORIGIN: "https://api.example.com",
      CORS_ORIGINS: "https://www.example.com",
      DATABASE_URL:
        "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      REDIS_URL: "rediss://:strong_prod_redis@redis.example.com:6379",
      S3_ENDPOINT: "https://example-account.r2.cloudflarestorage.com",
      S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
      S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
    };

    expect(loadServerConfig(validProdEnv).public.appEnv).toBe("production");
    expect(loadServerConfig(validProdEnv).apiPublicOrigin).toBe("https://api.example.com");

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

    // Reject admin/migrator roles in production runtime DATABASE_URL
    expect(() =>
      loadServerConfig({
        ...validProdEnv,
        DATABASE_URL:
          "postgresql://postgres.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      }),
    ).toThrow(/least-privilege runtime role/i);
    expect(() =>
      loadServerConfig({
        ...validProdEnv,
        DATABASE_URL:
          "postgresql://retro_migrator.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      }),
    ).toThrow(/least-privilege runtime role/i);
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
      RATE_LIMIT_KEY_SECRET: "b".repeat(48),
      COOKIE_SECURE: "true",
      PUBLIC_ORIGIN: "https://www.example.com",
      SANDBOX_ORIGIN: "https://sandbox.example.net",
      API_PUBLIC_ORIGIN: "https://api.example.com",
      CORS_ORIGINS: "https://www.example.com",
      DATABASE_URL:
        "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      REDIS_URL: "rediss://:strong_prod_redis@redis.example.com:6379",
      S3_ENDPOINT: "https://example-account.r2.cloudflarestorage.com",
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
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        ANTIBOT_PROVIDER: "local_test",
      }),
    ).toThrow(/Unsafe staging configuration/i);

    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        PUBLIC_REGISTRATION_ENABLED: "true",
      }),
    ).toThrow(/PUBLIC_REGISTRATION_ENABLED/i);
  });

  it("requires a dedicated RATE_LIMIT_KEY_SECRET distinct from SESSION_SECRET and rejects placeholders in staging/prod without leaking", () => {
    // Reusing SESSION_SECRET is rejected even locally
    expect(() =>
      loadServerConfig({
        ...localEnv,
        RATE_LIMIT_KEY_SECRET: localEnv.SESSION_SECRET,
      }),
    ).toThrow(/distinct from SESSION_SECRET/i);

    // Missing or short RATE_LIMIT_KEY_SECRET rejected
    expect(() =>
      loadServerConfig({
        ...localEnv,
        RATE_LIMIT_KEY_SECRET: "too-short",
      }),
    ).toThrow();

    // Placeholder RATE_LIMIT_KEY_SECRET rejected in staging without leaking the secret value
    const badSecret = "change-me-rate-limit-placeholder-secret-32chars";
    try {
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: badSecret,
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      expect(String(err)).not.toContain(badSecret);
      expect(String(err)).toMatch(/RATE_LIMIT_KEY_SECRET/i);
    }
  });

  it("enforces 15-char password minimum, Argon2id verification bounds, and session TTL ordering", () => {
    const defaults = loadServerConfig(localEnv);
    expect(defaults.auth.argon2.minPasswordLength).toBe(15);
    expect(defaults.auth.argon2.maxVerifyMemoryKiB).toBe(131_072);
    expect(defaults.auth.argon2.maxVerifyTimeCost).toBe(6);
    expect(defaults.auth.argon2.maxVerifyParallelism).toBe(4);
    expect(defaults.auth.argon2.maxQueueWaitMs).toBe(5_000);
    expect(defaults.trustCloudflareHeaders).toBe(false);

    expect(() => loadServerConfig({ ...localEnv, AUTH_MIN_PASSWORD_LENGTH: "12" })).toThrow();
    expect(() => loadServerConfig({ ...localEnv, ARGON2_MEMORY_KIB: "4096" })).toThrow();
    expect(() =>
      loadServerConfig({
        ...localEnv,
        ARGON2_MEMORY_KIB: "65536",
        ARGON2_MAX_VERIFY_MEMORY_KIB: "32768",
      }),
    ).toThrow(/maxVerifyMemoryKiB/i);
    expect(() =>
      loadServerConfig({
        ...localEnv,
        SESSION_IDLE_TTL_SECONDS: "86400",
        SESSION_ABSOLUTE_TTL_SECONDS: "3600",
      }),
    ).toThrow();
  });

  it("enforces staff session ordering and forbids local MFA key ring in staging/production", () => {
    const defaults = loadServerConfig(localEnv);
    expect(defaults.auth.sessions.staffIdleTtlSeconds).toBe(1_800);
    expect(defaults.auth.sessions.staffAbsoluteTtlSeconds).toBe(28_800);
    expect(defaults.auth.sessions.staffStepUpWindowSeconds).toBe(600);
    expect(defaults.auth.mfa.encryptionProvider).toBe("local_key_ring");

    expect(() =>
      loadServerConfig({
        ...localEnv,
        STAFF_SESSION_IDLE_TTL_SECONDS: "7200",
        STAFF_SESSION_ABSOLUTE_TTL_SECONDS: "3600",
      }),
    ).toThrow();

    expect(() =>
      loadServerConfig({
        ...localEnv,
        MFA_ENCRYPTION_KEYS: "v1:not-hex",
      }),
    ).toThrow(ConfigValidationError);

    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      }),
    ).toThrow(/MFA_ENCRYPTION_PROVIDER=local_key_ring/i);
  });

  it("P4-REC-04: rejects sandbox signing secret reuse/placeholder and same-registrable-domain SANDBOX_ORIGIN in production", () => {
    const sharedSecret = "x".repeat(48);
    expect(() =>
      loadServerConfig({
        ...localEnv,
        SESSION_SECRET: sharedSecret,
        SANDBOX_RENDER_SIGNING_SECRET: sharedSecret,
      }),
    ).toThrow(/SANDBOX_RENDER_SIGNING_SECRET/i);

    expect(() =>
      loadServerConfig({
        ...localEnv,
        SANDBOX_RENDER_SIGNING_KEYS: "v1:short",
      }),
    ).toThrow(/sandboxRenderSigningKeys|SANDBOX_RENDER_SIGNING_KEYS/i);

    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "production",
        DATABASE_URL:
          "postgres://retro_api_runtime:real-prod-db-pass-99@db.example-social.org:5432/retrosocial_prod?sslmode=verify-full",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        SANDBOX_RENDER_SIGNING_SECRET: "c".repeat(48),
        PUBLIC_ORIGIN: "https://app.example-social.org",
        SANDBOX_ORIGIN: "https://sandbox.example-social.org",
        API_PUBLIC_ORIGIN: "https://api.example-social.org",
        CORS_ALLOWED_ORIGINS: "https://app.example-social.org",
        ANTIBOT_PROVIDER: "turnstile",
        EMAIL_PROVIDER: "postmark",
        AGE_ASSURANCE_PROVIDER: "dob_only_unverified",
        MFA_ENCRYPTION_PROVIDER: "kms_unconfigured",
        MFA_ENCRYPTION_KEYS: "v1:" + "11".repeat(32),
        REDIS_URL: "rediss://:strong-prod-redis-pass@redis.internal:6380",
        S3_ENDPOINT: "https://s3.internal.example",
        S3_ACCESS_KEY: "prod-access-key-real",
        S3_SECRET_KEY: "prod-secret-key-real",
        S3_BUCKET_QUARANTINE: "prod-q",
        S3_BUCKET_APPROVED: "prod-a",
      }),
    ).toThrow(/separate untrusted registrable domain/i);
  });

  it("Phase 8: forbids local messaging KMS and local_trust_only community eligibility in staging/production", () => {
    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        MSG_KMS_PROVIDER: "local_key_ring",
      }),
    ).toThrow(/MSG_KMS_PROVIDER=local_key_ring/i);

    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        COMMUNITY_CREATION_ELIGIBILITY_MODE: "local_trust_only",
      }),
    ).toThrow(/COMMUNITY_CREATION_ELIGIBILITY_MODE=local_trust_only/i);

    expect(() =>
      loadServerConfig({
        ...localEnv,
        APP_ENV: "staging",
        SESSION_SECRET: "a".repeat(48),
        RATE_LIMIT_KEY_SECRET: "b".repeat(48),
        MSG_BODY_PURGE_ENABLED: "true",
      }),
    ).toThrow(/MSG_BODY_PURGE_ENABLED=true/i);

    const localCfg = loadServerConfig(localEnv);
    expect(localCfg.messaging.messagePurgeEnabled).toBe(false);
  });
});

describe("Phase 12 Workstream B: staging/production fail-closed hardening", () => {
  const hostedProd = {
    ...localEnv,
    APP_ENV: "production",
    SESSION_SECRET: "a".repeat(48),
    RATE_LIMIT_KEY_SECRET: "b".repeat(48),
    COOKIE_SECURE: "true",
    PUBLIC_ORIGIN: "https://www.example.com",
    SANDBOX_ORIGIN: "https://sandbox.example.net",
    API_PUBLIC_ORIGIN: "https://api.example.com",
    CORS_ORIGINS: "https://www.example.com",
    DATABASE_URL:
      "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:strong_prod_pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
    REDIS_URL: "rediss://:strong_prod_redis@redis.example.com:6379",
    S3_ENDPOINT: "https://example-account.r2.cloudflarestorage.com",
    S3_ACCESS_KEY_ID: "AKIA_PROD_EXAMPLE",
    S3_SECRET_ACCESS_KEY: "prod_not_dev_secret_value",
  };
  const hostedStaging = {
    ...hostedProd,
    APP_ENV: "staging",
    STAGING_ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
    STAGING_ACCESS_AUD: "staging-access-aud-placeholder",
    STAGING_ACCESS_ALLOWED_EMAILS: "tester@example.com",
    STAGING_ACCESS_SERVICE_TOKEN_IDS: "vercel-proxy.access",
  };

  it("accepts a fully hardened production and staging baseline", () => {
    expect(loadServerConfig(hostedProd).public.appEnv).toBe("production");
    expect(loadServerConfig(hostedStaging).public.appEnv).toBe("staging");
  });

  it("applies insecure cookie/origin/CORS checks to staging as well as production", () => {
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ COOKIE_SECURE: "false" }, /cookies must be Secure/i],
      [{ COOKIE_SAMESITE: "none" }, /SameSite=None/i],
      [{ PUBLIC_ORIGIN: "http://www.example.com" }, /PUBLIC_ORIGIN must be https/i],
      [{ SANDBOX_ORIGIN: "http://sandbox.example.net" }, /SANDBOX_ORIGIN must be https/i],
      [{ CORS_ORIGINS: "*" }, /Wildcard CORS/i],
      [{ CORS_ORIGINS: "http://www.example.com" }, /CORS_ORIGINS entries must be https/i],
      [{ CORS_ORIGINS: "https://localhost:3000" }, /CORS_ORIGINS must not include loopback/i],
      [{ CORS_ORIGINS: "https://sandbox.example.net" }, /never be a credentialed CORS origin/i],
      [{ CORS_ORIGINS: "null" }, /opaque 'null' origin/i],
      [
        { PUBLIC_ORIGIN: "https://app.project-space.local" },
        /PUBLIC_ORIGIN must not be a loopback/i,
      ],
      [{ SANDBOX_ORIGIN: "https://127.0.0.1:3005" }, /SANDBOX_ORIGIN must not be a loopback/i],
      [{ SANDBOX_ORIGIN: "https://sandbox.example.com" }, /separate untrusted registrable domain/i],
      [{ API_PUBLIC_ORIGIN: "" }, /API_PUBLIC_ORIGIN is required/i],
      [{ API_PUBLIC_ORIGIN: "http://api.example.com" }, /API_PUBLIC_ORIGIN must be https/i],
      [
        { API_PUBLIC_ORIGIN: "https://127.0.0.1:3001" },
        /API_PUBLIC_ORIGIN must not be a loopback/i,
      ],
    ];
    for (const base of [hostedStaging, hostedProd]) {
      for (const [override, pattern] of cases) {
        expect(
          () => loadServerConfig({ ...base, ...override }),
          `${base.APP_ENV} ${JSON.stringify(override)}`,
        ).toThrow(pattern);
      }
    }
  });

  it("labels errors per environment", () => {
    expect(() => loadServerConfig({ ...hostedStaging, COOKIE_SECURE: "false" })).toThrow(
      /Unsafe staging configuration/,
    );
    expect(() => loadServerConfig({ ...hostedProd, COOKIE_SECURE: "false" })).toThrow(
      /Unsafe production configuration/,
    );
  });

  it("rejects local_dev_only credentials and local datastores in staging and production", () => {
    for (const base of [hostedStaging, hostedProd]) {
      expect(() =>
        loadServerConfig({
          ...base,
          DATABASE_URL:
            "postgresql://retro_api_runtime:local_dev_only_change_me@db.example.com:5432/app?sslmode=verify-full",
        }),
      ).toThrow(/DATABASE_URL looks like a development credential/i);
      expect(() =>
        loadServerConfig({
          ...base,
          REDIS_URL: "rediss://:local_dev_only_redis@redis.example.com",
        }),
      ).toThrow(/REDIS_URL looks like a development credential/i);
      expect(() => loadServerConfig({ ...base, S3_ACCESS_KEY_ID: "local_dev_only_s3" })).toThrow(
        /Object storage credentials look like development/i,
      );
      expect(() =>
        loadServerConfig({
          ...base,
          SESSION_SECRET: "local_dev_only_but_long_enough_secret_value_32",
        }),
      ).toThrow(/SESSION_SECRET is missing, placeholder/i);
      expect(() => loadServerConfig({ ...base, S3_ENDPOINT: "http://127.0.0.1:9090" })).toThrow(
        /S3_ENDPOINT points at a loopback/i,
      );
      expect(() =>
        loadServerConfig({ ...base, S3_ENDPOINT: "http://s3mock.internal:9090" }),
      ).toThrow(/S3_ENDPOINT points at a loopback\/\.local\/S3Mock/i);
      expect(() =>
        loadServerConfig({
          ...base,
          DATABASE_URL:
            "postgresql://retro_api_runtime:strong_prod_pw@127.0.0.1:5433/app?sslmode=verify-full",
        }),
      ).toThrow(/DATABASE_URL host is loopback/i);
      expect(() =>
        loadServerConfig({ ...base, REDIS_URL: "rediss://:strong_prod_redis@localhost:6379" }),
      ).toThrow(/REDIS_URL host is loopback/i);
      expect(() => loadServerConfig({ ...base, ALLOW_INSECURE_DB_URL: "1" })).toThrow(
        /ALLOW_INSECURE_DB_URL is forbidden/i,
      );
    }
  });

  it("enforces verified DB TLS and runtime role on staging", () => {
    expect(() =>
      loadServerConfig({
        ...hostedStaging,
        DATABASE_URL:
          "postgresql://retro_api_runtime:strong_prod_pw@db.example.com:5432/app?sslmode=require",
      }),
    ).toThrow(/sslmode=verify-full/i);
    expect(() =>
      loadServerConfig({
        ...hostedStaging,
        DATABASE_URL:
          "postgresql://postgres:strong_prod_pw@db.example.com:5432/app?sslmode=verify-full",
      }),
    ).toThrow(/least-privilege runtime role/i);
  });

  it("rejects Mailpit / local SMTP configuration outside local", () => {
    for (const base of [hostedStaging, hostedProd]) {
      expect(() => loadServerConfig({ ...base, EMAIL_PROVIDER: "local_mailpit" })).toThrow(
        /EMAIL_PROVIDER=local_mailpit/i,
      );
      expect(() => loadServerConfig({ ...base, EMAIL_PROVIDER: "in_memory_test" })).toThrow(
        /EMAIL_PROVIDER=in_memory_test/i,
      );
      expect(() => loadServerConfig({ ...base, LOCAL_SMTP_HOST: "127.0.0.1" })).toThrow(
        /LOCAL_SMTP_HOST \(Mailpit/i,
      );
      expect(() => loadServerConfig({ ...base, LOCAL_SMTP_PORT: "1025" })).toThrow(
        /LOCAL_SMTP_PORT \(Mailpit/i,
      );
      expect(() =>
        loadServerConfig({ ...base, LOCAL_MAILPIT_API_URL: "http://127.0.0.1:8025" }),
      ).toThrow(/LOCAL_MAILPIT_API_URL \(Mailpit/i);
      expect(() =>
        loadServerConfig({
          ...base,
          EMAIL_PROVIDER: "postmark",
          EMAIL_FROM_ADDRESS: "no-reply@project-space.local",
        }),
      ).toThrow(/EMAIL_FROM_ADDRESS must use a real sending domain/i);
      expect(
        loadServerConfig({
          ...base,
          EMAIL_PROVIDER: "postmark",
          EMAIL_FROM_ADDRESS: "no-reply@mail.example.com",
        }).auth.email.provider,
      ).toBe("postmark");
    }
    // Local still permits Mailpit
    expect(loadServerConfig(localEnv).auth.email.provider).toBe("local_mailpit");
  });

  it("rejects synthetic finance markers and local settlement flags outside local without leaking values", () => {
    const secretish = "whsec_local_synthetic_project_space_stripe_v1";
    for (const base of [hostedStaging, hostedProd]) {
      try {
        loadServerConfig({ ...base, STRIPE_LOCAL_WEBHOOK_SECRET: secretish });
        expect.unreachable();
      } catch (err) {
        expect(err).toBeInstanceOf(ConfigValidationError);
        expect(String(err)).toMatch(
          /STRIPE_LOCAL_WEBHOOK_SECRET is a local-only synthetic finance/i,
        );
        expect(String(err)).not.toContain(secretish);
      }
      expect(() =>
        loadServerConfig({
          ...base,
          PAYPAL_LOCAL_WEBHOOK_SECRET: "ppwh_local_synthetic_project_space_paypal_v1",
        }),
      ).toThrow(/PAYPAL_LOCAL_WEBHOOK_SECRET is a local-only synthetic finance/i);
      expect(() =>
        loadServerConfig({
          ...base,
          STRIPE_WEBHOOK_SECRET: "whsec_local_synthetic_value_1234567890",
        }),
      ).toThrow(/STRIPE_WEBHOOK_SECRET contains a synthetic\/local finance marker/i);
      expect(() =>
        loadServerConfig({ ...base, STRIPE_ACCOUNT_ID: "acct_local_synthetic_ps" }),
      ).toThrow(/STRIPE_ACCOUNT_ID contains a synthetic\/local finance marker/i);
      expect(() =>
        loadServerConfig({ ...base, PAYMENTS_LOCAL_SETTLEMENT_ENABLED: "true" }),
      ).toThrow(/PAYMENTS_LOCAL_SETTLEMENT_ENABLED enables synthetic\/local settlement/i);
      expect(() => loadServerConfig({ ...base, ENABLE_LOCAL_SIMULATION: "1" })).toThrow(
        /ENABLE_LOCAL_SIMULATION enables synthetic\/local settlement/i,
      );
      expect(() =>
        loadServerConfig({ ...base, FINANCE_DESCRIPTOR_ENCRYPTION_KEY: "short" }),
      ).toThrow(/FINANCE_DESCRIPTOR_ENCRYPTION_KEY is placeholder or shorter/i);
      expect(() =>
        loadServerConfig({
          ...base,
          DISCORD_TOKEN_ENCRYPTION_KEY: "change-me-but-make-it-long-enough-32chars",
        }),
      ).toThrow(/DISCORD_TOKEN_ENCRYPTION_KEY is placeholder or shorter/i);
      // Explicitly-disabled flags and strong keys are accepted
      expect(
        loadServerConfig({
          ...base,
          PAYMENTS_LOCAL_SETTLEMENT_ENABLED: "false",
          FINANCE_DESCRIPTOR_ENCRYPTION_KEY: "k".repeat(48),
        }).public.appEnv,
      ).toBe(base.APP_ENV);
    }
    // Local-only finance variables remain permitted locally
    expect(
      loadServerConfig({ ...localEnv, STRIPE_LOCAL_WEBHOOK_SECRET: secretish }).public.appEnv,
    ).toBe("local");
  });

  it("keeps PUBLIC_REGISTRATION_ENABLED=true forbidden in production and staging", () => {
    expect(() => loadServerConfig({ ...hostedProd, PUBLIC_REGISTRATION_ENABLED: "true" })).toThrow(
      /PUBLIC_REGISTRATION_ENABLED must remain false/i,
    );
    expect(() =>
      loadServerConfig({ ...hostedStaging, PUBLIC_REGISTRATION_ENABLED: "true" }),
    ).toThrow(/PUBLIC_REGISTRATION_ENABLED must remain false/i);
  });

  it("allows invite-only registration flag without enabling public registration", () => {
    const cfg = loadServerConfig({
      ...hostedProd,
      INVITE_ONLY_REGISTRATION_ENABLED: "true",
      PUBLIC_REGISTRATION_ENABLED: "false",
    });
    expect(cfg.inviteOnlyRegistrationEnabled).toBe(true);
    expect(cfg.publicRegistrationEnabled).toBe(false);
  });

  it("rejects EMAIL_PROVIDER=resend in staging/production without RESEND_API_KEY", () => {
    expect(() =>
      loadServerConfig({
        ...hostedProd,
        EMAIL_PROVIDER: "resend",
        EMAIL_FROM_ADDRESS: "noreply@example.com",
        RESEND_API_KEY: "",
      }),
    ).toThrow(/RESEND_API_KEY/i);
  });

  it("accepts EMAIL_PROVIDER=resend in production when API key and real from-domain are set", () => {
    const cfg = loadServerConfig({
      ...hostedProd,
      EMAIL_PROVIDER: "resend",
      EMAIL_FROM_ADDRESS: "noreply@example.com",
      RESEND_API_KEY: "re_test_not_a_real_key_but_long_enough",
    });
    expect(cfg.auth.email.provider).toBe("resend");
    expect(cfg.auth.email.resendApiKey.length).toBeGreaterThan(0);
  });

  it("never echoes secret values in aggregated hosted-config errors", () => {
    const leak = "super-secret-leak-canary-value-0123456789";
    try {
      loadServerConfig({
        ...hostedProd,
        SESSION_SECRET: "change-me-" + leak,
        STRIPE_WEBHOOK_SECRET: "whsec_local_synthetic_" + leak,
        S3_SECRET_ACCESS_KEY: "local_dev_only_" + leak,
        COOKIE_SECURE: "false",
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      expect(String(err)).not.toContain(leak);
    }
  });

  it("fails closed when staging Access protection config is missing and forbids production Access enablement", () => {
    expect(() =>
      loadServerConfig({
        ...hostedStaging,
        STAGING_ACCESS_TEAM_DOMAIN: "",
        STAGING_ACCESS_AUD: "",
        STAGING_ACCESS_ALLOWED_EMAILS: "",
        STAGING_ACCESS_SERVICE_TOKEN_IDS: "",
      }),
    ).toThrow(/STAGING_ACCESS_TEAM_DOMAIN/i);
    expect(() =>
      loadServerConfig({ ...hostedStaging, STAGING_ACCESS_PROTECTION_ENABLED: "false" }),
    ).toThrow(/cannot be disabled in staging/i);
    expect(() =>
      loadServerConfig({ ...hostedProd, STAGING_ACCESS_PROTECTION_ENABLED: "true" }),
    ).toThrow(/forbidden in production/i);
    expect(loadServerConfig(hostedStaging).stagingAccess.enabled).toBe(true);
    expect(loadServerConfig(hostedProd).stagingAccess.enabled).toBe(false);
  });
});
