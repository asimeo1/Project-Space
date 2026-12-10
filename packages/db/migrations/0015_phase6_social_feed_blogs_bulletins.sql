-- Phase 6: Social Feed, Posts, Unified Comments/Replies, Reactions, Hashtags,
-- Blogs Ecosystem (41 categories, Quality Engine, Ranking Engine, Subscriptions, Kudos, Fraud, Featured),
-- Bulletins & Notifications.
-- Local/CI forward migration ONLY — NEVER executed against hosted Supabase without explicit owner authorization.

ALTER TABLE "app"."media_objects"
  ADD COLUMN IF NOT EXISTS "asset_purpose" text NOT NULL DEFAULT 'general';
--> statement-breakpoint
ALTER TABLE "app"."media_objects"
  DROP CONSTRAINT IF EXISTS "media_objects_asset_purpose_chk";
--> statement-breakpoint
ALTER TABLE "app"."media_objects"
  ADD CONSTRAINT "media_objects_asset_purpose_chk" CHECK (
    "asset_purpose" IN (
      'general',
      'profile_avatar',
      'profile_banner',
      'studio_asset',
      'post_image',
      'blog_cover',
      'blog_inline',
      'bulletin_image'
    )
  );
--> statement-breakpoint
ALTER TABLE "app"."moderation_items"
  DROP CONSTRAINT IF EXISTS "moderation_items_content_type_chk";
--> statement-breakpoint
ALTER TABLE "app"."moderation_items"
  ADD CONSTRAINT "moderation_items_content_type_chk" CHECK (
    "content_type" IN (
      'username',
      'display_name',
      'profile_bio',
      'profile_interests',
      'profile_custom_section',
      'profile_layout_html_css',
      'community_layout_submission',
      'creative_asset_upload',
      'post',
      'comment',
      'blog_comment',
      'bulletin_reply',
      'private_message',
      'group_message',
      'blog',
      'bulletin',
      'forum_topic',
      'forum_reply',
      'group_description',
      'image_upload',
      'caption',
      'hashtag',
      'other_ugc'
    )
  );
--> statement-breakpoint

-- ==================== 1. POSTS & FEED ====================
CREATE TABLE "app"."posts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "visibility" text NOT NULL DEFAULT 'friends_only',
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "body_text" text NOT NULL DEFAULT '',
  "mood_text" text,
  "comments_enabled" boolean NOT NULL DEFAULT true,
  "reactions_count" integer NOT NULL DEFAULT 0,
  "comments_count" integer NOT NULL DEFAULT 0,
  "search_tsv" tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("body_text", '') || ' ' || coalesce("mood_text", ''))
  ) STORED,
  "published_at" timestamp with time zone,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "posts_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only', 'private')),
  CONSTRAINT "posts_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'rejected', 'quarantined', 'removed', 'deleted')),
  CONSTRAINT "posts_counts_nonneg_chk" CHECK ("reactions_count" >= 0 AND "comments_count" >= 0 AND "published_revision_number" >= 0 AND "latest_revision_number" >= 0)
);
--> statement-breakpoint
CREATE INDEX "posts_author_created_idx" ON "app"."posts" USING btree ("author_user_id", "created_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX "posts_discovery_idx" ON "app"."posts" USING btree ("status", "visibility", "created_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX "posts_search_tsv_gin_idx" ON "app"."posts" USING gin ("search_tsv");
--> statement-breakpoint

CREATE TABLE "app"."post_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "post_id" uuid NOT NULL REFERENCES "app"."posts"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "revision_number" integer NOT NULL,
  "body_text" text NOT NULL,
  "mood_text" text,
  "visibility" text NOT NULL,
  "hashtags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "post_revisions_post_rev_uniq" UNIQUE("post_id", "revision_number"),
  CONSTRAINT "post_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "post_revisions_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only', 'private')),
  CONSTRAINT "post_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined')),
  CONSTRAINT "post_revisions_hashtags_arr_chk" CHECK (jsonb_typeof("hashtags_json") = 'array'),
  CONSTRAINT "post_revisions_media_arr_chk" CHECK (jsonb_typeof("media_ids_json") = 'array')
);
--> statement-breakpoint
CREATE INDEX "post_revisions_mod_item_idx" ON "app"."post_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."post_drafts" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "body_text" text NOT NULL DEFAULT '',
  "mood_text" text,
  "visibility" text NOT NULL DEFAULT 'friends_only',
  "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "draft_version" integer NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "post_drafts_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only', 'private')),
  CONSTRAINT "post_drafts_media_arr_chk" CHECK (jsonb_typeof("media_ids_json") = 'array'),
  CONSTRAINT "post_drafts_version_pos_chk" CHECK ("draft_version" >= 1)
);
--> statement-breakpoint

