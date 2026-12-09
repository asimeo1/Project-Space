-- Phase 1C Stage 1C.3: Add dedicated `email_change_verification` token purpose with
-- immutable target-email binding to prevent cross-purpose and cross-email token confusion.
-- Local/CI migration only; preserves 0000-0004 unchanged and stays strictly within schema `app`.

ALTER TABLE "app"."account_tokens"
  DROP CONSTRAINT IF EXISTS "account_tokens_purpose_chk";
--> statement-breakpoint
ALTER TABLE "app"."account_tokens"
  ADD CONSTRAINT "account_tokens_purpose_chk"
  CHECK ("purpose" IN ('email_verification', 'email_change_verification', 'password_recovery', 'account_recovery'));
--> statement-breakpoint
ALTER TABLE "app"."account_tokens"
  DROP CONSTRAINT IF EXISTS "account_tokens_email_binding_chk";
--> statement-breakpoint
ALTER TABLE "app"."account_tokens"
  ADD CONSTRAINT "account_tokens_email_binding_chk"
  CHECK (
    "purpose" NOT IN ('email_verification', 'email_change_verification')
    OR (
      "target_email_id" IS NOT NULL
      AND "target_email_normalized" IS NOT NULL
      AND "target_email_normalized" = lower(btrim("target_email_normalized"))
      AND position('@' IN "target_email_normalized") > 1
    )
  );
