-- Phase 5: Expanded Retro Asset Library (1,100+ verified original assets),
-- Curated Collections, Asset Versioning, Community & Official Layouts Library,
-- Qualified Applications, Favourites & Atomic Security Revocation Ledger.
-- Forward-only migration (local/CI only; hosted Supabase untouched).
-- Adds 9 tables in dedicated schema `app` (69 total app tables, 0 public tables).

-- 1. Expand app.profile_layout_assets with provenance, hashing, thumbnails & revocation columns
ALTER TABLE "app"."profile_layout_assets"
  ADD COLUMN "description" text DEFAULT '' NOT NULL,
  ADD COLUMN "sha256_hash" text,
  ADD COLUMN "thumbnail_storage_key" text,
  ADD COLUMN "license_evidence_url" text,
  ADD COLUMN "attribution_required" boolean DEFAULT false NOT NULL,
  ADD COLUMN "revocation_reason" text,
  ADD COLUMN "revoked_at" timestamptz,
  ADD COLUMN "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "app"."profile_layout_assets"
  DROP CONSTRAINT "profile_layout_assets_type_chk",
  ADD CONSTRAINT "profile_layout_assets_type_chk" CHECK (
    "asset_type" IN (
      'pattern',
      'background_image',
      'pixel_background',
      'texture',
      'gradient',
      'palette',
      'border',
      'divider',
      'stamp',
      'sticker',
      'font'
    )
  );
--> statement-breakpoint
ALTER TABLE "app"."profile_layout_assets"
  DROP CONSTRAINT "profile_layout_assets_source_chk",
  ADD CONSTRAINT "profile_layout_assets_source_chk" CHECK (
    "source_type" IN (
      'platform_original',
      'platform_generated',
      'public_domain',
      'licensed_third_party',
      'system_reference',
      'user_uploaded'
    )
  );
--> statement-breakpoint
ALTER TABLE "app"."profile_layout_assets"
  ADD CONSTRAINT "profile_layout_assets_sha256_chk" CHECK (
    "sha256_hash" IS NULL OR "sha256_hash" ~ '^[0-9a-f]{64}$'
  );
--> statement-breakpoint
CREATE INDEX "profile_layout_assets_tags_gin_idx"
  ON "app"."profile_layout_assets" USING GIN ("tags" jsonb_path_ops);
--> statement-breakpoint
CREATE INDEX "profile_layout_assets_catalog_idx"
  ON "app"."profile_layout_assets" (
    "availability_status",
    "moderation_status",
    "asset_type",
    "category",
    "aesthetic"
  );
--> statement-breakpoint

-- 2. Expand app.moderation_items content_type allowlist for Phase 5 submissions
ALTER TABLE "app"."moderation_items"
  DROP CONSTRAINT "moderation_items_content_type_chk",
  ADD CONSTRAINT "moderation_items_content_type_chk" CHECK (
    "content_type" IN (
      'username',
      'display_name',
      'profile_bio',
      'profile_interests',
      'profile_custom_section',
      'profile_layout_html_css',
      'community_layout_submission',
      'studio_asset_submission',
      'post',
      'comment',
      'private_message',
      'group_message',
      'blog',
      'bulletin',
      'forum_topic',
      'forum_reply',
      'group_description',
      'image_upload',
      'caption',
      'hashtag',
      'other_ugc'
    )
  );
--> statement-breakpoint

-- 3. Extensible creative categories (assets + community layouts)
CREATE TABLE "app"."creative_categories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "label" text NOT NULL,
  "scope" text NOT NULL DEFAULT 'both',
  "description" text NOT NULL DEFAULT '',
  "sort_order" integer NOT NULL DEFAULT 100,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "creative_categories_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9_-]{1,60}$'),
  CONSTRAINT "creative_categories_scope_chk" CHECK ("scope" IN ('asset', 'layout', 'both'))
);
--> statement-breakpoint
CREATE INDEX "creative_categories_scope_order_idx"
  ON "app"."creative_categories" ("scope", "is_active", "sort_order" ASC);
--> statement-breakpoint

-- 4. Curated official asset collections
CREATE TABLE "app"."asset_collections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "aesthetic" text NOT NULL,
  "cover_asset_id" uuid REFERENCES "app"."profile_layout_assets"("id") ON DELETE SET NULL,
  "is_featured" boolean NOT NULL DEFAULT false,
  "sort_order" integer NOT NULL DEFAULT 100,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "asset_collections_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9_-]{2,80}$')
);
--> statement-breakpoint
CREATE TABLE "app"."asset_collection_items" (
  "collection_id" uuid NOT NULL REFERENCES "app"."asset_collections"("id") ON DELETE CASCADE,
  "asset_id" uuid NOT NULL REFERENCES "app"."profile_layout_assets"("id") ON DELETE CASCADE,
  "sort_order" integer NOT NULL DEFAULT 100,
  "added_at" timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY ("collection_id", "asset_id")
);
--> statement-breakpoint
CREATE INDEX "asset_collection_items_asset_idx"
  ON "app"."asset_collection_items" ("asset_id");
--> statement-breakpoint

