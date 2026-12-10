/**
 * Canonical Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards contracts
 * and pure deterministic progression math shared across DB, API, Worker, and Web.
 *
 * All numerical defaults (`XP-AMOUNTS`, `XP-LEVELS`, `XP-RANKS`, `COMMUNITY-LEVEL`,
 * `ACHIEVEMENTS`, `BLOG-ACHIEVEMENTS`) are Proposed configurable baselines stored in
 * versioned PostgreSQL tables — never immutable hardcoded production constants.
 */

export type ProgressionVisibility = "public" | "members_only" | "friends_only" | "private";

export type XpLedgerEntryType =
  | "award"
  | "pending_hold"
  | "hold_release"
  | "reversal"
  | "fraud_invalidation"
  | "admin_adjustment";

export type XpAwardState = "pending" | "finalized" | "reversed" | "invalidated";

export type AchievementRarity =
  "common" | "uncommon" | "rare" | "epic" | "legendary" | "special_historical";

export type AchievementType =
  "one_time" | "multi_stage" | "progress" | "hidden" | "seasonal" | "historical";

export type AchievementStatus = "active" | "disabled" | "retired";

export type LeaderboardBoardKey =
  | "general_overall"
  | "general_weekly"
  | "general_monthly"
  | "category_creative_layouts"
  | "category_blogs"
  | "category_forums"
  | "category_communities";

export const PROGRESSION_CURVE_V1_MAX_LEVEL = 50;

export const MIN_POPULATION_FOR_COMPLETION_RATE = 100;

export const MAX_FEATURED_ACHIEVEMENTS = 8;

export const RARITY_BONUS_XP: Readonly<Record<AchievementRarity, number>> = {
  common: 15,
  uncommon: 30,
  rare: 60,
  epic: 100,
  legendary: 150,
  special_historical: 50,
};

export interface LevelCurveRow {
  level: number;
  cumulativeXp: number;
  xpToNext: number;
}

export interface ComputedLevelProgress {
  level: number;
  effectiveTotalXp: number;
  levelFloorXp: number;
  nextLevelXp: number;
  remainingXp: number;
  progressPercent: number;
  grandfathered: boolean;
}

/**
 * Deterministic v1 XP required to advance from `level` to `level + 1`:
 *   xp_to_next(L) = 100 + 30 * (L - 1) + 5 * (L - 1)^2
 * Extensible past level 50 without upper ceiling.
 */
export function xpToNextLevel(level: number): number {
  const safeL = Math.max(1, Math.floor(level));
  const k = safeL - 1;
  return 100 + 30 * k + 5 * k * k;
}

/**
 * Exact closed-form cumulative XP required to reach `level` (L1 = 0, L5 = 650, L10 = 3,000, L50 = 230,300):
 *   sum_{k=0}^{n-1} (100 + 30k + 5k^2) = 100n + 15n(n-1) + 5n(n-1)(2n-1)/6, where n = L - 1
 */
export function cumulativeXpForLevel(level: number): number {
  const safeL = Math.max(1, Math.floor(level));
  const n = safeL - 1;
  if (n === 0) return 0;
  return 100 * n + 15 * n * (n - 1) + (5 * n * (n - 1) * (2 * n - 1)) / 6;
}

/**
 * Generates the canonical v1 level curve table for levels 1..maxLevel.
 */
export function buildDefaultLevelCurve(maxLevel = PROGRESSION_CURVE_V1_MAX_LEVEL): LevelCurveRow[] {
  const rows: LevelCurveRow[] = [];
  for (let level = 1; level <= maxLevel; level += 1) {
    rows.push({
      level,
      cumulativeXp: cumulativeXpForLevel(level),
      xpToNext: xpToNextLevel(level),
    });
  }
  return rows;
}

/**
 * Deterministically computes a user's level and progress from canonical `totalXp`
 * and an optional versioned DB curve, preserving `grandfatheredMinLevel` so future
 * curve increases never silently reduce earned levels.
 */
