import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

/**
 * Password credentials — never join into general user/profile queries or API models.
 * Store Argon2id PHC strings only (no plaintext, no reversible encryption).
 */
export const credentials = pgTable("credentials", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  /** Argon2id PHC string. */
  passwordHash: text("password_hash").notNull(),
  /** Algorithm identifier for future parameter upgrades (e.g. argon2id). */
  passwordAlgo: text("password_algo").notNull().default("argon2id"),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
