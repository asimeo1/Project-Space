-- Phase 5 Closure Hardening (Forward-Only Migration 0014 — Local/CI Only)
-- Supports atomic blast-radius revocation lookups across derived profile layouts & community layout assets,
-- and tracks whether a community layout application resulted in a published profile (anti-gaming).

ALTER TABLE "app"."community_layout_applications"
  ADD COLUMN IF NOT EXISTS "has_published_derived_profile" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "profile_layout_revisions_derived_layout_idx"
  ON "app"."profile_layout_revisions" ("derived_from_layout_id")
  WHERE "derived_from_layout_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "profile_layout_drafts_derived_layout_idx"
  ON "app"."profile_layout_drafts" ("derived_from_layout_id")
  WHERE "derived_from_layout_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "community_layout_revisions_assets_gin_idx"
  ON "app"."community_layout_revisions" USING GIN ("required_asset_slugs");
