import { createDb, type DbHandle } from "./client.js";
import {
  assertDisposableTestDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
import { applyMigrations } from "./migrate.js";

/**
 * Explicit allowlist of all application tables owned by `@retro-social/db`.
 * Truncation is restricted exclusively to these tables without open-ended CASCADE
 * so unrelated tables can never be affected.
 */
export const OWNED_APP_TABLES = [
  "account_abuse_signals",
  "account_appeals",
  "account_enforcements",
  "account_tokens",
  "achievement_artwork_assets",
  "achievement_definitions",
  "age_assurance_records",
  "age_assurance_sessions",
  "analytics_daily_snapshots",
  "asset_collection_items",
  "asset_collections",
  "asset_versions",
  "audit_logs",
  "blog_categories",
  "blog_drafts",
  "blog_engagement_fraud_signals",
  "blog_featured_entries",
  "blog_kudos",
  "blog_kudos_toggle_events",
  "blog_media",
  "blog_quality_assessments",
  "blog_quality_configs",
  "blog_ranking_configs",
  "blog_ranking_snapshots",
  "blog_reading_aggregates",
  "blog_reading_signal_dedupes",
  "blog_revisions",
  "blog_subscriptions",
  "blogs",
  "branding_config",
  "bulletin_media",
  "bulletin_reads",
  "bulletin_revisions",
  "bulletins",
  "communities",
  "community_activity_events",
  "community_announcements",
  "community_categories",
  "community_config",
  "community_invitations",
  "community_join_requests",
  "community_layout_applications",
  "community_layout_favorites",
  "community_layout_revisions",
  "community_layouts",
  "community_members",
  "community_moderation_actions",
  "community_revisions",
  "content_comment_revisions",
  "content_comments",
  "content_hashtags",
  "content_reactions",
  "conversation_participants",
  "conversations",
  "creative_categories",
  "credentials",
  "critical_incident_links",
  "critical_incident_timeline_events",
  "critical_incidents",
  "crypto_address_allocations",
  "crypto_blockchain_observations",
  "crypto_destination_activations",
  "crypto_receiving_destinations",
  "crypto_transaction_allocations",
  "data_deletion_requests",
  "device_sessions",
  "discord_account_links",
  "discord_sync_jobs",
  "evidence_access_history",
  "exchange_rate_snapshots",
  "favorites",
  "feature_unlock_rules",
  "featured_friends",
  "filter_detection_daily_stats",
  "filter_false_positive_reviews",
  "financial_audit_events",
  "financial_config_revisions",
  "financial_ledger_accounts",
  "financial_ledger_postings",
  "financial_ledger_transactions",
  "forum_board_reads",
  "forum_board_subscriptions",
  "forum_category_groups",
  "forum_drafts",
  "forum_emoticons",
  "forum_moderation_actions",
  "forum_poll_options",
  "forum_poll_votes",
  "forum_polls",
  "forum_quote_references",
  "forum_replies",
  "forum_reply_media",
  "forum_reply_revisions",
  "forum_signature_media",
  "forum_signature_revisions",
  "forum_signatures",
  "forum_topic_favorites",
  "forum_topic_media",
  "forum_topic_reads",
  "forum_topic_revisions",
  "forum_topic_subscriptions",
  "forum_topics",
  "forums",
  "friend_requests",
  "friendships",
  "global_theme_assets",
  "global_theme_versions",
  "global_themes",
  "group_chat_invitations",
  "hashtags",
  "investigation_access_grants",
  "leaderboard_definitions",
  "leaderboard_snapshot_entries",
  "leaderboard_snapshots",
  "launch_invite_redemptions",
  "launch_invites",
  "legal_consent_records",
  "legal_policies",
  "media_derivatives",
  "media_objects",
  "membership_entitlement_grants",
  "message_attachments",
  "message_bodies",
  "message_drafts",
  "message_participant_visibility",
  "message_search_tokens",
  "messages",
  "messaging_admin_actions",
  "messaging_config",
  "mfa_challenges",
  "mfa_factors",
  "mfa_recovery_codes",
  "moderation_cases",
  "moderation_decisions",
  "moderation_evidence_items",
  "moderation_filter_dictionaries",
  "moderation_filter_rules",
  "moderation_item_revisions",
  "moderation_items",
  "moderation_jobs",
  "moderation_link_allowlist",
  "moderation_reports",
  "notification_channel_configs",
  "notification_preferences",
  "notification_templates",
  "notifications",
  "official_creator_designations",
  "ops_alert_rules",
  "ops_structured_events",
  "outbox_events",
  "email_suppressions",
  "email_webhook_events",
  "payment_attempts",
  "payment_disputes",
  "payment_exceptions",
  "payment_invoices",
  "payment_pricing_versions",
  "payment_products",
  "payment_provider_configs",
  "payment_provider_events",
  "payment_provider_observations",
  "payment_reconciliation_runs",
  "payment_refunds",
  "payment_security_signals",
  "payment_support_cases",
  "payment_verification_records",
  "permissions",
  "platform_config_revisions",
  "platform_maintenance_state",
  "platform_settings",
  "post_drafts",
  "portfolio_collections",
  "portfolio_item_engagements",
  "portfolio_item_media",
  "portfolio_items",
  "post_media",
  "post_revisions",
  "posts",
  "privacy_settings",
  "profile_guestbook_entries",
  "profile_layout_assets",
  "profile_layout_drafts",
  "profile_layout_imports",
  "profile_layout_revisions",
  "profile_layouts",
  "profile_page_translations",
  "profile_revisions",
  "profile_sections",
  "profile_social_handles",
  "profiles",
  "progression_admin_actions",
  "progression_events",
  "progression_fraud_signals",
  "progression_level_configs",
  "progression_rank_configs",
  "realtime_outbox_events",
  "reserved_usernames",
  "role_assignment_history",
  "role_permissions",
  "roles",
  "sandbox_render_bundles",
  "saved_blogs",
  "saved_posts",
  "security_events",
  "security_revocations",
  "seo_page_overrides",
  "seo_site_settings",
  "sessions",
  "staff_invites",
  "supporter_leaderboard_entries",
  "supporter_leaderboard_snapshots",
  "supporter_milestone_configs",
  "supporter_recognition_profiles",
  "theme_admin_actions",
  "user_achievement_progress",
  "user_achievements",
  "user_age_state",
  "user_appearance_preferences",
  "user_blocks",
  "user_blog_preferences",
  "user_emails",
  "user_favorite_assets",
  "user_featured_achievements",
  "user_progression_state",
  "user_roles",
  "users",
  "xp_event_rules",
  "xp_ledger",
  "xp_rule_versions",
] as const;

/**
 * Read and strictly validate TEST_DATABASE_URL (no DATABASE_URL fallback).
 */
export function requireDisposableTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.TEST_DATABASE_URL;
  assertDisposableTestDatabaseUrl(url, env);
  return url!;
}

