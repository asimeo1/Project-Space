import { boolean, check, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

export type ProfileVisibilityLevel = "public" | "members_only" | "friends_only" | "private";
export type FriendRequestPolicyLevel = "everyone" | "friends_of_friends" | "none";

/**
 * Privacy & discovery settings — expanded in Phase 3 (`0010_phase3_profiles_and_social.sql`).
 * Effective settings are ALWAYS intersected with `computeEffectiveAgePermissions()` so minors
 * and unverified accounts cannot opt into restricted public exposure.
 */
export const privacySettings = appSchema.table(
  "privacy_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    searchEngineIndexingAllowed: boolean("search_engine_indexing_allowed").notNull().default(false),
    showcaseEligible: boolean("showcase_eligible").notNull().default(false),
    socialHandlesPublic: boolean("social_handles_public").notNull().default(false),
    allowUnsolicitedMessages: boolean("allow_unsolicited_messages").notNull().default(false),
    profileVisibility: text("profile_visibility")
      .$type<ProfileVisibilityLevel>()
      .notNull()
      .default("friends_only"),
    discoverableInBrowse: boolean("discoverable_in_browse").notNull().default(false),
    discoverableInSearch: boolean("discoverable_in_search").notNull().default(false),
    friendRequestPolicy: text("friend_request_policy")
      .$type<FriendRequestPolicyLevel>()
      .notNull()
      .default("everyone"),
    friendsListVisibility: text("friends_list_visibility")
      .$type<ProfileVisibilityLevel>()
      .notNull()
      .default("friends_only"),
    showOnlineStatus: boolean("show_online_status").notNull().default(false),
    showLastOnline: boolean("show_last_online").notNull().default(false),
    showViewCounter: boolean("show_view_counter").notNull().default(false),
    flags: jsonb("flags").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "privacy_settings_profile_visibility_chk",
      sql`${t.profileVisibility} in ('public','members_only','friends_only','private')`,
    ),
    check(
      "privacy_settings_friend_request_policy_chk",
      sql`${t.friendRequestPolicy} in ('everyone','friends_of_friends','none')`,
    ),
    check(
      "privacy_settings_friends_list_visibility_chk",
      sql`${t.friendsListVisibility} in ('public','members_only','friends_only','private')`,
    ),
  ],
);
