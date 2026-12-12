import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * Phase 13 controlled-launch invites.
 * Enable invite-only registration without flipping PUBLIC_REGISTRATION_ENABLED.
 */
export const launchInvites = appSchema.table(
  "launch_invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tokenHash: text("token_hash").notNull(),
    emailNormalized: text("email_normalized"),
    label: text("label"),
    maxUses: integer("max_uses").notNull().default(1),
    useCount: integer("use_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    notes: text("notes"),
  },
  (t) => [
    uniqueIndex("launch_invites_token_hash_uidx").on(t.tokenHash),
    index("launch_invites_email_idx").on(t.emailNormalized),
    index("launch_invites_expires_idx").on(t.expiresAt),
    check("launch_invites_token_hash_sha256_chk", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "launch_invites_email_norm_chk",
      sql`${t.emailNormalized} is null or (${t.emailNormalized} = lower(btrim(${t.emailNormalized})) and position('@' in ${t.emailNormalized}) > 1)`,
    ),
    check("launch_invites_max_uses_chk", sql`${t.maxUses} >= 1 and ${t.maxUses} <= 10000`),
    check(
      "launch_invites_use_count_chk",
      sql`${t.useCount} >= 0 and ${t.useCount} <= ${t.maxUses}`,
    ),
  ],
);

export const launchInviteRedemptions = appSchema.table(
  "launch_invite_redemptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inviteId: uuid("invite_id")
      .notNull()
      .references(() => launchInvites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow(),
    requestId: text("request_id"),
  },
  (t) => [
    uniqueIndex("launch_invite_redemptions_user_uidx").on(t.userId),
    index("launch_invite_redemptions_invite_idx").on(t.inviteId, t.redeemedAt),
  ],
);

/**
 * Provider-independent age-assurance session records.
 * Client claims never independently grant verified age status.
 */
export const ageAssuranceSessions = appSchema.table(
  "age_assurance_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerSessionRef: text("provider_session_ref"),
    status: text("status").notNull().default("created"),
    resultAgeBand: text("result_age_band"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    callbackNonceHash: text("callback_nonce_hash"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("age_assurance_sessions_user_idx").on(t.userId, t.createdAt),
    index("age_assurance_sessions_status_idx").on(t.status, t.expiresAt),
    uniqueIndex("age_assurance_sessions_provider_ref_uidx")
      .on(t.provider, t.providerSessionRef)
      .where(sql`${t.providerSessionRef} is not null`),
    check(
      "age_assurance_sessions_status_chk",
      sql`${t.status} in ('created','pending','completed','failed','expired','revoked','manual_review')`,
    ),
    check(
      "age_assurance_sessions_age_band_chk",
      sql`${t.resultAgeBand} is null or ${t.resultAgeBand} in ('under_minimum','16_17','18_plus','unable_to_verify')`,
    ),
  ],
);
