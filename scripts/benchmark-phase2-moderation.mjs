#!/usr/bin/env node
/**
 * Phase 2 Section 22: Bounded Local Performance & Reliability Measurement Script.
 *
 * Measures local workstation execution latency for:
 *  - Text-filtering engine (normal + worst-case 64 KiB obfuscated Unicode input)
 *  - Universal link allowlist validation (plain text + HTML/CSS extraction)
 *  - Sharp image sanitization, EXIF stripping & derivative generation (JPEG -> WebP)
 *  - S3Mock storage PUT / HEAD / GET / DELETE operations
 *
 * IMPORTANT: These are local workstation measurements against synthetic adapters
 * and S3Mock. They are NOT production capacity estimates or real external AI provider benchmarks.
 */
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import {
  DEFAULT_LINK_ALLOWLIST_ENTRIES,
  evaluateLinkPolicy,
  evaluateTextFilters,
  inspectAndSanitizeImage,
  S3MediaStorageClient,
  SYNTHETIC_BASELINE_POLICY_RULES,
} from "../packages/moderation/src/index.ts";

const requireFromModeration = createRequire(
  new URL("../packages/moderation/package.json", import.meta.url),
);
const sharp = requireFromModeration("sharp");

function summarize(name, samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const avg = sorted.reduce((s, v) => s + v, 0) / sorted.length;
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  return {
    benchmark: name,
    iterations: sorted.length,
    avgMs: Number(avg.toFixed(3)),
    p50Ms: Number(p50.toFixed(3)),
    p95Ms: Number(p95.toFixed(3)),
    maxMs: Number(max.toFixed(3)),
  };
}

async function main() {
  const results = [];

  // 1. Text filter — ordinary post (500 iterations)
  {
    const samples = [];
    const text =
      "Oh shit, check out my new early-2000s CSS layout and playlist! Really stoked about this.";
    for (let i = 0; i < 500; i += 1) {
      const t0 = performance.now();
      evaluateTextFilters({
        text,
        language: "en",
        dictionaryVersion: "bench-v1",
        rules: SYNTHETIC_BASELINE_POLICY_RULES,
      });
      samples.push(performance.now() - t0);
    }
    results.push(summarize("text_filter_normal_post", samples));
  }

  // 2. Text filter — worst-case 65 KiB obfuscated Unicode / zero-width / repeated chars (50 iterations)
  {
    const samples = [];
    const huge = ("а\u200Bb\u200Cc!!! 1337 fffuuuuckkk " + "x".repeat(60)).repeat(1200);
    for (let i = 0; i < 50; i += 1) {
      const t0 = performance.now();
      evaluateTextFilters({
        text: huge,
        language: "en",
        dictionaryVersion: "bench-v1",
        rules: SYNTHETIC_BASELINE_POLICY_RULES,
      });
      samples.push(performance.now() - t0);
    }
    results.push(summarize("text_filter_worst_case_64k_unicode_bounded", samples));
  }

  // 3. Universal link policy — text + HTML/CSS extraction (500 iterations)
  {
    const samples = [];
    const mixed =
      'Follow https://instagram.com/retro and https://www.tiktok.com/@space vs <a href="https://bit.ly/x">link</a> style="background:url(https://evil.example/p.gif)"';
    for (let i = 0; i < 500; i += 1) {
      const t0 = performance.now();
      evaluateLinkPolicy({
        content: mixed,
        context: "layout_html_css",
        allowlistEntries: DEFAULT_LINK_ALLOWLIST_ENTRIES,
        officialPlatformHosts: [],
      });
      samples.push(performance.now() - t0);
    }
    results.push(summarize("url_allowlist_and_html_css_extraction", samples));
  }

  // 4. Sharp image sanitization + EXIF strip + display/thumbnail WebP derivatives (10 iterations)
  {
    const sampleJpeg = await sharp({
      create: { width: 1280, height: 960, channels: 3, background: { r: 30, g: 90, b: 150 } },
    })
      .withMetadata({ exif: { IFD0: { Make: "BenchCam", ImageDescription: "EXIF_BENCH" } } })
      .jpeg({ quality: 85 })
      .toBuffer();

    const samples = [];
    for (let i = 0; i < 10; i += 1) {
      const t0 = performance.now();
      await inspectAndSanitizeImage({
        buffer: sampleJpeg,
        declaredMime: "image/jpeg",
      });
      samples.push(performance.now() - t0);
    }
    results.push(summarize("media_sharp_sanitize_1280x960_jpeg_to_2_webp", samples));

    // 5. Local S3Mock PUT -> HEAD -> GET -> DELETE roundtrip (10 iterations)
    const storage = new S3MediaStorageClient({
      endpoint: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090",
      region: "us-east-1",
      accessKeyId: "local_dev_only_s3",
      secretAccessKey: "local_dev_only_s3_secret",
      bucketQuarantine: "quarantine",
      bucketApproved: "approved",
      forcePathStyle: true,
    });
    const health = await storage.checkHealth();
    if (health.reachable) {
      const s3Samples = [];
      for (let i = 0; i < 10; i += 1) {
        const key = `bench/test-${Date.now()}-${i}.jpg`;
        const t0 = performance.now();
        await storage.putObject({
          bucket: "quarantine",
          objectKey: key,
          body: sampleJpeg,
          contentType: "image/jpeg",
        });
        await storage.headObject({ bucket: "quarantine", objectKey: key });
        await storage.getObjectBuffer({ bucket: "quarantine", objectKey: key });
        await storage.deleteObject({ bucket: "quarantine", objectKey: key });
        s3Samples.push(performance.now() - t0);
      }
      results.push(summarize("s3mock_put_head_get_delete_roundtrip", s3Samples));
    }
    storage.close();
  }

  console.log(
    JSON.stringify(
      {
        disclaimer:
          "Bounded local workstation measurements using synthetic adapters and local S3Mock. Not real external AI provider latency or production capacity.",
        measuredAt: new Date().toISOString(),
        results,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
