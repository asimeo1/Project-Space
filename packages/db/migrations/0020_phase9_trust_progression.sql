-- Phase 9: Trust, XP Ledger, Levels, Ranks, Achievements, Pixel Artwork, Leaderboards & Anti-Farming
-- Additive forward-only migration in dedicated `app` schema (zero tables in `public`).

-- 1. Additive columns on existing tables
ALTER TABLE "app"."privacy_settings"
  ADD COLUMN IF NOT EXISTS "progression_visibility" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "leaderboard_opt_in" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "show_achievements_on_profile" boolean NOT NULL DEFAULT true;

ALTER TABLE "app"."privacy_settings"
  DROP CONSTRAINT IF EXISTS "privacy_settings_progression_visibility_chk";
ALTER TABLE "app"."privacy_settings"
  ADD CONSTRAINT "privacy_settings_progression_visibility_chk"
  CHECK ("progression_visibility" IN ('public', 'members_only', 'friends_only', 'private'));

ALTER TABLE "app"."notification_preferences"
  ADD COLUMN IF NOT EXISTS "in_app_progression" boolean NOT NULL DEFAULT true;

ALTER TABLE "app"."notifications"
  DROP CONSTRAINT IF EXISTS "notifications_event_type_chk";
ALTER TABLE "app"."notifications"
  ADD CONSTRAINT "notifications_event_type_chk" CHECK (
    "event_type" IN (
      'post_comment',
      'comment_reply',
      'post_reaction',
      'blog_comment',
      'blog_kudos',
      'blog_subscription',
      'bulletin_reply',
      'mention',
      'moderation_outcome',
      'scheduled_publish_outcome',
      'forum_reply',
      'forum_quote',
      'forum_subscription',
      'forum_mention',
      'private_mail_received',
      'instant_message_received',
      'group_chat_invite',
      'community_announcement',
      'community_invite',
      'community_join_outcome',
      'progression_level_up',
      'progression_rank_up',
      'progression_achievement_unlocked'
    )
  );

ALTER TABLE "app"."notifications"
  DROP CONSTRAINT IF EXISTS "notifications_target_type_chk";
ALTER TABLE "app"."notifications"
  ADD CONSTRAINT "notifications_target_type_chk" CHECK (
    "target_type" IN (
      'post',
      'comment',
      'blog_entry',
      'bulletin',
      'user',
      'moderation_item',
      'forum_topic',
      'forum_reply',
      'forum_signature',
      'message',
      'conversation',
      'community',
      'community_announcement',
      'progression_level',
      'progression_rank',
      'achievement'
    )
  );

ALTER TABLE "app"."community_config"
  ADD COLUMN IF NOT EXISTS "min_creation_level" integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "progression_approved_for_production" boolean NOT NULL DEFAULT false;

ALTER TABLE "app"."community_config"
  DROP CONSTRAINT IF EXISTS "community_config_min_creation_level_chk";
ALTER TABLE "app"."community_config"
  ADD CONSTRAINT "community_config_min_creation_level_chk"
  CHECK ("min_creation_level" >= 1 AND "min_creation_level" <= 100);

-- 2. Versioned XP rule sets & event rules
CREATE TABLE IF NOT EXISTS "app"."xp_rule_versions" (
  "version" integer PRIMARY KEY,
  "status" text NOT NULL DEFAULT 'active',
  "is_active" boolean NOT NULL DEFAULT false,
  "daily_repeatable_cap" integer NOT NULL DEFAULT 150,
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "change_reason" text NOT NULL DEFAULT 'initial_provisional_v1',
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "approved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "xp_rule_versions_status_chk" CHECK ("status" IN ('draft', 'active', 'archived')),
  CONSTRAINT "xp_rule_versions_cap_chk" CHECK ("daily_repeatable_cap" >= 0 AND "daily_repeatable_cap" <= 10000)
);

