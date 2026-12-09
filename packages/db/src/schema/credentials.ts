import { check, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * Password credentials — never join into general user/profile queries or API models.
 * Store Argon2id PHC strings only (no plaintext, no reversible encryption).
 * `synthetic_disabled` is exclusively for non-authenticable local development seed fixtures.
 * Note: DB format constraints enforce structural shape only, NOT cryptographic strength.
 */
export const credentials = appSchema.table(
  "credentials",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    /** Argon2id PHC string or `!disabled:...` synthetic dev marker. */
    passwordHash: text("password_hash").notNull(),
    /** Algorithm identifier (`argon2id` for real accounts; `synthetic_disabled` for unusable dev seeds). */
    passwordAlgo: text("password_algo").notNull().default("argon2id"),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("credentials_failed_login_nonneg_chk", sql`${t.failedLoginCount} >= 0`),
    check("credentials_algo_chk", sql`${t.passwordAlgo} in ('argon2id','synthetic_disabled')`),
    check(
      "credentials_hash_format_chk",
      sql`(${t.passwordAlgo} = 'argon2id' and ${t.passwordHash} ~ '^\\$argon2id\\$v=19\\$m=[0-9]+,t=[0-9]+,p=[0-9]+\\$[A-Za-z0-9+/=_-]+\\$[A-Za-z0-9+/=_-]+$') or (${t.passwordAlgo} = 'synthetic_disabled' and ${t.passwordHash} ~ '^!disabled:[a-z0-9_:-]{8,128}$')`,
    ),
  ],
);
