-- Phase 12 — Operational hardening departments (local/CI only; hosted Supabase untouched)
-- Additive forward migration: structured ops events, alert-rule definitions, platform maintenance state.
-- Does NOT activate live payments, public registration, external log sinks, or production integrations.
-- ops_structured_events is database-grant append-only for runtime roles (INSERT+SELECT). It is NOT
-- tamper-proof / WORM and carries no hash chain; see docs/PRODUCTION_READINESS_REGISTER.md item #14.

CREATE TABLE IF NOT EXISTS "app"."ops_structured_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "severity" text NOT NULL,
  "service" text NOT NULL,
  "category" text NOT NULL,
  "correlation_id" text,
  "request_id" text,
  "message" text NOT NULL,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "environment" text NOT NULL,
  CONSTRAINT "ops_structured_events_severity_chk" CHECK ("severity" IN ('debug', 'info', 'warning', 'error', 'critical')),
  CONSTRAINT "ops_structured_events_service_chk" CHECK ("service" ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  CONSTRAINT "ops_structured_events_category_chk" CHECK ("category" ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  CONSTRAINT "ops_structured_events_correlation_id_chk" CHECK (
    "correlation_id" IS NULL OR "correlation_id" ~ '^[A-Za-z0-9._:-]{1,128}$'
  ),
  CONSTRAINT "ops_structured_events_request_id_chk" CHECK (
    "request_id" IS NULL OR "request_id" ~ '^[A-Za-z0-9._:-]{1,128}$'
  ),
  CONSTRAINT "ops_structured_events_message_chk" CHECK (length(btrim("message")) >= 1 AND length("message") <= 2000),
  CONSTRAINT "ops_structured_events_metadata_chk" CHECK (
    jsonb_typeof("metadata_json") = 'object' AND octet_length("metadata_json"::text) <= 16384
  ),
  CONSTRAINT "ops_structured_events_environment_chk" CHECK ("environment" IN ('local', 'test', 'staging', 'production'))
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "ops_structured_events_created_idx"
  ON "app"."ops_structured_events" ("created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_structured_events_service_created_idx"
  ON "app"."ops_structured_events" ("service", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_structured_events_severity_created_idx"
  ON "app"."ops_structured_events" ("severity", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_structured_events_category_created_idx"
  ON "app"."ops_structured_events" ("category", "created_at" DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."ops_alert_rules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "key" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT false,
  "severity" text NOT NULL DEFAULT 'warning',
  "cooldown_seconds" integer NOT NULL DEFAULT 900,
  "config_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ops_alert_rules_key_uniq" UNIQUE ("key"),
  CONSTRAINT "ops_alert_rules_key_chk" CHECK ("key" ~ '^[a-z][a-z0-9_.-]{2,63}$'),
  CONSTRAINT "ops_alert_rules_severity_chk" CHECK ("severity" IN ('info', 'warning', 'error', 'critical')),
  CONSTRAINT "ops_alert_rules_cooldown_chk" CHECK ("cooldown_seconds" >= 0 AND "cooldown_seconds" <= 604800),
  CONSTRAINT "ops_alert_rules_config_chk" CHECK (
    jsonb_typeof("config_json") = 'object' AND octet_length("config_json"::text) <= 16384
  )
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."platform_maintenance_state" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "maintenance_mode" boolean NOT NULL DEFAULT false,
  "registration_disabled" boolean NOT NULL DEFAULT true,
  "uploads_disabled" boolean NOT NULL DEFAULT false,
  "finance_invoices_disabled" boolean NOT NULL DEFAULT true,
  "read_only_mode" boolean NOT NULL DEFAULT false,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL
);--> statement-breakpoint

-- Singleton enforcement: at most one maintenance-state row may ever exist.
CREATE UNIQUE INDEX IF NOT EXISTS "platform_maintenance_state_singleton_uidx"
  ON "app"."platform_maintenance_state" ((true));
