-- Phase 8 Final Review Hardening:
-- 1. Decouple messaging_config from provisional 90-day active-message deletion default
--    (fail-closed message_body_purge_enabled = false, default_retention_days nullable).
-- 2. Add explicit target_conversation_id binding on investigation_access_grants so
--    private_messages grants cannot be reused across unrelated conversations.

ALTER TABLE "app"."messaging_config"
  ALTER COLUMN "default_retention_days" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "app"."messaging_config"
  ALTER COLUMN "default_retention_days" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "app"."messaging_config"
  ADD COLUMN IF NOT EXISTS "message_body_purge_enabled" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "app"."messaging_config"
  DROP CONSTRAINT IF EXISTS "messaging_config_bounds_chk";
--> statement-breakpoint
ALTER TABLE "app"."messaging_config"
  ADD CONSTRAINT "messaging_config_bounds_chk" CHECK (
    "max_group_participants" BETWEEN 2 AND 100 AND
    "max_group_invites_per_day" BETWEEN 1 AND 200 AND
    "max_ws_connections_per_user" BETWEEN 1 AND 20 AND
    "max_im_body_chars" BETWEEN 200 AND 16000 AND
    "max_mail_body_chars" BETWEEN 500 AND 32000 AND
    "max_attachments_per_message" BETWEEN 0 AND 4 AND
    ("default_retention_days" IS NULL OR "default_retention_days" BETWEEN 1 AND 3650)
  );
--> statement-breakpoint
UPDATE "app"."messaging_config"
SET "default_retention_days" = NULL,
    "message_body_purge_enabled" = false
WHERE "change_reason" = 'phase8_provisional_default'
   OR ("default_retention_days" = 90 AND "version" = 1);
--> statement-breakpoint

ALTER TABLE "app"."investigation_access_grants"
  ADD COLUMN IF NOT EXISTS "target_conversation_id" uuid REFERENCES "app"."conversations"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "investigation_grants_conv_idx"
  ON "app"."investigation_access_grants" ("target_conversation_id")
  WHERE "target_conversation_id" IS NOT NULL AND "revoked_at" IS NULL;
