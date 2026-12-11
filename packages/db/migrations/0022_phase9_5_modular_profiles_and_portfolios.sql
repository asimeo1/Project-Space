-- Phase 9.5 Extension: Modular Personal Websites, Profile Guestbook, Multilingual Profiles,
-- Unified Creative Portfolios (Art Gallery, Voice Reels, Multi-Discipline) & Extended Media Derivatives
-- Local/CI forward migration only (hosted Supabase untouched until owner authorization).

ALTER TABLE "app"."media_objects"
  ADD COLUMN IF NOT EXISTS "media_kind" text NOT NULL DEFAULT 'image',
  ADD COLUMN IF NOT EXISTS "duration_ms" integer,
  ADD COLUMN IF NOT EXISTS "sample_rate_hz" integer,
  ADD COLUMN IF NOT EXISTS "bitrate_kbps" integer,
  ADD COLUMN IF NOT EXISTS "codec_summary" text,
  ADD COLUMN IF NOT EXISTS "waveform_peaks_jsonb" jsonb,
  ADD COLUMN IF NOT EXISTS "rights_declaration" text NOT NULL DEFAULT 'unspecified',
  ADD COLUMN IF NOT EXISTS "is_animated" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "frame_count" integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_objects_kind_chk'
  ) THEN
    ALTER TABLE "app"."media_objects"
      ADD CONSTRAINT "media_objects_kind_chk"
      CHECK ("media_kind" IN ('image', 'animated_image', 'audio', 'video'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_objects_rights_chk'
  ) THEN
    ALTER TABLE "app"."media_objects"
      ADD CONSTRAINT "media_objects_rights_chk"
      CHECK ("rights_declaration" IN ('unspecified', 'original_creator', 'licensed', 'cc_by', 'cc0', 'fair_use_demo', 'client_authorized'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "app"."profile_page_translations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "locale" text NOT NULL,
  "headline" text NOT NULL DEFAULT '',
  "about_me" text NOT NULL DEFAULT '',
  "who_id_like_to_meet" text NOT NULL DEFAULT '',
  "custom_nav_labels_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'approved',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "profile_page_translations_locale_chk" CHECK ("locale" ~ '^[a-z]{2}(?:-[A-Z]{2})?$'),
  CONSTRAINT "profile_page_translations_status_chk" CHECK ("status" IN ('pending_moderation', 'approved', 'rejected', 'quarantined')),
  CONSTRAINT "profile_page_translations_user_locale_uniq" UNIQUE ("user_id", "locale")
);

CREATE TABLE IF NOT EXISTS "app"."profile_guestbook_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "profile_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "body_text" text NOT NULL,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "owner_hidden" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "profile_guestbook_body_len_chk" CHECK (char_length("body_text") BETWEEN 1 AND 1000),
  CONSTRAINT "profile_guestbook_status_chk" CHECK ("status" IN ('pending_moderation', 'approved', 'rejected', 'quarantined', 'removed'))
);

CREATE INDEX IF NOT EXISTS "profile_guestbook_profile_created_idx"
  ON "app"."profile_guestbook_entries" ("profile_user_id", "status", "owner_hidden", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "app"."portfolio_collections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "slug" text NOT NULL,
  "discipline" text NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "locale" text NOT NULL DEFAULT 'en',
  "visibility" text NOT NULL DEFAULT 'public',
  "default_preset" text NOT NULL DEFAULT 'six_artwork_showcase',
  "sort_mode" text NOT NULL DEFAULT 'manual',
  "display_order" integer NOT NULL DEFAULT 0,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'approved',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_collections_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{0,47}$'),
  CONSTRAINT "portfolio_collections_discipline_chk" CHECK ("discipline" IN (
    'art_gallery', 'voice_reels', 'demo_reel', 'video_film', 'animation_motion',
    'photography', 'music_audio', 'sound_design', 'artwork_3d',
    'engineering_hardware', 'software_gamedev', 'writing_scripts', 'graphic_design', 'custom_creative'
  )),
  CONSTRAINT "portfolio_collections_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only', 'private')),
  CONSTRAINT "portfolio_collections_sort_chk" CHECK ("sort_mode" IN ('manual', 'newest', 'popular', 'duration')),
  CONSTRAINT "portfolio_collections_status_chk" CHECK ("status" IN ('pending_moderation', 'approved', 'rejected', 'quarantined', 'removed')),
  CONSTRAINT "portfolio_collections_owner_slug_uniq" UNIQUE ("owner_user_id", "slug")
);

CREATE INDEX IF NOT EXISTS "portfolio_collections_owner_disc_idx"
  ON "app"."portfolio_collections" ("owner_user_id", "discipline", "display_order");

CREATE TABLE IF NOT EXISTS "app"."portfolio_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "collection_id" uuid NOT NULL REFERENCES "app"."portfolio_collections"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "discipline" text NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "locale" text NOT NULL DEFAULT 'en',
  "is_featured" boolean NOT NULL DEFAULT false,
  "display_order" integer NOT NULL DEFAULT 0,
  "created_year_month" text,
  "tools_tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "credits_text" text NOT NULL DEFAULT '',
  "rights_declaration" text NOT NULL DEFAULT 'original_creator',
  "metadata_jsonb" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "view_count" integer NOT NULL DEFAULT 0,
  "favorite_count" integer NOT NULL DEFAULT 0,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "published_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_items_title_len_chk" CHECK (char_length("title") BETWEEN 1 AND 160),
  CONSTRAINT "portfolio_items_desc_len_chk" CHECK (char_length("description") <= 4000),
  CONSTRAINT "portfolio_items_counts_chk" CHECK ("view_count" >= 0 AND "favorite_count" >= 0),
  CONSTRAINT "portfolio_items_status_chk" CHECK ("status" IN ('pending_moderation', 'approved', 'rejected', 'quarantined', 'removed'))
);

CREATE INDEX IF NOT EXISTS "portfolio_items_collection_order_idx"
  ON "app"."portfolio_items" ("collection_id", "status", "is_featured" DESC, "display_order" ASC);

CREATE TABLE IF NOT EXISTS "app"."portfolio_item_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "item_id" uuid NOT NULL REFERENCES "app"."portfolio_items"("id") ON DELETE CASCADE,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE RESTRICT,
  "role" text NOT NULL DEFAULT 'primary',
  "display_order" integer NOT NULL DEFAULT 0,
  "caption" text NOT NULL DEFAULT '',
  "alt_text" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_item_media_role_chk" CHECK ("role" IN (
    'primary', 'wip', 'final', 'poster', 'audio_track', 'video_clip', 'gallery_frame', 'turnaround_frame'
  ))
);

CREATE INDEX IF NOT EXISTS "portfolio_item_media_item_idx"
  ON "app"."portfolio_item_media" ("item_id", "display_order");

CREATE TABLE IF NOT EXISTS "app"."portfolio_item_engagements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "item_id" uuid NOT NULL REFERENCES "app"."portfolio_items"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_item_engagements_kind_chk" CHECK ("kind" IN ('favorite', 'qualified_view')),
  CONSTRAINT "portfolio_item_engagements_uniq" UNIQUE ("item_id", "user_id", "kind")
);

CREATE INDEX IF NOT EXISTS "portfolio_item_engagements_item_kind_idx"
  ON "app"."portfolio_item_engagements" ("item_id", "kind");
