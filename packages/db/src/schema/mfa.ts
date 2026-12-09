import { boolean, check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * MFA foundations. Secrets are ciphertext + key version only.
 * Do not enable MFA auth until Phase 1C/1D with real KMS-backed encryption.
 * Do not store readable recovery codes — canonical SHA-256 hex hashes only.
 */
export const mfaFactors = appSchema.table(
  "mfa_factors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    method: text("method").notNull(),
    /** Ciphertext only — requires KMS/app key management before enrollment is enabled. */
    secretEncrypted: text("secret_encrypted"),
    keyVersion: text("key_version"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    required: boolean("required").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("mfa_factors_user_id_idx").on(t.userId),
    check("mfa_factors_method_chk", sql`${t.method} in ('totp','webauthn')`),
    check(
      "mfa_factors_secret_key_pair_chk",
      sql`(${t.secretEncrypted} is null) = (${t.keyVersion} is null)`,
    ),
    check(
      "mfa_factors_timestamps_chk",
      sql`(${t.verifiedAt} is null or ${t.verifiedAt} >= ${t.createdAt}) and (${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt})`,
    ),
  ],
);

export const mfaRecoveryCodes = appSchema.table(
  "mfa_recovery_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mfa_recovery_codes_code_hash_uidx").on(t.codeHash),
    index("mfa_recovery_codes_user_id_idx").on(t.userId),
    check("mfa_recovery_codes_hash_sha256_chk", sql`${t.codeHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "mfa_recovery_codes_used_at_chk",
      sql`${t.usedAt} is null or ${t.usedAt} >= ${t.createdAt}`,
    ),
  ],
);
