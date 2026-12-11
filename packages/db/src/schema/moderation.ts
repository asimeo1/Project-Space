import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { moderationCases } from "./safety.js";
import { users } from "./users.js";

/**
 * Phase 2 Universal Moderation, Versioned Text Filtering, Link Allowlist,
 * Async Moderation Jobs, Append-Only Decisions, and Quarantined Media Tables.
 */

export const moderationFilterDictionaries = appSchema.table(
  "moderation_filter_dictionaries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    versionTag: text("version_tag").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    language: text("language").notNull().default("en"),
    status: text("status").notNull().default("draft"),
    isSyntheticBaseline: boolean("is_synthetic_baseline").notNull().default(false),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    activatedByUserId: uuid("activated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rollbackReason: text("rollback_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("moderation_filter_dictionaries_version_tag_uniq").on(t.versionTag),
    uniqueIndex("moderation_filter_dict_one_active_per_lang_uidx")
      .on(t.language)
      .where(sql`${t.status} = 'active'`),
    index("moderation_filter_dict_status_idx").on(t.status, t.createdAt),
    check(
      "moderation_filter_dictionaries_status_chk",
      sql`${t.status} in ('draft','active','archived','rolled_back')`,
    ),
  ],
);

export const moderationFilterRules = appSchema.table(
  "moderation_filter_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    dictionaryId: uuid("dictionary_id")
      .notNull()
      .references(() => moderationFilterDictionaries.id, { onDelete: "cascade" }),
    ruleKey: text("rule_key").notNull(),
    pattern: text("pattern").notNull(),
    matchStrategy: text("match_strategy").notNull(),
    category: text("category").notNull(),
    severity: text("severity").notNull(),
    action: text("action").notNull(),
    language: text("language").notNull().default("en"),
    contextRequiredCues: jsonb("context_required_cues").$type<string[]>().notNull().default([]),
    exceptions: jsonb("exceptions").$type<string[]>().notNull().default([]),
    enabled: boolean("enabled").notNull().default(true),
    notes: text("notes"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("moderation_filter_rules_dict_key_uniq").on(t.dictionaryId, t.ruleKey),
    index("moderation_filter_rules_dict_enabled_idx").on(t.dictionaryId, t.enabled),
  ],
);

export const moderationLinkAllowlist = appSchema.table(
  "moderation_link_allowlist",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    host: text("host").notNull(),
    label: text("label").notNull(),
    allowedSchemes: jsonb("allowed_schemes").$type<string[]>().notNull().default(["https"]),
    allowedPathPrefixes: jsonb("allowed_path_prefixes").$type<string[]>().notNull().default(["/"]),
    disallowedPathPrefixes: jsonb("disallowed_path_prefixes")
      .$type<string[]>()
      .notNull()
      .default([]),
    allowedContexts: jsonb("allowed_contexts")
      .$type<string[]>()
      .notNull()
      .default(["general_ugc", "profile_social", "official_announcement"]),
    isBuiltin: boolean("is_builtin").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    policyVersion: integer("policy_version").notNull().default(1),
    changeReason: text("change_reason").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("moderation_link_allowlist_host_uniq").on(t.host)],
);

