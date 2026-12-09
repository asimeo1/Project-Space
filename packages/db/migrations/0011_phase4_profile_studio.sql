-- Phase 4: Advanced Profile Studio, Starter Retro Asset Catalogue, Drafts,
-- Immutable Revisions, Layout Imports & Isolated Sandbox Render Bundles.
-- Forward-only migration (local/CI only; hosted Supabase untouched).
-- Adds 7 tables in dedicated schema `app` (60 total app tables, 0 public tables).

CREATE TABLE "app"."profile_layout_assets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "asset_type" text NOT NULL,
  "category" text NOT NULL,
  "aesthetic" text NOT NULL,
  "dominant_color" text NOT NULL,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "storage_key" text,
  "preview_spec" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "mime_type" text,
  "width" integer,
  "height" integer,
  "is_seamless" boolean DEFAULT false NOT NULL,
  "source_type" text NOT NULL,
  "license_spdx" text NOT NULL,
  "creator_attribution" text NOT NULL,
  "attribution_text" text DEFAULT '' NOT NULL,
  "asset_version" integer DEFAULT 1 NOT NULL,
  "moderation_status" text DEFAULT 'approved' NOT NULL,
  "availability_status" text DEFAULT 'active' NOT NULL,
  "entitlement_tier" text DEFAULT 'free' NOT NULL,
  "metadata_jsonb" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "profile_layout_assets_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9_-]{2,80}$'),
  CONSTRAINT "profile_layout_assets_name_chk" CHECK (length(trim("name")) BETWEEN 1 AND 120),
  CONSTRAINT "profile_layout_assets_type_chk" CHECK (
    "asset_type" IN (
      'pattern',
      'background_image',
      'pixel_background',
      'gradient',
      'palette',
      'border',
      'divider',
      'stamp',
      'sticker',
      'font'
    )
  ),
  CONSTRAINT "profile_layout_assets_source_chk" CHECK (
    "source_type" IN (
      'platform_original',
      'platform_generated',
      'public_domain',
      'licensed_third_party',
      'user_uploaded'
    )
  ),
  CONSTRAINT "profile_layout_assets_mod_status_chk" CHECK (
    "moderation_status" IN ('pending', 'approved', 'rejected', 'quarantined')
  ),
  CONSTRAINT "profile_layout_assets_avail_chk" CHECK (
    "availability_status" IN ('active', 'retired', 'revoked')
  ),
  CONSTRAINT "profile_layout_assets_tier_chk" CHECK (
    "entitlement_tier" IN ('free', 'achievement', 'rare', 'pro_supporter', 'seasonal', 'official')
  ),
  CONSTRAINT "profile_layout_assets_version_chk" CHECK ("asset_version" >= 1),
  CONSTRAINT "profile_layout_assets_tags_arr_chk" CHECK (jsonb_typeof("tags") = 'array'),
  CONSTRAINT "profile_layout_assets_preview_obj_chk" CHECK (jsonb_typeof("preview_spec") = 'object'),
  CONSTRAINT "profile_layout_assets_meta_obj_chk" CHECK (jsonb_typeof("metadata_jsonb") = 'object'),
  CONSTRAINT "profile_layout_assets_dims_chk" CHECK (
    ("width" IS NULL OR "width" BETWEEN 1 AND 4096)
    AND ("height" IS NULL OR "height" BETWEEN 1 AND 4096)
  )
);
--> statement-breakpoint
CREATE INDEX "profile_layout_assets_browse_idx"
  ON "app"."profile_layout_assets" ("availability_status", "moderation_status", "asset_type", "category");
--> statement-breakpoint
CREATE INDEX "profile_layout_assets_aesthetic_idx"
  ON "app"."profile_layout_assets" ("aesthetic", "dominant_color");
--> statement-breakpoint

