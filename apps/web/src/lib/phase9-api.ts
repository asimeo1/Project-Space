"use client";

import { AdminApiError } from "./admin-api";
import { publicApiRequest, type PublicApiResult } from "./public-api";

export function progressionArtworkSrc(artworkUrlOrSlug: string | null | undefined): string | null {
  if (!artworkUrlOrSlug) return null;
  if (artworkUrlOrSlug.startsWith("/v1/")) {
    return `/api${artworkUrlOrSlug.slice(3)}`;
  }
  if (artworkUrlOrSlug.startsWith("/api/")) return artworkUrlOrSlug;
  return `/api/progression/artwork/${encodeURIComponent(artworkUrlOrSlug)}`;
}

export interface ProgressionRankView {
  id?: string;
  rankKey: string;
  name: string;
  unlockSummary: string;
  minLevel?: number;
  maxLevel?: number | null;
  colorHex: string;
  featuredBadgeSlots: number;
  badgeArtworkSlug?: string;
  artworkUrl: string | null;
}

export interface FeaturedAchievementView {
  id: string;
  slug: string;
  name: string;
  description: string;
  rarityTier: string;
  category: string;
  position: number;
  artworkUrl: string | null;
  earnedAt: string;
}

export interface EligibilityCheckView {
  code: string;
  label: string;
  passed: boolean;
  message: string;
}

export interface FeatureEligibilityView {
  unlockKey: string;
  name: string;
  description: string;
  eligible: boolean;
  approvedForProduction: boolean;
  currentLevel: number;
  requiredLevel: number;
  accountAgeDays: number;
  requiredAccountAgeDays: number;
  checks: EligibilityCheckView[];
  reasons: Array<{ code: string; message: string }>;
  limits?: {
    minAccountAgeDays: number;
    maxOwnedCommunitiesPerUser: number;
    currentOwnedCount: number;
    minCreationLevel: number;
  };
}

export interface XpLedgerItemView {
  id: string;
  entryType: string;
  sourceEventType: string;
  sourceEntityType: string;
  sourceEntityId: string;
  xpDelta: number;
  pendingXpDelta: number;
  awardState: string;
  holdReleasesAt: string | null;
  reversesLedgerId: string | null;
  releasesLedgerId: string | null;
  reasonCode: string;
  reasonText: string;
  createdAt: string;
}

export interface MyProgressionDashboardResponse {
  userId: string;
  totalXp: number;
  pendingXp: number;
  lifetimeEarnedXp: number;
  lifetimeReversedXp: number;
  currentLevel: number;
  grandfatheredMinLevel: number;
  levelFloorXp: number;
  nextLevelXp: number;
  remainingXp: number;
  progressPercent: number;
  achievementsEarnedCount: number;
  fraudRestricted: boolean;
  leaderboardExcluded: boolean;
  rank: ProgressionRankView | null;
  nextRank: { rankKey: string; name: string; minLevel: number } | null;
  privacy: {
    progressionVisibility: "public" | "members_only" | "friends_only" | "private";
    leaderboardOptIn: boolean;
    showAchievementsOnProfile: boolean;
    canOptInLeaderboards: boolean;
  };
  entitlementContract: {
    proSupporterActive: false;
    paidXpMultiplier: 1;
    paidTrustBoost: false;
    paidLeaderboardBoost: false;
  };
  featuredAchievements: FeaturedAchievementView[];
  eligibility: FeatureEligibilityView[];
  recentLedger: XpLedgerItemView[];
}

export interface AchievementItemView {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  rarityTier: string;
  achievementType: string;
  stageGroup: string | null;
  stageOrder: number | null;
  xpBonus: number | null;
  isHidden: boolean;
  isMasked: boolean;
  isRetired: boolean;
  artworkSlug: string | null;
  artworkUrl: string | null;
  unlocked: boolean;
  earnedAt: string | null;
  progress: { currentValue: number; targetValue: number; percent: number } | null;
  observedCompletionRatePercent: number | null;
  observedActivePopulation: number;
}

export interface AchievementDetailView extends AchievementItemView {
  series: Array<{ slug: string; name: string; stageOrder: number | null; rarityTier: string }>;
  rewardCosmeticSlug: string | null;
}

export interface LeaderboardSummaryItem {
  boardKey: string;
  name: string;
  description: string;
  windowType: string;
  categoryFilter: string | null;
  latestSnapshot: {
    id: string;
    periodKey: string;
    totalEntries: number;
    generatedAt: string;
  } | null;
}

export interface LeaderboardEntryView {
  rankPosition: number;
  medal: "gold" | "silver" | "bronze" | null;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  scoreXp: number;
  currentLevel: number;
  totalXp: number;
  achievementsEarnedCount: number;
  rankKey: string;
  rankName: string;
  rankArtworkUrl: string | null;
}

