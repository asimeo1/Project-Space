import pg from "pg";
import {
  assertDisposableTestDatabaseUrl,
  assertSeedTargetDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  parsePostgresUrl,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
import { buildPostgresPoolConfig } from "./tls.js";

const { Pool } = pg;

export const DATABASE_ROLES = {
  migrator: "retro_migrator",
  apiRuntime: "retro_api_runtime",
  workerRuntime: "retro_worker_runtime",
  opsReadonly: "retro_ops_readonly",
  testRunner: "retro_test_runner",
} as const;

export type DatabaseRoleKey = keyof typeof DATABASE_ROLES;
export type DatabaseRoleName = (typeof DATABASE_ROLES)[DatabaseRoleKey];

export interface ProvisionRolesOptions {
  /**
   * Distinct per-role passwords (recommended; mandatory for any non-disposable provisioning).
   * In production, PostgreSQL roles MUST be provisioned via IaC/DBA tooling with distinct
   * secrets-manager-managed credentials per role — NEVER via this local/test script.
   */
  rolePasswords?: Partial<Record<DatabaseRoleKey, string>>;
  /**
   * Convenience shared password strictly restricted to isolated disposable local/test DBs.
   * Ignored unless `allowSharedTestPassword` is true (default true ONLY when `rolePasswords` is omitted in APP_ENV=test/local).
   */
  rolePassword?: string;
  /** Explicitly acknowledge shared-password mode for isolated disposable test/local environments only. */
  allowSharedTestPassword?: boolean;
  /** Whether to include the disposable test runner role (true for test DBs). */
  includeTestRunner?: boolean;
}

export interface RoleAttributeInspection {
  rolname: string;
  rolsuper: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolreplication: boolean;
  rolbypassrls: boolean;
  rolinherit: boolean;
  inheritedRoles: string[];
}

const API_MUTABLE_TABLES = [
  "users",
  "reserved_usernames",
  "user_emails",
  "credentials",
  "sessions",
  "device_sessions",
  "account_tokens",
  "mfa_factors",
  "mfa_recovery_codes",
  "mfa_challenges",
  "user_age_state",
  "age_assurance_records",
  "legal_policies",
  "legal_consent_records",
  "permissions",
  "roles",
  "role_permissions",
  "user_roles",
  "staff_invites",
  "launch_invites",
  "launch_invite_redemptions",
  "age_assurance_sessions",
  "email_webhook_events",
  "email_suppressions",
  "investigation_access_grants",
  "moderation_cases",
  "moderation_reports",
  "moderation_evidence_items",
  "moderation_filter_dictionaries",
  "moderation_filter_rules",
  "moderation_link_allowlist",
  "moderation_items",
  "moderation_item_revisions",
  "moderation_jobs",
  "media_objects",
  "media_derivatives",
  "account_enforcements",
  "account_appeals",
  "account_abuse_signals",
  "outbox_events",
  "branding_config",
  "platform_settings",
  "data_deletion_requests",
  "privacy_settings",
  "profiles",
  "profile_sections",
  "profile_revisions",
  "profile_social_handles",
  "friend_requests",
  "friendships",
  "featured_friends",
  "favorites",
  "user_blocks",
  "profile_layout_assets",
  "user_favorite_assets",
  "profile_layouts",
  "profile_layout_drafts",
  "profile_layout_revisions",
  "profile_layout_imports",
  "sandbox_render_bundles",
  "creative_categories",
  "asset_collections",
  "asset_collection_items",
  "asset_versions",
  "community_layouts",
  "community_layout_revisions",
  "community_layout_favorites",
  "community_layout_applications",
  "security_revocations",
  "posts",
  "post_revisions",
  "post_drafts",
  "post_media",
  "saved_posts",
  "content_comments",
  "content_comment_revisions",
  "content_reactions",
  "hashtags",
  "content_hashtags",
  "blog_categories",
  "blogs",
  "blog_revisions",
  "blog_drafts",
  "blog_media",
  "blog_subscriptions",
  "blog_kudos",
  "saved_blogs",
  "blog_quality_configs",
  "blog_quality_assessments",
  "blog_ranking_configs",
  "blog_ranking_snapshots",
  "blog_reading_aggregates",
  "blog_reading_signal_dedupes",
  "blog_kudos_toggle_events",
  "blog_engagement_fraud_signals",
  "blog_featured_entries",
  "user_blog_preferences",
  "bulletins",
  "bulletin_revisions",
  "bulletin_media",
  "bulletin_reads",
  "notifications",
  "notification_preferences",
  "forum_category_groups",
  "forums",
  "forum_emoticons",
  "forum_topics",
  "forum_topic_revisions",
  "forum_topic_media",
  "forum_polls",
  "forum_poll_options",
  "forum_poll_votes",
  "forum_replies",
  "forum_reply_revisions",
  "forum_reply_media",
  "forum_quote_references",
  "forum_drafts",
  "forum_signatures",
  "forum_signature_revisions",
  "forum_signature_media",
  "forum_topic_subscriptions",
  "forum_board_subscriptions",
  "forum_topic_favorites",
  "forum_topic_reads",
  "forum_board_reads",
  "community_categories",
  "communities",
  "community_revisions",
  "community_members",
  "community_join_requests",
  "community_invitations",
  "community_announcements",
  "community_activity_events",
  "community_config",
  "conversations",
  "conversation_participants",
  "group_chat_invitations",
  "messages",
  "message_bodies",
  "message_attachments",
  "message_participant_visibility",
  "message_drafts",
  "message_search_tokens",
  "realtime_outbox_events",
  "messaging_config",
  "xp_rule_versions",
  "xp_event_rules",
  "progression_level_configs",
  "progression_rank_configs",
  "progression_events",
  "user_progression_state",
  "achievement_artwork_assets",
  "achievement_definitions",
  "user_achievements",
  "user_achievement_progress",
  "user_featured_achievements",
  "feature_unlock_rules",
  "leaderboard_definitions",
  "leaderboard_snapshots",
  "leaderboard_snapshot_entries",
  "progression_fraud_signals",
  "global_themes",
  "global_theme_versions",
  "global_theme_assets",
  "user_appearance_preferences",
  "profile_page_translations",
  "profile_guestbook_entries",
  "portfolio_collections",
  "portfolio_items",
  "portfolio_item_media",
  "portfolio_item_engagements",
  "payment_products",
  "payment_pricing_versions",
  "payment_provider_configs",
  "financial_config_revisions",
  "exchange_rate_snapshots",
  "crypto_receiving_destinations",
  "payment_invoices",
  "crypto_address_allocations",
  "payment_attempts",
  "payment_provider_events",
  "crypto_blockchain_observations",
  "crypto_transaction_allocations",
  "financial_ledger_accounts",
  "payment_exceptions",
  "payment_security_signals",
  "payment_refunds",
  "payment_disputes",
  "membership_entitlement_grants",
  "supporter_milestone_configs",
  "supporter_recognition_profiles",
  "supporter_leaderboard_snapshots",
  "supporter_leaderboard_entries",
  "discord_account_links",
  "discord_sync_jobs",
  "payment_support_cases",
  "payment_reconciliation_runs",
  "crypto_destination_activations",
  "critical_incidents",
  "critical_incident_links",
  "official_creator_designations",
  "seo_site_settings",
  "seo_page_overrides",
  "notification_templates",
  "notification_channel_configs",
  "platform_config_revisions",
  "filter_false_positive_reviews",
  "filter_detection_daily_stats",
  "analytics_daily_snapshots",
  // Phase 12 operational hardening (mutable definitions/state only; events are append-only below).
  "ops_alert_rules",
  "platform_maintenance_state",
] as const;

/** Append-only for runtime roles: INSERT + SELECT only, no UPDATE or DELETE. */
const APPEND_ONLY_AUDIT_TABLES = [
  "audit_logs",
  "security_events",
  "role_assignment_history",
  "evidence_access_history",
  "moderation_decisions",
  "forum_moderation_actions",
  "community_moderation_actions",
  "messaging_admin_actions",
  "xp_ledger",
  "progression_admin_actions",
  "theme_admin_actions",
  "payment_verification_records",
  "payment_provider_observations",
  "financial_ledger_transactions",
  "financial_ledger_postings",
  "financial_audit_events",
  "critical_incident_timeline_events",
  // Phase 12: database-grant append-only (NOT WORM / not tamper-proof; see PRR item #14).
  "ops_structured_events",
] as const;

/** Non-PII operational metadata tables readable by `retro_ops_readonly` (zero audit/security/users access). */
const OPS_READONLY_METADATA_TABLES = [
  "platform_settings",
  "branding_config",
  "legal_policies",
  "roles",
  "permissions",
  "role_permissions",
  "moderation_filter_dictionaries",
  "moderation_link_allowlist",
  "profile_layout_assets",
  "profile_layouts",
  "creative_categories",
  "asset_collections",
  "community_layouts",
  "blog_categories",
  "blog_quality_configs",
  "blog_ranking_configs",
  "forum_category_groups",
  "forums",
  "forum_emoticons",
  "community_categories",
  "community_config",
  "messaging_config",
  "xp_rule_versions",
  "xp_event_rules",
  "progression_level_configs",
  "progression_rank_configs",
  "achievement_artwork_assets",
  "achievement_definitions",
  "feature_unlock_rules",
  "leaderboard_definitions",
  "global_themes",
  "global_theme_versions",
  "global_theme_assets",
  "payment_products",
  "payment_pricing_versions",
  "payment_provider_configs",
  "financial_ledger_accounts",
  "supporter_milestone_configs",
  "seo_site_settings",
  "seo_page_overrides",
  "notification_channel_configs",
  "notification_templates",
  "filter_detection_daily_stats",
  "analytics_daily_snapshots",
] as const;

function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: "${name}"`);
  }
  return `"${name}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function tableList(names: readonly string[]): string {
  return names.map((t) => `"app".${quoteIdent(t)}`).join(", ");
}