-- 5. Immutable asset version ledger
CREATE TABLE "app"."asset_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "asset_id" uuid NOT NULL REFERENCES "app"."profile_layout_assets"("id") ON DELETE CASCADE,
  "version_number" integer NOT NULL,
  "sha256_hash" text NOT NULL,
  "storage_key" text,
  "thumbnail_storage_key" text,
  "mime_type" text,
  "width" integer,
  "height" integer,
  "preview_spec" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "change_notes" text DEFAULT '' NOT NULL,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "revoked_at" timestamptz,
  "revocation_reason" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "asset_versions_asset_ver_uniq" UNIQUE ("asset_id", "version_number"),
  CONSTRAINT "asset_versions_ver_pos_chk" CHECK ("version_number" >= 1),
  CONSTRAINT "asset_versions_sha256_chk" CHECK ("sha256_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX "asset_versions_asset_idx"
  ON "app"."asset_versions" ("asset_id", "version_number" DESC);
--> statement-breakpoint

-- 6. Community & Official Layouts Library
CREATE TABLE "app"."community_layouts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "title" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "layout_kind" text NOT NULL DEFAULT 'community',
  "creator_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "category" text NOT NULL,
  "aesthetic" text NOT NULL DEFAULT 'classic_retro',
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text NOT NULL DEFAULT 'draft',
  "published_revision_id" uuid,
  "published_revision_number" integer NOT NULL DEFAULT 0,
  "latest_revision_number" integer NOT NULL DEFAULT 0,
  "is_featured" boolean NOT NULL DEFAULT false,
  "featured_at" timestamptz,
  "featured_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "qualified_apply_count" integer NOT NULL DEFAULT 0,
  "favorites_count" integer NOT NULL DEFAULT 0,
  "popularity_score" double precision NOT NULL DEFAULT 0,
  "license_terms" text NOT NULL DEFAULT 'PLATFORM-REUSE-V1',
  "rights_confirmed_at" timestamptz,
  "revocation_reason" text,
  "revoked_at" timestamptz,
  "published_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "community_layouts_slug_chk" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{2,80}$'),
  CONSTRAINT "community_layouts_title_chk" CHECK (length(trim("title")) BETWEEN 3 AND 100),
  CONSTRAINT "community_layouts_kind_chk" CHECK ("layout_kind" IN ('official', 'community')),
  CONSTRAINT "community_layouts_status_chk" CHECK (
    "status" IN (
      'draft',
      'pending_technical_validation',
      'pending_automated_moderation',
      'pending_human_review',
      'published',
      'rejected',
      'quarantined',
      'removed',
      'retired'
    )
  ),
  CONSTRAINT "community_layouts_tags_arr_chk" CHECK (jsonb_typeof("tags") = 'array'),
  CONSTRAINT "community_layouts_counts_nonneg_chk" CHECK (
    "qualified_apply_count" >= 0 AND "favorites_count" >= 0
  )
);
--> statement-breakpoint
CREATE INDEX "community_layouts_discovery_idx"
  ON "app"."community_layouts" (
    "status",
    "is_featured",
    "popularity_score" DESC,
    "published_at" DESC
  );
--> statement-breakpoint
CREATE INDEX "community_layouts_category_idx"
  ON "app"."community_layouts" ("status", "category", "aesthetic");
--> statement-breakpoint
CREATE INDEX "community_layouts_creator_idx"
  ON "app"."community_layouts" ("creator_user_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "community_layouts_tags_gin_idx"
  ON "app"."community_layouts" USING GIN ("tags" jsonb_path_ops);
--> statement-breakpoint

-- 7. Immutable Community & Official Layout Revisions
CREATE TABLE "app"."community_layout_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "layout_id" uuid NOT NULL REFERENCES "app"."community_layouts"("id") ON DELETE CASCADE,
  "revision_number" integer NOT NULL,
  "change_summary" text NOT NULL DEFAULT '',
  "canonical_document_json" jsonb NOT NULL,
  "template_html_source" text NOT NULL DEFAULT '',
  "template_css_source" text NOT NULL DEFAULT '',
  "sanitized_html" text NOT NULL DEFAULT '',
  "sanitized_css" text NOT NULL DEFAULT '',
  "required_asset_slugs" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "required_font_slugs" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "security_policy_version" text NOT NULL,
  "payload_sha256" text NOT NULL,
  "diagnostics_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "moderation_item_id" uuid REFERENCES "app"."moderation_items"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'draft',
  "reviewer_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "reviewer_notes" text,
  "reviewed_at" timestamptz,
  "legal_hold" boolean NOT NULL DEFAULT false,
  "retention_expires_at" timestamptz,
  "published_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "community_layout_revisions_num_uniq" UNIQUE ("layout_id", "revision_number"),
  CONSTRAINT "community_layout_revisions_num_pos_chk" CHECK ("revision_number" >= 1),
  CONSTRAINT "community_layout_revisions_sha256_chk" CHECK ("payload_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "community_layout_revisions_status_chk" CHECK (
    "status" IN (
      'draft',
      'submitted',
      'pending_technical_validation',
      'pending_automated_moderation',
      'pending_human_review',
      'approved',
      'published',
      'rejected',
      'quarantined',
      'removed',
      'archived',
      'eligible_for_restoration'
    )
  )
);
--> statement-breakpoint
CREATE INDEX "community_layout_revisions_mod_idx"
  ON "app"."community_layout_revisions" ("moderation_item_id")
  WHERE "moderation_item_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "community_layout_revisions_hash_idx"
  ON "app"."community_layout_revisions" ("payload_sha256", "status");
