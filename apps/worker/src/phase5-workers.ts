import type { DbHandle } from "@retro-social/db/client";

export interface PopularityRecomputeResult {
  updatedLayouts: number;
}

export interface RevocationSweepResult {
  processedRevocations: number;
  totalAffectedProfiles: number;
  totalRevokedBundles: number;
}

/**
 * Phase 5 Anti-Gaming Popularity Metrics Worker (§43 / Section 17):
 * Recomputes `popularity_score` across all published community & official layouts using:
 *   50% qualified unique non-self applies + 35% unique favorites + 15% 90-day recency decay.
 * Runs idempotently on a bounded schedule under `retro_worker_runtime`.
 */
export class PopularityMetricsWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async processBatch(now: Date = new Date()): Promise<PopularityRecomputeResult> {
    // P5-CLS-07: Active-standing user joins, self-favorite exclusion, log-scaled normalization, clamped recency decay
    const res = await this.dbHandle.pool.query(
      `WITH stats AS (
         SELECT
           l.id,
           COALESCE((
             SELECT COUNT(*)::float8
             FROM app.community_layout_applications a
             INNER JOIN app.users u ON u.id = a.user_id AND u.account_status = 'active'
             WHERE a.layout_id = l.id AND a.is_self_apply = false
           ), 0) AS qualified_applies,
           COALESCE((
             SELECT COUNT(*)::float8
             FROM app.community_layout_favorites f
             INNER JOIN app.users u ON u.id = f.user_id AND u.account_status = 'active'
             WHERE f.layout_id = l.id
               AND (l.creator_user_id IS NULL OR f.user_id <> l.creator_user_id)
           ), 0) AS favorites,
           LEAST(
             1.0,
             GREATEST(
               0.0,
               1.0 - (EXTRACT(EPOCH FROM ($1::timestamptz - COALESCE(l.published_at, l.created_at))) / (90.0 * 86400.0))
             )
           ) AS recency_decay
         FROM app.community_layouts l
         LEFT JOIN app.users creator ON creator.id = l.creator_user_id
         WHERE l.status = 'published'
           AND (l.creator_user_id IS NULL OR creator.account_status = 'active')
       ),
       bounds AS (
         SELECT
           GREATEST(LN(1.0 + COALESCE(MAX(qualified_applies), 0.0)), 1e-6) AS max_log_applies,
           GREATEST(LN(1.0 + COALESCE(MAX(favorites), 0.0)), 1e-6) AS max_log_favorites
         FROM stats
       )
       UPDATE app.community_layouts l
       SET qualified_apply_count = s.qualified_applies::int,
           favorites_count = s.favorites::int,
           popularity_score = ROUND(
             (
               0.50 * (LN(1.0 + s.qualified_applies) / b.max_log_applies) * 100.0 +
               0.35 * (LN(1.0 + s.favorites) / b.max_log_favorites) * 100.0 +
               0.15 * s.recency_decay * 100.0
             )::numeric,
             2
           )::float8,
           updated_at = $1::timestamptz
       FROM stats s, bounds b
       WHERE l.id = s.id`,
      [now.toISOString()],
    );

    return { updatedLayouts: Number(res.rowCount ?? 0) };
  }
}

/**
 * Phase 5 Background Security Revocation Propagation Worker (§37 / §52):
 * Picks up any unprocessed (`processed_at IS NULL`) rows in `app.security_revocations`
 * (such as batch policy-version bumps or async revocation tasks) and propagates
 * Standard Profile fallback + bundle invalidation atomically with `FOR UPDATE SKIP LOCKED`.
 */
export class SecurityRevocationWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async processBatch(now: Date = new Date()): Promise<RevocationSweepResult> {
    const client = await this.dbHandle.pool.connect();
    let processedRevocations = 0;
    let totalAffectedProfiles = 0;
    let totalRevokedBundles = 0;

