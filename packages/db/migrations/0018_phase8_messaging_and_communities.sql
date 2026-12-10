-- Phase 8: Classic Private Mail, Real-Time Instant Messenger, Group Chats & Communities (22 new tables, PG 16 & 17 compatible).
-- Local/CI forward migration ONLY — NEVER executed against hosted Supabase without explicit owner authorization.

-- ==================== 1. EXTEND EXISTING CHECK CONSTRAINTS ====================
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
      'forum_signature_image',
      'message_attachment',
      'group_chat_avatar',
      'community_avatar',
      'community_banner'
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
      'private_mail_subject',
      'group_message',
      'group_chat_name',
      'blog',
      'bulletin',
      'forum_topic',
      'forum_reply',
      'forum_signature',
      'forum_poll',
      'group_description',
      'community_profile',
      'community_rules',
      'community_announcement',
      'community_join_note',
      'image_upload',
      'caption',
      'hashtag',
      'other_ugc'
    )
  );
--> statement-breakpoint

ALTER TABLE "app"."moderation_reports"
  DROP CONSTRAINT IF EXISTS "moderation_reports_resource_type_chk";
--> statement-breakpoint
ALTER TABLE "app"."moderation_reports"
  ADD CONSTRAINT "moderation_reports_resource_type_chk" CHECK (
    "target_resource_type" IN (
      'account',
      'profile',
      'message',
      'conversation',
      'group_chat',
      'post',
      'comment',
      'blog',
      'forum',
      'group',
      'community',
      'community_announcement',
      'asset',
      'other'
    )
  );
--> statement-breakpoint

-- ==================== 2. PRIVACY & NOTIFICATION PREFERENCE EXTENSIONS ====================
ALTER TABLE "app"."privacy_settings"
  ADD COLUMN IF NOT EXISTS "private_mail_policy" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "instant_message_policy" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "message_request_policy" text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS "group_chat_invite_policy" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "community_invite_policy" text NOT NULL DEFAULT 'friends_only',
  ADD COLUMN IF NOT EXISTS "typing_indicators_enabled" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "read_receipts_enabled" boolean NOT NULL DEFAULT false;
--> statement-breakpoint

ALTER TABLE "app"."privacy_settings"
  DROP CONSTRAINT IF EXISTS "privacy_settings_private_mail_policy_chk",
  DROP CONSTRAINT IF EXISTS "privacy_settings_instant_message_policy_chk",
  DROP CONSTRAINT IF EXISTS "privacy_settings_message_request_policy_chk",
  DROP CONSTRAINT IF EXISTS "privacy_settings_group_chat_invite_policy_chk",
  DROP CONSTRAINT IF EXISTS "privacy_settings_community_invite_policy_chk";
--> statement-breakpoint
ALTER TABLE "app"."privacy_settings"
  ADD CONSTRAINT "privacy_settings_private_mail_policy_chk"
    CHECK ("private_mail_policy" IN ('everyone', 'friends_only', 'none')),
  ADD CONSTRAINT "privacy_settings_instant_message_policy_chk"
    CHECK ("instant_message_policy" IN ('everyone', 'friends_only', 'none')),
  ADD CONSTRAINT "privacy_settings_message_request_policy_chk"
    CHECK ("message_request_policy" IN ('everyone', 'friends_of_friends', 'none')),
  ADD CONSTRAINT "privacy_settings_group_chat_invite_policy_chk"
    CHECK ("group_chat_invite_policy" IN ('everyone', 'friends_only', 'none')),
  ADD CONSTRAINT "privacy_settings_community_invite_policy_chk"
    CHECK ("community_invite_policy" IN ('everyone', 'friends_only', 'none'));
--> statement-breakpoint

