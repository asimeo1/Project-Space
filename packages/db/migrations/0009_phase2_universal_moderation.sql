-- Phase 2: Universal Safety & Moderation Infrastructure
-- Forward-only migration after 0008 (LOCAL & CI ONLY — NEVER executed against hosted Supabase).
-- Adds 9 moderation & media-quarantine tables inside dedicated schema `app` (44 `app` tables total).

SET search_path = app, pg_catalog;
--> statement-breakpoint

-- 1. Versioned Filter Dictionaries (REQ-MOD-002)
CREATE TABLE "app"."moderation_filter_dictionaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_tag" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_synthetic_baseline" boolean DEFAULT false NOT NULL,
	"created_by_user_id" uuid,
	"activated_by_user_id" uuid,
	"activated_at" timestamp with time zone,
	"rolled_back_at" timestamp with time zone,
	"rollback_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_filter_dictionaries_version_tag_uniq" UNIQUE("version_tag"),
	CONSTRAINT "moderation_filter_dictionaries_status_chk" CHECK ("status" in ('draft','active','archived','rolled_back')),
	CONSTRAINT "moderation_filter_dictionaries_lang_chk" CHECK ("language" ~ '^[a-z]{2,8}$'),
	CONSTRAINT "moderation_filter_dictionaries_tag_chk" CHECK ("version_tag" ~ '^[a-zA-Z0-9._:-]{2,80}$')
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_filter_dictionaries" ADD CONSTRAINT "moderation_filter_dictionaries_created_by_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_filter_dictionaries" ADD CONSTRAINT "moderation_filter_dictionaries_activated_by_fk" FOREIGN KEY ("activated_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "moderation_filter_dict_one_active_per_lang_uidx" ON "app"."moderation_filter_dictionaries" USING btree ("language") WHERE "status" = 'active';
--> statement-breakpoint
CREATE INDEX "moderation_filter_dict_status_idx" ON "app"."moderation_filter_dictionaries" USING btree ("status", "created_at");
--> statement-breakpoint

-- 2. Individual Filter Rules belonging to a Dictionary Version (REQ-MOD-002)
CREATE TABLE "app"."moderation_filter_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dictionary_id" uuid NOT NULL,
	"rule_key" text NOT NULL,
	"pattern" text NOT NULL,
	"match_strategy" text NOT NULL,
	"category" text NOT NULL,
	"severity" text NOT NULL,
	"action" text NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"context_required_cues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"exceptions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_filter_rules_dict_key_uniq" UNIQUE("dictionary_id","rule_key"),
	CONSTRAINT "moderation_filter_rules_strategy_chk" CHECK ("match_strategy" in ('exact_word','phrase','contextual')),
	CONSTRAINT "moderation_filter_rules_severity_chk" CHECK ("severity" in ('non_actionable','moderate','critical')),
	CONSTRAINT "moderation_filter_rules_action_chk" CHECK ("action" in ('allow','flag_for_review','reject','quarantine')),
	CONSTRAINT "moderation_filter_rules_category_chk" CHECK ("category" in ('ordinary_profanity_exempt','targeted_abuse','bullying','harassment','spam_abuse','evasion','prohibited_link','sexual_exploitation_grooming','prohibited_nsfw','hate_speech_discrimination','sexual_harassment','doxxing','extortion','threats','illegal_drug_distribution','criminal_recruitment','child_exploitation','other_policy')),
	CONSTRAINT "moderation_filter_rules_no_profanity_punish_chk" CHECK ("category" <> 'ordinary_profanity_exempt' OR "action" = 'allow'),
	CONSTRAINT "moderation_filter_rules_pattern_len_chk" CHECK (char_length("pattern") >= 2 AND char_length("pattern") <= 200),
	CONSTRAINT "moderation_filter_rules_cues_array_chk" CHECK (jsonb_typeof("context_required_cues") = 'array'),
	CONSTRAINT "moderation_filter_rules_exceptions_array_chk" CHECK (jsonb_typeof("exceptions") = 'array')
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_filter_rules" ADD CONSTRAINT "moderation_filter_rules_dictionary_fk" FOREIGN KEY ("dictionary_id") REFERENCES "app"."moderation_filter_dictionaries"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_filter_rules" ADD CONSTRAINT "moderation_filter_rules_created_by_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_filter_rules_dict_enabled_idx" ON "app"."moderation_filter_rules" USING btree ("dictionary_id", "enabled");
--> statement-breakpoint

