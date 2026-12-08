import { loadServerConfig } from "@retro-social/config";
import { createLogger } from "@retro-social/logger";
import Redis from "ioredis";

async function main() {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "worker",
    env: config.public.appEnv,
    level: config.logLevel,
  });

  const redis = new Redis(config.redisUrl, {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });

  let ready = false;

  const shutdown = async (signal: string) => {
    logger.info("worker_shutdown", { signal });
    ready = false;
    try {
      await redis.quit();
    } catch {
      redis.disconnect();
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await redis.connect();
  const pong = await redis.ping();
  if (pong !== "PONG") {
    throw new Error("redis_ping_failed");
  }
  ready = true;
  logger.info("worker_ready", {
    redis: "ok",
    note: "No moderation/punishment jobs in Phase 1A",
  });

  setInterval(() => {
    if (!ready) return;
    void redis.ping().catch((err: unknown) => {
      logger.error("redis_ping_error", {
        error: err instanceof Error ? err.message : "unknown",
      });
    });
  }, 30_000);
}

main().catch((err: unknown) => {
  console.error(
    JSON.stringify({
      severity: "error",
      service: "worker",
      message: "worker_bootstrap_failed",
      error: err instanceof Error ? err.message : "unknown",
    }),
  );
  process.exit(1);
});
