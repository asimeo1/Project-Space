-- Phase 11 — Administrative Expansion (local/CI only; hosted Supabase untouched)
-- Additive forward migration: critical incidents, creators, SEO, notification templates,
-- platform config revisions, filter false-positive/detection stats, analytics snapshots.
-- Does NOT activate live payments, public registration, or production integrations.

CREATE TABLE IF NOT EXISTS "app"."critical_incidents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "incident_ref" text NOT NULL,
  "severity" text NOT NULL,
  "classification" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "title" text NOT NULL,
  "summary" text NOT NULL,
  "detection_source" text NOT NULL DEFAULT 'staff_manual',
  "assigned_to_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "escalation_level" integer NOT NULL DEFAULT 0,
  "legal_reporting_status" text NOT NULL DEFAULT 'not_applicable',
  "legal_reporting_notes" text,
  "resolved_at" timestamptz,
  "resolved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "reopened_at" timestamptz,
  "reopened_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "resolution_summary" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "critical_incidents_ref_uniq" UNIQUE ("incident_ref"),
  CONSTRAINT "critical_incidents_ref_chk" CHECK ("incident_ref" ~ '^INC-[0-9]{4}-[A-Z0-9]{6,12}$'),
  CONSTRAINT "critical_incidents_severity_chk" CHECK ("severity" IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT "critical_incidents_classification_chk" CHECK ("classification" IN (
    'child_safety', 'imminent_harm', 'platform_abuse', 'security_breach',
    'legal_preservation', 'other_critical'
  )),
  CONSTRAINT "critical_incidents_status_chk" CHECK ("status" IN (
    'open', 'triaging', 'investigating', 'escalated', 'resolved', 'reopened'
  )),
  CONSTRAINT "critical_incidents_detection_chk" CHECK ("detection_source" IN (
    'staff_manual', 'moderation_escalation', 'automated_signal', 'external_report'
  )),
  CONSTRAINT "critical_incidents_legal_status_chk" CHECK ("legal_reporting_status" IN (
    'not_applicable', 'under_review', 'hold_pending_legal', 'reported_externally_recorded', 'declined_with_rationale'
  )),
  CONSTRAINT "critical_incidents_escalation_chk" CHECK ("escalation_level" >= 0 AND "escalation_level" <= 5),
  CONSTRAINT "critical_incidents_title_chk" CHECK (length(btrim("title")) >= 3 AND length("title") <= 200),
  CONSTRAINT "critical_incidents_summary_chk" CHECK (length(btrim("summary")) >= 10 AND length("summary") <= 4000),
  CONSTRAINT "critical_incidents_no_auto_external_report_chk" CHECK (
    "legal_reporting_status" <> 'reported_externally_recorded'
    OR (length(btrim(coalesce("legal_reporting_notes", ''))) >= 10)
  )
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "critical_incidents_status_sev_idx"
  ON "app"."critical_incidents" ("status", "severity", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "critical_incidents_assignee_idx"
  ON "app"."critical_incidents" ("assigned_to_user_id")
  WHERE "assigned_to_user_id" IS NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."critical_incident_timeline_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "incident_id" uuid NOT NULL REFERENCES "app"."critical_incidents"("id") ON DELETE RESTRICT,
  "event_type" text NOT NULL,
  "actor_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "body" text NOT NULL,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crit_inc_timeline_type_chk" CHECK ("event_type" IN (
    'created', 'assigned', 'reassigned', 'status_changed', 'escalated',
    'note_added', 'link_added', 'evidence_noted', 'legal_status_changed',
    'resolved', 'reopened', 'staff_notified'
  )),
  CONSTRAINT "crit_inc_timeline_body_chk" CHECK (length(btrim("body")) >= 1 AND length("body") <= 4000)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "crit_inc_timeline_incident_idx"
  ON "app"."critical_incident_timeline_events" ("incident_id", "created_at");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."critical_incident_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "incident_id" uuid NOT NULL REFERENCES "app"."critical_incidents"("id") ON DELETE RESTRICT,
  "link_type" text NOT NULL,
  "target_ref" text NOT NULL,
  "target_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "notes" text,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crit_inc_links_type_chk" CHECK ("link_type" IN (
    'account', 'moderation_report', 'moderation_case', 'conversation',
    'enforcement', 'evidence_item', 'other'
  )),
  CONSTRAINT "crit_inc_links_ref_chk" CHECK (length(btrim("target_ref")) >= 1 AND length("target_ref") <= 128),
  CONSTRAINT "crit_inc_links_uniq" UNIQUE ("incident_id", "link_type", "target_ref")
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."official_creator_designations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "display_label" text NOT NULL DEFAULT 'Official Creator',
  "badge_slug" text NOT NULL DEFAULT 'official-creator-v1',
  "status" text NOT NULL DEFAULT 'active',
  "promotional_notes" text,
  "designated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "revoked_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "designated_at" timestamptz NOT NULL DEFAULT now(),
  "revoked_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "official_creator_user_uniq" UNIQUE ("user_id"),
  CONSTRAINT "official_creator_status_chk" CHECK ("status" IN ('active', 'revoked')),
  CONSTRAINT "official_creator_badge_chk" CHECK ("badge_slug" ~ '^[a-z0-9-]{3,64}$'),
  CONSTRAINT "official_creator_lifecycle_chk" CHECK (
    ("status" = 'active' AND "revoked_at" IS NULL)
    OR ("status" = 'revoked' AND "revoked_at" IS NOT NULL)
  )
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."seo_site_settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version_tag" text NOT NULL,
  "status" text NOT NULL DEFAULT 'draft',
  "default_title_template" text NOT NULL,
  "default_description" text NOT NULL,
  "default_og_image_path" text,
  "robots_txt" text NOT NULL DEFAULT E'User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /v1\n',
  "sitemap_enabled" boolean NOT NULL DEFAULT true,
  "index_public_profiles" boolean NOT NULL DEFAULT true,
  "index_public_blogs" boolean NOT NULL DEFAULT true,
  "index_public_forums" boolean NOT NULL DEFAULT true,
  "force_noindex_minors" boolean NOT NULL DEFAULT true,
  "force_noindex_private" boolean NOT NULL DEFAULT true,
  "activated_at" timestamptz,
  "activated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "seo_site_settings_version_uniq" UNIQUE ("version_tag"),
  CONSTRAINT "seo_site_settings_status_chk" CHECK ("status" IN ('draft', 'active', 'retired'))
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "seo_site_settings_one_active_uidx"
  ON "app"."seo_site_settings" ((true))
  WHERE "status" = 'active';--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."seo_page_overrides" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "path_pattern" text NOT NULL,
  "title" text,
  "description" text,
  "canonical_path" text,
  "og_title" text,
  "og_description" text,
  "robots_directive" text NOT NULL DEFAULT 'index,follow',
  "indexing_allowed" boolean NOT NULL DEFAULT true,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "seo_page_overrides_path_uniq" UNIQUE ("path_pattern"),
  CONSTRAINT "seo_page_overrides_path_chk" CHECK ("path_pattern" ~ '^/[A-Za-z0-9._~/-]*$'),
  CONSTRAINT "seo_page_overrides_robots_chk" CHECK ("robots_directive" IN (
    'index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow'
  ))
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."notification_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "template_key" text NOT NULL,
  "channel" text NOT NULL,
  "locale" text NOT NULL DEFAULT 'en',
  "subject_template" text NOT NULL,
  "body_template" text NOT NULL,
  "status" text NOT NULL DEFAULT 'draft',
  "version" integer NOT NULL DEFAULT 1,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "activated_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notification_templates_key_ver_uniq" UNIQUE ("template_key", "channel", "locale", "version"),
  CONSTRAINT "notification_templates_channel_chk" CHECK ("channel" IN ('in_app', 'email', 'push_stub')),
  CONSTRAINT "notification_templates_status_chk" CHECK ("status" IN ('draft', 'active', 'retired')),
  CONSTRAINT "notification_templates_key_chk" CHECK ("template_key" ~ '^[a-z0-9._-]{3,64}$')
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."notification_channel_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "channel" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "config_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notification_channel_configs_channel_uniq" UNIQUE ("channel"),
  CONSTRAINT "notification_channel_configs_channel_chk" CHECK ("channel" IN ('in_app', 'email', 'push_stub'))
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."platform_config_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "config_key" text NOT NULL,
  "revision" integer NOT NULL,
  "status" text NOT NULL DEFAULT 'proposed',
  "payload_json" jsonb NOT NULL,
  "change_summary" text NOT NULL,
  "proposed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "approved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "proposed_at" timestamptz NOT NULL DEFAULT now(),
  "approved_at" timestamptz,
  "activated_at" timestamptz,
  "retired_at" timestamptz,
  CONSTRAINT "platform_config_revisions_key_rev_uniq" UNIQUE ("config_key", "revision"),
  CONSTRAINT "platform_config_revisions_status_chk" CHECK ("status" IN (
    'proposed', 'approved', 'active', 'retired', 'rejected'
  )),
  CONSTRAINT "platform_config_revisions_key_chk" CHECK ("config_key" ~ '^[a-z0-9._-]{3,64}$'),
  CONSTRAINT "platform_config_revisions_summary_chk" CHECK (
    length(btrim("change_summary")) >= 10 AND length("change_summary") <= 1000
  ),
  CONSTRAINT "platform_config_revisions_no_self_approve_chk" CHECK (
    "approved_by_user_id" IS NULL
    OR "proposed_by_user_id" IS NULL
    OR "approved_by_user_id" <> "proposed_by_user_id"
  )
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "platform_config_one_active_uidx"
  ON "app"."platform_config_revisions" ("config_key")
  WHERE "status" = 'active';--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."filter_false_positive_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "dictionary_id" uuid NOT NULL REFERENCES "app"."moderation_filter_dictionaries"("id") ON DELETE RESTRICT,
  "rule_key" text NOT NULL,
  "sample_text_redacted" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "reviewer_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "resolution_notes" text,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz,
  CONSTRAINT "filter_fp_status_chk" CHECK ("status" IN ('open', 'confirmed_fp', 'confirmed_tp', 'dismissed')),
  CONSTRAINT "filter_fp_sample_chk" CHECK (length(btrim("sample_text_redacted")) >= 1 AND length("sample_text_redacted") <= 2000)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "filter_fp_status_idx"
  ON "app"."filter_false_positive_reviews" ("status", "created_at" DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."filter_detection_daily_stats" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "stat_date" date NOT NULL,
  "dictionary_id" uuid REFERENCES "app"."moderation_filter_dictionaries"("id") ON DELETE SET NULL,
  "rule_key" text,
  "match_count" bigint NOT NULL DEFAULT 0,
  "block_count" bigint NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "filter_detection_daily_nonneg_chk" CHECK ("match_count" >= 0 AND "block_count" >= 0),
  CONSTRAINT "filter_detection_daily_uniq" UNIQUE ("stat_date", "dictionary_id", "rule_key")
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."analytics_daily_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "stat_date" date NOT NULL,
  "metric_key" text NOT NULL,
  "metric_value" bigint NOT NULL,
  "cohort_size" integer,
  "suppressed_small_cohort" boolean NOT NULL DEFAULT false,
  "timezone" text NOT NULL DEFAULT 'UTC',
  "definition_version" text NOT NULL DEFAULT 'analytics-v1',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "analytics_daily_snapshots_uniq" UNIQUE ("stat_date", "metric_key", "definition_version"),
  CONSTRAINT "analytics_daily_snapshots_key_chk" CHECK ("metric_key" ~ '^[a-z0-9._-]{3,64}$'),
  CONSTRAINT "analytics_daily_snapshots_tz_chk" CHECK ("timezone" = 'UTC')
);--> statement-breakpoint

-- Seed default notification channel configs (local/CI; production delivery remains fail-closed).
INSERT INTO "app"."notification_channel_configs" ("channel", "enabled", "config_json")
VALUES
  ('in_app', true, '{"delivery":"local_db"}'::jsonb),
  ('email', true, '{"delivery":"outbox_local_mailpit_only"}'::jsonb),
  ('push_stub', false, '{"delivery":"disabled"}'::jsonb)
ON CONFLICT ("channel") DO NOTHING;--> statement-breakpoint

-- Seed an initial SEO draft settings row (not auto-activated).
INSERT INTO "app"."seo_site_settings" (
  "version_tag", "status", "default_title_template", "default_description",
  "force_noindex_minors", "force_noindex_private"
) VALUES (
  'seo-v1-draft',
  'draft',
  '{brand} — {page}',
  'A privacy-conscious early-2000s social platform.',
  true,
  true
) ON CONFLICT ("version_tag") DO NOTHING;
