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
import { users } from "./users.js";

/**
 * Phase 12 — Operational hardening tables:
 * structured ops events, alert-rule definitions, platform maintenance state.
 *
 * `ops_structured_events` is database-grant append-only for runtime roles. It is NOT a WORM store
 * and has no hash chain (see Production Readiness Register item #14).
 */

export const OPS_EVENT_SEVERITIES = ["debug", "info", "warning", "error", "critical"] as const;
export type OpsEventSeverity = (typeof OPS_EVENT_SEVERITIES)[number];

export const OPS_EVENT_ENVIRONMENTS = ["local", "test", "staging", "production"] as const;
export type OpsEventEnvironment = (typeof OPS_EVENT_ENVIRONMENTS)[number];

export const opsStructuredEvents = appSchema.table(
  "ops_structured_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    severity: text("severity").notNull(),
    service: text("service").notNull(),
    category: text("category").notNull(),
    correlationId: text("correlation_id"),
    requestId: text("request_id"),
    message: text("message").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    environment: text("environment").notNull(),
  },
  (t) => [
    index("ops_structured_events_created_idx").on(t.createdAt),
    index("ops_structured_events_service_created_idx").on(t.service, t.createdAt),
    index("ops_structured_events_severity_created_idx").on(t.severity, t.createdAt),
    index("ops_structured_events_category_created_idx").on(t.category, t.createdAt),
    check(
      "ops_structured_events_severity_chk",
      sql`${t.severity} in ('debug', 'info', 'warning', 'error', 'critical')`,
    ),
    check("ops_structured_events_service_chk", sql`${t.service} ~ '^[a-z][a-z0-9_.-]{0,63}$'`),
    check(
      "ops_structured_events_category_chk",
      sql`${t.category} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'`,
    ),
    check(
      "ops_structured_events_correlation_id_chk",
      sql`${t.correlationId} is null or ${t.correlationId} ~ '^[A-Za-z0-9._:-]{1,128}$'`,
    ),
    check(
      "ops_structured_events_request_id_chk",
      sql`${t.requestId} is null or ${t.requestId} ~ '^[A-Za-z0-9._:-]{1,128}$'`,
    ),
    check(
      "ops_structured_events_message_chk",
      sql`length(btrim(${t.message})) >= 1 and length(${t.message}) <= 2000`,
    ),
    check(
      "ops_structured_events_metadata_chk",
      sql`jsonb_typeof(${t.metadataJson}) = 'object' and octet_length(${t.metadataJson}::text) <= 16384`,
    ),
    check(
      "ops_structured_events_environment_chk",
      sql`${t.environment} in ('local', 'test', 'staging', 'production')`,
    ),
  ],
);

export const opsAlertRules = appSchema.table(
  "ops_alert_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    severity: text("severity").notNull().default("warning"),
    cooldownSeconds: integer("cooldown_seconds").notNull().default(900),
    configJson: jsonb("config_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("ops_alert_rules_key_uniq").on(t.key),
    check("ops_alert_rules_key_chk", sql`${t.key} ~ '^[a-z][a-z0-9_.-]{2,63}$'`),
    check(
      "ops_alert_rules_severity_chk",
      sql`${t.severity} in ('info', 'warning', 'error', 'critical')`,
    ),
    check(
      "ops_alert_rules_cooldown_chk",
      sql`${t.cooldownSeconds} >= 0 and ${t.cooldownSeconds} <= 604800`,
    ),
    check(
      "ops_alert_rules_config_chk",
      sql`jsonb_typeof(${t.configJson}) = 'object' and octet_length(${t.configJson}::text) <= 16384`,
    ),
  ],
);

/**
 * Singleton platform maintenance flags. `registration_disabled` and `finance_invoices_disabled`
 * default to TRUE (fail-closed). These flags can only restrict; nothing here activates public
 * registration or payments.
 */
export const platformMaintenanceState = appSchema.table(
  "platform_maintenance_state",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    maintenanceMode: boolean("maintenance_mode").notNull().default(false),
    registrationDisabled: boolean("registration_disabled").notNull().default(true),
    uploadsDisabled: boolean("uploads_disabled").notNull().default(false),
    financeInvoicesDisabled: boolean("finance_invoices_disabled").notNull().default(true),
    readOnlyMode: boolean("read_only_mode").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  () => [uniqueIndex("platform_maintenance_state_singleton_uidx").on(sql`true`)],
);