CREATE UNIQUE INDEX IF NOT EXISTS "xp_rule_versions_single_active_idx"
  ON "app"."xp_rule_versions" ("is_active")
  WHERE "is_active" = true;

CREATE TABLE IF NOT EXISTS "app"."xp_event_rules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "rule_version" integer NOT NULL REFERENCES "app"."xp_rule_versions"("version") ON DELETE CASCADE,
  "rule_key" text NOT NULL,
  "category" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "xp_amount" integer NOT NULL,
  "is_one_time" boolean NOT NULL DEFAULT false,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "cooldown_seconds" integer NOT NULL DEFAULT 0,
  "daily_cap" integer,
  "weekly_cap" integer,
  "hold_seconds" integer NOT NULL DEFAULT 0,
  "min_account_age_days" integer NOT NULL DEFAULT 0,
  "criteria_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "xp_event_rules_ver_key_uniq" UNIQUE ("rule_version", "rule_key"),
  CONSTRAINT "xp_event_rules_xp_chk" CHECK ("xp_amount" >= 0 AND "xp_amount" <= 5000),
  CONSTRAINT "xp_event_rules_cooldown_chk" CHECK ("cooldown_seconds" >= 0),
  CONSTRAINT "xp_event_rules_hold_chk" CHECK ("hold_seconds" >= 0)
);

-- 3. Versioned level curve & rank hierarchy
CREATE TABLE IF NOT EXISTS "app"."progression_level_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "curve_version" integer NOT NULL,
  "level" integer NOT NULL,
  "cumulative_xp" integer NOT NULL,
  "xp_to_next" integer NOT NULL,
  "is_active" boolean NOT NULL DEFAULT false,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "progression_level_configs_ver_lvl_uniq" UNIQUE ("curve_version", "level"),
  CONSTRAINT "progression_level_configs_lvl_chk" CHECK ("level" >= 1),
  CONSTRAINT "progression_level_configs_xp_chk" CHECK ("cumulative_xp" >= 0 AND "xp_to_next" >= 1)
);

CREATE INDEX IF NOT EXISTS "progression_level_configs_active_idx"
  ON "app"."progression_level_configs" ("is_active", "curve_version", "level");

CREATE TABLE IF NOT EXISTS "app"."achievement_artwork_assets" (
  "slug" text PRIMARY KEY,
  "kind" text NOT NULL,
  "name" text NOT NULL,
  "alt_text" text NOT NULL,
  "storage_key" text NOT NULL,
  "sha256_hash" text NOT NULL,
  "mime_type" text NOT NULL DEFAULT 'image/png',
  "width" integer NOT NULL DEFAULT 64,
  "height" integer NOT NULL DEFAULT 64,
  "license_spdx" text NOT NULL DEFAULT 'CC0-1.0',
  "source_type" text NOT NULL DEFAULT 'platform_original',
  "availability_status" text NOT NULL DEFAULT 'active',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "achievement_artwork_kind_chk" CHECK ("kind" IN ('achievement', 'rank')),
  CONSTRAINT "achievement_artwork_mime_chk" CHECK ("mime_type" IN ('image/png', 'image/webp')),
  CONSTRAINT "achievement_artwork_status_chk" CHECK ("availability_status" IN ('active', 'disabled', 'revoked')),
  CONSTRAINT "achievement_artwork_sha256_chk" CHECK ("sha256_hash" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE IF NOT EXISTS "app"."progression_rank_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "config_version" integer NOT NULL,
  "rank_key" text NOT NULL,
  "name" text NOT NULL,
  "min_level" integer NOT NULL,
  "max_level" integer,
  "badge_artwork_slug" text NOT NULL REFERENCES "app"."achievement_artwork_assets"("slug") ON DELETE RESTRICT,
  "featured_badge_slots" integer NOT NULL DEFAULT 2,
  "visual_style_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "unlock_summary" text NOT NULL DEFAULT '',
  "is_active" boolean NOT NULL DEFAULT false,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "progression_rank_configs_ver_key_uniq" UNIQUE ("config_version", "rank_key"),
  CONSTRAINT "progression_rank_configs_range_chk" CHECK ("min_level" >= 1 AND ("max_level" IS NULL OR "max_level" >= "min_level")),
  CONSTRAINT "progression_rank_configs_slots_chk" CHECK ("featured_badge_slots" >= 1 AND "featured_badge_slots" <= 8)
);

CREATE INDEX IF NOT EXISTS "progression_rank_configs_active_idx"
  ON "app"."progression_rank_configs" ("is_active", "config_version", "min_level");

-- 4. Transactional worker event queue
CREATE TABLE IF NOT EXISTS "app"."progression_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "dedupe_key" text NOT NULL UNIQUE,
  "event_type" text NOT NULL,
  "recipient_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "actor_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "source_entity_type" text NOT NULL,
  "source_entity_id" text NOT NULL,
  "payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" text NOT NULL DEFAULT 'pending',
  "attempt_count" integer NOT NULL DEFAULT 0,
  "max_attempts" integer NOT NULL DEFAULT 6,
  "lease_expires_at" timestamptz,
  "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
  "last_error" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "processed_at" timestamptz,
  CONSTRAINT "progression_events_status_chk" CHECK ("status" IN ('pending', 'processing', 'processed', 'skipped', 'dead'))
);

