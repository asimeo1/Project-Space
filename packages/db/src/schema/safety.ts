import {
  boolean,
  check,
  index,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { investigationAccessGrants } from "./rbac.js";
import { users } from "./users.js";

/**
 * Moderation cases — foundational Trust & Safety case container.
 * Ordinary profanity alone is classified `ordinary_profanity_exempt` / `non_actionable`.
 * Critical severity governs review urgency and immediate protective handling, not identical punishment.
 */
export const moderationCases = appSchema.table(
  "moderation_cases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseRef: text("case_ref").notNull(),
    subjectUserId: uuid("subject_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assignedReviewerId: uuid("assigned_reviewer_id").references(() => users.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull(),
    violationCategory: text("violation_category").notNull(),
    severityClass: text("severity_class").notNull(),
    priority: text("priority").notNull().default("normal"),
    status: text("status").notNull().default("open"),
    summary: text("summary").notNull(),
    reviewerNotes: text("reviewer_notes"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("moderation_cases_case_ref_uidx").on(t.caseRef),
    index("moderation_cases_subject_user_id_idx").on(t.subjectUserId),
    index("moderation_cases_assigned_reviewer_id_idx").on(t.assignedReviewerId),
    index("moderation_cases_status_priority_idx").on(t.status, t.priority),
    index("moderation_cases_created_at_idx").on(t.createdAt),
    check("moderation_cases_case_ref_chk", sql`${t.caseRef} ~ '^[A-Za-z0-9._:-]{4,64}$'`),
    check(
      "moderation_cases_source_chk",
      sql`${t.source} in ('user_report','automated_signal','staff_escalation','appeal_review','incident')`,
    ),
    check(
      "moderation_cases_severity_class_chk",
      sql`${t.severityClass} in ('non_actionable','moderate','critical')`,
    ),
    check(
      "moderation_cases_priority_chk",
      sql`${t.priority} in ('low','normal','high','critical')`,
    ),
    check(
      "moderation_cases_status_chk",
      sql`${t.status} in ('open','triaging','under_review','resolved','escalated','closed')`,
    ),
  ],
);

/**
 * Moderation reports linked to cases. Reporter identity is restricted and MUST NEVER be exposed
 * to reported subjects, appeals views, or enforcement notices.
 */
export const moderationReports = appSchema.table(
  "moderation_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => moderationCases.id, { onDelete: "restrict" }),
    reporterUserId: uuid("reporter_user_id").references(() => users.id, { onDelete: "set null" }),
    targetUserId: uuid("target_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    targetResourceType: text("target_resource_type").notNull(),
    targetResourceId: text("target_resource_id"),
    category: text("category").notNull(),
    severityHint: text("severity_hint").notNull().default("moderate"),
    safeSummary: text("safe_summary").notNull(),
    status: text("status").notNull().default("submitted"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("moderation_reports_case_id_idx").on(t.caseId),
    index("moderation_reports_target_user_id_idx").on(t.targetUserId),
    index("moderation_reports_created_at_idx").on(t.createdAt),
  ],
);

/**
 * Permission-controlled, case-scoped, retention-limited evidence references.
 * Never defaults to permanent retention (`retentionExpiresAt` is strictly required > `createdAt`).
 */
export const moderationEvidenceItems = appSchema.table(
  "moderation_evidence_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => moderationCases.id, { onDelete: "restrict" }),
    subjectUserId: uuid("subject_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    evidenceType: text("evidence_type").notNull(),
    resourceScope: text("resource_scope").notNull(),
    storageRef: text("storage_ref").notNull(),
    safeRedactedSummary: text("safe_redacted_summary").notNull(),
    sha256Digest: text("sha256_digest"),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }).notNull(),
    legalHold: boolean("legal_hold").notNull().default(false),
    legalHoldReason: text("legal_hold_reason"),
    legalHoldSetByUserId: uuid("legal_hold_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalHoldSetAt: timestamp("legal_hold_set_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
  },
  (t) => [
    index("moderation_evidence_items_case_id_idx").on(t.caseId),
    index("moderation_evidence_items_subject_user_id_idx").on(t.subjectUserId),
    index("moderation_evidence_items_retention_idx").on(t.retentionExpiresAt),
  ],
);

/**
 * Append-only access ledger for sensitive evidence & PII inspections.
 * `retro_api_runtime` holds SELECT + INSERT only (no UPDATE/DELETE).
 */
export const evidenceAccessHistory = appSchema.table(
  "evidence_access_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id").references(() => moderationCases.id, { onDelete: "set null" }),
    evidenceItemId: uuid("evidence_item_id").references(() => moderationEvidenceItems.id, {
      onDelete: "set null",
    }),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    grantId: uuid("grant_id").references(() => investigationAccessGrants.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    resourceScope: text("resource_scope").notNull(),
    reason: text("reason").notNull(),
    requestId: text("request_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("evidence_access_history_actor_idx").on(t.actorUserId),
    index("evidence_access_history_case_idx").on(t.caseId),
    index("evidence_access_history_created_at_idx").on(t.createdAt),
  ],
);

/**
 * Centralised account enforcement records supporting multiple overlapping punishments,
 * independent expiration, independent reversal, and deterministic effective restriction derivation.
 */
export const accountEnforcements = appSchema.table(
  "account_enforcements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    caseId: uuid("case_id").references(() => moderationCases.id, { onDelete: "set null" }),
    enforcementType: text("enforcement_type").notNull(),
    status: text("status").notNull().default("active"),
    violationCategory: text("violation_category").notNull(),
    severityClass: text("severity_class").notNull(),
    policyReason: text("policy_reason").notNull(),
    safeEvidenceSummary: text("safe_evidence_summary"),
    decisionRef: text("decision_ref").notNull(),
    capabilityRestrictions: jsonb("capability_restrictions").notNull().default({}),
    appealEligible: boolean("appeal_eligible").notNull().default(true),
    dedupeKey: text("dedupe_key"),
    issuedByUserId: uuid("issued_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversedByUserId: uuid("reversed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reversalReason: text("reversal_reason"),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("account_enforcements_decision_ref_uidx").on(t.decisionRef),
    uniqueIndex("account_enforcements_dedupe_uidx")
      .on(t.caseId, t.enforcementType, t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null`),
    index("account_enforcements_user_status_idx").on(t.userId, t.status),
    index("account_enforcements_active_ends_at_idx")
      .on(t.endsAt)
      .where(sql`${t.status} = 'active' and ${t.endsAt} is not null`),
    index("account_enforcements_case_id_idx").on(t.caseId),
  ],
);

/**
 * Account appeals bound strictly to an individual enforcement action.
 * Accepting an appeal reverses ONLY the appealed enforcement record.
 */
export const accountAppeals = appSchema.table(
  "account_appeals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    enforcementId: uuid("enforcement_id")
      .notNull()
      .references(() => accountEnforcements.id, { onDelete: "restrict" }),
    caseId: uuid("case_id").references(() => moderationCases.id, { onDelete: "set null" }),
    status: text("status").notNull().default("submitted"),
    statement: text("statement").notNull(),
    assignedReviewerId: uuid("assigned_reviewer_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decisionReason: text("decision_reason"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    independentReviewRequired: boolean("independent_review_required").notNull().default(true),
    contentRestorationEligibility: text("content_restoration_eligibility")
      .notNull()
      .default("deferred_future_phase"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("account_appeals_one_open_per_enforcement_uidx")
      .on(t.enforcementId)
      .where(sql`${t.status} in ('submitted','under_review')`),
    index("account_appeals_user_id_idx").on(t.userId),
    index("account_appeals_status_idx").on(t.status),
  ],
);

/**
 * Privacy-conscious, retention-limited abuse & evasion signals.
 * Shared network context NEVER auto-concludes same-person identity or triggers automated bans.
 */
export const accountAbuseSignals = appSchema.table(
  "account_abuse_signals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    relatedUserId: uuid("related_user_id").references(() => users.id, { onDelete: "set null" }),
    signalType: text("signal_type").notNull(),
    confidenceBand: text("confidence_band").notNull().default("low"),
    requiresHumanReview: boolean("requires_human_review").notNull().default(true),
    autoActionProhibited: boolean("auto_action_prohibited").notNull().default(true),
    signalMeta: jsonb("signal_meta").notNull().default({}),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }).notNull(),
    legalHold: boolean("legal_hold").notNull().default(false),
    legalHoldReason: text("legal_hold_reason"),
    legalHoldSetByUserId: uuid("legal_hold_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalHoldSetAt: timestamp("legal_hold_set_at", { withTimezone: true }),
    caseId: uuid("case_id").references(() => moderationCases.id, { onDelete: "set null" }),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("account_abuse_signals_user_id_idx").on(t.userId),
    index("account_abuse_signals_signal_type_idx").on(t.signalType),
    index("account_abuse_signals_retention_idx").on(t.retentionExpiresAt),
  ],
);
