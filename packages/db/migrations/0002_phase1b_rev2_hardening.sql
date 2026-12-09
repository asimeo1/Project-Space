-- Phase 1B Revision 2 Final Hardening forward migration (REV1-01, REV1-05)
-- Preserves 0000_famous_mongoose.sql and 0001_phase1b_rev1_hardening.sql untouched.

ALTER TABLE "user_age_state" DROP CONSTRAINT IF EXISTS "user_age_state_restrictions_obj_chk";--> statement-breakpoint
ALTER TABLE "age_assurance_records" ADD CONSTRAINT "age_assurance_records_id_user_status_uniq" UNIQUE("id","user_id","status");--> statement-breakpoint
ALTER TABLE "user_age_state" ADD COLUMN "verified_assurance_record_id" uuid;--> statement-breakpoint

-- Safely backfill verified_assurance_record_id from the latest verified record for the same user, if any.
UPDATE "user_age_state" AS uas
SET "verified_assurance_record_id" = (
  SELECT aar."id"
  FROM "age_assurance_records" AS aar
  WHERE aar."user_id" = uas."user_id" AND aar."status" = 'verified'
  ORDER BY aar."created_at" DESC, aar."id" DESC
  LIMIT 1
)
WHERE uas."age_assurance_status" = 'verified' AND uas."verified_assurance_record_id" IS NULL;--> statement-breakpoint

-- Fail closed any legacy verified row that lacks a supporting verified age_assurance_records row.
UPDATE "user_age_state"
SET
  "age_assurance_status" = 'manual_review',
  "age_eligibility" = CASE WHEN "age_eligibility" = 'rejected_underage' THEN 'rejected_underage' ELSE 'unresolved' END,
  "age_band" = CASE WHEN "age_eligibility" = 'rejected_underage' THEN 'underage' ELSE 'unknown' END,
  "manual_age_lock" = true,
  "verified_assurance_record_id" = NULL
WHERE "age_assurance_status" = 'verified' AND "verified_assurance_record_id" IS NULL;--> statement-breakpoint

-- Fail closed any legacy failed/manual_review row marked eligible_16_plus.
UPDATE "user_age_state"
SET
  "age_eligibility" = 'unresolved',
  "age_band" = 'unknown'
WHERE "age_assurance_status" IN ('failed','manual_review') AND "age_eligibility" = 'eligible_16_plus';--> statement-breakpoint

-- Normalize any non-boolean or policy-violating legacy age_restrictions rows to strict fail-closed booleans.
UPDATE "user_age_state"
SET "age_restrictions" = '{"allowPublicShowcase":false,"allowSearchIndexing":false,"allowUnsolicitedAdultMessages":false,"allowPublicSocialHandles":false,"allowAdultCapabilities":false}'::jsonb
WHERE
  jsonb_typeof("age_restrictions") <> 'object'
  OR ("age_restrictions" - ARRAY['allowAdultCapabilities','allowPublicShowcase','allowSearchIndexing','allowUnsolicitedAdultMessages','allowPublicSocialHandles']) <> '{}'::jsonb
  OR COALESCE(jsonb_typeof("age_restrictions" -> 'allowAdultCapabilities'), '') <> 'boolean'
  OR COALESCE(jsonb_typeof("age_restrictions" -> 'allowPublicShowcase'), '') <> 'boolean'
  OR COALESCE(jsonb_typeof("age_restrictions" -> 'allowSearchIndexing'), '') <> 'boolean'
  OR COALESCE(jsonb_typeof("age_restrictions" -> 'allowUnsolicitedAdultMessages'), '') <> 'boolean'
  OR COALESCE(jsonb_typeof("age_restrictions" -> 'allowPublicSocialHandles'), '') <> 'boolean'
  OR NOT (
    "manual_age_lock" = false
    AND "age_eligibility" = 'eligible_16_plus'
    AND "age_band" = 'adult'
    AND "age_assurance_status" = 'verified'
    AND "verified_assurance_record_id" IS NOT NULL
  );--> statement-breakpoint

