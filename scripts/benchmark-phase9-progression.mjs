#!/usr/bin/env node
/**
 * Phase 9 Bounded Local Progression Benchmark (Workstation Baseline Only — NOT a Production SLA)
 *
 * Measures bounded local performance against local PG 16.6:
 *  1. Append-only XP ledger insert + FOR UPDATE projection update latency (200 awards)
 *  2. Authoritative achievement metrics SQL query latency (50 evaluations)
 *  3. Community creation trust eligibility query latency (50 checks)
 *  4. Opt-in leaderboard candidate ranking query latency (50 runs)
 */

import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

const require = createRequire(import.meta.url);
const pg = require("../packages/db/node_modules/pg");

const DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  const pool = new pg.Pool({ connectionString: DB_URL, max: 10 });
  const suffix = randomBytes(4).toString("hex");
  const userId = randomUUID();

  try {
    await pool.query(
      `INSERT INTO app.users (id, username, username_normalized, display_name, account_status, email_verified_at)
       VALUES ($1::uuid, $2, $2, 'Bench P9 User', 'active', now())`,
      [userId, `bench_p9_${suffix}`],
    );
    await pool.query(
      `INSERT INTO app.user_age_state (user_id, age_band, age_eligibility, date_of_birth)
       VALUES ($1::uuid, 'adult', 'eligible_16_plus', '1990-01-01')
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    await pool.query(
      `INSERT INTO app.privacy_settings (user_id, progression_visibility, leaderboard_opt_in, show_achievements_on_profile)
       VALUES ($1::uuid, 'public', true, true)
       ON CONFLICT (user_id) DO UPDATE SET progression_visibility = 'public', leaderboard_opt_in = true`,
      [userId],
    );
    await pool.query(
      `INSERT INTO app.user_progression_state (user_id, total_xp, pending_xp, lifetime_earned_xp, lifetime_reversed_xp, current_level, grandfathered_min_level, current_rank_key, curve_version)
       VALUES ($1::uuid, 0, 0, 0, 0, 1, 1, 'guestbook_signer', 1)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );

    // 1. Append-only ledger insert + row-locked projection update (200 entries)
    const LEDGER_COUNT = 200;
    const ledgerLatencies = [];
    for (let i = 1; i <= LEDGER_COUNT; i++) {
      const t0 = performance.now();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `SELECT user_id FROM app.user_progression_state WHERE user_id = $1::uuid FOR UPDATE`,
          [userId],
        );
        await client.query(
          `INSERT INTO app.xp_ledger (idempotency_key, entry_type, source_event_type, source_entity_type, source_entity_id, recipient_user_id, rule_version, xp_delta, pending_xp_delta, award_state, reason_code)
           VALUES ($1, 'award', 'layout.qualified_favorite', 'community_layout', $2, $3::uuid, 1, 5, 0, 'finalized', 'bench')`,
          [`bench:${suffix}:${i}`, `ent-${i}`, userId],
        );
        await client.query(
          `UPDATE app.user_progression_state
              SET total_xp = total_xp + 5,
                  lifetime_earned_xp = lifetime_earned_xp + 5,
                  updated_at = now()
            WHERE user_id = $1::uuid`,
          [userId],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
      ledgerLatencies.push(performance.now() - t0);
    }
    ledgerLatencies.sort((a, b) => a - b);

    // 2. Authoritative achievement metrics query (50 runs)
    const metricLatencies = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      await pool.query(
        `SELECT
           CASE WHEN u.email_verified_at IS NOT NULL THEN 1 ELSE 0 END::int AS email_verified,
           (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published') AS discoverable_blogs,
           (SELECT count(*)::int FROM app.forum_topics ft WHERE ft.author_user_id = $1::uuid AND ft.status = 'published') AS approved_forum_topics,
           (SELECT count(*)::int FROM app.community_members cm WHERE cm.user_id = $1::uuid AND cm.status = 'active') AS active_communities_joined,
           COALESCE((SELECT ups.current_level FROM app.user_progression_state ups WHERE ups.user_id = $1::uuid LIMIT 1), 1)::int AS current_level
         FROM app.users u WHERE u.id = $1::uuid LIMIT 1`,
        [userId],
      );
      metricLatencies.push(performance.now() - t0);
    }
    metricLatencies.sort((a, b) => a - b);

    // 3. Trust eligibility evaluation query (50 runs)
    const eligLatencies = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      await pool.query(
        `SELECT u.account_status, u.email_verified_at, u.created_at,
                ups.current_level, ups.fraud_restricted_until,
                ua.age_band, ua.age_eligibility,
                (SELECT count(*)::int FROM app.communities c WHERE c.owner_user_id = u.id AND c.status = 'active') AS owned_communities
         FROM app.users u
         LEFT JOIN app.user_progression_state ups ON ups.user_id = u.id
         LEFT JOIN app.user_age_state ua ON ua.user_id = u.id
         WHERE u.id = $1::uuid LIMIT 1`,
        [userId],
      );
      eligLatencies.push(performance.now() - t0);
    }
    eligLatencies.sort((a, b) => a - b);

    // 4. Opt-in leaderboard candidate ranking query (50 runs)
    const lbLatencies = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      await pool.query(
        `SELECT u.id, ups.current_level, ups.total_xp, ups.level_reached_at
         FROM app.users u
         INNER JOIN app.user_progression_state ups ON ups.user_id = u.id
         INNER JOIN app.privacy_settings ps ON ps.user_id = u.id
         INNER JOIN app.user_age_state ua ON ua.user_id = u.id
         WHERE u.account_status = 'active'
           AND ups.leaderboard_excluded = false
           AND ps.leaderboard_opt_in = true
           AND ps.progression_visibility = 'public'
           AND ua.age_band = 'adult'
         ORDER BY ups.current_level DESC, ups.total_xp DESC, ups.level_reached_at ASC
         LIMIT 100`,
      );
      lbLatencies.push(performance.now() - t0);
    }
    lbLatencies.sort((a, b) => a - b);

    const summary = {
      scope: "bounded_local_workstation_baseline_not_production_sla",
      ledgerWriteAndProjectionUpdate: {
        samples: LEDGER_COUNT,
        p50Ms: percentile(ledgerLatencies, 50),
        p95Ms: percentile(ledgerLatencies, 95),
        maxMs: percentile(ledgerLatencies, 100),
      },
      achievementMetricsQuery: {
        samples: 50,
        p50Ms: percentile(metricLatencies, 50),
        p95Ms: percentile(metricLatencies, 95),
        maxMs: percentile(metricLatencies, 100),
      },
      trustEligibilityQuery: {
        samples: 50,
        p50Ms: percentile(eligLatencies, 50),
        p95Ms: percentile(eligLatencies, 95),
        maxMs: percentile(eligLatencies, 100),
      },
      leaderboardCandidateQuery: {
        samples: 50,
        p50Ms: percentile(lbLatencies, 50),
        p95Ms: percentile(lbLatencies, 95),
        maxMs: percentile(lbLatencies, 100),
      },
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await pool.query(`DELETE FROM app.xp_ledger WHERE recipient_user_id = $1::uuid`, [userId]);
    await pool.query(`DELETE FROM app.user_progression_state WHERE user_id = $1::uuid`, [userId]);
    await pool.query(`DELETE FROM app.privacy_settings WHERE user_id = $1::uuid`, [userId]);
    await pool.query(`DELETE FROM app.user_age_state WHERE user_id = $1::uuid`, [userId]);
    await pool.query(`DELETE FROM app.users WHERE id = $1::uuid`, [userId]);
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
