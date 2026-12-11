import { boolean, integer, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { auditLogs } from "./audit.js";
import { users } from "./users.js";

export const globalThemes = appSchema.table("global_themes", {
  themeKey: text("theme_key").primaryKey(),
  workingName: text("working_name").notNull(),
  era: text("era").notNull(),
  polarity: text("polarity").notNull().default("light"),
  defaultEnvironmentKey: text("default_environment_key").notNull(),
  availabilityStatus: text("availability_status").notNull().default("active"),
  approvedForProduction: boolean("approved_for_production").notNull().default(false),
  isFree: boolean("is_free").notNull().default(true),
  entitlementTier: text("entitlement_tier").notNull().default("free"),
  activeVersionId: uuid("active_version_id"),
  provisionalCapacity: integer("provisional_capacity").notNull().default(200),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const globalThemeVersions = appSchema.table("global_theme_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  themeKey: text("theme_key")
    .notNull()
    .references(() => globalThemes.themeKey, { onDelete: "cascade" }),
  versionTag: text("version_tag").notNull(),
  manifestSha256: text("manifest_sha256").notNull(),
  manifestJson: jsonb("manifest_json").notNull().default({}),
  reviewStatus: text("review_status").notNull().default("pending_owner_review"),
  isActive: boolean("is_active").notNull().default(false),
  changeNotes: text("change_notes").notNull().default(""),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const globalThemeAssets = appSchema.table("global_theme_assets", {
  assetKey: text("asset_key").primaryKey(),
  themeKey: text("theme_key")
    .notNull()
    .references(() => globalThemes.themeKey, { onDelete: "cascade" }),
  environmentKey: text("environment_key"),
  category: text("category").notNull(),
  department: text("department").notNull().default("global"),
  slot: text("slot").notNull(),
  storageKey: text("storage_key").notNull(),
  mimeType: text("mime_type").notNull(),
  sha256Hash: text("sha256_hash").notNull(),
  byteLength: integer("byte_length").notNull(),
  width: integer("width"),
  height: integer("height"),
  altText: text("alt_text").notNull().default(""),
  decorative: boolean("decorative").notNull().default(true),
  licenseSpdx: text("license_spdx").notNull().default("CC0-1.0"),
  provenanceJson: jsonb("provenance_json").notNull().default({}),
  productionLane: text("production_lane").notNull().default("lane_c_vector"),
  countsAsDistinctOriginal: boolean("counts_as_distinct_original").notNull().default(true),
  visualReviewStatus: text("visual_review_status").notNull().default("pending_owner_review"),
  availabilityStatus: text("availability_status").notNull().default("active"),
  cachePolicy: text("cache_policy").notNull().default("revalidated_short"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokeReason: text("revoke_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userAppearancePreferences = appSchema.table("user_appearance_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  themeKey: text("theme_key").notNull().default("classic"),
  environmentKey: text("environment_key").notNull().default("portal-daylight"),
  backgroundKey: text("background_key").notNull().default("classic-bg-portal-daylight"),
  patternKey: text("pattern_key").notNull().default("classic-pat-default"),
  textureKey: text("texture_key").notNull().default("classic-tex-default"),
  overlayKey: text("overlay_key").notNull().default("classic-ovl-default"),
  ornamentPackKey: text("ornament_pack_key").notNull().default("classic-orn-full"),
  bodyFontKey: text("body_font_key").notNull().default("courier-new"),
  headingFontKey: text("heading_font_key").notNull().default("courier-new"),
  textScale: text("text_scale").notNull().default("100"),
  decorationIntensity: text("decoration_intensity").notNull().default("balanced"),
  ambientAnimationsEnabled: boolean("ambient_animations_enabled").notNull().default(true),
  interactionAnimationsEnabled: boolean("interaction_animations_enabled").notNull().default(true),
  customCursorEnabled: boolean("custom_cursor_enabled").notNull().default(false),
  soundEffectsEnabled: boolean("sound_effects_enabled").notNull().default(false),
  reducedMotionMode: text("reduced_motion_mode").notNull().default("system"),
  highContrastMode: text("high_contrast_mode").notNull().default("off"),
  hasCustomSaved: boolean("has_custom_saved").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const themeAdminActions = appSchema.table("theme_admin_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorUserId: uuid("actor_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  actionType: text("action_type").notNull(),
  targetThemeKey: text("target_theme_key"),
  targetAssetKey: text("target_asset_key"),
  beforeJson: jsonb("before_json").notNull().default({}),
  afterJson: jsonb("after_json").notNull().default({}),
  reason: text("reason").notNull(),
  auditLogId: uuid("audit_log_id").references(() => auditLogs.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
