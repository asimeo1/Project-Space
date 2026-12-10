-- Phase 7: Advanced Classic Internet Forums (23 tables, PG 16 & 17 compatible).
-- Local/CI forward migration ONLY — NEVER executed against hosted Supabase without explicit owner authorization.

-- ==================== 1. EXTEND EXISTING PHASE 2 & PHASE 6 CHECK CONSTRAINTS ====================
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
      'bulletin_image',
      'forum_attachment',
      'forum_signature_image'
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
      'forum_signature',
      'forum_poll',
      'group_description',
      'image_upload',
      'caption',
      'hashtag',
      'other_ugc'
    )
  );
--> statement-breakpoint

ALTER TABLE "app"."content_reactions"
  DROP CONSTRAINT IF EXISTS "content_reactions_target_type_chk";
--> statement-breakpoint
ALTER TABLE "app"."content_reactions"
  ADD CONSTRAINT "content_reactions_target_type_chk" CHECK (
    "target_type" IN ('post', 'comment', 'forum_topic', 'forum_reply')
  );
--> statement-breakpoint

ALTER TABLE "app"."notifications"
  DROP CONSTRAINT IF EXISTS "notifications_event_type_chk";
--> statement-breakpoint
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
      'forum_mention'
    )
  );
--> statement-breakpoint

ALTER TABLE "app"."notifications"
  DROP CONSTRAINT IF EXISTS "notifications_target_type_chk";
--> statement-breakpoint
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
      'forum_signature'
    )
  );
--> statement-breakpoint

ALTER TABLE "app"."notification_preferences"
  ADD COLUMN IF NOT EXISTS "in_app_forums" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "email_forums" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "hide_forum_signatures" boolean NOT NULL DEFAULT false;
--> statement-breakpoint

-- ==================== 2. FORUM CATEGORY GROUPS, FORUMS & EMOTICONS ====================
CREATE TABLE "app"."forum_category_groups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "group_key" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_archived" boolean NOT NULL DEFAULT false,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_category_groups_sort_chk" CHECK ("sort_order" >= 0)
);
--> statement-breakpoint

CREATE TABLE "app"."forums" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "group_id" uuid NOT NULL REFERENCES "app"."forum_category_groups"("id") ON DELETE restrict,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "icon_key" text NOT NULL DEFAULT 'folder_blue',
  "sort_order" integer NOT NULL DEFAULT 0,
  "visibility" text NOT NULL DEFAULT 'public',
  "posting_policy" text NOT NULL DEFAULT 'members',
  "is_read_only" boolean NOT NULL DEFAULT false,
  "is_staff_only_topics" boolean NOT NULL DEFAULT false,
  "is_archived" boolean NOT NULL DEFAULT false,
  "subject_neutral_moderation" boolean NOT NULL DEFAULT false,
  "safety_notice" text,
  "topics_count" integer NOT NULL DEFAULT 0,
  "replies_count" integer NOT NULL DEFAULT 0,
  "last_topic_id" uuid,
  "last_reply_id" uuid,
  "last_activity_at" timestamp with time zone,
  "last_activity_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forums_slug_fmt_chk" CHECK ("slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  CONSTRAINT "forums_visibility_chk" CHECK ("visibility" IN ('public', 'members_only', 'staff_only')),
  CONSTRAINT "forums_posting_policy_chk" CHECK ("posting_policy" IN ('members', 'staff_only_topics', 'staff_only_all', 'read_only')),
  CONSTRAINT "forums_counts_nonneg_chk" CHECK ("topics_count" >= 0 AND "replies_count" >= 0 AND "sort_order" >= 0)
);
--> statement-breakpoint
CREATE INDEX "forums_group_sort_idx" ON "app"."forums" USING btree ("group_id", "sort_order" ASC, "name" ASC);
--> statement-breakpoint