--> statement-breakpoint
ALTER TABLE "app"."community_layouts"
  ADD CONSTRAINT "community_layouts_pub_rev_fk"
  FOREIGN KEY ("published_revision_id")
  REFERENCES "app"."community_layout_revisions"("id")
  ON DELETE SET NULL;
--> statement-breakpoint

-- 8. Deduplicated Community Layout Favourites
CREATE TABLE "app"."community_layout_favorites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "layout_id" uuid NOT NULL REFERENCES "app"."community_layouts"("id") ON DELETE CASCADE,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "community_layout_favorites_pair_uniq" UNIQUE ("user_id", "layout_id")
);
--> statement-breakpoint
CREATE INDEX "community_layout_favorites_layout_idx"
  ON "app"."community_layout_favorites" ("layout_id", "created_at" DESC);
--> statement-breakpoint

-- 9. Qualified Unique Layout Applications Ledger
CREATE TABLE "app"."community_layout_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "layout_id" uuid NOT NULL REFERENCES "app"."community_layouts"("id") ON DELETE CASCADE,
  "layout_revision_id" uuid NOT NULL REFERENCES "app"."community_layout_revisions"("id") ON DELETE CASCADE,
  "backup_revision_id" uuid REFERENCES "app"."profile_layout_revisions"("id") ON DELETE SET NULL,
  "is_self_apply" boolean NOT NULL DEFAULT false,
  "first_applied_at" timestamptz DEFAULT now() NOT NULL,
  "last_applied_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "community_layout_applications_pair_uniq" UNIQUE ("user_id", "layout_id")
);
--> statement-breakpoint
CREATE INDEX "community_layout_applications_layout_idx"
  ON "app"."community_layout_applications" ("layout_id", "is_self_apply", "first_applied_at" DESC);
--> statement-breakpoint

-- 10. Atomic Security Revocation Ledger (Assets, Asset Versions, Layouts, Policy Bumps)
CREATE TABLE "app"."security_revocations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "scope" text NOT NULL,
  "target_id" text NOT NULL,
  "target_slug" text,
  "reason" text NOT NULL,
  "actor_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "affected_profiles_count" integer NOT NULL DEFAULT 0,
  "revoked_bundles_count" integer NOT NULL DEFAULT 0,
  "processed_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "security_revocations_scope_chk" CHECK (
    "scope" IN ('asset', 'asset_version', 'community_layout', 'community_layout_revision', 'security_policy')
  ),
  CONSTRAINT "security_revocations_reason_chk" CHECK (length(trim("reason")) BETWEEN 5 AND 500)
);
--> statement-breakpoint
CREATE INDEX "security_revocations_unprocessed_idx"
  ON "app"."security_revocations" ("created_at" ASC)
  WHERE "processed_at" IS NULL;
--> statement-breakpoint

-- 11. Link personal drafts, revisions & sandbox bundles to derived/previewed community layouts
ALTER TABLE "app"."profile_layout_drafts"
  ADD COLUMN "derived_from_layout_id" uuid REFERENCES "app"."community_layouts"("id") ON DELETE SET NULL,
  ADD COLUMN "derived_from_layout_revision_id" uuid REFERENCES "app"."community_layout_revisions"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "app"."profile_layout_revisions"
  ADD COLUMN "derived_from_layout_id" uuid REFERENCES "app"."community_layouts"("id") ON DELETE SET NULL,
  ADD COLUMN "derived_from_layout_revision_id" uuid REFERENCES "app"."community_layout_revisions"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX "profile_layout_revisions_derived_idx"
  ON "app"."profile_layout_revisions" ("derived_from_layout_id")
  WHERE "derived_from_layout_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "app"."sandbox_render_bundles"
  ALTER COLUMN "target_user_id" DROP NOT NULL,
  ADD COLUMN "community_layout_id" uuid REFERENCES "app"."community_layouts"("id") ON DELETE CASCADE,
  ADD COLUMN "community_layout_revision_id" uuid REFERENCES "app"."community_layout_revisions"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "app"."sandbox_render_bundles"
  DROP CONSTRAINT "sandbox_render_bundles_kind_chk",
  ADD CONSTRAINT "sandbox_render_bundles_kind_chk" CHECK (
    "source_kind" IN (
      'draft_preview',
      'revision_preview',
      'published',
      'community_layout_preview',
      'admin_layout_preview'
    )
  );
--> statement-breakpoint
CREATE INDEX "sandbox_render_bundles_comm_layout_idx"
  ON "app"."sandbox_render_bundles" ("community_layout_id")
  WHERE "community_layout_id" IS NOT NULL AND "revoked_at" IS NULL;
