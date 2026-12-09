import { check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * Policy catalogue + acceptance records. A DB row is not legal authorisation by itself.
 */
export const legalPolicies = appSchema.table(
  "legal_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    policyType: text("policy_type").notNull(),
    policyVersion: text("policy_version").notNull(),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("legal_policies_type_version_uidx").on(t.policyType, t.policyVersion),
    check(
      "legal_policies_type_chk",
      sql`${t.policyType} in ('terms_of_service','privacy_policy','community_standards')`,
    ),
  ],
);

export const legalConsentRecords = appSchema.table(
  "legal_consent_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    policyId: uuid("policy_id")
      .notNull()
      .references(() => legalPolicies.id, { onDelete: "restrict" }),
    policyType: text("policy_type").notNull(),
    policyVersion: text("policy_version").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    supersededById: uuid("superseded_by_id"),
    ip: text("ip"),
    sessionId: uuid("session_id"),
  },
  (t) => [
    index("legal_consent_records_user_id_idx").on(t.userId),
    index("legal_consent_records_policy_id_idx").on(t.policyId),
  ],
);
