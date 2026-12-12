import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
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
import { moderationFilterDictionaries } from "./moderation.js";
import { users } from "./users.js";

/**
 * Phase 11 — Administrative Expansion tables:
 * critical incidents, official creators, SEO, notification templates/channels,
 * platform config revisions, filter false-positive/detection stats, analytics snapshots.
 */

export const criticalIncidents = appSchema.table(
  "critical_incidents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    incidentRef: text("incident_ref").notNull(),
    severity: text("severity").notNull(),
    classification: text("classification").notNull(),
    status: text("status").notNull().default("open"),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    detectionSource: text("detection_source").notNull().default("staff_manual"),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    escalationLevel: integer("escalation_level").notNull().default(0),
    legalReportingStatus: text("legal_reporting_status").notNull().default("not_applicable"),
    legalReportingNotes: text("legal_reporting_notes"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    reopenedByUserId: uuid("reopened_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolutionSummary: text("resolution_summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("critical_incidents_ref_uniq").on(t.incidentRef),
    index("critical_incidents_status_sev_idx").on(t.status, t.severity, t.createdAt),
    index("critical_incidents_assignee_idx")
      .on(t.assignedToUserId)
      .where(sql`${t.assignedToUserId} is not null`),
    check("critical_incidents_ref_chk", sql`${t.incidentRef} ~ '^INC-[0-9]{4}-[A-Z0-9]{6,12}$'`),
    check(
      "critical_incidents_severity_chk",
      sql`${t.severity} in ('low', 'medium', 'high', 'critical')`,
    ),
    check(
      "critical_incidents_classification_chk",
      sql`${t.classification} in (
        'child_safety', 'imminent_harm', 'platform_abuse', 'security_breach',
        'legal_preservation', 'other_critical'
      )`,
    ),
    check(
      "critical_incidents_status_chk",
      sql`${t.status} in (
        'open', 'triaging', 'investigating', 'escalated', 'resolved', 'reopened'
      )`,
    ),
    check(
      "critical_incidents_detection_chk",
      sql`${t.detectionSource} in (
        'staff_manual', 'moderation_escalation', 'automated_signal', 'external_report'
      )`,
    ),
    check(
      "critical_incidents_legal_status_chk",
      sql`${t.legalReportingStatus} in (
        'not_applicable', 'under_review', 'hold_pending_legal',
        'reported_externally_recorded', 'declined_with_rationale'
      )`,
    ),
    check(
      "critical_incidents_escalation_chk",
      sql`${t.escalationLevel} >= 0 AND ${t.escalationLevel} <= 5`,
    ),
    check(
      "critical_incidents_title_chk",
      sql`length(btrim(${t.title})) >= 3 AND length(${t.title}) <= 200`,
    ),
    check(
      "critical_incidents_summary_chk",
      sql`length(btrim(${t.summary})) >= 10 AND length(${t.summary}) <= 4000`,
    ),
    check(
      "critical_incidents_no_auto_external_report_chk",
      sql`${t.legalReportingStatus} <> 'reported_externally_recorded'
        OR (length(btrim(coalesce(${t.legalReportingNotes}, ''))) >= 10)`,
    ),
  ],
);

export const criticalIncidentTimelineEvents = appSchema.table(
  "critical_incident_timeline_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    incidentId: uuid("incident_id")
      .notNull()
      .references(() => criticalIncidents.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("crit_inc_timeline_incident_idx").on(t.incidentId, t.createdAt),
    check(
      "crit_inc_timeline_type_chk",
      sql`${t.eventType} in (
        'created', 'assigned', 'reassigned', 'status_changed', 'escalated',
        'note_added', 'link_added', 'evidence_noted', 'legal_status_changed',
        'resolved', 'reopened', 'staff_notified'
      )`,
    ),
    check(
      "crit_inc_timeline_body_chk",
      sql`length(btrim(${t.body})) >= 1 AND length(${t.body}) <= 4000`,
    ),
  ],
);

export const criticalIncidentLinks = appSchema.table(
  "critical_incident_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    incidentId: uuid("incident_id")
      .notNull()
      .references(() => criticalIncidents.id, { onDelete: "restrict" }),
    linkType: text("link_type").notNull(),
    targetRef: text("target_ref").notNull(),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    notes: text("notes"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("crit_inc_links_uniq").on(t.incidentId, t.linkType, t.targetRef),
    check(
      "crit_inc_links_type_chk",
      sql`${t.linkType} in (
        'account', 'moderation_report', 'moderation_case', 'conversation',
        'enforcement', 'evidence_item', 'other'
      )`,
    ),
    check(
      "crit_inc_links_ref_chk",
      sql`length(btrim(${t.targetRef})) >= 1 AND length(${t.targetRef}) <= 128`,
    ),
  ],
);

export const officialCreatorDesignations = appSchema.table(
  "official_creator_designations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    displayLabel: text("display_label").notNull().default("Official Creator"),
    badgeSlug: text("badge_slug").notNull().default("official-creator-v1"),
    status: text("status").notNull().default("active"),
    promotionalNotes: text("promotional_notes"),
    designatedByUserId: uuid("designated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    designatedAt: timestamp("designated_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("official_creator_user_uniq").on(t.userId),
    check("official_creator_status_chk", sql`${t.status} in ('active', 'revoked')`),
    check("official_creator_badge_chk", sql`${t.badgeSlug} ~ '^[a-z0-9-]{3,64}$'`),
    check(
      "official_creator_lifecycle_chk",
      sql`(${t.status} = 'active' AND ${t.revokedAt} IS NULL)
        OR (${t.status} = 'revoked' AND ${t.revokedAt} IS NOT NULL)`,
    ),
  ],
);

export const seoSiteSettings = appSchema.table(
  "seo_site_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    versionTag: text("version_tag").notNull(),
    status: text("status").notNull().default("draft"),
    defaultTitleTemplate: text("default_title_template").notNull(),
    defaultDescription: text("default_description").notNull(),
    defaultOgImagePath: text("default_og_image_path"),
    robotsTxt: text("robots_txt")
      .notNull()
      .default("User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /v1\n"),
    sitemapEnabled: boolean("sitemap_enabled").notNull().default(true),
    indexPublicProfiles: boolean("index_public_profiles").notNull().default(true),
    indexPublicBlogs: boolean("index_public_blogs").notNull().default(true),
    indexPublicForums: boolean("index_public_forums").notNull().default(true),
    forceNoindexMinors: boolean("force_noindex_minors").notNull().default(true),
    forceNoindexPrivate: boolean("force_noindex_private").notNull().default(true),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    activatedByUserId: uuid("activated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("seo_site_settings_version_uniq").on(t.versionTag),
    uniqueIndex("seo_site_settings_one_active_uidx")
      .on(sql`true`)
      .where(sql`${t.status} = 'active'`),
    check("seo_site_settings_status_chk", sql`${t.status} in ('draft', 'active', 'retired')`),
  ],
);

export const seoPageOverrides = appSchema.table(
  "seo_page_overrides",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pathPattern: text("path_pattern").notNull(),
    title: text("title"),
    description: text("description"),
    canonicalPath: text("canonical_path"),
    ogTitle: text("og_title"),
    ogDescription: text("og_description"),
    robotsDirective: text("robots_directive").notNull().default("index,follow"),
    indexingAllowed: boolean("indexing_allowed").notNull().default(true),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("seo_page_overrides_path_uniq").on(t.pathPattern),
    check("seo_page_overrides_path_chk", sql`${t.pathPattern} ~ '^/[A-Za-z0-9._~/-]*$'`),
    check(
      "seo_page_overrides_robots_chk",
      sql`${t.robotsDirective} in (
        'index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow'
      )`,
    ),
  ],
);