function columnList(cols: readonly string[]): string {
  return cols.map((c) => quoteIdent(c)).join(", ");
}

function resolveRolePassword(
  roleKey: DatabaseRoleKey,
  options: ProvisionRolesOptions,
  appEnv: string | undefined,
): string {
  const specific = options.rolePasswords?.[roleKey];
  if (specific !== undefined) {
    if (specific.length < 12) {
      throw new Error(
        `Password for role "${DATABASE_ROLES[roleKey]}" must be at least 12 characters`,
      );
    }
    return specific;
  }

  // Shared password is strictly restricted to isolated disposable test/local provisioning.
  if (appEnv !== "test" && appEnv !== "local") {
    throw new Error("Shared role passwords are forbidden outside local/test environments");
  }
  if (options.allowSharedTestPassword === false) {
    throw new Error(
      `Missing distinct password for role "${DATABASE_ROLES[roleKey]}" while allowSharedTestPassword=false`,
    );
  }
  if (!options.rolePassword || options.rolePassword.length < 12) {
    throw new Error(
      `Provide distinct rolePasswords or a local/test rolePassword (>= 12 chars) for "${DATABASE_ROLES[roleKey]}"`,
    );
  }
  return options.rolePassword;
}

/**
 * Construct a PostgreSQL connection URL for a specific provisioned role against the same target DB.
 */
