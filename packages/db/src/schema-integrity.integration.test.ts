import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { applyMigrations, MIGRATIONS_FOLDER } from "./migrate.js";
import { resetTestDatabase } from "./reset-test-db.js";
import { requireDisposableTestDatabaseUrl } from "./test-utils.js";
import { buildPostgresPoolConfig } from "./tls.js";

const { Pool } = pg;

interface CatalogueSnapshot {
  tables: Array<{
    table: string;
    owner: string;
    relacl: string | null;
    rlsEnabled: boolean;
    rlsForced: boolean;
  }>;
  columns: Array<{
    table: string;
    attnum: number;
    column: string;
    dataType: string;
    notNull: boolean;
    defaultExpr: string | null;
    attacl: string | null;
  }>;
  constraints: Array<{
    table: string;
    name: string;
    type: string;
    definition: string;
  }>;
  indexes: Array<{
    table: string;
    name: string;
    definition: string;
  }>;
  sequences: Array<{
    name: string;
    owner: string;
    ownedByTable: string | null;
    ownedByColumn: string | null;
  }>;
  triggers: Array<{
    table: string;
    name: string;
    definition: string;
  }>;
  functions: Array<{
    name: string;
    arguments: string;
    returnType: string;
  }>;
  policies: Array<{
    table: string;
    name: string;
    cmd: string;
    qual: string | null;
    withCheck: string | null;
  }>;
  migrations: Array<{
    hash: string;
    created_at: string;
  }>;
}

/**
 * Normalize ONLY intentional schema relocation strings (`public.` / `"public".` vs `app.` / `"app".`)
 * while preserving every table, column, type, default, constraint, predicate, owner, ACL, and RLS flag.
 */
function normalizeSchemaRef(sqlText: string, schemaName: string): string {
  const escaped = schemaName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return sqlText
    .replace(new RegExp(`"${escaped}"\\.`, "g"), "<SCHEMA>.")
    .replace(new RegExp(`\\b${escaped}\\.`, "g"), "<SCHEMA>.");
}

