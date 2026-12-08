import {
  boolean,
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
import { check } from "drizzle-orm/pg-core";
import { users } from "./users.js";

/**
 * Age eligibility — DOB is restricted PII, never public.
 * age_band is a cached projection; reconcile against DOB + assurance status.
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
    /** Effective protective restriction flags (JSON object). */
    ageRestrictions: jsonb("age_restrictions").notNull().default({}),
    manualAgeLock: boolean("manual_age_lock").notNull().default(false),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "user_age_state_eligibility_chk",
      sql`${t.ageEligibility} in ('eligible_16_plus','rejected_underage')`,
    ),
    check("user_age_state_band_chk", sql`${t.ageBand} in ('adult','minor_16_17')`),
    check(
      "user_age_state_assurance_chk",
      sql`${t.ageAssuranceStatus} in ('self_declared','pending_vendor','verified','failed','manual_review')`,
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
  (t) => [index("age_assurance_records_user_id_idx").on(t.userId)],
);
