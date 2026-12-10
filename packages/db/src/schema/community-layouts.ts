import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { moderationItems } from "./moderation.js";
import { profileLayoutAssets, profileLayoutRevisions } from "./studio.js";
import { users } from "./users.js";

export type CreativeCategoryScope = "asset" | "layout" | "both";
export type CommunityLayoutKind = "official" | "community";
export type CommunityLayoutStatus =
  | "draft"
  | "pending_technical_validation"
  | "pending_automated_moderation"
  | "pending_human_review"
  | "published"
  | "rejected"
  | "quarantined"
  | "removed"
  | "retired";

export type CommunityLayoutRevisionStatus =
  | "draft"
  | "submitted"
  | "pending_technical_validation"
  | "pending_automated_moderation"
  | "pending_human_review"
  | "approved"
  | "published"
  | "rejected"
  | "quarantined"
  | "removed"
  | "archived"
  | "eligible_for_restoration";

export type SecurityRevocationScope =
  "asset" | "asset_version" | "community_layout" | "community_layout_revision" | "security_policy";

export const creativeCategories = appSchema.table(
  "creative_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    label: text("label").notNull(),
    scope: text("scope").$type<CreativeCategoryScope>().notNull().default("both"),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(100),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("creative_categories_scope_order_idx").on(t.scope, t.isActive, t.sortOrder)],
);

export const assetCollections = appSchema.table("asset_collections", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  aesthetic: text("aesthetic").notNull(),
  coverAssetId: uuid("cover_asset_id").references(() => profileLayoutAssets.id, {
    onDelete: "set null",
  }),
  isFeatured: boolean("is_featured").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(100),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assetCollectionItems = appSchema.table(
  "asset_collection_items",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => assetCollections.id, { onDelete: "cascade" }),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => profileLayoutAssets.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(100),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.assetId] }),
    index("asset_collection_items_asset_idx").on(t.assetId),
  ],
);

export const assetVersions = appSchema.table(
  "asset_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => profileLayoutAssets.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    sha256Hash: text("sha256_hash").notNull(),
    storageKey: text("storage_key"),
    thumbnailStorageKey: text("thumbnail_storage_key"),
    mimeType: text("mime_type"),
    width: integer("width"),
    height: integer("height"),
    previewSpec: jsonb("preview_spec").$type<Record<string, unknown>>().notNull().default({}),
    changeNotes: text("change_notes").notNull().default(""),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revocationReason: text("revocation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("asset_versions_asset_ver_uniq").on(t.assetId, t.versionNumber)],
);

export const communityLayouts = appSchema.table("community_layouts", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  layoutKind: text("layout_kind").$type<CommunityLayoutKind>().notNull().default("community"),
  creatorUserId: uuid("creator_user_id").references(() => users.id, { onDelete: "set null" }),
  category: text("category").notNull(),
  aesthetic: text("aesthetic").notNull().default("classic_retro"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  status: text("status").$type<CommunityLayoutStatus>().notNull().default("draft"),
  publishedRevisionId: uuid("published_revision_id"),
  publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
  latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
  isFeatured: boolean("is_featured").notNull().default(false),
  featuredAt: timestamp("featured_at", { withTimezone: true }),
  featuredByUserId: uuid("featured_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  qualifiedApplyCount: integer("qualified_apply_count").notNull().default(0),
  favoritesCount: integer("favorites_count").notNull().default(0),
  popularityScore: doublePrecision("popularity_score").notNull().default(0),
  licenseTerms: text("license_terms").notNull().default("PLATFORM-REUSE-V1"),
  rightsConfirmedAt: timestamp("rights_confirmed_at", { withTimezone: true }),
  revocationReason: text("revocation_reason"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const communityLayoutRevisions = appSchema.table(
  "community_layout_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    layoutId: uuid("layout_id")
      .notNull()
      .references(() => communityLayouts.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    changeSummary: text("change_summary").notNull().default(""),
    canonicalDocumentJson: jsonb("canonical_document_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    templateHtmlSource: text("template_html_source").notNull().default(""),
    templateCssSource: text("template_css_source").notNull().default(""),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    sanitizedCss: text("sanitized_css").notNull().default(""),
    requiredAssetSlugs: jsonb("required_asset_slugs").$type<string[]>().notNull().default([]),
    requiredFontSlugs: jsonb("required_font_slugs").$type<string[]>().notNull().default([]),
    securityPolicyVersion: text("security_policy_version").notNull(),
    payloadSha256: text("payload_sha256").notNull(),
    diagnosticsJson: jsonb("diagnostics_json").$type<unknown[]>().notNull().default([]),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").$type<CommunityLayoutRevisionStatus>().notNull().default("draft"),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerNotes: text("reviewer_notes"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    legalHold: boolean("legal_hold").notNull().default(false),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("community_layout_revisions_num_uniq").on(t.layoutId, t.revisionNumber)],
);

export const communityLayoutFavorites = appSchema.table(
  "community_layout_favorites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    layoutId: uuid("layout_id")
      .notNull()
      .references(() => communityLayouts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("community_layout_favorites_pair_uniq").on(t.userId, t.layoutId)],
);

export const communityLayoutApplications = appSchema.table(
  "community_layout_applications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    layoutId: uuid("layout_id")
      .notNull()
      .references(() => communityLayouts.id, { onDelete: "cascade" }),
    layoutRevisionId: uuid("layout_revision_id")
      .notNull()
      .references(() => communityLayoutRevisions.id, { onDelete: "cascade" }),
    backupRevisionId: uuid("backup_revision_id").references(() => profileLayoutRevisions.id, {
      onDelete: "set null",
    }),
    isSelfApply: boolean("is_self_apply").notNull().default(false),
    hasPublishedDerivedProfile: boolean("has_published_derived_profile").notNull().default(false),
    firstAppliedAt: timestamp("first_applied_at", { withTimezone: true }).notNull().defaultNow(),
    lastAppliedAt: timestamp("last_applied_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("community_layout_applications_pair_uniq").on(t.userId, t.layoutId)],
);

export const securityRevocations = appSchema.table("security_revocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  scope: text("scope").$type<SecurityRevocationScope>().notNull(),
  targetId: text("target_id").notNull(),
  targetSlug: text("target_slug"),
  reason: text("reason").notNull(),
  actorUserId: uuid("actor_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  affectedProfilesCount: integer("affected_profiles_count").notNull().default(0),
  revokedBundlesCount: integer("revoked_bundles_count").notNull().default(0),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
