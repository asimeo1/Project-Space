import {
  boolean,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { auditLogs } from "./audit.js";
import { users } from "./users.js";

export const xpRuleVersions = appSchema.table("xp_rule_versions", {
  version: integer("version").primaryKey(),
  status: text("status").notNull().default("active"),
  isActive: boolean("is_active").notNull().default(false),
  dailyRepeatableCap: integer("daily_repeatable_cap").notNull().default(150),
  approvedForProduction: boolean("approved_for_production").notNull().default(false),
  changeReason: text("change_reason").notNull().default("initial_provisional_v1"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const xpEventRules = appSchema.table(
  "xp_event_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ruleVersion: integer("rule_version")
      .notNull()
      .references(() => xpRuleVersions.version, { onDelete: "cascade" }),
    ruleKey: text("rule_key").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull().default(""),
    xpAmount: integer("xp_amount").notNull(),
    isOneTime: boolean("is_one_time").notNull().default(false),
    isEnabled: boolean("is_enabled").notNull().default(true),
    cooldownSeconds: integer("cooldown_seconds").notNull().default(0),
    dailyCap: integer("daily_cap"),
    weeklyCap: integer("weekly_cap"),
    holdSeconds: integer("hold_seconds").notNull().default(0),
    minAccountAgeDays: integer("min_account_age_days").notNull().default(0),
    criteriaJson: jsonb("criteria_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("xp_event_rules_ver_key_uniq").on(t.ruleVersion, t.ruleKey)],
);

export const progressionLevelConfigs = appSchema.table(
  "progression_level_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    curveVersion: integer("curve_version").notNull(),
    level: integer("level").notNull(),
    cumulativeXp: integer("cumulative_xp").notNull(),
    xpToNext: integer("xp_to_next").notNull(),
    isActive: boolean("is_active").notNull().default(false),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("progression_level_configs_ver_lvl_uniq").on(t.curveVersion, t.level),
    index("progression_level_configs_active_idx").on(t.isActive, t.curveVersion, t.level),
  ],
);

export const achievementArtworkAssets = appSchema.table("achievement_artwork_assets", {
  slug: text("slug").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  altText: text("alt_text").notNull(),
  storageKey: text("storage_key").notNull(),
  sha256Hash: text("sha256_hash").notNull(),
  mimeType: text("mime_type").notNull().default("image/png"),
  width: integer("width").notNull().default(64),
  height: integer("height").notNull().default(64),
  licenseSpdx: text("license_spdx").notNull().default("CC0-1.0"),
  sourceType: text("source_type").notNull().default("platform_original"),
  availabilityStatus: text("availability_status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const progressionRankConfigs = appSchema.table(
  "progression_rank_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    configVersion: integer("config_version").notNull(),
    rankKey: text("rank_key").notNull(),
    name: text("name").notNull(),
    minLevel: integer("min_level").notNull(),
    maxLevel: integer("max_level"),
    badgeArtworkSlug: text("badge_artwork_slug")
      .notNull()
      .references(() => achievementArtworkAssets.slug, { onDelete: "restrict" }),
    featuredBadgeSlots: integer("featured_badge_slots").notNull().default(2),
    visualStyleJson: jsonb("visual_style_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    unlockSummary: text("unlock_summary").notNull().default(""),
    isActive: boolean("is_active").notNull().default(false),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("progression_rank_configs_ver_key_uniq").on(t.configVersion, t.rankKey),
    index("progression_rank_configs_active_idx").on(t.isActive, t.configVersion, t.minLevel),
  ],
);

export const progressionEvents = appSchema.table(
  "progression_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    eventType: text("event_type").notNull(),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    sourceEntityType: text("source_entity_type").notNull(),
    sourceEntityId: text("source_entity_id").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(6),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    index("progression_events_claim_idx").on(t.status, t.nextAttemptAt, t.leaseExpiresAt),
    index("progression_events_recipient_idx").on(t.recipientUserId, t.createdAt),
  ],
);

export const xpLedger = appSchema.table(
  "xp_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id").defaultRandom().notNull().unique(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    entryType: text("entry_type").notNull(),
    sourceEventType: text("source_event_type").notNull(),
    sourceEntityType: text("source_entity_type").notNull(),
    sourceEntityId: text("source_entity_id").notNull(),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ruleVersion: integer("rule_version")
      .notNull()
      .references(() => xpRuleVersions.version, { onDelete: "restrict" }),
    xpDelta: integer("xp_delta").notNull(),
    pendingXpDelta: integer("pending_xp_delta").notNull().default(0),
    awardState: text("award_state").notNull(),
    holdReleasesAt: timestamp("hold_releases_at", { withTimezone: true }),
    reversesLedgerId: uuid("reverses_ledger_id"),
    releasesLedgerId: uuid("releases_ledger_id"),
    auditLogId: uuid("audit_log_id").references(() => auditLogs.id, { onDelete: "set null" }),
    reasonCode: text("reason_code").notNull().default("eligible_activity"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("xp_ledger_recipient_created_idx").on(t.recipientUserId, t.createdAt),
    index("xp_ledger_source_idx").on(t.sourceEntityType, t.sourceEntityId, t.entryType),
    index("xp_ledger_window_idx").on(t.createdAt, t.recipientUserId, t.sourceEventType),
  ],
);

export const userProgressionState = appSchema.table(
  "user_progression_state",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    totalXp: integer("total_xp").notNull().default(0),
    pendingXp: integer("pending_xp").notNull().default(0),
    lifetimeEarnedXp: integer("lifetime_earned_xp").notNull().default(0),
    lifetimeReversedXp: integer("lifetime_reversed_xp").notNull().default(0),
    currentLevel: integer("current_level").notNull().default(1),
    grandfatheredMinLevel: integer("grandfathered_min_level").notNull().default(1),
    currentRankKey: text("current_rank_key").notNull().default("guestbook_signer"),
    curveVersion: integer("curve_version").notNull().default(1),
    levelReachedAt: timestamp("level_reached_at", { withTimezone: true }).notNull().defaultNow(),
    achievementsEarnedCount: integer("achievements_earned_count").notNull().default(0),
    leaderboardExcluded: boolean("leaderboard_excluded").notNull().default(false),
    leaderboardExcludedReason: text("leaderboard_excluded_reason"),
    fraudRestrictedUntil: timestamp("fraud_restricted_until", { withTimezone: true }),
    lastLedgerId: uuid("last_ledger_id").references(() => xpLedger.id, { onDelete: "set null" }),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("user_progression_state_rank_idx").on(
      t.currentLevel,
      t.totalXp,
      t.levelReachedAt,
      t.userId,
    ),
  ],
);

export const achievementDefinitions = appSchema.table(
  "achievement_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull(),
    achievementType: text("achievement_type").notNull(),
    rarityTier: text("rarity_tier").notNull(),
    xpBonus: integer("xp_bonus").notNull().default(15),
    artworkSlug: text("artwork_slug")
      .notNull()
      .references(() => achievementArtworkAssets.slug, { onDelete: "restrict" }),
    criteriaJson: jsonb("criteria_json").$type<Record<string, unknown>>().notNull().default({}),
    stageGroup: text("stage_group"),
    stageOrder: integer("stage_order"),
    isHidden: boolean("is_hidden").notNull().default(false),
    isSeasonal: boolean("is_seasonal").notNull().default(false),
    seasonStartsAt: timestamp("season_starts_at", { withTimezone: true }),
    seasonEndsAt: timestamp("season_ends_at", { withTimezone: true }),
    status: text("status").notNull().default("active"),
    rewardCosmeticSlug: text("reward_cosmetic_slug"),
    observedUnlockCount: integer("observed_unlock_count").notNull().default(0),
    observedActivePopulation: integer("observed_active_population").notNull().default(0),
    observedCompletionRateBps: integer("observed_completion_rate_bps"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("achievement_definitions_browse_idx").on(t.status, t.category, t.rarityTier, t.sortOrder),
  ],
);

export const userAchievements = appSchema.table(
  "user_achievements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    achievementId: uuid("achievement_id")
      .notNull()
      .references(() => achievementDefinitions.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("earned"),
    earnedAt: timestamp("earned_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokeReason: text("revoke_reason"),
    grantedByUserId: uuid("granted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    sourceEventId: uuid("source_event_id"),
    auditLogId: uuid("audit_log_id").references(() => auditLogs.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("user_achievements_user_ach_uniq").on(t.userId, t.achievementId),
    index("user_achievements_user_earned_idx").on(t.userId, t.status, t.earnedAt),
  ],
);

export const userAchievementProgress = appSchema.table(
  "user_achievement_progress",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    achievementId: uuid("achievement_id")
      .notNull()
      .references(() => achievementDefinitions.id, { onDelete: "cascade" }),
    currentValue: integer("current_value").notNull().default(0),
    targetValue: integer("target_value").notNull().default(1),
    progressMetaJson: jsonb("progress_meta_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.achievementId] })],
);

export const userFeaturedAchievements = appSchema.table(
  "user_featured_achievements",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    achievementId: uuid("achievement_id")
      .notNull()
      .references(() => achievementDefinitions.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.position] }),
    unique("user_featured_achievements_user_ach_uniq").on(t.userId, t.achievementId),
  ],
);

export const featureUnlockRules = appSchema.table("feature_unlock_rules", {
  unlockKey: text("unlock_key").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  minLevel: integer("min_level").notNull().default(1),
  minAccountAgeDays: integer("min_account_age_days").notNull().default(0),
  requireEmailVerified: boolean("require_email_verified").notNull().default(true),
  requireAdultEligibility: boolean("require_adult_eligibility").notNull().default(false),
  requireCleanStanding: boolean("require_clean_standing").notNull().default(true),
  approvedForProduction: boolean("approved_for_production").notNull().default(false),
  isEnabled: boolean("is_enabled").notNull().default(true),
  configVersion: integer("config_version").notNull().default(1),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const leaderboardDefinitions = appSchema.table("leaderboard_definitions", {
  boardKey: text("board_key").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  windowType: text("window_type").notNull(),
  categoryFilter: text("category_filter"),
  minWindowXp: integer("min_window_xp").notNull().default(0),
  isEnabled: boolean("is_enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const leaderboardSnapshots = appSchema.table(
  "leaderboard_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    boardKey: text("board_key")
      .notNull()
      .references(() => leaderboardDefinitions.boardKey, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }),
    windowEnd: timestamp("window_end", { withTimezone: true }),
    isCurrent: boolean("is_current").notNull().default(false),
    totalEligibleCount: integer("total_eligible_count").notNull().default(0),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("leaderboard_snapshots_board_period_uniq").on(t.boardKey, t.periodKey),
    index("leaderboard_snapshots_current_idx").on(t.boardKey, t.isCurrent, t.generatedAt),
  ],
);

export const leaderboardSnapshotEntries = appSchema.table(
  "leaderboard_snapshot_entries",
  {
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => leaderboardSnapshots.id, { onDelete: "cascade" }),
    rankPosition: integer("rank_position").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scoreXp: integer("score_xp").notNull(),
    currentLevel: integer("current_level").notNull(),
    totalXp: integer("total_xp").notNull(),
    currentRankKey: text("current_rank_key").notNull(),
    levelReachedAt: timestamp("level_reached_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.snapshotId, t.userId] }),
    unique("leaderboard_snapshot_entries_rank_uniq").on(t.snapshotId, t.rankPosition),
    index("leaderboard_snapshot_entries_pos_idx").on(t.snapshotId, t.rankPosition),
  ],
);

export const progressionFraudSignals = appSchema.table(
  "progression_fraud_signals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    signalType: text("signal_type").notNull(),
    severity: text("severity").notNull().default("moderate"),
    confidenceScore: integer("confidence_score").notNull().default(50),
    ledgerId: uuid("ledger_id").references(() => xpLedger.id, { onDelete: "set null" }),
    sourceEntityType: text("source_entity_type"),
    sourceEntityId: text("source_entity_id"),
    evidenceSummaryJson: jsonb("evidence_summary_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: text("status").notNull().default("open"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewReason: text("review_reason"),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    legalHold: boolean("legal_hold").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("progression_fraud_signals_status_idx").on(t.status, t.severity, t.createdAt),
    index("progression_fraud_signals_user_idx").on(t.userId, t.status, t.createdAt),
  ],
);

export const progressionAdminActions = appSchema.table(
  "progression_admin_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    actionType: text("action_type").notNull(),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    targetEntityType: text("target_entity_type").notNull(),
    targetEntityId: text("target_entity_id"),
    beforeJson: jsonb("before_json").$type<Record<string, unknown>>().notNull().default({}),
    afterJson: jsonb("after_json").$type<Record<string, unknown>>().notNull().default({}),
    reason: text("reason").notNull(),
    auditLogId: uuid("audit_log_id").references(() => auditLogs.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("progression_admin_actions_created_idx").on(t.createdAt),
    index("progression_admin_actions_target_idx").on(t.targetUserId, t.createdAt),
  ],
);
