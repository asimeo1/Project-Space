import { Controller, Get, Header, Inject, Optional, Res } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { checkDatabaseHealth, type DbHandle } from "@retro-social/db/client";
import type { Response } from "express";
import type Redis from "ioredis";
import { AUTH_REDIS_CLIENT } from "./auth/auth.tokens.js";
import { APP_CONFIG, APP_DB_HANDLE } from "./tokens.js";

const READINESS_CHECK_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("readiness_timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error("readiness_check_failed"));
      },
    );
  });
}

@Controller("health")
export class HealthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Optional() @Inject(APP_DB_HANDLE) private readonly dbHandle?: DbHandle,
    @Optional() @Inject(AUTH_REDIS_CLIENT) private readonly redis?: Redis,
  ) {}

  /** Liveness: process is up. Does NOT touch dependencies (safe for container liveness probes). */
  @Get()
  @Header("Cache-Control", "no-store")
  @Header("X-Content-Type-Options", "nosniff")
  getHealth() {
    if (this.config.public.appEnv !== "local") {
      return { status: "ok" };
    }
    return {
      status: "ok",
      service: "api",
      env: this.config.public.appEnv,
      publicRegistrationEnabled: this.config.publicRegistrationEnabled,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Readiness: PostgreSQL (`select 1`) and Redis (`PING`) must both respond within a bounded
   * deadline. Returns 503 when either dependency is unavailable. Response bodies intentionally
   * contain only coarse "ok"/"error" states — never connection strings, hostnames, or error text.
   */
  @Get("ready")
  @Header("Cache-Control", "no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async getReady(@Res({ passthrough: true }) res: Response) {
    const [database, redis] = await Promise.all([this.checkDatabase(), this.checkRedis()]);
    const ready = database === "ok" && redis === "ok";
    if (!ready) {
      res.status(503);
    }
    return {
      status: ready ? "ready" : "not_ready",
      service: "api",
      checks: { database, redis },
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<"ok" | "error"> {
    if (!this.dbHandle) return "error";
    try {
      const result = await withTimeout(
        checkDatabaseHealth(this.dbHandle.pool),
        READINESS_CHECK_TIMEOUT_MS,
      );
      return result.ok ? "ok" : "error";
    } catch {
      return "error";
    }
  }

  private async checkRedis(): Promise<"ok" | "error"> {
    const redis = this.redis;
    if (!redis) return "error";
    try {
      // The shared auth Redis client is lazyConnect with enableOfflineQueue=false, so make sure
      // the connection is established (or establishing) before issuing PING.
      if (redis.status === "wait" || redis.status === "close" || redis.status === "end") {
        const connecting = redis.connect();
        connecting.catch(() => {});
        await withTimeout(connecting, READINESS_CHECK_TIMEOUT_MS);
      } else if (redis.status !== "ready") {
        await withTimeout(
          new Promise<void>((resolve, reject) => {
            const onReady = () => {
              redis.off("error", onError);
              resolve();
            };
            const onError = () => {
              redis.off("ready", onReady);
              reject(new Error("redis_not_ready"));
            };
            redis.once("ready", onReady);
            redis.once("error", onError);
          }),
          READINESS_CHECK_TIMEOUT_MS,
        );
      }
      const pong = await withTimeout(redis.ping(), READINESS_CHECK_TIMEOUT_MS);
      return pong === "PONG" ? "ok" : "error";
    } catch {
      return "error";
    }
  }
}
