import { opsStructuredEvents } from "@retro-social/db";
import type { DbHandle } from "@retro-social/db/client";

/**
 * Worker liveness heartbeat (Phase 12).
 *
 * Contract consumed by `InfrastructureService.probeWorkerHeartbeat`: an append-only
 * `app.ops_structured_events` row with `service = 'worker'`, `category = 'worker.heartbeat'` and
 * `environment = APP_ENV`. (The category must contain a dot to satisfy the table CHECK constraint.)
 *
 * Fail-soft by design: a missing table (migration 0026 not applied), missing INSERT grant, or any
 * database outage is swallowed and reported to the caller via the return value — a heartbeat failure
 * must NEVER crash or stall the worker. The infrastructure console then (honestly) reports the
 * heartbeat as `unknown`/`stale` rather than healthy.
 *
 * Payload is deliberately minimal and non-sensitive (no config, secrets, URLs, or user data).
 * This is NOT a tamper-proof signal (`ops_structured_events` is database-grant append-only, not WORM).
 */
export const WORKER_HEARTBEAT_CATEGORY = "worker.heartbeat";
export const WORKER_HEARTBEAT_SERVICE = "worker";
export const WORKER_HEARTBEAT_INTERVAL_MS = 60_000;

export type HeartbeatEnvironment = "local" | "test" | "staging" | "production";

const KNOWN_ENVIRONMENTS: readonly string[] = ["local", "test", "staging", "production"];

export type HeartbeatResult = { ok: true } | { ok: false; reason: string };

export async function emitWorkerHeartbeat(
  dbHandle: Pick<DbHandle, "db">,
  appEnv: string,
  meta: { startedAt: Date; now?: Date } & Record<string, unknown> = { startedAt: new Date() },
): Promise<HeartbeatResult> {
  if (!KNOWN_ENVIRONMENTS.includes(appEnv)) {
    return { ok: false, reason: "unsupported_environment" };
  }
  const now = meta.now ?? new Date();
  try {
    await dbHandle.db.insert(opsStructuredEvents).values({
      severity: "info",
      service: WORKER_HEARTBEAT_SERVICE,
      category: WORKER_HEARTBEAT_CATEGORY,
      message: "Worker heartbeat.",
      metadataJson: {
        pid: process.pid,
        uptimeSeconds: Math.max(0, Math.floor((now.getTime() - meta.startedAt.getTime()) / 1000)),
      },
      environment: appEnv as HeartbeatEnvironment,
    });
    return { ok: true };
  } catch (err) {
    // Typically `relation "app.ops_structured_events" does not exist` or a permission error.
    const code =
      err && typeof err === "object" && "code" in err && typeof err.code === "string"
        ? err.code
        : err instanceof Error
          ? err.name
          : "unknown";
    return { ok: false, reason: `insert_failed:${code}` };
  }
}

/**
 * Starts the periodic emitter. The first beat is immediate; subsequent beats every `intervalMs`.
 * Failures are logged once per distinct reason (no per-minute log spam) and a recovery is logged once.
 * Returns a `stop()` function. The timer is `unref`'d so it never keeps the process alive.
 */
export function startWorkerHeartbeat(options: {
  dbHandle: Pick<DbHandle, "db">;
  appEnv: string;
  isReady: () => boolean;
  logger: {
    info: (msg: string, meta?: Record<string, unknown>) => void;
    warn: (msg: string, meta?: Record<string, unknown>) => void;
  };
  intervalMs?: number;
  emit?: typeof emitWorkerHeartbeat;
}): () => void {
  const startedAt = new Date();
  const emit = options.emit ?? emitWorkerHeartbeat;
  let inFlight = false;
  let lastFailureReason: string | null = null;

  const beat = (): void => {
    if (!options.isReady() || inFlight) return;
    inFlight = true;
    void emit(options.dbHandle, options.appEnv, { startedAt })
      .then((res) => {
        if (res.ok) {
          if (lastFailureReason !== null) {
            options.logger.info("worker_heartbeat_recovered", {});
            lastFailureReason = null;
          }
          return;
        }
        if (res.reason !== lastFailureReason) {
          options.logger.warn("worker_heartbeat_unavailable", { reason: res.reason });
          lastFailureReason = res.reason;
        }
      })
      .catch(() => {
        // emitWorkerHeartbeat never rejects; defensive guard keeps the worker alive regardless.
      })
      .finally(() => {
        inFlight = false;
      });
  };

  beat();
  const timer = setInterval(beat, options.intervalMs ?? WORKER_HEARTBEAT_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