ALTER TABLE "app"."notification_preferences"
  ADD COLUMN IF NOT EXISTS "in_app_private_mail" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "in_app_instant_messages" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "in_app_group_chats" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "in_app_communities" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "email_private_mail" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "email_communities" boolean NOT NULL DEFAULT false;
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
      'forum_mention',
      'private_mail_received',
      'instant_message_received',
      'group_chat_invite',
      'community_announcement',
      'community_invite',
      'community_join_outcome'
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
      'forum_signature',
      'message',
      'conversation',
      'community',
      'community_announcement'
    )
  );
--> statement-breakpoint

-- ==================== 3. COMMUNITIES CORE (CREATED BEFORE CONVERSATIONS/FORUMS FK) ====================
CREATE TABLE "app"."community_categories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_categories_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{1,63}$'),
  CONSTRAINT "community_categories_name_len_chk" CHECK (char_length(btrim("name")) BETWEEN 2 AND 80)
);
--> statement-breakpoint

CREATE TABLE "app"."communities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "category_id" uuid NOT NULL REFERENCES "app"."community_categories"("id") ON DELETE RESTRICT,
  "owner_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "membership_model" text NOT NULL DEFAULT 'public',
  "content_visibility" text NOT NULL DEFAULT 'public',
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "description" text NOT NULL DEFAULT '',
  "rules_text" text NOT NULL DEFAULT '',
  "welcome_text" text NOT NULL DEFAULT '',
  "tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "avatar_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "banner_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "emblem_asset_slug" text,
  "theme_config_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "member_count" integer NOT NULL DEFAULT 1,
  "discussion_count" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 1,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "is_official" boolean NOT NULL DEFAULT false,
  "legal_hold" boolean NOT NULL DEFAULT false,
  "legal_hold_reason" text,
  "legal_hold_set_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "legal_hold_set_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "communities_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
  CONSTRAINT "communities_name_len_chk" CHECK (char_length(btrim("name")) BETWEEN 3 AND 80),
  CONSTRAINT "communities_membership_model_chk" CHECK ("membership_model" IN ('public', 'approval_required', 'private_invite_only')),
  CONSTRAINT "communities_content_visibility_chk" CHECK ("content_visibility" IN ('public', 'members_only')),
  CONSTRAINT "communities_private_visibility_chk" CHECK (NOT ("membership_model" = 'private_invite_only' AND "content_visibility" = 'public')),
  CONSTRAINT "communities_status_chk" CHECK ("status" IN ('pending_moderation', 'active', 'restricted', 'quarantined', 'removed', 'archived')),
  CONSTRAINT "communities_tags_arr_chk" CHECK (jsonb_typeof("tags_json") = 'array'),
  CONSTRAINT "communities_theme_obj_chk" CHECK (jsonb_typeof("theme_config_json") = 'object'),
  CONSTRAINT "communities_counts_nonneg_chk" CHECK ("member_count" >= 0 AND "discussion_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX "communities_directory_idx" ON "app"."communities" ("status", "membership_model", "category_id", "member_count" DESC, "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "communities_owner_idx" ON "app"."communities" ("owner_user_id", "status");
--> statement-breakpoint

CREATE TABLE "app"."community_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "revision_number" integer NOT NULL,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "rules_text" text NOT NULL DEFAULT '',
  "welcome_text" text NOT NULL DEFAULT '',
  "theme_config_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "avatar_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "banner_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "emblem_asset_slug" text,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_revisions_uniq" UNIQUE ("community_id", "revision_number"),
  CONSTRAINT "community_revisions_status_chk" CHECK ("status" IN ('pending_moderation', 'approved', 'rejected', 'superseded', 'quarantined')),
  CONSTRAINT "community_revisions_rev_pos_chk" CHECK ("revision_number" >= 1)
);
--> statement-breakpoint
CREATE INDEX "community_revisions_mod_item_idx" ON "app"."community_revisions" ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."community_members" (
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "role" text NOT NULL DEFAULT 'member',
  "status" text NOT NULL DEFAULT 'active',
  "muted_until" timestamp with time zone,
  "restriction_reason" text,
  "restricted_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "joined_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("community_id", "user_id"),
  CONSTRAINT "community_members_role_chk" CHECK ("role" IN ('owner', 'admin', 'moderator', 'member')),
  CONSTRAINT "community_members_status_chk" CHECK ("status" IN ('active', 'muted', 'banned', 'left'))
);
--> statement-breakpoint
CREATE INDEX "community_members_user_idx" ON "app"."community_members" ("user_id", "status", "community_id");
--> statement-breakpoint
CREATE INDEX "community_members_comm_role_idx" ON "app"."community_members" ("community_id", "status", "role");
--> statement-breakpoint

