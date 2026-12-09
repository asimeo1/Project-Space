-- Phase 1G — Final Foundation Security Audit Remediation (Forward-Only Local/CI Migration)
-- Preserves migrations 0000–0007 verbatim; operates strictly within dedicated schema `app`.
-- 1. Extends `app.investigation_access_grants` resource_scope CHECK to include `'moderation_evidence'` (P1G-03).
-- 2. Adds legal preservation hold columns & constraints on `app.account_abuse_signals` and
--    legal-hold audit attribution columns on `app.moderation_evidence_items` for bounded retention purges (P1G-05).
-- 3. Adds partial retention purge indexes excluding legally held rows for bounded worker batch scans.

ALTER TABLE "app"."investigation_access_grants"
  DROP CONSTRAINT IF EXISTS "investigation_grants_scope_chk";
--> statement-breakpoint
ALTER TABLE "app"."investigation_access_grants"
  ADD CONSTRAINT "investigation_grants_scope_chk"
  CHECK ("resource_scope" IN ('moderation_evidence', 'private_messages', 'age_assurance_evidence', 'security_records'));
--> statement-breakpoint

ALTER TABLE "app"."moderation_evidence_items"
  ADD COLUMN IF NOT EXISTS "legal_hold_reason" text,
  ADD COLUMN IF NOT EXISTS "legal_hold_set_by_user_id" uuid,
  ADD COLUMN IF NOT EXISTS "legal_hold_set_at" timestamp with time zone;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'moderation_evidence_items_legal_hold_set_by_fk'
  ) THEN
    ALTER TABLE "app"."moderation_evidence_items"
      ADD CONSTRAINT "moderation_evidence_items_legal_hold_set_by_fk"
      FOREIGN KEY ("legal_hold_set_by_user_id") REFERENCES "app"."users"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'moderation_evidence_items_legal_hold_reason_chk'
  ) THEN
    ALTER TABLE "app"."moderation_evidence_items"
      ADD CONSTRAINT "moderation_evidence_items_legal_hold_reason_chk"
      CHECK ("legal_hold_reason" IS NULL OR length(btrim("legal_hold_reason")) BETWEEN 5 AND 500);
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "moderation_evidence_items_purge_due_idx"
  ON "app"."moderation_evidence_items" ("retention_expires_at")
  WHERE "purged_at" IS NULL AND "legal_hold" = false;
--> statement-breakpoint

ALTER TABLE "app"."account_abuse_signals"
  ADD COLUMN IF NOT EXISTS "legal_hold" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "legal_hold_reason" text,
  ADD COLUMN IF NOT EXISTS "legal_hold_set_by_user_id" uuid,
  ADD COLUMN IF NOT EXISTS "legal_hold_set_at" timestamp with time zone;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'account_abuse_signals_legal_hold_set_by_fk'
  ) THEN
    ALTER TABLE "app"."account_abuse_signals"
      ADD CONSTRAINT "account_abuse_signals_legal_hold_set_by_fk"
      FOREIGN KEY ("legal_hold_set_by_user_id") REFERENCES "app"."users"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'account_abuse_signals_legal_hold_reason_chk'
  ) THEN
    ALTER TABLE "app"."account_abuse_signals"
      ADD CONSTRAINT "account_abuse_signals_legal_hold_reason_chk"
      CHECK ("legal_hold_reason" IS NULL OR length(btrim("legal_hold_reason")) BETWEEN 5 AND 500);
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "account_abuse_signals_purge_due_idx"
  ON "app"."account_abuse_signals" ("retention_expires_at")
  WHERE "legal_hold" = false;
