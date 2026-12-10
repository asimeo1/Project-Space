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
    const res = await this.dbHandle.pool.query(
      `WITH stats AS (
         SELECT
           l.id,
           COALESCE((
             SELECT COUNT(*)::float8
             FROM app.community_layout_applications a
             WHERE a.layout_id = l.id AND a.is_self_apply = false
           ), 0) AS qualified_applies,
           COALESCE((
             SELECT COUNT(*)::float8
             FROM app.community_layout_favorites f
             WHERE f.layout_id = l.id
           ), 0) AS favorites,
           GREATEST(
             0.0,
             1.0 - (EXTRACT(EPOCH FROM ($1::timestamptz - COALESCE(l.published_at, l.created_at))) / (90.0 * 86400.0))
           ) AS recency_decay
         FROM app.community_layouts l
         WHERE l.status = 'published'
       ),
       bounds AS (
         SELECT
           GREATEST(MAX(qualified_applies), 1.0) AS max_applies,
           GREATEST(MAX(favorites), 1.0) AS max_favorites
         FROM stats
       )
       UPDATE app.community_layouts l
       SET qualified_apply_count = s.qualified_applies::int,
           favorites_count = s.favorites::int,
           popularity_score = ROUND(
             (
               0.50 * (s.qualified_applies / b.max_applies) * 100.0 +
               0.35 * (s.favorites / b.max_favorites) * 100.0 +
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
        } else if (row.scope === "asset" && row.target_slug) {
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
              JSON.stringify([`asset:${row.target_slug}`]),
              JSON.stringify([row.target_slug]),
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
            [now.toISOString(), JSON.stringify([row.target_slug])],
          );
          affected = Number(pRes.rowCount ?? 0);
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