CREATE TABLE "app"."post_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "post_id" uuid NOT NULL REFERENCES "app"."posts"("id") ON DELETE cascade,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE cascade,
  "alt_text" text NOT NULL DEFAULT '',
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "post_media_post_media_uniq" UNIQUE("post_id", "media_object_id"),
  CONSTRAINT "post_media_sort_chk" CHECK ("sort_order" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE INDEX "post_media_object_idx" ON "app"."post_media" USING btree ("media_object_id");
--> statement-breakpoint

CREATE TABLE "app"."saved_posts" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "post_id" uuid NOT NULL REFERENCES "app"."posts"("id") ON DELETE cascade,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "post_id")
);
--> statement-breakpoint
CREATE INDEX "saved_posts_user_created_idx" ON "app"."saved_posts" USING btree ("user_id", "created_at" DESC);
--> statement-breakpoint

-- ==================== 2. UNIFIED COMMENTS, REPLIES & REACTIONS ====================
CREATE TABLE "app"."content_comments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid NOT NULL,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "parent_comment_id" uuid REFERENCES "app"."content_comments"("id") ON DELETE cascade,
  "root_comment_id" uuid REFERENCES "app"."content_comments"("id") ON DELETE cascade,
  "depth" smallint NOT NULL DEFAULT 0,
  "body_text" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "reactions_count" integer NOT NULL DEFAULT 0,
  "replies_count" integer NOT NULL DEFAULT 0,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "content_comments_target_type_chk" CHECK ("target_type" IN ('post', 'blog_entry', 'bulletin', 'community_layout')),
  CONSTRAINT "content_comments_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'rejected', 'quarantined', 'removed', 'deleted', 'hidden_by_author')),
  CONSTRAINT "content_comments_depth_chk" CHECK (
    ("depth" = 0 AND "parent_comment_id" IS NULL AND "root_comment_id" IS NULL)
    OR ("depth" = 1 AND "parent_comment_id" IS NOT NULL AND "root_comment_id" IS NOT NULL)
  ),
  CONSTRAINT "content_comments_counts_nonneg_chk" CHECK ("reactions_count" >= 0 AND "replies_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX "content_comments_target_idx" ON "app"."content_comments" USING btree ("target_type", "target_id", "created_at" ASC, "id" ASC);
--> statement-breakpoint
CREATE INDEX "content_comments_root_idx" ON "app"."content_comments" USING btree ("root_comment_id", "created_at" ASC);
--> statement-breakpoint
CREATE INDEX "content_comments_author_idx" ON "app"."content_comments" USING btree ("author_user_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."content_comment_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "comment_id" uuid NOT NULL REFERENCES "app"."content_comments"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "revision_number" integer NOT NULL,
  "body_text" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "content_comment_revisions_uniq" UNIQUE("comment_id", "revision_number"),
  CONSTRAINT "content_comment_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "content_comment_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined'))
);
--> statement-breakpoint
CREATE INDEX "content_comment_revisions_mod_item_idx" ON "app"."content_comment_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."content_reactions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "target_type" text NOT NULL,
  "target_id" uuid NOT NULL,
  "reaction_type" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "content_reactions_user_target_uniq" UNIQUE("user_id", "target_type", "target_id"),
  CONSTRAINT "content_reactions_target_type_chk" CHECK ("target_type" IN ('post', 'comment')),
  CONSTRAINT "content_reactions_type_chk" CHECK ("reaction_type" IN ('like', 'cool', 'vibe', 'rad'))
);
--> statement-breakpoint
CREATE INDEX "content_reactions_target_idx" ON "app"."content_reactions" USING btree ("target_type", "target_id");
--> statement-breakpoint

