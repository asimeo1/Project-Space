import {
  boolean,
  index,
  integer,
  jsonb,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export const posts = appSchema.table(
  "posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    visibility: text("visibility").notNull().default("friends_only"),
    status: text("status").notNull().default("pending_moderation"),
    publishedRevisionId: uuid("published_revision_id"),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    bodyText: text("body_text").notNull().default(""),
    moodText: text("mood_text"),
    commentsEnabled: boolean("comments_enabled").notNull().default(true),
    reactionsCount: integer("reactions_count").notNull().default(0),
    commentsCount: integer("comments_count").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("posts_author_created_idx").on(t.authorUserId, t.createdAt, t.id),
    index("posts_discovery_idx").on(t.status, t.visibility, t.createdAt, t.id),
  ],
);

export const postRevisions = appSchema.table(
  "post_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    bodyText: text("body_text").notNull(),
    moodText: text("mood_text"),
    visibility: text("visibility").notNull(),
    hashtagsJson: jsonb("hashtags_json").$type<string[]>().notNull().default([]),
    mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("post_revisions_post_rev_uniq").on(t.postId, t.revisionNumber),
    index("post_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const postDrafts = appSchema.table("post_drafts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  bodyText: text("body_text").notNull().default(""),
  moodText: text("mood_text"),
  visibility: text("visibility").notNull().default("friends_only"),
  mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
  draftVersion: integer("draft_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const postMedia = appSchema.table(
  "post_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    altText: text("alt_text").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("post_media_post_media_uniq").on(t.postId, t.mediaObjectId),
    index("post_media_object_idx").on(t.mediaObjectId),
  ],
);

export const savedPosts = appSchema.table(
  "saved_posts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.postId] }),
    index("saved_posts_user_created_idx").on(t.userId, t.createdAt),
  ],
);

export const contentComments = appSchema.table(
  "content_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    parentCommentId: uuid("parent_comment_id"),
    rootCommentId: uuid("root_comment_id"),
    depth: smallint("depth").notNull().default(0),
    bodyText: text("body_text").notNull().default(""),
    status: text("status").notNull().default("pending_moderation"),
    publishedRevisionId: uuid("published_revision_id"),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    reactionsCount: integer("reactions_count").notNull().default(0),
    repliesCount: integer("replies_count").notNull().default(0),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("content_comments_target_idx").on(t.targetType, t.targetId, t.createdAt, t.id),
    index("content_comments_root_idx").on(t.rootCommentId, t.createdAt),
    index("content_comments_author_idx").on(t.authorUserId, t.createdAt),
  ],
);

export const contentCommentRevisions = appSchema.table(
  "content_comment_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => contentComments.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    bodyText: text("body_text").notNull(),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("content_comment_revisions_uniq").on(t.commentId, t.revisionNumber),
    index("content_comment_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const contentReactions = appSchema.table(
  "content_reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reactionType: text("reaction_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("content_reactions_user_target_uniq").on(t.userId, t.targetType, t.targetId),
    index("content_reactions_target_idx").on(t.targetType, t.targetId),
  ],
);

export const hashtags = appSchema.table("hashtags", {
  id: uuid("id").defaultRandom().primaryKey(),
  normalizedTag: text("normalized_tag").notNull().unique(),
  displayTag: text("display_tag").notNull(),
  status: text("status").notNull().default("active"),
  moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
    onDelete: "set null",
  }),
  restrictedReason: text("restricted_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contentHashtags = appSchema.table(
  "content_hashtags",
  {
    hashtagId: uuid("hashtag_id")
      .notNull()
      .references(() => hashtags.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    isPublicEligible: boolean("is_public_eligible").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.hashtagId, t.targetType, t.targetId] }),
    index("content_hashtags_target_idx").on(t.targetType, t.targetId),
    index("content_hashtags_public_idx").on(t.hashtagId, t.isPublicEligible, t.targetType),
  ],
);
