#!/usr/bin/env node
/**
 * Argon2id parameter benchmark for Node.js 22.14.0 (Phase 1C Stage 1C.1).
 * Measures single-hash latency, memory RSS delta, and concurrent throughput under a bounded cap.
 */
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";

const requireFromApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { Algorithm, Version, hash, verify } = requireFromApi("@node-rs/argon2");

const profiles = [
  { label: "OWASP floor (19 MiB, t=2, p=1)", memoryCost: 19_456, timeCost: 2, parallelism: 1 },
  { label: "Mid profile (46 MiB, t=2, p=1)", memoryCost: 47_104, timeCost: 2, parallelism: 1 },
  { label: "Proposed default (64 MiB, t=3, p=1)", memoryCost: 65_536, timeCost: 3, parallelism: 1 },
];

const ITERATIONS = 5;
const CONCURRENCY = 4;

async function runProfile(profile) {
  const times = [];
  const rssBefore = process.memoryUsage().rss;
  let lastHash = "";

  for (let i = 0; i < ITERATIONS; i += 1) {
    const t0 = performance.now();
    lastHash = await hash("correct-horse-battery-staple-2005", {
      algorithm: Algorithm.Argon2id,
      version: Version.V0x13,
      memoryCost: profile.memoryCost,
      timeCost: profile.timeCost,
      parallelism: profile.parallelism,
      outputLen: 32,
      salt: randomBytes(16),
    });
    times.push(performance.now() - t0);
  }

  const tv0 = performance.now();
  const verified = await verify(lastHash, "correct-horse-battery-staple-2005");
  const verifyMs = performance.now() - tv0;

  const tc0 = performance.now();
  await Promise.all(
    Array.from({ length: CONCURRENCY }, () =>
      verify(lastHash, "correct-horse-battery-staple-2005"),
    ),
  );
  const concurrentMs = performance.now() - tc0;
  const rssAfter = process.memoryUsage().rss;

  times.sort((a, b) => a - b);
  const meanMs = times.reduce((a, b) => a + b, 0) / times.length;
  const p95Ms = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))];

  return {
    label: profile.label,
    verified,
    meanHashMs: Number(meanMs.toFixed(1)),
    p95HashMs: Number(p95Ms.toFixed(1)),
    verifyMs: Number(verifyMs.toFixed(1)),
    concurrent4Ms: Number(concurrentMs.toFixed(1)),
    rssDeltaMiB: Number(((rssAfter - rssBefore) / (1024 * 1024)).toFixed(1)),
    rssPeakApproxMiB: Number((rssAfter / (1024 * 1024)).toFixed(1)),
  };
}

const results = [];
for (const p of profiles) {
  results.push(await runProfile(p));
}
console.log(
  JSON.stringify(
    {
      nodeVersion: process.version,
      platform: `${process.platform}/${process.arch}`,
      iterations: ITERATIONS,
      concurrency: CONCURRENCY,
      results,
    },
    null,
    2,
  ),
);
