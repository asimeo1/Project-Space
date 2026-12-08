import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { check } from "drizzle-orm/pg-core";

/**
 * Transactional outbox — durable event creation only.
 * Delivery processors belong to later phases. Commit outbox rows in the same DB transaction as state changes.
 * Payloads must not include secrets or unnecessary PII.
 */
export const outboxEvents = pgTable(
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
  },
  (t) => [
    uniqueIndex("outbox_events_event_id_uidx").on(t.eventId),
    uniqueIndex("outbox_events_idempotency_uidx")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("outbox_events_pending_idx").on(t.status, t.createdAt),
    check(
      "outbox_events_status_chk",
      sql`${t.status} in ('pending','processing','published','failed','dead')`,
    ),
  ],
);
