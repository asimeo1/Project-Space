import { check, index, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

/**
 * Privileged administrative audit records.
 * Ordinary DB rows are NOT claimed tamper-proof; future WORM/hash-chain design is documented in SECURITY_ARCHITECTURE.
 * Restricted DB role access + validated write contracts (`recordAuditLog`) prevent raw secret logging and unauthorized modification.
 */
export const auditLogs = appSchema.table(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    category: text("category").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    requestId: text("request_id"),
    outcome: text("outcome").notNull(),
    meta: jsonb("meta").notNull().default({}),
    sourceContext: text("source_context"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_logs_actor_idx").on(t.actorUserId),
    index("audit_logs_target_idx").on(t.targetUserId),
    index("audit_logs_category_idx").on(t.category),
    index("audit_logs_created_at_idx").on(t.createdAt),
    check("audit_logs_category_chk", sql`${t.category} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'`),
    check("audit_logs_outcome_chk", sql`${t.outcome} in ('success','failure','denied','error')`),
    check(
      "audit_logs_meta_chk",
      sql`jsonb_typeof(${t.meta}) = 'object' and octet_length(${t.meta}::text) <= 16384`,
    ),
    check(
      "audit_logs_request_id_chk",
      sql`${t.requestId} is null or ${t.requestId} ~ '^[A-Za-z0-9._:-]{1,128}$'`,
    ),
    check(
      "audit_logs_source_context_chk",
      sql`${t.sourceContext} is null or ${t.sourceContext} ~ '^[a-z0-9][a-z0-9._:/-]{0,127}$'`,
    ),
  ],
);
