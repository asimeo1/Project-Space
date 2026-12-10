import type { ServerConfig } from "@retro-social/config";
import type { DbHandle } from "@retro-social/db/client";
import {
  assessBlogQuality,
  DEFAULT_BLOG_QUALITY_CONFIG,
  SyntheticLocalBlogQualityProvider,
  UnconfiguredBlogQualityProvider,
  type BlogQualityConfigSnapshot,
} from "@retro-social/moderation";

/**
 * 1. Blog Quality Engine Re-Evaluation Worker.
 * Picks up safety-approved blogs stuck in `pending` or `quality_unavailable_pending`
 * (e.g., after an AI provider outage recovers) and runs full 2-stage quality assessment
 * including exact/SimHash duplicate, burst-limit, and hashtag checks (H-8, M-12).
 */
export class BlogQualityWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
  ) {}

  async processBatch(now: Date = new Date()): Promise<{ evaluated: number; unavailable: number }> {
    const appEnv: string = this.config.public.appEnv;
    const provider =
      this.config.moderation.blogQualityProviderMode === "synthetic_local_adapter" &&
      (appEnv === "local" || appEnv === "test")
        ? new SyntheticLocalBlogQualityProvider()
        : new UnconfiguredBlogQualityProvider();

    const cfgRes = await this.dbHandle.pool.query<{
      version: number;
      weight_substance: number;
      weight_coherence: number;
      weight_originality: number;
      weight_category_relevance: number;
      weight_title_consistency: number;
      weight_reader_value: number;
      weight_spam_free: number;
      discoverable_min_score: number;
      limited_min_score: number;
      review_confidence_min: number;
      burst_limit_per_hour: number;
    }>(`SELECT * FROM app.blog_quality_configs WHERE is_active = true LIMIT 1`);
    const cfgRow = cfgRes.rows[0];
    const qualityConfig: BlogQualityConfigSnapshot = cfgRow
      ? {
          version: cfgRow.version,
          weightSubstance: cfgRow.weight_substance,
          weightCoherence: cfgRow.weight_coherence,
          weightOriginality: cfgRow.weight_originality,
          weightCategoryRelevance: cfgRow.weight_category_relevance,
          weightTitleConsistency: cfgRow.weight_title_consistency,
          weightReaderValue: cfgRow.weight_reader_value,
          weightSpamFree: cfgRow.weight_spam_free,
          discoverableMinScore: cfgRow.discoverable_min_score,
          limitedMinScore: cfgRow.limited_min_score,
          reviewConfidenceMin: cfgRow.review_confidence_min,
          burstLimitPerHour: cfgRow.burst_limit_per_hour,
        }
      : DEFAULT_BLOG_QUALITY_CONFIG;

    const candidates = await this.dbHandle.pool.query<{
      id: string;
      author_user_id: string;
      published_revision_id: string | null;
      title: string;
      plain_text: string;
      content_sha256: string;
      simhash64: string;
      is_official: boolean;
      category_slug: string;
      category_name: string;
      quality_profile_key: string;
      hashtags_json: string[] | null;
    }>(
      `SELECT b.id, b.author_user_id, b.published_revision_id, b.title, b.plain_text,
              b.content_sha256, b.simhash64, b.is_official,
              bc.slug AS category_slug, bc.name AS category_name, bc.quality_profile_key,
              br.hashtags_json
       FROM app.blogs b
       INNER JOIN app.blog_categories bc ON bc.id = b.category_id
       LEFT JOIN app.blog_revisions br ON br.id = b.published_revision_id
       WHERE b.status = 'published'
         AND b.quality_state IN ('pending', 'quality_unavailable_pending')
         AND b.published_revision_id IS NOT NULL
       ORDER BY b.created_at ASC
       LIMIT 25`,
    );

    let evaluated = 0;
    let unavailable = 0;
    const oneHourAgoIso = new Date(now.getTime() - 3_600_000).toISOString();

    for (const row of candidates.rows) {
      if (!row.published_revision_id) continue;
      const words = row.plain_text.match(/[\p{L}\p{N}]+/gu) ?? [];
      const extractedLinkCount = (row.plain_text.match(/https?:\/\//gi) ?? []).length;

      // H-8: Populate duplicate SHA-256, SimHash, recent burst count & hashtags for full deterministic parity
      const priorRes = await this.dbHandle.pool.query<{
        content_sha256: string;
        simhash64: string;
      }>(
        `SELECT content_sha256, simhash64
         FROM app.blogs
         WHERE id <> $1::uuid
           AND status = 'published'
         ORDER BY created_at DESC
         LIMIT 200`,
        [row.id],
      );
      const burstRes = await this.dbHandle.pool.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt
         FROM app.blogs
         WHERE author_user_id = $1::uuid
           AND id <> $2::uuid
           AND created_at >= $3::timestamptz`,
        [row.author_user_id, row.id, oneHourAgoIso],
      );

      const existingSha256Set = new Set(priorRes.rows.map((p) => p.content_sha256).filter(Boolean));
      const existingSimhashes = priorRes.rows.map((p) => p.simhash64).filter(Boolean);
      const recentAuthorSubmissionsLastHour = Number(burstRes.rows[0]?.cnt ?? 0);

      const result = await assessBlogQuality(
        {
          title: row.title,
          plainText: row.plain_text,
          categorySlug: row.category_slug,
          categoryName: row.category_name,
          qualityProfileKey: (row.is_official ? "announcement" : row.quality_profile_key) as
            | "creative_short_form"
            | "personal_journal"
            | "technical_guide"
            | "discussion"
            | "lifestyle"
            | "announcement",
          hashtags: Array.isArray(row.hashtags_json) ? row.hashtags_json : [],
          extractedLinkCount,
          wordCount: words.length,
          contentSha256: row.content_sha256,
          simhash64: row.simhash64,
          existingSha256Set,
          existingSimhashes,
          recentAuthorSubmissionsLastHour,
          config: qualityConfig,
        },
        provider,
      );

      await this.dbHandle.pool.query(
        `INSERT INTO app.blog_quality_assessments (
           blog_id, blog_revision_id, config_version, provider_name, provider_version,
           category_profile, deterministic_flags_json, scores_json, weighted_score,
           confidence, recommended_outcome, final_outcome, reason_codes_json,
           prompt_injection_suspected, provider_unavailable, created_at
         ) VALUES (
           $1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12, $13::jsonb, $14, $15, $16::timestamptz
         )
         ON CONFLICT (blog_revision_id, config_version) DO UPDATE SET
           provider_name = EXCLUDED.provider_name,
           provider_version = EXCLUDED.provider_version,
           deterministic_flags_json = EXCLUDED.deterministic_flags_json,
           scores_json = EXCLUDED.scores_json,
           weighted_score = EXCLUDED.weighted_score,
           confidence = EXCLUDED.confidence,
           recommended_outcome = EXCLUDED.recommended_outcome,
           final_outcome = EXCLUDED.final_outcome,
           reason_codes_json = EXCLUDED.reason_codes_json,
           prompt_injection_suspected = EXCLUDED.prompt_injection_suspected,
           provider_unavailable = EXCLUDED.provider_unavailable`,
        [
          row.id,
          row.published_revision_id,
          result.configVersion,
          result.providerName,
          result.modelVersion,
          row.is_official ? "announcement" : row.quality_profile_key,
          JSON.stringify(result.deterministicFlags),
          JSON.stringify(result.dimensionScores ?? {}),
          result.qualityScore ?? 0,
          result.confidence ?? 0,
          result.qualityState,
          result.qualityState,
          JSON.stringify([...result.deterministicFlags, ...result.aiFlags]),
          result.aiFlags.includes("prompt_injection_attempt"),
          result.providerUnavailable,
          now.toISOString(),
        ],
      );

      // H-8: Guard against concurrent edit, deletion, or staff quarantine/removal
      const updateRes = await this.dbHandle.pool.query(
        `UPDATE app.blogs
         SET quality_state = $2,
             quality_score = COALESCE($3, quality_score),
             status = CASE WHEN $2 = 'rejected_spam' THEN 'rejected' ELSE status END,
             updated_at = $4::timestamptz
         WHERE id = $1::uuid
           AND status = 'published'
           AND published_revision_id = $5::uuid`,
        [
          row.id,
          result.qualityState,
          result.qualityScore,
          now.toISOString(),
          row.published_revision_id,
        ],
      );

      if ((updateRes.rowCount ?? 0) > 0 && result.qualityState === "rejected_spam") {
        await this.dbHandle.pool.query(
          `DELETE FROM app.content_hashtags WHERE target_type = 'blog_entry' AND target_id = $1::uuid`,
          [row.id],
        );
        await this.dbHandle.pool.query(
          `DELETE FROM app.blog_featured_entries WHERE blog_id = $1::uuid`,
          [row.id],
        );
        await this.dbHandle.pool.query(
          `DELETE FROM app.blog_ranking_snapshots WHERE blog_id = $1::uuid`,
          [row.id],
        );
        await this.dbHandle.pool.query(
          `DELETE FROM app.notifications WHERE target_type = 'blog_entry' AND target_id = $1::uuid`,
          [row.id],
        );
      }

      if (result.providerUnavailable) {
        unavailable++;
      } else {
        evaluated++;
      }
    }

    return { evaluated, unavailable };
  }
}

/**
 * 2. Scheduled Blog Publication Worker (C-9 hardened).
 * Locks each due row `FOR UPDATE SKIP LOCKED` inside a transaction and re-verifies:
 * - Current account status & active enforcements (reconciling expired mutes)
 * - `blogs.official.publish` RBAC permission if `is_official = true`
 * - Latest revision Universal Moderation status (cancelling rejected/quarantined schedules)
 * - Cover & inline media approval (`media_objects` + `moderation_items`)
 * - Syncs `blog_media`, `content_hashtags` (with public eligibility), and eligible subscriber notifications.
 */
export class ScheduledPublicationWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly qualityWorker: BlogQualityWorker,
  ) {}

  async processBatch(now: Date = new Date()): Promise<{ published: number; blocked: number }> {
    const nowIso = now.toISOString();
    const idRes = await this.dbHandle.pool.query<{ id: string }>(
      `SELECT id FROM app.blogs
       WHERE status = 'scheduled'
         AND schedule_status = 'scheduled'
         AND scheduled_publish_at <= $1::timestamptz
       ORDER BY scheduled_publish_at ASC
       LIMIT 25`,
      [nowIso],
    );

    let published = 0;
    let blocked = 0;

    for (const { id: blogId } of idRes.rows) {
      const client = await this.dbHandle.pool.connect();
      try {
        await client.query("BEGIN");
        const lockedRes = await client.query<{
          id: string;
          slug: string;
          author_user_id: string;
          is_official: boolean;
          status: string;
          schedule_status: string;
          account_status: string;
          rev_id: string;
          revision_number: number;
          title: string;
          category_id: string;
          excerpt: string;
          sanitized_html: string;
          plain_text: string;
          content_sha256: string;
          simhash64: string;
          mood_text: string | null;
          cover_media_id: string | null;
          visibility: string;
          comment_policy: string;
          hashtags_json: string[] | null;
          inline_media_ids_json: string[] | null;
          mod_state: string | null;
        }>(
          `SELECT b.id, b.slug, b.author_user_id, b.is_official, b.status, b.schedule_status, u.account_status,
                  br.id AS rev_id, br.revision_number, br.title, br.category_id, br.excerpt,
                  br.sanitized_html, br.plain_text, br.content_sha256, br.simhash64,
                  br.mood_text, br.cover_media_id, br.visibility, br.comment_policy,
                  br.hashtags_json, br.inline_media_ids_json,
                  mi.lifecycle_state AS mod_state
           FROM app.blogs b
           INNER JOIN app.users u ON u.id = b.author_user_id
           INNER JOIN app.blog_revisions br ON br.blog_id = b.id AND br.revision_number = b.latest_revision_number
           LEFT JOIN app.moderation_items mi ON mi.id = br.moderation_item_id
           WHERE b.id = $1::uuid
             AND b.status = 'scheduled'
             AND b.schedule_status = 'scheduled'
             AND b.scheduled_publish_at <= $2::timestamptz
           FOR UPDATE OF b SKIP LOCKED`,
          [blogId, nowIso],
        );

        const row = lockedRes.rows[0];
        if (!row) {
          await client.query("COMMIT");
          continue;
        }

        // Re-verify active unexpired enforcements (covers temporary/indefinite suspension, termination, emergency, mute)
        const enfRes = await client.query<{ id: string }>(
          `SELECT id FROM app.account_enforcements
           WHERE user_id = $1::uuid
             AND status = 'active'
             AND reversed_at IS NULL
             AND expired_at IS NULL
             AND (ends_at IS NULL OR ends_at > $2::timestamptz)
             AND (
               enforcement_type IN ('temporary_suspension', 'indefinite_suspension', 'account_termination', 'emergency_restriction', 'suspend', 'terminate', 'emergency_lock', 'mute')
               OR COALESCE((capability_restrictions->>'blockBlogsAndForums')::boolean, false) = true
             )
           LIMIT 1`,
          [row.author_user_id, nowIso],
        );

        const accountBlocked =
          (row.account_status !== "active" && row.account_status !== "restricted") ||
          enfRes.rows.length > 0;

        // C-9: Re-verify staff RBAC if scheduled as Official Announcement
        let officialPermOk = true;
        if (row.is_official) {
          const permRes = await client.query<{ permission_key: string }>(
            `SELECT p.key AS permission_key
             FROM app.user_roles ur
             JOIN app.role_permissions rp ON rp.role_id = ur.role_id
             JOIN app.permissions p ON p.id = rp.permission_id
             WHERE ur.user_id = $1::uuid
               AND ur.revoked_at IS NULL
               AND p.key = 'blogs.official.publish'
             LIMIT 1`,
            [row.author_user_id],
          );
          officialPermOk = permRes.rows.length > 0;
        }

        if (accountBlocked || !officialPermOk) {
          await client.query(
            `UPDATE app.blogs
             SET status = 'draft', schedule_status = 'schedule_blocked_enforcement', updated_at = $2::timestamptz
             WHERE id = $1::uuid AND status = 'scheduled'`,
            [row.id, nowIso],
          );
          await client.query("COMMIT");
          blocked++;
          continue;
        }

        if (
          row.mod_state === "rejected" ||
          row.mod_state === "quarantined" ||
          row.mod_state === "removed"
        ) {
          await client.query(
            `UPDATE app.blogs
             SET status = $2, schedule_status = 'cancelled', updated_at = $3::timestamptz
             WHERE id = $1::uuid AND status = 'scheduled'`,
            [row.id, row.mod_state, nowIso],
          );
          await client.query("COMMIT");
          blocked++;
          continue;
        }

        if (row.mod_state !== "approved") {
          await client.query("COMMIT");
          continue;
        }

        // C-9: Re-verify cover & inline media are still approved
        const inlineIds = Array.isArray(row.inline_media_ids_json) ? row.inline_media_ids_json : [];
        const allMedia = Array.from(
          new Set([...(row.cover_media_id ? [row.cover_media_id] : []), ...inlineIds]),
        );
        let mediaOk = true;
        for (const mId of allMedia) {
          const mRes = await client.query<{ upload_state: string; lifecycle_state: string }>(
            `SELECT mo.upload_state, mi.lifecycle_state
             FROM app.media_objects mo
             JOIN app.moderation_items mi ON mi.id = mo.moderation_item_id
             WHERE mo.id = $1::uuid AND mo.owner_user_id = $2::uuid LIMIT 1`,
            [mId, row.author_user_id],
          );
          if (
            !mRes.rows[0] ||
            mRes.rows[0].upload_state !== "approved" ||
            mRes.rows[0].lifecycle_state !== "approved"
          ) {
            mediaOk = false;
            break;
          }
        }
        if (!mediaOk) {
          await client.query(
            `UPDATE app.blogs
             SET status = 'draft', schedule_status = 'schedule_blocked_enforcement', updated_at = $2::timestamptz
             WHERE id = $1::uuid AND status = 'scheduled'`,
            [row.id, nowIso],
          );
          await client.query("COMMIT");
          blocked++;
          continue;
        }

        const words = row.plain_text.match(/[\p{L}\p{N}]+/gu) ?? [];
        const estMinutes = Math.max(1, Math.ceil(words.length / 200));

        await client.query(
          `UPDATE app.blog_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [row.rev_id, nowIso],
        );
        await client.query(
          `UPDATE app.blogs
           SET status = 'published',
               title = $2,
               category_id = $3::uuid,
               excerpt = $4,
               sanitized_html = $5,
               plain_text = $6,
               content_sha256 = $7,
               simhash64 = $8,
               mood_text = $9,
               cover_media_id = $10::uuid,
               visibility = $11,
               comment_policy = $12,
               estimated_read_minutes = $13,
               published_revision_id = $14::uuid,
               published_revision_number = $15,
               schedule_status = 'published',
               published_at = $16::timestamptz,
               quality_state = 'pending',
               updated_at = $16::timestamptz
           WHERE id = $1::uuid AND status = 'scheduled' AND schedule_status = 'scheduled'`,
          [
            row.id,
            row.title,
            row.category_id,
            row.excerpt,
            row.sanitized_html,
            row.plain_text,
            row.content_sha256,
            row.simhash64,
            row.mood_text,
            row.cover_media_id,
            row.visibility,
            row.comment_policy,
            estMinutes,
            row.rev_id,
            row.revision_number,
            nowIso,
          ],
        );

        // Sync blog_media
        await client.query(`DELETE FROM app.blog_media WHERE blog_id = $1::uuid`, [row.id]);
        if (row.cover_media_id) {
          await client.query(
            `INSERT INTO app.blog_media (blog_id, media_object_id, role, created_at)
             VALUES ($1::uuid, $2::uuid, 'cover', $3::timestamptz) ON CONFLICT DO NOTHING`,
            [row.id, row.cover_media_id, nowIso],
          );
        }
        for (const mId of inlineIds) {
          await client.query(
            `INSERT INTO app.blog_media (blog_id, media_object_id, role, created_at)
             VALUES ($1::uuid, $2::uuid, 'inline', $3::timestamptz) ON CONFLICT DO NOTHING`,
            [row.id, mId, nowIso],
          );
        }

        // Sync hashtags with public eligibility
        const ageRes = await client.query<{ age_band: string }>(
          `SELECT age_band FROM app.user_age_state WHERE user_id = $1::uuid LIMIT 1`,
          [row.author_user_id],
        );
        const authorIsAdult = ageRes.rows[0]?.age_band === "adult";
        const isPublicEligible = row.visibility === "public" && authorIsAdult;
        await client.query(
          `DELETE FROM app.content_hashtags WHERE target_type = 'blog_entry' AND target_id = $1::uuid`,
          [row.id],
        );
        const tags = Array.isArray(row.hashtags_json) ? row.hashtags_json : [];
        for (const tag of Array.from(new Set(tags.map((t) => t.toLowerCase()).filter(Boolean)))) {
          const tRes = await client.query<{ id: string; status: string }>(
            `INSERT INTO app.hashtags (normalized_tag, display_tag, status, created_at, updated_at)
             VALUES ($1, $1, 'active', $2::timestamptz, $2::timestamptz)
             ON CONFLICT (normalized_tag) DO UPDATE SET updated_at = EXCLUDED.updated_at
             RETURNING id, status`,
            [tag, nowIso],
          );
          if (!tRes.rows[0] || tRes.rows[0].status === "blocked") continue;
          await client.query(
            `INSERT INTO app.content_hashtags (hashtag_id, target_type, target_id, is_public_eligible, created_at)
             VALUES ($1::uuid, 'blog_entry', $2::uuid, $3, $4::timestamptz) ON CONFLICT DO NOTHING`,
            [tRes.rows[0].id, row.id, isPublicEligible, nowIso],
          );
        }

        // Emit eligible subscriber notifications
        if (row.visibility !== "private") {
          const requiresFriendship = row.visibility === "friends_only" || !authorIsAdult;
          const subsRes = requiresFriendship
            ? await client.query<{ subscriber_user_id: string }>(
                `SELECT bs.subscriber_user_id
                 FROM app.blog_subscriptions bs
                 JOIN app.friendships f
                   ON f.user_low_id = LEAST(bs.subscriber_user_id, bs.author_user_id)
                  AND f.user_high_id = GREATEST(bs.subscriber_user_id, bs.author_user_id)
                 WHERE bs.author_user_id = $1::uuid LIMIT 250`,
                [row.author_user_id],
              )
            : await client.query<{ subscriber_user_id: string }>(
                `SELECT subscriber_user_id FROM app.blog_subscriptions
                 WHERE author_user_id = $1::uuid LIMIT 250`,
                [row.author_user_id],
              );
          const summary = requiresFriendship
            ? "New blog entry from a friend you subscribe to"
            : `New blog entry: ${row.title.slice(0, 80)}`;
          for (const sub of subsRes.rows) {
            if (sub.subscriber_user_id === row.author_user_id) continue;
            await client.query(
              `INSERT INTO app.notifications (
                 recipient_user_id, actor_user_id, event_type, target_type, target_id,
                 group_key, safe_summary, metadata_json, read_at, created_at, updated_at
               ) VALUES (
                 $1::uuid, $2::uuid, 'blog_subscription', 'blog_entry', $3::uuid,
                 $4, $5, $6::jsonb, NULL, $7::timestamptz, $7::timestamptz
               ) ON CONFLICT (recipient_user_id, group_key) DO NOTHING`,
              [
                sub.subscriber_user_id,
                row.author_user_id,
                row.id,
                `blog_sub:${row.id}`,
                summary,
                JSON.stringify({ linkPath: `/blog/${row.slug}`, count: 1 }),
                nowIso,
              ],
            );
          }
        }

        await client.query("COMMIT");
        published++;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    }

    if (published > 0) {
      await this.qualityWorker.processBatch(now);
    }

    return { published, blocked };
  }
}

