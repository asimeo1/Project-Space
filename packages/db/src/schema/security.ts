import { check, index, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";
import { sessions } from "./sessions.js";

/**
 * Security events — distinct from privileged audit_logs.
 * Never store passwords, raw tokens, or MFA secrets in meta; write through `recordSecurityEvent`.
 */
export const securityEvents = appSchema.table(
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
    check(
      "security_events_category_chk",
      sql`${t.category} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'`,
    ),
    check(
      "security_events_outcome_chk",
      sql`${t.outcome} in ('success','failure','denied','error')`,
    ),
    check(
      "security_events_meta_chk",
      sql`jsonb_typeof(${t.meta}) = 'object' and octet_length(${t.meta}::text) <= 16384`,
    ),
    check(
      "security_events_request_id_chk",
      sql`${t.requestId} is null or ${t.requestId} ~ '^[A-Za-z0-9._:-]{1,128}$'`,
    ),
    check(
      "security_events_ip_chk",
      sql`${t.ip} is null or (length(${t.ip}) <= 64 and ${t.ip} ~ '^[0-9A-Fa-f:.]{2,64}$')`,
    ),
    check(
      "security_events_country_approx_chk",
      sql`${t.countryApprox} is null or ${t.countryApprox} ~ '^[A-Z]{2}$'`,
    ),
  ],
);
