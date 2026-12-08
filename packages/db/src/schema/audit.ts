import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

/**
 * Privileged administrative audit records.
 * Ordinary DB rows are NOT claimed tamper-proof; future WORM/hash-chain design is documented in SECURITY_ARCHITECTURE.
 * Restricted access + retention/legal-hold to be enforced in later phases.
 */
export const auditLogs = pgTable(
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
  ],
);