export interface LeaderboardDetailResponse {
  leaderboard: {
    boardKey: string;
    name: string;
    description: string;
    windowType: string;
    categoryFilter: string | null;
  };
  snapshot: {
    id: string;
    periodKey: string;
    isCurrent: boolean;
    generatedAt: string;
  } | null;
  snapshots: Array<{
    id: string;
    periodKey: string;
    isCurrent: boolean;
    totalEntries: number;
    generatedAt: string;
  }>;
  topThree: LeaderboardEntryView[];
  entries: LeaderboardEntryView[];
  total: number;
  page: number;
  limit: number;
  viewerEntry: LeaderboardEntryView | null;
}

export function fetchMyProgression(): Promise<PublicApiResult<MyProgressionDashboardResponse>> {
  return publicApiRequest<MyProgressionDashboardResponse>("/progression/me");
}

export function fetchMyXpLedger(
  limit = 40,
  offset = 0,
): Promise<
  PublicApiResult<{ items: XpLedgerItemView[]; total: number; limit: number; offset: number }>
> {
  return publicApiRequest(`/progression/me/ledger?limit=${limit}&offset=${offset}`);
}

export function updateMyProgressionPrivacy(
  input: {
    progressionVisibility?: "public" | "members_only" | "friends_only" | "private";
    leaderboardOptIn?: boolean;
    showAchievementsOnProfile?: boolean;
  },
  csrfToken: string,
): Promise<PublicApiResult<{ privacy: MyProgressionDashboardResponse["privacy"] }>> {
  return publicApiRequest("/progression/me/privacy", {
    method: "PATCH",
    body: input,
    csrfToken,
  });
}

export function saveMyFeaturedAchievements(
  achievementIds: string[],
  csrfToken: string,
): Promise<PublicApiResult<{ featuredAchievements: FeaturedAchievementView[] }>> {
  return publicApiRequest("/progression/me/featured-achievements", {
    method: "PUT",
    body: { achievementIds },
    csrfToken,
  });
}