    try {
      await client.query("BEGIN");
      const pending = await client.query<{
        id: string;
        scope: string;
        target_id: string;
        target_slug: string | null;
      }>(
        `SELECT id, scope, target_id, target_slug
         FROM app.security_revocations
         WHERE processed_at IS NULL
         ORDER BY created_at ASC
         LIMIT 10
         FOR UPDATE SKIP LOCKED`,
      );

      for (const row of pending.rows) {
        let affected = 0;
        let bundles = 0;

        if (row.scope === "security_policy") {
          const bRes = await client.query(
            `UPDATE app.sandbox_render_bundles
             SET revoked_at = $1::timestamptz
             WHERE revoked_at IS NULL
               AND security_policy_version = $2`,
            [now.toISOString(), row.target_id],
          );
          bundles = Number(bRes.rowCount ?? 0);

          const pRes = await client.query(
            `UPDATE app.profile_layouts pl
             SET has_custom_layout = false,
                 fallback_enforced_reason = 'security_policy_revocation',
                 updated_at = $1::timestamptz
             FROM app.profile_layout_revisions rev
             WHERE pl.published_revision_id = rev.id
               AND pl.has_custom_layout = true
               AND rev.security_policy_version = $2`,
            [now.toISOString(), row.target_id],
          );
          affected = Number(pRes.rowCount ?? 0);
        } else if (row.scope === "community_layout") {
          const bRes = await client.query(
            `UPDATE app.sandbox_render_bundles
             SET revoked_at = $1::timestamptz
             WHERE revoked_at IS NULL
               AND (
                 community_layout_id = $2::uuid
                 OR revision_id IN (
                   SELECT id FROM app.profile_layout_revisions WHERE derived_from_layout_id = $2::uuid
                 )
               )`,
            [now.toISOString(), row.target_id],
          );
          bundles = Number(bRes.rowCount ?? 0);

          await client.query(
            `UPDATE app.profile_layout_revisions
             SET status = 'quarantined', updated_at = $1::timestamptz
             WHERE derived_from_layout_id = $2::uuid
               AND status NOT IN ('rejected', 'quarantined')`,
            [now.toISOString(), row.target_id],
          );

          const pRes = await client.query(
            `UPDATE app.profile_layouts pl
             SET has_custom_layout = false,
                 fallback_enforced_reason = 'security_revocation',
                 updated_at = $1::timestamptz
             FROM app.profile_layout_revisions rev
             WHERE pl.published_revision_id = rev.id
               AND pl.has_custom_layout = true
               AND rev.derived_from_layout_id = $2::uuid`,
            [now.toISOString(), row.target_id],
          );
          affected = Number(pRes.rowCount ?? 0);
        } else if (row.scope === "community_layout_revision") {
          const bRes = await client.query(
            `UPDATE app.sandbox_render_bundles
             SET revoked_at = $1::timestamptz
             WHERE revoked_at IS NULL
               AND (
                 community_layout_revision_id = $2::uuid
                 OR revision_id IN (
                   SELECT id FROM app.profile_layout_revisions WHERE derived_from_layout_revision_id = $2::uuid
                 )
               )`,
            [now.toISOString(), row.target_id],
          );
          bundles = Number(bRes.rowCount ?? 0);

          await client.query(
            `UPDATE app.profile_layout_revisions
             SET status = 'quarantined', updated_at = $1::timestamptz
             WHERE derived_from_layout_revision_id = $2::uuid
               AND status NOT IN ('rejected', 'quarantined')`,
            [now.toISOString(), row.target_id],
          );

          const pRes = await client.query(
            `UPDATE app.profile_layouts pl
             SET has_custom_layout = false,
                 fallback_enforced_reason = 'security_revocation',
                 updated_at = $1::timestamptz
             FROM app.profile_layout_revisions rev
             WHERE pl.published_revision_id = rev.id
               AND pl.has_custom_layout = true
               AND rev.derived_from_layout_revision_id = $2::uuid`,
            [now.toISOString(), row.target_id],
          );
          affected = Number(pRes.rowCount ?? 0);
        } else if (row.scope === "asset" || row.scope === "asset_version") {
          let resolvedSlug = row.target_slug;
          if (!resolvedSlug && row.scope === "asset_version") {
            const slugRes = await client.query<{ slug: string }>(
              `SELECT a.slug
               FROM app.asset_versions av
               INNER JOIN app.profile_layout_assets a ON a.id = av.asset_id
               WHERE av.id = $1::uuid
               LIMIT 1`,
              [row.target_id],
            );
            resolvedSlug = slugRes.rows[0]?.slug ?? null;
          }
          if (resolvedSlug) {
            await client.query(
              `UPDATE app.profile_layout_revisions
               SET status = 'quarantined', updated_at = $1::timestamptz
               WHERE asset_refs_json @> $2::jsonb
                 AND status NOT IN ('rejected', 'quarantined')`,
              [now.toISOString(), JSON.stringify([resolvedSlug])],
            );

            const bRes = await client.query(
              `UPDATE app.sandbox_render_bundles
               SET revoked_at = $1::timestamptz
               WHERE revoked_at IS NULL
                 AND (
                   asset_refs_json @> $2::jsonb
                   OR asset_refs_json @> $3::jsonb
                 )`,
              [
                now.toISOString(),
                JSON.stringify([`asset:${resolvedSlug}`]),
                JSON.stringify([resolvedSlug]),
              ],
            );
            bundles = Number(bRes.rowCount ?? 0);

            const pRes = await client.query(
              `UPDATE app.profile_layouts pl
               SET has_custom_layout = false,
                   fallback_enforced_reason = 'security_revocation',
                   updated_at = $1::timestamptz
               FROM app.profile_layout_revisions rev
               WHERE pl.published_revision_id = rev.id
                 AND pl.has_custom_layout = true
                 AND rev.asset_refs_json @> $2::jsonb`,
              [now.toISOString(), JSON.stringify([resolvedSlug])],
            );
            affected = Number(pRes.rowCount ?? 0);
          }
        }

        await client.query(
          `UPDATE app.security_revocations
           SET affected_profiles_count = $2,
               revoked_bundles_count = $3,
               processed_at = $4::timestamptz
           WHERE id = $1::uuid`,
          [row.id, affected, bundles, now.toISOString()],
        );

        processedRevocations += 1;
        totalAffectedProfiles += affected;
        totalRevokedBundles += bundles;
      }

      await client.query("COMMIT");
      return { processedRevocations, totalAffectedProfiles, totalRevokedBundles };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}
