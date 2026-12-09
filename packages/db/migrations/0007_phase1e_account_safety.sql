-- Phase 1E — Account Safety, Enforcement, Moderation Cases, Evidence, Appeals & Abuse Signals
-- Forward-only migration (local & isolated CI ONLY — NEVER executed against hosted Supabase without owner approval).
-- Preserves migrations 0000-0006 verbatim and operates strictly inside dedicated schema `app`.

CREATE TABLE "app"."moderation_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_ref" text NOT NULL,
	"subject_user_id" uuid NOT NULL,
	"assigned_reviewer_id" uuid,
	"source" text NOT NULL,
	"violation_category" text NOT NULL,
	"severity_class" text NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"summary" text NOT NULL,
	"reviewer_notes" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "moderation_cases_case_ref_chk" CHECK ("case_ref" ~ '^[A-Za-z0-9._:-]{4,64}$'),
	CONSTRAINT "moderation_cases_source_chk" CHECK ("source" in ('user_report','automated_signal','staff_escalation','appeal_review','incident')),
	CONSTRAINT "moderation_cases_violation_category_chk" CHECK ("violation_category" in (
		'ordinary_profanity_exempt',
		'targeted_abuse',
		'bullying',
		'harassment',
		'spam_abuse',
		'evasion',
		'sexual_exploitation_grooming',
		'prohibited_nsfw',
		'hate_speech_discrimination',
		'sexual_harassment',
		'doxxing',
		'extortion',
		'threats',
		'illegal_drug_distribution',
		'criminal_recruitment',
		'child_exploitation',
		'other_policy'
	)),
	CONSTRAINT "moderation_cases_severity_class_chk" CHECK ("severity_class" in ('non_actionable','moderate','critical')),
	CONSTRAINT "moderation_cases_priority_chk" CHECK ("priority" in ('low','normal','high','critical')),
	CONSTRAINT "moderation_cases_status_chk" CHECK ("status" in ('open','triaging','under_review','resolved','escalated','closed')),
	CONSTRAINT "moderation_cases_summary_len_chk" CHECK (length(btrim("summary")) between 5 and 2000),
	CONSTRAINT "moderation_cases_notes_len_chk" CHECK ("reviewer_notes" is null or length("reviewer_notes") <= 8000),
	CONSTRAINT "moderation_cases_closed_at_chk" CHECK ("closed_at" is null or "closed_at" >= "created_at")
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_cases" ADD CONSTRAINT "moderation_cases_subject_user_id_users_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_cases" ADD CONSTRAINT "moderation_cases_assigned_reviewer_id_users_id_fk" FOREIGN KEY ("assigned_reviewer_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_cases" ADD CONSTRAINT "moderation_cases_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "moderation_cases_case_ref_uidx" ON "app"."moderation_cases" USING btree ("case_ref");
--> statement-breakpoint
CREATE INDEX "moderation_cases_subject_user_id_idx" ON "app"."moderation_cases" USING btree ("subject_user_id");
--> statement-breakpoint
CREATE INDEX "moderation_cases_assigned_reviewer_id_idx" ON "app"."moderation_cases" USING btree ("assigned_reviewer_id");
--> statement-breakpoint
CREATE INDEX "moderation_cases_status_priority_idx" ON "app"."moderation_cases" USING btree ("status","priority");
--> statement-breakpoint
CREATE INDEX "moderation_cases_created_at_idx" ON "app"."moderation_cases" USING btree ("created_at");
--> statement-breakpoint

CREATE TABLE "app"."moderation_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"reporter_user_id" uuid,
	"target_user_id" uuid NOT NULL,
	"target_resource_type" text NOT NULL,
	"target_resource_id" text,
	"category" text NOT NULL,
	"severity_hint" text DEFAULT 'moderate' NOT NULL,
	"safe_summary" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_reports_resource_type_chk" CHECK ("target_resource_type" in ('account','profile','message','post','comment','blog','forum','group','asset','other')),
	CONSTRAINT "moderation_reports_severity_hint_chk" CHECK ("severity_hint" in ('low','moderate','critical')),
	CONSTRAINT "moderation_reports_status_chk" CHECK ("status" in ('submitted','linked','dismissed','actioned')),
	CONSTRAINT "moderation_reports_summary_len_chk" CHECK (length(btrim("safe_summary")) between 5 and 2000)
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_reports" ADD CONSTRAINT "moderation_reports_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_reports" ADD CONSTRAINT "moderation_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_reports" ADD CONSTRAINT "moderation_reports_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_reports_case_id_idx" ON "app"."moderation_reports" USING btree ("case_id");
--> statement-breakpoint
CREATE INDEX "moderation_reports_target_user_id_idx" ON "app"."moderation_reports" USING btree ("target_user_id");
--> statement-breakpoint
CREATE INDEX "moderation_reports_created_at_idx" ON "app"."moderation_reports" USING btree ("created_at");
--> statement-breakpoint

