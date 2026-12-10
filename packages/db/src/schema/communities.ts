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
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export type CommunityMembershipModel = "public" | "approval_required" | "private_invite_only";
export type CommunityContentVisibility = "public" | "members_only";
export type CommunityStatus =
  "pending_moderation" | "active" | "restricted" | "quarantined" | "removed" | "archived";
export type CommunityMemberRole = "owner" | "admin" | "moderator" | "member";
export type CommunityMemberStatus = "active" | "muted" | "banned" | "left";

export const communityCategories = appSchema.table("community_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const communities = appSchema.table(
  "communities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => communityCategories.id, { onDelete: "restrict" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    membershipModel: text("membership_model")
      .$type<CommunityMembershipModel>()
      .notNull()
      .default("public"),
    contentVisibility: text("content_visibility")
      .$type<CommunityContentVisibility>()
      .notNull()
      .default("public"),
    status: text("status").$type<CommunityStatus>().notNull().default("pending_moderation"),
    description: text("description").notNull().default(""),
    rulesText: text("rules_text").notNull().default(""),
    welcomeText: text("welcome_text").notNull().default(""),
    tagsJson: jsonb("tags_json").$type<string[]>().notNull().default([]),
    avatarMediaId: uuid("avatar_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    bannerMediaId: uuid("banner_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    emblemAssetSlug: text("emblem_asset_slug"),
    themeConfigJson: jsonb("theme_config_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    memberCount: integer("member_count").notNull().default(1),
    discussionCount: integer("discussion_count").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(1),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    isOfficial: boolean("is_official").notNull().default(false),
    legalHold: boolean("legal_hold").notNull().default(false),
    legalHoldReason: text("legal_hold_reason"),
    legalHoldSetByUserId: uuid("legal_hold_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalHoldSetAt: timestamp("legal_hold_set_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("communities_directory_idx").on(
      t.status,
      t.membershipModel,
      t.categoryId,
      t.memberCount,
      t.createdAt,
    ),
    index("communities_owner_idx").on(t.ownerUserId, t.status),
  ],
);

export const communityRevisions = appSchema.table(
  "community_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    revisionNumber: integer("revision_number").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    rulesText: text("rules_text").notNull().default(""),
    welcomeText: text("welcome_text").notNull().default(""),
    themeConfigJson: jsonb("theme_config_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    avatarMediaId: uuid("avatar_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    bannerMediaId: uuid("banner_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    emblemAssetSlug: text("emblem_asset_slug"),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("community_revisions_uniq").on(t.communityId, t.revisionNumber),
    index("community_revisions_mod_item_idx").on(t.moderationItemId),
  ],
);

export const communityMembers = appSchema.table(
  "community_members",
  {
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<CommunityMemberRole>().notNull().default("member"),
    status: text("status").$type<CommunityMemberStatus>().notNull().default("active"),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    restrictionReason: text("restriction_reason"),
    restrictedByUserId: uuid("restricted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.communityId, t.userId] }),
    index("community_members_user_idx").on(t.userId, t.status, t.communityId),
    index("community_members_comm_role_idx").on(t.communityId, t.status, t.role),
  ],
);

export const communityJoinRequests = appSchema.table("community_join_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  communityId: uuid("community_id")
    .notNull()
    .references(() => communities.id, { onDelete: "cascade" }),
  applicantUserId: uuid("applicant_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  noteText: text("note_text").notNull().default(""),
  status: text("status").notNull().default("pending"),
  moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
    onDelete: "set null",
  }),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const communityInvitations = appSchema.table(
  "community_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    inviterUserId: uuid("inviter_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    inviteeUserId: uuid("invitee_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("community_invitations_invitee_idx").on(t.inviteeUserId, t.status, t.createdAt)],
);

export const communityAnnouncements = appSchema.table(
  "community_announcements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    rawSource: text("raw_source").notNull(),
    sanitizedHtml: text("sanitized_html").notNull().default(""),
    plainText: text("plain_text").notNull().default(""),
    isPinned: boolean("is_pinned").notNull().default(false),
    status: text("status").notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("community_announcements_comm_idx").on(
      t.communityId,
      t.status,
      t.isPinned,
      t.publishedAt,
    ),
    index("community_announcements_mod_item_idx").on(t.moderationItemId),
  ],
);

export const communityActivityEvents = appSchema.table(
  "community_activity_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    safeSummary: text("safe_summary").notNull(),
    visibility: text("visibility").notNull().default("members_only"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("community_activity_comm_created_idx").on(t.communityId, t.createdAt)],
);

export const communityConfig = appSchema.table("community_config", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: integer("version").notNull().unique(),
  isActive: boolean("is_active").notNull().default(false),
  eligibilityMode: text("eligibility_mode").notNull().default("phase9_progression_required"),
  minCreationLevel: integer("min_creation_level").notNull().default(5),
  progressionApprovedForProduction: boolean("progression_approved_for_production")
    .notNull()
    .default(false),
  minAccountAgeDays: integer("min_account_age_days").notNull().default(7),
  maxOwnedCommunitiesPerUser: integer("max_owned_communities_per_user").notNull().default(3),
  maxCommunityInvitesPerDay: integer("max_community_invites_per_day").notNull().default(20),
  requireHumanApprovalForPublic: boolean("require_human_approval_for_public")
    .notNull()
    .default(false),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  changeReason: text("change_reason").notNull().default("initial_default"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const communityModerationActions = appSchema.table(
  "community_moderation_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    communityId: uuid("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    actorScope: text("actor_scope").notNull(),
    actionType: text("action_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    reason: text("reason").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("community_mod_actions_comm_created_idx").on(t.communityId, t.createdAt)],
);
