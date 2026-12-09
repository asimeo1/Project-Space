import {
  bigint,
  boolean,
  check,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * MFA foundations. Secrets are versioned AES-256-GCM ciphertext only — never plaintext.
 * Recovery codes are stored strictly as canonical 64-char lowercase hex SHA-256 digests.
 */
export const mfaFactors = appSchema.table(
  "mfa_factors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    method: text("method").notNull(),
    /** Ciphertext only — encrypted with versioned key ring (never plaintext). */
    secretEncrypted: text("secret_encrypted"),
    keyVersion: text("key_version"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    required: boolean("required").notNull().default(false),
    /** Monotonic RFC 6238 TOTP time-step counter preventing replay within the verification window. */
    lastUsedTotpStep: bigint("last_used_totp_step", { mode: "number" }),
    label: text("label"),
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
    check(
      "mfa_factors_totp_step_chk",
      sql`${t.lastUsedTotpStep} is null or ${t.lastUsedTotpStep} >= 0`,
    ),
    check(
      "mfa_factors_label_chk",
      sql`${t.label} is null or (length(btrim(${t.label})) >= 1 and length(${t.label}) <= 64)`,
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

/**
 * Short-lived, purpose-bound, attempt-limited MFA authentication/enrollment challenges.
 * Raw challenge token is returned once to the caller and never stored; only SHA-256 hex digest is persisted.
 */
export const mfaChallenges = appSchema.table(
  "mfa_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull(),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    passwordVerifiedAt: timestamp("password_verified_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    redirectTo: text("redirect_to"),
    ip: text("ip"),
    countryApprox: text("country_approx"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("mfa_challenges_token_hash_uidx").on(t.tokenHash),
    index("mfa_challenges_user_active_idx")
      .on(t.userId, t.expiresAt)
      .where(sql`${t.consumedAt} is null and ${t.revokedAt} is null`),
    check(
      "mfa_challenges_purpose_chk",
      sql`${t.purpose} in ('mfa_login_verify', 'mfa_enrollment_required')`,
    ),
    check("mfa_challenges_token_hash_sha256_chk", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "mfa_challenges_attempts_chk",
      sql`${t.attemptCount} >= 0 and ${t.maxAttempts} >= 1 and ${t.maxAttempts} <= 20 and ${t.attemptCount} <= ${t.maxAttempts}`,
    ),
    check(
      "mfa_challenges_redirect_chk",
      sql`${t.redirectTo} is null or length(${t.redirectTo}) <= 512`,
    ),
    check(
      "mfa_challenges_country_approx_chk",
      sql`${t.countryApprox} is null or ${t.countryApprox} ~ '^[A-Z]{2}$'`,
    ),
    check(
      "mfa_challenges_lifecycle_chk",
      sql`${t.expiresAt} > ${t.createdAt} and (${t.consumedAt} is null or ${t.consumedAt} >= ${t.createdAt}) and (${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt}) and not (${t.consumedAt} is not null and ${t.revokedAt} is not null)`,
    ),
  ],
);