async function captureCatalogueSnapshot(
  pool: pg.Pool,
  schemaName: "public" | "app",
): Promise<CatalogueSnapshot> {
  const client = await pool.connect();
  try {
    // Empty search_path forces PostgreSQL's pg_get_constraintdef / pg_get_indexdef / pg_get_expr
    // to schema-qualify EVERY relation reference unambiguously in both `public` and `app`.
    await client.query(`SET search_path = ''`);

    // 1. Tables, ownership, table ACLs, and RLS flags
    const tablesRes = await client.query<{
      table_name: string;
      owner: string;
      relacl: string | null;
      rls_enabled: boolean;
      rls_forced: boolean;
    }>(
      `SELECT
       c.relname AS table_name,
       pg_catalog.pg_get_userbyid(c.relowner) AS owner,
       c.relacl::text AS relacl,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced
     FROM pg_catalog.pg_class c
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND c.relkind = 'r'
     ORDER BY c.relname`,
      [schemaName],
    );

    // 2. Columns, ordinal positions, formatted types, nullability, defaults, and column ACLs
    const columnsRes = await client.query<{
      table_name: string;
      attnum: number;
      column_name: string;
      data_type: string;
      not_null: boolean;
      default_expr: string | null;
      attacl: string | null;
    }>(
      `SELECT
       c.relname AS table_name,
       a.attnum::int AS attnum,
       a.attname AS column_name,
       pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
       a.attnotnull AS not_null,
       pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS default_expr,
       a.attacl::text AS attacl
     FROM pg_catalog.pg_attribute a
     JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
     WHERE n.nspname = $1 AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY c.relname, a.attnum`,
      [schemaName],
    );

    // 3. Primary keys, foreign keys, unique constraints, and CHECK constraints
    const constraintsRes = await client.query<{
      table_name: string;
      conname: string;
      contype: string;
      definition: string;
    }>(
      `SELECT
       c.relname AS table_name,
       con.conname,
       con.contype::text AS contype,
       pg_catalog.pg_get_constraintdef(con.oid, true) AS definition
     FROM pg_catalog.pg_constraint con
     JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND c.relkind = 'r'
     ORDER BY c.relname, con.contype, con.conname`,
      [schemaName],
    );

    // 4. Indexes & partial index predicates
    const indexesRes = await client.query<{
      table_name: string;
      index_name: string;
      definition: string;
    }>(
      `SELECT
       t.relname AS table_name,
       i.relname AS index_name,
       pg_catalog.pg_get_indexdef(i.oid) AS definition
     FROM pg_catalog.pg_index ix
     JOIN pg_catalog.pg_class t ON t.oid = ix.indrelid
     JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = $1 AND t.relkind = 'r'
     ORDER BY t.relname, i.relname`,
      [schemaName],
    );

    // 5. Sequences and ownership
    const sequencesRes = await client.query<{
      seq_name: string;
      owner: string;
      owned_by_table: string | null;
      owned_by_column: string | null;
    }>(
      `SELECT
       s.relname AS seq_name,
       pg_catalog.pg_get_userbyid(s.relowner) AS owner,
       t.relname AS owned_by_table,
       a.attname AS owned_by_column
     FROM pg_catalog.pg_class s
     JOIN pg_catalog.pg_namespace n ON n.oid = s.relnamespace
     LEFT JOIN pg_catalog.pg_depend d ON d.objid = s.oid AND d.deptype = 'a'
     LEFT JOIN pg_catalog.pg_class t ON t.oid = d.refobjid
     LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
     WHERE n.nspname = $1 AND s.relkind = 'S'
     ORDER BY s.relname`,
      [schemaName],
    );

    // 6. Non-internal triggers on tables in schema
    const triggersRes = await client.query<{
      table_name: string;
      tgname: string;
      definition: string;
    }>(
      `SELECT
       c.relname AS table_name,
       tg.tgname,
       pg_catalog.pg_get_triggerdef(tg.oid, true) AS definition
     FROM pg_catalog.pg_trigger tg
     JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND NOT tg.tgisinternal
     ORDER BY c.relname, tg.tgname`,
      [schemaName],
    );

    // 7. Functions in schema
    const functionsRes = await client.query<{
      proname: string;
      args: string;
      ret: string;
    }>(
      `SELECT
       p.proname,
       pg_catalog.pg_get_function_identity_arguments(p.oid) AS args,
       pg_catalog.pg_get_function_result(p.oid) AS ret
     FROM pg_catalog.pg_proc p
     JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = $1
     ORDER BY p.proname, args`,
      [schemaName],
    );

    // 8. RLS policies on tables in schema
    const policiesRes = await client.query<{
      table_name: string;
      polname: string;
      polcmd: string;
      qual: string | null;
      with_check: string | null;
    }>(
      `SELECT
       c.relname AS table_name,
       pol.polname,
       pol.polcmd::text AS polcmd,
       pg_catalog.pg_get_expr(pol.polqual, pol.polrelid) AS qual,
       pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid) AS with_check
     FROM pg_catalog.pg_policy pol
     JOIN pg_catalog.pg_class c ON c.oid = pol.polrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1
     ORDER BY c.relname, pol.polname`,
      [schemaName],
    );

    // 9. Migration history
    const migrationsRes = await client.query<{ hash: string; created_at: string }>(
      `SELECT hash, created_at::text AS created_at FROM drizzle.__drizzle_migrations ORDER BY id ASC`,
    );

    return {
      tables: tablesRes.rows.map((r) => ({
        table: r.table_name,
        owner: r.owner,
        relacl: r.relacl,
        rlsEnabled: r.rls_enabled,
        rlsForced: r.rls_forced,
      })),
      columns: columnsRes.rows.map((r) => ({
        table: r.table_name,
        attnum: r.attnum,
        column: r.column_name,
        dataType: r.data_type,
        notNull: r.not_null,
        defaultExpr: r.default_expr ? normalizeSchemaRef(r.default_expr, schemaName) : null,
        attacl: r.attacl,
      })),
      constraints: constraintsRes.rows.map((r) => ({
        table: r.table_name,
        name: r.conname,
        type: r.contype,
        definition: normalizeSchemaRef(r.definition, schemaName),
      })),
      indexes: indexesRes.rows.map((r) => ({
        table: r.table_name,
        name: r.index_name,
        definition: normalizeSchemaRef(r.definition, schemaName),
      })),
      sequences: sequencesRes.rows.map((r) => ({
        name: r.seq_name,
        owner: r.owner,
        ownedByTable: r.owned_by_table,
        ownedByColumn: r.owned_by_column,
      })),
      triggers: triggersRes.rows.map((r) => ({
        table: r.table_name,
        name: r.tgname,
        definition: normalizeSchemaRef(r.definition, schemaName),
      })),
      functions: functionsRes.rows.map((r) => ({
        name: r.proname,
        arguments: r.args,
        returnType: r.ret,
      })),
      policies: policiesRes.rows.map((r) => ({
        table: r.table_name,
        name: r.polname,
        cmd: r.polcmd,
        qual: r.qual ? normalizeSchemaRef(r.qual, schemaName) : null,
        withCheck: r.with_check ? normalizeSchemaRef(r.with_check, schemaName) : null,
      })),
      migrations: migrationsRes.rows,
    };
  } finally {
    client.release();
  }
}

