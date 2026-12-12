-- Phase 13 — Resend webhook ingestion + recipient suppression (local/CI only; hosted Supabase untouched)
-- Additive forward migration. Does NOT activate live Resend delivery or public registration.
-- Outbox remains durable; delivery_outcome is observational reconciliation after publish.

ALTER TABLE "app"."outbox_events"
  ADD COLUMN IF NOT EXISTS "provider_message_id" text,
  ADD COLUMN IF NOT EXISTS "delivery_outcome" text,
  ADD COLUMN IF NOT EXISTS "delivery_outcome_at" timestamptz;--> statement-breakpoint

ALTER TABLE "app"."outbox_events"
  DROP CONSTRAINT IF EXISTS "outbox_events_provider_message_id_chk";--> statement-breakpoint
ALTER TABLE "app"."outbox_events"
  ADD CONSTRAINT "outbox_events_provider_message_id_chk"
  CHECK (
    "provider_message_id" IS NULL
    OR (
      length(btrim("provider_message_id")) >= 1
      AND length("provider_message_id") <= 128
      AND "provider_message_id" ~ '^[A-Za-z0-9._:-]+$'
    )
  );--> statement-breakpoint

ALTER TABLE "app"."outbox_events"
  DROP CONSTRAINT IF EXISTS "outbox_events_delivery_outcome_chk";--> statement-breakpoint
ALTER TABLE "app"."outbox_events"
  ADD CONSTRAINT "outbox_events_delivery_outcome_chk"
  CHECK (
    "delivery_outcome" IS NULL
    OR "delivery_outcome" IN (
      'sent',
      'delivered',
      'delivery_delayed',
      'bounced',
      'complained',
      'failed',
      'suppressed'
    )
  );--> statement-breakpoint

ALTER TABLE "app"."outbox_events"
  DROP CONSTRAINT IF EXISTS "outbox_events_delivery_outcome_at_chk";--> statement-breakpoint
ALTER TABLE "app"."outbox_events"
  ADD CONSTRAINT "outbox_events_delivery_outcome_at_chk"
  CHECK (
    ("delivery_outcome" IS NULL AND "delivery_outcome_at" IS NULL)
    OR ("delivery_outcome" IS NOT NULL AND "delivery_outcome_at" IS NOT NULL)
  );--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "outbox_events_provider_message_id_idx"
  ON "app"."outbox_events" ("provider_message_id")
  WHERE "provider_message_id" IS NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."email_webhook_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "provider" text NOT NULL DEFAULT 'resend',
  "svix_id" text NOT NULL,
  "event_type" text NOT NULL,
  "provider_message_id" text,
  "email_normalized" text,
  "processing_status" text NOT NULL DEFAULT 'processed',
  "received_at" timestamptz NOT NULL DEFAULT now(),
  "processed_at" timestamptz,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT "email_webhook_events_provider_chk" CHECK ("provider" ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT "email_webhook_events_svix_id_chk" CHECK (
    length(btrim("svix_id")) >= 1 AND length("svix_id") <= 256
  ),
  CONSTRAINT "email_webhook_events_event_type_chk" CHECK (
    "event_type" ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'
    AND length("event_type") <= 128
  ),
  CONSTRAINT "email_webhook_events_provider_message_id_chk" CHECK (
    "provider_message_id" IS NULL
    OR (
      length(btrim("provider_message_id")) >= 1
      AND length("provider_message_id") <= 128
      AND "provider_message_id" ~ '^[A-Za-z0-9._:-]+$'
    )
  ),
  CONSTRAINT "email_webhook_events_email_norm_chk" CHECK (
    "email_normalized" IS NULL
    OR (
      "email_normalized" = lower(btrim("email_normalized"))
      AND position('@' in "email_normalized") > 1
      AND length("email_normalized") <= 320
    )
  ),
  CONSTRAINT "email_webhook_events_status_chk" CHECK (
    "processing_status" IN (
      'processed',
      'ignored_duplicate',
      'ignored_unhandled',
      'rejected_schema'
    )
  ),
  CONSTRAINT "email_webhook_events_metadata_chk" CHECK (
    jsonb_typeof("metadata_json") = 'object'
    AND octet_length("metadata_json"::text) <= 8192
  ),
  CONSTRAINT "email_webhook_events_processed_at_chk" CHECK (
    "processed_at" IS NULL OR "processed_at" >= "received_at"
  )
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "email_webhook_events_provider_svix_uidx"
  ON "app"."email_webhook_events" ("provider", "svix_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_webhook_events_message_idx"
  ON "app"."email_webhook_events" ("provider_message_id")
  WHERE "provider_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_webhook_events_received_idx"
  ON "app"."email_webhook_events" ("received_at" DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."email_suppressions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email_normalized" text NOT NULL,
  "reason" text NOT NULL,
  "source_svix_id" text,
  "provider_message_id" text,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deactivated_at" timestamptz,
  CONSTRAINT "email_suppressions_email_norm_chk" CHECK (
    "email_normalized" = lower(btrim("email_normalized"))
    AND position('@' in "email_normalized") > 1
    AND length("email_normalized") <= 320
  ),
  CONSTRAINT "email_suppressions_reason_chk" CHECK (
    "reason" IN ('bounce', 'complaint', 'suppressed', 'suppression_added')
  ),
  CONSTRAINT "email_suppressions_source_svix_chk" CHECK (
    "source_svix_id" IS NULL
    OR (length(btrim("source_svix_id")) >= 1 AND length("source_svix_id") <= 256)
  ),
  CONSTRAINT "email_suppressions_provider_message_id_chk" CHECK (
    "provider_message_id" IS NULL
    OR (
      length(btrim("provider_message_id")) >= 1
      AND length("provider_message_id") <= 128
      AND "provider_message_id" ~ '^[A-Za-z0-9._:-]+$'
    )
  ),
  CONSTRAINT "email_suppressions_lifecycle_chk" CHECK (
    ("active" = true AND "deactivated_at" IS NULL)
    OR ("active" = false AND "deactivated_at" IS NOT NULL AND "deactivated_at" >= "created_at")
  )
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "email_suppressions_email_active_uidx"
  ON "app"."email_suppressions" ("email_normalized")
  WHERE "active" = true;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_suppressions_email_idx"
  ON "app"."email_suppressions" ("email_normalized");--> statement-breakpoint
