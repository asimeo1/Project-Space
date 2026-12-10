-- Phase 6 Security & Functional Closure Hardening
-- Forward-only local/CI migration. Preserves migrations 0000-0015 verbatim.
-- Operates strictly inside dedicated schema `app`. NEVER execute against hosted Supabase.

-- 1. Preserve multiple bulletin attachments across moderation promotion (M-1)
ALTER TABLE "app"."bulletin_revisions"
  ADD COLUMN IF NOT EXISTS "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
UPDATE "app"."bulletin_revisions"
  SET "media_ids_json" = jsonb_build_array("media_id"::text)
  WHERE "media_id" IS NOT NULL AND jsonb_array_length("media_ids_json") = 0;
--> statement-breakpoint

-- 2. Persist muted author IDs for privacy-conscious blog personalization (M-9)
ALTER TABLE "app"."user_blog_preferences"
  ADD COLUMN IF NOT EXISTS "muted_author_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint

-- 3. Public-eligibility flag on content_hashtags so private/friends-only/minor tags never leak publicly (H-4)
ALTER TABLE "app"."content_hashtags"
  ADD COLUMN IF NOT EXISTS "is_public_eligible" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_hashtags_public_idx"
  ON "app"."content_hashtags" ("hashtag_id", "is_public_eligible", "target_type");
--> statement-breakpoint

-- 4. Privacy-safe daily HMAC bucket deduplication for blog reading signals (H-9)
CREATE TABLE IF NOT EXISTS "app"."blog_reading_signal_dedupes" (
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE CASCADE,
  "viewer_bucket_hash" text NOT NULL,
  "bucket_date" date NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "blog_reading_signal_dedupes_pk" PRIMARY KEY ("blog_id", "viewer_bucket_hash", "bucket_date"),
  CONSTRAINT "blog_reading_signal_dedupes_hash_chk" CHECK ("viewer_bucket_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "blog_reading_signal_dedupes_date_idx"
  ON "app"."blog_reading_signal_dedupes" ("bucket_date");
--> statement-breakpoint

-- 5. Kudos toggle-churn tracking for repeated reaction toggling / engagement fraud detection (Part A #3)
CREATE TABLE IF NOT EXISTS "app"."blog_kudos_toggle_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE CASCADE,
  "action" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "blog_kudos_toggle_events_action_chk" CHECK ("action" IN ('add', 'remove'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "blog_kudos_toggle_user_blog_idx"
  ON "app"."blog_kudos_toggle_events" ("user_id", "blog_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "blog_kudos_toggle_created_idx"
  ON "app"."blog_kudos_toggle_events" ("created_at" DESC);