CREATE TABLE "app"."forum_emoticons" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "emoticon_key" text NOT NULL UNIQUE,
  "shortcode" text NOT NULL UNIQUE,
  "label" text NOT NULL,
  "category" text NOT NULL,
  "svg_markup" text NOT NULL,
  "license" text NOT NULL DEFAULT 'CC0-1.0',
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_emoticons_key_chk" CHECK ("emoticon_key" ~ '^[a-z0-9_]{2,32}$'),
  CONSTRAINT "forum_emoticons_shortcode_chk" CHECK ("shortcode" ~ '^:[a-z0-9_]{2,32}:$'),
  CONSTRAINT "forum_emoticons_category_chk" CHECK (
    "category" IN (
      'expressions',
      'reactions',
      'celebrations',
      'sadness',
      'surprise',
      'confusion',
      'humour',
      'hearts',
      'retro_internet'
    )
  )
);
--> statement-breakpoint

-- ==================== 3. FORUM TOPICS, REVISIONS, MEDIA & POLLS ====================
CREATE TABLE "app"."forum_topics" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "forum_id" uuid NOT NULL REFERENCES "app"."forums"("id") ON DELETE restrict,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "title" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "is_pinned" boolean NOT NULL DEFAULT false,
  "is_global_announcement" boolean NOT NULL DEFAULT false,
  "is_locked" boolean NOT NULL DEFAULT false,
  "is_archived" boolean NOT NULL DEFAULT false,
  "op_redacted_by_author" boolean NOT NULL DEFAULT false,
  "legal_hold" boolean NOT NULL DEFAULT false,
  "locked_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "locked_reason" text,
  "locked_at" timestamp with time zone,
  "merged_into_topic_id" uuid REFERENCES "app"."forum_topics"("id") ON DELETE set null,
  "split_from_topic_id" uuid REFERENCES "app"."forum_topics"("id") ON DELETE set null,
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "edit_count" integer NOT NULL DEFAULT 0,
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "content_format" text NOT NULL DEFAULT 'rich_text',
  "content_sha256" text NOT NULL DEFAULT '',
  "replies_count" integer NOT NULL DEFAULT 0,
  "next_reply_number" integer NOT NULL DEFAULT 1,
  "views_count" integer NOT NULL DEFAULT 0,
  "reactions_count" integer NOT NULL DEFAULT 0,
  "has_poll" boolean NOT NULL DEFAULT false,
  "last_reply_id" uuid,
  "last_activity_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "last_activity_at" timestamp with time zone NOT NULL DEFAULT now(),
  "search_tsv" tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("plain_text", ''))
  ) STORED,
  "published_at" timestamp with time zone,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_topics_title_len_chk" CHECK (char_length("title") BETWEEN 3 AND 160),
  CONSTRAINT "forum_topics_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'rejected', 'quarantined', 'removed', 'deleted', 'merged')),
  CONSTRAINT "forum_topics_format_chk" CHECK ("content_format" IN ('rich_text', 'bbcode')),
  CONSTRAINT "forum_topics_counts_nonneg_chk" CHECK (
    "published_revision_number" >= 0
    AND "latest_revision_number" >= 0
    AND "edit_count" >= 0
    AND "replies_count" >= 0
    AND "next_reply_number" >= 1
    AND "views_count" >= 0
    AND "reactions_count" >= 0
  )
);
--> statement-breakpoint
CREATE INDEX "forum_topics_board_listing_idx" ON "app"."forum_topics" USING btree ("forum_id", "is_pinned" DESC, "last_activity_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX "forum_topics_global_announce_idx" ON "app"."forum_topics" USING btree ("is_global_announcement", "status", "last_activity_at" DESC);
--> statement-breakpoint
CREATE INDEX "forum_topics_author_idx" ON "app"."forum_topics" USING btree ("author_user_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "forum_topics_status_activity_idx" ON "app"."forum_topics" USING btree ("status", "last_activity_at" DESC);
--> statement-breakpoint
CREATE INDEX "forum_topics_search_tsv_gin_idx" ON "app"."forum_topics" USING gin ("search_tsv");
--> statement-breakpoint

CREATE TABLE "app"."forum_topic_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "topic_id" uuid NOT NULL REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "revision_number" integer NOT NULL,
  "title" text NOT NULL,
  "content_format" text NOT NULL DEFAULT 'rich_text',
  "raw_source" text NOT NULL DEFAULT '',
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "content_sha256" text NOT NULL DEFAULT '',
  "edit_reason" text,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_topic_revisions_uniq" UNIQUE("topic_id", "revision_number"),
  CONSTRAINT "forum_topic_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "forum_topic_revisions_format_chk" CHECK ("content_format" IN ('rich_text', 'bbcode')),
  CONSTRAINT "forum_topic_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined')),
  CONSTRAINT "forum_topic_revisions_media_arr_chk" CHECK (jsonb_typeof("media_ids_json") = 'array')
);
--> statement-breakpoint
CREATE INDEX "forum_topic_revisions_mod_item_idx" ON "app"."forum_topic_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_topic_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "topic_id" uuid NOT NULL REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE cascade,
  "sort_order" integer NOT NULL DEFAULT 0,
  "alt_text" text NOT NULL DEFAULT '',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_topic_media_uniq" UNIQUE("topic_id", "media_object_id"),
  CONSTRAINT "forum_topic_media_sort_chk" CHECK ("sort_order" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE INDEX "forum_topic_media_object_idx" ON "app"."forum_topic_media" USING btree ("media_object_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_polls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "topic_id" uuid NOT NULL UNIQUE REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "question" text NOT NULL,
  "allow_multiple" boolean NOT NULL DEFAULT false,
  "closes_at" timestamp with time zone,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "total_votes" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_polls_question_len_chk" CHECK (char_length("question") BETWEEN 3 AND 200),
  CONSTRAINT "forum_polls_status_chk" CHECK ("status" IN ('pending_moderation', 'active', 'closed', 'rejected', 'quarantined', 'removed')),
  CONSTRAINT "forum_polls_votes_nonneg_chk" CHECK ("total_votes" >= 0)
);
--> statement-breakpoint

CREATE TABLE "app"."forum_poll_options" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "poll_id" uuid NOT NULL REFERENCES "app"."forum_polls"("id") ON DELETE cascade,
  "option_index" integer NOT NULL,
  "label" text NOT NULL,
  "votes_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_poll_options_uniq" UNIQUE("poll_id", "option_index"),
  CONSTRAINT "forum_poll_options_idx_chk" CHECK ("option_index" BETWEEN 0 AND 9),
  CONSTRAINT "forum_poll_options_label_len_chk" CHECK (char_length("label") BETWEEN 1 AND 100),
  CONSTRAINT "forum_poll_options_votes_nonneg_chk" CHECK ("votes_count" >= 0)
);
--> statement-breakpoint

CREATE TABLE "app"."forum_poll_votes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "poll_id" uuid NOT NULL REFERENCES "app"."forum_polls"("id") ON DELETE cascade,
  "option_id" uuid NOT NULL REFERENCES "app"."forum_poll_options"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_poll_votes_uniq" UNIQUE("poll_id", "option_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX "forum_poll_votes_user_idx" ON "app"."forum_poll_votes" USING btree ("poll_id", "user_id");
--> statement-breakpoint

-- ==================== 4. FORUM REPLIES, REVISIONS, MEDIA & QUOTES ====================
CREATE TABLE "app"."forum_replies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "topic_id" uuid NOT NULL REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "reply_number" integer NOT NULL,
  "parent_reply_id" uuid REFERENCES "app"."forum_replies"("id") ON DELETE set null,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "legal_hold" boolean NOT NULL DEFAULT false,
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "edit_count" integer NOT NULL DEFAULT 0,
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "content_format" text NOT NULL DEFAULT 'rich_text',
  "content_sha256" text NOT NULL DEFAULT '',
  "reactions_count" integer NOT NULL DEFAULT 0,
  "search_tsv" tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("plain_text", ''))
  ) STORED,
  "published_at" timestamp with time zone,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_replies_topic_num_uniq" UNIQUE("topic_id", "reply_number"),
  CONSTRAINT "forum_replies_num_pos_chk" CHECK ("reply_number" >= 1),
  CONSTRAINT "forum_replies_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'rejected', 'quarantined', 'removed', 'deleted')),
  CONSTRAINT "forum_replies_format_chk" CHECK ("content_format" IN ('rich_text', 'bbcode')),
  CONSTRAINT "forum_replies_counts_nonneg_chk" CHECK (
    "published_revision_number" >= 0
    AND "latest_revision_number" >= 0
    AND "edit_count" >= 0
    AND "reactions_count" >= 0
  )
);
--> statement-breakpoint
CREATE INDEX "forum_replies_author_idx" ON "app"."forum_replies" USING btree ("author_user_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "forum_replies_status_idx" ON "app"."forum_replies" USING btree ("topic_id", "status", "reply_number" ASC);
--> statement-breakpoint
CREATE INDEX "forum_replies_search_tsv_gin_idx" ON "app"."forum_replies" USING gin ("search_tsv");
--> statement-breakpoint

CREATE TABLE "app"."forum_reply_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "reply_id" uuid NOT NULL REFERENCES "app"."forum_replies"("id") ON DELETE cascade,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "revision_number" integer NOT NULL,
  "content_format" text NOT NULL DEFAULT 'rich_text',
  "raw_source" text NOT NULL DEFAULT '',
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "content_sha256" text NOT NULL DEFAULT '',
  "edit_reason" text,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_reply_revisions_uniq" UNIQUE("reply_id", "revision_number"),
  CONSTRAINT "forum_reply_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "forum_reply_revisions_format_chk" CHECK ("content_format" IN ('rich_text', 'bbcode')),
  CONSTRAINT "forum_reply_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined')),
  CONSTRAINT "forum_reply_revisions_media_arr_chk" CHECK (jsonb_typeof("media_ids_json") = 'array')
);
--> statement-breakpoint
CREATE INDEX "forum_reply_revisions_mod_item_idx" ON "app"."forum_reply_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_reply_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "reply_id" uuid NOT NULL REFERENCES "app"."forum_replies"("id") ON DELETE cascade,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE cascade,
  "sort_order" integer NOT NULL DEFAULT 0,
  "alt_text" text NOT NULL DEFAULT '',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_reply_media_uniq" UNIQUE("reply_id", "media_object_id"),
  CONSTRAINT "forum_reply_media_sort_chk" CHECK ("sort_order" BETWEEN 0 AND 1)
);
--> statement-breakpoint
CREATE INDEX "forum_reply_media_object_idx" ON "app"."forum_reply_media" USING btree ("media_object_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_quote_references" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "quoting_reply_id" uuid NOT NULL REFERENCES "app"."forum_replies"("id") ON DELETE cascade,
  "quote_index" integer NOT NULL DEFAULT 0,
  "source_type" text NOT NULL,
  "source_topic_id" uuid REFERENCES "app"."forum_topics"("id") ON DELETE set null,
  "source_reply_id" uuid REFERENCES "app"."forum_replies"("id") ON DELETE set null,
  "source_author_user_id" uuid REFERENCES "app"."users"("id") ON DELETE set null,
  "excerpt_text" text NOT NULL DEFAULT '',
  "quote_depth" integer NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_quote_refs_uniq" UNIQUE("quoting_reply_id", "quote_index"),
  CONSTRAINT "forum_quote_refs_idx_chk" CHECK ("quote_index" BETWEEN 0 AND 2),
  CONSTRAINT "forum_quote_refs_source_type_chk" CHECK ("source_type" IN ('topic', 'reply')),
  CONSTRAINT "forum_quote_refs_depth_chk" CHECK ("quote_depth" BETWEEN 1 AND 2),
  CONSTRAINT "forum_quote_refs_excerpt_len_chk" CHECK (char_length("excerpt_text") <= 1000)
);
--> statement-breakpoint
CREATE INDEX "forum_quote_refs_source_reply_idx" ON "app"."forum_quote_references" USING btree ("source_reply_id");
--> statement-breakpoint
CREATE INDEX "forum_quote_refs_source_topic_idx" ON "app"."forum_quote_references" USING btree ("source_topic_id");
--> statement-breakpoint
CREATE INDEX "forum_quote_refs_quoting_idx" ON "app"."forum_quote_references" USING btree ("quoting_reply_id");
--> statement-breakpoint

