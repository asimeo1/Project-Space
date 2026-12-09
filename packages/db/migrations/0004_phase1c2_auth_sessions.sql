-- Phase 1C Stage 1C.2 forward migration: session scope, re-authentication tracking,
-- safe device summary, approximate country metadata, and active-session listing index.
-- Preserves migrations 0000-0003 verbatim and operates strictly within the dedicated `app` schema.

ALTER TABLE "app"."sessions"
  ADD COLUMN "session_scope" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint

ALTER TABLE "app"."sessions"
  ADD COLUMN "last_reauthenticated_at" timestamp with time zone;--> statement-breakpoint

UPDATE "app"."sessions"
SET "last_reauthenticated_at" = "created_at"
WHERE "last_reauthenticated_at" IS NULL;--> statement-breakpoint

ALTER TABLE "app"."sessions"
  ADD COLUMN "device_summary" text;--> statement-breakpoint

ALTER TABLE "app"."sessions"
  ADD COLUMN "country_approx" text;--> statement-breakpoint

ALTER TABLE "app"."sessions"
  ADD CONSTRAINT "sessions_scope_chk"
    CHECK ("session_scope" IN ('standard', 'restricted_appeals')),
  ADD CONSTRAINT "sessions_reauth_chk"
    CHECK ("last_reauthenticated_at" IS NULL OR "last_reauthenticated_at" >= "created_at"),
  ADD CONSTRAINT "sessions_device_summary_chk"
    CHECK (
      "device_summary" IS NULL
      OR (length(btrim("device_summary")) >= 1 AND length("device_summary") <= 128)
    ),
  ADD CONSTRAINT "sessions_country_approx_chk"
    CHECK (
      "country_approx" IS NULL
      OR "country_approx" ~ '^[A-Z]{2}$'
    );--> statement-breakpoint

CREATE INDEX "sessions_user_active_created_idx"
  ON "app"."sessions" USING btree ("user_id", "created_at" DESC)
  WHERE "revoked_at" IS NULL;
