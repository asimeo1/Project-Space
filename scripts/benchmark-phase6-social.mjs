#!/usr/bin/env node
/**
 * Phase 6 Bounded Local Workstation Benchmarks
 *
 * IMPORTANT: Results are LOCAL WORKSTATION BASELINES ONLY (disposable Docker PG + local CPU)
 * and MUST NOT be cited as production SLA or capacity guarantees.
 */
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import {
  sanitizeBlogHtml,
  assessBlogQuality,
  SyntheticLocalBlogQualityProvider,
  extractHashtags,
} from "../packages/moderation/src/index.ts";

const requireFromDb = createRequire(new URL("../packages/db/package.json", import.meta.url));
const pg = requireFromDb("pg");

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  return {
    n: sorted.length,
    p50Ms: Number(p50.toFixed(3)),
    p95Ms: Number(p95.toFixed(3)),
    maxMs: Number(max.toFixed(3)),
  };
}

async function bench(label, iterations, fn) {
  // Warmup
  for (let i = 0; i < 5; i += 1) await fn();
  const samples = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  return { label, ...stats(samples) };
}

const SAMPLE_BLOG_HTML = `
<h2>Building Accessible Retro Layouts in 2026</h2>
<p>Early web spaces encouraged real creative ownership. Today we combine <strong>clean semantic HTML</strong>,
<em>predictable CSS grids</em>, and strict <code>parse5</code> sanitization so every profile and essay remains safe.</p>
<script>alert('xss')</script>
<blockquote>Good design lets readers focus on writing without noisy trackers.</blockquote>
<ul><li>Use clear headings and generous contrast.</li><li>Keep tables structured and readable.</li></ul>
<p>Check out <a href="https://instagram.com/projectspace">our archive</a> and share notes with #retro #webdesign.</p>
`;

const SAMPLE_SPAM_TEXT = "buy kudos4kudos xp farm click click click ".repeat(30);

async function main() {
  const provider = new SyntheticLocalBlogQualityProvider();
  const results = [];

  results.push(
    await bench("sanitizeBlogHtml (rich essay + XSS strip)", 60, () => {
      sanitizeBlogHtml(SAMPLE_BLOG_HTML);
    }),
  );

  results.push(
    await bench("extractHashtags (NFKC normalization)", 60, () => {
      extractHashtags("Retro CSS #WebDesign #2000sWeb #HTML_CSS #RetroGaming #IndieMusic");
    }),
  );

  const sanitizedEssay = sanitizeBlogHtml(SAMPLE_BLOG_HTML);
  const sanitizedSpam = sanitizeBlogHtml(`<p>${SAMPLE_SPAM_TEXT}</p>`);

  results.push(
    await bench("assessBlogQuality (essay, deterministic + synthetic)", 40, async () => {
      await assessBlogQuality(
        {
          title: "Building Accessible Retro Layouts in 2026",
          plainText: sanitizedEssay.plainText,
          categorySlug: "web-html-and-css",
          categoryName: "Web, HTML and CSS",
          qualityProfileKey: "technical_guide",
          hashtags: ["retro", "webdesign"],
          extractedLinkCount: sanitizedEssay.extractedLinks.length,
          wordCount: sanitizedEssay.wordCount,
          contentSha256: sanitizedEssay.contentSha256,
          simhash64: sanitizedEssay.simhash64,
          recentAuthorSubmissionsLastHour: 1,
        },
        provider,
      );
    }),
  );

  results.push(
    await bench("assessBlogQuality (confirmed spam pre-filter)", 40, async () => {
      await assessBlogQuality(
        {
          title: "KUDOS4KUDOS CLICK HERE",
          plainText: sanitizedSpam.plainText,
          categorySlug: "general",
          categoryName: "General",
          qualityProfileKey: "discussion",
          hashtags: [],
          extractedLinkCount: 0,
          wordCount: sanitizedSpam.wordCount,
          contentSha256: sanitizedSpam.contentSha256,
          simhash64: sanitizedSpam.simhash64,
          recentAuthorSubmissionsLastHour: 10,
        },
        provider,
      );
    }),
  );

  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    results.push(
      await bench("PG: feed keyset query (app.posts)", 50, async () => {
        await pool.query(
          `SELECT p.id, p.author_user_id, p.body_text, p.created_at
           FROM app.posts p
           WHERE p.status = 'published' AND p.deleted_at IS NULL AND p.visibility = 'public'
           ORDER BY p.created_at DESC, p.id DESC
           LIMIT 20`,
        );
      }),
    );

    results.push(
      await bench("PG: blog Top Entries join (blogs + snapshots + categories)", 50, async () => {
        await pool.query(
          `SELECT b.id, b.slug, b.title, bc.slug AS category_slug, COALESCE(rs.score, 0) AS score
           FROM app.blogs b
           INNER JOIN app.blog_categories bc ON bc.id = b.category_id
           LEFT JOIN app.blog_ranking_snapshots rs
             ON rs.blog_id = b.id AND rs.timeframe = 'week' AND rs.category_id IS NULL
           WHERE b.status = 'published' AND b.deleted_at IS NULL AND b.visibility = 'public'
           ORDER BY COALESCE(rs.score, 0) DESC, b.published_at DESC
           LIMIT 20`,
        );
      }),
    );

    results.push(
      await bench("PG: blog full-text search (tsvector GIN)", 50, async () => {
        await pool.query(
          `SELECT id, slug, title
           FROM app.blogs
           WHERE status = 'published' AND deleted_at IS NULL
             AND search_tsv @@ plainto_tsquery('simple', 'retro web design')
           LIMIT 20`,
        );
      }),
    );

    results.push(
      await bench("PG: active bulletins board query", 50, async () => {
        await pool.query(
          `SELECT id, author_user_id, subject, expires_at
           FROM app.bulletins
           WHERE status = 'published' AND deleted_at IS NULL AND expires_at > NOW()
           ORDER BY published_at DESC
           LIMIT 20`,
        );
      }),
    );
  } finally {
    await pool.end();
  }

  console.log("\n=== Phase 6 Bounded Local Workstation Benchmarks ===");
  console.log(
    "DISCLAIMER: Local workstation baseline only — NOT a production capacity guarantee.\n",
  );
  console.table(results);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