-- ==================== 5. PRIVATE FORUM DRAFTS (ZERO WORKER GRANTS) ====================
CREATE TABLE "app"."forum_drafts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "draft_kind" text NOT NULL,
  "forum_id" uuid REFERENCES "app"."forums"("id") ON DELETE set null,
  "topic_id" uuid REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "title" text NOT NULL DEFAULT '',
  "content_format" text NOT NULL DEFAULT 'rich_text',
  "raw_source" text NOT NULL DEFAULT '',
  "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "poll_draft_json" jsonb,
  "draft_version" integer NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_drafts_kind_chk" CHECK ("draft_kind" IN ('topic', 'reply')),
  CONSTRAINT "forum_drafts_format_chk" CHECK ("content_format" IN ('rich_text', 'bbcode')),
  CONSTRAINT "forum_drafts_media_arr_chk" CHECK (jsonb_typeof("media_ids_json") = 'array'),
  CONSTRAINT "forum_drafts_version_pos_chk" CHECK ("draft_version" >= 1)
);
--> statement-breakpoint
CREATE INDEX "forum_drafts_author_idx" ON "app"."forum_drafts" USING btree ("author_user_id", "updated_at" DESC);
--> statement-breakpoint

-- ==================== 6. MODERATED FORUM SIGNATURES ====================
CREATE TABLE "app"."forum_signatures" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE set null,
  "published_at" timestamp with time zone,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_signatures_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'rejected', 'quarantined', 'removed', 'deleted')),
  CONSTRAINT "forum_signatures_rev_nonneg_chk" CHECK ("published_revision_number" >= 0 AND "latest_revision_number" >= 0)
);
--> statement-breakpoint