CREATE INDEX IF NOT EXISTS "progression_events_claim_idx"
  ON "app"."progression_events" ("status", "next_attempt_at", "lease_expires_at");

CREATE INDEX IF NOT EXISTS "progression_events_recipient_idx"
  ON "app"."progression_events" ("recipient_user_id", "created_at");

-- 5. Canonical append-only XP Ledger (SELECT, INSERT ONLY for runtime & worker roles)
CREATE TABLE IF NOT EXISTS "app"."xp_ledger" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "event_id" uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  "idempotency_key" text NOT NULL UNIQUE,
  "entry_type" text NOT NULL,
  "source_event_type" text NOT NULL,
  "source_entity_type" text NOT NULL,
  "source_entity_id" text NOT NULL,
  "recipient_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "rule_version" integer NOT NULL REFERENCES "app"."xp_rule_versions"("version") ON DELETE RESTRICT,
  "xp_delta" integer NOT NULL,
  "pending_xp_delta" integer NOT NULL DEFAULT 0,
  "award_state" text NOT NULL,
  "hold_releases_at" timestamptz,
  "reverses_ledger_id" uuid REFERENCES "app"."xp_ledger"("id") ON DELETE RESTRICT,
  "releases_ledger_id" uuid REFERENCES "app"."xp_ledger"("id") ON DELETE RESTRICT,
  "audit_log_id" uuid REFERENCES "app"."audit_logs"("id") ON DELETE SET NULL,
  "reason_code" text NOT NULL DEFAULT 'eligible_activity',
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "xp_ledger_entry_type_chk" CHECK ("entry_type" IN ('award', 'pending_hold', 'hold_release', 'reversal', 'fraud_invalidation', 'admin_adjustment')),
  CONSTRAINT "xp_ledger_award_state_chk" CHECK ("award_state" IN ('pending', 'finalized', 'reversed', 'invalidated')),
  CONSTRAINT "xp_ledger_reversal_sign_chk" CHECK (
    ("entry_type" IN ('reversal', 'fraud_invalidation') AND "xp_delta" <= 0)
    OR ("entry_type" = 'award' AND "xp_delta" > 0)
    OR ("entry_type" = 'pending_hold' AND "xp_delta" = 0 AND "pending_xp_delta" > 0)
    OR ("entry_type" = 'hold_release' AND "xp_delta" >= 0)
    OR ("entry_type" = 'admin_adjustment' AND "xp_delta" <> 0)
  )
);