ALTER TABLE "user_age_state" ADD CONSTRAINT "user_age_state_verified_assurance_fk" FOREIGN KEY ("verified_assurance_record_id","user_id","age_assurance_status") REFERENCES "public"."age_assurance_records"("id","user_id","status") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "user_age_state" ADD CONSTRAINT "user_age_state_assurance_consistency_chk" CHECK (("user_age_state"."age_assurance_status" not in ('failed','manual_review')) or ("user_age_state"."age_eligibility" in ('rejected_underage','unresolved')));--> statement-breakpoint
ALTER TABLE "user_age_state" ADD CONSTRAINT "user_age_state_verified_record_chk" CHECK (("user_age_state"."age_assurance_status" = 'verified' and "user_age_state"."verified_assurance_record_id" is not null) or ("user_age_state"."age_assurance_status" <> 'verified' and "user_age_state"."verified_assurance_record_id" is null));--> statement-breakpoint
ALTER TABLE "user_age_state" ADD CONSTRAINT "user_age_state_restrictions_obj_chk" CHECK (jsonb_typeof("user_age_state"."age_restrictions") = 'object' and ("user_age_state"."age_restrictions" - ARRAY['allowAdultCapabilities','allowPublicShowcase','allowSearchIndexing','allowUnsolicitedAdultMessages','allowPublicSocialHandles']) = '{}'::jsonb and coalesce(jsonb_typeof("user_age_state"."age_restrictions" -> 'allowAdultCapabilities'), '') = 'boolean' and coalesce(jsonb_typeof("user_age_state"."age_restrictions" -> 'allowPublicShowcase'), '') = 'boolean' and coalesce(jsonb_typeof("user_age_state"."age_restrictions" -> 'allowSearchIndexing'), '') = 'boolean' and coalesce(jsonb_typeof("user_age_state"."age_restrictions" -> 'allowUnsolicitedAdultMessages'), '') = 'boolean' and coalesce(jsonb_typeof("user_age_state"."age_restrictions" -> 'allowPublicSocialHandles'), '') = 'boolean');--> statement-breakpoint
ALTER TABLE "user_age_state" ADD CONSTRAINT "user_age_state_restrictions_policy_chk" CHECK (("user_age_state"."manual_age_lock" = false and "user_age_state"."age_eligibility" = 'eligible_16_plus' and "user_age_state"."age_band" = 'adult' and "user_age_state"."age_assurance_status" = 'verified' and "user_age_state"."verified_assurance_record_id" is not null) or (coalesce("user_age_state"."age_restrictions" -> 'allowAdultCapabilities', 'null'::jsonb) = 'false'::jsonb and coalesce("user_age_state"."age_restrictions" -> 'allowPublicShowcase', 'null'::jsonb) = 'false'::jsonb and coalesce("user_age_state"."age_restrictions" -> 'allowSearchIndexing', 'null'::jsonb) = 'false'::jsonb and coalesce("user_age_state"."age_restrictions" -> 'allowUnsolicitedAdultMessages', 'null'::jsonb) = 'false'::jsonb and coalesce("user_age_state"."age_restrictions" -> 'allowPublicSocialHandles', 'null'::jsonb) = 'false'::jsonb));--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_request_id_chk" CHECK ("security_events"."request_id" is null or "security_events"."request_id" ~ '^[A-Za-z0-9._:-]{1,128}$');--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_ip_chk" CHECK ("security_events"."ip" is null or (length("security_events"."ip") <= 64 and "security_events"."ip" ~ '^[0-9A-Fa-f:.]{2,64}$'));--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_country_approx_chk" CHECK ("security_events"."country_approx" is null or "security_events"."country_approx" ~ '^[A-Z]{2}$');--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_request_id_chk" CHECK ("audit_logs"."request_id" is null or "audit_logs"."request_id" ~ '^[A-Za-z0-9._:-]{1,128}$');--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_source_context_chk" CHECK ("audit_logs"."source_context" is null or "audit_logs"."source_context" ~ '^[a-z0-9][a-z0-9._:/-]{0,127}$');--> statement-breakpoint
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_idempotency_key_chk" CHECK ("outbox_events"."idempotency_key" is null or "outbox_events"."idempotency_key" ~ '^[A-Za-z0-9._:-]{1,128}$');
