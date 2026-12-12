import "reflect-metadata";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import { AppModule } from "./app.module.js";
import { loadServerConfig } from "@retro-social/config";
import type { INestApplication } from "@nestjs/common";

const testEnv = {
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
  PUBLIC_REGISTRATION_ENABLED: "false",
};

describe("API health (unit/smoke)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    Object.assign(process.env, testEnv);
    const config = loadServerConfig(process.env);
    app = await NestFactory.create(AppModule.forRoot(config), { logger: false });
    app.setGlobalPrefix("v1");
    await app.init();
  }, 30_000);

  afterAll(async () => {
    await app.close();
  });

  it("returns health ok without stack traces", async () => {
    const res = await request(app.getHttpServer()).get("/v1/health").expect(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("api");
    expect(res.body.publicRegistrationEnabled).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/at\s+\w+\s+\(/);
  });

  it("readiness reports coarse dependency states without leaking connection details", async () => {
    const res = await request(app.getHttpServer()).get("/v1/health/ready");
    // 200 when local Postgres+Redis are up, 503 otherwise; shape is identical either way.
    expect([200, 503]).toContain(res.status);
    expect(["ready", "not_ready"]).toContain(res.body.status);
    expect(["ok", "error"]).toContain(res.body.checks.database);
    expect(["ok", "error"]).toContain(res.body.checks.redis);
    expect(res.status === 200).toBe(res.body.status === "ready");
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("postgres://");
    expect(serialized).not.toContain("redis://");
    expect(serialized).not.toContain("local_dev_only");
  });
});
