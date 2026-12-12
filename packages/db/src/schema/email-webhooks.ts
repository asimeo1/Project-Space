import { sql } from "drizzle-orm";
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
import { appSchema } from "./app-schema.js";

/**
 * Idempotent Resend/Svix webhook ingestion ledger.
 * Never stores subject, body, HTML, or verification links — metadata only.
 */
export const emailWebhookEvents = appSchema.table(
  "email_webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull().default("resend"),
    svixId: text("svix_id").notNull(),
    eventType: text("event_type").notNull(),
    providerMessageId: text("provider_message_id"),
    emailNormalized: text("email_normalized"),
    processingStatus: text("processing_status").notNull().default("processed"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    metadataJson: jsonb("metadata_json").notNull().default({}),
  },
  (t) => [
    uniqueIndex("email_webhook_events_provider_svix_uidx").on(t.provider, t.svixId),
    index("email_webhook_events_message_idx").on(t.providerMessageId),
    index("email_webhook_events_received_idx").on(t.receivedAt),
    check("email_webhook_events_provider_chk", sql`${t.provider} ~ '^[a-z][a-z0-9_]{1,31}$'`),
    check(
      "email_webhook_events_svix_id_chk",
      sql`length(btrim(${t.svixId})) >= 1 and length(${t.svixId}) <= 256`,
    ),
    check(
      "email_webhook_events_event_type_chk",
      sql`${t.eventType} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$' and length(${t.eventType}) <= 128`,
    ),
    check(
      "email_webhook_events_status_chk",
      sql`${t.processingStatus} in ('processed','ignored_duplicate','ignored_unhandled','rejected_schema')`,
    ),
  ],
);

/**
 * Recipient suppression list driven by bounce / complaint / Resend suppression events.
 * Does not mutate user accounts — worker skips suppressed recipients at send time.
 */
export const emailSuppressions = appSchema.table(
  "email_suppressions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    emailNormalized: text("email_normalized").notNull(),
    reason: text("reason").notNull(),
    sourceSvixId: text("source_svix_id"),
    providerMessageId: text("provider_message_id"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("email_suppressions_email_active_uidx")
      .on(t.emailNormalized)
      .where(sql`${t.active} = true`),
    index("email_suppressions_email_idx").on(t.emailNormalized),
    check(
      "email_suppressions_email_norm_chk",
      sql`${t.emailNormalized} = lower(btrim(${t.emailNormalized})) and position('@' in ${t.emailNormalized}) > 1 and length(${t.emailNormalized}) <= 320`,
    ),
    check(
      "email_suppressions_reason_chk",
      sql`${t.reason} in ('bounce','complaint','suppressed','suppression_added')`,
    ),
  ],
);