CREATE TABLE "app"."forum_signature_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "revision_number" integer NOT NULL,
  "content_format" text NOT NULL DEFAULT 'rich_text',
  "raw_source" text NOT NULL DEFAULT '',
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "char_count" integer NOT NULL DEFAULT 0,
  "line_count" integer NOT NULL DEFAULT 1,
  "media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE set null,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE set null,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_signature_revisions_uniq" UNIQUE("user_id", "revision_number"),
  CONSTRAINT "forum_signature_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "forum_signature_revisions_format_chk" CHECK ("content_format" IN ('rich_text', 'bbcode')),
  CONSTRAINT "forum_signature_revisions_limits_chk" CHECK ("char_count" BETWEEN 0 AND 300 AND "line_count" BETWEEN 1 AND 4),
  CONSTRAINT "forum_signature_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved_published', 'superseded', 'rejected', 'quarantined'))
);
--> statement-breakpoint
CREATE INDEX "forum_signature_revisions_mod_item_idx" ON "app"."forum_signature_revisions" USING btree ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_signature_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL UNIQUE REFERENCES "app"."users"("id") ON DELETE cascade,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE cascade,
  "alt_text" text NOT NULL DEFAULT '',
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "forum_signature_media_object_idx" ON "app"."forum_signature_media" USING btree ("media_object_id");
--> statement-breakpoint

