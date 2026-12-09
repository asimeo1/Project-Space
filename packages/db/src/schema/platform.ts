import { boolean, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

export const brandingConfig = appSchema.table("branding_config", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: text("key").notNull().unique(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformSettings = appSchema.table("platform_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: text("key").notNull().unique(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Account deletion lifecycle stub — soft delete ≠ lawful erasure.
 */
export const dataDeletionRequests = appSchema.table("data_deletion_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("requested"),
  legalHold: boolean("legal_hold").notNull().default(false),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});
