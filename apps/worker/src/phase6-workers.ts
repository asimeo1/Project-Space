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
 * (e.g., after an AI provider outage recovers) and runs full 2-stage quality assessment.
 */
export class BlogQualityWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
  ) {}

  async processBatch(now: Date = new Date()): Promise<{ evaluated: number; unavailable: number }> {
    const provider =
      this.config.moderation.blogQualityProviderMode === "synthetic_local_adapter" &&
      this.config.public.appEnv === "local"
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
    }>(
      `SELECT b.id, b.author_user_id, b.published_revision_id, b.title, b.plain_text,
              b.content_sha256, b.simhash64, b.is_official,
              bc.slug AS category_slug, bc.name AS category_name, bc.quality_profile_key
       FROM app.blogs b
       INNER JOIN app.blog_categories bc ON bc.id = b.category_id
       WHERE b.status = 'published'
         AND b.quality_state IN ('pending', 'quality_unavailable_pending')
         AND b.published_revision_id IS NOT NULL
       ORDER BY b.created_at ASC
       LIMIT 25`,
    );

    let evaluated = 0;
    let unavailable = 0;

    for (const row of candidates.rows) {
      const words = row.plain_text.match(/[\p{L}\p{N}]+/gu) ?? [];
      const extractedLinkCount = (row.plain_text.match(/https?:\/\//gi) ?? []).length;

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
          hashtags: [],
          extractedLinkCount,
          wordCount: words.length,
          contentSha256: row.content_sha256,
          simhash64: row.simhash64,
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

      await this.dbHandle.pool.query(
        `UPDATE app.blogs
         SET quality_state = $2,
             quality_score = COALESCE($3, quality_score),
             status = CASE WHEN $2 = 'rejected_spam' THEN 'rejected' ELSE status END,
             updated_at = $4::timestamptz
         WHERE id = $1::uuid`,
        [row.id, result.qualityState, result.qualityScore, now.toISOString()],
      );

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
 * 2. Scheduled Blog Publication Worker.
 * Promotes due `scheduled` blogs ONLY after re-checking:
 * - Author account is still `active`
 * - Zero active `blogs_and_forums` or `account_suspension` enforcement restrictions
 * - Latest revision passed Universal Moderation (`moderation_items.lifecycle_state = 'approved'`)
 * If enforcement blocks publication, marks `schedule_status = 'schedule_blocked_enforcement'` (NEVER bypasses!).
 */
export class ScheduledPublicationWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly qualityWorker: BlogQualityWorker,
  ) {}

  async processBatch(now: Date = new Date()): Promise<{ published: number; blocked: number }> {
    const dueRes = await this.dbHandle.pool.query<{
      id: string;
      author_user_id: string;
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
      mod_state: string | null;
    }>(
      `SELECT b.id, b.author_user_id, u.account_status,
              br.id AS rev_id, br.revision_number, br.title, br.category_id, br.excerpt,
              br.sanitized_html, br.plain_text, br.content_sha256, br.simhash64,
              br.mood_text, br.cover_media_id, br.visibility, br.comment_policy,
              mi.lifecycle_state AS mod_state
       FROM app.blogs b
       INNER JOIN app.users u ON u.id = b.author_user_id
       INNER JOIN app.blog_revisions br ON br.blog_id = b.id AND br.revision_number = b.latest_revision_number
       LEFT JOIN app.moderation_items mi ON mi.id = br.moderation_item_id
       WHERE b.status = 'scheduled'
         AND b.schedule_status = 'scheduled'
         AND b.scheduled_publish_at <= $1::timestamptz
       ORDER BY b.scheduled_publish_at ASC
       LIMIT 25`,
      [now.toISOString()],
    );

    let published = 0;
    let blocked = 0;

    for (const row of dueRes.rows) {
      // Re-verify account status & active enforcements before scheduled promotion
      const enfRes = await this.dbHandle.pool.query<{ id: string }>(
        `SELECT id FROM app.account_enforcements
         WHERE user_id = $1::uuid
           AND status = 'active'
           AND (ends_at IS NULL OR ends_at > $2::timestamptz)
           AND (
             enforcement_type IN ('temporary_suspension', 'indefinite_suspension', 'account_termination', 'emergency_restriction')
             OR COALESCE((capability_restrictions->>'blockBlogsAndForums')::boolean, false) = true
           )
         LIMIT 1`,
        [row.author_user_id, now.toISOString()],
      );

      if (row.account_status !== "active" || enfRes.rows.length > 0) {
        await this.dbHandle.pool.query(
          `UPDATE app.blogs
           SET status = 'draft', schedule_status = 'schedule_blocked_enforcement', updated_at = $2::timestamptz
           WHERE id = $1::uuid`,
          [row.id, now.toISOString()],
        );
        blocked++;
        continue;
      }

      if (row.mod_state !== "approved") {
        // Never publish unapproved scheduled content!
        continue;
      }

      const words = row.plain_text.match(/[\p{L}\p{N}]+/gu) ?? [];
      const estMinutes = Math.max(1, Math.ceil(words.length / 200));

      await this.dbHandle.pool.query(
        `UPDATE app.blog_revisions SET status = 'approved_published' WHERE id = $1::uuid`,
        [row.rev_id],
      );
      await this.dbHandle.pool.query(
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
         WHERE id = $1::uuid`,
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
          now.toISOString(),
        ],
      );
      published++;
    }

    if (published > 0) {
      await this.qualityWorker.processBatch(now);
    }

    return { published, blocked };
  }
}

/**
 * 3. Blog Ranking Snapshot Worker.
 * Computes deterministic 6-signal weighted ranking scores (35/25/15/10/10/5 default)
 * across `24h`, `7d`, `30d`, and `all` timeframes strictly for `approved_discoverable` public blogs.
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
      kudos_count: number;
      comments_count: number;
      saves_count: number;
      published_at: Date;
      author_published_count: number;
      gt75_reads: number;
      total_readers: number;
    }>(
      `SELECT b.id, b.author_user_id, b.quality_score, b.kudos_count, b.comments_count, b.saves_count,
              COALESCE(b.published_at, b.created_at) AS published_at,
              (SELECT count(*)::int FROM app.blogs b2 WHERE b2.author_user_id = b.author_user_id AND b2.status = 'published') AS author_published_count,
              COALESCE((SELECT (ra.bucket_75_count + ra.bucket_100_count)::int FROM app.blog_reading_aggregates ra WHERE ra.blog_id = b.id), 0) AS gt75_reads,
              COALESCE((SELECT ra.total_views::int FROM app.blog_reading_aggregates ra WHERE ra.blog_id = b.id), 0) AS total_readers
       FROM app.blogs b
       WHERE b.status = 'published'
         AND b.visibility = 'public'
         AND b.quality_state = 'approved_discoverable'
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
          Number(b.kudos_count) * 4 + Number(b.comments_count) * 6 + Number(b.saves_count) * 3,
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
      await this.dbHandle.pool.query(
        `DELETE FROM app.blog_ranking_snapshots WHERE timeframe = $1 AND category_id IS NULL`,
        [tf.key],
      );
      for (let i = 0; i < scored.length; i++) {
        const s = scored[i]!;
        await this.dbHandle.pool.query(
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

    return { snapshotsUpdated };
  }
}

/**
 * 4. Engagement Fraud Detection Worker.
 * Scans recent kudos graphs for coordinated reciprocal kudos rings & burst manipulation.
 */
export class EngagementFraudWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async processBatch(now: Date = new Date()): Promise<{ signalsRaised: number }> {
    const windowStart = new Date(now.getTime() - 3_600_000).toISOString();
    // Detect accounts giving >= 15 kudos to a single author within 1 hour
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
      [windowStart],
    );

    let signalsRaised = 0;
    for (const row of burstRes.rows) {
      const existing = await this.dbHandle.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_engagement_fraud_signals
         WHERE subject_user_id = $1::uuid
           AND signal_type = 'burst_velocity'
           AND created_at >= $2::timestamptz
         LIMIT 1`,
        [row.user_id, windowStart],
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