export function buildRoleConnectionString(
  baseConnectionString: string,
  roleName: DatabaseRoleName,
  rolePassword: string,
): string {
  const parsed = new URL(baseConnectionString);
  parsed.username = roleName;
  parsed.password = rolePassword;
  return parsed.toString();
}

async function queryManagedRoleAttributes(
  client: pg.PoolClient | pg.Pool,
  roleNames: readonly string[],
): Promise<RoleAttributeInspection[]> {
  const res = await client.query<{
    rolname: string;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
    rolinherit: boolean;
    inherited_roles: string[];
  }>(
    `SELECT
       r.rolname,
       r.rolsuper,
       r.rolcreatedb,
       r.rolcreaterole,
       r.rolreplication,
       r.rolbypassrls,
       r.rolinherit,
       COALESCE(
         ARRAY_AGG(parent.rolname::text ORDER BY parent.rolname::text) FILTER (WHERE parent.rolname IS NOT NULL),
         ARRAY[]::text[]
       ) AS inherited_roles
     FROM pg_roles AS r
     LEFT JOIN pg_auth_members AS m ON m.member = r.oid
     LEFT JOIN pg_roles AS parent ON parent.oid = m.roleid
     WHERE r.rolname = ANY($1::text[])
     GROUP BY r.rolname, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, r.rolinherit
     ORDER BY r.rolname ASC`,
    [roleNames],
  );

  return res.rows.map((r) => ({
    rolname: r.rolname,
    rolsuper: r.rolsuper,
    rolcreatedb: r.rolcreatedb,
    rolcreaterole: r.rolcreaterole,
    rolreplication: r.rolreplication,
    rolbypassrls: r.rolbypassrls,
    rolinherit: r.rolinherit,
    inheritedRoles: r.inherited_roles ?? [],
  }));
}

function assertNoUnexpectedElevatedPrivileges(
  inspections: readonly RoleAttributeInspection[],
  phase: "pre-check" | "post-check",
): void {
  for (const role of inspections) {
    const violations: string[] = [];
    if (role.rolsuper) violations.push("SUPERUSER");
    if (role.rolcreatedb) violations.push("CREATEDB");
    if (role.rolcreaterole) violations.push("CREATEROLE");
    if (role.rolreplication) violations.push("REPLICATION");
    if (role.rolbypassrls) violations.push("BYPASSRLS");
    if (role.inheritedRoles.length > 0) {
      violations.push(`MEMBERSHIPS(${role.inheritedRoles.join(",")})`);
    }
    if (violations.length > 0) {
      throw new Error(
        `Role provisioning ${phase} failed: managed role "${role.rolname}" possesses unexpected elevated privileges: ${violations.join(", ")}`,
      );
    }
  }
}

export type SqlExecutor = {
  query: (sql: string, values?: unknown[]) => Promise<unknown>;
};

/**
 * Canonical least-privilege GRANTs for `retro_api_runtime`, `retro_worker_runtime`, and
 * `retro_ops_readonly` on schema `app` (table/column/sequence). No CREATE ROLE, passwords,
 * memberships, ownership, or RLS changes. Used by local/test provisioning and Stage C.1
 * hosted grant reconciliation SQL generation.
 */
