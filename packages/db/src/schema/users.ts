import { boolean, check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";

/**
 * Core identity — no credentials, DOB, or MFA secrets.
 * Public API models must not expose email or age fields from related tables.
 */
export const users = appSchema.table(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Safe-to-expose account identifier (not the session credential). */
    publicAccountId: uuid("public_account_id").defaultRandom().notNull(),
    username: text("username").notNull(),
    /** NFKC + lower-case normalization for uniqueness. */
    usernameNormalized: text("username_normalized").notNull(),
    displayName: text("display_name").notNull(),
    accountStatus: text("account_status").notNull().default("pending_verification"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
    scheduledPurgeAt: timestamp("scheduled_purge_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("users_public_account_id_uidx").on(t.publicAccountId),
    uniqueIndex("users_username_normalized_uidx").on(t.usernameNormalized),
    index("users_account_status_idx").on(t.accountStatus),
    index("users_deleted_at_idx").on(t.deletedAt),
    check(
      "users_account_status_chk",
      sql`${t.accountStatus} in ('pending_verification','active','restricted','suspended','terminated','deleted')`,
    ),
    check(
      "users_username_norm_chk",
      sql`length(btrim(${t.username})) >= 1 and ${t.usernameNormalized} = lower(btrim(${t.usernameNormalized})) and length(${t.usernameNormalized}) >= 1`,
    ),
    check(
      "users_lifecycle_timestamps_chk",
      sql`(${t.deletedAt} is null or ${t.deletedAt} >= ${t.createdAt}) and (${t.restoredAt} is null or (${t.deletedAt} is not null and ${t.restoredAt} >= ${t.deletedAt})) and (${t.accountStatus} <> 'deleted' or ${t.deletedAt} is not null) and (${t.scheduledPurgeAt} is null or (${t.deletedAt} is not null and ${t.scheduledPurgeAt} >= ${t.deletedAt}))`,
    ),
  ],
);

export const reservedUsernames = appSchema.table(
  "reserved_usernames",
  {
    usernameNormalized: text("username_normalized").primaryKey(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "reserved_usernames_norm_chk",
      sql`${t.usernameNormalized} = lower(btrim(${t.usernameNormalized})) and length(${t.usernameNormalized}) >= 1`,
    ),
  ],
);

export const userEmails = appSchema.table(
  "user_emails",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    /** Lower-case + trim only — no provider-specific transformations. */
    emailNormalized: text("email_normalized").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_emails_email_normalized_uidx").on(t.emailNormalized),
    uniqueIndex("user_emails_one_primary_per_user_uidx")
      .on(t.userId)
      .where(sql`${t.isPrimary} = true`),
    index("user_emails_user_id_idx").on(t.userId),
    check(
      "user_emails_norm_chk",
      sql`length(btrim(${t.email})) >= 3 and ${t.emailNormalized} = lower(btrim(${t.emailNormalized})) and position('@' in ${t.emailNormalized}) > 1`,
    ),
    check(
      "user_emails_verified_at_chk",
      sql`${t.verifiedAt} is null or ${t.verifiedAt} >= ${t.createdAt}`,
    ),
  ],
);