export function fetchAchievementsDirectory(params: {
  tab?: string;
  category?: string;
  rarity?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<
  PublicApiResult<{
    items: AchievementItemView[];
    total: number;
    unlockedCount: number;
    totalCatalogCount: number;
    limit: number;
    offset: number;
  }>
> {
  const qs = new URLSearchParams();
  if (params.tab) qs.set("tab", params.tab);
  if (params.category) qs.set("category", params.category);
  if (params.rarity) qs.set("rarity", params.rarity);
  if (params.q) qs.set("q", params.q);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  return publicApiRequest(`/achievements?${qs.toString()}`);
}

export function fetchAchievementDetail(
  slug: string,
): Promise<PublicApiResult<AchievementDetailView>> {
  return publicApiRequest(`/achievements/${encodeURIComponent(slug)}`);
}

export function fetchLeaderboardsList(): Promise<
  PublicApiResult<{ items: LeaderboardSummaryItem[] }>
> {
  return publicApiRequest("/leaderboards");
}

export function fetchLeaderboardBoard(
  boardKey: string,
  params: { q?: string; page?: number; limit?: number; snapshotId?: string } = {},
): Promise<PublicApiResult<LeaderboardDetailResponse>> {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.snapshotId) qs.set("snapshotId", params.snapshotId);
  return publicApiRequest(`/leaderboards/${encodeURIComponent(boardKey)}?${qs.toString()}`);
}

// ============================================================================
// Admin Progression API (`/api/admin/progression/*` -> NestJS `/v1/admin/progression/*`)
// ============================================================================

async function adminProgFetch<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; csrfToken?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.csrfToken) headers["X-CSRF-Token"] = options.csrfToken;

  const res = await fetch(`/api/admin/progression${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }
  if (!res.ok) {
    const err = (parsed ?? {}) as { code?: string; message?: string };
    throw new AdminApiError(
      res.status,
      err.code ?? `HTTP_${res.status}`,
      err.message ?? `Admin request failed (${res.status}).`,
    );
  }
  return parsed as T;
}

export const progressionAdminApi = {
  getOverview: () => adminProgFetch<Record<string, unknown>>("/overview"),
  listUsers: (q?: string) =>
    adminProgFetch<{ items: Array<Record<string, unknown>> }>(
      `/users${q ? `?q=${encodeURIComponent(q)}` : ""}`,
    ),
  listLedger: (params?: { userId?: string; entryType?: string }) => {
    const qs = new URLSearchParams();
    if (params?.userId) qs.set("userId", params.userId);
    if (params?.entryType) qs.set("entryType", params.entryType);
    const s = qs.toString();
    return adminProgFetch<{ items: Array<Record<string, unknown>> }>(`/ledger${s ? `?${s}` : ""}`);
  },
  listHolds: () => adminProgFetch<{ items: Array<Record<string, unknown>> }>("/holds"),
  listRules: () =>
    adminProgFetch<{
      versions: Array<Record<string, unknown>>;
      rules: Array<Record<string, unknown>>;
    }>("/rules"),
  publishRuleVersion: (
    body: {
      dailyRepeatableCap: number;
      approvedForProduction?: boolean;
      ruleOverrides?: Array<{
        ruleKey: string;
        xpAmount?: number;
        isEnabled?: boolean;
      }>;
      reason: string;
    },
    csrfToken: string,
  ) => adminProgFetch("/rules/versions", { method: "POST", body, csrfToken }),
  listLevels: () =>
    adminProgFetch<{ curveVersion: number; levels: Array<Record<string, unknown>> }>("/levels"),
  listRanks: () => adminProgFetch<{ items: Array<Record<string, unknown>> }>("/ranks"),
  listUnlocks: () => adminProgFetch<{ items: Array<Record<string, unknown>> }>("/unlocks"),
  updateUnlock: (
    unlockKey: string,
    body: {
      minLevel?: number;
      minAccountAgeDays?: number;
      isEnabled?: boolean;
      approvedForProduction?: boolean;
      reason: string;
    },
    csrfToken: string,
  ) =>
    adminProgFetch(`/unlocks/${encodeURIComponent(unlockKey)}`, {
      method: "POST",
      body,
      csrfToken,
    }),
  listAchievements: () =>
    adminProgFetch<{ items: Array<Record<string, unknown>> }>("/achievements"),
  updateAchievement: (
    id: string,
    body: { status?: "active" | "disabled" | "retired"; xpBonus?: number; reason: string },
    csrfToken: string,
  ) =>
    adminProgFetch(`/achievements/${encodeURIComponent(id)}`, {
      method: "POST",
      body,
      csrfToken,
    }),
  grantAchievement: (
    body: { targetUserId: string; achievementSlug: string; reason: string },
    csrfToken: string,
  ) => adminProgFetch("/achievements/grant", { method: "POST", body, csrfToken }),
  revokeAchievement: (
    body: { targetUserId: string; achievementSlug: string; reason: string },
    csrfToken: string,
  ) => adminProgFetch("/achievements/revoke", { method: "POST", body, csrfToken }),
  listArtwork: () => adminProgFetch<{ items: Array<Record<string, unknown>> }>("/artwork"),
  listLeaderboards: () =>
    adminProgFetch<{
      definitions: Array<Record<string, unknown>>;
      recentSnapshots: Array<Record<string, unknown>>;
    }>("/leaderboards"),
  refreshLeaderboard: (boardKey: string, reason: string, csrfToken: string) =>
    adminProgFetch(`/leaderboards/${encodeURIComponent(boardKey)}/refresh`, {
      method: "POST",
      body: { reason },
      csrfToken,
    }),
  excludeUserLeaderboard: (
    body: { targetUserId: string; excluded: boolean; reason: string },
    csrfToken: string,
  ) => adminProgFetch("/leaderboards/exclude-user", { method: "POST", body, csrfToken }),
  listFraud: (status = "open") =>
    adminProgFetch<{ items: Array<Record<string, unknown>> }>(
      `/fraud?status=${encodeURIComponent(status)}`,
    ),
  resolveFraud: (
    signalId: string,
    body: {
      disposition: "dismissed" | "confirmed_warn" | "confirmed_invalidate_xp" | "confirmed_freeze";
      freezeHours?: number;
      reason: string;
    },
    csrfToken: string,
  ) =>
    adminProgFetch(`/fraud/${encodeURIComponent(signalId)}/resolve`, {
      method: "POST",
      body,
      csrfToken,
    }),
  createAdjustment: (
    body: { targetUserId: string; xpDelta: number; reason: string },
    csrfToken: string,
  ) => adminProgFetch("/adjustments", { method: "POST", body, csrfToken }),
  getReconciliation: () =>
    adminProgFetch<{
      driftedUsers: Array<Record<string, unknown>>;
      eventQueueByStatus: Record<string, number>;
    }>("/reconciliation"),
  runReconciliation: (reason: string, csrfToken: string) =>
    adminProgFetch("/reconciliation/run", { method: "POST", body: { reason }, csrfToken }),
  listAudit: () => adminProgFetch<{ items: Array<Record<string, unknown>> }>("/audit"),
};