-- ==================== 3. HASHTAGS ====================
CREATE TABLE "app"."hashtags" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "normalized_tag" text NOT NULL UNIQUE,
  "display_tag" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "restricted_reason" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "hashtags_status_chk" CHECK ("status" IN ('active', 'restricted', 'blocked')),
  CONSTRAINT "hashtags_len_chk" CHECK (char_length("normalized_tag") BETWEEN 2 AND 32)
);
--> statement-breakpoint

CREATE TABLE "app"."content_hashtags" (
  "hashtag_id" uuid NOT NULL REFERENCES "app"."hashtags"("id") ON DELETE cascade,
  "target_type" text NOT NULL,
  "target_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("hashtag_id", "target_type", "target_id"),
  CONSTRAINT "content_hashtags_target_type_chk" CHECK ("target_type" IN ('post', 'blog_entry'))
);
--> statement-breakpoint
CREATE INDEX "content_hashtags_target_idx" ON "app"."content_hashtags" USING btree ("target_type", "target_id");
--> statement-breakpoint

-- ==================== 4. BLOGS ECOSYSTEM ====================
CREATE TABLE "app"."blog_categories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "group_key" text NOT NULL,
  "group_label" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "quality_profile_key" text NOT NULL DEFAULT 'discussion',
  "is_staff_only" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_categories_group_chk" CHECK ("group_key" IN ('arts_creativity', 'personal_social', 'technology_internet', 'lifestyle', 'education_discussion', 'platform_community')),
  CONSTRAINT "blog_categories_profile_chk" CHECK ("quality_profile_key" IN ('creative_short_form', 'personal_journal', 'technical_guide', 'discussion', 'lifestyle', 'announcement'))
);
--> statement-breakpoint
CREATE INDEX "blog_categories_group_sort_idx" ON "app"."blog_categories" USING btree ("group_key", "sort_order");
--> statement-breakpoint

