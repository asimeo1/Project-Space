-- Phase 3: Public Platform, Standard User Profiles & Social Connections
-- Forward-only migration after 0009 (local & isolated CI only; never applied to hosted Supabase without approval).
-- Operates strictly inside dedicated `app` schema.

ALTER TABLE "app"."privacy_settings"
  ADD COLUMN IF NOT EXISTS "profile_visibility" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "discoverable_in_browse" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "discoverable_in_search" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "friend_request_policy" text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS "friends_list_visibility" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "show_online_status" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "show_last_online" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "show_view_counter" boolean NOT NULL DEFAULT false;
--> statement-breakpoint

ALTER TABLE "app"."privacy_settings"
  ADD CONSTRAINT "privacy_settings_profile_visibility_chk"
    CHECK ("profile_visibility" IN ('public', 'members_only', 'friends_only', 'private')),
  ADD CONSTRAINT "privacy_settings_friend_request_policy_chk"
    CHECK ("friend_request_policy" IN ('everyone', 'friends_of_friends', 'none')),
  ADD CONSTRAINT "privacy_settings_friends_list_visibility_chk"
    CHECK ("friends_list_visibility" IN ('public', 'members_only', 'friends_only', 'private'));
--> statement-breakpoint

CREATE TABLE "app"."profiles" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "avatar_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "pending_avatar_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "banner_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "pending_banner_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "headline" text NOT NULL DEFAULT '',
  "mood" text NOT NULL DEFAULT '',
  "personal_quote" text NOT NULL DEFAULT '',
  "about_me" text NOT NULL DEFAULT '',
  "who_id_like_to_meet" text NOT NULL DEFAULT '',
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "profile_view_count" bigint NOT NULL DEFAULT 0,
  "last_active_at" timestamp with time zone,
  "profile_completed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "profiles_headline_len_chk" CHECK (char_length("headline") <= 160),
  CONSTRAINT "profiles_mood_len_chk" CHECK (char_length("mood") <= 64),
  CONSTRAINT "profiles_quote_len_chk" CHECK (char_length("personal_quote") <= 280),
  CONSTRAINT "profiles_about_len_chk" CHECK (char_length("about_me") <= 4000),
  CONSTRAINT "profiles_meet_len_chk" CHECK (char_length("who_id_like_to_meet") <= 2000),
  CONSTRAINT "profiles_revisions_chk" CHECK ("published_revision_number" >= 0 AND "latest_revision_number" >= "published_revision_number"),
  CONSTRAINT "profiles_view_count_chk" CHECK ("profile_view_count" >= 0)
);
--> statement-breakpoint

CREATE INDEX "profiles_completed_at_idx" ON "app"."profiles" ("profile_completed_at" DESC) WHERE "profile_completed_at" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "profiles_last_active_idx" ON "app"."profiles" ("last_active_at" DESC) WHERE "last_active_at" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "profiles_pending_avatar_idx" ON "app"."profiles" ("pending_avatar_media_id") WHERE "pending_avatar_media_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "profiles_pending_banner_idx" ON "app"."profiles" ("pending_banner_media_id") WHERE "pending_banner_media_id" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE "app"."profile_sections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."profiles"("user_id") ON DELETE CASCADE,
  "section_key" text NOT NULL,
  "section_kind" text NOT NULL DEFAULT 'standard',
  "title" text NOT NULL,
  "body_text" text NOT NULL DEFAULT '',
  "display_order" integer NOT NULL DEFAULT 0,
  "is_protected" boolean NOT NULL DEFAULT false,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "profile_sections_user_key_uniq" UNIQUE ("user_id", "section_key"),
  CONSTRAINT "profile_sections_key_chk" CHECK ("section_key" ~ '^[a-z0-9_]{2,48}$'),
  CONSTRAINT "profile_sections_kind_chk" CHECK ("section_kind" IN ('standard', 'custom')),
  CONSTRAINT "profile_sections_title_len_chk" CHECK (char_length("title") BETWEEN 1 AND 80),
  CONSTRAINT "profile_sections_body_len_chk" CHECK (char_length("body_text") <= 2000),
  CONSTRAINT "profile_sections_order_chk" CHECK ("display_order" >= 0)
);
--> statement-breakpoint

CREATE INDEX "profile_sections_user_order_idx" ON "app"."profile_sections" ("user_id", "display_order");
--> statement-breakpoint

CREATE TABLE "app"."profile_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."profiles"("user_id") ON DELETE CASCADE,
  "revision_number" integer NOT NULL,
  "payload_snapshot" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "profile_revisions_user_rev_uniq" UNIQUE ("user_id", "revision_number"),
  CONSTRAINT "profile_revisions_num_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "profile_revisions_snapshot_chk" CHECK (jsonb_typeof("payload_snapshot") = 'object' AND octet_length("payload_snapshot"::text) <= 65536),
  CONSTRAINT "profile_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'rejected', 'quarantined', 'superseded'))
);
--> statement-breakpoint