/**
 * 3. Blog Ranking Snapshot Worker (H-12 hardened).
 * Computes deterministic 6-signal weighted ranking scores strictly for `approved_discoverable`
 * public blogs by active adult-verified authors, discounting fraud-flagged kudos and self-saves,
 * and swapping snapshots atomically inside a transaction.
 */
export class BlogRankingWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async processBatch(now: Date = new Date()): Promise<{ snapshotsUpdated: number }> {
    const cfgRes = await this.dbHandle.pool.query<{
      version: number;
      weight_quality: number;
      weight_engagement: number;
      weight_reading: number;
      weight_recency: number;
      weight_author_reliability: number;
      weight_new_author_discovery: number;
    }>(`SELECT * FROM app.blog_ranking_configs WHERE is_active = true LIMIT 1`);
    const cfg = cfgRes.rows[0] ?? {
      version: 1,
      weight_quality: 35,
      weight_engagement: 25,
      weight_reading: 15,
      weight_recency: 10,
      weight_author_reliability: 10,
      weight_new_author_discovery: 5,
    };

    const blogsRes = await this.dbHandle.pool.query<{
      id: string;
      author_user_id: string;
      quality_score: number;
      genuine_kudos_count: number;
      comments_count: number;
      genuine_saves_count: number;
      published_at: Date;
      author_published_count: number;
      gt75_reads: number;
      total_readers: number;
    }>(
      `SELECT b.id, b.author_user_id, b.quality_score,
              COALESCE((SELECT count(*)::int FROM app.blog_kudos bk WHERE bk.blog_id = b.id AND bk.fraud_discounted = false AND bk.user_id <> b.author_user_id), 0) AS genuine_kudos_count,
              b.comments_count,
              COALESCE((SELECT count(*)::int FROM app.saved_blogs sb WHERE sb.blog_id = b.id AND sb.user_id <> b.author_user_id), 0) AS genuine_saves_count,
              COALESCE(b.published_at, b.created_at) AS published_at,
              (SELECT count(*)::int FROM app.blogs b2 WHERE b2.author_user_id = b.author_user_id AND b2.status = 'published') AS author_published_count,
              COALESCE((SELECT (ra.bucket_75_count + ra.bucket_100_count)::int FROM app.blog_reading_aggregates ra WHERE ra.blog_id = b.id), 0) AS gt75_reads,
              COALESCE((SELECT ra.total_views::int FROM app.blog_reading_aggregates ra WHERE ra.blog_id = b.id), 0) AS total_readers
       FROM app.blogs b
       INNER JOIN app.users u ON u.id = b.author_user_id
       INNER JOIN app.user_age_state uas ON uas.user_id = b.author_user_id
       WHERE b.status = 'published'
         AND b.visibility = 'public'
         AND b.quality_state = 'approved_discoverable'
         AND u.account_status IN ('active', 'restricted')
         AND uas.age_band = 'adult'
       ORDER BY b.published_at DESC NULLS LAST
       LIMIT 300`,
    );