/**
 * Create a migrated test DB handle after validating URL, environment, and live connected identity
 * (including non-superuser verification BEFORE applying test migrations).
 */
export async function createMigratedTestDb(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DbHandle> {
  const target = assertDisposableTestDatabaseUrl(connectionString, env);

  // Verify live PostgreSQL identity + non-superuser role on the pinned migration client BEFORE DDL.
  await applyMigrations(connectionString, {
    verifyIdentity: {
      expectedDatabase: target.database,
      allowedRolePattern: DISPOSABLE_TEST_ROLE_RE,
      allowSuperuser: false,
    },
  });

  const handle = createDb({
    connectionString,
    applicationName: "retro-social-test",
    max: 5,
  });

  try {
    await verifyConnectedDatabaseIdentity(handle.pool, target.database, DISPOSABLE_TEST_ROLE_RE, {
      allowSuperuser: false,
    });
    return handle;
  } catch (err) {
    await handle.close();
    throw err;
  }
}

/**
 * Truncate only explicitly owned `@retro-social/db` application tables.
 * Pins a single PostgreSQL client across live identity verification AND `TRUNCATE TABLE`
 * so verification and destructive execution always run on the exact same session.
 */
export async function truncateAllAppTables(
  handle: DbHandle,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const expectedTarget = assertDisposableTestDatabaseUrl(env.TEST_DATABASE_URL, env);

  const client = await handle.pool.connect();
  try {
    await verifyConnectedDatabaseIdentity(
      client,
      expectedTarget.database,
      DISPOSABLE_TEST_ROLE_RE,
      { allowSuperuser: false },
    );

    const quoted = OWNED_APP_TABLES.map((t) => `"app"."${t}"`).join(", ");
    await client.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY`);
  } finally {
    client.release();
  }
}