export function computeLevelFromXp(
  rawTotalXp: number,
  curveRows?: ReadonlyArray<LevelCurveRow>,
  grandfatheredMinLevel = 1,
): ComputedLevelProgress {
  const effectiveTotalXp = Math.max(0, Math.floor(rawTotalXp));
  const minFloor = Math.max(1, Math.floor(grandfatheredMinLevel));

  const sorted =
    curveRows && curveRows.length > 0
      ? [...curveRows].sort((a, b) => a.level - b.level)
      : buildDefaultLevelCurve(PROGRESSION_CURVE_V1_MAX_LEVEL);

  let computedLevel = 1;
  let floorXp = 0;
  let nextXp = xpToNextLevel(1);

  for (let i = 0; i < sorted.length; i += 1) {
    const row = sorted[i]!;
    if (effectiveTotalXp >= row.cumulativeXp) {
      computedLevel = row.level;
      floorXp = row.cumulativeXp;
      const nextRow = sorted[i + 1];
      nextXp = nextRow ? nextRow.cumulativeXp : row.cumulativeXp + row.xpToNext;
    } else {
      break;
    }
  }

  // Extensible progression past highest explicitly configured row
  const lastRow = sorted[sorted.length - 1];
  if (lastRow && effectiveTotalXp >= lastRow.cumulativeXp + lastRow.xpToNext) {
    let lvl = lastRow.level;
    let curFloor = lastRow.cumulativeXp;
    let step = lastRow.xpToNext;
    while (effectiveTotalXp >= curFloor + step) {
      curFloor += step;
      lvl += 1;
      step = xpToNextLevel(lvl);
    }
    computedLevel = lvl;
    floorXp = curFloor;
    nextXp = curFloor + step;
  }

  const grandfathered = minFloor > computedLevel;
  const level = grandfathered ? minFloor : computedLevel;

  if (grandfathered) {
    const gfRow = sorted.find((r) => r.level === level);
    floorXp = gfRow ? gfRow.cumulativeXp : cumulativeXpForLevel(level);
    const gfNextRow = sorted.find((r) => r.level === level + 1);
    nextXp = gfNextRow
      ? gfNextRow.cumulativeXp
      : floorXp + (gfRow ? gfRow.xpToNext : xpToNextLevel(level));
  }

  const span = Math.max(1, nextXp - floorXp);
  const clampedIntoLevel = Math.max(0, effectiveTotalXp - floorXp);
  const progressPercent = Math.max(0, Math.min(100, Math.floor((clampedIntoLevel / span) * 100)));
  const remainingXp = Math.max(0, nextXp - effectiveTotalXp);

  return {
    level,
    effectiveTotalXp,
    levelFloorXp: floorXp,
    nextLevelXp: nextXp,
    remainingXp,
    progressPercent,
    grandfathered,
  };
}

/**
 * Returns observed completion rate in percentage (0.0–100.0, 1 decimal) ONLY when active
 * population meets `MIN_POPULATION_FOR_COMPLETION_RATE` (100). Never fabricates percentages.
 */
export function computeObservedCompletionRatePercent(
  unlockCount: number,
  activePopulation: number,
  minPopulation = MIN_POPULATION_FOR_COMPLETION_RATE,
): number | null {
  if (activePopulation < minPopulation || activePopulation <= 0) return null;
  const clamped = Math.max(0, Math.min(unlockCount, activePopulation));
  return Math.round((clamped / activePopulation) * 1000) / 10;
}

export interface LeaderboardSortable {
  userId: string;
  windowXp?: number;
  currentLevel: number;
  totalXp: number;
  levelReachedAtMs: number;
}

/**
 * Deterministic leaderboard comparator:
 * - Periodic/category boards: `windowXp DESC`, then `currentLevel DESC`, `totalXp DESC`, `levelReachedAtMs ASC`, `userId ASC`.
 * - Overall board: `currentLevel DESC`, `totalXp DESC`, `levelReachedAtMs ASC`, `userId ASC`.
 */
export function compareLeaderboardEntries(
  a: LeaderboardSortable,
  b: LeaderboardSortable,
  isPeriodic = false,
): number {
  if (isPeriodic) {
    const wDiff = (b.windowXp ?? 0) - (a.windowXp ?? 0);
    if (wDiff !== 0) return wDiff;
  }
  if (b.currentLevel !== a.currentLevel) return b.currentLevel - a.currentLevel;
  if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
  if (a.levelReachedAtMs !== b.levelReachedAtMs) return a.levelReachedAtMs - b.levelReachedAtMs;
  return a.userId.localeCompare(b.userId);
}

/**
 * Clean Phase 10 Pro Supporter entitlement extension contract.
 * Phase 9 strictly enforces zero paid XP multipliers, zero paid trust boosts,
 * and zero paid leaderboard placement.
 */
export interface ProgressionEntitlementContract {
  proSupporterActive: false;
  paidXpMultiplier: 1;
  paidTrustBoost: false;
  paidLeaderboardBoost: false;
  unlockedCosmeticTiers: ReadonlyArray<"free" | "official" | "achievement" | "seasonal">;
}