    const timeframes: Array<{
      key: "today" | "week" | "month" | "all" | "rising";
      hours: number | null;
    }> = [
      { key: "today", hours: 24 },
      { key: "week", hours: 168 },
      { key: "month", hours: 720 },
      { key: "all", hours: null },
      { key: "rising", hours: 72 },
    ];

    let snapshotsUpdated = 0;

    const client = await this.dbHandle.pool.connect();
    try {
      await client.query("BEGIN");
      for (const tf of timeframes) {
        const scored = [];
        for (const b of blogsRes.rows) {
          const ageHours = Math.max(
            0.5,
            (now.getTime() - new Date(b.published_at).getTime()) / 3_600_000,
          );
          if (tf.hours !== null && ageHours > tf.hours) continue;

          const qualityNorm = Math.max(0, Math.min(100, Number(b.quality_score)));
          const engagementNorm = Math.min(
            100,
            Number(b.genuine_kudos_count) * 4 +
              Number(b.comments_count) * 6 +
              Number(b.genuine_saves_count) * 3,
          );
          const readingNorm =
            Number(b.total_readers) > 0
              ? Math.min(100, (Number(b.gt75_reads) / Number(b.total_readers)) * 100)
              : 40;
          const recencyNorm = Math.max(5, 100 * Math.exp(-ageHours / (tf.hours ?? 720)));
          const authorReliabilityNorm = Math.min(100, 50 + Number(b.author_published_count) * 10);
          const newAuthorDiscoveryNorm = Number(b.author_published_count) <= 3 ? 90 : 35;

          const total =
            (qualityNorm * cfg.weight_quality +
              engagementNorm * cfg.weight_engagement +
              readingNorm * cfg.weight_reading +
              recencyNorm * cfg.weight_recency +
              authorReliabilityNorm * cfg.weight_author_reliability +
              newAuthorDiscoveryNorm * cfg.weight_new_author_discovery) /
            100;

          scored.push({
            blogId: b.id,
            rankingScore: Number(total.toFixed(3)),
            risingVelocity: Number((total / Math.max(1, ageHours)).toFixed(3)),
            breakdown: {
              qualityNorm,
              engagementNorm,
              readingNorm,
              recencyNorm: Number(recencyNorm.toFixed(2)),
              authorReliabilityNorm,
              newAuthorDiscoveryNorm,
            },
          });
        }

        scored.sort((a, b) => b.rankingScore - a.rankingScore);
        await client.query(
          `DELETE FROM app.blog_ranking_snapshots WHERE timeframe = $1 AND category_id IS NULL`,
          [tf.key],
        );
        for (let i = 0; i < scored.length; i++) {
          const s = scored[i]!;
          await client.query(
            `INSERT INTO app.blog_ranking_snapshots (
               timeframe, category_id, blog_id, rank_position, score,
               signal_breakdown_json, config_version, computed_at
             ) VALUES ($1, NULL, $2::uuid, $3, $4, $5::jsonb, $6, $7::timestamptz)`,
            [
              tf.key,
              s.blogId,
              i + 1,
              s.rankingScore,
              JSON.stringify({ ...s.breakdown, risingVelocity: s.risingVelocity }),
              cfg.version,
              now.toISOString(),
            ],
          );
          snapshotsUpdated++;
        }
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    return { snapshotsUpdated };
  }
}

/**
 * 4. Engagement Fraud Detection Worker.
 * Scans recent kudos graphs for:
 * (a) Single-user burst velocity (>= 15 kudos to one author in 1 hour)
 * (b) Reciprocal Kudos rings (pairs/clusters mutually awarding >= 3 kudos within 24h)
 * (c) Kudos toggle churn (>= 6 add/remove toggles by one user on one blog in 1 hour)
 * Shared IP alone is NEVER used as conclusive proof of fraud.
 */
export class EngagementFraudWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async processBatch(now: Date = new Date()): Promise<{ signalsRaised: number }> {
    const hourWindowStart = new Date(now.getTime() - 3_600_000).toISOString();
    const dayWindowStart = new Date(now.getTime() - 86_400_000).toISOString();
    let signalsRaised = 0;