export const moderationItems = appSchema.table(
  "moderation_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contentType: text("content_type").notNull(),
    externalRefId: text("external_ref_id").notNull(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    currentRevisionNumber: integer("current_revision_number").notNull().default(1),
    lifecycleState: text("lifecycle_state").notNull().default("received"),
    visibilityScope: text("visibility_scope").notNull().default("public"),
    linkedCaseId: uuid("linked_case_id").references(() => moderationCases.id, {
      onDelete: "set null",
    }),
    assignedReviewerUserId: uuid("assigned_reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    priority: text("priority").notNull().default("normal"),
    highestSeverity: text("highest_severity").notNull().default("non_actionable"),
    categories: jsonb("categories").$type<string[]>().notNull().default([]),
    requiresHumanReview: boolean("requires_human_review").notNull().default(false),
    specialistCsamEscalation: boolean("specialist_csam_escalation").notNull().default(false),
    lastInfrastructureFailure: boolean("last_infrastructure_failure").notNull().default(false),
    legalHold: boolean("legal_hold").notNull().default(false),
    legalHoldReason: text("legal_hold_reason"),
    legalHoldSetByUserId: uuid("legal_hold_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalHoldSetAt: timestamp("legal_hold_set_at", { withTimezone: true }),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("moderation_items_type_ref_uniq").on(t.contentType, t.externalRefId),
    index("moderation_items_queue_idx").on(t.lifecycleState, t.priority, t.createdAt),
    index("moderation_items_author_idx").on(t.authorUserId, t.createdAt),
  ],
);

export const moderationItemRevisions = appSchema.table(
  "moderation_item_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => moderationItems.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    contentSha256: text("content_sha256").notNull(),
    originalText: text("original_text"),
    normalizedSummary: jsonb("normalized_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    mediaObjectId: uuid("media_object_id"),
    language: text("language").notNull().default("en"),
    authorAgeBand: text("author_age_band").notNull().default("unknown"),
    minorInvolved: boolean("minor_involved").notNull().default(false),
    submittedByUserId: uuid("submitted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("moderation_item_revisions_item_rev_uniq").on(t.itemId, t.revisionNumber),
    index("moderation_item_revisions_item_idx").on(t.itemId, t.revisionNumber),
  ],
);

export const moderationJobs = appSchema.table(
  "moderation_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => moderationItems.id, { onDelete: "cascade" }),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => moderationItemRevisions.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    jobType: text("job_type").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    status: text("status").notNull().default("queued"),
    priority: text("priority").notNull().default("normal"),
    policyVersion: text("policy_version").notNull(),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    leasedBy: text("leased_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    providerMode: text("provider_mode").notNull().default("unconfigured"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("moderation_jobs_dedupe_uniq").on(t.dedupeKey),
    index("moderation_jobs_item_idx").on(t.itemId, t.createdAt),
  ],
);

export const moderationDecisions = appSchema.table(
  "moderation_decisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => moderationItems.id, { onDelete: "cascade" }),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => moderationItemRevisions.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    decisionSource: text("decision_source").notNull(),
    previousState: text("previous_state").notNull(),
    resultingState: text("resulting_state").notNull(),
    verdict: text("verdict").notNull(),
    severity: text("severity").notNull(),
    priority: text("priority").notNull(),
    categories: jsonb("categories").$type<string[]>().notNull().default([]),
    confidencePct: integer("confidence_pct").notNull().default(0),
    reasonCodes: jsonb("reason_codes").$type<string[]>().notNull().default([]),
    dictionaryVersion: text("dictionary_version").notNull(),
    policyVersion: text("policy_version").notNull(),
    providerSummary: jsonb("provider_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    isInfrastructureFailure: boolean("is_infrastructure_failure").notNull().default(false),
    isSimulated: boolean("is_simulated").notNull().default(false),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decisionReason: text("decision_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("moderation_decisions_dedupe_uniq").on(t.dedupeKey),
    index("moderation_decisions_item_created_idx").on(t.itemId, t.createdAt),
  ],
);

export const mediaObjects = appSchema.table(
  "media_objects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    visibilityScope: text("visibility_scope").notNull().default("private"),
    assetPurpose: text("asset_purpose").notNull().default("general"),
    uploadState: text("upload_state").notNull().default("initiated"),
    quarantineBucket: text("quarantine_bucket").notNull(),
    quarantineObjectKey: text("quarantine_object_key").notNull(),
    approvedBucket: text("approved_bucket").notNull(),
    declaredMime: text("declared_mime").notNull(),
    detectedMime: text("detected_mime"),
    declaredSizeBytes: integer("declared_size_bytes").notNull(),
    actualSizeBytes: integer("actual_size_bytes"),
    originalWidth: integer("original_width"),
    originalHeight: integer("original_height"),
    originalSha256: text("original_sha256"),
    metadataStripped: boolean("metadata_stripped").notNull().default(false),
    mediaKind: text("media_kind").notNull().default("image"),
    durationMs: integer("duration_ms"),
    sampleRateHz: integer("sample_rate_hz"),
    bitrateKbps: integer("bitrate_kbps"),
    codecSummary: text("codec_summary"),
    waveformPeaksJsonb: jsonb("waveform_peaks_jsonb").$type<number[] | null>(),
    rightsDeclaration: text("rights_declaration").notNull().default("unspecified"),
    isAnimated: boolean("is_animated").notNull().default(false),
    frameCount: integer("frame_count"),
    uploadExpiresAt: timestamp("upload_expires_at", { withTimezone: true }).notNull(),
    legalHold: boolean("legal_hold").notNull().default(false),
    legalHoldReason: text("legal_hold_reason"),
    legalHoldSetByUserId: uuid("legal_hold_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalHoldSetAt: timestamp("legal_hold_set_at", { withTimezone: true }),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    quarantineDeletedAt: timestamp("quarantine_deleted_at", { withTimezone: true }),
    approvedDeletedAt: timestamp("approved_deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("media_objects_quarantine_key_uniq").on(t.quarantineObjectKey),
    index("media_objects_owner_created_idx").on(t.ownerUserId, t.createdAt),
  ],
);

export const mediaDerivatives = appSchema.table(
  "media_derivatives",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "cascade" }),
    variant: text("variant").notNull(),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    mimeType: text("mime_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("media_derivatives_media_variant_uniq").on(t.mediaObjectId, t.variant),
    unique("media_derivatives_object_key_uniq").on(t.objectKey),
    index("media_derivatives_media_idx").on(t.mediaObjectId),
  ],
);