-- 3. Centrally Managed External Link Allowlist (REQ-LINK-001)
CREATE TABLE "app"."moderation_link_allowlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host" text NOT NULL,
	"label" text NOT NULL,
	"allowed_schemes" jsonb DEFAULT '["https"]'::jsonb NOT NULL,
	"allowed_path_prefixes" jsonb DEFAULT '["/"]'::jsonb NOT NULL,
	"disallowed_path_prefixes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allowed_contexts" jsonb DEFAULT '["general_ugc","profile_social","official_announcement"]'::jsonb NOT NULL,
	"is_builtin" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"policy_version" integer DEFAULT 1 NOT NULL,
	"change_reason" text NOT NULL,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_link_allowlist_host_uniq" UNIQUE("host"),
	CONSTRAINT "moderation_link_allowlist_host_chk" CHECK ("host" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'),
	CONSTRAINT "moderation_link_allowlist_policy_ver_chk" CHECK ("policy_version" >= 1),
	CONSTRAINT "moderation_link_allowlist_schemes_arr_chk" CHECK (jsonb_typeof("allowed_schemes") = 'array'),
	CONSTRAINT "moderation_link_allowlist_paths_arr_chk" CHECK (jsonb_typeof("allowed_path_prefixes") = 'array'),
	CONSTRAINT "moderation_link_allowlist_disallowed_arr_chk" CHECK (jsonb_typeof("disallowed_path_prefixes") = 'array'),
	CONSTRAINT "moderation_link_allowlist_contexts_arr_chk" CHECK (jsonb_typeof("allowed_contexts") = 'array')
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_link_allowlist" ADD CONSTRAINT "moderation_link_allowlist_created_by_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_link_allowlist" ADD CONSTRAINT "moderation_link_allowlist_updated_by_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

-- 4. Universal UGC Moderation Items Registry (REQ-MOD-001, REQ-MOD-004, REQ-MOD-005)
CREATE TABLE "app"."moderation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_type" text NOT NULL,
	"external_ref_id" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"current_revision_number" integer DEFAULT 1 NOT NULL,
	"lifecycle_state" text DEFAULT 'received' NOT NULL,
	"visibility_scope" text DEFAULT 'public' NOT NULL,
	"linked_case_id" uuid,
	"assigned_reviewer_user_id" uuid,
	"priority" text DEFAULT 'normal' NOT NULL,
	"highest_severity" text DEFAULT 'non_actionable' NOT NULL,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requires_human_review" boolean DEFAULT false NOT NULL,
	"specialist_csam_escalation" boolean DEFAULT false NOT NULL,
	"last_infrastructure_failure" boolean DEFAULT false NOT NULL,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"legal_hold_reason" text,
	"legal_hold_set_by_user_id" uuid,
	"legal_hold_set_at" timestamp with time zone,
	"retention_expires_at" timestamp with time zone,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_items_type_ref_uniq" UNIQUE("content_type","external_ref_id"),
	CONSTRAINT "moderation_items_content_type_chk" CHECK ("content_type" in ('username','display_name','profile_bio','profile_interests','profile_custom_section','profile_layout_html_css','post','comment','private_message','group_message','blog','bulletin','forum_topic','forum_reply','group_description','image_upload','caption','hashtag','other_ugc')),
	CONSTRAINT "moderation_items_lifecycle_chk" CHECK ("lifecycle_state" in ('received','pending_automated_assessment','approved','rejected','quarantined','pending_human_review','removed','eligible_for_restoration')),
	CONSTRAINT "moderation_items_visibility_chk" CHECK ("visibility_scope" in ('public','friends_only','private','group_member','staff_quarantine')),
	CONSTRAINT "moderation_items_priority_chk" CHECK ("priority" in ('low','normal','high','critical')),
	CONSTRAINT "moderation_items_severity_chk" CHECK ("highest_severity" in ('non_actionable','moderate','critical')),
	CONSTRAINT "moderation_items_revision_pos_chk" CHECK ("current_revision_number" >= 1),
	CONSTRAINT "moderation_items_categories_arr_chk" CHECK (jsonb_typeof("categories") = 'array'),
	CONSTRAINT "moderation_items_ext_ref_len_chk" CHECK (char_length("external_ref_id") >= 1 AND char_length("external_ref_id") <= 160),
	CONSTRAINT "moderation_items_legal_hold_purge_chk" CHECK (NOT ("legal_hold" = true AND "purged_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_items" ADD CONSTRAINT "moderation_items_author_fk" FOREIGN KEY ("author_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_items" ADD CONSTRAINT "moderation_items_case_fk" FOREIGN KEY ("linked_case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_items" ADD CONSTRAINT "moderation_items_reviewer_fk" FOREIGN KEY ("assigned_reviewer_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_items" ADD CONSTRAINT "moderation_items_legal_hold_by_fk" FOREIGN KEY ("legal_hold_set_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_items_queue_idx" ON "app"."moderation_items" USING btree ("lifecycle_state", "priority", "created_at");
--> statement-breakpoint
CREATE INDEX "moderation_items_author_idx" ON "app"."moderation_items" USING btree ("author_user_id", "created_at");
--> statement-breakpoint
CREATE INDEX "moderation_items_retention_idx" ON "app"."moderation_items" USING btree ("retention_expires_at") WHERE "legal_hold" = false AND "purged_at" IS NULL AND "retention_expires_at" IS NOT NULL;
--> statement-breakpoint

-- 5. Immutable Content Revisions (prevents edit-after-approval bypass & stale worker overwrite)
CREATE TABLE "app"."moderation_item_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"content_sha256" text NOT NULL,
	"original_text" text,
	"normalized_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"media_object_id" uuid,
	"language" text DEFAULT 'en' NOT NULL,
	"author_age_band" text DEFAULT 'unknown' NOT NULL,
	"minor_involved" boolean DEFAULT false NOT NULL,
	"submitted_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_item_revisions_item_rev_uniq" UNIQUE("item_id","revision_number"),
	CONSTRAINT "moderation_item_revisions_rev_pos_chk" CHECK ("revision_number" >= 1),
	CONSTRAINT "moderation_item_revisions_sha256_chk" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "moderation_item_revisions_age_band_chk" CHECK ("author_age_band" in ('minor_16_17','adult','unknown')),
	CONSTRAINT "moderation_item_revisions_norm_obj_chk" CHECK (jsonb_typeof("normalized_summary") = 'object')
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_item_revisions" ADD CONSTRAINT "moderation_item_revisions_item_fk" FOREIGN KEY ("item_id") REFERENCES "app"."moderation_items"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_item_revisions" ADD CONSTRAINT "moderation_item_revisions_submitted_by_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_item_revisions_item_idx" ON "app"."moderation_item_revisions" USING btree ("item_id", "revision_number");
--> statement-breakpoint

-- 6. Asynchronous Moderation Worker Queue (bounded, idempotent, lease-recovered, DLQ)
CREATE TABLE "app"."moderation_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"job_type" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"policy_version" text NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"leased_by" text,
	"lease_expires_at" timestamp with time zone,
	"last_error_code" text,
	"last_error_message" text,
	"provider_mode" text DEFAULT 'unconfigured' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_jobs_dedupe_uniq" UNIQUE("dedupe_key"),
	CONSTRAINT "moderation_jobs_type_chk" CHECK ("job_type" in ('text_and_link_assess','media_sanitize_and_assess','reassess_item')),
	CONSTRAINT "moderation_jobs_status_chk" CHECK ("status" in ('queued','processing','completed','failed','dead_letter','cancelled')),
	CONSTRAINT "moderation_jobs_priority_chk" CHECK ("priority" in ('low','normal','high','critical')),
	CONSTRAINT "moderation_jobs_attempts_chk" CHECK ("attempt_count" >= 0 AND "max_attempts" >= 1 AND "max_attempts" <= 20),
	CONSTRAINT "moderation_jobs_provider_mode_chk" CHECK ("provider_mode" in ('unconfigured','synthetic_local_adapter','external_configured'))
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_jobs" ADD CONSTRAINT "moderation_jobs_item_fk" FOREIGN KEY ("item_id") REFERENCES "app"."moderation_items"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_jobs" ADD CONSTRAINT "moderation_jobs_revision_fk" FOREIGN KEY ("revision_id") REFERENCES "app"."moderation_item_revisions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_jobs_claim_idx" ON "app"."moderation_jobs" USING btree ("status", "next_attempt_at", "priority") WHERE "status" in ('queued','processing');
--> statement-breakpoint
CREATE INDEX "moderation_jobs_item_idx" ON "app"."moderation_jobs" USING btree ("item_id", "created_at");
--> statement-breakpoint

-- 7. Append-Only Moderation Decisions Ledger (database-enforced append-only for runtime roles)
CREATE TABLE "app"."moderation_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"dedupe_key" text NOT NULL,
	"decision_source" text NOT NULL,
	"previous_state" text NOT NULL,
	"resulting_state" text NOT NULL,
	"verdict" text NOT NULL,
	"severity" text NOT NULL,
	"priority" text NOT NULL,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence_pct" integer DEFAULT 0 NOT NULL,
	"reason_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"dictionary_version" text NOT NULL,
	"policy_version" text NOT NULL,
	"provider_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_infrastructure_failure" boolean DEFAULT false NOT NULL,
	"is_simulated" boolean DEFAULT false NOT NULL,
	"reviewer_user_id" uuid,
	"decision_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_decisions_dedupe_uniq" UNIQUE("dedupe_key"),
	CONSTRAINT "moderation_decisions_source_chk" CHECK ("decision_source" in ('automated_pipeline','human_reviewer','appeal_reassessment','system_fail_closed')),
	CONSTRAINT "moderation_decisions_prev_state_chk" CHECK ("previous_state" in ('received','pending_automated_assessment','approved','rejected','quarantined','pending_human_review','removed','eligible_for_restoration')),
	CONSTRAINT "moderation_decisions_res_state_chk" CHECK ("resulting_state" in ('received','pending_automated_assessment','approved','rejected','quarantined','pending_human_review','removed','eligible_for_restoration')),
	CONSTRAINT "moderation_decisions_verdict_chk" CHECK ("verdict" in ('allow','review','block','quarantine')),
	CONSTRAINT "moderation_decisions_severity_chk" CHECK ("severity" in ('non_actionable','moderate','critical')),
	CONSTRAINT "moderation_decisions_priority_chk" CHECK ("priority" in ('low','normal','high','critical')),
	CONSTRAINT "moderation_decisions_conf_chk" CHECK ("confidence_pct" >= 0 AND "confidence_pct" <= 100),
	CONSTRAINT "moderation_decisions_categories_arr_chk" CHECK (jsonb_typeof("categories") = 'array'),
	CONSTRAINT "moderation_decisions_reasons_arr_chk" CHECK (jsonb_typeof("reason_codes") = 'array'),
	CONSTRAINT "moderation_decisions_provider_obj_chk" CHECK (jsonb_typeof("provider_summary") = 'object')
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_decisions" ADD CONSTRAINT "moderation_decisions_item_fk" FOREIGN KEY ("item_id") REFERENCES "app"."moderation_items"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_decisions" ADD CONSTRAINT "moderation_decisions_revision_fk" FOREIGN KEY ("revision_id") REFERENCES "app"."moderation_item_revisions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_decisions" ADD CONSTRAINT "moderation_decisions_reviewer_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_decisions_item_created_idx" ON "app"."moderation_decisions" USING btree ("item_id", "created_at");
--> statement-breakpoint

-- 8. Quarantined & Approved Media Objects (REQ-MEDIA-001, REQ-MOD-004)
CREATE TABLE "app"."media_objects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"moderation_item_id" uuid,
	"visibility_scope" text DEFAULT 'private' NOT NULL,
	"upload_state" text DEFAULT 'initiated' NOT NULL,
	"quarantine_bucket" text NOT NULL,
	"quarantine_object_key" text NOT NULL,
	"approved_bucket" text NOT NULL,
	"declared_mime" text NOT NULL,
	"detected_mime" text,
	"declared_size_bytes" integer NOT NULL,
	"actual_size_bytes" integer,
	"original_width" integer,
	"original_height" integer,
	"original_sha256" text,
	"metadata_stripped" boolean DEFAULT false NOT NULL,
	"upload_expires_at" timestamp with time zone NOT NULL,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"legal_hold_reason" text,
	"legal_hold_set_by_user_id" uuid,
	"legal_hold_set_at" timestamp with time zone,
	"retention_expires_at" timestamp with time zone,
	"quarantine_deleted_at" timestamp with time zone,
	"approved_deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_objects_quarantine_key_uniq" UNIQUE("quarantine_object_key"),
	CONSTRAINT "media_objects_visibility_chk" CHECK ("visibility_scope" in ('public','friends_only','private','group_member','staff_quarantine')),
	CONSTRAINT "media_objects_upload_state_chk" CHECK ("upload_state" in ('initiated','uploaded_quarantine','sanitized_pending_review','approved','quarantined','rejected','removed','purged')),
	CONSTRAINT "media_objects_declared_mime_chk" CHECK ("declared_mime" in ('image/jpeg','image/png','image/webp')),
	CONSTRAINT "media_objects_size_pos_chk" CHECK ("declared_size_bytes" > 0 AND "declared_size_bytes" <= 10485760),
	CONSTRAINT "media_objects_sha256_chk" CHECK ("original_sha256" IS NULL OR "original_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_objects_legal_hold_purge_chk" CHECK (NOT ("legal_hold" = true AND "upload_state" = 'purged'))
);
--> statement-breakpoint
ALTER TABLE "app"."media_objects" ADD CONSTRAINT "media_objects_owner_fk" FOREIGN KEY ("owner_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."media_objects" ADD CONSTRAINT "media_objects_item_fk" FOREIGN KEY ("moderation_item_id") REFERENCES "app"."moderation_items"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."media_objects" ADD CONSTRAINT "media_objects_legal_hold_by_fk" FOREIGN KEY ("legal_hold_set_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "media_objects_owner_created_idx" ON "app"."media_objects" USING btree ("owner_user_id", "created_at");
--> statement-breakpoint
CREATE INDEX "media_objects_orphan_expiry_idx" ON "app"."media_objects" USING btree ("upload_expires_at") WHERE "upload_state" = 'initiated';
--> statement-breakpoint
CREATE INDEX "media_objects_retention_idx" ON "app"."media_objects" USING btree ("retention_expires_at") WHERE "legal_hold" = false AND "upload_state" <> 'purged' AND "retention_expires_at" IS NOT NULL;
--> statement-breakpoint

-- 9. Sanitized Approved Media Derivatives (display & thumbnail — zero unapproved exposure)
CREATE TABLE "app"."media_derivatives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_object_id" uuid NOT NULL,
	"variant" text NOT NULL,
	"bucket" text NOT NULL,
	"object_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_derivatives_media_variant_uniq" UNIQUE("media_object_id","variant"),
	CONSTRAINT "media_derivatives_object_key_uniq" UNIQUE("object_key"),
	CONSTRAINT "media_derivatives_variant_chk" CHECK ("variant" in ('display','thumbnail')),
	CONSTRAINT "media_derivatives_mime_chk" CHECK ("mime_type" in ('image/webp','image/png','image/jpeg')),
	CONSTRAINT "media_derivatives_dims_chk" CHECK ("width" > 0 AND "height" > 0 AND "size_bytes" > 0),
	CONSTRAINT "media_derivatives_sha256_chk" CHECK ("sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "app"."media_derivatives" ADD CONSTRAINT "media_derivatives_media_fk" FOREIGN KEY ("media_object_id") REFERENCES "app"."media_objects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "media_derivatives_media_idx" ON "app"."media_derivatives" USING btree ("media_object_id");