-- ==================== 7. SUBSCRIPTIONS, FAVORITES & UNREAD TRACKING ====================
CREATE TABLE "app"."forum_topic_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "topic_id" uuid NOT NULL REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "notify_mode" text NOT NULL DEFAULT 'instant',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_topic_subs_uniq" UNIQUE("user_id", "topic_id"),
  CONSTRAINT "forum_topic_subs_mode_chk" CHECK ("notify_mode" IN ('instant', 'digest_ready', 'muted'))
);
--> statement-breakpoint
CREATE INDEX "forum_topic_subs_topic_idx" ON "app"."forum_topic_subscriptions" USING btree ("topic_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_board_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "forum_id" uuid NOT NULL REFERENCES "app"."forums"("id") ON DELETE cascade,
  "notify_mode" text NOT NULL DEFAULT 'instant',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_board_subs_uniq" UNIQUE("user_id", "forum_id"),
  CONSTRAINT "forum_board_subs_mode_chk" CHECK ("notify_mode" IN ('instant', 'digest_ready', 'muted'))
);
--> statement-breakpoint
CREATE INDEX "forum_board_subs_forum_idx" ON "app"."forum_board_subscriptions" USING btree ("forum_id");
--> statement-breakpoint

CREATE TABLE "app"."forum_topic_favorites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "topic_id" uuid NOT NULL REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_topic_favs_uniq" UNIQUE("user_id", "topic_id")
);
--> statement-breakpoint
CREATE INDEX "forum_topic_favs_user_idx" ON "app"."forum_topic_favorites" USING btree ("user_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."forum_topic_reads" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "topic_id" uuid NOT NULL REFERENCES "app"."forum_topics"("id") ON DELETE cascade,
  "last_read_reply_number" integer NOT NULL DEFAULT 0,
  "last_read_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_topic_reads_pk" PRIMARY KEY("user_id", "topic_id"),
  CONSTRAINT "forum_topic_reads_num_nonneg_chk" CHECK ("last_read_reply_number" >= 0)
);
--> statement-breakpoint

