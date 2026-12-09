import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export const STANDARD_PROFILE_SECTION_KEYS = [
  "interests",
  "hobbies",
  "music",
  "movies",
  "television",
  "books",
  "gaming",
  "heroes",
] as const;

export type StandardProfileSectionKey = (typeof STANDARD_PROFILE_SECTION_KEYS)[number];

export const profiles = appSchema.table(
  "profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    avatarMediaId: uuid("avatar_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    pendingAvatarMediaId: uuid("pending_avatar_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    bannerMediaId: uuid("banner_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    pendingBannerMediaId: uuid("pending_banner_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    headline: text("headline").notNull().default(""),
    mood: text("mood").notNull().default(""),
    personalQuote: text("personal_quote").notNull().default(""),
    aboutMe: text("about_me").notNull().default(""),
    whoIdLikeToMeet: text("who_id_like_to_meet").notNull().default(""),
    publishedRevisionNumber: integer("published_revision_number").notNull().default(0),
    latestRevisionNumber: integer("latest_revision_number").notNull().default(0),
    profileViewCount: bigint("profile_view_count", { mode: "number" }).notNull().default(0),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
    profileCompletedAt: timestamp("profile_completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("profiles_headline_len_chk", sql`char_length(${t.headline}) <= 160`),
    check("profiles_mood_len_chk", sql`char_length(${t.mood}) <= 64`),
    check("profiles_quote_len_chk", sql`char_length(${t.personalQuote}) <= 280`),
    check("profiles_about_len_chk", sql`char_length(${t.aboutMe}) <= 4000`),
    check("profiles_meet_len_chk", sql`char_length(${t.whoIdLikeToMeet}) <= 2000`),
    check(
      "profiles_revisions_chk",
      sql`${t.publishedRevisionNumber} >= 0 and ${t.latestRevisionNumber} >= ${t.publishedRevisionNumber}`,
    ),
    check("profiles_view_count_chk", sql`${t.profileViewCount} >= 0`),
  ],
);

export const profileSections = appSchema.table(
  "profile_sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.userId, { onDelete: "cascade" }),
    sectionKey: text("section_key").notNull(),
    sectionKind: text("section_kind").notNull().default("standard"),
    title: text("title").notNull(),
    bodyText: text("body_text").notNull().default(""),
    displayOrder: integer("display_order").notNull().default(0),
    isProtected: boolean("is_protected").notNull().default(false),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("profile_sections_user_key_uniq").on(t.userId, t.sectionKey),
    index("profile_sections_user_order_idx").on(t.userId, t.displayOrder),
    check("profile_sections_key_chk", sql`${t.sectionKey} ~ '^[a-z0-9_]{2,48}$'`),
    check("profile_sections_kind_chk", sql`${t.sectionKind} in ('standard','custom')`),
    check("profile_sections_title_len_chk", sql`char_length(${t.title}) between 1 and 80`),
    check("profile_sections_body_len_chk", sql`char_length(${t.bodyText}) <= 2000`),
    check("profile_sections_order_chk", sql`${t.displayOrder} >= 0`),
  ],
);

export interface ProfileRevisionSnapshot {
  displayName?: string;
  headline: string;
  mood: string;
  personalQuote: string;
  aboutMe: string;
  whoIdLikeToMeet: string;
  sections: Array<{
    sectionKey: string;
    title: string;
    bodyText: string;
    displayOrder: number;
  }>;
  socialHandles: Array<{
    platform: "instagram" | "tiktok" | "discord";
    handleValue: string;
    canonicalUrl: string | null;
  }>;
}

export const profileRevisions = appSchema.table(
  "profile_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.userId, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    payloadSnapshot: jsonb("payload_snapshot")
      .$type<ProfileRevisionSnapshot>()
      .notNull()
      .default({} as ProfileRevisionSnapshot),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("pending_moderation"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("profile_revisions_user_rev_uniq").on(t.userId, t.revisionNumber),
    check("profile_revisions_num_chk", sql`${t.revisionNumber} >= 1`),
    check(
      "profile_revisions_status_chk",
      sql`${t.status} in ('pending_moderation','approved_published','rejected','quarantined','superseded')`,
    ),
  ],
);

export const profileSocialHandles = appSchema.table(
  "profile_social_handles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.userId, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    handleValue: text("handle_value").notNull(),
    canonicalUrl: text("canonical_url"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    moderationState: text("moderation_state").notNull().default("pending_automated_assessment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("profile_social_handles_user_platform_uniq").on(t.userId, t.platform),
    check(
      "profile_social_handles_platform_chk",
      sql`${t.platform} in ('instagram','tiktok','discord')`,
    ),
    check("profile_social_handles_value_chk", sql`char_length(${t.handleValue}) between 1 and 64`),
  ],
);

export const friendRequests = appSchema.table(
  "friend_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requesterUserId: uuid("requester_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("pending"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("friend_requests_no_self_chk", sql`${t.requesterUserId} <> ${t.recipientUserId}`),
    check(
      "friend_requests_status_chk",
      sql`${t.status} in ('pending','accepted','rejected','cancelled')`,
    ),
  ],
);

export const friendships = appSchema.table(
  "friendships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userLowId: uuid("user_low_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    userHighId: uuid("user_high_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    initiatedByUserId: uuid("initiated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("friendships_pair_uniq").on(t.userLowId, t.userHighId),
    check("friendships_ordered_pair_chk", sql`${t.userLowId} < ${t.userHighId}`),
  ],
);

export const featuredFriends = appSchema.table(
  "featured_friends",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    friendUserId: uuid("friend_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "featured_friends_pk", columns: [t.userId, t.friendUserId] }),
    unique("featured_friends_user_pos_uniq").on(t.userId, t.position),
    check("featured_friends_no_self_chk", sql`${t.userId} <> ${t.friendUserId}`),
    check("featured_friends_pos_chk", sql`${t.position} between 1 and 8`),
  ],
);

export const favorites = appSchema.table(
  "favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetUserId: uuid("target_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "favorites_pk", columns: [t.userId, t.targetUserId] }),
    check("favorites_no_self_chk", sql`${t.userId} <> ${t.targetUserId}`),
  ],
);

export const userBlocks = appSchema.table(
  "user_blocks",
  {
    blockerUserId: uuid("blocker_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    blockedUserId: uuid("blocked_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reasonNote: text("reason_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "user_blocks_pk", columns: [t.blockerUserId, t.blockedUserId] }),
    check("user_blocks_no_self_chk", sql`${t.blockerUserId} <> ${t.blockedUserId}`),
    check(
      "user_blocks_reason_len_chk",
      sql`${t.reasonNote} is null or char_length(${t.reasonNote}) <= 250`,
    ),
  ],
);