CREATE TABLE "app"."blogs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "category_id" uuid NOT NULL REFERENCES "app"."blog_categories"("id") ON DELETE restrict,
  "title" text NOT NULL,
  "excerpt" text NOT NULL DEFAULT '',
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "content_sha256" text NOT NULL DEFAULT '',
  "simhash64" text NOT NULL DEFAULT '',
  "mood_text" text,
  "cover_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE set null,
  "visibility" text NOT NULL DEFAULT 'friends_only',
  "comment_policy" text NOT NULL DEFAULT 'everyone',
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "quality_state" text NOT NULL DEFAULT 'pending',
  "is_official" boolean NOT NULL DEFAULT false,
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "estimated_read_minutes" integer NOT NULL DEFAULT 1,
  "kudos_count" integer NOT NULL DEFAULT 0,
  "comments_count" integer NOT NULL DEFAULT 0,
  "saves_count" integer NOT NULL DEFAULT 0,
  "quality_score" double precision NOT NULL DEFAULT 0,
  "scheduled_publish_at" timestamp with time zone,
  "schedule_status" text NOT NULL DEFAULT 'none',
  "published_at" timestamp with time zone,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "search_tsv" tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("plain_text", ''))
  ) STORED,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blogs_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only', 'private')),
  CONSTRAINT "blogs_comment_policy_chk" CHECK ("comment_policy" IN ('everyone', 'friends_only', 'off')),
  CONSTRAINT "blogs_status_chk" CHECK ("status" IN ('draft', 'scheduled', 'pending_moderation', 'published', 'rejected', 'quarantined', 'removed', 'deleted')),
  CONSTRAINT "blogs_quality_state_chk" CHECK ("quality_state" IN ('pending', 'approved_discoverable', 'approved_limited_promotion', 'pending_quality_review', 'rejected_spam', 'quarantined_safety', 'removed', 'quality_unavailable_pending')),
  CONSTRAINT "blogs_schedule_status_chk" CHECK ("schedule_status" IN ('none', 'scheduled', 'published', 'cancelled', 'schedule_blocked_enforcement')),
  CONSTRAINT "blogs_counts_nonneg_chk" CHECK ("kudos_count" >= 0 AND "comments_count" >= 0 AND "saves_count" >= 0 AND "estimated_read_minutes" >= 1)
);
--> statement-breakpoint
CREATE INDEX "blogs_author_created_idx" ON "app"."blogs" USING btree ("author_user_id", "created_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX "blogs_discovery_idx" ON "app"."blogs" USING btree ("status", "quality_state", "visibility", "published_at" DESC);
--> statement-breakpoint
CREATE INDEX "blogs_category_pub_idx" ON "app"."blogs" USING btree ("category_id", "published_at" DESC);
--> statement-breakpoint
CREATE INDEX "blogs_scheduled_due_idx" ON "app"."blogs" USING btree ("scheduled_publish_at") WHERE "status" = 'scheduled';
--> statement-breakpoint
CREATE INDEX "blogs_content_sha256_idx" ON "app"."blogs" USING btree ("content_sha256");
--> statement-breakpoint
CREATE INDEX "blogs_search_tsv_gin_idx" ON "app"."blogs" USING gin ("search_tsv");
--> statement-breakpoint

CREATE TABLE "app"."blog_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "revision_number" integer NOT NULL,
  "title" text NOT NULL,
  "category_id" uuid NOT NULL REFERENCES "app"."blog_categories"("id") ON DELETE restrict,
  "raw_html" text NOT NULL,
  "sanitized_html" text NOT NULL,
  "plain_text" text NOT NULL,
  "excerpt" text NOT NULL DEFAULT '',
  "content_sha256" text NOT NULL,
  "simhash64" text NOT NULL DEFAULT '',
  "mood_text" text,
  "cover_media_id" uuid,
  "visibility" text NOT NULL,
  "comment_policy" text NOT NULL,
  "hashtags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "inline_media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "change_summary" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_revisions_blog_rev_uniq" UNIQUE("blog_id", "revision_number"),
  CONSTRAINT "blog_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "blog_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined', 'scheduled')),
  CONSTRAINT "blog_revisions_hashtags_arr_chk" CHECK (jsonb_typeof("hashtags_json") = 'array'),
  CONSTRAINT "blog_revisions_tags_arr_chk" CHECK (jsonb_typeof("tags_json") = 'array'),
  CONSTRAINT "blog_revisions_media_arr_chk" CHECK (jsonb_typeof("inline_media_ids_json") = 'array')
);
--> statement-breakpoint
CREATE INDEX "blog_revisions_mod_item_idx" ON "app"."blog_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."blog_drafts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "blog_id" uuid REFERENCES "app"."blogs"("id") ON DELETE set null,
  "title" text NOT NULL DEFAULT '',
  "category_id" uuid REFERENCES "app"."blog_categories"("id") ON DELETE set null,
  "body_html" text NOT NULL DEFAULT '',
  "mood_text" text,
  "cover_media_id" uuid,
  "visibility" text NOT NULL DEFAULT 'friends_only',
  "comment_policy" text NOT NULL DEFAULT 'everyone',
  "hashtags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "inline_media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "draft_version" integer NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_drafts_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only', 'private')),
  CONSTRAINT "blog_drafts_comment_policy_chk" CHECK ("comment_policy" IN ('everyone', 'friends_only', 'off')),
  CONSTRAINT "blog_drafts_version_pos_chk" CHECK ("draft_version" >= 1)
);
--> statement-breakpoint
CREATE INDEX "blog_drafts_author_updated_idx" ON "app"."blog_drafts" USING btree ("author_user_id", "updated_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."blog_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE cascade,
  "role" text NOT NULL DEFAULT 'inline',
  "alt_text" text NOT NULL DEFAULT '',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_media_uniq" UNIQUE("blog_id", "media_object_id", "role"),
  CONSTRAINT "blog_media_role_chk" CHECK ("role" IN ('cover', 'inline'))
);
--> statement-breakpoint
CREATE INDEX "blog_media_object_idx" ON "app"."blog_media" USING btree ("media_object_id");
--> statement-breakpoint

CREATE TABLE "app"."blog_subscriptions" (
  "subscriber_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("subscriber_user_id", "author_user_id"),
  CONSTRAINT "blog_subscriptions_no_self_chk" CHECK ("subscriber_user_id" <> "author_user_id")
);
--> statement-breakpoint
CREATE INDEX "blog_subscriptions_author_idx" ON "app"."blog_subscriptions" USING btree ("author_user_id");
--> statement-breakpoint