CREATE TABLE "app"."community_join_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "applicant_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "note_text" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'pending',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "reviewed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_join_requests_status_chk" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT "community_join_requests_note_len_chk" CHECK (char_length("note_text") <= 500)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "community_join_requests_pending_uniq" ON "app"."community_join_requests" ("community_id", "applicant_user_id") WHERE ("status" = 'pending');
--> statement-breakpoint

CREATE TABLE "app"."community_invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "inviter_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "invitee_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'pending',
  "expires_at" timestamp with time zone NOT NULL,
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_invitations_status_chk" CHECK ("status" IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  CONSTRAINT "community_invitations_no_self_chk" CHECK ("inviter_user_id" <> "invitee_user_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "community_invitations_pending_uniq" ON "app"."community_invitations" ("community_id", "invitee_user_id") WHERE ("status" = 'pending');
--> statement-breakpoint
CREATE INDEX "community_invitations_invitee_idx" ON "app"."community_invitations" ("invitee_user_id", "status", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."community_announcements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "raw_source" text NOT NULL,
  "sanitized_html" text NOT NULL DEFAULT '',
  "plain_text" text NOT NULL DEFAULT '',
  "is_pinned" boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_announcements_title_len_chk" CHECK (char_length(btrim("title")) BETWEEN 3 AND 160),
  CONSTRAINT "community_announcements_status_chk" CHECK ("status" IN ('pending_moderation', 'published', 'rejected', 'quarantined', 'removed'))
);
--> statement-breakpoint
CREATE INDEX "community_announcements_comm_idx" ON "app"."community_announcements" ("community_id", "status", "is_pinned" DESC, "published_at" DESC);
--> statement-breakpoint
CREATE INDEX "community_announcements_mod_item_idx" ON "app"."community_announcements" ("moderation_item_id");
--> statement-breakpoint

