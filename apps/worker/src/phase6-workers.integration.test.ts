import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import { seedPhase6Catalogue } from "@retro-social/db";
import { createDb, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import {
  BlogQualityWorker,
  BlogRankingWorker,
  BulletinExpiryWorker,
  EngagementFraudWorker,
  ScheduledPublicationWorker,
} from "./phase6-workers.js";

describe("Phase 6 Worker Processors under least-privilege retro_worker_runtime", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;
  let config: ServerConfig;

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(adminUrl);
    const rolePassword = "phase6_worker_test_password_2026";
    await provisionDatabaseRoles(adminUrl, { rolePassword });
    const workerUrl = buildRoleConnectionString(
      adminUrl,
      DATABASE_ROLES.workerRuntime,
      rolePassword,
    );
    workerDb = createDb({ connectionString: workerUrl, max: 4 });
    config = loadServerConfig({
      APP_ENV: "local",
      DATABASE_URL: workerUrl,
      REDIS_URL: process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379",
      SESSION_SECRET: "phase6_worker_session_secret_at_least_32_characters",
      RATE_LIMIT_KEY_SECRET: "phase6_worker_rate_limit_secret_at_least_32_chars",
      PUBLIC_ORIGIN: "http://127.0.0.1:3000",
      CORS_ORIGINS: "http://127.0.0.1:3000",
      COOKIE_SECURE: "false",
      COOKIE_SAMESITE: "lax",
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090",
      S3_ACCESS_KEY_ID: "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: "local_dev_only_s3_secret",
      S3_BUCKET_APPROVED: "approved",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
      BLOG_QUALITY_PROVIDER_MODE: "synthetic_local_adapter",
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "local-v1",
      MFA_ENCRYPTION_KEYS: `local-v1:${"a".repeat(64)}`,
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "outbox-local-v1",
      OUTBOX_ENCRYPTION_KEYS: `outbox-local-v1:${"b".repeat(64)}`,
    });
  }, 60_000);

  afterAll(async () => {
    if (workerDb) await workerDb.close();
    if (adminDb) await adminDb.close();
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPhase6Catalogue(adminDb.pool);
  }, 30_000);

  it("enforces least-privilege boundary: retro_worker_runtime has ZERO access to private post_drafts and blog_drafts", async () => {
    await expect(workerDb.pool.query(`SELECT * FROM app.post_drafts LIMIT 1`)).rejects.toThrow(
      /permission denied/i,
    );
    await expect(workerDb.pool.query(`SELECT * FROM app.blog_drafts LIMIT 1`)).rejects.toThrow(
      /permission denied/i,
    );
  });

  it("re-evaluates quality_unavailable_pending blogs and computes deterministic ranking snapshots", async () => {
    const userRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.users (username, username_normalized, display_name, account_status)
       VALUES ('wblogauthor', 'wblogauthor', 'Worker Blog Author', 'active')
       RETURNING id`,
    );
    const authorId = userRes.rows[0]!.id;
    await adminDb.pool.query(
      `INSERT INTO app.user_age_state (user_id, date_of_birth, age_eligibility, age_band)
       VALUES ($1::uuid, '1992-05-15', 'eligible_16_plus', 'adult')`,
      [authorId],
    );
    const catRes = await adminDb.pool.query<{ id: string }>(
      `SELECT id FROM app.blog_categories WHERE slug = 'music' LIMIT 1`,
    );
    const catId = catRes.rows[0]!.id;

    const longBody =
      "When I started recording analog drum machines and FM synthesizers for independent web releases, " +
      "I kept detailed calibration charts for every snare pitch envelope, hi-hat choke ratio, and subtle " +
      "tape compression setting. Rather than relying on factory loops, programming step sequencers by hand " +
      "creates micro-timing grooves that breathe naturally alongside electric piano chords and basslines. " +
      "In this practical guide I walk through gain staging into a compact four-channel mixer, setting clean " +
      "high-pass filters on overhead channels, and exporting crisp stereo stems for collaborative tracker " +
      "sessions with friends across different cities. Try testing your mixes on modest desktop speakers first " +
      "so transient snap translates cleanly everywhere.";
    const blogRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.blogs
         (slug, author_user_id, category_id, title, excerpt, sanitized_html, plain_text,
          content_sha256, simhash64, visibility, comment_policy, status, quality_state,
          published_at, kudos_count)
       VALUES
         ('worker-synth-guide', $1::uuid, $2::uuid, 'Analog Drum Machines Guide', 'Excerpt',
          '<p>Body</p>', $3, 'sha_test_1', '0000000000000001', 'public', 'everyone',
          'published', 'quality_unavailable_pending', NOW() - INTERVAL '2 hours', 5)
       RETURNING id`,
      [authorId, catId, longBody],
    );
    const blogId = blogRes.rows[0]!.id;
    const revRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.blog_revisions
         (blog_id, author_user_id, revision_number, title, category_id, raw_html, sanitized_html,
          plain_text, excerpt, content_sha256, simhash64, visibility, comment_policy, status)
       VALUES
         ($1::uuid, $2::uuid, 1, 'Analog Drum Machines Guide', $3::uuid, '<p>Body</p>', '<p>Body</p>',
          $4, 'Excerpt', 'sha_test_1', '0000000000000001', 'public', 'everyone', 'approved_published')
       RETURNING id`,
      [blogId, authorId, catId, longBody],
    );
    await adminDb.pool.query(
      `UPDATE app.blogs SET published_revision_id = $2::uuid, published_revision_number = 1, latest_revision_number = 1 WHERE id = $1::uuid`,
      [blogId, revRes.rows[0]!.id],
    );

    const qualityWorker = new BlogQualityWorker(workerDb, config);
    const qRes = await qualityWorker.processBatch(new Date());
    expect(qRes.evaluated).toBe(1);

    const afterQ = await adminDb.pool.query<{ quality_state: string; quality_score: number }>(
      `SELECT quality_state, quality_score FROM app.blogs WHERE id = $1::uuid`,
      [blogId],
    );
    expect(afterQ.rows[0]!.quality_state).toBe("approved_discoverable");
    expect(afterQ.rows[0]!.quality_score).toBeGreaterThanOrEqual(60);

    const rankingWorker = new BlogRankingWorker(workerDb);
    const rRes = await rankingWorker.processBatch(new Date());
    expect(rRes.snapshotsUpdated).toBe(5); // today, week, month, all, rising
  });

  it("ScheduledPublicationWorker publishes due approved blogs AND enforces schedule_blocked_enforcement on active restrictions", async () => {
    const userRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.users (username, username_normalized, display_name, account_status)
       VALUES ('sched_ok', 'sched_ok', 'Sched OK', 'active'),
              ('sched_enf', 'sched_enf', 'Sched Enforced', 'active')
       RETURNING id`,
    );
    const okUser = userRes.rows[0]!.id;
    const enfUser = userRes.rows[1]!.id;
    const catId = (
      await adminDb.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_categories WHERE slug = 'technology' LIMIT 1`,
      )
    ).rows[0]!.id;

    // Give enfUser an active blogs_and_forums restriction!
    await adminDb.pool.query(
      `INSERT INTO app.account_enforcements
         (user_id, enforcement_type, status, violation_category, severity_class, policy_reason,
          decision_ref, capability_restrictions, issued_by_user_id, starts_at, ends_at)
       VALUES ($1::uuid, 'temporary_mute', 'active', 'spam_abuse', 'moderate',
               'Blog spam enforcement', 'ENF-PHASE6-SCHED-1', '{"blockBlogsAndForums": true}'::jsonb,
               $2::uuid, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '24 hours')`,
      [enfUser, okUser],
    );

    const longBody =
      "Deep technical notes on static HTML layouts, semantic CSS grids, and accessible typography for personal websites. " +
      "Designing pages that feel expressive without sacrificing readability requires careful contrast checks, clean heading " +
      "hierarchy, and predictable keyboard navigation. In this article I share practical layout patterns using classic boxed " +
      "panels, monospaced chrome, and restrained accent colors that work reliably across desktop and mobile viewports.";

    for (const [slug, uid] of [
      ["due-ok-blog", okUser],
      ["due-enforced-blog", enfUser],
    ] as const) {
      const modRes = await adminDb.pool.query<{ id: string }>(
        `INSERT INTO app.moderation_items (content_type, external_ref_id, author_user_id, lifecycle_state, current_revision_number)
         VALUES ('blog', $2, $1::uuid, 'approved', 1)
         RETURNING id`,
        [uid, slug],
      );
      const bRes = await adminDb.pool.query<{ id: string }>(
        `INSERT INTO app.blogs
           (slug, author_user_id, category_id, title, excerpt, sanitized_html, plain_text,
            content_sha256, simhash64, visibility, comment_policy, status, quality_state,
            latest_revision_number, schedule_status, scheduled_publish_at)
         VALUES
           ($1, $2::uuid, $3::uuid, 'Scheduled Post', 'Excerpt', '<p>Body</p>', $4,
            'sha_s', '0000000000000002', 'public', 'everyone', 'scheduled', 'pending',
            1, 'scheduled', NOW() - INTERVAL '5 minutes')
         RETURNING id`,
        [slug, uid, catId, longBody],
      );
      await adminDb.pool.query(
        `INSERT INTO app.blog_revisions
           (blog_id, author_user_id, revision_number, title, category_id, raw_html, sanitized_html,
            plain_text, excerpt, content_sha256, simhash64, visibility, comment_policy, status, moderation_item_id)
         VALUES
           ($1::uuid, $2::uuid, 1, 'Scheduled Post', $3::uuid, '<p>Body</p>', '<p>Body</p>',
            $4, 'Excerpt', 'sha_s', '0000000000000002', 'public', 'everyone', 'pending_moderation', $5::uuid)`,
        [bRes.rows[0]!.id, uid, catId, longBody, modRes.rows[0]!.id],
      );
    }

    const schedWorker = new ScheduledPublicationWorker(
      workerDb,
      new BlogQualityWorker(workerDb, config),
    );
    const res = await schedWorker.processBatch(new Date());
    expect(res.published).toBe(1);
    expect(res.blocked).toBe(1);

    const checkRows = await adminDb.pool.query<{
      slug: string;
      status: string;
      schedule_status: string;
    }>(
      `SELECT slug, status, schedule_status FROM app.blogs WHERE slug IN ('due-ok-blog', 'due-enforced-blog') ORDER BY slug`,
    );
    const bySlug = Object.fromEntries(checkRows.rows.map((r) => [r.slug, r]));
    expect(bySlug["due-ok-blog"]!.status).toBe("published");
    expect(bySlug["due-enforced-blog"]!.schedule_status).toBe("schedule_blocked_enforcement");
  });

  it("EngagementFraudWorker detects coordinated kudos bursts and BulletinExpiryWorker expires past-due bulletins", async () => {
    const userRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.users (username, username_normalized, display_name, account_status)
       VALUES ('fraud_author', 'fraud_author', 'Fraud Author', 'active'),
              ('fraud_fan', 'fraud_fan', 'Fraud Fan', 'active')
       RETURNING id`,
    );
    const authorId = userRes.rows[0]!.id;
    const fanId = userRes.rows[1]!.id;
    const catId = (
      await adminDb.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_categories WHERE slug = 'music' LIMIT 1`,
      )
    ).rows[0]!.id;

    // Seed 15 blogs by author and 15 kudos by same fan within 1 hour
    for (let i = 0; i < 15; i++) {
      const bRes = await adminDb.pool.query<{ id: string }>(
        `INSERT INTO app.blogs (slug, author_user_id, category_id, title, status, visibility)
         VALUES ($1, $2::uuid, $3::uuid, 'Burst Blog', 'published', 'public')
         RETURNING id`,
        [`burst-blog-${i}`, authorId, catId],
      );
      await adminDb.pool.query(
        `INSERT INTO app.blog_kudos (user_id, blog_id, author_user_id) VALUES ($1::uuid, $2::uuid, $3::uuid)`,
        [fanId, bRes.rows[0]!.id, authorId],
      );
    }

    const fraudWorker = new EngagementFraudWorker(workerDb);
    const fRes = await fraudWorker.processBatch(new Date());
    expect(fRes.signalsRaised).toBe(1);

    // Seed an expired bulletin
    await adminDb.pool.query(
      `INSERT INTO app.bulletins (author_user_id, subject, body_text, visibility, status, expires_at)
       VALUES ($1::uuid, 'Expired Subject', 'Expired body', 'public', 'published', NOW() - INTERVAL '10 minutes')`,
      [authorId],
    );

    const expWorker = new BulletinExpiryWorker(workerDb);
    const eRes = await expWorker.processBatch(new Date());
    expect(eRes.expiredCount).toBe(1);
  });

  it("Stage 1 regressions: excludes minor/unverified authors from ranking snapshots & detects reciprocal kudos rings and toggle churn", async () => {
    const usersRes = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.users (username, username_normalized, display_name, account_status)
       VALUES ('minor_blogger', 'minor_blogger', 'Minor Blogger', 'active'),
              ('ring_user_a', 'ring_user_a', 'Ring A', 'active'),
              ('ring_user_b', 'ring_user_b', 'Ring B', 'active')
       RETURNING id`,
    );
    const minorId = usersRes.rows[0]!.id;
    const ringA = usersRes.rows[1]!.id;
    const ringB = usersRes.rows[2]!.id;
    await adminDb.pool.query(
      `INSERT INTO app.user_age_state (user_id, date_of_birth, age_eligibility, age_band)
       VALUES ($1::uuid, '2009-05-15', 'eligible_16_plus', 'minor_16_17'),
              ($2::uuid, '1992-05-15', 'eligible_16_plus', 'adult'),
              ($3::uuid, '1993-05-15', 'eligible_16_plus', 'adult')`,
      [minorId, ringA, ringB],
    );
    const catId = (
      await adminDb.pool.query<{ id: string }>(
        `SELECT id FROM app.blog_categories WHERE slug = 'music' LIMIT 1`,
      )
    ).rows[0]!.id;

    // 1. Minor's public blog must NEVER enter blog_ranking_snapshots (C-7 / H-12)
    const minorBlog = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.blogs (slug, author_user_id, category_id, title, status, visibility, quality_state, quality_score, published_at)
       VALUES ('minor-blog-hidden', $1::uuid, $2::uuid, 'Minor Blog', 'published', 'public', 'approved_discoverable', 85, NOW() - INTERVAL '1 hour')
       RETURNING id`,
      [minorId, catId],
    );
    const rankingWorker = new BlogRankingWorker(workerDb);
    await rankingWorker.processBatch(new Date());
    const snapCheck = await adminDb.pool.query(
      `SELECT 1 FROM app.blog_ranking_snapshots WHERE blog_id = $1::uuid`,
      [minorBlog.rows[0]!.id],
    );
    expect(snapCheck.rows).toHaveLength(0);

    // 2. Reciprocal Kudos ring (A gives >=3 kudos to B AND B gives >=3 kudos to A within 24h)
    const blogIdsA: string[] = [];
    const blogIdsB: string[] = [];
    for (let i = 0; i < 3; i++) {
      const aB = await adminDb.pool.query<{ id: string }>(
        `INSERT INTO app.blogs (slug, author_user_id, category_id, title, status, visibility)
         VALUES ($1, $2::uuid, $3::uuid, 'Ring A Blog', 'published', 'public') RETURNING id`,
        [`ring-a-${i}`, ringA, catId],
      );
      const bB = await adminDb.pool.query<{ id: string }>(
        `INSERT INTO app.blogs (slug, author_user_id, category_id, title, status, visibility)
         VALUES ($1, $2::uuid, $3::uuid, 'Ring B Blog', 'published', 'public') RETURNING id`,
        [`ring-b-${i}`, ringB, catId],
      );
      blogIdsA.push(aB.rows[0]!.id);
      blogIdsB.push(bB.rows[0]!.id);
      await adminDb.pool.query(
        `INSERT INTO app.blog_kudos (user_id, blog_id, author_user_id) VALUES ($1::uuid, $2::uuid, $3::uuid), ($3::uuid, $4::uuid, $1::uuid)`,
        [ringA, bB.rows[0]!.id, ringB, aB.rows[0]!.id],
      );
    }

    // 3. Kudos toggle churn (>=6 add/remove toggles on same blog in 1 hour)
    for (let i = 0; i < 6; i++) {
      await adminDb.pool.query(
        `INSERT INTO app.blog_kudos_toggle_events (blog_id, user_id, action) VALUES ($1::uuid, $2::uuid, $3)`,
        [blogIdsA[0]!, ringB, i % 2 === 0 ? "add" : "remove"],
      );
    }

    const fraudWorker = new EngagementFraudWorker(workerDb);
    const fRes = await fraudWorker.processBatch(new Date());
    expect(fRes.signalsRaised).toBeGreaterThanOrEqual(2);

    const sigTypes = await adminDb.pool.query<{ signal_type: string }>(
      `SELECT signal_type FROM app.blog_engagement_fraud_signals`,
    );
    expect(sigTypes.rows.map((r) => r.signal_type)).toEqual(
      expect.arrayContaining(["reciprocal_ring", "burst_velocity"]),
    );
  });
});
