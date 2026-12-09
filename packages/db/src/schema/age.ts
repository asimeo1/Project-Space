import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users.js";

/**
 * Fail-closed protective default restrictions stored in `user_age_state.age_restrictions`.
 * Missing or unresolved assurance NEVER grants adult capabilities or public exposure.
 */
export const DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS = {
  allowPublicShowcase: false,
  allowSearchIndexing: false,
  allowUnsolicitedAdultMessages: false,
  allowPublicSocialHandles: false,
  allowAdultCapabilities: false,
} as const;

export type AgeRestrictionsRecord = {
  allowPublicShowcase: boolean;
  allowSearchIndexing: boolean;
  allowUnsolicitedAdultMessages: boolean;
  allowPublicSocialHandles: boolean;
  allowAdultCapabilities: boolean;
};

/**
 * Age eligibility — DOB and assurance metadata are restricted PII, never public.
 * `age_band` is a cached projection reconciled against DOB + assurance status using an explicit evaluation date.
 */
export const userAgeState = pgTable(
  "user_age_state",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    dateOfBirth: date("date_of_birth").notNull(),
    ageEligibility: text("age_eligibility").notNull(),
    ageBand: text("age_band").notNull(),
    ageAssuranceStatus: text("age_assurance_status").notNull().default("self_declared"),
    ageAssuranceConfidence: integer("age_assurance_confidence"),
    /** Effective protective restriction flags — explicit fail-closed JSON object (never empty `{}`). */
    ageRestrictions: jsonb("age_restrictions")
      .$type<AgeRestrictionsRecord>()
      .notNull()
      .default({ ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS }),
    manualAgeLock: boolean("manual_age_lock").notNull().default(false),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "user_age_state_eligibility_chk",
      sql`${t.ageEligibility} in ('eligible_16_plus','rejected_underage','unresolved')`,
    ),
    check(
      "user_age_state_band_chk",
      sql`${t.ageBand} in ('underage','minor_16_17','adult','unknown')`,
    ),
    check(
      "user_age_state_assurance_chk",
      sql`${t.ageAssuranceStatus} in ('self_declared','pending_vendor','verified','failed','manual_review')`,
    ),
    check(
      "user_age_state_consistency_chk",
      sql`(${t.ageEligibility} = 'rejected_underage' and ${t.ageBand} = 'underage') or (${t.ageEligibility} = 'unresolved' and ${t.ageBand} = 'unknown') or (${t.ageEligibility} = 'eligible_16_plus' and ${t.ageBand} in ('minor_16_17','adult'))`,
    ),
    check(
      "user_age_state_confidence_chk",
      sql`${t.ageAssuranceConfidence} is null or (${t.ageAssuranceConfidence} >= 0 and ${t.ageAssuranceConfidence} <= 100)`,
    ),
    check("user_age_state_dob_min_chk", sql`${t.dateOfBirth} >= date '1900-01-01'`),
    check(
      "user_age_state_restrictions_obj_chk",
      sql`jsonb_typeof(${t.ageRestrictions}) = 'object' and ${t.ageRestrictions} ? 'allowAdultCapabilities' and ${t.ageRestrictions} ? 'allowPublicShowcase' and ${t.ageRestrictions} ? 'allowSearchIndexing' and ${t.ageRestrictions} ? 'allowUnsolicitedAdultMessages' and ${t.ageRestrictions} ? 'allowPublicSocialHandles'`,
    ),
  ],
);

export const ageAssuranceRecords = pgTable(
  "age_assurance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: text("status").notNull(),
    confidence: integer("confidence"),
    provider: text("provider"),
    evidenceMeta: jsonb("evidence_meta").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("age_assurance_records_user_id_idx").on(t.userId),
    check(
      "age_assurance_records_status_chk",
      sql`${t.status} in ('pending','verified','failed','manual_review','revoked')`,
    ),
    check(
      "age_assurance_records_confidence_chk",
      sql`${t.confidence} is null or (${t.confidence} >= 0 and ${t.confidence} <= 100)`,
    ),
    check(
      "age_assurance_records_meta_obj_chk",
      sql`jsonb_typeof(${t.evidenceMeta}) = 'object' and octet_length(${t.evidenceMeta}::text) <= 16384`,
    ),
  ],
);