    // 1. Burst velocity: >= 15 kudos from one account to one author within 1 hour
    const burstRes = await this.dbHandle.pool.query<{
      user_id: string;
      author_user_id: string;
      sample_blog_id: string;
      kudos_count: number;
    }>(
      `SELECT user_id, author_user_id, (ARRAY_AGG(blog_id ORDER BY created_at DESC))[1] AS sample_blog_id, count(*)::int AS kudos_count
       FROM app.blog_kudos
       WHERE created_at >= $1::timestamptz
       GROUP BY user_id, author_user_id
       HAVING count(*) >= 15`,
      [hourWindowStart],
    );

    for (const row of burstRes.rows) {
      const existing = await this.dbHandle.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_engagement_fraud_signals
         WHERE subject_user_id = $1::uuid
           AND signal_type = 'burst_velocity'
           AND created_at >= $2::timestamptz
         LIMIT 1`,
        [row.user_id, hourWindowStart],
      );
      if (existing.rows.length > 0) continue;

      await this.dbHandle.pool.query(
        `INSERT INTO app.blog_engagement_fraud_signals (
           blog_id, subject_user_id, signal_type, severity, status, details_json, discounted_count, created_at
         ) VALUES ($1::uuid, $2::uuid, 'burst_velocity', 'high', 'open', $3::jsonb, $4, $5::timestamptz)`,
        [
          row.sample_blog_id,
          row.user_id,
          JSON.stringify({ targetAuthorId: row.author_user_id, kudosInHour: row.kudos_count }),
          row.kudos_count,
          now.toISOString(),
        ],
      );
      signalsRaised++;
    }

    // 2. Reciprocal Kudos rings: two accounts mutually awarding >= 3 kudos to each other within 24 hours
    const ringRes = await this.dbHandle.pool.query<{
      user_a: string;
      user_b: string;
      sample_blog_id: string;
      pair_total: number;
    }>(
      `WITH directed AS (
         SELECT user_id, author_user_id, count(*)::int AS cnt,
                (ARRAY_AGG(blog_id ORDER BY created_at DESC))[1] AS sample_blog_id
         FROM app.blog_kudos
         WHERE created_at >= $1::timestamptz
           AND user_id <> author_user_id
         GROUP BY user_id, author_user_id
         HAVING count(*) >= 3
       )
       SELECT d1.user_id AS user_a, d1.author_user_id AS user_b,
              d1.sample_blog_id, (d1.cnt + d2.cnt)::int AS pair_total
       FROM directed d1
       INNER JOIN directed d2
         ON d1.user_id = d2.author_user_id
        AND d1.author_user_id = d2.user_id
       WHERE d1.user_id < d1.author_user_id`,
      [dayWindowStart],
    );

    for (const row of ringRes.rows) {
      const existing = await this.dbHandle.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_engagement_fraud_signals
         WHERE subject_user_id = $1::uuid
           AND signal_type = 'reciprocal_ring'
           AND created_at >= $2::timestamptz
         LIMIT 1`,
        [row.user_a, dayWindowStart],
      );
      if (existing.rows.length > 0) continue;

