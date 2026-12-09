-- Phase 1D — RBAC, Investigation Boundaries, Mandatory Staff MFA & Staff Session Security
-- Local / CI forward-only migration ONLY. Preserves migrations 0000-0005 verbatim.
-- Operates strictly inside dedicated schema `app`. NEVER execute against hosted Supabase without owner approval.

-- 1. Extend app.mfa_factors with monotonic TOTP replay counter and authenticator label
ALTER TABLE "app"."mfa_factors"
  ADD COLUMN IF NOT EXISTS "last_used_totp_step" bigint,
  ADD COLUMN IF NOT EXISTS "label" text;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mfa_factors_totp_step_chk') THEN
    ALTER TABLE "app"."mfa_factors"
      ADD CONSTRAINT "mfa_factors_totp_step_chk"
      CHECK ("last_used_totp_step" IS NULL OR "last_used_totp_step" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mfa_factors_label_chk') THEN
    ALTER TABLE "app"."mfa_factors"
      ADD CONSTRAINT "mfa_factors_label_chk"
      CHECK ("label" IS NULL OR (length(btrim("label")) >= 1 AND length("label") <= 64));
  END IF;
END $$;
--> statement-breakpoint

-- 2. Purpose-bound short-lived MFA authentication / enrollment challenges
CREATE TABLE IF NOT EXISTS "app"."mfa_challenges" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "purpose" text NOT NULL,
  "token_hash" text NOT NULL,
  "attempt_count" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 5 NOT NULL,
  "password_verified_at" timestamptz DEFAULT now() NOT NULL,
  "redirect_to" text,
  "ip" text,
  "country_approx" text,
  "user_agent" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "mfa_challenges_purpose_chk" CHECK ("purpose" IN ('mfa_login_verify', 'mfa_enrollment_required')),
  CONSTRAINT "mfa_challenges_token_hash_sha256_chk" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mfa_challenges_attempts_chk" CHECK ("attempt_count" >= 0 AND "max_attempts" >= 1 AND "max_attempts" <= 20 AND "attempt_count" <= "max_attempts"),
  CONSTRAINT "mfa_challenges_redirect_chk" CHECK ("redirect_to" IS NULL OR length("redirect_to") <= 512),
  CONSTRAINT "mfa_challenges_country_approx_chk" CHECK ("country_approx" IS NULL OR "country_approx" ~ '^[A-Z]{2}$'),
  CONSTRAINT "mfa_challenges_lifecycle_chk" CHECK (
    "expires_at" > "created_at"
    AND ("consumed_at" IS NULL OR "consumed_at" >= "created_at")
    AND ("revoked_at" IS NULL OR "revoked_at" >= "created_at")
    AND NOT ("consumed_at" IS NOT NULL AND "revoked_at" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mfa_challenges_token_hash_uidx"
  ON "app"."mfa_challenges" ("token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mfa_challenges_user_active_idx"
  ON "app"."mfa_challenges" ("user_id", "expires_at")
  WHERE "consumed_at" IS NULL AND "revoked_at" IS NULL;
--> statement-breakpoint

-- 3. Staff session privilege tier & MFA verification timestamps on app.sessions
ALTER TABLE "app"."sessions"
  ADD COLUMN IF NOT EXISTS "session_privilege_tier" text DEFAULT 'user' NOT NULL,
  ADD COLUMN IF NOT EXISTS "mfa_verified_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_step_up_at" timestamptz;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_privilege_tier_chk') THEN
    ALTER TABLE "app"."sessions"
      ADD CONSTRAINT "sessions_privilege_tier_chk"
      CHECK ("session_privilege_tier" IN ('user', 'staff'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_staff_requires_mfa_chk') THEN
    ALTER TABLE "app"."sessions"
      ADD CONSTRAINT "sessions_staff_requires_mfa_chk"
      CHECK ("session_privilege_tier" <> 'staff' OR "mfa_verified_at" IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_mfa_verified_at_chk') THEN
    ALTER TABLE "app"."sessions"
      ADD CONSTRAINT "sessions_mfa_verified_at_chk"
      CHECK ("mfa_verified_at" IS NULL OR "mfa_verified_at" >= "created_at" - interval '15 minutes');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_last_step_up_at_chk') THEN
    ALTER TABLE "app"."sessions"
      ADD CONSTRAINT "sessions_last_step_up_at_chk"
      CHECK ("last_step_up_at" IS NULL OR "last_step_up_at" >= "created_at" - interval '15 minutes');
  END IF;
END $$;
--> statement-breakpoint

-- 4. Foundational case-based investigation access grants (preserves restricted access even for Owner/SuperAdmin)
CREATE TABLE IF NOT EXISTS "app"."investigation_access_grants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "case_ref" text NOT NULL,
  "grantee_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "granted_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "target_user_id" uuid REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "resource_scope" text NOT NULL,
  "purpose" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "revoked_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  CONSTRAINT "investigation_grants_case_ref_chk" CHECK ("case_ref" ~ '^[A-Za-z0-9._:-]{3,64}$'),
  CONSTRAINT "investigation_grants_scope_chk" CHECK ("resource_scope" IN ('private_messages', 'age_assurance_evidence', 'security_records')),
  CONSTRAINT "investigation_grants_purpose_chk" CHECK (length(btrim("purpose")) >= 10 AND length("purpose") <= 1000),
  CONSTRAINT "investigation_grants_lifecycle_chk" CHECK (
    "expires_at" > "created_at"
    AND ("revoked_at" IS NULL OR "revoked_at" >= "created_at")
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "investigation_grants_active_idx"
  ON "app"."investigation_access_grants" ("grantee_user_id", "resource_scope", "expires_at")
  WHERE "revoked_at" IS NULL;