-- Prevent reversing or releasing the exact same ledger row twice
CREATE UNIQUE INDEX IF NOT EXISTS "xp_ledger_single_reversal_idx"
  ON "app"."xp_ledger" ("reverses_ledger_id")
  WHERE "reverses_ledger_id" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "xp_ledger_single_release_idx"
  ON "app"."xp_ledger" ("releases_ledger_id")
  WHERE "releases_ledger_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "xp_ledger_recipient_created_idx"
  ON "app"."xp_ledger" ("recipient_user_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "xp_ledger_source_idx"
  ON "app"."xp_ledger" ("source_entity_type", "source_entity_id", "entry_type");

CREATE INDEX IF NOT EXISTS "xp_ledger_pending_hold_idx"
  ON "app"."xp_ledger" ("entry_type", "hold_releases_at")
  WHERE "entry_type" = 'pending_hold';

CREATE INDEX IF NOT EXISTS "xp_ledger_window_idx"
  ON "app"."xp_ledger" ("created_at", "recipient_user_id", "source_event_type");

-- 6. Fast indexed user progression projection (avoids full-ledger scans on ordinary reads)
CREATE TABLE IF NOT EXISTS "app"."user_progression_state" (
  "user_id" uuid PRIMARY KEY REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "total_xp" integer NOT NULL DEFAULT 0,
  "pending_xp" integer NOT NULL DEFAULT 0,
  "lifetime_earned_xp" integer NOT NULL DEFAULT 0,
  "lifetime_reversed_xp" integer NOT NULL DEFAULT 0,
  "current_level" integer NOT NULL DEFAULT 1,
  "grandfathered_min_level" integer NOT NULL DEFAULT 1,
  "current_rank_key" text NOT NULL DEFAULT 'guestbook_signer',
  "curve_version" integer NOT NULL DEFAULT 1,
  "level_reached_at" timestamptz NOT NULL DEFAULT now(),
  "achievements_earned_count" integer NOT NULL DEFAULT 0,
  "leaderboard_excluded" boolean NOT NULL DEFAULT false,
  "leaderboard_excluded_reason" text,
  "fraud_restricted_until" timestamptz,
  "last_ledger_id" uuid REFERENCES "app"."xp_ledger"("id") ON DELETE SET NULL,
  "reconciled_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "user_progression_state_level_chk" CHECK ("current_level" >= 1 AND "grandfathered_min_level" >= 1),
  CONSTRAINT "user_progression_state_xp_chk" CHECK ("pending_xp" >= 0 AND "lifetime_earned_xp" >= 0 AND "lifetime_reversed_xp" >= 0 AND "achievements_earned_count" >= 0)
);

CREATE INDEX IF NOT EXISTS "user_progression_state_rank_idx"
  ON "app"."user_progression_state" ("current_level" DESC, "total_xp" DESC, "level_reached_at" ASC, "user_id" ASC);

-- 7. Achievement catalogue, unlocks, progress & featured profile showcase
CREATE TABLE IF NOT EXISTS "app"."achievement_definitions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text NOT NULL,
  "category" text NOT NULL,
  "achievement_type" text NOT NULL,
  "rarity_tier" text NOT NULL,
  "xp_bonus" integer NOT NULL DEFAULT 15,
  "artwork_slug" text NOT NULL REFERENCES "app"."achievement_artwork_assets"("slug") ON DELETE RESTRICT,
  "criteria_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "stage_group" text,
  "stage_order" integer,
  "is_hidden" boolean NOT NULL DEFAULT false,
  "is_seasonal" boolean NOT NULL DEFAULT false,
  "season_starts_at" timestamptz,
  "season_ends_at" timestamptz,
  "status" text NOT NULL DEFAULT 'active',
  "reward_cosmetic_slug" text,
  "observed_unlock_count" integer NOT NULL DEFAULT 0,
  "observed_active_population" integer NOT NULL DEFAULT 0,
  "observed_completion_rate_bps" integer,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "achievement_definitions_type_chk" CHECK ("achievement_type" IN ('one_time', 'multi_stage', 'progress', 'hidden', 'seasonal', 'historical')),
  CONSTRAINT "achievement_definitions_rarity_chk" CHECK ("rarity_tier" IN ('common', 'uncommon', 'rare', 'epic', 'legendary', 'special_historical')),
  CONSTRAINT "achievement_definitions_status_chk" CHECK ("status" IN ('active', 'disabled', 'retired')),
  CONSTRAINT "achievement_definitions_xp_chk" CHECK ("xp_bonus" >= 0 AND "xp_bonus" <= 1000)
);

