-- Phase 13 — Final Platform Assurance (local/CI only; hosted Supabase untouched)
-- Additive forward migration: controlled launch invites + age-assurance session records.
-- Does NOT enable public registration, activate finance, apply hosted migrations, or send real email.

CREATE TABLE IF NOT EXISTS "app"."launch_invites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "token_hash" text NOT NULL,
  "email_normalized" text,
  "label" text,
  "max_uses" integer NOT NULL DEFAULT 1,
  "use_count" integer NOT NULL DEFAULT 0,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "revoked_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "notes" text,
  CONSTRAINT "launch_invites_token_hash_sha256_chk" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "launch_invites_email_norm_chk" CHECK (
    "email_normalized" IS NULL
    OR ("email_normalized" = lower(btrim("email_normalized")) AND position('@' in "email_normalized") > 1)
  ),
  CONSTRAINT "launch_invites_max_uses_chk" CHECK ("max_uses" >= 1 AND "max_uses" <= 10000),
  CONSTRAINT "launch_invites_use_count_chk" CHECK ("use_count" >= 0 AND "use_count" <= "max_uses"),
  CONSTRAINT "launch_invites_lifecycle_chk" CHECK (
    "expires_at" > "created_at"
    AND ("revoked_at" IS NULL OR "revoked_at" >= "created_at")
  ),
  CONSTRAINT "launch_invites_label_chk" CHECK (
    "label" IS NULL OR (length(btrim("label")) >= 1 AND length("label") <= 120)
  ),
  CONSTRAINT "launch_invites_notes_chk" CHECK (
    "notes" IS NULL OR length("notes") <= 2000
  )
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "launch_invites_token_hash_uidx"
  ON "app"."launch_invites" ("token_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "launch_invites_email_idx"
  ON "app"."launch_invites" ("email_normalized");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "launch_invites_expires_idx"
  ON "app"."launch_invites" ("expires_at");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."launch_invite_redemptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "invite_id" uuid NOT NULL REFERENCES "app"."launch_invites"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "redeemed_at" timestamptz NOT NULL DEFAULT now(),
  "request_id" text,
  CONSTRAINT "launch_invite_redemptions_request_id_chk" CHECK (
    "request_id" IS NULL OR "request_id" ~ '^[A-Za-z0-9._:-]{1,128}$'
  )
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "launch_invite_redemptions_user_uidx"
  ON "app"."launch_invite_redemptions" ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "launch_invite_redemptions_invite_idx"
  ON "app"."launch_invite_redemptions" ("invite_id", "redeemed_at" DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."age_assurance_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "provider_session_ref" text,
  "status" text NOT NULL DEFAULT 'created',
  "result_age_band" text,
  "expires_at" timestamptz NOT NULL,
  "completed_at" timestamptz,
  "callback_nonce_hash" text,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "age_assurance_sessions_provider_chk" CHECK (
    "provider" ~ '^[a-z][a-z0-9_]{1,63}$'
  ),
  CONSTRAINT "age_assurance_sessions_status_chk" CHECK ("status" IN (
    'created', 'pending', 'completed', 'failed', 'expired', 'revoked', 'manual_review'
  )),
  CONSTRAINT "age_assurance_sessions_age_band_chk" CHECK (
    "result_age_band" IS NULL OR "result_age_band" IN (
      'under_minimum', '16_17', '18_plus', 'unable_to_verify'
    )
  ),
  CONSTRAINT "age_assurance_sessions_nonce_chk" CHECK (
    "callback_nonce_hash" IS NULL OR "callback_nonce_hash" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "age_assurance_sessions_metadata_chk" CHECK (
    jsonb_typeof("metadata_json") = 'object' AND octet_length("metadata_json"::text) <= 8192
  ),
  CONSTRAINT "age_assurance_sessions_lifecycle_chk" CHECK (
    "expires_at" > "created_at"
    AND ("completed_at" IS NULL OR "completed_at" >= "created_at")
  )
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "age_assurance_sessions_user_idx"
  ON "app"."age_assurance_sessions" ("user_id", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "age_assurance_sessions_status_idx"
  ON "app"."age_assurance_sessions" ("status", "expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "age_assurance_sessions_provider_ref_uidx"
  ON "app"."age_assurance_sessions" ("provider", "provider_session_ref")
  WHERE "provider_session_ref" IS NOT NULL;