CREATE TABLE "app"."blog_kudos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "fraud_discounted" boolean NOT NULL DEFAULT false,
  "fraud_reason" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_kudos_user_blog_uniq" UNIQUE("user_id", "blog_id"),
  CONSTRAINT "blog_kudos_no_self_chk" CHECK ("user_id" <> "author_user_id")
);
--> statement-breakpoint
CREATE INDEX "blog_kudos_blog_created_idx" ON "app"."blog_kudos" USING btree ("blog_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."saved_blogs" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "blog_id")
);
--> statement-breakpoint
CREATE INDEX "saved_blogs_user_created_idx" ON "app"."saved_blogs" USING btree ("user_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."blog_quality_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version" integer NOT NULL UNIQUE,
  "is_active" boolean NOT NULL DEFAULT false,
  "weight_substance" integer NOT NULL,
  "weight_coherence" integer NOT NULL,
  "weight_originality" integer NOT NULL,
  "weight_category_relevance" integer NOT NULL,
  "weight_title_consistency" integer NOT NULL,
  "weight_reader_value" integer NOT NULL,
  "weight_spam_free" integer NOT NULL,
  "discoverable_min_score" integer NOT NULL DEFAULT 60,
  "limited_min_score" integer NOT NULL DEFAULT 35,
  "review_confidence_min" double precision NOT NULL DEFAULT 0.55,
  "burst_limit_per_hour" integer NOT NULL DEFAULT 8,
  "notes" text NOT NULL DEFAULT '',
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "activated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "activated_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_quality_configs_sum_100_chk" CHECK (
    "weight_substance" >= 0 AND "weight_coherence" >= 0 AND "weight_originality" >= 0
    AND "weight_category_relevance" >= 0 AND "weight_title_consistency" >= 0
    AND "weight_reader_value" >= 0 AND "weight_spam_free" >= 0
    AND (
      "weight_substance" + "weight_coherence" + "weight_originality"
      + "weight_category_relevance" + "weight_title_consistency"
      + "weight_reader_value" + "weight_spam_free"
    ) = 100
  ),
  CONSTRAINT "blog_quality_configs_thresholds_chk" CHECK (
    "limited_min_score" BETWEEN 0 AND 100
    AND "discoverable_min_score" BETWEEN "limited_min_score" AND 100
    AND "review_confidence_min" >= 0 AND "review_confidence_min" <= 1
  )
);
--> statement-breakpoint

CREATE TABLE "app"."blog_quality_assessments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "blog_revision_id" uuid NOT NULL REFERENCES "app"."blog_revisions"("id") ON DELETE cascade,
  "config_version" integer NOT NULL,
  "provider_name" text NOT NULL,
  "provider_version" text NOT NULL,
  "category_profile" text NOT NULL,
  "deterministic_flags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "scores_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "weighted_score" double precision NOT NULL,
  "confidence" double precision NOT NULL,
  "recommended_outcome" text NOT NULL,
  "final_outcome" text NOT NULL,
  "reason_codes_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "prompt_injection_suspected" boolean NOT NULL DEFAULT false,
  "provider_unavailable" boolean NOT NULL DEFAULT false,
  "reviewer_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "reviewer_notes" text,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_quality_assessments_rev_cfg_uniq" UNIQUE("blog_revision_id", "config_version"),
  CONSTRAINT "blog_quality_assessments_score_chk" CHECK ("weighted_score" >= 0 AND "weighted_score" <= 100 AND "confidence" >= 0 AND "confidence" <= 1),
  CONSTRAINT "blog_quality_assessments_flags_arr_chk" CHECK (jsonb_typeof("deterministic_flags_json") = 'array'),
  CONSTRAINT "blog_quality_assessments_scores_obj_chk" CHECK (jsonb_typeof("scores_json") = 'object'),
  CONSTRAINT "blog_quality_assessments_reasons_arr_chk" CHECK (jsonb_typeof("reason_codes_json") = 'array')
);
--> statement-breakpoint
CREATE INDEX "blog_quality_assessments_blog_idx" ON "app"."blog_quality_assessments" USING btree ("blog_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."blog_ranking_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version" integer NOT NULL UNIQUE,
  "is_active" boolean NOT NULL DEFAULT false,
  "weight_quality" integer NOT NULL,
  "weight_engagement" integer NOT NULL,
  "weight_reading" integer NOT NULL,
  "weight_recency" integer NOT NULL,
  "weight_author_reliability" integer NOT NULL,
  "weight_new_author_discovery" integer NOT NULL,
  "notes" text NOT NULL DEFAULT '',
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "activated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "activated_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_ranking_configs_sum_100_chk" CHECK (
    "weight_quality" >= 0 AND "weight_engagement" >= 0 AND "weight_reading" >= 0
    AND "weight_recency" >= 0 AND "weight_author_reliability" >= 0 AND "weight_new_author_discovery" >= 0
    AND (
      "weight_quality" + "weight_engagement" + "weight_reading"
      + "weight_recency" + "weight_author_reliability" + "weight_new_author_discovery"
    ) = 100
  )
);
--> statement-breakpoint

