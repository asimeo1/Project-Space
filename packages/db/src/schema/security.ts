import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { sessions } from "./sessions.js";

/**
 * Security events — distinct from privileged audit_logs.
 * Never store passwords, raw tokens, or MFA secrets in meta.
 */
export const securityEvents = pgTable(
  "security_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    category: text("category").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    requestId: text("request_id"),
    outcome: text("outcome").notNull(),
    ip: text("ip"),
    countryApprox: text("country_approx"),
    meta: jsonb("meta").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("security_events_user_id_idx").on(t.userId),
    index("security_events_category_idx").on(t.category),
    index("security_events_created_at_idx").on(t.createdAt),
  ],
);