CREATE INDEX "profile_revisions_mod_item_idx" ON "app"."profile_revisions" ("moderation_item_id") WHERE "moderation_item_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "profile_revisions_user_status_idx" ON "app"."profile_revisions" ("user_id", "status", "revision_number" DESC);
--> statement-breakpoint

CREATE TABLE "app"."profile_social_handles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."profiles"("user_id") ON DELETE CASCADE,
  "platform" text NOT NULL,
  "handle_value" text NOT NULL,
  "canonical_url" text,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "moderation_state" text NOT NULL DEFAULT 'pending_automated_assessment',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "profile_social_handles_user_platform_uniq" UNIQUE ("user_id", "platform"),
  CONSTRAINT "profile_social_handles_platform_chk" CHECK ("platform" IN ('instagram', 'tiktok', 'discord')),
  CONSTRAINT "profile_social_handles_value_chk" CHECK (char_length("handle_value") BETWEEN 1 AND 64),
  CONSTRAINT "profile_social_handles_url_chk" CHECK (
    ("platform" = 'discord' AND "canonical_url" IS NULL)
    OR ("platform" IN ('instagram', 'tiktok') AND "canonical_url" IS NOT NULL AND "canonical_url" ~ '^https://(www\.)?(instagram\.com|tiktok\.com)/')
  ),
  CONSTRAINT "profile_social_handles_state_chk" CHECK ("moderation_state" IN ('received', 'pending_automated_assessment', 'approved', 'rejected', 'quarantined', 'pending_human_review', 'removed', 'eligible_for_restoration'))
);
--> statement-breakpoint

CREATE TABLE "app"."friend_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "requester_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "recipient_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'pending',
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "friend_requests_no_self_chk" CHECK ("requester_user_id" <> "recipient_user_id"),
  CONSTRAINT "friend_requests_status_chk" CHECK ("status" IN ('pending', 'accepted', 'rejected', 'cancelled'))
);
--> statement-breakpoint

CREATE UNIQUE INDEX "friend_requests_active_pair_uidx"
  ON "app"."friend_requests" (LEAST("requester_user_id", "recipient_user_id"), GREATEST("requester_user_id", "recipient_user_id"))
  WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "friend_requests_recipient_pending_idx"
  ON "app"."friend_requests" ("recipient_user_id", "created_at" DESC)
  WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "friend_requests_requester_pending_idx"
  ON "app"."friend_requests" ("requester_user_id", "created_at" DESC)
  WHERE "status" = 'pending';
--> statement-breakpoint

CREATE TABLE "app"."friendships" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_low_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "user_high_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "initiated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "friendships_ordered_pair_chk" CHECK ("user_low_id" < "user_high_id"),
  CONSTRAINT "friendships_pair_uniq" UNIQUE ("user_low_id", "user_high_id")
);
--> statement-breakpoint

CREATE INDEX "friendships_user_low_idx" ON "app"."friendships" ("user_low_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "friendships_user_high_idx" ON "app"."friendships" ("user_high_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."featured_friends" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "friend_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "featured_friends_pk" PRIMARY KEY ("user_id", "friend_user_id"),
  CONSTRAINT "featured_friends_user_pos_uniq" UNIQUE ("user_id", "position"),
  CONSTRAINT "featured_friends_no_self_chk" CHECK ("user_id" <> "friend_user_id"),
  CONSTRAINT "featured_friends_pos_chk" CHECK ("position" BETWEEN 1 AND 8)
);
--> statement-breakpoint

CREATE TABLE "app"."favorites" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "target_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "favorites_pk" PRIMARY KEY ("user_id", "target_user_id"),
  CONSTRAINT "favorites_no_self_chk" CHECK ("user_id" <> "target_user_id")
);
--> statement-breakpoint

CREATE INDEX "favorites_user_created_idx" ON "app"."favorites" ("user_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."user_blocks" (
  "blocker_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "blocked_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "reason_note" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "user_blocks_pk" PRIMARY KEY ("blocker_user_id", "blocked_user_id"),
  CONSTRAINT "user_blocks_no_self_chk" CHECK ("blocker_user_id" <> "blocked_user_id"),
  CONSTRAINT "user_blocks_reason_len_chk" CHECK ("reason_note" IS NULL OR char_length("reason_note") <= 250)
);
--> statement-breakpoint

CREATE INDEX "user_blocks_blocked_idx" ON "app"."user_blocks" ("blocked_user_id");
--> statement-breakpoint
CREATE INDEX "users_display_name_lower_idx" ON "app"."users" (lower("display_name"));