CREATE INDEX IF NOT EXISTS "achievement_definitions_browse_idx"
  ON "app"."achievement_definitions" ("status", "category", "rarity_tier", "sort_order");

CREATE TABLE IF NOT EXISTS "app"."user_achievements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "achievement_id" uuid NOT NULL REFERENCES "app"."achievement_definitions"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'earned',
  "earned_at" timestamptz NOT NULL DEFAULT now(),
  "revoked_at" timestamptz,
  "revoke_reason" text,
  "granted_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "source_event_id" uuid,
  "audit_log_id" uuid REFERENCES "app"."audit_logs"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "user_achievements_user_ach_uniq" UNIQUE ("user_id", "achievement_id"),
  CONSTRAINT "user_achievements_status_chk" CHECK ("status" IN ('earned', 'revoked'))
);

CREATE INDEX IF NOT EXISTS "user_achievements_user_earned_idx"
  ON "app"."user_achievements" ("user_id", "status", "earned_at" DESC);

CREATE TABLE IF NOT EXISTS "app"."user_achievement_progress" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "achievement_id" uuid NOT NULL REFERENCES "app"."achievement_definitions"("id") ON DELETE CASCADE,
  "current_value" integer NOT NULL DEFAULT 0,
  "target_value" integer NOT NULL DEFAULT 1,
  "progress_meta_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "achievement_id"),
  CONSTRAINT "user_achievement_progress_vals_chk" CHECK ("current_value" >= 0 AND "target_value" >= 1)
);

CREATE TABLE IF NOT EXISTS "app"."user_featured_achievements" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "achievement_id" uuid NOT NULL REFERENCES "app"."achievement_definitions"("id") ON DELETE CASCADE,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "position"),
  CONSTRAINT "user_featured_achievements_user_ach_uniq" UNIQUE ("user_id", "achievement_id"),
  CONSTRAINT "user_featured_achievements_pos_chk" CHECK ("position" >= 1 AND "position" <= 8)
);

-- 8. Configurable feature unlock rules (including community.create)
CREATE TABLE IF NOT EXISTS "app"."feature_unlock_rules" (
  "unlock_key" text PRIMARY KEY,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "min_level" integer NOT NULL DEFAULT 1,
  "min_account_age_days" integer NOT NULL DEFAULT 0,
  "require_email_verified" boolean NOT NULL DEFAULT true,
  "require_adult_eligibility" boolean NOT NULL DEFAULT false,
  "require_clean_standing" boolean NOT NULL DEFAULT true,
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "config_version" integer NOT NULL DEFAULT 1,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "feature_unlock_rules_lvl_chk" CHECK ("min_level" >= 1 AND "min_level" <= 100),
  CONSTRAINT "feature_unlock_rules_age_chk" CHECK ("min_account_age_days" >= 0)
);

-- 9. Leaderboards & materialized historical snapshots
CREATE TABLE IF NOT EXISTS "app"."leaderboard_definitions" (
  "board_key" text PRIMARY KEY,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "window_type" text NOT NULL,
  "category_filter" text,
  "min_window_xp" integer NOT NULL DEFAULT 0,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "leaderboard_definitions_window_chk" CHECK ("window_type" IN ('all_time', 'weekly', 'monthly'))
);

