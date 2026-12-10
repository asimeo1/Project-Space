import { boolean, index, integer, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { moderationItems } from "./moderation.js";
import { sessions } from "./sessions.js";
import { users } from "./users.js";

export type StudioAssetType =
  | "pattern"
  | "background_image"
  | "pixel_background"
  | "texture"
  | "gradient"
  | "palette"
  | "border"
  | "divider"
  | "stamp"
  | "sticker"
  | "font";

export type StudioAssetSourceType =
  | "platform_original"
  | "platform_generated"
  | "public_domain"
  | "licensed_third_party"
  | "system_reference"
  | "user_uploaded";

export type StudioAssetEntitlementTier =
  "free" | "achievement" | "rare" | "pro_supporter" | "seasonal" | "official";

export type StudioEditorMode = "visual" | "hybrid" | "custom_code";

export type StudioRevisionStatus =
  | "pending_security_validation"
  | "pending_moderation"
  | "approved_published"
  | "approved_archived"
  | "rejected"
  | "quarantined"
  | "superseded";

export type SandboxBundleSourceKind =
  | "draft_preview"
  | "revision_preview"
  | "published"
  | "community_layout_preview"
  | "admin_layout_preview";

export const profileLayoutAssets = appSchema.table(
  "profile_layout_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    assetType: text("asset_type").$type<StudioAssetType>().notNull(),
    category: text("category").notNull(),
    aesthetic: text("aesthetic").notNull(),
    dominantColor: text("dominant_color").notNull(),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    storageKey: text("storage_key"),
    thumbnailStorageKey: text("thumbnail_storage_key"),
    sha256Hash: text("sha256_hash"),
    previewSpec: jsonb("preview_spec").$type<Record<string, unknown>>().notNull().default({}),
    mimeType: text("mime_type"),
    width: integer("width"),
    height: integer("height"),
    isSeamless: boolean("is_seamless").notNull().default(false),
    sourceType: text("source_type").$type<StudioAssetSourceType>().notNull(),
    licenseSpdx: text("license_spdx").notNull(),
    licenseEvidenceUrl: text("license_evidence_url"),
    creatorAttribution: text("creator_attribution").notNull(),
    attributionText: text("attribution_text").notNull().default(""),
    attributionRequired: boolean("attribution_required").notNull().default(false),
    assetVersion: integer("asset_version").notNull().default(1),
    moderationStatus: text("moderation_status").notNull().default("approved"),
    availabilityStatus: text("availability_status").notNull().default("active"),
    revocationReason: text("revocation_reason"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    entitlementTier: text("entitlement_tier")
      .$type<StudioAssetEntitlementTier>()
      .notNull()
      .default("free"),
    metadataJsonb: jsonb("metadata_jsonb").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("profile_layout_assets_browse_idx").on(
      t.availabilityStatus,
      t.moderationStatus,
      t.assetType,
      t.category,
    ),
    index("profile_layout_assets_aesthetic_idx").on(t.aesthetic, t.dominantColor),
  ],
);

export const userFavoriteAssets = appSchema.table(
  "user_favorite_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => profileLayoutAssets.id, { onDelete: "cascade" }),
    isFavorite: boolean("is_favorite").notNull().default(true),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("user_favorite_assets_pair_uniq").on(t.userId, t.assetId)],
);

export const profileLayoutRevisions = appSchema.table(
  "profile_layout_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    changeSummary: text("change_summary").notNull().default(""),
    editorMode: text("editor_mode").$type<StudioEditorMode>().notNull().default("visual"),
    canonicalDocumentJson: jsonb("canonical_document_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    htmlSource: text("html_source").notNull().default(""),
    cssSource: text("css_source").notNull().default(""),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    sanitizedCss: text("sanitized_css").notNull().default(""),
    assetRefsJson: jsonb("asset_refs_json").$type<string[]>().notNull().default([]),
    securityPolicyVersion: text("security_policy_version").notNull(),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").$type<StudioRevisionStatus>().notNull().default("pending_moderation"),
    legalHold: boolean("legal_hold").notNull().default(false),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    derivedFromLayoutId: uuid("derived_from_layout_id"),
    derivedFromLayoutRevisionId: uuid("derived_from_layout_revision_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("profile_layout_revisions_user_rev_uniq").on(t.userId, t.revisionNumber)],
);

export const profileLayouts = appSchema.table("profile_layouts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  publishedRevisionId: uuid("published_revision_id").references(() => profileLayoutRevisions.id, {
    onDelete: "set null",
  }),
  publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
  latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
  hasCustomLayout: boolean("has_custom_layout").notNull().default(false),
  protectedRegionHintsJson: jsonb("protected_region_hints_json")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  fallbackEnforcedReason: text("fallback_enforced_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profileLayoutDrafts = appSchema.table("profile_layout_drafts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  draftVersion: integer("draft_version").notNull().default(1),
  editorMode: text("editor_mode").$type<StudioEditorMode>().notNull().default("visual"),
  canonicalDocumentJson: jsonb("canonical_document_json")
    .$type<Record<string, unknown>>()
    .notNull(),
  htmlSource: text("html_source").notNull().default(""),
  cssSource: text("css_source").notNull().default(""),
  assetRefsJson: jsonb("asset_refs_json").$type<string[]>().notNull().default([]),
  lastValidationJson: jsonb("last_validation_json")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  baseRevisionId: uuid("base_revision_id").references(() => profileLayoutRevisions.id, {
    onDelete: "set null",
  }),
  derivedFromLayoutId: uuid("derived_from_layout_id"),
  derivedFromLayoutRevisionId: uuid("derived_from_layout_revision_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profileLayoutImports = appSchema.table("profile_layout_imports", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  sourceOriginHint: text("source_origin_hint").notNull().default("manual_paste"),
  rawHtmlSizeBytes: integer("raw_html_size_bytes").notNull().default(0),
  rawCssSizeBytes: integer("raw_css_size_bytes").notNull().default(0),
  diagnosticsJson: jsonb("diagnostics_json").$type<Record<string, unknown>>().notNull().default({}),
  appliedToDraftAt: timestamp("applied_to_draft_at", { withTimezone: true }),
  legalHold: boolean("legal_hold").notNull().default(false),
  retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sandboxRenderBundles = appSchema.table("sandbox_render_bundles", {
  id: uuid("id").defaultRandom().primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  viewerUserId: uuid("viewer_user_id").references(() => users.id, { onDelete: "set null" }),
  targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "restrict" }),
  sourceKind: text("source_kind").$type<SandboxBundleSourceKind>().notNull(),
  revisionId: uuid("revision_id").references(() => profileLayoutRevisions.id, {
    onDelete: "set null",
  }),
  communityLayoutId: uuid("community_layout_id"),
  communityLayoutRevisionId: uuid("community_layout_revision_id"),
  sanitizedHtml: text("sanitized_html").notNull(),
  sanitizedCss: text("sanitized_css").notNull(),
  resolvedAssetUrlsJson: jsonb("resolved_asset_urls_json")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  securityPolicyVersion: text("security_policy_version").notNull(),
  assetRefsJson: jsonb("asset_refs_json").$type<string[]>().notNull().default([]),
  ownerSessionId: uuid("owner_session_id").references(() => sessions.id, { onDelete: "set null" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
