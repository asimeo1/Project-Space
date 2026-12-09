import { loadServerConfig } from "@retro-social/config";
import { createDb } from "@retro-social/db/client";
import { createLogger } from "@retro-social/logger";
import Redis from "ioredis";
import { createOutboxEmailTransport, OutboxEmailDispatcher } from "./outbox-dispatcher.js";
import { RetentionPurgeWorker } from "./retention-purge.js";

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

  const dbHandle = createDb({
    connectionString: config.databaseUrl,
    max: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    applicationName: "project-space-worker",
    tls:
      config.databaseSslCa || config.databaseSslCaPath
        ? { ca: config.databaseSslCa, caPath: config.databaseSslCaPath }
        : undefined,
  });

  const emailTransport = createOutboxEmailTransport(config.public.appEnv, config.auth.email);
  const outboxDispatcher = new OutboxEmailDispatcher(dbHandle, config, emailTransport);
  const retentionPurgeWorker = new RetentionPurgeWorker(dbHandle, {
    batchSize: config.retention.purgeBatchSize,
  });

  let ready = false;
  let polling = false;
  let purging = false;

  const shutdown = async (signal: string) => {
    logger.info("worker_shutdown", { signal });
    ready = false;
    try {
      await redis.quit();
    } catch {
      redis.disconnect();
    }
    await dbHandle.close().catch(() => {});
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
    emailProvider: emailTransport.providerName,
  });

  setInterval(() => {
    if (!ready || polling) return;
    polling = true;
    void outboxDispatcher
      .processBatch()
      .then((res) => {
        if (res.claimed > 0) {
          logger.info("worker_outbox_batch", { ...res });
        }
      })
      .catch((err: unknown) => {
        logger.error("worker_outbox_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        polling = false;
      });
  }, 2_000);

  if (config.retention.purgeEnabled) {
    setInterval(() => {
      if (!ready || purging) return;
      purging = true;
      void retentionPurgeWorker
        .processBatch()
        .then((res) => {
          if (res.evidencePurged > 0 || res.abuseSignalsDeleted > 0) {
            logger.info("worker_retention_purge_batch", { ...res });
          }
        })
        .catch((err: unknown) => {
          logger.error("worker_retention_purge_error", {
            error: err instanceof Error ? err.message : "unknown",
          });
        })
        .finally(() => {
          purging = false;
        });
    }, config.retention.purgeIntervalMs);
  }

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
