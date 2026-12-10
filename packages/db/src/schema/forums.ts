import {
  boolean,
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
import { users } from "./users.js";
import { mediaObjects, moderationItems } from "./moderation.js";
import { moderationCases } from "./safety.js";

export const forumCategoryGroups = appSchema.table("forum_category_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupKey: text("group_key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  isArchived: boolean("is_archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const forums = appSchema.table(
  "forums",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => forumCategoryGroups.id, { onDelete: "restrict" }),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    iconKey: text("icon_key").notNull().default("folder_blue"),
    sortOrder: integer("sort_order").notNull().default(0),
    visibility: text("visibility").notNull().default("public"),
    postingPolicy: text("posting_policy").notNull().default("members"),
    isReadOnly: boolean("is_read_only").notNull().default(false),
    isStaffOnlyTopics: boolean("is_staff_only_topics").notNull().default(false),
    isArchived: boolean("is_archived").notNull().default(false),
    scopeType: text("scope_type").notNull().default("platform"),
    communityId: uuid("community_id"),
    subjectNeutralModeration: boolean("subject_neutral_moderation").notNull().default(false),
    safetyNotice: text("safety_notice"),
    topicsCount: integer("topics_count").notNull().default(0),
    repliesCount: integer("replies_count").notNull().default(0),
    lastTopicId: uuid("last_topic_id"),
    lastReplyId: uuid("last_reply_id"),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    lastActivityUserId: uuid("last_activity_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("forums_group_sort_idx").on(t.groupId, t.sortOrder, t.name)],
);

export const forumEmoticons = appSchema.table("forum_emoticons", {
  id: uuid("id").defaultRandom().primaryKey(),
  emoticonKey: text("emoticon_key").notNull().unique(),
  shortcode: text("shortcode").notNull().unique(),
  label: text("label").notNull(),
  category: text("category").notNull(),
  svgMarkup: text("svg_markup").notNull(),
  license: text("license").notNull().default("CC0-1.0"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const forumTopics = appSchema.table(
  "forum_topics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    forumId: uuid("forum_id")
      .notNull()
      .references(() => forums.id, { onDelete: "restrict" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    status: text("status").notNull().default("pending_moderation"),
    isPinned: boolean("is_pinned").notNull().default(false),
    isGlobalAnnouncement: boolean("is_global_announcement").notNull().default(false),
    isLocked: boolean("is_locked").notNull().default(false),
    isArchived: boolean("is_archived").notNull().default(false),
    opRedactedByAuthor: boolean("op_redacted_by_author").notNull().default(false),
    legalHold: boolean("legal_hold").notNull().default(false),
    lockedByUserId: uuid("locked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    lockedReason: text("locked_reason"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    mergedIntoTopicId: uuid("merged_into_topic_id"),
    splitFromTopicId: uuid("split_from_topic_id"),
    publishedRevisionId: uuid("published_revision_id"),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    editCount: integer("edit_count").notNull().default(0),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    contentFormat: text("content_format").notNull().default("rich_text"),
    contentSha256: text("content_sha256").notNull().default(""),
    repliesCount: integer("replies_count").notNull().default(0),
    nextReplyNumber: integer("next_reply_number").notNull().default(1),
    viewsCount: integer("views_count").notNull().default(0),
    reactionsCount: integer("reactions_count").notNull().default(0),
    hasPoll: boolean("has_poll").notNull().default(false),
    lastReplyId: uuid("last_reply_id"),
    lastActivityUserId: uuid("last_activity_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("forum_topics_board_listing_idx").on(t.forumId, t.isPinned, t.lastActivityAt, t.id),
    index("forum_topics_global_announce_idx").on(
      t.isGlobalAnnouncement,
      t.status,
      t.lastActivityAt,
    ),
    index("forum_topics_author_idx").on(t.authorUserId, t.createdAt),
    index("forum_topics_status_activity_idx").on(t.status, t.lastActivityAt),
  ],
);

export const forumTopicRevisions = appSchema.table(
  "forum_topic_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => forumTopics.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    title: text("title").notNull(),
    contentFormat: text("content_format").notNull().default("rich_text"),
    rawSource: text("raw_source").notNull().default(""),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
    contentSha256: text("content_sha256").notNull().default(""),
    editReason: text("edit_reason"),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_topic_revisions_uniq").on(t.topicId, t.revisionNumber),
    index("forum_topic_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const forumTopicMedia = appSchema.table(
  "forum_topic_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => forumTopics.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    altText: text("alt_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_topic_media_uniq").on(t.topicId, t.mediaObjectId),
    index("forum_topic_media_object_idx").on(t.mediaObjectId),
  ],
);

export const forumPolls = appSchema.table("forum_polls", {
  id: uuid("id").defaultRandom().primaryKey(),
  topicId: uuid("topic_id")
    .notNull()
    .unique()
    .references(() => forumTopics.id, { onDelete: "cascade" }),
  question: text("question").notNull(),
  allowMultiple: boolean("allow_multiple").notNull().default(false),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  status: text("status").notNull().default("pending_moderation"),
  moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
    onDelete: "set null",
  }),
  totalVotes: integer("total_votes").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const forumPollOptions = appSchema.table(
  "forum_poll_options",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => forumPolls.id, { onDelete: "cascade" }),
    optionIndex: integer("option_index").notNull(),
    label: text("label").notNull(),
    votesCount: integer("votes_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("forum_poll_options_uniq").on(t.pollId, t.optionIndex)],
);

export const forumPollVotes = appSchema.table(
  "forum_poll_votes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => forumPolls.id, { onDelete: "cascade" }),
    optionId: uuid("option_id")
      .notNull()
      .references(() => forumPollOptions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_poll_votes_uniq").on(t.pollId, t.optionId, t.userId),
    index("forum_poll_votes_user_idx").on(t.pollId, t.userId),
  ],
);

export const forumReplies = appSchema.table(
  "forum_replies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => forumTopics.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    replyNumber: integer("reply_number").notNull(),
    parentReplyId: uuid("parent_reply_id"),
    status: text("status").notNull().default("pending_moderation"),
    legalHold: boolean("legal_hold").notNull().default(false),
    publishedRevisionId: uuid("published_revision_id"),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    editCount: integer("edit_count").notNull().default(0),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    contentFormat: text("content_format").notNull().default("rich_text"),
    contentSha256: text("content_sha256").notNull().default(""),
    reactionsCount: integer("reactions_count").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_replies_topic_num_uniq").on(t.topicId, t.replyNumber),
    index("forum_replies_author_idx").on(t.authorUserId, t.createdAt),
    index("forum_replies_status_idx").on(t.topicId, t.status, t.replyNumber),
  ],
);

export const forumReplyRevisions = appSchema.table(
  "forum_reply_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    replyId: uuid("reply_id")
      .notNull()
      .references(() => forumReplies.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    contentFormat: text("content_format").notNull().default("rich_text"),
    rawSource: text("raw_source").notNull().default(""),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
    contentSha256: text("content_sha256").notNull().default(""),
    editReason: text("edit_reason"),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_reply_revisions_uniq").on(t.replyId, t.revisionNumber),
    index("forum_reply_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const forumReplyMedia = appSchema.table(
  "forum_reply_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    replyId: uuid("reply_id")
      .notNull()
      .references(() => forumReplies.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    altText: text("alt_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_reply_media_uniq").on(t.replyId, t.mediaObjectId),
    index("forum_reply_media_object_idx").on(t.mediaObjectId),
  ],
);

export const forumQuoteReferences = appSchema.table(
  "forum_quote_references",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    quotingReplyId: uuid("quoting_reply_id")
      .notNull()
      .references(() => forumReplies.id, { onDelete: "cascade" }),
    quoteIndex: integer("quote_index").notNull().default(0),
    sourceType: text("source_type").notNull(),
    sourceTopicId: uuid("source_topic_id").references(() => forumTopics.id, {
      onDelete: "set null",
    }),
    sourceReplyId: uuid("source_reply_id").references(() => forumReplies.id, {
      onDelete: "set null",
    }),
    sourceAuthorUserId: uuid("source_author_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    excerptText: text("excerpt_text").notNull().default(""),
    quoteDepth: integer("quote_depth").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_quote_refs_uniq").on(t.quotingReplyId, t.quoteIndex),
    index("forum_quote_refs_source_reply_idx").on(t.sourceReplyId),
    index("forum_quote_refs_source_topic_idx").on(t.sourceTopicId),
    index("forum_quote_refs_quoting_idx").on(t.quotingReplyId),
  ],
);

export const forumDrafts = appSchema.table(
  "forum_drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    draftKind: text("draft_kind").notNull(),
    forumId: uuid("forum_id").references(() => forums.id, { onDelete: "set null" }),
    topicId: uuid("topic_id").references(() => forumTopics.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    contentFormat: text("content_format").notNull().default("rich_text"),
    rawSource: text("raw_source").notNull().default(""),
    mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
    pollDraftJson: jsonb("poll_draft_json").$type<Record<string, unknown> | null>(),
    draftVersion: integer("draft_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("forum_drafts_author_idx").on(t.authorUserId, t.updatedAt)],
);

export const forumSignatures = appSchema.table("forum_signatures", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending_moderation"),
  publishedRevisionId: uuid("published_revision_id"),
  publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
  latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
  sanitizedHtml: text("sanitized_html").notNull().default(""),
  plainText: text("plain_text").notNull().default(""),
  mediaId: uuid("media_id").references(() => mediaObjects.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const forumSignatureRevisions = appSchema.table(
  "forum_signature_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    contentFormat: text("content_format").notNull().default("rich_text"),
    rawSource: text("raw_source").notNull().default(""),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    charCount: integer("char_count").notNull().default(0),
    lineCount: integer("line_count").notNull().default(1),
    mediaId: uuid("media_id").references(() => mediaObjects.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_signature_revisions_uniq").on(t.userId, t.revisionNumber),
    index("forum_signature_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const forumSignatureMedia = appSchema.table(
  "forum_signature_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    altText: text("alt_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("forum_signature_media_object_idx").on(t.mediaObjectId)],
);

export const forumTopicSubscriptions = appSchema.table(
  "forum_topic_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => forumTopics.id, { onDelete: "cascade" }),
    notifyMode: text("notify_mode").notNull().default("instant"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_topic_subs_uniq").on(t.userId, t.topicId),
    index("forum_topic_subs_topic_idx").on(t.topicId),
  ],
);

export const forumBoardSubscriptions = appSchema.table(
  "forum_board_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    forumId: uuid("forum_id")
      .notNull()
      .references(() => forums.id, { onDelete: "cascade" }),
    notifyMode: text("notify_mode").notNull().default("instant"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_board_subs_uniq").on(t.userId, t.forumId),
    index("forum_board_subs_forum_idx").on(t.forumId),
  ],
);

export const forumTopicFavorites = appSchema.table(
  "forum_topic_favorites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => forumTopics.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("forum_topic_favs_uniq").on(t.userId, t.topicId),
    index("forum_topic_favs_user_idx").on(t.userId, t.createdAt),
  ],
);

export const forumTopicReads = appSchema.table(
  "forum_topic_reads",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => forumTopics.id, { onDelete: "cascade" }),
    lastReadReplyNumber: integer("last_read_reply_number").notNull().default(0),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "forum_topic_reads_pk", columns: [t.userId, t.topicId] })],
);

export const forumBoardReads = appSchema.table(
  "forum_board_reads",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    forumId: uuid("forum_id")
      .notNull()
      .references(() => forums.id, { onDelete: "cascade" }),
    markedReadAt: timestamp("marked_read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "forum_board_reads_pk", columns: [t.userId, t.forumId] })],
);

export const forumModerationActions = appSchema.table(
  "forum_moderation_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    actionType: text("action_type").notNull(),
    reason: text("reason").notNull(),
    caseId: uuid("case_id").references(() => moderationCases.id, { onDelete: "set null" }),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("forum_mod_actions_target_idx").on(t.targetType, t.targetId, t.createdAt),
    index("forum_mod_actions_created_idx").on(t.createdAt),
  ],
);