CREATE TABLE "app"."blog_ranking_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "timeframe" text NOT NULL,
  "category_id" uuid REFERENCES "app"."blog_categories"("id") ON DELETE cascade,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "rank_position" integer NOT NULL,
  "score" double precision NOT NULL,
  "signal_breakdown_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "config_version" integer NOT NULL,
  "computed_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_ranking_snapshots_tf_chk" CHECK ("timeframe" IN ('today', 'week', 'month', 'all', 'rising')),
  CONSTRAINT "blog_ranking_snapshots_pos_chk" CHECK ("rank_position" >= 1)
);
--> statement-breakpoint
CREATE INDEX "blog_ranking_snapshots_lookup_idx" ON "app"."blog_ranking_snapshots" USING btree ("timeframe", "category_id", "rank_position" ASC);
--> statement-breakpoint
CREATE INDEX "blog_ranking_snapshots_blog_idx" ON "app"."blog_ranking_snapshots" USING btree ("blog_id");
--> statement-breakpoint

CREATE TABLE "app"."blog_reading_aggregates" (
  "blog_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "total_views" integer NOT NULL DEFAULT 0,
  "bucket_25_count" integer NOT NULL DEFAULT 0,
  "bucket_50_count" integer NOT NULL DEFAULT 0,
  "bucket_75_count" integer NOT NULL DEFAULT 0,
  "bucket_100_count" integer NOT NULL DEFAULT 0,
  "avg_completion_ratio" double precision NOT NULL DEFAULT 0,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_reading_aggregates_nonneg_chk" CHECK (
    "total_views" >= 0 AND "bucket_25_count" >= 0 AND "bucket_50_count" >= 0
    AND "bucket_75_count" >= 0 AND "bucket_100_count" >= 0
    AND "avg_completion_ratio" >= 0 AND "avg_completion_ratio" <= 1
  )
);
--> statement-breakpoint

CREATE TABLE "app"."blog_engagement_fraud_signals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "subject_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "signal_type" text NOT NULL,
  "severity" text NOT NULL DEFAULT 'moderate',
  "status" text NOT NULL DEFAULT 'open',
  "details_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "discounted_count" integer NOT NULL DEFAULT 0,
  "reviewed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "reviewer_notes" text,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "blog_fraud_signal_type_chk" CHECK ("signal_type" IN ('reciprocal_ring', 'burst_velocity', 'repost_recency_gaming', 'zero_read_kudos_burst')),
  CONSTRAINT "blog_fraud_severity_chk" CHECK ("severity" IN ('low', 'moderate', 'high')),
  CONSTRAINT "blog_fraud_status_chk" CHECK ("status" IN ('open', 'discounted', 'dismissed', 'reversed'))
);
--> statement-breakpoint
CREATE INDEX "blog_fraud_signals_status_idx" ON "app"."blog_engagement_fraud_signals" USING btree ("status", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "blog_fraud_signals_blog_idx" ON "app"."blog_engagement_fraud_signals" USING btree ("blog_id");
--> statement-breakpoint

CREATE TABLE "app"."blog_featured_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "blog_id" uuid NOT NULL REFERENCES "app"."blogs"("id") ON DELETE cascade,
  "editorial_label" text NOT NULL DEFAULT 'Editorial Pick',
  "editorial_note" text NOT NULL DEFAULT '',
  "starts_at" timestamp with time zone NOT NULL DEFAULT now(),
  "ends_at" timestamp with time zone,
  "is_active" boolean NOT NULL DEFAULT true,
  "featured_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "blog_featured_active_idx" ON "app"."blog_featured_entries" USING btree ("is_active", "starts_at", "ends_at");
--> statement-breakpoint

CREATE TABLE "app"."user_blog_preferences" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "personalization_enabled" boolean NOT NULL DEFAULT true,
  "preferred_category_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "muted_category_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "user_blog_prefs_pref_arr_chk" CHECK (jsonb_typeof("preferred_category_ids_json") = 'array'),
  CONSTRAINT "user_blog_prefs_muted_arr_chk" CHECK (jsonb_typeof("muted_category_ids_json") = 'array')
);
--> statement-breakpoint

