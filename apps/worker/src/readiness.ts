import { assessPhase9Baseline } from "@retro-social/db";
import type { DbHandle } from "@retro-social/db/client";
import { sanitizeDbErrorMeta } from "./sql-error.js";

export type DependencyState = "ok" | "down" | "degraded" | "unknown";

export type WorkerReadinessSnapshot = {
  processStarted: true;
  redis: DependencyState;
  database: DependencyState;
  phase9Baseline: "ready" | "missing" | "incomplete" | "unknown";
  heartbeat: DependencyState;
  /** Processors may run when redis+database are ok; individual processors may still be degraded. */
  processorsEnabled: boolean;
  /** Full operational readiness: processors enabled + baseline ready + heartbeat ok. */
  fullyReady: boolean;
};

export async function probeDatabase(dbHandle: Pick<DbHandle, "pool">): Promise<{
  ok: boolean;
  sqlstate: string | null;
  errorMessage?: string;
}> {
  try {
    await dbHandle.pool.query("SELECT 1");
    return { ok: true, sqlstate: null };
  } catch (err) {
    const s = sanitizeDbErrorMeta(err);
    return { ok: false, sqlstate: s.sqlstate, errorMessage: s.errorMessage };
  }
}

export async function probePhase9Baseline(dbHandle: Pick<DbHandle, "pool">): Promise<{
  state: "ready" | "missing" | "incomplete" | "unknown";
  missing: string[];
  sqlstate: string | null;
}> {
  try {
    const assessment = await assessPhase9Baseline(dbHandle.pool);
    if (assessment.complete) return { state: "ready", missing: [], sqlstate: null };
    if (assessment.counts.activeRuleVersions < 1) {
      return { state: "missing", missing: assessment.missing, sqlstate: null };
    }
    return { state: "incomplete", missing: assessment.missing, sqlstate: null };
  } catch (err) {
    const s = sanitizeDbErrorMeta(err);
    return { state: "unknown", missing: ["assessment_failed"], sqlstate: s.sqlstate };
  }
}

export function buildReadinessSnapshot(input: {
  redis: DependencyState;
  database: DependencyState;
  phase9Baseline: WorkerReadinessSnapshot["phase9Baseline"];
  heartbeat: DependencyState;
}): WorkerReadinessSnapshot {
  const processorsEnabled = input.redis === "ok" && input.database === "ok";
  const fullyReady =
    processorsEnabled && input.phase9Baseline === "ready" && input.heartbeat === "ok";
  return {
    processStarted: true,
    redis: input.redis,
    database: input.database,
    phase9Baseline: input.phase9Baseline,
    heartbeat: input.heartbeat,
    processorsEnabled,
    fullyReady,
  };
}
