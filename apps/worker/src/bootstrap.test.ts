import { describe, expect, it } from "vitest";
import { checkWorkerBootstrap } from "./bootstrap.js";

describe("worker bootstrap (unit)", () => {
  it("loads config for worker readiness without connecting", async () => {
    const result = await checkWorkerBootstrap({
      APP_ENV: "local",
      DATABASE_URL:
        "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev",
      REDIS_URL: "redis://:local_dev_only_redis@127.0.0.1:6379",
      SESSION_SECRET: "local_dev_only_but_long_enough_secret_value_32",
      RATE_LIMIT_KEY_SECRET: "local_dev_only_distinct_rate_limit_hmac_key_32",
      PUBLIC_ORIGIN: "http://app.project-space.local:3000",
      SANDBOX_ORIGIN: "http://sandbox.project-space.local:3005",
      S3_ENDPOINT: "http://127.0.0.1:9090",
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      CORS_ORIGINS: "http://app.project-space.local:3000",
    });
    expect(result.ok).toBe(true);
  });
});
