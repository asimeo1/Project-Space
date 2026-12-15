import { loadServerConfig } from "@retro-social/config";
import { createDb } from "@retro-social/db/client";
import { createLogger } from "@retro-social/logger";
import { S3MediaStorageClient } from "@retro-social/moderation";
import Redis from "ioredis";
import { startWorkerHeartbeat } from "./heartbeat.js";
import { ModerationJobProcessor } from "./moderation-processor.js";
import {
  buildReadinessSnapshot,
  probeDatabase,
  probePhase9Baseline,
  type DependencyState,
} from "./readiness.js";
import { sanitizeDbErrorMeta } from "./sql-error.js";
import { createOutboxEmailTransport, OutboxEmailDispatcher } from "./outbox-dispatcher.js";
import { PopularityMetricsWorker, SecurityRevocationWorker } from "./phase5-workers.js";
import {
  BlogQualityWorker,
  BlogRankingWorker,
  BulletinExpiryWorker,
  EngagementFraudWorker,
  ScheduledPublicationWorker,
} from "./phase6-workers.js";
import { RetentionPurgeWorker } from "./retention-purge.js";
import { ForumActivityReconcileWorker, ForumNotificationWorker } from "./phase7-workers.js";
import {
  MessagingNotificationWorker,
  purgePhase8ExpiredRecords,
  RealtimeOutboxWorker,
} from "./phase8-workers.js";
import {
  AchievementEvaluationWorker,
  LeaderboardSnapshotWorker,
  PendingHoldReleaseWorker,
  ProgressionEventWorker,
  ProgressionFraudWorker,
  ProgressionReconciliationWorker,
} from "./phase9-workers.js";
import {
  DiscordSyncWorker,
  FinancialReconciliationWorker,
  InvoiceExpiryWorker,
  PaymentRewardOutboxWorker,
  SupporterLeaderboardWorker,
} from "./phase10-workers.js";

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
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    applicationName: "project-space-worker",
    tls:
      config.databaseSslCa || config.databaseSslCaPath
        ? { ca: config.databaseSslCa, caPath: config.databaseSslCaPath }
        : undefined,
  });

  const emailTransport = createOutboxEmailTransport(config.public.appEnv, config.auth.email);
  const outboxDispatcher = new OutboxEmailDispatcher(dbHandle, config, emailTransport);
  const mediaStorage = new S3MediaStorageClient(config.s3);
  const moderationProcessor = new ModerationJobProcessor(dbHandle, config, mediaStorage);
  const retentionPurgeWorker = new RetentionPurgeWorker(dbHandle, {
    batchSize: config.retention.purgeBatchSize,
  });
  const popularityMetricsWorker = new PopularityMetricsWorker(dbHandle);
  const securityRevocationWorker = new SecurityRevocationWorker(dbHandle);
  const blogQualityWorker = new BlogQualityWorker(dbHandle, config);
  const scheduledPublicationWorker = new ScheduledPublicationWorker(dbHandle, blogQualityWorker);
  const blogRankingWorker = new BlogRankingWorker(dbHandle);
  const engagementFraudWorker = new EngagementFraudWorker(dbHandle);
  const bulletinExpiryWorker = new BulletinExpiryWorker(dbHandle);

  let processorsEnabled = false;
  let redisState: DependencyState = "unknown";
  let databaseState: DependencyState = "unknown";
  let phase9BaselineState: "ready" | "missing" | "incomplete" | "unknown" = "unknown";
  let heartbeatState: DependencyState = "unknown";
  let lastPhase9Deferred: string | null = null;
  let polling = false;
  let moderating = false;
  let purging = false;
  let phase5Running = false;
  let phase6Running = false;

  let stopHeartbeat: () => void = () => undefined;

  const publishReadiness = (event: string) => {
    const snap = buildReadinessSnapshot({
      redis: redisState,
      database: databaseState,
      phase9Baseline: phase9BaselineState,
      heartbeat: heartbeatState,
    });
    logger.info(event, {
      ...snap,
      emailProvider: emailTransport.providerName,
    });
  };

  const shutdown = async (signal: string) => {
    logger.info("worker_shutdown", { signal });
    processorsEnabled = false;
    stopHeartbeat();
    mediaStorage.close();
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

  logger.info("worker_process_started", { emailProvider: emailTransport.providerName });

  await redis.connect();
  const pong = await redis.ping();
  if (pong !== "PONG") {
    throw new Error("redis_ping_failed");
  }
  redisState = "ok";
  logger.info("worker_redis_ok", {});

  const dbProbe = await probeDatabase(dbHandle);
  if (!dbProbe.ok) {
    databaseState = "down";
    publishReadiness("worker_database_unavailable");
    throw new Error(`database_probe_failed:${dbProbe.sqlstate ?? "unknown"}`);
  }
  databaseState = "ok";
  logger.info("worker_database_ok", {});

  const baselineProbe = await probePhase9Baseline(dbHandle);
  phase9BaselineState = baselineProbe.state;
  if (baselineProbe.state !== "ready") {
    logger.warn("worker_phase9_baseline_degraded", {
      state: baselineProbe.state,
      missing: baselineProbe.missing,
      sqlstate: baselineProbe.sqlstate,
    });
  } else {
    logger.info("worker_phase9_baseline_ok", {});
  }

  processorsEnabled = true;
  publishReadiness("worker_processors_enabled");
  // Backward-compatible signal: processors may run; not equivalent to fullyReady.
  publishReadiness("worker_ready");

  setInterval(() => {
    if (!processorsEnabled || polling) return;
    polling = true;
    void outboxDispatcher
      .processBatch()
      .then((res) => {
        if (res.claimed > 0) {
          logger.info("worker_outbox_batch", { ...res });
        }
      })
      .catch((err: unknown) => {
        const s = sanitizeDbErrorMeta(err);
        logger.error("worker_outbox_error", {
          error: s.errorMessage,
          sqlstate: s.sqlstate,
        });
      })
      .finally(() => {
        polling = false;
      });
  }, 2_000);

  setInterval(() => {
    if (!processorsEnabled || moderating) return;
    moderating = true;
    void moderationProcessor
      .processBatch()
      .then((res) => {
        if (res.claimed > 0) {
          logger.info("worker_moderation_batch", { ...res });
        }
      })
      .catch((err: unknown) => {
        const s = sanitizeDbErrorMeta(err);
        logger.error("worker_moderation_error", {
          error: s.errorMessage,
          sqlstate: s.sqlstate,
        });
      })
      .finally(() => {
        moderating = false;
      });
  }, config.moderation.workerIntervalMs);

  if (config.retention.purgeEnabled) {
    setInterval(() => {
      if (!processorsEnabled || purging) return;
      purging = true;
      void retentionPurgeWorker
        .processBatch(new Date(), mediaStorage)
        .then((res) => {
          if (
            res.evidencePurged > 0 ||
            res.abuseSignalsDeleted > 0 ||
            res.orphanedMediaPurged > 0 ||
            res.expiredMediaPurged > 0
          ) {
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
    if (!processorsEnabled || phase5Running) return;
    phase5Running = true;
    void (async () => {
      const revRes = await securityRevocationWorker.processBatch();
      const popRes = await popularityMetricsWorker.processBatch();
      if (revRes.processedRevocations > 0) {
        logger.info("worker_phase5_revocations", { ...revRes });
      }
      if (popRes.updatedLayouts > 0) {
        logger.info("worker_phase5_popularity", { ...popRes });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase5_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        phase5Running = false;
      });
  }, 60_000);

  setInterval(() => {
    if (!processorsEnabled || phase6Running) return;
    phase6Running = true;
    void (async () => {
      const schedRes = await scheduledPublicationWorker.processBatch();
      const qualRes = await blogQualityWorker.processBatch();
      const rankRes = await blogRankingWorker.processBatch();
      const fraudRes = await engagementFraudWorker.processBatch();
      const bulRes = await bulletinExpiryWorker.processBatch();
      if (
        schedRes.published > 0 ||
        schedRes.blocked > 0 ||
        qualRes.evaluated > 0 ||
        rankRes.snapshotsUpdated > 0 ||
        fraudRes.signalsRaised > 0 ||
        bulRes.expiredCount > 0
      ) {
        logger.info("worker_phase6_batch", {
          schedRes,
          qualRes,
          rankRes,
          fraudRes,
          bulRes,
        });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase6_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        phase6Running = false;
      });
  }, 30_000);

  const forumReconcileWorker = new ForumActivityReconcileWorker(dbHandle);
  const forumNotificationWorker = new ForumNotificationWorker(dbHandle);
  let phase7Running = false;
  setInterval(() => {
    if (!processorsEnabled || phase7Running) return;
    phase7Running = true;
    void (async () => {
      const notifRes = await forumNotificationWorker.runBatch();
      const recRes = await forumReconcileWorker.runBatch();
      if (notifRes.notified > 0 || recRes.reconciledBoards > 0) {
        logger.info("worker_phase7_batch", { notifRes, recRes });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase7_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        phase7Running = false;
      });
  }, 60_000);

  const realtimeOutboxWorker = new RealtimeOutboxWorker(dbHandle, redis);
  const messagingNotificationWorker = new MessagingNotificationWorker(dbHandle);
  let outboxRunning = false;
  setInterval(() => {
    if (!processorsEnabled || outboxRunning) return;
    outboxRunning = true;
    void realtimeOutboxWorker
      .runBatch()
      .then((res) => {
        if (res.claimed > 0) {
          logger.info("worker_realtime_outbox_batch", { ...res });
        }
      })
      .catch((err: unknown) => {
        logger.error("worker_realtime_outbox_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        outboxRunning = false;
      });
  }, config.messaging.outboxWorkerIntervalMs);

  let phase8Running = false;
  setInterval(() => {
    if (!processorsEnabled || phase8Running) return;
    phase8Running = true;
    void (async () => {
      const notifRes = await messagingNotificationWorker.runBatch();
      const purgeRes = await purgePhase8ExpiredRecords(dbHandle, new Date(), {
        allowMessageBodyPurge:
          config.retention.purgeEnabled && config.messaging.messagePurgeEnabled,
      });
      if (notifRes.notified > 0 || purgeRes.purgedMessages > 0 || purgeRes.purgedOutboxEvents > 0) {
        logger.info("worker_phase8_batch", { notifRes, purgeRes });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase8_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        phase8Running = false;
      });
  }, 15_000);

  // Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards workers
  const progressionEventWorker = new ProgressionEventWorker(dbHandle);
  const pendingHoldReleaseWorker = new PendingHoldReleaseWorker(dbHandle);
  const achievementEvaluationWorker = new AchievementEvaluationWorker(dbHandle);
  const progressionFraudWorker = new ProgressionFraudWorker(dbHandle);
  const leaderboardSnapshotWorker = new LeaderboardSnapshotWorker(dbHandle);
  const progressionReconciliationWorker = new ProgressionReconciliationWorker(dbHandle);

  let p9EventsRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p9EventsRunning) return;
    p9EventsRunning = true;
    void progressionEventWorker
      .runBatch()
      .then((res) => {
        if (res.deferred) {
          phase9BaselineState =
            res.deferred === "phase9_baseline_missing" ? "missing" : "incomplete";
          if (lastPhase9Deferred !== res.deferred) {
            logger.warn("worker_phase9_baseline_deferred", {
              deferred: res.deferred,
              missing: res.baselineMissing ?? [],
            });
            lastPhase9Deferred = res.deferred;
          }
          return;
        }
        if (lastPhase9Deferred !== null) {
          phase9BaselineState = "ready";
          logger.info("worker_phase9_baseline_recovered", {});
          lastPhase9Deferred = null;
        }
        if (res.claimed > 0) logger.info("worker_phase9_events", { ...res });
      })
      .catch((err: unknown) => {
        const s = sanitizeDbErrorMeta(err);
        logger.error("worker_phase9_events_error", {
          error: s.errorMessage,
          sqlstate: s.sqlstate,
        });
      })
      .finally(() => {
        p9EventsRunning = false;
      });
  }, 2_000);

  let p9AchRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p9AchRunning) return;
    p9AchRunning = true;
    void achievementEvaluationWorker
      .runBatch()
      .then((res) => {
        if (res.unlockedCount > 0) logger.info("worker_phase9_achievements", { ...res });
      })
      .catch((err: unknown) => {
        logger.error("worker_phase9_achievements_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        p9AchRunning = false;
      });
  }, 10_000);

  let p9HoldsFraudRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p9HoldsFraudRunning) return;
    p9HoldsFraudRunning = true;
    void (async () => {
      const holdRes = await pendingHoldReleaseWorker.runBatch();
      const fraudRes = await progressionFraudWorker.runBatch();
      if (holdRes.released > 0 || holdRes.voided > 0 || fraudRes.signalsCreated > 0) {
        logger.info("worker_phase9_holds_fraud", { holdRes, fraudRes });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase9_holds_fraud_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        p9HoldsFraudRunning = false;
      });
  }, 60_000);

  let p9LeaderboardsRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p9LeaderboardsRunning) return;
    p9LeaderboardsRunning = true;
    void leaderboardSnapshotWorker
      .runBatch()
      .then((res) => {
        if (res.boardsRefreshed > 0) logger.info("worker_phase9_leaderboards", { ...res });
      })
      .catch((err: unknown) => {
        logger.error("worker_phase9_leaderboards_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        p9LeaderboardsRunning = false;
      });
  }, 300_000);

  let p9ReconcileRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p9ReconcileRunning) return;
    p9ReconcileRunning = true;
    void progressionReconciliationWorker
      .runBatch()
      .then((res) => {
        if (res.repairedUsers > 0) logger.info("worker_phase9_reconciliation", { ...res });
      })
      .catch((err: unknown) => {
        logger.error("worker_phase9_reconciliation_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        p9ReconcileRunning = false;
      });
  }, 900_000);

  // Phase 10 Financial Infrastructure, Supporter Leaderboard & Discord Sync workers
  const invoiceExpiryWorker = new InvoiceExpiryWorker(dbHandle);
  const paymentRewardOutboxWorker = new PaymentRewardOutboxWorker(dbHandle);
  const supporterLeaderboardWorker = new SupporterLeaderboardWorker(dbHandle, config.public.appEnv);
  const discordSyncWorker = new DiscordSyncWorker(dbHandle, config.public.appEnv);
  const financialReconciliationWorker = new FinancialReconciliationWorker(dbHandle);

  let p10RewardsRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p10RewardsRunning) return;
    p10RewardsRunning = true;
    void (async () => {
      const rewardRes = await paymentRewardOutboxWorker.runBatch();
      const discordRes = await discordSyncWorker.runBatch();
      if (rewardRes.claimed > 0 || discordRes.processed > 0) {
        logger.info("worker_phase10_rewards_discord", { rewardRes, discordRes });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase10_rewards_discord_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        p10RewardsRunning = false;
      });
  }, 5_000);

  let p10MaintenanceRunning = false;
  setInterval(() => {
    if (!processorsEnabled || p10MaintenanceRunning) return;
    p10MaintenanceRunning = true;
    void (async () => {
      const expRes = await invoiceExpiryWorker.runBatch();
      const boardRes = await supporterLeaderboardWorker.runBatch();
      const recRes = await financialReconciliationWorker.runBatch();
      if (expRes.expiredCount > 0 || recRes.unbalancedCount > 0) {
        logger.info("worker_phase10_maintenance", { expRes, boardRes, recRes });
      }
    })()
      .catch((err: unknown) => {
        logger.error("worker_phase10_maintenance_error", {
          error: err instanceof Error ? err.message : "unknown",
        });
      })
      .finally(() => {
        p10MaintenanceRunning = false;
      });
  }, 60_000);

  // Phase 12: SECURITY DEFINER heartbeat publisher (EXECUTE only). Fail-soft.
  stopHeartbeat = startWorkerHeartbeat({
    dbHandle,
    appEnv: config.public.appEnv,
    isReady: () => processorsEnabled,
    logger,
    onStatus: (ok) => {
      const prev = heartbeatState;
      heartbeatState = ok ? "ok" : "degraded";
      if (prev !== heartbeatState && (ok || prev === "unknown")) {
        publishReadiness(ok ? "worker_heartbeat_ok" : "worker_heartbeat_degraded");
      }
    },
  });

  setInterval(() => {
    if (!processorsEnabled) return;
    void redis
      .ping()
      .then((p) => {
        if (p === "PONG" && redisState !== "ok") {
          redisState = "ok";
          logger.info("worker_redis_recovered", {});
        }
      })
      .catch((err: unknown) => {
        if (redisState !== "down") {
          redisState = "down";
          logger.error("redis_ping_error", {
            error: err instanceof Error ? err.message : "unknown",
          });
          publishReadiness("worker_redis_degraded");
        }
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