-- ==================== 5. BULLETINS ====================
CREATE TABLE "app"."bulletins" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "subject" text NOT NULL,
  "body_text" text NOT NULL,
  "visibility" text NOT NULL DEFAULT 'friends_only',
  "replies_enabled" boolean NOT NULL DEFAULT true,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "replies_count" integer NOT NULL DEFAULT 0,
  "expires_at" timestamp with time zone,
  "published_at" timestamp with time zone,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "bulletins_visibility_chk" CHECK ("visibility" IN ('public', 'friends_only')),
  CONSTRAINT "bulletins_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'expired', 'rejected', 'quarantined', 'removed', 'deleted')),
  CONSTRAINT "bulletins_counts_nonneg_chk" CHECK ("replies_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX "bulletins_author_created_idx" ON "app"."bulletins" USING btree ("author_user_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "bulletins_active_idx" ON "app"."bulletins" USING btree ("status", "visibility", "expires_at", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."bulletin_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "bulletin_id" uuid NOT NULL REFERENCES "app"."bulletins"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "revision_number" integer NOT NULL,
  "subject" text NOT NULL,
  "body_text" text NOT NULL,
  "visibility" text NOT NULL,
  "media_id" uuid,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "bulletin_revisions_uniq" UNIQUE("bulletin_id", "revision_number"),
  CONSTRAINT "bulletin_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "bulletin_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined'))
);
--> statement-breakpoint
CREATE INDEX "bulletin_revisions_mod_item_idx" ON "app"."bulletin_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."bulletin_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "bulletin_id" uuid NOT NULL REFERENCES "app"."bulletins"("id") ON DELETE cascade,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE cascade,
  "alt_text" text NOT NULL DEFAULT '',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "bulletin_media_uniq" UNIQUE("bulletin_id", "media_object_id")
);
--> statement-breakpoint
CREATE INDEX "bulletin_media_object_idx" ON "app"."bulletin_media" USING btree ("media_object_id");
--> statement-breakpoint

CREATE TABLE "app"."bulletin_reads" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "last_read_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

-- ==================== 6. NOTIFICATIONS ====================
CREATE TABLE "app"."notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "recipient_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "actor_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "event_type" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid NOT NULL,
  "group_key" text NOT NULL,
  "safe_summary" text NOT NULL,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "notifications_recip_group_uniq" UNIQUE("recipient_user_id", "group_key"),
  CONSTRAINT "notifications_event_type_chk" CHECK (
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
      'scheduled_publish_outcome'
    )
  ),
  CONSTRAINT "notifications_target_type_chk" CHECK (
    "target_type" IN ('post', 'comment', 'blog_entry', 'bulletin', 'user', 'moderation_item')
  ),
  CONSTRAINT "notifications_meta_obj_chk" CHECK (jsonb_typeof("metadata_json") = 'object')
);
--> statement-breakpoint
CREATE INDEX "notifications_recip_unread_idx" ON "app"."notifications" USING btree ("recipient_user_id", "read_at", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."notification_preferences" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "in_app_comments" boolean NOT NULL DEFAULT true,
  "in_app_reactions" boolean NOT NULL DEFAULT true,
  "in_app_blogs" boolean NOT NULL DEFAULT true,
  "in_app_bulletins" boolean NOT NULL DEFAULT true,
  "in_app_moderation" boolean NOT NULL DEFAULT true,
  "email_comments" boolean NOT NULL DEFAULT false,
  "email_blogs" boolean NOT NULL DEFAULT false,
  "email_moderation" boolean NOT NULL DEFAULT true,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
