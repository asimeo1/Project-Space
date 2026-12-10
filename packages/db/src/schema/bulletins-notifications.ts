import { boolean, index, integer, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export const bulletins = appSchema.table(
  "bulletins",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    visibility: text("visibility").notNull().default("friends_only"),
    repliesEnabled: boolean("replies_enabled").notNull().default(true),
    status: text("status").notNull().default("pending_moderation"),
    publishedRevisionId: uuid("published_revision_id"),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    repliesCount: integer("replies_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bulletins_author_created_idx").on(t.authorUserId, t.createdAt),
    index("bulletins_active_idx").on(t.status, t.visibility, t.expiresAt, t.createdAt),
  ],
);

export const bulletinRevisions = appSchema.table(
  "bulletin_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    bulletinId: uuid("bulletin_id")
      .notNull()
      .references(() => bulletins.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    visibility: text("visibility").notNull(),
    mediaId: uuid("media_id"),
    mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("bulletin_revisions_uniq").on(t.bulletinId, t.revisionNumber),
    index("bulletin_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const bulletinMedia = appSchema.table(
  "bulletin_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    bulletinId: uuid("bulletin_id")
      .notNull()
      .references(() => bulletins.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    altText: text("alt_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("bulletin_media_uniq").on(t.bulletinId, t.mediaObjectId),
    index("bulletin_media_object_idx").on(t.mediaObjectId),
  ],
);

export const bulletinReads = appSchema.table("bulletin_reads", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = appSchema.table(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    groupKey: text("group_key").notNull(),
    safeSummary: text("safe_summary").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("notifications_recip_group_uniq").on(t.recipientUserId, t.groupKey),
    index("notifications_recip_unread_idx").on(t.recipientUserId, t.readAt, t.createdAt),
  ],
);

export const notificationPreferences = appSchema.table("notification_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  inAppComments: boolean("in_app_comments").notNull().default(true),
  inAppReactions: boolean("in_app_reactions").notNull().default(true),
  inAppBlogs: boolean("in_app_blogs").notNull().default(true),
  inAppBulletins: boolean("in_app_bulletins").notNull().default(true),
  inAppModeration: boolean("in_app_moderation").notNull().default(true),
  inAppForums: boolean("in_app_forums").notNull().default(true),
  inAppPrivateMail: boolean("in_app_private_mail").notNull().default(true),
  inAppInstantMessages: boolean("in_app_instant_messages").notNull().default(true),
  inAppGroupChats: boolean("in_app_group_chats").notNull().default(true),
  inAppCommunities: boolean("in_app_communities").notNull().default(true),
  inAppProgression: boolean("in_app_progression").notNull().default(true),
  emailComments: boolean("email_comments").notNull().default(false),
  emailBlogs: boolean("email_blogs").notNull().default(false),
  emailModeration: boolean("email_moderation").notNull().default(true),
  emailForums: boolean("email_forums").notNull().default(false),
  emailPrivateMail: boolean("email_private_mail").notNull().default(false),
  emailCommunities: boolean("email_communities").notNull().default(false),
  hideForumSignatures: boolean("hide_forum_signatures").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