CREATE TABLE "app"."moderation_evidence_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"subject_user_id" uuid NOT NULL,
	"evidence_type" text NOT NULL,
	"resource_scope" text NOT NULL,
	"storage_ref" text NOT NULL,
	"safe_redacted_summary" text NOT NULL,
	"sha256_digest" text,
	"retention_expires_at" timestamp with time zone NOT NULL,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"purged_at" timestamp with time zone,
	CONSTRAINT "moderation_evidence_items_type_chk" CHECK ("evidence_type" in ('content_snapshot_ref','message_excerpt_ref','age_assurance_ref','security_signal_ref','external_report_ref')),
	CONSTRAINT "moderation_evidence_items_scope_chk" CHECK ("resource_scope" in ('moderation_evidence','private_messages','age_assurance_evidence','security_records')),
	CONSTRAINT "moderation_evidence_items_storage_ref_chk" CHECK (length(btrim("storage_ref")) between 3 and 512),
	CONSTRAINT "moderation_evidence_items_summary_chk" CHECK (length(btrim("safe_redacted_summary")) between 5 and 1000),
	CONSTRAINT "moderation_evidence_items_sha256_chk" CHECK ("sha256_digest" is null or "sha256_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "moderation_evidence_items_retention_chk" CHECK ("retention_expires_at" > "created_at"),
	CONSTRAINT "moderation_evidence_items_purged_chk" CHECK ("purged_at" is null or "purged_at" >= "created_at")
);
--> statement-breakpoint
ALTER TABLE "app"."moderation_evidence_items" ADD CONSTRAINT "moderation_evidence_items_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_evidence_items" ADD CONSTRAINT "moderation_evidence_items_subject_user_id_users_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."moderation_evidence_items" ADD CONSTRAINT "moderation_evidence_items_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "moderation_evidence_items_case_id_idx" ON "app"."moderation_evidence_items" USING btree ("case_id");
--> statement-breakpoint
CREATE INDEX "moderation_evidence_items_subject_user_id_idx" ON "app"."moderation_evidence_items" USING btree ("subject_user_id");
--> statement-breakpoint
CREATE INDEX "moderation_evidence_items_retention_idx" ON "app"."moderation_evidence_items" USING btree ("retention_expires_at");
--> statement-breakpoint

CREATE TABLE "app"."evidence_access_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid,
	"evidence_item_id" uuid,
	"target_user_id" uuid,
	"actor_user_id" uuid NOT NULL,
	"grant_id" uuid,
	"action" text NOT NULL,
	"resource_scope" text NOT NULL,
	"reason" text NOT NULL,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_access_history_action_chk" CHECK ("action" in ('view','export','metadata_inspect')),
	CONSTRAINT "evidence_access_history_scope_chk" CHECK ("resource_scope" in ('moderation_evidence','private_messages','age_assurance_evidence','security_records','account_pii')),
	CONSTRAINT "evidence_access_history_reason_chk" CHECK (length(btrim("reason")) between 5 and 500),
	CONSTRAINT "evidence_access_history_request_id_chk" CHECK ("request_id" is null or "request_id" ~ '^[A-Za-z0-9._:-]{1,128}$')
);
--> statement-breakpoint
ALTER TABLE "app"."evidence_access_history" ADD CONSTRAINT "evidence_access_history_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."evidence_access_history" ADD CONSTRAINT "evidence_access_history_evidence_item_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "app"."moderation_evidence_items"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."evidence_access_history" ADD CONSTRAINT "evidence_access_history_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."evidence_access_history" ADD CONSTRAINT "evidence_access_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."evidence_access_history" ADD CONSTRAINT "evidence_access_history_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "app"."investigation_access_grants"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "evidence_access_history_actor_idx" ON "app"."evidence_access_history" USING btree ("actor_user_id");
--> statement-breakpoint
CREATE INDEX "evidence_access_history_case_idx" ON "app"."evidence_access_history" USING btree ("case_id");
--> statement-breakpoint
CREATE INDEX "evidence_access_history_created_at_idx" ON "app"."evidence_access_history" USING btree ("created_at");
--> statement-breakpoint

