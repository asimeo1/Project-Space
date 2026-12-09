import { check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * Opaque server-managed sessions.
 * Canonical token digest: 64-character lowercase hex SHA-256 (`^[0-9a-f]{64}$`).
 */
export const sessions = appSchema.table(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** Idle expiry boundary (updated with activity in Phase 1C). */
    idleExpiresAt: timestamp("idle_expires_at", { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    sessionScope: text("session_scope").notNull().default("standard"),
    lastReauthenticatedAt: timestamp("last_reauthenticated_at", { withTimezone: true }),
    deviceSummary: text("device_summary"),
    countryApprox: text("country_approx"),
    /** Distinguishes ordinary `'user'` sessions from MFA-verified `'staff'` sessions. */
    sessionPrivilegeTier: text("session_privilege_tier").notNull().default("user"),
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    lastStepUpAt: timestamp("last_step_up_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_uidx").on(t.tokenHash),
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_user_active_idx").on(t.userId, t.revokedAt),
    index("sessions_user_active_created_idx")
      .on(t.userId, t.createdAt)
      .where(sql`${t.revokedAt} is null`),
    index("sessions_idle_expires_at_idx").on(t.idleExpiresAt),
    index("sessions_absolute_expires_at_idx").on(t.absoluteExpiresAt),
    index("sessions_revoked_at_idx").on(t.revokedAt),
    check("sessions_token_hash_sha256_chk", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "sessions_expiry_order_chk",
      sql`${t.idleExpiresAt} > ${t.createdAt} and ${t.absoluteExpiresAt} >= ${t.idleExpiresAt} and ${t.lastSeenAt} >= ${t.createdAt}`,
    ),
    check(
      "sessions_revocation_chk",
      sql`(${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt}) and (${t.revokedReason} is null or ${t.revokedAt} is not null)`,
    ),
    check("sessions_scope_chk", sql`${t.sessionScope} in ('standard', 'restricted_appeals')`),
    check(
      "sessions_reauth_chk",
      sql`${t.lastReauthenticatedAt} is null or ${t.lastReauthenticatedAt} >= ${t.createdAt}`,
    ),
    check(
      "sessions_device_summary_chk",
      sql`${t.deviceSummary} is null or (length(btrim(${t.deviceSummary})) >= 1 and length(${t.deviceSummary}) <= 128)`,
    ),
    check(
      "sessions_country_approx_chk",
      sql`${t.countryApprox} is null or ${t.countryApprox} ~ '^[A-Z]{2}$'`,
    ),
    check("sessions_privilege_tier_chk", sql`${t.sessionPrivilegeTier} in ('user', 'staff')`),
    check(
      "sessions_staff_requires_mfa_chk",
      sql`${t.sessionPrivilegeTier} <> 'staff' or ${t.mfaVerifiedAt} is not null`,
    ),
    check(
      "sessions_mfa_verified_at_chk",
      sql`${t.mfaVerifiedAt} is null or ${t.mfaVerifiedAt} >= ${t.createdAt} - interval '15 minutes'`,
    ),
    check(
      "sessions_last_step_up_at_chk",
      sql`${t.lastStepUpAt} is null or ${t.lastStepUpAt} >= ${t.createdAt} - interval '15 minutes'`,
    ),
  ],
);

export const deviceSessions = appSchema.table(
  "device_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    deviceTokenHash: text("device_token_hash").notNull(),
    label: text("label"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("device_sessions_token_hash_uidx").on(t.deviceTokenHash),
    index("device_sessions_user_id_idx").on(t.userId),
    check("device_sessions_token_hash_sha256_chk", sql`${t.deviceTokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "device_sessions_timestamps_chk",
      sql`${t.lastSeenAt} >= ${t.createdAt} and (${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt})`,
    ),
  ],
);
