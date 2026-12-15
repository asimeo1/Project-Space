/**
 * Explicit, versioned Phase 9 progression baseline assessment + controlled initialization.
 *
 * Intended executors: `retro_api_runtime` (API bootstrap / admin path) or an operator
 * running as a role with INSERT on configuration catalogues — never `retro_worker_runtime`.
 *
 * Idempotent: inserts use ON CONFLICT DO NOTHING and never overwrite existing rows
 * (including approved-for-production configuration).
 */
import type { Pool } from "pg";
import type { Database, Tx } from "./client.js";
import {
  buildAllProgressionArtworkSpecs,
  PHASE9_ACHIEVEMENTS_V1,
  PHASE9_FEATURE_UNLOCK_SEEDS,
  PHASE9_LEADERBOARD_SEEDS,
  PHASE9_RANKS_V1,
  PHASE9_XP_EVENT_RULES_V1,
  seedPhase9Progression,
} from "./phase9-seed.js";

/** Canonical provisional baseline version written by seedPhase9Progression. */
export const PHASE9_BASELINE_VERSION = 1 as const;

const PHASE9_ACTIVE_ACHIEVEMENT_COUNT = PHASE9_ACHIEVEMENTS_V1.filter(
  (a) => (a.status ?? "active") === "active",
).length;

export const PHASE9_BASELINE_EXPECTATIONS = {
  ruleVersion: PHASE9_BASELINE_VERSION,
  eventRules: PHASE9_XP_EVENT_RULES_V1.length,
  levels: 50,
  ranks: PHASE9_RANKS_V1.length,
  /** Active definitions only (seed includes one retired historical achievement). */
  achievements: PHASE9_ACTIVE_ACHIEVEMENT_COUNT,
  unlocks: PHASE9_FEATURE_UNLOCK_SEEDS.length,
  boards: PHASE9_LEADERBOARD_SEEDS.length,
  artwork: buildAllProgressionArtworkSpecs().length,
} as const;

export type Phase9BaselineCounts = {
  activeRuleVersions: number;
  eventRules: number;
  levels: number;
  ranks: number;
  achievements: number;
  unlocks: number;
  boards: number;
  artwork: number;
  approvedProductionRuleVersions: number;
};

export type Phase9BaselineAssessment = {
  complete: boolean;
  missing: string[];
  counts: Phase9BaselineCounts;
  /** True when any active rule version is marked approved_for_production. */
  hasApprovedProductionRules: boolean;
};

export type Phase9BaselineInitResult = {
  status: "already_complete" | "initialized" | "refused_overwrite_approved";
  assessmentBefore: Phase9BaselineAssessment;
  assessmentAfter: Phase9BaselineAssessment;
};

type Queryable = Pick<Pool, "query">;

export async function assessPhase9Baseline(db: Queryable): Promise<Phase9BaselineAssessment> {
  const countsRes = await db.query<{
    active_rule_versions: string;
    event_rules: string;
    levels: string;
    ranks: string;
    achievements: string;
    unlocks: string;
    boards: string;
    artwork: string;
    approved_production_rule_versions: string;
  }>(
    `
    SELECT
      (SELECT count(*)::text FROM app.xp_rule_versions
        WHERE version = $1 AND is_active = true AND status = 'active') AS active_rule_versions,
      (SELECT count(*)::text FROM app.xp_event_rules WHERE rule_version = $1) AS event_rules,
      (SELECT count(*)::text FROM app.progression_level_configs
        WHERE curve_version = $1 AND is_active = true) AS levels,
      (SELECT count(*)::text FROM app.progression_rank_configs
        WHERE config_version = $1 AND is_active = true) AS ranks,
      (SELECT count(*)::text FROM app.achievement_definitions
        WHERE status = 'active') AS achievements,
      (SELECT count(*)::text FROM app.feature_unlock_rules
        WHERE config_version = $1 AND is_enabled = true) AS unlocks,
      (SELECT count(*)::text FROM app.leaderboard_definitions
        WHERE is_enabled = true) AS boards,
      (SELECT count(*)::text FROM app.achievement_artwork_assets
        WHERE availability_status = 'active') AS artwork,
      (SELECT count(*)::text FROM app.xp_rule_versions
        WHERE approved_for_production = true) AS approved_production_rule_versions
    `,
    [PHASE9_BASELINE_VERSION],
  );
  const row = countsRes.rows[0]!;
  const counts: Phase9BaselineCounts = {
    activeRuleVersions: Number(row.active_rule_versions),
    eventRules: Number(row.event_rules),
    levels: Number(row.levels),
    ranks: Number(row.ranks),
    achievements: Number(row.achievements),
    unlocks: Number(row.unlocks),
    boards: Number(row.boards),
    artwork: Number(row.artwork),
    approvedProductionRuleVersions: Number(row.approved_production_rule_versions),
  };

  const missing: string[] = [];
  if (counts.activeRuleVersions < 1) missing.push("xp_rule_versions");
  if (counts.eventRules < PHASE9_BASELINE_EXPECTATIONS.eventRules) missing.push("xp_event_rules");
  if (counts.levels < PHASE9_BASELINE_EXPECTATIONS.levels)
    missing.push("progression_level_configs");
  if (counts.ranks < PHASE9_BASELINE_EXPECTATIONS.ranks) missing.push("progression_rank_configs");
  if (counts.achievements < PHASE9_BASELINE_EXPECTATIONS.achievements) {
    missing.push("achievement_definitions");
  }
  if (counts.unlocks < PHASE9_BASELINE_EXPECTATIONS.unlocks) missing.push("feature_unlock_rules");
  if (counts.boards < PHASE9_BASELINE_EXPECTATIONS.boards) missing.push("leaderboard_definitions");
  if (counts.artwork < PHASE9_BASELINE_EXPECTATIONS.artwork) {
    missing.push("achievement_artwork_assets");
  }

  return {
    complete: missing.length === 0,
    missing,
    counts,
    hasApprovedProductionRules: counts.approvedProductionRuleVersions > 0,
  };
}

/**
 * Controlled initialization for fresh / incomplete environments.
 * - Completes missing provisional rows via idempotent inserts.
 * - Refuses to run destructive overwrite when an approved-for-production rule set
 *   already exists and baseline is already complete.
 * - Never flips `approved_for_production` to true.
 */
export async function initializePhase9Baseline(
  db: Database | Tx,
  pool: Queryable,
  options?: { localDevMode?: boolean; force?: boolean },
): Promise<Phase9BaselineInitResult> {
  const before = await assessPhase9Baseline(pool);
  if (before.complete) {
    return {
      status: "already_complete",
      assessmentBefore: before,
      assessmentAfter: before,
    };
  }

  // If production-approved rules exist but catalogue is incomplete, still allow
  // additive ON CONFLICT DO NOTHING fills unless force is explicitly false and
  // operator wants refusal — default is additive-safe fill.
  if (before.hasApprovedProductionRules && !options?.force && before.complete) {
    return {
      status: "refused_overwrite_approved",
      assessmentBefore: before,
      assessmentAfter: before,
    };
  }

  await seedPhase9Progression(db, { localDevMode: options?.localDevMode ?? false });
  const after = await assessPhase9Baseline(pool);
  return {
    status: "initialized",
    assessmentBefore: before,
    assessmentAfter: after,
  };
}