CREATE TABLE "app"."account_enforcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"case_id" uuid,
	"enforcement_type" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"violation_category" text NOT NULL,
	"severity_class" text NOT NULL,
	"policy_reason" text NOT NULL,
	"safe_evidence_summary" text,
	"decision_ref" text NOT NULL,
	"capability_restrictions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"appeal_eligible" boolean DEFAULT true NOT NULL,
	"dedupe_key" text,
	"issued_by_user_id" uuid NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"reversed_at" timestamp with time zone,
	"reversed_by_user_id" uuid,
	"reversal_reason" text,
	"expired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_enforcements_type_chk" CHECK ("enforcement_type" in ('warning','temporary_mute','extended_mute','emergency_restriction','temporary_suspension','indefinite_suspension','account_termination')),
	CONSTRAINT "account_enforcements_status_chk" CHECK ("status" in ('active','expired','reversed')),
	CONSTRAINT "account_enforcements_severity_chk" CHECK ("severity_class" in ('moderate','critical')),
	CONSTRAINT "account_enforcements_policy_reason_chk" CHECK (length(btrim("policy_reason")) between 5 and 2000),
	CONSTRAINT "account_enforcements_safe_summary_chk" CHECK ("safe_evidence_summary" is null or length("safe_evidence_summary") <= 1000),
	CONSTRAINT "account_enforcements_decision_ref_chk" CHECK ("decision_ref" ~ '^[A-Za-z0-9._:-]{4,64}$'),
	CONSTRAINT "account_enforcements_capabilities_chk" CHECK (jsonb_typeof("capability_restrictions") = 'object' and octet_length("capability_restrictions"::text) <= 4096),
	CONSTRAINT "account_enforcements_ends_at_chk" CHECK ("ends_at" is null or "ends_at" > "starts_at"),
	CONSTRAINT "account_enforcements_temporary_requires_ends_at_chk" CHECK ("enforcement_type" not in ('temporary_mute','extended_mute','temporary_suspension') or "ends_at" is not null),
	CONSTRAINT "account_enforcements_permanent_no_ends_at_chk" CHECK ("enforcement_type" not in ('warning','indefinite_suspension','account_termination') or "ends_at" is null),
	CONSTRAINT "account_enforcements_reversed_state_chk" CHECK ("status" <> 'reversed' or ("reversed_at" is not null and "reversal_reason" is not null and length(btrim("reversal_reason")) >= 5)),
	CONSTRAINT "account_enforcements_expired_state_chk" CHECK ("status" <> 'expired' or "expired_at" is not null),
	CONSTRAINT "account_enforcements_terminal_exclusive_chk" CHECK (not ("reversed_at" is not null and "expired_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "app"."account_enforcements" ADD CONSTRAINT "account_enforcements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_enforcements" ADD CONSTRAINT "account_enforcements_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_enforcements" ADD CONSTRAINT "account_enforcements_issued_by_user_id_users_id_fk" FOREIGN KEY ("issued_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_enforcements" ADD CONSTRAINT "account_enforcements_reversed_by_user_id_users_id_fk" FOREIGN KEY ("reversed_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "account_enforcements_decision_ref_uidx" ON "app"."account_enforcements" USING btree ("decision_ref");
--> statement-breakpoint
CREATE UNIQUE INDEX "account_enforcements_dedupe_uidx" ON "app"."account_enforcements" USING btree ("case_id","enforcement_type","dedupe_key") WHERE "dedupe_key" is not null;
--> statement-breakpoint
CREATE INDEX "account_enforcements_user_status_idx" ON "app"."account_enforcements" USING btree ("user_id","status");
--> statement-breakpoint
CREATE INDEX "account_enforcements_active_ends_at_idx" ON "app"."account_enforcements" USING btree ("ends_at") WHERE "status" = 'active' and "ends_at" is not null;
--> statement-breakpoint
CREATE INDEX "account_enforcements_case_id_idx" ON "app"."account_enforcements" USING btree ("case_id");
--> statement-breakpoint

CREATE TABLE "app"."account_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"enforcement_id" uuid NOT NULL,
	"case_id" uuid,
	"status" text DEFAULT 'submitted' NOT NULL,
	"statement" text NOT NULL,
	"assigned_reviewer_id" uuid,
	"decided_by_user_id" uuid,
	"decision_reason" text,
	"decided_at" timestamp with time zone,
	"independent_review_required" boolean DEFAULT true NOT NULL,
	"content_restoration_eligibility" text DEFAULT 'deferred_future_phase' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_appeals_status_chk" CHECK ("status" in ('submitted','under_review','accepted','rejected','withdrawn')),
	CONSTRAINT "account_appeals_statement_len_chk" CHECK (length(btrim("statement")) between 10 and 4000),
	CONSTRAINT "account_appeals_decision_state_chk" CHECK ("status" not in ('accepted','rejected') or ("decided_by_user_id" is not null and "decided_at" is not null and "decision_reason" is not null and length(btrim("decision_reason")) >= 5)),
	CONSTRAINT "account_appeals_content_restore_chk" CHECK ("content_restoration_eligibility" in ('not_applicable','deferred_future_phase','queued_for_future_phase'))
);
--> statement-breakpoint
ALTER TABLE "app"."account_appeals" ADD CONSTRAINT "account_appeals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_appeals" ADD CONSTRAINT "account_appeals_enforcement_id_fk" FOREIGN KEY ("enforcement_id") REFERENCES "app"."account_enforcements"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_appeals" ADD CONSTRAINT "account_appeals_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_appeals" ADD CONSTRAINT "account_appeals_assigned_reviewer_id_users_id_fk" FOREIGN KEY ("assigned_reviewer_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_appeals" ADD CONSTRAINT "account_appeals_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "account_appeals_one_open_per_enforcement_uidx" ON "app"."account_appeals" USING btree ("enforcement_id") WHERE "status" in ('submitted','under_review');
--> statement-breakpoint
CREATE INDEX "account_appeals_user_id_idx" ON "app"."account_appeals" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "account_appeals_status_idx" ON "app"."account_appeals" USING btree ("status");
--> statement-breakpoint

CREATE TABLE "app"."account_abuse_signals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"related_user_id" uuid,
	"signal_type" text NOT NULL,
	"confidence_band" text DEFAULT 'low' NOT NULL,
	"requires_human_review" boolean DEFAULT true NOT NULL,
	"auto_action_prohibited" boolean DEFAULT true NOT NULL,
	"signal_meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"retention_expires_at" timestamp with time zone NOT NULL,
	"case_id" uuid,
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "account_abuse_signals_type_chk" CHECK ("signal_type" in ('repeated_evasion_indicator','suspicious_registration_pattern','rate_limit_abuse','shared_network_context','account_relationship_indicator','security_incident_escalation')),
	CONSTRAINT "account_abuse_signals_confidence_chk" CHECK ("confidence_band" in ('low','medium','high')),
	CONSTRAINT "account_abuse_signals_meta_chk" CHECK (jsonb_typeof("signal_meta") = 'object' and octet_length("signal_meta"::text) <= 8192),
	CONSTRAINT "account_abuse_signals_retention_chk" CHECK ("retention_expires_at" > "created_at"),
	CONSTRAINT "account_abuse_signals_resolved_chk" CHECK ("resolved_at" is null or "resolved_at" >= "created_at"),
	CONSTRAINT "account_abuse_signals_shared_net_human_review_chk" CHECK ("signal_type" <> 'shared_network_context' or ("requires_human_review" = true and "auto_action_prohibited" = true))
);
--> statement-breakpoint
ALTER TABLE "app"."account_abuse_signals" ADD CONSTRAINT "account_abuse_signals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_abuse_signals" ADD CONSTRAINT "account_abuse_signals_related_user_id_users_id_fk" FOREIGN KEY ("related_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_abuse_signals" ADD CONSTRAINT "account_abuse_signals_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "app"."moderation_cases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app"."account_abuse_signals" ADD CONSTRAINT "account_abuse_signals_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "app"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "account_abuse_signals_user_id_idx" ON "app"."account_abuse_signals" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "account_abuse_signals_signal_type_idx" ON "app"."account_abuse_signals" USING btree ("signal_type");
--> statement-breakpoint
CREATE INDEX "account_abuse_signals_retention_idx" ON "app"."account_abuse_signals" USING btree ("retention_expires_at");
