-- Launch prep — dedicated underage-account report/moderation category (local/CI only).
-- Additive forward migration. Does NOT auto-ban on report; does NOT change hosted Supabase.
-- Extends moderation_cases violation catalogue; reporter/target duplicate coalesce is application-layer.

ALTER TABLE "app"."moderation_cases"
  DROP CONSTRAINT IF EXISTS "moderation_cases_violation_category_chk";--> statement-breakpoint

ALTER TABLE "app"."moderation_cases"
  ADD CONSTRAINT "moderation_cases_violation_category_chk" CHECK ("violation_category" IN (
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
    'underage_account',
    'other_policy'
  ));--> statement-breakpoint

-- Supporting index for staff queue filters and duplicate coalesce lookups (category + target + time).
CREATE INDEX IF NOT EXISTS "moderation_reports_underage_target_created_idx"
  ON "app"."moderation_reports" ("target_user_id", "created_at" DESC)
  WHERE "category" = 'underage_account';--> statement-breakpoint
