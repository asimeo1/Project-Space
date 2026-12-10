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
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export const blogCategories = appSchema.table(
  "blog_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    groupKey: text("group_key").notNull(),
    groupLabel: text("group_label").notNull(),
    description: text("description").notNull().default(""),
    qualityProfileKey: text("quality_profile_key").notNull().default("discussion"),
    isStaffOnly: boolean("is_staff_only").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("blog_categories_group_sort_idx").on(t.groupKey, t.sortOrder)],
);

export const blogs = appSchema.table(
  "blogs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => blogCategories.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    contentSha256: text("content_sha256").notNull().default(""),
    simhash64: text("simhash64").notNull().default(""),
    moodText: text("mood_text"),
    coverMediaId: uuid("cover_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    visibility: text("visibility").notNull().default("friends_only"),
    commentPolicy: text("comment_policy").notNull().default("everyone"),
    status: text("status").notNull().default("pending_moderation"),
    qualityState: text("quality_state").notNull().default("pending"),
    isOfficial: boolean("is_official").notNull().default(false),
    publishedRevisionId: uuid("published_revision_id"),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    estimatedReadMinutes: integer("estimated_read_minutes").notNull().default(1),
    kudosCount: integer("kudos_count").notNull().default(0),
    commentsCount: integer("comments_count").notNull().default(0),
    savesCount: integer("saves_count").notNull().default(0),
    qualityScore: doublePrecision("quality_score").notNull().default(0),
    scheduledPublishAt: timestamp("scheduled_publish_at", { withTimezone: true }),
    scheduleStatus: text("schedule_status").notNull().default("none"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("blogs_author_created_idx").on(t.authorUserId, t.createdAt, t.id),
    index("blogs_discovery_idx").on(t.status, t.qualityState, t.visibility, t.publishedAt),
    index("blogs_category_pub_idx").on(t.categoryId, t.publishedAt),
    index("blogs_content_sha256_idx").on(t.contentSha256),
  ],
);

export const blogRevisions = appSchema.table(
  "blog_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    title: text("title").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => blogCategories.id, { onDelete: "restrict" }),
    rawHtml: text("raw_html").notNull(),
    sanitizedHtml: text("sanitized_html").notNull(),
    plainText: text("plain_text").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    contentSha256: text("content_sha256").notNull(),
    simhash64: text("simhash64").notNull().default(""),
    moodText: text("mood_text"),
    coverMediaId: uuid("cover_media_id"),
    visibility: text("visibility").notNull(),
    commentPolicy: text("comment_policy").notNull(),
    hashtagsJson: jsonb("hashtags_json").$type<string[]>().notNull().default([]),
    tagsJson: jsonb("tags_json").$type<string[]>().notNull().default([]),
    inlineMediaIdsJson: jsonb("inline_media_ids_json").$type<string[]>().notNull().default([]),
    changeSummary: text("change_summary").notNull().default(""),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("blog_revisions_blog_rev_uniq").on(t.blogId, t.revisionNumber),
    index("blog_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const blogDrafts = appSchema.table(
  "blog_drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blogId: uuid("blog_id").references(() => blogs.id, { onDelete: "set null" }),
    title: text("title").notNull().default(""),
    categoryId: uuid("category_id").references(() => blogCategories.id, { onDelete: "set null" }),
    bodyHtml: text("body_html").notNull().default(""),
    moodText: text("mood_text"),
    coverMediaId: uuid("cover_media_id"),
    visibility: text("visibility").notNull().default("friends_only"),
    commentPolicy: text("comment_policy").notNull().default("everyone"),
    hashtagsJson: jsonb("hashtags_json").$type<string[]>().notNull().default([]),
    tagsJson: jsonb("tags_json").$type<string[]>().notNull().default([]),
    inlineMediaIdsJson: jsonb("inline_media_ids_json").$type<string[]>().notNull().default([]),
    draftVersion: integer("draft_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("blog_drafts_author_updated_idx").on(t.authorUserId, t.updatedAt)],
);

export const blogMedia = appSchema.table(
  "blog_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("inline"),
    altText: text("alt_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("blog_media_uniq").on(t.blogId, t.mediaObjectId, t.role),
    index("blog_media_object_idx").on(t.mediaObjectId),
  ],
);

export const blogSubscriptions = appSchema.table(
  "blog_subscriptions",
  {
    subscriberUserId: uuid("subscriber_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.subscriberUserId, t.authorUserId] }),
    index("blog_subscriptions_author_idx").on(t.authorUserId),
  ],
);

export const blogKudos = appSchema.table(
  "blog_kudos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fraudDiscounted: boolean("fraud_discounted").notNull().default(false),
    fraudReason: text("fraud_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("blog_kudos_user_blog_uniq").on(t.userId, t.blogId),
    index("blog_kudos_blog_created_idx").on(t.blogId, t.createdAt),
  ],
);

export const savedBlogs = appSchema.table(
  "saved_blogs",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.blogId] }),
    index("saved_blogs_user_created_idx").on(t.userId, t.createdAt),
  ],
);