CREATE TABLE IF NOT EXISTS "app"."leaderboard_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "board_key" text NOT NULL REFERENCES "app"."leaderboard_definitions"("board_key") ON DELETE CASCADE,
  "period_key" text NOT NULL,
  "window_start" timestamptz,
  "window_end" timestamptz,
  "is_current" boolean NOT NULL DEFAULT false,
  "total_eligible_count" integer NOT NULL DEFAULT 0,
  "generated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "leaderboard_snapshots_board_period_uniq" UNIQUE ("board_key", "period_key")
);

CREATE INDEX IF NOT EXISTS "leaderboard_snapshots_current_idx"
  ON "app"."leaderboard_snapshots" ("board_key", "is_current", "generated_at" DESC);

CREATE TABLE IF NOT EXISTS "app"."leaderboard_snapshot_entries" (
  "snapshot_id" uuid NOT NULL REFERENCES "app"."leaderboard_snapshots"("id") ON DELETE CASCADE,
  "rank_position" integer NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "score_xp" integer NOT NULL,
  "current_level" integer NOT NULL,
  "total_xp" integer NOT NULL,
  "current_rank_key" text NOT NULL,
  "level_reached_at" timestamptz NOT NULL,
  PRIMARY KEY ("snapshot_id", "user_id"),
  CONSTRAINT "leaderboard_snapshot_entries_rank_uniq" UNIQUE ("snapshot_id", "rank_position"),
  CONSTRAINT "leaderboard_snapshot_entries_rank_chk" CHECK ("rank_position" >= 1)
);

CREATE INDEX IF NOT EXISTS "leaderboard_snapshot_entries_pos_idx"
  ON "app"."leaderboard_snapshot_entries" ("snapshot_id", "rank_position" ASC);

-- 10. Confidential progression fraud signals & bounded review queue
CREATE TABLE IF NOT EXISTS "app"."progression_fraud_signals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "signal_type" text NOT NULL,
  "severity" text NOT NULL DEFAULT 'moderate',
  "confidence_score" integer NOT NULL DEFAULT 50,
  "ledger_id" uuid REFERENCES "app"."xp_ledger"("id") ON DELETE SET NULL,
  "source_entity_type" text,
  "source_entity_id" text,
  "evidence_summary_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" text NOT NULL DEFAULT 'open',
  "reviewed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "review_reason" text,
  "retention_expires_at" timestamptz,
  "legal_hold" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz,
  CONSTRAINT "progression_fraud_signals_sev_chk" CHECK ("severity" IN ('low', 'moderate', 'high', 'critical')),
  CONSTRAINT "progression_fraud_signals_status_chk" CHECK ("status" IN ('open', 'under_review', 'confirmed_fraud', 'dismissed', 'appealed')),
  CONSTRAINT "progression_fraud_signals_conf_chk" CHECK ("confidence_score" >= 0 AND "confidence_score" <= 100)
);

CREATE INDEX IF NOT EXISTS "progression_fraud_signals_status_idx"
  ON "app"."progression_fraud_signals" ("status", "severity", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "progression_fraud_signals_user_idx"
  ON "app"."progression_fraud_signals" ("user_id", "status", "created_at" DESC);

-- 11. Append-only progression administrative action log (SELECT, INSERT ONLY for runtime roles)
CREATE TABLE IF NOT EXISTS "app"."progression_admin_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actor_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "action_type" text NOT NULL,
  "target_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "target_entity_type" text NOT NULL,
  "target_entity_id" text,
  "before_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "after_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "reason" text NOT NULL,
  "audit_log_id" uuid REFERENCES "app"."audit_logs"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "progression_admin_actions_created_idx"
  ON "app"."progression_admin_actions" ("created_at" DESC);

CREATE INDEX IF NOT EXISTS "progression_admin_actions_target_idx"
  ON "app"."progression_admin_actions" ("target_user_id", "created_at" DESC);