export async function applyCanonicalAppRuntimeGrants(client: SqlExecutor): Promise<void> {
  // 7. API runtime role — USAGE only on app (NO CREATE/DDL, zero public grants), explicit DML, append-only audit/security logs.
  const apiIdent = quoteIdent(DATABASE_ROLES.apiRuntime);
  await client.query(`GRANT USAGE ON SCHEMA app TO ${apiIdent}`);
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ${tableList(API_MUTABLE_TABLES)} TO ${apiIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT ON ${tableList(APPEND_ONLY_AUDIT_TABLES)} TO ${apiIdent}`,
  );
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO ${apiIdent}`);

  // 8. Worker runtime role — strict table & COLUMN-level grants ONLY on schema app:
  //    - ZERO access to credentials, MFA secrets, account_tokens, user_emails, device_sessions, audit_logs.
  //    - ZERO access to sessions.token_hash / ip / user_agent or users username / display_name PII.
  //    - Cannot mutate user_age_state.date_of_birth, manual_age_lock, or assurance records.
  const workerIdent = quoteIdent(DATABASE_ROLES.workerRuntime);
  await client.query(`GRANT USAGE ON SCHEMA app TO ${workerIdent}`);
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "event_id",
      "event_type",
      "payload_version",
      "payload",
      "status",
      "attempt_count",
      "next_attempt_at",
      "last_error",
      "idempotency_key",
      "created_at",
      "published_at",
      "provider_message_id",
      "delivery_outcome",
      "delivery_outcome_at",
    ])}), UPDATE (${columnList([
      "status",
      "attempt_count",
      "next_attempt_at",
      "last_error",
      "published_at",
      "provider_message_id",
      "delivery_outcome",
      "delivery_outcome_at",
    ])}) ON "app"."outbox_events" TO ${workerIdent}`,
  );
  await client.query(`GRANT SELECT ON "app"."email_suppressions" TO ${workerIdent}`);
  await client.query(
    `GRANT SELECT (${columnList([
      "user_id",
      "date_of_birth",
      "age_eligibility",
      "age_band",
      "age_assurance_status",
      "age_assurance_confidence",
      "verified_assurance_record_id",
      "age_restrictions",
      "manual_age_lock",
      "reconciled_at",
    ])}), UPDATE (${columnList([
      "age_eligibility",
      "age_band",
      "age_restrictions",
      "reconciled_at",
      "updated_at",
    ])}) ON "app"."user_age_state" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "idle_expires_at",
      "absolute_expires_at",
      "revoked_at",
    ])}) ON "app"."sessions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "account_status",
      "deleted_at",
      "scheduled_purge_at",
    ])}) ON "app"."users" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "user_id",
      "status",
      "legal_hold",
      "requested_at",
      "completed_at",
    ])}), UPDATE (${columnList(["status", "completed_at"])}) ON "app"."data_deletion_requests" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT INSERT (${columnList([
      "category",
      "user_id",
      "request_id",
      "outcome",
      "meta",
    ])}) ON "app"."security_events" TO ${workerIdent}`,
  );
  // Phase 1G retention purge worker grants: strictly scoped to expired non-held evidence redaction,
  // expired non-held abuse-signal deletion, and append-only audit log recording (ZERO SELECT on
  // audit_logs, storage_ref, credentials, MFA secrets, or user PII).
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "case_id",
      "subject_user_id",
      "retention_expires_at",
      "legal_hold",
      "created_at",
      "purged_at",
    ])}), UPDATE (${columnList([
      "storage_ref",
      "safe_redacted_summary",
      "sha256_digest",
      "purged_at",
    ])}) ON "app"."moderation_evidence_items" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "user_id",
      "signal_type",
      "retention_expires_at",
      "legal_hold",
    ])}), UPDATE (${columnList(["resolved_at"])}), DELETE ON "app"."account_abuse_signals" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT INSERT (${columnList([
      "category",
      "outcome",
      "target_user_id",
      "request_id",
      "source_context",
      "meta",
    ])}) ON "app"."audit_logs" TO ${workerIdent}`,
  );
  // Phase 2 Universal Moderation & Media Quarantine Worker Grants (strict least-privilege):
  // - ZERO access to credentials, MFA secrets, user_emails, sessions.token_hash, investigation_access_grants.
  // - Append-only INSERT+SELECT on moderation_decisions (zero UPDATE/DELETE).
  // - Read-only on filter dictionaries, filter rules, link allowlist, platform_settings, and revisions.
  await client.query(
    `GRANT SELECT ON "app"."moderation_filter_dictionaries", "app"."moderation_filter_rules", "app"."moderation_link_allowlist", "app"."moderation_item_revisions", "app"."platform_settings" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE ON "app"."moderation_jobs", "app"."media_derivatives" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList([
      "lifecycle_state",
      "linked_case_id",
      "priority",
      "highest_severity",
      "categories",
      "requires_human_review",
      "specialist_csam_escalation",
      "last_infrastructure_failure",
      "purged_at",
      "updated_at",
    ])}) ON "app"."moderation_items" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList([
      "upload_state",
      "detected_mime",
      "actual_size_bytes",
      "original_width",
      "original_height",
      "original_sha256",
      "metadata_stripped",
      "quarantine_deleted_at",
      "approved_deleted_at",
      "visibility_scope",
      "updated_at",
    ])}) ON "app"."media_objects" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT ON "app"."moderation_decisions", "app"."moderation_cases" TO ${workerIdent}`,
  );
  // Phase 3 Profile Revision & Media Promotion Worker Grants (strict least-privilege):
  // Worker promotes approved profile revisions / pending avatars / pending banners ONLY.
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."profile_sections", "app"."profile_social_handles" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE ON "app"."profiles", "app"."profile_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "display_name", "account_status"])}), UPDATE (${columnList(["display_name", "updated_at"])}) ON "app"."users" TO ${workerIdent}`,
  );
  // Phase 4 Profile Studio Layout Promotion & Retention Worker Grants (strict least-privilege):
  // Worker verifies live eligibility (policy version, active account/enforcements, active approved assets & media),
  // promotes approved layout revisions, revokes superseded/quarantined bundles, and purges expired bundles/imports ONLY.
  // ZERO access to private user profile_layout_drafts, credentials, sessions, DOB, or emails!
  await client.query(`GRANT SELECT, INSERT, UPDATE ON "app"."profile_layouts" TO ${workerIdent}`);
  await client.query(
    `GRANT SELECT, UPDATE, DELETE ON "app"."profile_layout_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "slug", "availability_status", "moderation_status"])}) ON "app"."profile_layout_assets" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "user_id", "enforcement_type", "status", "capability_restrictions", "reversed_at", "expired_at", "ends_at"])}) ON "app"."account_enforcements" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "target_user_id", "revision_id", "community_layout_id", "community_layout_revision_id", "source_kind", "security_policy_version", "asset_refs_json", "expires_at", "revoked_at"])}), UPDATE (${columnList(["id", "revoked_at"])}), DELETE ON "app"."sandbox_render_bundles" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "legal_hold", "retention_expires_at"])}), UPDATE (${columnList(["id"])}), DELETE ON "app"."profile_layout_imports" TO ${workerIdent}`,
  );
  // Phase 5 Community Layouts moderation, revocation propagation & popularity metrics worker grants:
  // Strict least-privilege: worker transitions community_layout_revisions to pending_human_review
  // (NEVER auto-publishes), recalculates popularity_score from deduplicated applications/favorites,
  // and processes security_revocations across derived profile layouts.
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "qualified_apply_count", "favorites_count", "popularity_score", "updated_at"])}) ON "app"."community_layouts" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "diagnostics_json", "updated_at"])}), DELETE ON "app"."community_layout_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT ON "app"."community_layout_favorites", "app"."community_layout_applications", "app"."asset_versions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["affected_profiles_count", "revoked_bundles_count", "processed_at"])}) ON "app"."security_revocations" TO ${workerIdent}`,
  );
  // Phase 6 Social Feed, Blogs, Quality Engine, Ranking, Fraud Detection, Bulletins & Notifications worker grants:
  // Strict least-privilege: ZERO access to private user drafts (`post_drafts`, `blog_drafts`),
  // credentials, sessions, MFA secrets, emails, or DOB!
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "body_text", "mood_text", "visibility", "comments_enabled", "published_revision_id", "published_revision_number", "reactions_count", "comments_count", "published_at", "edited_at", "deleted_at", "updated_at"])}) ON "app"."posts" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."post_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, DELETE ON "app"."post_media", "app"."blog_media", "app"."bulletin_media" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT ON "app"."blog_categories", "app"."blog_quality_configs", "app"."blog_ranking_configs", "app"."blog_subscriptions", "app"."blog_kudos", "app"."blog_kudos_toggle_events", "app"."saved_blogs", "app"."content_reactions", "app"."friendships", "app"."user_blocks", "app"."notification_preferences", "app"."user_roles", "app"."role_permissions", "app"."permissions", "app"."user_age_state" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["is_active", "updated_at"])}), DELETE ON "app"."blog_featured_entries" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "body_text", "published_revision_id", "published_revision_number", "replies_count", "reactions_count", "edited_at", "deleted_at", "updated_at"])}) ON "app"."content_comments" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."content_comment_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."hashtags", "app"."content_hashtags" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "title", "category_id", "visibility", "comment_policy", "sanitized_html", "plain_text", "excerpt", "cover_media_id", "mood_text", "estimated_read_minutes", "content_sha256", "simhash64", "published_revision_id", "published_revision_number", "quality_state", "quality_score", "kudos_count", "comments_count", "saves_count", "scheduled_publish_at", "schedule_status", "published_at", "edited_at", "deleted_at", "updated_at"])}) ON "app"."blogs" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."blog_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE ON "app"."blog_quality_assessments", "app"."blog_reading_aggregates", "app"."blog_engagement_fraud_signals" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."notifications", "app"."blog_ranking_snapshots" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "subject", "body_text", "visibility", "replies_enabled", "published_revision_id", "published_revision_number", "replies_count", "expires_at", "published_at", "edited_at", "deleted_at", "updated_at"])}) ON "app"."bulletins" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."bulletin_revisions" TO ${workerIdent}`,
  );
  // Phase 7 Classic Forums worker grants (strict least-privilege):
  // - ZERO access to private user drafts (`forum_drafts`), credentials, sessions, MFA secrets, emails, or DOB!
  // - Worker promotes approved forum topics, replies, signatures, polls; reconciles eligible forum activity counts;
  //   and fans out eligible subscription notifications with live visibility & cross-age minor checks.
  await client.query(
    `GRANT SELECT ON "app"."forum_category_groups", "app"."forum_emoticons", "app"."forum_poll_options", "app"."forum_poll_votes", "app"."forum_quote_references", "app"."forum_topic_subscriptions", "app"."forum_board_subscriptions", "app"."forum_topic_favorites" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["topics_count", "replies_count", "last_topic_id", "last_reply_id", "last_activity_at", "last_activity_user_id", "updated_at"])}) ON "app"."forums" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "title", "sanitized_html", "plain_text", "content_format", "content_sha256", "published_revision_id", "published_revision_number", "edit_count", "replies_count", "reactions_count", "last_reply_id", "last_activity_user_id", "last_activity_at", "published_at", "edited_at", "deleted_at", "updated_at"])}) ON "app"."forum_topics" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."forum_topic_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, DELETE ON "app"."forum_topic_media", "app"."forum_reply_media", "app"."forum_signature_media" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."forum_polls" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "sanitized_html", "plain_text", "content_format", "content_sha256", "published_revision_id", "published_revision_number", "edit_count", "reactions_count", "published_at", "edited_at", "deleted_at", "updated_at"])}) ON "app"."forum_replies" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."forum_reply_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "sanitized_html", "plain_text", "media_id", "published_revision_id", "published_revision_number", "published_at", "updated_at"])}) ON "app"."forum_signatures" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."forum_signature_revisions" TO ${workerIdent}`,
  );
  // Phase 8 Messaging, Group Chats & Communities worker grants (strict least-privilege):
  // - ZERO access to private user drafts (`message_drafts`), encrypted `message_bodies`,
  //   `message_participant_visibility`, credentials, sessions, MFA secrets, emails, or DOB!
  // - Worker promotes approved/rejected/quarantined messages, conversations, community revisions,
  //   announcements, join requests; maintains approved-only blind-index `message_search_tokens`;
  //   dispatches `realtime_outbox_events` (metadata-only); and purges expired non-held records.
  await client.query(
    `GRANT SELECT (${columnList(["id", "conversation_type", "community_id", "created_by_user_id", "subject_moderation_item_id", "subject_status", "title_moderation_item_id", "status", "request_state", "last_seq", "last_approved_message_at", "legal_hold", "created_at", "updated_at"])}), UPDATE (${columnList(["subject_status", "status", "last_approved_message_at", "updated_at"])}) ON "app"."conversations" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["conversation_id", "user_id", "role", "membership_status", "folder", "is_muted", "muted_until", "last_read_seq", "updated_at"])}) ON "app"."conversation_participants" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "conversation_id", "seq", "sender_user_id", "message_kind", "status", "moderation_item_id", "has_attachments", "attachment_count", "legal_hold", "retention_expires_at", "approved_at", "removed_at", "created_at", "updated_at"])}), UPDATE (${columnList(["status", "approved_at", "removed_at", "updated_at"])}), DELETE ON "app"."messages" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "message_id", "conversation_id", "media_object_id"])}) ON "app"."message_attachments" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, DELETE ON "app"."message_search_tokens" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."realtime_outbox_events" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT ON "app"."community_categories", "app"."community_config", "app"."messaging_config", "app"."community_members", "app"."community_invitations", "app"."group_chat_invitations" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "name", "description", "rules_text", "welcome_text", "theme_config_json", "avatar_media_id", "banner_media_id", "emblem_asset_slug", "published_revision_number", "discussion_count", "updated_at"])}) ON "app"."communities" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."community_revisions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "published_at", "updated_at"])}) ON "app"."community_announcements" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status"])}) ON "app"."community_join_requests" TO ${workerIdent}`,
  );
  await client.query(`GRANT SELECT, INSERT ON "app"."community_activity_events" TO ${workerIdent}`);
  // Phase 9 Trust, XP Ledger, Levels, Ranks, Achievements & Leaderboards worker grants:
  // - Append-only SELECT, INSERT on `xp_ledger` (ZERO UPDATE/DELETE).
  // - ZERO access to private message_bodies, message_drafts, credentials, sessions.token_hash, user_emails, MFA, or DOB!
  await client.query(
    `GRANT SELECT ON "app"."xp_rule_versions", "app"."xp_event_rules", "app"."progression_level_configs", "app"."progression_rank_configs", "app"."achievement_artwork_assets", "app"."feature_unlock_rules", "app"."leaderboard_definitions", "app"."user_featured_achievements", "app"."featured_friends", "app"."favorites", "app"."user_favorite_assets", "app"."saved_posts" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["user_id", "profile_visibility", "progression_visibility", "leaderboard_opt_in", "show_achievements_on_profile"])}) ON "app"."privacy_settings" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList(["id", "email_verified_at", "account_status", "created_at"])}) ON "app"."users" TO ${workerIdent}`,
  );
  await client.query(`GRANT SELECT, INSERT ON "app"."xp_ledger" TO ${workerIdent}`);
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["observed_unlock_count", "observed_active_population", "observed_completion_rate_bps", "updated_at"])}) ON "app"."achievement_definitions" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE ON "app"."progression_events", "app"."user_progression_state", "app"."user_achievements", "app"."user_achievement_progress", "app"."progression_fraud_signals" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."leaderboard_snapshots", "app"."leaderboard_snapshot_entries" TO ${workerIdent}`,
  );
  // Phase 9.5 Extension — Modular Profiles, Guestbook, Portfolios & Media Derivatives worker grants:
  // Strictly scoped to moderation status promotion & media derivative creation (ZERO credential/message/secret access).
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."media_derivatives" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "updated_at"])}) ON "app"."profile_page_translations", "app"."profile_guestbook_entries", "app"."portfolio_collections" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, UPDATE (${columnList(["status", "view_count", "favorite_count", "published_at", "updated_at"])}) ON "app"."portfolio_items" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT ON "app"."portfolio_item_media", "app"."portfolio_item_engagements" TO ${workerIdent}`,
  );
  // Phase 10 Financial, Entitlement, Blockchain Monitoring, Supporter Leaderboard & Discord Sync worker grants:
  // Strict least-privilege: append-only ledger & audit tables get INSERT+SELECT ONLY (zero UPDATE/DELETE);
  // zero access to account credentials, sessions, MFA secrets, private messages, or drafts.
  await client.query(
    `GRANT SELECT ON "app"."payment_products", "app"."payment_pricing_versions", "app"."financial_ledger_accounts", "app"."supporter_milestone_configs", "app"."crypto_receiving_destinations", "app"."crypto_address_allocations", "app"."exchange_rate_snapshots", "app"."crypto_destination_activations" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT ON "app"."payment_verification_records", "app"."payment_provider_observations", "app"."financial_ledger_transactions", "app"."financial_ledger_postings", "app"."financial_audit_events" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE ON "app"."payment_provider_configs", "app"."payment_invoices", "app"."payment_attempts", "app"."payment_provider_events", "app"."crypto_blockchain_observations", "app"."crypto_transaction_allocations", "app"."payment_exceptions", "app"."payment_security_signals", "app"."payment_refunds", "app"."payment_disputes", "app"."membership_entitlement_grants", "app"."supporter_recognition_profiles", "app"."supporter_leaderboard_snapshots", "app"."supporter_leaderboard_entries", "app"."discord_account_links", "app"."discord_sync_jobs", "app"."payment_reconciliation_runs" TO ${workerIdent}`,
  );
  await client.query(`GRANT DELETE ON "app"."supporter_leaderboard_entries" TO ${workerIdent}`);
  // Phase 11 admin expansion — analytics/filter daily stats writers + SEO/notification read for workers.
  await client.query(
    `GRANT SELECT ON "app"."seo_site_settings", "app"."seo_page_overrides", "app"."notification_templates", "app"."notification_channel_configs" TO ${workerIdent}`,
  );
  await client.query(
    `GRANT SELECT, INSERT, UPDATE ON "app"."filter_detection_daily_stats", "app"."analytics_daily_snapshots" TO ${workerIdent}`,
  );
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO ${workerIdent}`);
  // Phase 12 worker heartbeat: EXECUTE-only on SECURITY DEFINER publisher.
  // Hard-codes service='worker' / category='worker.heartbeat'.
  // ZERO table INSERT/SELECT/UPDATE/DELETE on ops_structured_events for the worker role.
  await client.query(
    `GRANT EXECUTE ON FUNCTION "app"."emit_worker_heartbeat"(text, text, jsonb) TO ${workerIdent}`,
  );

  // 9. Restricted operational read-only role — non-PII platform/RBAC definitions and
  //    operational job status columns ONLY on schema app; ZERO access to audit_logs,
  //    security_events, users, credentials, sessions, DOB, or outbox payloads.
  const opsIdent = quoteIdent(DATABASE_ROLES.opsReadonly);
  await client.query(`GRANT USAGE ON SCHEMA app TO ${opsIdent}`);
  await client.query(`GRANT SELECT ON ${tableList(OPS_READONLY_METADATA_TABLES)} TO ${opsIdent}`);
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "event_id",
      "event_type",
      "status",
      "attempt_count",
      "next_attempt_at",
      "created_at",
      "dispatched_at",
    ])}) ON "app"."realtime_outbox_events" TO ${opsIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "conversation_type",
      "status",
      "request_state",
      "last_seq",
      "legal_hold",
      "created_at",
      "updated_at",
    ])}) ON "app"."conversations" TO ${opsIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "status",
      "membership_model",
      "content_visibility",
      "member_count",
      "discussion_count",
      "legal_hold",
      "created_at",
    ])}) ON "app"."communities" TO ${opsIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "event_id",
      "event_type",
      "payload_version",
      "status",
      "attempt_count",
      "next_attempt_at",
      "created_at",
      "published_at",
    ])}) ON "app"."outbox_events" TO ${opsIdent}`,
  );
  await client.query(
    `GRANT SELECT (${columnList([
      "id",
      "status",
      "legal_hold",
      "requested_at",
      "completed_at",
    ])}) ON "app"."data_deletion_requests" TO ${opsIdent}`,
  );
}

