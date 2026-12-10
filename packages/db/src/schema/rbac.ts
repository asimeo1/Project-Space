import { check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appSchema } from "./app-schema.js";
import { users } from "./users.js";

export const permissions = appSchema.table("permissions", {
  key: text("key").primaryKey(),
  description: text("description").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roles = appSchema.table(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roles_key_uidx").on(t.key)],
);

export const rolePermissions = appSchema.table(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key")
      .notNull()
      .references(() => permissions.key, { onDelete: "restrict" }),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("role_permissions_uidx").on(t.roleId, t.permissionKey),
    index("role_permissions_permission_idx").on(t.permissionKey),
  ],
);

export const userRoles = appSchema.table(
  "user_roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    assignedByUserId: uuid("assigned_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("user_roles_active_uidx")
      .on(t.userId, t.roleId)
      .where(sql`${t.revokedAt} is null`),
    index("user_roles_user_id_idx").on(t.userId),
    index("user_roles_role_id_idx").on(t.roleId),
  ],
);

export const roleAssignmentHistory = appSchema.table(
  "role_assignment_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    subjectUserId: uuid("subject_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("role_assignment_history_subject_idx").on(t.subjectUserId),
    check("role_assignment_history_action_chk", sql`${t.action} in ('grant','revoke')`),
  ],
);

export const staffInvites = appSchema.table(
  "staff_invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    emailNormalized: text("email_normalized").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("staff_invites_token_hash_uidx").on(t.tokenHash),
    index("staff_invites_email_idx").on(t.emailNormalized),
    check("staff_invites_token_hash_sha256_chk", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "staff_invites_email_norm_chk",
      sql`${t.emailNormalized} = lower(btrim(${t.emailNormalized})) and position('@' in ${t.emailNormalized}) > 1`,
    ),
    check(
      "staff_invites_lifecycle_chk",
      sql`${t.expiresAt} > ${t.createdAt} and (${t.acceptedAt} is null or ${t.acceptedAt} >= ${t.createdAt}) and (${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt}) and not (${t.acceptedAt} is not null and ${t.revokedAt} is not null)`,
    ),
  ],
);

/**
 * Foundational time-boxed, purpose-documented case investigation access grants.
 * Even Owner/SuperAdmin cannot access private messages, age-assurance evidence, or
 * restricted security records without an active, unrevoked grant linked to a case reference.
 */
export const investigationAccessGrants = appSchema.table(
  "investigation_access_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseRef: text("case_ref").notNull(),
    granteeUserId: uuid("grantee_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    grantedByUserId: uuid("granted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    targetUserId: uuid("target_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    targetConversationId: uuid("target_conversation_id"),
    resourceScope: text("resource_scope").notNull(),
    purpose: text("purpose").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("investigation_grants_active_idx")
      .on(t.granteeUserId, t.resourceScope, t.expiresAt)
      .where(sql`${t.revokedAt} is null`),
    check("investigation_grants_case_ref_chk", sql`${t.caseRef} ~ '^[A-Za-z0-9._:-]{3,64}$'`),
    check(
      "investigation_grants_scope_chk",
      sql`${t.resourceScope} in ('private_messages', 'age_assurance_evidence', 'security_records')`,
    ),
    check(
      "investigation_grants_purpose_chk",
      sql`length(btrim(${t.purpose})) >= 10 and length(${t.purpose}) <= 1000`,
    ),
    check(
      "investigation_grants_lifecycle_chk",
      sql`${t.expiresAt} > ${t.createdAt} and (${t.revokedAt} is null or ${t.revokedAt} >= ${t.createdAt})`,
    ),
  ],
);
