import { check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { userEmails, users } from "./users.js";

/**
 * Unified hashed tokens for email verification, password recovery, and future recovery flows.
 * - Canonical digest: 64-character lowercase hex SHA-256 (`^[0-9a-f]{64}$`).
 * - `email_verification` tokens are immutably bound to `target_email_id` + `target_email_normalized`
 *   so a token issued for one address can never verify a replacement email address.
 * - Consume atomically: UPDATE ... WHERE consumed_at IS NULL AND revoked_at IS NULL RETURNING *.
 */
export const accountTokens = appSchema.table(
  "account_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** Immutable target email binding required for `email_verification` tokens. */
    targetEmailId: uuid("target_email_id").references(() => userEmails.id, {
      onDelete: "restrict",
    }),
    targetEmailNormalized: text("target_email_normalized"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("account_tokens_token_hash_uidx").on(t.tokenHash),
    index("account_tokens_user_purpose_idx").on(t.userId, t.purpose),
    index("account_tokens_expires_at_idx").on(t.expiresAt),
    check(
      "account_tokens_purpose_chk",
      sql`${t.purpose} in ('email_verification','email_change_verification','password_recovery','account_recovery')`,
    ),
    check("account_tokens_hash_sha256_chk", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "account_tokens_lifecycle_chk",
      sql`${t.expiresAt} > ${t.createdAt} and (${t.consumedAt} is null or ${t.consumedAt} >= ${t.createdAt}) and (${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt}) and not (${t.consumedAt} is not null and ${t.revokedAt} is not null)`,
    ),
    check(
      "account_tokens_email_binding_chk",
      sql`${t.purpose} not in ('email_verification','email_change_verification') or (${t.targetEmailId} is not null and ${t.targetEmailNormalized} is not null and ${t.targetEmailNormalized} = lower(btrim(${t.targetEmailNormalized})) and position('@' in ${t.targetEmailNormalized}) > 1)`,
    ),
  ],
);
