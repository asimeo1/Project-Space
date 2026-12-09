-- Phase 4 Security Closure: Sandbox bundle revocation, session binding,
-- asset reference tracking, and worker promotion eligibility hardening.
-- Forward-only migration (local/CI only; hosted Supabase untouched).

ALTER TABLE "app"."sandbox_render_bundles"
  ADD COLUMN "revoked_at" timestamptz,
  ADD COLUMN "owner_session_id" uuid REFERENCES "app"."sessions"("id") ON DELETE SET NULL,
  ADD COLUMN "asset_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "app"."sandbox_render_bundles"
  ADD CONSTRAINT "sandbox_render_bundles_asset_refs_arr_chk"
  CHECK (jsonb_typeof("asset_refs_json") = 'array');
--> statement-breakpoint
CREATE INDEX "sandbox_render_bundles_active_target_idx"
  ON "app"."sandbox_render_bundles" ("target_user_id", "created_at" DESC)
  WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "sandbox_render_bundles_owner_session_idx"
  ON "app"."sandbox_render_bundles" ("owner_session_id")
  WHERE "owner_session_id" IS NOT NULL AND "revoked_at" IS NULL;
