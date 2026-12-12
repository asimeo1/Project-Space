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
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";

/**
 * Transactional outbox — durable event creation only.
 * Delivery processors belong to later phases. Commit outbox rows in the same DB transaction as state changes.
 * Write through `enqueueOutboxEvent` to enforce versioned contracts, payload size limits, and secret rejection.
 */
export const outboxEvents = appSchema.table(
  "outbox_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadVersion: integer("payload_version").notNull().default(1),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastError: text("last_error"),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Provider message id (e.g. Resend email_id) recorded after successful publish. */
    providerMessageId: text("provider_message_id"),
    /** Observational delivery outcome from authenticated webhooks; does not unwind published. */
    deliveryOutcome: text("delivery_outcome"),
    deliveryOutcomeAt: timestamp("delivery_outcome_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("outbox_events_event_id_uidx").on(t.eventId),
    uniqueIndex("outbox_events_idempotency_uidx")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("outbox_events_pending_idx").on(t.status, t.createdAt),
    index("outbox_events_provider_message_id_idx")
      .on(t.providerMessageId)
      .where(sql`${t.providerMessageId} is not null`),
    check(
      "outbox_events_status_chk",
      sql`${t.status} in ('pending','processing','published','failed','dead')`,
    ),
    check(
      "outbox_events_delivery_outcome_chk",
      sql`${t.deliveryOutcome} is null or ${t.deliveryOutcome} in ('sent','delivered','delivery_delayed','bounced','complained','failed','suppressed')`,
    ),
    check(
      "outbox_events_event_type_chk",
      sql`${t.eventType} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'`,
    ),
    check("outbox_events_payload_version_chk", sql`${t.payloadVersion} >= 1`),
    check("outbox_events_attempt_count_chk", sql`${t.attemptCount} >= 0`),
    check(
      "outbox_events_payload_chk",
      sql`jsonb_typeof(${t.payload}) = 'object' and octet_length(${t.payload}::text) <= 65536`,
    ),
    check(
      "outbox_events_lifecycle_chk",
      sql`(${t.status} <> 'published' or ${t.publishedAt} is not null) and (${t.publishedAt} is null or ${t.publishedAt} >= ${t.createdAt}) and (${t.nextAttemptAt} is null or ${t.nextAttemptAt} >= ${t.createdAt})`,
    ),
    check(
      "outbox_events_last_error_len_chk",
      sql`${t.lastError} is null or length(${t.lastError}) <= 2000`,
    ),
    check(
      "outbox_events_idempotency_key_chk",
      sql`${t.idempotencyKey} is null or ${t.idempotencyKey} ~ '^[A-Za-z0-9._:-]{1,128}$'`,
    ),
  ],
);