      await this.dbHandle.pool.query(
        `INSERT INTO app.blog_engagement_fraud_signals (
           blog_id, subject_user_id, signal_type, severity, status, details_json, discounted_count, created_at
         ) VALUES ($1::uuid, $2::uuid, 'reciprocal_ring', 'moderate', 'open', $3::jsonb, $4, $5::timestamptz)`,
        [
          row.sample_blog_id,
          row.user_a,
          JSON.stringify({ peerUserId: row.user_b, reciprocalKudos24h: row.pair_total }),
          row.pair_total,
          now.toISOString(),
        ],
      );
      signalsRaised++;
    }

    // 3. Repeated Kudos toggle churn: >= 6 add/remove toggles by one user on one blog within 1 hour
    const churnRes = await this.dbHandle.pool.query<{
      user_id: string;
      blog_id: string;
      toggles: number;
    }>(
      `SELECT user_id, blog_id, count(*)::int AS toggles
       FROM app.blog_kudos_toggle_events
       WHERE created_at >= $1::timestamptz
       GROUP BY user_id, blog_id
       HAVING count(*) >= 6`,
      [hourWindowStart],
    );

    for (const row of churnRes.rows) {
      const existing = await this.dbHandle.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_engagement_fraud_signals
         WHERE subject_user_id = $1::uuid
           AND blog_id = $2::uuid
           AND signal_type = 'burst_velocity'
           AND created_at >= $3::timestamptz
         LIMIT 1`,
        [row.user_id, row.blog_id, hourWindowStart],
      );
      if (existing.rows.length > 0) continue;

      await this.dbHandle.pool.query(
        `INSERT INTO app.blog_engagement_fraud_signals (
           blog_id, subject_user_id, signal_type, severity, status, details_json, discounted_count, created_at
         ) VALUES ($1::uuid, $2::uuid, 'burst_velocity', 'moderate', 'open', $3::jsonb, $4, $5::timestamptz)`,
        [
          row.blog_id,
          row.user_id,
          JSON.stringify({ reason: "kudos_toggle_churn", togglesInHour: row.toggles }),
          row.toggles,
          now.toISOString(),
        ],
      );
      signalsRaised++;
    }

    return { signalsRaised };
  }
}

/**
 * 5. Bulletin Expiry Worker.
 * Transitions published bulletins whose `expires_at <= now` to `status = 'expired'`.
 */
export class BulletinExpiryWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async processBatch(now: Date = new Date()): Promise<{ expiredCount: number }> {
    const res = await this.dbHandle.pool.query(
      `UPDATE app.bulletins
       SET status = 'expired', updated_at = $1::timestamptz
       WHERE status = 'published'
         AND expires_at IS NOT NULL
         AND expires_at <= $1::timestamptz`,
      [now.toISOString()],
    );
    return { expiredCount: res.rowCount ?? 0 };
  }
}
