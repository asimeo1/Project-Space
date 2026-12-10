-- Phase 9.5: Global Theme Engine, Versioned Manifests, Theme Asset Provenance & User Appearance Preferences
-- Additive forward-only migration in dedicated `app` schema (zero tables in `public`).
-- Strictly isolated from Phase 2 media_objects, Phase 4/5 profile_layout_assets & community_layouts.

CREATE TABLE IF NOT EXISTS "app"."global_themes" (
  "theme_key" text PRIMARY KEY,
  "working_name" text NOT NULL,
  "era" text NOT NULL,
  "polarity" text NOT NULL DEFAULT 'light',
  "default_environment_key" text NOT NULL,
  "availability_status" text NOT NULL DEFAULT 'active',
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "is_free" boolean NOT NULL DEFAULT true,
  "entitlement_tier" text NOT NULL DEFAULT 'free',
  "active_version_id" uuid,
  "provisional_capacity" integer NOT NULL DEFAULT 200,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "global_themes_polarity_chk" CHECK ("polarity" IN ('light', 'dark')),
  CONSTRAINT "global_themes_status_chk" CHECK ("availability_status" IN ('active', 'disabled', 'revoked', 'draft')),
  CONSTRAINT "global_themes_tier_chk" CHECK ("entitlement_tier" IN ('free', 'supporter_future', 'achievement_future', 'seasonal_future')),
  CONSTRAINT "global_themes_capacity_chk" CHECK ("provisional_capacity" >= 0 AND "provisional_capacity" <= 25000)
);

CREATE TABLE IF NOT EXISTS "app"."global_theme_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "theme_key" text NOT NULL REFERENCES "app"."global_themes"("theme_key") ON DELETE CASCADE,
  "version_tag" text NOT NULL,
  "manifest_sha256" text NOT NULL,
  "manifest_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "review_status" text NOT NULL DEFAULT 'pending_owner_review',
  "is_active" boolean NOT NULL DEFAULT false,
  "change_notes" text NOT NULL DEFAULT '',
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "reviewed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "global_theme_versions_key_tag_uniq" UNIQUE ("theme_key", "version_tag"),
  CONSTRAINT "global_theme_versions_sha_chk" CHECK ("manifest_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "global_theme_versions_review_chk" CHECK ("review_status" IN ('draft', 'pending_owner_review', 'approved', 'rejected', 'revoked'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "global_theme_versions_single_active_idx"
  ON "app"."global_theme_versions" ("theme_key")
  WHERE "is_active" = true;

CREATE TABLE IF NOT EXISTS "app"."global_theme_assets" (
  "asset_key" text PRIMARY KEY,
  "theme_key" text NOT NULL REFERENCES "app"."global_themes"("theme_key") ON DELETE CASCADE,
  "environment_key" text,
  "category" text NOT NULL,
  "department" text NOT NULL DEFAULT 'global',
  "slot" text NOT NULL,
  "storage_key" text NOT NULL,
  "mime_type" text NOT NULL,
  "sha256_hash" text NOT NULL,
  "byte_length" integer NOT NULL,
  "width" integer,
  "height" integer,
  "alt_text" text NOT NULL DEFAULT '',
  "decorative" boolean NOT NULL DEFAULT true,
  "license_spdx" text NOT NULL DEFAULT 'CC0-1.0',
  "provenance_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "production_lane" text NOT NULL DEFAULT 'lane_c_vector',
  "counts_as_distinct_original" boolean NOT NULL DEFAULT true,
  "visual_review_status" text NOT NULL DEFAULT 'pending_owner_review',
  "availability_status" text NOT NULL DEFAULT 'active',
  "cache_policy" text NOT NULL DEFAULT 'revalidated_short',
  "revoked_at" timestamptz,
  "revoke_reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "global_theme_assets_mime_chk" CHECK ("mime_type" IN ('image/webp', 'image/png', 'image/svg+xml', 'font/woff2', 'audio/ogg', 'audio/mpeg')),
  CONSTRAINT "global_theme_assets_sha_chk" CHECK ("sha256_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "global_theme_assets_bytes_chk" CHECK ("byte_length" >= 1 AND "byte_length" <= 2097152),
  CONSTRAINT "global_theme_assets_review_chk" CHECK ("visual_review_status" IN ('draft', 'pending_owner_review', 'approved', 'rejected', 'revoked')),
  CONSTRAINT "global_theme_assets_avail_chk" CHECK ("availability_status" IN ('active', 'disabled', 'revoked', 'draft')),
  CONSTRAINT "global_theme_assets_cache_chk" CHECK ("cache_policy" IN ('revalidated_short', 'content_addressed_manifest'))
);

CREATE INDEX IF NOT EXISTS "global_theme_assets_theme_status_idx"
  ON "app"."global_theme_assets" ("theme_key", "availability_status", "visual_review_status");

CREATE TABLE IF NOT EXISTS "app"."user_appearance_preferences" (
  "user_id" uuid PRIMARY KEY REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "theme_key" text NOT NULL DEFAULT 'classic',
  "environment_key" text NOT NULL DEFAULT 'portal-daylight',
  "background_key" text NOT NULL DEFAULT 'classic-bg-portal-daylight',
  "pattern_key" text NOT NULL DEFAULT 'classic-pat-default',
  "texture_key" text NOT NULL DEFAULT 'classic-tex-default',
  "overlay_key" text NOT NULL DEFAULT 'classic-ovl-default',
  "ornament_pack_key" text NOT NULL DEFAULT 'classic-orn-full',
  "body_font_key" text NOT NULL DEFAULT 'courier-new',
  "heading_font_key" text NOT NULL DEFAULT 'courier-new',
  "text_scale" text NOT NULL DEFAULT '100',
  "decoration_intensity" text NOT NULL DEFAULT 'balanced',
  "ambient_animations_enabled" boolean NOT NULL DEFAULT true,
  "interaction_animations_enabled" boolean NOT NULL DEFAULT true,
  "custom_cursor_enabled" boolean NOT NULL DEFAULT false,
  "sound_effects_enabled" boolean NOT NULL DEFAULT false,
  "reduced_motion_mode" text NOT NULL DEFAULT 'system',
  "high_contrast_mode" text NOT NULL DEFAULT 'off',
  "has_custom_saved" boolean NOT NULL DEFAULT false,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "user_appearance_text_scale_chk" CHECK ("text_scale" IN ('90', '100', '110', '125', '150')),
  CONSTRAINT "user_appearance_deco_chk" CHECK ("decoration_intensity" IN ('full', 'balanced', 'minimal', 'off')),
  CONSTRAINT "user_appearance_motion_chk" CHECK ("reduced_motion_mode" IN ('system', 'reduced', 'full')),
  CONSTRAINT "user_appearance_contrast_chk" CHECK ("high_contrast_mode" IN ('off', 'enhanced'))
);

-- Append-only administrative theme governance audit log (SELECT, INSERT ONLY for retro_api_runtime)
CREATE TABLE IF NOT EXISTS "app"."theme_admin_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actor_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "action_type" text NOT NULL,
  "target_theme_key" text,
  "target_asset_key" text,
  "before_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "after_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "reason" text NOT NULL,
  "audit_log_id" uuid REFERENCES "app"."audit_logs"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "theme_admin_actions_created_idx"
  ON "app"."theme_admin_actions" ("created_at" DESC);