CREATE TABLE "app"."user_favorite_assets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "asset_id" uuid NOT NULL REFERENCES "app"."profile_layout_assets"("id") ON DELETE CASCADE,
  "is_favorite" boolean DEFAULT true NOT NULL,
  "last_used_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "user_favorite_assets_pair_uniq" UNIQUE ("user_id", "asset_id")
);
--> statement-breakpoint
CREATE INDEX "user_favorite_assets_user_fav_idx"
  ON "app"."user_favorite_assets" ("user_id", "is_favorite", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX "user_favorite_assets_user_recent_idx"
  ON "app"."user_favorite_assets" ("user_id", "last_used_at" DESC)
  WHERE "last_used_at" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE "app"."profile_layout_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "revision_number" integer NOT NULL,
  "change_summary" text DEFAULT '' NOT NULL,
  "editor_mode" text DEFAULT 'visual' NOT NULL,
  "canonical_document_json" jsonb NOT NULL,
  "html_source" text DEFAULT '' NOT NULL,
  "css_source" text DEFAULT '' NOT NULL,
  "sanitized_html" text DEFAULT '' NOT NULL,
  "sanitized_css" text DEFAULT '' NOT NULL,
  "asset_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "security_policy_version" text NOT NULL,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text DEFAULT 'pending_moderation' NOT NULL,
  "legal_hold" boolean DEFAULT false NOT NULL,
  "retention_expires_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "published_at" timestamptz,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "profile_layout_revisions_user_rev_uniq" UNIQUE ("user_id", "revision_number"),
  CONSTRAINT "profile_layout_revisions_rev_num_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "profile_layout_revisions_summary_chk" CHECK (length("change_summary") <= 240),
  CONSTRAINT "profile_layout_revisions_mode_chk" CHECK (
    "editor_mode" IN ('visual', 'hybrid', 'custom_code')
  ),
  CONSTRAINT "profile_layout_revisions_doc_obj_chk" CHECK (
    jsonb_typeof("canonical_document_json") = 'object'
  ),
  CONSTRAINT "profile_layout_revisions_refs_arr_chk" CHECK (
    jsonb_typeof("asset_refs_json") = 'array'
  ),
  CONSTRAINT "profile_layout_revisions_html_cap_chk" CHECK (octet_length("html_source") <= 65536),
  CONSTRAINT "profile_layout_revisions_css_cap_chk" CHECK (octet_length("css_source") <= 49152),
  CONSTRAINT "profile_layout_revisions_policy_ver_chk" CHECK (
    length(trim("security_policy_version")) BETWEEN 3 AND 64
  ),
  CONSTRAINT "profile_layout_revisions_status_chk" CHECK (
    "status" IN (
      'pending_security_validation',
      'pending_moderation',
      'approved_published',
      'approved_archived',
      'rejected',
      'quarantined',
      'superseded'
    )
  )
);
--> statement-breakpoint
CREATE INDEX "profile_layout_revisions_user_created_idx"
  ON "app"."profile_layout_revisions" ("user_id", "revision_number" DESC);
--> statement-breakpoint
CREATE INDEX "profile_layout_revisions_mod_item_idx"
  ON "app"."profile_layout_revisions" ("moderation_item_id")
  WHERE "moderation_item_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "profile_layout_revisions_retention_idx"
  ON "app"."profile_layout_revisions" ("retention_expires_at")
  WHERE "legal_hold" = false AND "retention_expires_at" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE "app"."profile_layouts" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "published_revision_id" uuid REFERENCES "app"."profile_layout_revisions"("id") ON DELETE SET NULL,
  "published_revision_number" integer DEFAULT 0 NOT NULL,
  "latest_revision_number" integer DEFAULT 0 NOT NULL,
  "has_custom_layout" boolean DEFAULT false NOT NULL,
  "protected_region_hints_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "fallback_enforced_reason" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "profile_layouts_rev_nums_chk" CHECK (
    "published_revision_number" >= 0 AND "latest_revision_number" >= "published_revision_number"
  ),
  CONSTRAINT "profile_layouts_hints_obj_chk" CHECK (
    jsonb_typeof("protected_region_hints_json") = 'object'
  )
);
--> statement-breakpoint