export const notificationTemplates = appSchema.table(
  "notification_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    templateKey: text("template_key").notNull(),
    channel: text("channel").notNull(),
    locale: text("locale").notNull().default("en"),
    subjectTemplate: text("subject_template").notNull(),
    bodyTemplate: text("body_template").notNull(),
    status: text("status").notNull().default("draft"),
    version: integer("version").notNull().default(1),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("notification_templates_key_ver_uniq").on(t.templateKey, t.channel, t.locale, t.version),
    check(
      "notification_templates_channel_chk",
      sql`${t.channel} in ('in_app', 'email', 'push_stub')`,
    ),
    check("notification_templates_status_chk", sql`${t.status} in ('draft', 'active', 'retired')`),
    check("notification_templates_key_chk", sql`${t.templateKey} ~ '^[a-z0-9._-]{3,64}$'`),
  ],
);

export const notificationChannelConfigs = appSchema.table(
  "notification_channel_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channel: text("channel").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    configJson: jsonb("config_json").$type<Record<string, unknown>>().notNull().default({}),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("notification_channel_configs_channel_uniq").on(t.channel),
    check(
      "notification_channel_configs_channel_chk",
      sql`${t.channel} in ('in_app', 'email', 'push_stub')`,
    ),
  ],
);

export const platformConfigRevisions = appSchema.table(
  "platform_config_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    configKey: text("config_key").notNull(),
    revision: integer("revision").notNull(),
    status: text("status").notNull().default("proposed"),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull(),
    changeSummary: text("change_summary").notNull(),
    proposedByUserId: uuid("proposed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    proposedAt: timestamp("proposed_at", { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
  },
  (t) => [
    unique("platform_config_revisions_key_rev_uniq").on(t.configKey, t.revision),
    uniqueIndex("platform_config_one_active_uidx")
      .on(t.configKey)
      .where(sql`${t.status} = 'active'`),
    check(
      "platform_config_revisions_status_chk",
      sql`${t.status} in (
        'proposed', 'approved', 'active', 'retired', 'rejected'
      )`,
    ),
    check("platform_config_revisions_key_chk", sql`${t.configKey} ~ '^[a-z0-9._-]{3,64}$'`),
    check(
      "platform_config_revisions_summary_chk",
      sql`length(btrim(${t.changeSummary})) >= 10 AND length(${t.changeSummary}) <= 1000`,
    ),
    check(
      "platform_config_revisions_no_self_approve_chk",
      sql`${t.approvedByUserId} IS NULL
        OR ${t.proposedByUserId} IS NULL
        OR ${t.approvedByUserId} <> ${t.proposedByUserId}`,
    ),
  ],
);