export async function collectCanonicalAppRuntimeGrantSql(): Promise<string[]> {
  const statements: string[] = [];
  await applyCanonicalAppRuntimeGrants({
    query: async (sql: string) => {
      statements.push(sql);
      return { rows: [] };
    },
  });
  return statements;
}

/**
 * Provision least-privilege PostgreSQL roles and explicit table/column grants on a verified
 * local development or disposable test database (P1B-07, REV1-03).
 *
 * Safeguards:
 * - Verifies URL target, environment (`local` or `test`), AND live connected PostgreSQL identity
 *   BEFORE issuing any role DDL or grant/revoke statements.
 * - Inspects existing managed roles and memberships in `pg_roles` / `pg_auth_members` and fails
 *   closed if an existing managed role has unexpected elevated privileges or memberships.
 * - Never touches unrelated database roles.
 * - Explicitly enforces NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS, NOINHERIT
 *   and post-verifies all attributes against `pg_roles`.
 * - Revokes stale database, schema (`public` & `drizzle`), table, sequence, and routine grants
 *   before applying minimal grants.
 * - Restricts `retro_worker_runtime` using column-level grants (zero access to `sessions.token_hash`
 *   or sensitive `users` PII; cannot mutate `user_age_state.date_of_birth` or `manual_age_lock`).
 * - Restricts `retro_ops_readonly` to non-PII operational metadata (zero access to `audit_logs`,
 *   `security_events`, `users`, credentials, sessions, or DOB).
 *
 * Production provisioning distinction:
 * - Production databases MUST provision roles out-of-band via IaC/DBA automation with distinct
 *   per-role secrets stored in a secrets manager — NEVER via this local/test script.
 */
