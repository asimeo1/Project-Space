#!/usr/bin/env node
/**
 * Phase 5 Local Performance & Query Benchmark (`scripts/benchmark-phase5-catalogue.mjs`):
 * Measures real PostgreSQL query latencies (p50, p95, max) across the 1,285-asset catalogue
 * and Community Layouts library on local PostgreSQL.
 */
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

const requireFromDb = createRequire(new URL("../packages/db/package.json", import.meta.url));
const pg = requireFromDb("pg");

const dbUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  return {
    runs: samples.length,
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number(max.toFixed(2)),
  };
}

async function bench(label, fn, runs = 40) {
  // warmup
  await fn();
  const samples = [];
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  return { label, ...stats(samples) };
}

async function main() {
  const pool = new pg.Pool({ connectionString: dbUrl, max: 4 });
  try {
    const counts = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM app.profile_layout_assets) AS assets,
        (SELECT COUNT(*)::int FROM app.community_layouts) AS layouts,
        (SELECT COUNT(*)::int FROM app.asset_collections) AS collections
    `);

    const results = [];
    results.push(
      await bench("Asset catalogue page 1 (24/page, indexed)", () =>
        pool.query(`
          SELECT id, slug, name, asset_type, category, aesthetic, dominant_color
          FROM app.profile_layout_assets
          WHERE moderation_status = 'approved' AND availability_status = 'active'
          ORDER BY asset_type ASC, slug ASC
          LIMIT 24 OFFSET 0
        `),
      ),
    );
    results.push(
      await bench("Asset catalogue filtered by type+aesthetic", () =>
        pool.query(`
          SELECT id, slug, name, asset_type, category, aesthetic
          FROM app.profile_layout_assets
          WHERE moderation_status = 'approved'
            AND availability_status = 'active'
            AND asset_type = 'pattern'
            AND aesthetic = 'y2k'
          ORDER BY slug ASC
          LIMIT 24 OFFSET 0
        `),
      ),
    );
    results.push(
      await bench("Asset catalogue search (ILIKE / ESCAPE)", () =>
        pool.query(`
          SELECT id, slug, name
          FROM app.profile_layout_assets
          WHERE moderation_status = 'approved'
            AND availability_status = 'active'
            AND (LOWER(name) LIKE '%cyber%' ESCAPE '!' OR LOWER(tags::text) LIKE '%cyber%' ESCAPE '!')
          ORDER BY slug ASC
          LIMIT 24 OFFSET 0
        `),
      ),
    );
    results.push(
      await bench("Community Layouts Featured/Official discovery", () =>
        pool.query(`
          SELECT l.id, l.slug, l.title, l.popularity_score
          FROM app.community_layouts l
          LEFT JOIN app.users u ON u.id = l.creator_user_id
          WHERE l.status = 'published'
            AND (l.creator_user_id IS NULL OR u.account_status = 'active')
          ORDER BY l.is_featured DESC, l.popularity_score DESC
          LIMIT 18 OFFSET 0
        `),
      ),
    );

    console.log(
      JSON.stringify(
        {
          dataset: counts.rows[0],
          benchmarks: results,
          measuredAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
