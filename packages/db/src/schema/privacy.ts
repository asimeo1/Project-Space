import { boolean, jsonb, timestamp, uuid } from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * Privacy settings stub — expand in Phase 3.
 * Minor protective defaults should be set on account create (Phase 1E).
 */
export const privacySettings = appSchema.table("privacy_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  searchEngineIndexingAllowed: boolean("search_engine_indexing_allowed").notNull().default(false),
  showcaseEligible: boolean("showcase_eligible").notNull().default(false),
  socialHandlesPublic: boolean("social_handles_public").notNull().default(false),
  allowUnsolicitedMessages: boolean("allow_unsolicited_messages").notNull().default(false),
  flags: jsonb("flags").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
