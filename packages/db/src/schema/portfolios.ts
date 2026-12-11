import { boolean, index, integer, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export type PortfolioDisciplineDb =
  | "art_gallery"
  | "voice_reels"
  | "demo_reel"
  | "video_film"
  | "animation_motion"
  | "photography"
  | "music_audio"
  | "sound_design"
  | "artwork_3d"
  | "engineering_hardware"
  | "software_gamedev"
  | "writing_scripts"
  | "graphic_design"
  | "custom_creative";

export const profilePageTranslations = appSchema.table(
  "profile_page_translations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    locale: text("locale").notNull(),
    headline: text("headline").notNull().default(""),
    aboutMe: text("about_me").notNull().default(""),
    whoIdLikeToMeet: text("who_id_like_to_meet").notNull().default(""),
    customNavLabelsJson: jsonb("custom_nav_labels_json")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("approved"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("profile_page_translations_user_locale_uniq").on(t.userId, t.locale)],
);

export const profileGuestbookEntries = appSchema.table(
  "profile_guestbook_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    profileUserId: uuid("profile_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    bodyText: text("body_text").notNull(),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("pending_moderation"),
    ownerHidden: boolean("owner_hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("profile_guestbook_profile_created_idx").on(
      t.profileUserId,
      t.status,
      t.ownerHidden,
      t.createdAt,
    ),
  ],
);

export const portfolioCollections = appSchema.table(
  "portfolio_collections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    discipline: text("discipline").$type<PortfolioDisciplineDb>().notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    locale: text("locale").notNull().default("en"),
    visibility: text("visibility").notNull().default("public"),
    defaultPreset: text("default_preset").notNull().default("six_artwork_showcase"),
    sortMode: text("sort_mode").notNull().default("manual"),
    displayOrder: integer("display_order").notNull().default(0),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("approved"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("portfolio_collections_owner_slug_uniq").on(t.ownerUserId, t.slug),
    index("portfolio_collections_owner_disc_idx").on(t.ownerUserId, t.discipline, t.displayOrder),
  ],
);

export const portfolioItems = appSchema.table(
  "portfolio_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => portfolioCollections.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    discipline: text("discipline").$type<PortfolioDisciplineDb>().notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    locale: text("locale").notNull().default("en"),
    isFeatured: boolean("is_featured").notNull().default(false),
    displayOrder: integer("display_order").notNull().default(0),
    createdYearMonth: text("created_year_month"),
    toolsTagsJson: jsonb("tools_tags_json").$type<string[]>().notNull().default([]),
    creditsText: text("credits_text").notNull().default(""),
    rightsDeclaration: text("rights_declaration").notNull().default("original_creator"),
    metadataJsonb: jsonb("metadata_jsonb").$type<Record<string, unknown>>().notNull().default({}),
    viewCount: integer("view_count").notNull().default(0),
    favoriteCount: integer("favorite_count").notNull().default(0),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("pending_moderation"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("portfolio_items_collection_order_idx").on(
      t.collectionId,
      t.status,
      t.isFeatured,
      t.displayOrder,
    ),
  ],
);

export const portfolioItemMedia = appSchema.table(
  "portfolio_item_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => portfolioItems.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "restrict" }),
    role: text("role").notNull().default("primary"),
    displayOrder: integer("display_order").notNull().default(0),
    caption: text("caption").notNull().default(""),
    altText: text("alt_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("portfolio_item_media_item_idx").on(t.itemId, t.displayOrder)],
);

export const portfolioItemEngagements = appSchema.table(
  "portfolio_item_engagements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => portfolioItems.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("portfolio_item_engagements_uniq").on(t.itemId, t.userId, t.kind),
    index("portfolio_item_engagements_item_kind_idx").on(t.itemId, t.kind),
  ],
);