export const blogQualityConfigs = appSchema.table("blog_quality_configs", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: integer("version").notNull().unique(),
  isActive: boolean("is_active").notNull().default(false),
  weightSubstance: integer("weight_substance").notNull(),
  weightCoherence: integer("weight_coherence").notNull(),
  weightOriginality: integer("weight_originality").notNull(),
  weightCategoryRelevance: integer("weight_category_relevance").notNull(),
  weightTitleConsistency: integer("weight_title_consistency").notNull(),
  weightReaderValue: integer("weight_reader_value").notNull(),
  weightSpamFree: integer("weight_spam_free").notNull(),
  discoverableMinScore: integer("discoverable_min_score").notNull().default(60),
  limitedMinScore: integer("limited_min_score").notNull().default(35),
  reviewConfidenceMin: doublePrecision("review_confidence_min").notNull().default(0.55),
  burstLimitPerHour: integer("burst_limit_per_hour").notNull().default(8),
  notes: text("notes").notNull().default(""),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  activatedByUserId: uuid("activated_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blogQualityAssessments = appSchema.table(
  "blog_quality_assessments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    blogRevisionId: uuid("blog_revision_id")
      .notNull()
      .references(() => blogRevisions.id, { onDelete: "cascade" }),
    configVersion: integer("config_version").notNull(),
    providerName: text("provider_name").notNull(),
    providerVersion: text("provider_version").notNull(),
    categoryProfile: text("category_profile").notNull(),
    deterministicFlagsJson: jsonb("deterministic_flags_json")
      .$type<string[]>()
      .notNull()
      .default([]),
    scoresJson: jsonb("scores_json").$type<Record<string, number>>().notNull().default({}),
    weightedScore: doublePrecision("weighted_score").notNull(),
    confidence: doublePrecision("confidence").notNull(),
    recommendedOutcome: text("recommended_outcome").notNull(),
    finalOutcome: text("final_outcome").notNull(),
    reasonCodesJson: jsonb("reason_codes_json").$type<string[]>().notNull().default([]),
    promptInjectionSuspected: boolean("prompt_injection_suspected").notNull().default(false),
    providerUnavailable: boolean("provider_unavailable").notNull().default(false),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerNotes: text("reviewer_notes"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("blog_quality_assessments_rev_cfg_uniq").on(t.blogRevisionId, t.configVersion),
    index("blog_quality_assessments_blog_idx").on(t.blogId, t.createdAt),
  ],
);

export const blogRankingConfigs = appSchema.table("blog_ranking_configs", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: integer("version").notNull().unique(),
  isActive: boolean("is_active").notNull().default(false),
  weightQuality: integer("weight_quality").notNull(),
  weightEngagement: integer("weight_engagement").notNull(),
  weightReading: integer("weight_reading").notNull(),
  weightRecency: integer("weight_recency").notNull(),
  weightAuthorReliability: integer("weight_author_reliability").notNull(),
  weightNewAuthorDiscovery: integer("weight_new_author_discovery").notNull(),
  notes: text("notes").notNull().default(""),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  activatedByUserId: uuid("activated_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blogRankingSnapshots = appSchema.table(
  "blog_ranking_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    timeframe: text("timeframe").notNull(),
    categoryId: uuid("category_id").references(() => blogCategories.id, { onDelete: "cascade" }),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    rankPosition: integer("rank_position").notNull(),
    score: doublePrecision("score").notNull(),
    signalBreakdownJson: jsonb("signal_breakdown_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    configVersion: integer("config_version").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("blog_ranking_snapshots_lookup_idx").on(t.timeframe, t.categoryId, t.rankPosition),
    index("blog_ranking_snapshots_blog_idx").on(t.blogId),
  ],
);

export const blogReadingAggregates = appSchema.table("blog_reading_aggregates", {
  blogId: uuid("blog_id")
    .primaryKey()
    .references(() => blogs.id, { onDelete: "cascade" }),
  totalViews: integer("total_views").notNull().default(0),
  bucket25Count: integer("bucket_25_count").notNull().default(0),
  bucket50Count: integer("bucket_50_count").notNull().default(0),
  bucket75Count: integer("bucket_75_count").notNull().default(0),
  bucket100Count: integer("bucket_100_count").notNull().default(0),
  avgCompletionRatio: doublePrecision("avg_completion_ratio").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blogEngagementFraudSignals = appSchema.table(
  "blog_engagement_fraud_signals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    subjectUserId: uuid("subject_user_id").references(() => users.id, { onDelete: "set null" }),
    signalType: text("signal_type").notNull(),
    severity: text("severity").notNull().default("moderate"),
    status: text("status").notNull().default("open"),
    detailsJson: jsonb("details_json").$type<Record<string, unknown>>().notNull().default({}),
    discountedCount: integer("discounted_count").notNull().default(0),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerNotes: text("reviewer_notes"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("blog_fraud_signals_status_idx").on(t.status, t.createdAt),
    index("blog_fraud_signals_blog_idx").on(t.blogId),
  ],
);

export const blogFeaturedEntries = appSchema.table(
  "blog_featured_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    editorialLabel: text("editorial_label").notNull().default("Editorial Pick"),
    editorialNote: text("editorial_note").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    featuredByUserId: uuid("featured_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("blog_featured_active_idx").on(t.isActive, t.startsAt, t.endsAt)],
);

export const userBlogPreferences = appSchema.table("user_blog_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  personalizationEnabled: boolean("personalization_enabled").notNull().default(true),
  preferredCategoryIdsJson: jsonb("preferred_category_ids_json")
    .$type<string[]>()
    .notNull()
    .default([]),
  mutedCategoryIdsJson: jsonb("muted_category_ids_json").$type<string[]>().notNull().default([]),
  mutedAuthorIdsJson: jsonb("muted_author_ids_json").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blogReadingSignalDedupes = appSchema.table(
  "blog_reading_signal_dedupes",
  {
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    viewerBucketHash: text("viewer_bucket_hash").notNull(),
    bucketDate: text("bucket_date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.blogId, t.viewerBucketHash, t.bucketDate] }),
    index("blog_reading_signal_dedupes_date_idx").on(t.bucketDate),
  ],
);

export const blogKudosToggleEvents = appSchema.table(
  "blog_kudos_toggle_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blogId: uuid("blog_id")
      .notNull()
      .references(() => blogs.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("blog_kudos_toggle_user_blog_idx").on(t.userId, t.blogId, t.createdAt),
    index("blog_kudos_toggle_created_idx").on(t.createdAt),
  ],
);