describe("Phase 1B-S Stage A Rev 1: comprehensive pg_catalog integrity diff (0002 public vs. 0003 app)", () => {
  const testUrl = requireDisposableTestDatabaseUrl();

  afterAll(async () => {
    await resetTestDatabase(testUrl);
  });

  it("preserves every table, column, type, default, constraint, index, predicate, sequence, function, trigger, owner, ACL, and RLS setting identically across 0002 -> 0003", async () => {
    const tmp0002Dir = mkdtempSync(path.join(os.tmpdir(), "retro-catalog-0002-"));
    const pool = new Pool(
      buildPostgresPoolConfig(testUrl, { max: 1, applicationName: "retro-catalog-diff" }),
    );

    try {
      // 1. Clean slate
      await pool.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await pool.query(`DROP SCHEMA IF EXISTS app CASCADE`);
      await pool.query(`DROP SCHEMA IF EXISTS public CASCADE`);
      await pool.query(`CREATE SCHEMA public`);
      await pool.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);

      // 2. Build temp folder containing ONLY migrations 0000, 0001, 0002
      mkdirSync(path.join(tmp0002Dir, "meta"), { recursive: true });
      for (const file of [
        "0000_famous_mongoose.sql",
        "0001_phase1b_rev1_hardening.sql",
        "0002_phase1b_rev2_hardening.sql",
      ]) {
        cpSync(path.join(MIGRATIONS_FOLDER, file), path.join(tmp0002Dir, file));
      }
      const journal = JSON.parse(
        readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8"),
      ) as { entries: unknown[] };
      journal.entries = journal.entries.slice(0, 3);
      writeFileSync(
        path.join(tmp0002Dir, "meta", "_journal.json"),
        JSON.stringify(journal, null, 2),
      );

      // 3. Apply 0000 -> 0002 and capture complete `public` pg_catalog snapshot
      await applyMigrations(testUrl, { migrationsFolder: tmp0002Dir });
      const before0002 = await captureCatalogueSnapshot(pool, "public");

      expect(before0002.tables).toHaveLength(26);
      expect(before0002.migrations).toHaveLength(3);
      expect(before0002.constraints.length).toBeGreaterThan(80);
      expect(before0002.indexes.length).toBeGreaterThan(50);

      // 4. Upgrade forward with committed 0003_phase1bs_app_schema.sql (0000..0003) and capture `app` snapshot
      const tmp0003Dir = mkdtempSync(path.join(os.tmpdir(), "retro-0003-only-"));
      try {
        mkdirSync(path.join(tmp0003Dir, "meta"), { recursive: true });
        for (const file of [
          "0000_famous_mongoose.sql",
          "0001_phase1b_rev1_hardening.sql",
          "0002_phase1b_rev2_hardening.sql",
          "0003_phase1bs_app_schema.sql",
        ]) {
          cpSync(path.join(MIGRATIONS_FOLDER, file), path.join(tmp0003Dir, file));
        }
        const journal0003 = JSON.parse(
          readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8"),
        ) as { entries: unknown[] };
        journal0003.entries = journal0003.entries.slice(0, 4);
        writeFileSync(
          path.join(tmp0003Dir, "meta", "_journal.json"),
          JSON.stringify(journal0003, null, 2),
        );

        await applyMigrations(testUrl, { migrationsFolder: tmp0003Dir });
      } finally {
        rmSync(tmp0003Dir, { recursive: true, force: true });
      }
      const after0003 = await captureCatalogueSnapshot(pool, "app");
      const leftoverPublic = await captureCatalogueSnapshot(pool, "public");

      // Zero Project Space tables, indexes, constraints, or sequences remain in `public`
      expect(leftoverPublic.tables).toHaveLength(0);
      expect(leftoverPublic.indexes).toHaveLength(0);
      expect(leftoverPublic.constraints).toHaveLength(0);
      expect(leftoverPublic.sequences).toHaveLength(0);

      // Deep equality across ALL normalized catalogue dimensions
      expect(after0003.tables).toEqual(before0002.tables);
      expect(after0003.columns).toEqual(before0002.columns);
      expect(after0003.constraints).toEqual(before0002.constraints);
      expect(after0003.indexes).toEqual(before0002.indexes);
      expect(after0003.sequences).toEqual(before0002.sequences);
      expect(after0003.triggers).toEqual(before0002.triggers);
      expect(after0003.functions).toEqual(before0002.functions);
      expect(after0003.policies).toEqual(before0002.policies);

      // Verify specific critical composite FK & partial unique indexes survived verbatim
      const compositeFk = after0003.constraints.find(
        (c) => c.name === "user_age_state_verified_assurance_fk",
      );
      expect(compositeFk).toBeDefined();
      expect(compositeFk?.definition).toContain("REFERENCES <SCHEMA>.age_assurance_records");

      const partialIdx = after0003.indexes.find(
        (i) => i.name === "user_emails_one_primary_per_user_uidx",
      );
      expect(partialIdx).toBeDefined();
      expect(partialIdx?.definition).toContain("WHERE (is_primary = true)");

      // Migration history preserved first 3 hashes identically and appended 0003 as #4
      expect(after0003.migrations).toHaveLength(4);
      expect(after0003.migrations.slice(0, 3)).toEqual(before0002.migrations);

      // 5. Upgrade forward from approved foundation 0003 -> 0004..0015 (Phase 1C + 1D + 1E + 1G + 2 + 3 + 4 + 5 + 6)
      await applyMigrations(testUrl);
      const afterLatest = await captureCatalogueSnapshot(pool, "app");
      expect(afterLatest.migrations).toHaveLength(30);
      expect(afterLatest.migrations.slice(0, 4)).toEqual(after0003.migrations);
      expect(afterLatest.tables.map((t) => t.table)).toEqual(
        [
          ...after0003.tables.map((t) => t.table),
          "account_abuse_signals",
          "account_appeals",
          "account_enforcements",
          "achievement_artwork_assets",
          "achievement_definitions",
          "asset_collection_items",
          "asset_collections",
          "asset_versions",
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
          "bulletin_media",
          "bulletin_reads",
          "bulletin_revisions",
          "bulletins",
          "community_layout_applications",
          "community_layout_favorites",
          "community_layout_revisions",
          "community_layouts",
          "content_comment_revisions",
          "content_comments",
          "content_hashtags",
          "content_reactions",
          "creative_categories",
          "evidence_access_history",
          "favorites",
          "featured_friends",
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
          "hashtags",
          "investigation_access_grants",
          "media_derivatives",
          "media_objects",
          "mfa_challenges",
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
          "notification_preferences",
          "notifications",
          "post_drafts",
          "post_media",
          "post_revisions",
          "posts",
          "profile_layout_assets",
          "profile_layout_drafts",
          "profile_layout_imports",
          "profile_layout_revisions",
          "profile_layouts",
          "profile_revisions",
          "profile_sections",
          "profile_social_handles",
          "profiles",
          "sandbox_render_bundles",
          "saved_blogs",
          "saved_posts",
          "security_revocations",
          "user_blocks",
          "user_blog_preferences",
          "user_favorite_assets",
          "communities",
          "community_activity_events",
          "community_announcements",
          "community_categories",
          "community_config",
          "community_invitations",
          "community_join_requests",
          "community_members",
          "community_moderation_actions",
          "community_revisions",
          "conversation_participants",
          "conversations",
          "group_chat_invitations",
          "message_attachments",
          "message_bodies",
          "message_drafts",
          "message_participant_visibility",
          "message_search_tokens",
          "messages",
          "messaging_admin_actions",
          "messaging_config",
          "realtime_outbox_events",
          "feature_unlock_rules",
          "leaderboard_definitions",
          "leaderboard_snapshot_entries",
          "leaderboard_snapshots",
          "progression_admin_actions",
          "progression_events",
          "progression_fraud_signals",
          "progression_level_configs",
          "progression_rank_configs",
          "user_achievement_progress",
          "user_achievements",
          "user_featured_achievements",
          "user_progression_state",
          "xp_event_rules",
          "xp_ledger",
          "xp_rule_versions",
          "global_theme_assets",
          "global_theme_versions",
          "global_themes",
          "theme_admin_actions",
          "user_appearance_preferences",
          "portfolio_collections",
          "portfolio_item_engagements",
          "portfolio_item_media",
          "portfolio_items",
          "profile_guestbook_entries",
          "profile_page_translations",
          // Phase 10: Payments, Lifetime Pro, Watch-Only Crypto, Supporter Ecosystem & Financial Admin (29 tables)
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
          "payment_provider_observations",
          "payment_reconciliation_runs",
          "crypto_destination_activations",
          "crypto_blockchain_observations",
          "crypto_transaction_allocations",
          "payment_verification_records",
          "financial_ledger_accounts",
          "financial_ledger_transactions",
          "financial_ledger_postings",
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
          "financial_audit_events",
          // Phase 11: Administrative Expansion (12 tables)
          "analytics_daily_snapshots",
          "critical_incident_links",
          "critical_incident_timeline_events",
          "critical_incidents",
          "filter_detection_daily_stats",
          "filter_false_positive_reviews",
          "notification_channel_configs",
          "notification_templates",
          "official_creator_designations",
          "platform_config_revisions",
          "seo_page_overrides",
          "seo_site_settings",
          // Phase 12: Operational hardening (3 tables)
          "ops_alert_rules",
          "ops_structured_events",
          "platform_maintenance_state",
          // Phase 13: Launch invites + age-assurance sessions (3 tables)
          "age_assurance_sessions",
          "launch_invite_redemptions",
          "launch_invites",
          // Phase 13 Resend webhook completion (2 tables)
          "email_suppressions",
          "email_webhook_events",
        ].sort(),
      );

      const newSessionConstraints = afterLatest.constraints.map((c) => c.name);
      expect(newSessionConstraints).toContain("sessions_scope_chk");
      expect(newSessionConstraints).toContain("sessions_reauth_chk");
      expect(newSessionConstraints).toContain("sessions_device_summary_chk");
      expect(newSessionConstraints).toContain("sessions_country_approx_chk");
      expect(newSessionConstraints).toContain("sessions_privilege_tier_chk");
      expect(newSessionConstraints).toContain("sessions_staff_requires_mfa_chk");
      expect(newSessionConstraints).toContain("mfa_factors_totp_step_chk");
      expect(newSessionConstraints).toContain("mfa_challenges_purpose_chk");
      expect(newSessionConstraints).toContain("investigation_grants_scope_chk");

      const purposeChk = afterLatest.constraints.find(
        (c) => c.name === "account_tokens_purpose_chk",
      );
      expect(purposeChk?.definition).toContain("email_change_verification");

      const emailBindingChk = afterLatest.constraints.find(
        (c) => c.name === "account_tokens_email_binding_chk",
      );
      expect(emailBindingChk?.definition).toContain("email_change_verification");

      const newSessionIdx = afterLatest.indexes.find(
        (i) => i.name === "sessions_user_active_created_idx",
      );
      expect(newSessionIdx).toBeDefined();
      expect(newSessionIdx?.definition).toContain("WHERE (revoked_at IS NULL)");
    } finally {
      await pool.end();
      rmSync(tmp0002Dir, { recursive: true, force: true });
    }
  });
});