export async function provisionDatabaseRoles(
  adminConnectionString: string | undefined,
  options: ProvisionRolesOptions,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const appEnv = env.APP_ENV?.trim();
  const validated =
    appEnv === "test"
      ? {
          target: assertDisposableTestDatabaseUrl(adminConnectionString, env),
          allowedRolePattern: DISPOSABLE_TEST_ROLE_RE,
        }
      : assertSeedTargetDatabaseUrl(adminConnectionString, env);

  const dbIdent = quoteIdent(validated.target.database);

  const roleKeysToManage: DatabaseRoleKey[] = [
    "migrator",
    "apiRuntime",
    "workerRuntime",
    "opsReadonly",
  ];
  if (options.includeTestRunner ?? appEnv === "test") {
    roleKeysToManage.push("testRunner");
  }

  // Resolve and validate all role passwords up front before connecting.
  const passwordsByRole = new Map<DatabaseRoleName, string>();
  for (const key of roleKeysToManage) {
    passwordsByRole.set(DATABASE_ROLES[key], resolveRolePassword(key, options, appEnv));
  }
  const rolesToManage = roleKeysToManage.map((k) => DATABASE_ROLES[k]);

  const pool = new Pool(
    buildPostgresPoolConfig(adminConnectionString!, {
      max: 1,
      applicationName: "retro-social-provision-roles",
      connectionTimeoutMillis: 10_000,
    }),
  );

  let client: pg.PoolClient | undefined;
  try {
    client = await pool.connect();

    // 1. Live connected database identity verification BEFORE any role DDL or grants.
    const identity = await verifyConnectedDatabaseIdentity(
      client,
      validated.target.database,
      validated.allowedRolePattern,
      { allowSuperuser: appEnv === "local" },
    );

    // 2. Inspect existing managed roles & memberships; fail closed on unexpected elevation.
    const preCheck = await queryManagedRoleAttributes(client, rolesToManage);
    assertNoUnexpectedElevatedPrivileges(preCheck, "pre-check");

    // 3. Create or update managed non-superuser login roles with explicit least-privilege attributes.
    // Note: PostgreSQL 16 allows superusers to set all five flags explicitly; non-superuser CREATEROLE
    // roles without CREATEDB can set LOGIN NOINHERIT NOCREATEROLE (PG 16 rejects specifying NOCREATEDB
    // on ALTER ROLE when the caller itself lacks CREATEDB, while guaranteeing NOSUPERUSER/NOCREATEDB/
    // NOREPLICATION/NOBYPASSRLS on creation), and our pre-check + mandatory post-check against pg_roles
    // proves all five attributes are FALSE.
    const privilegeClauses = identity.isSuperuser
      ? "LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS"
      : "LOGIN NOINHERIT NOCREATEROLE";

    for (const roleName of rolesToManage) {
      const roleIdent = quoteIdent(roleName);
      const pwLit = quoteLiteral(passwordsByRole.get(roleName)!);
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(roleName)}) THEN
            CREATE ROLE ${roleIdent}
              ${privilegeClauses}
              PASSWORD ${pwLit};
          ELSE
            ALTER ROLE ${roleIdent}
              ${privilegeClauses}
              PASSWORD ${pwLit};
          END IF;
        END $$;
      `);
    }

    // 4. Revoke all broad PUBLIC privileges on database, public, and app schemas.
    await client.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM PUBLIC`);
    await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM PUBLIC`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ROUTINES FROM PUBLIC`,
    );
    await client.query(`REVOKE ALL ON SCHEMA app FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL ROUTINES IN SCHEMA app FROM PUBLIC`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON TABLES FROM PUBLIC`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON SEQUENCES FROM PUBLIC`,
    );
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON ROUTINES FROM PUBLIC`);

    // 5. Remove ALL stale grants from managed roles across database, public, app, and drizzle schemas.
    for (const roleName of rolesToManage) {
      const roleIdent = quoteIdent(roleName);
      await client.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON SCHEMA public FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON SCHEMA app FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA app FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL ROUTINES IN SCHEMA app FROM ${roleIdent}`);
      await client.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'drizzle') THEN
            EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA drizzle FROM ${roleName}';
            EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA drizzle FROM ${roleName}';
            EXECUTE 'REVOKE ALL ON ALL ROUTINES IN SCHEMA drizzle FROM ${roleName}';
            EXECUTE 'REVOKE ALL ON SCHEMA drizzle FROM ${roleName}';
          END IF;
        END $$;
      `);
      await client.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO ${roleIdent}`);
      // Pin secure search_path to dedicated app schema + pg_catalog (never public).
      await client.query(`ALTER ROLE ${roleIdent} SET search_path = app, pg_catalog`);
    }

    // Hosted Stage B contract: ops is SELECT-only AND session-default read-only.
    // Privilege grants below already omit INSERT/UPDATE/DELETE; the GUC is defense-in-depth
    // (writes fail with SQLSTATE 25006 before privilege checks unless the session clears it).
    await client.query(
      `ALTER ROLE ${quoteIdent(DATABASE_ROLES.opsReadonly)} SET default_transaction_read_only = on`,
    );
    await client.query(
      `ALTER ROLE ${quoteIdent(DATABASE_ROLES.opsReadonly)} SET statement_timeout = '10s'`,
    );

    // 6. Migrator role — permitted schema/DDL operations on app & drizzle schemas.
    const migratorIdent = quoteIdent(DATABASE_ROLES.migrator);
    await client.query(`GRANT USAGE, CREATE ON SCHEMA app TO ${migratorIdent}`);
    await client.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA app TO ${migratorIdent}`);
    await client.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA app TO ${migratorIdent}`);
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'drizzle') THEN
          EXECUTE 'GRANT USAGE, CREATE ON SCHEMA drizzle TO ${DATABASE_ROLES.migrator}';
          EXECUTE 'GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA drizzle TO ${DATABASE_ROLES.migrator}';
          EXECUTE 'GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA drizzle TO ${DATABASE_ROLES.migrator}';
        END IF;
      END $$;
    `);

    await applyCanonicalAppRuntimeGrants(client);

    // 10. Disposable test runner role (test DB only).
    if (rolesToManage.includes(DATABASE_ROLES.testRunner)) {
      const testIdent = quoteIdent(DATABASE_ROLES.testRunner);
      await client.query(`GRANT USAGE, CREATE ON SCHEMA app TO ${testIdent}`);
      await client.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA app TO ${testIdent}`);
      await client.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA app TO ${testIdent}`);
    }

    // 11. Mandatory post-verification: prove all managed roles have least-privilege attributes
    //     and zero unexpected role memberships.
    const postCheck = await queryManagedRoleAttributes(client, rolesToManage);
    assertNoUnexpectedElevatedPrivileges(postCheck, "post-check");
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

/**
 * Inspect `pg_roles` and `pg_auth_members` for all managed roles.
 */
export async function inspectRoleAttributes(
  connectionString: string,
): Promise<RoleAttributeInspection[]> {
  parsePostgresUrl(connectionString);
  const pool = new Pool(
    buildPostgresPoolConfig(connectionString, {
      max: 1,
      applicationName: "retro-social-inspect-roles",
    }),
  );
  try {
    return await queryManagedRoleAttributes(pool, Object.values(DATABASE_ROLES));
  } finally {
    await pool.end();
  }
}
