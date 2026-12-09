#!/usr/bin/env node
/**
 * Phase 4 Local Bounded Performance Benchmark for Profile Studio AST Engine.
 * Measures p50/p95 latency (ms) across sanitization, compilation, bidirectional sync, and SpaceHey import.
 * Run with: pnpm --filter @retro-social/moderation exec tsx ../../scripts/benchmark-phase4-studio.mjs
 */
import { performance } from "node:perf_hooks";
import { createDefaultProfileLayoutDocument } from "../packages/shared/src/index.ts";
import {
  analyzeSpaceHeyImport,
  compileLayoutForSandbox,
  generateLayoutSource,
  sanitizeStudioCss,
  sanitizeStudioHtml,
  syncCodeToDocument,
} from "../packages/moderation/src/index.ts";

function benchmark(name, iterations, fn) {
  // Warmup
  for (let i = 0; i < 5; i += 1) fn();
  const times = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const p50 = times[Math.floor(times.length * 0.5)];
  const p95 = times[Math.floor(times.length * 0.95)];
  const max = times[times.length - 1];
  console.log(
    `${name.padEnd(36)} | n=${String(iterations).padStart(3)} | p50=${p50.toFixed(2)}ms | p95=${p95.toFixed(2)}ms | max=${max.toFixed(2)}ms`,
  );
  return { name, p50, p95, max };
}

const doc = createDefaultProfileLayoutDocument();
const generated = generateLayoutSource(doc);

const adversarialHtml =
  generated.html +
  `\n<script>alert(1)</script><iframe src="https://evil.test"></iframe><form><input type="password"></form>`.repeat(
    10,
  );
const adversarialCss =
  generated.css +
  `\n@import url("https://evil.test/x.css"); nav { display: none !important; } .ps-box { \\70 osition: \\66 ixed; z-index: 99999; margin-top: -100px; }`.repeat(
    10,
  );
const spaceheySample = `<style>
  @import url("https://fonts.googleapis.com/css2?family=VT323");
  body { background-color: #140f1a; color: #f3e8ff; font-family: "Courier New", monospace; }
  main { background-color: #1f1729; }
  nav .links { display: none !important; }
  .blurbs .heading { background-color: #9333ea; }
  .profile-info { border: 2px dashed #c084fc; background-image: url("https://cdn.external.test/bg.gif"); }
</style><div class="zine"><script>alert(1)</script><p>Retro SpaceHey Bio</p></div>`;

console.log("=== Phase 4 Profile Studio AST Engine Local Benchmark ===");
const results = [
  benchmark("sanitizeStudioHtml (adversarial)", 50, () => sanitizeStudioHtml(adversarialHtml)),
  benchmark("sanitizeStudioCss (adversarial)", 50, () => sanitizeStudioCss(adversarialCss)),
  benchmark("compileLayoutForSandbox (full)", 50, () => compileLayoutForSandbox(doc)),
  benchmark("syncCodeToDocument (roundtrip)", 50, () =>
    syncCodeToDocument(generated.html, generated.css, doc),
  ),
  benchmark("analyzeSpaceHeyImport", 50, () => analyzeSpaceHeyImport(spaceheySample)),
];

const worstP95 = Math.max(...results.map((r) => r.p95));
console.log(`=== Worst p95: ${worstP95.toFixed(2)}ms (budget < 150ms) ===`);
if (worstP95 > 150) {
  process.exit(1);
}