CREATE TABLE "app"."community_activity_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "actor_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "event_type" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid NOT NULL,
  "safe_summary" text NOT NULL,
  "visibility" text NOT NULL DEFAULT 'members_only',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_activity_visibility_chk" CHECK ("visibility" IN ('public', 'members_only'))
);
--> statement-breakpoint
CREATE INDEX "community_activity_comm_created_idx" ON "app"."community_activity_events" ("community_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."community_config" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version" integer NOT NULL UNIQUE,
  "is_active" boolean NOT NULL DEFAULT false,
  "eligibility_mode" text NOT NULL DEFAULT 'phase9_progression_required',
  "min_account_age_days" integer NOT NULL DEFAULT 7,
  "max_owned_communities_per_user" integer NOT NULL DEFAULT 3,
  "max_community_invites_per_day" integer NOT NULL DEFAULT 20,
  "require_human_approval_for_public" boolean NOT NULL DEFAULT false,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "change_reason" text NOT NULL DEFAULT 'initial_default',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_config_mode_chk" CHECK ("eligibility_mode" IN ('local_trust_only', 'phase9_progression_required', 'staff_only')),
  CONSTRAINT "community_config_bounds_chk" CHECK ("min_account_age_days" >= 0 AND "max_owned_communities_per_user" BETWEEN 1 AND 50 AND "max_community_invites_per_day" BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "community_config_single_active_uniq" ON "app"."community_config" ("is_active") WHERE ("is_active" = true);
--> statement-breakpoint

CREATE TABLE "app"."community_moderation_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "community_id" uuid NOT NULL REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "actor_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "actor_scope" text NOT NULL,
  "action_type" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid,
  "reason" text NOT NULL,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "community_mod_actions_scope_chk" CHECK ("actor_scope" IN ('community_staff', 'platform_staff')),
  CONSTRAINT "community_mod_actions_reason_len_chk" CHECK (char_length(btrim("reason")) BETWEEN 3 AND 1000)
);
--> statement-breakpoint
CREATE INDEX "community_mod_actions_comm_created_idx" ON "app"."community_moderation_actions" ("community_id", "created_at" DESC);
--> statement-breakpoint

-- ==================== 4. EXTEND PHASE 7 FORUMS FOR COMMUNITY DISCUSSIONS ====================
ALTER TABLE "app"."forums"
  ADD COLUMN IF NOT EXISTS "scope_type" text NOT NULL DEFAULT 'platform',
  ADD COLUMN IF NOT EXISTS "community_id" uuid REFERENCES "app"."communities"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "app"."forums"
  DROP CONSTRAINT IF EXISTS "forums_scope_type_chk",
  DROP CONSTRAINT IF EXISTS "forums_scope_community_chk";
--> statement-breakpoint
ALTER TABLE "app"."forums"
  ADD CONSTRAINT "forums_scope_type_chk" CHECK ("scope_type" IN ('platform', 'community')),
  ADD CONSTRAINT "forums_scope_community_chk" CHECK (
    ("scope_type" = 'platform' AND "community_id" IS NULL) OR
    ("scope_type" = 'community' AND "community_id" IS NOT NULL)
  );
--> statement-breakpoint
CREATE INDEX "forums_scope_community_idx" ON "app"."forums" ("scope_type", "community_id");
--> statement-breakpoint

-- ==================== 5. CANONICAL MESSAGING & GROUP CHAT TABLES ====================
CREATE TABLE "app"."conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_type" text NOT NULL,
  "direct_pair_key" text,
  "community_id" uuid REFERENCES "app"."communities"("id") ON DELETE CASCADE,
  "created_by_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "subject_ciphertext" text,
  "subject_key_version" text,
  "subject_moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "subject_status" text NOT NULL DEFAULT 'approved',
  "title" text,
  "title_moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "avatar_media_id" uuid REFERENCES "app"."media_objects"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'active',
  "request_state" text NOT NULL DEFAULT 'accepted',
  "last_seq" bigint NOT NULL DEFAULT 0,
  "last_approved_message_at" timestamp with time zone,
  "history_policy" text NOT NULL DEFAULT 'from_join',
  "max_participants" integer NOT NULL DEFAULT 25,
  "legal_hold" boolean NOT NULL DEFAULT false,
  "legal_hold_reason" text,
  "legal_hold_set_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "legal_hold_set_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "conversations_type_chk" CHECK ("conversation_type" IN ('private_mail', 'direct_im', 'group_chat', 'community_chat')),
  CONSTRAINT "conversations_status_chk" CHECK ("status" IN ('active', 'restricted', 'quarantined', 'removed', 'archived')),
  CONSTRAINT "conversations_request_state_chk" CHECK ("request_state" IN ('accepted', 'pending_request', 'declined')),
  CONSTRAINT "conversations_subject_status_chk" CHECK ("subject_status" IN ('pending_moderation', 'approved', 'rejected', 'quarantined', 'removed')),
  CONSTRAINT "conversations_history_policy_chk" CHECK ("history_policy" IN ('from_join', 'full_history')),
  CONSTRAINT "conversations_last_seq_nonneg_chk" CHECK ("last_seq" >= 0),
  CONSTRAINT "conversations_max_participants_chk" CHECK ("max_participants" BETWEEN 2 AND 100),
  CONSTRAINT "conversations_direct_pair_chk" CHECK (
    ("conversation_type" = 'direct_im' AND "direct_pair_key" IS NOT NULL) OR
    ("conversation_type" <> 'direct_im' AND "direct_pair_key" IS NULL)
  ),
  CONSTRAINT "conversations_community_chk" CHECK (
    ("conversation_type" = 'community_chat' AND "community_id" IS NOT NULL) OR
    ("conversation_type" <> 'community_chat' AND "community_id" IS NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_direct_pair_uniq" ON "app"."conversations" ("direct_pair_key") WHERE ("conversation_type" = 'direct_im');
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_community_chat_uniq" ON "app"."conversations" ("community_id") WHERE ("conversation_type" = 'community_chat');
--> statement-breakpoint
CREATE INDEX "conversations_type_activity_idx" ON "app"."conversations" ("conversation_type", "status", "last_approved_message_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."conversation_participants" (
  "conversation_id" uuid NOT NULL REFERENCES "app"."conversations"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "role" text NOT NULL DEFAULT 'member',
  "membership_status" text NOT NULL DEFAULT 'active',
  "folder" text NOT NULL DEFAULT 'inbox',
  "is_muted" boolean NOT NULL DEFAULT false,
  "is_marked_unread" boolean NOT NULL DEFAULT false,
  "joined_at_seq" bigint NOT NULL DEFAULT 0,
  "history_visible_from_seq" bigint NOT NULL DEFAULT 0,
  "cleared_before_seq" bigint NOT NULL DEFAULT 0,
  "last_delivered_seq" bigint NOT NULL DEFAULT 0,
  "last_read_seq" bigint NOT NULL DEFAULT 0,
  "muted_until" timestamp with time zone,
  "invited_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "joined_at" timestamp with time zone NOT NULL DEFAULT now(),
  "left_at" timestamp with time zone,
  "removed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("conversation_id", "user_id"),
  CONSTRAINT "conv_participants_role_chk" CHECK ("role" IN ('owner', 'admin', 'member')),
  CONSTRAINT "conv_participants_status_chk" CHECK ("membership_status" IN ('active', 'invited', 'left', 'removed', 'banned')),
  CONSTRAINT "conv_participants_folder_chk" CHECK ("folder" IN ('inbox', 'sent', 'requests', 'archived')),
  CONSTRAINT "conv_participants_seqs_nonneg_chk" CHECK (
    "joined_at_seq" >= 0 AND "history_visible_from_seq" >= 0 AND "cleared_before_seq" >= 0 AND "last_delivered_seq" >= 0 AND "last_read_seq" >= 0
  )
);
--> statement-breakpoint
CREATE INDEX "conv_participants_user_active_idx" ON "app"."conversation_participants" ("user_id", "membership_status", "folder", "updated_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."group_chat_invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" uuid NOT NULL REFERENCES "app"."conversations"("id") ON DELETE CASCADE,
  "inviter_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "invitee_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'pending',
  "expires_at" timestamp with time zone NOT NULL,
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "group_chat_invitations_status_chk" CHECK ("status" IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  CONSTRAINT "group_chat_invitations_no_self_chk" CHECK ("inviter_user_id" <> "invitee_user_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "group_chat_invitations_pending_uniq" ON "app"."group_chat_invitations" ("conversation_id", "invitee_user_id") WHERE ("status" = 'pending');
--> statement-breakpoint
CREATE INDEX "group_chat_invitations_invitee_idx" ON "app"."group_chat_invitations" ("invitee_user_id", "status", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" uuid NOT NULL REFERENCES "app"."conversations"("id") ON DELETE CASCADE,
  "seq" bigint NOT NULL,
  "client_idempotency_key" text NOT NULL,
  "sender_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "reply_to_message_id" uuid REFERENCES "app"."messages"("id") ON DELETE SET NULL,
  "message_kind" text NOT NULL DEFAULT 'user_message',
  "status" text NOT NULL DEFAULT 'pending_moderation',
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "has_attachments" boolean NOT NULL DEFAULT false,
  "attachment_count" integer NOT NULL DEFAULT 0,
  "content_sha256" text NOT NULL,
  "edit_count" integer NOT NULL DEFAULT 0,
  "legal_hold" boolean NOT NULL DEFAULT false,
  "retention_expires_at" timestamp with time zone,
  "approved_at" timestamp with time zone,
  "removed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "messages_conv_seq_uniq" UNIQUE ("conversation_id", "seq"),
  CONSTRAINT "messages_client_idemp_uniq" UNIQUE ("conversation_id", "sender_user_id", "client_idempotency_key"),
  CONSTRAINT "messages_kind_chk" CHECK ("message_kind" IN ('user_message', 'system_event')),
  CONSTRAINT "messages_status_chk" CHECK ("status" IN ('pending_moderation', 'approved', 'rejected', 'quarantined', 'removed')),
  CONSTRAINT "messages_seq_pos_chk" CHECK ("seq" >= 1),
  CONSTRAINT "messages_idemp_len_chk" CHECK (char_length("client_idempotency_key") BETWEEN 8 AND 128),
  CONSTRAINT "messages_sha256_chk" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "messages_attachment_count_chk" CHECK ("attachment_count" BETWEEN 0 AND 4)
);
--> statement-breakpoint
CREATE INDEX "messages_conv_status_seq_idx" ON "app"."messages" ("conversation_id", "status", "seq" DESC);
--> statement-breakpoint
CREATE INDEX "messages_mod_item_idx" ON "app"."messages" ("moderation_item_id");
--> statement-breakpoint
CREATE INDEX "messages_sender_created_idx" ON "app"."messages" ("sender_user_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."message_bodies" (
  "message_id" uuid PRIMARY KEY REFERENCES "app"."messages"("id") ON DELETE CASCADE,
  "encryption_version" integer NOT NULL DEFAULT 1,
  "key_version" text NOT NULL,
  "body_ciphertext" text NOT NULL,
  "body_format" text NOT NULL DEFAULT 'plain_text',
  "char_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "message_bodies_format_chk" CHECK ("body_format" IN ('plain_text')),
  CONSTRAINT "message_bodies_char_count_chk" CHECK ("char_count" BETWEEN 0 AND 16000)
);
--> statement-breakpoint

CREATE TABLE "app"."message_attachments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "message_id" uuid NOT NULL REFERENCES "app"."messages"("id") ON DELETE CASCADE,
  "conversation_id" uuid NOT NULL REFERENCES "app"."conversations"("id") ON DELETE CASCADE,
  "media_object_id" uuid NOT NULL REFERENCES "app"."media_objects"("id") ON DELETE RESTRICT,
  "caption_ciphertext" text,
  "caption_key_version" text,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "message_attachments_msg_media_uniq" UNIQUE ("message_id", "media_object_id")
);
--> statement-breakpoint
CREATE INDEX "message_attachments_media_idx" ON "app"."message_attachments" ("media_object_id");
--> statement-breakpoint
CREATE INDEX "message_attachments_conv_idx" ON "app"."message_attachments" ("conversation_id", "message_id");
--> statement-breakpoint

CREATE TABLE "app"."message_participant_visibility" (
  "message_id" uuid NOT NULL REFERENCES "app"."messages"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "hidden_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("message_id", "user_id")
);
--> statement-breakpoint

CREATE TABLE "app"."message_drafts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "conversation_id" uuid REFERENCES "app"."conversations"("id") ON DELETE SET NULL,
  "recipient_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "draft_kind" text NOT NULL DEFAULT 'private_mail',
  "subject_ciphertext" text,
  "body_ciphertext" text NOT NULL,
  "key_version" text NOT NULL,
  "media_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "message_drafts_kind_chk" CHECK ("draft_kind" IN ('private_mail', 'direct_im', 'group_chat')),
  CONSTRAINT "message_drafts_media_arr_chk" CHECK (jsonb_typeof("media_ids_json") = 'array')
);
--> statement-breakpoint
CREATE INDEX "message_drafts_author_updated_idx" ON "app"."message_drafts" ("author_user_id", "updated_at" DESC);
--> statement-breakpoint

CREATE TABLE "app"."message_search_tokens" (
  "conversation_id" uuid NOT NULL REFERENCES "app"."conversations"("id") ON DELETE CASCADE,
  "message_id" uuid NOT NULL REFERENCES "app"."messages"("id") ON DELETE CASCADE,
  "token_hmac" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("conversation_id", "message_id", "token_hmac"),
  CONSTRAINT "message_search_tokens_hmac_chk" CHECK ("token_hmac" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX "message_search_tokens_lookup_idx" ON "app"."message_search_tokens" ("conversation_id", "token_hmac");
--> statement-breakpoint

CREATE TABLE "app"."realtime_outbox_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  "event_type" text NOT NULL,
  "target_room" text NOT NULL,
  "payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" text NOT NULL DEFAULT 'pending',
  "attempt_count" integer NOT NULL DEFAULT 0,
  "next_attempt_at" timestamp with time zone NOT NULL DEFAULT now(),
  "leased_by" text,
  "lease_expires_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "dispatched_at" timestamp with time zone,
  CONSTRAINT "realtime_outbox_status_chk" CHECK ("status" IN ('pending', 'processing', 'dispatched', 'dead')),
  CONSTRAINT "realtime_outbox_payload_obj_chk" CHECK (jsonb_typeof("payload_json") = 'object'),
  CONSTRAINT "realtime_outbox_payload_size_chk" CHECK (octet_length("payload_json"::text) <= 8192)
);
--> statement-breakpoint
CREATE INDEX "realtime_outbox_pending_idx" ON "app"."realtime_outbox_events" ("status", "next_attempt_at", "created_at");
--> statement-breakpoint

CREATE TABLE "app"."messaging_config" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version" integer NOT NULL UNIQUE,
  "is_active" boolean NOT NULL DEFAULT false,
  "max_group_participants" integer NOT NULL DEFAULT 25,
  "max_group_invites_per_day" integer NOT NULL DEFAULT 20,
  "max_ws_connections_per_user" integer NOT NULL DEFAULT 5,
  "max_im_body_chars" integer NOT NULL DEFAULT 4000,
  "max_mail_body_chars" integer NOT NULL DEFAULT 16000,
  "max_attachments_per_message" integer NOT NULL DEFAULT 4,
  "default_retention_days" integer NOT NULL DEFAULT 90,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "change_reason" text NOT NULL DEFAULT 'initial_default',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "messaging_config_bounds_chk" CHECK (
    "max_group_participants" BETWEEN 2 AND 100 AND
    "max_group_invites_per_day" BETWEEN 1 AND 200 AND
    "max_ws_connections_per_user" BETWEEN 1 AND 20 AND
    "max_im_body_chars" BETWEEN 200 AND 16000 AND
    "max_mail_body_chars" BETWEEN 500 AND 32000 AND
    "max_attachments_per_message" BETWEEN 0 AND 4 AND
    "default_retention_days" BETWEEN 1 AND 3650
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_config_single_active_uniq" ON "app"."messaging_config" ("is_active") WHERE ("is_active" = true);
--> statement-breakpoint

CREATE TABLE "app"."messaging_admin_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "action_type" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid,
  "reason" text NOT NULL,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "messaging_admin_actions_reason_len_chk" CHECK (char_length(btrim("reason")) BETWEEN 3 AND 1000)
);
--> statement-breakpoint
CREATE INDEX "messaging_admin_actions_created_idx" ON "app"."messaging_admin_actions" ("created_at" DESC);