CREATE TABLE "app"."profile_layout_drafts" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "draft_version" integer DEFAULT 1 NOT NULL,
  "editor_mode" text DEFAULT 'visual' NOT NULL,
  "canonical_document_json" jsonb NOT NULL,
  "html_source" text DEFAULT '' NOT NULL,
  "css_source" text DEFAULT '' NOT NULL,
  "asset_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "last_validation_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "base_revision_id" uuid REFERENCES "app"."profile_layout_revisions"("id") ON DELETE SET NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "profile_layout_drafts_ver_chk" CHECK ("draft_version" >= 1),
  CONSTRAINT "profile_layout_drafts_mode_chk" CHECK (
    "editor_mode" IN ('visual', 'hybrid', 'custom_code')
  ),
  CONSTRAINT "profile_layout_drafts_doc_obj_chk" CHECK (
    jsonb_typeof("canonical_document_json") = 'object'
  ),
  CONSTRAINT "profile_layout_drafts_refs_arr_chk" CHECK (
    jsonb_typeof("asset_refs_json") = 'array'
  ),
  CONSTRAINT "profile_layout_drafts_val_obj_chk" CHECK (
    jsonb_typeof("last_validation_json") = 'object'
  ),
  CONSTRAINT "profile_layout_drafts_html_cap_chk" CHECK (octet_length("html_source") <= 65536),
  CONSTRAINT "profile_layout_drafts_css_cap_chk" CHECK (octet_length("css_source") <= 49152)
);
--> statement-breakpoint

CREATE TABLE "app"."profile_layout_imports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "source_origin_hint" text DEFAULT 'manual_paste' NOT NULL,
  "raw_html_size_bytes" integer DEFAULT 0 NOT NULL,
  "raw_css_size_bytes" integer DEFAULT 0 NOT NULL,
  "diagnostics_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "applied_to_draft_at" timestamptz,
  "legal_hold" boolean DEFAULT false NOT NULL,
  "retention_expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "profile_layout_imports_hint_chk" CHECK (length("source_origin_hint") BETWEEN 1 AND 80),
  CONSTRAINT "profile_layout_imports_sizes_chk" CHECK (
    "raw_html_size_bytes" >= 0 AND "raw_css_size_bytes" >= 0
  ),
  CONSTRAINT "profile_layout_imports_diag_obj_chk" CHECK (
    jsonb_typeof("diagnostics_json") = 'object'
  ),
  CONSTRAINT "profile_layout_imports_ret_chk" CHECK ("retention_expires_at" > "created_at")
);
--> statement-breakpoint
CREATE INDEX "profile_layout_imports_user_created_idx"
  ON "app"."profile_layout_imports" ("user_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "profile_layout_imports_retention_idx"
  ON "app"."profile_layout_imports" ("retention_expires_at")
  WHERE "legal_hold" = false;
--> statement-breakpoint

CREATE TABLE "app"."sandbox_render_bundles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "viewer_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "target_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "source_kind" text NOT NULL,
  "revision_id" uuid REFERENCES "app"."profile_layout_revisions"("id") ON DELETE SET NULL,
  "sanitized_html" text NOT NULL,
  "sanitized_css" text NOT NULL,
  "resolved_asset_urls_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "security_policy_version" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "sandbox_render_bundles_token_hash_chk" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "sandbox_render_bundles_kind_chk" CHECK (
    "source_kind" IN ('draft_preview', 'revision_preview', 'published')
  ),
  CONSTRAINT "sandbox_render_bundles_urls_obj_chk" CHECK (
    jsonb_typeof("resolved_asset_urls_json") = 'object'
  ),
  CONSTRAINT "sandbox_render_bundles_exp_chk" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE INDEX "sandbox_render_bundles_exp_idx"
  ON "app"."sandbox_render_bundles" ("expires_at");
--> statement-breakpoint
CREATE INDEX "sandbox_render_bundles_target_idx"
  ON "app"."sandbox_render_bundles" ("target_user_id", "created_at" DESC);