export const filterFalsePositiveReviews = appSchema.table(
  "filter_false_positive_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    dictionaryId: uuid("dictionary_id")
      .notNull()
      .references(() => moderationFilterDictionaries.id, { onDelete: "restrict" }),
    ruleKey: text("rule_key").notNull(),
    sampleTextRedacted: text("sample_text_redacted").notNull(),
    status: text("status").notNull().default("open"),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolutionNotes: text("resolution_notes"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("filter_fp_status_idx").on(t.status, t.createdAt),
    check(
      "filter_fp_status_chk",
      sql`${t.status} in ('open', 'confirmed_fp', 'confirmed_tp', 'dismissed')`,
    ),
    check(
      "filter_fp_sample_chk",
      sql`length(btrim(${t.sampleTextRedacted})) >= 1 AND length(${t.sampleTextRedacted}) <= 2000`,
    ),
  ],
);

export const filterDetectionDailyStats = appSchema.table(
  "filter_detection_daily_stats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    statDate: date("stat_date").notNull(),
    dictionaryId: uuid("dictionary_id").references(() => moderationFilterDictionaries.id, {
      onDelete: "set null",
    }),
    ruleKey: text("rule_key"),
    matchCount: bigint("match_count", { mode: "number" }).notNull().default(0),
    blockCount: bigint("block_count", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("filter_detection_daily_uniq").on(t.statDate, t.dictionaryId, t.ruleKey),
    check("filter_detection_daily_nonneg_chk", sql`${t.matchCount} >= 0 AND ${t.blockCount} >= 0`),
  ],
);

export const analyticsDailySnapshots = appSchema.table(
  "analytics_daily_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    statDate: date("stat_date").notNull(),
    metricKey: text("metric_key").notNull(),
    metricValue: bigint("metric_value", { mode: "number" }).notNull(),
    cohortSize: integer("cohort_size"),
    suppressedSmallCohort: boolean("suppressed_small_cohort").notNull().default(false),
    timezone: text("timezone").notNull().default("UTC"),
    definitionVersion: text("definition_version").notNull().default("analytics-v1"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("analytics_daily_snapshots_uniq").on(t.statDate, t.metricKey, t.definitionVersion),
    check("analytics_daily_snapshots_key_chk", sql`${t.metricKey} ~ '^[a-z0-9._-]{3,64}$'`),
    check("analytics_daily_snapshots_tz_chk", sql`${t.timezone} = 'UTC'`),
  ],
);
