import type { DbHandle } from "@retro-social/db/client";
import { sanitizeDbErrorMeta } from "./sql-error.js";

/**
 * Worker liveness heartbeat (Phase 12).
 *
 * Contract consumed by `InfrastructureService.probeWorkerHeartbeat`: an append-only
 * `app.ops_structured_events` row with `service = 'worker'`, `category = 'worker.heartbeat'` and
 * `environment = APP_ENV`.
 *
 * Publication uses SECURITY DEFINER function `app.emit_worker_heartbeat(...)` so the worker
 * receives EXECUTE only — no table INSERT/SELECT/UPDATE/DELETE on `ops_structured_events`.
 * The function hard-codes service/category; the worker cannot write arbitrary ops events.
 *
 * Fail-soft by design: missing function/grant or DB outage is swallowed. Must NEVER crash the worker.
 */
export const WORKER_HEARTBEAT_CATEGORY = "worker.heartbeat";
export const WORKER_HEARTBEAT_SERVICE = "worker";
export const WORKER_HEARTBEAT_INTERVAL_MS = 60_000;

export type HeartbeatEnvironment = "local" | "test" | "staging" | "production";

const KNOWN_ENVIRONMENTS: readonly string[] = ["local", "test", "staging", "production"];

export type HeartbeatResult =
  { ok: true } | { ok: false; reason: string; sqlstate?: string | null };

export async function emitWorkerHeartbeat(
  dbHandle: Pick<DbHandle, "pool">,
  appEnv: string,
  meta: { startedAt: Date; now?: Date } & Record<string, unknown> = { startedAt: new Date() },
): Promise<HeartbeatResult> {
  if (!KNOWN_ENVIRONMENTS.includes(appEnv)) {
    return { ok: false, reason: "unsupported_environment" };
  }
  const now = meta.now ?? new Date();
  const metadataJson = {
    pid: process.pid,
    uptimeSeconds: Math.max(0, Math.floor((now.getTime() - meta.startedAt.getTime()) / 1000)),
  };
  try {
    // No RETURNING — EXECUTE-only publisher; worker never SELECTs ops_structured_events.
    await dbHandle.pool.query(`SELECT app.emit_worker_heartbeat($1::text, $2::text, $3::jsonb)`, [
      appEnv,
      "Worker heartbeat.",
      JSON.stringify(metadataJson),
    ]);
    return { ok: true };
  } catch (err) {
    const sanitized = sanitizeDbErrorMeta(err);
    return {
      ok: false,
      reason: `emit_failed:${sanitized.sqlstate ?? sanitized.errorName}`,
      sqlstate: sanitized.sqlstate,
    };
  }
}

/**
 * Starts the periodic emitter. The first beat is immediate; subsequent beats every `intervalMs`.
 * Failures are logged once per distinct reason; recovery is logged once.
 */
export function startWorkerHeartbeat(options: {
  dbHandle: Pick<DbHandle, "pool">;
  appEnv: string;
  isReady: () => boolean;
  logger: {
    info: (msg: string, meta?: Record<string, unknown>) => void;
    warn: (msg: string, meta?: Record<string, unknown>) => void;
  };
  intervalMs?: number;
  emit?: typeof emitWorkerHeartbeat;
  onStatus?: (ok: boolean) => void;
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
        options.onStatus?.(res.ok);
        if (res.ok) {
          if (lastFailureReason !== null) {
            options.logger.info("worker_heartbeat_recovered", {});
            lastFailureReason = null;
          }
          return;
        }
        if (res.reason !== lastFailureReason) {
          options.logger.warn("worker_heartbeat_unavailable", {
            reason: res.reason,
            sqlstate: res.sqlstate ?? null,
          });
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