CREATE TABLE "app"."forum_board_reads" (
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE cascade,
  "forum_id" uuid NOT NULL REFERENCES "app"."forums"("id") ON DELETE cascade,
  "marked_read_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_board_reads_pk" PRIMARY KEY("user_id", "forum_id")
);
--> statement-breakpoint

-- ==================== 8. APPEND-ONLY FORUM MODERATION ACTIONS ====================
CREATE TABLE "app"."forum_moderation_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE restrict,
  "target_type" text NOT NULL,
  "target_id" uuid NOT NULL,
  "action_type" text NOT NULL,
  "reason" text NOT NULL,
  "case_id" uuid REFERENCES "app"."moderation_cases"("id") ON DELETE set null,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "forum_mod_actions_target_type_chk" CHECK ("target_type" IN ('forum_group', 'forum', 'forum_topic', 'forum_reply', 'forum_signature', 'forum_poll')),
  CONSTRAINT "forum_mod_actions_action_type_chk" CHECK (
    "action_type" IN (
      'pin',
      'unpin',
      'announce',
      'unannounce',
      'lock',
      'unlock',
      'move',
      'archive',
      'unarchive',
      'merge',
      'split',
      'remove',
      'quarantine',
      'restore',
      'approve',
      'reject',
      'category_create',
      'category_update'
    )
  ),
  CONSTRAINT "forum_mod_actions_meta_obj_chk" CHECK (jsonb_typeof("metadata_json") = 'object')
);
--> statement-breakpoint
CREATE INDEX "forum_mod_actions_target_idx" ON "app"."forum_moderation_actions" USING btree ("target_type", "target_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "forum_mod_actions_created_idx" ON "app"."forum_moderation_actions" USING btree ("created_at" DESC);
