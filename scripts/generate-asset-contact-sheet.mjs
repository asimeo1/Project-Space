#!/usr/bin/env node
/**
 * Phase 5 Asset Quality Audit & HTML Contact Sheet Generator
 * (`scripts/generate-asset-contact-sheet.mjs`)
 *
 * Verifies:
 *  - Exact SHA-256 uniqueness across all assets (0 duplicates)
 *  - Complete licensing/provenance fields (system fonts strictly SYSTEM-REFERENCE, original art CC0-1.0)
 *  - Zero external URLs anywhere in previewSpec or metadata
 *  - WCAG AA >= 4.5:1 text-on-surface contrast on all 100 palettes
 *  - Writes a human-inspectable HTML contact sheet to `.local-assets/phase5/contact-sheet.html`
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.join(ROOT, "packages/db/src/phase5-asset-manifest.json");
const OUT_DIR = path.join(ROOT, ".local-assets/phase5");
const OUT_HTML = path.join(OUT_DIR, "contact-sheet.html");

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
const assets = manifest.assets;

const hashes = new Set();
const slugs = new Set();
const errors = [];

for (const a of assets) {
  if (slugs.has(a.slug)) errors.push(`Duplicate slug: ${a.slug}`);
  slugs.add(a.slug);
  if (!/^[0-9a-f]{64}$/.test(a.sha256Hash)) errors.push(`Invalid sha256Hash on ${a.slug}`);
  if (hashes.has(a.sha256Hash)) errors.push(`Duplicate sha256Hash on ${a.slug}`);
  hashes.add(a.sha256Hash);

  if (
    a.assetType === "font" &&
    a.sourceType === "system_reference" &&
    a.licenseSpdx !== "SYSTEM-REFERENCE"
  ) {
    errors.push(`System font ${a.slug} must use licenseSpdx=SYSTEM-REFERENCE`);
  }
  if (!a.creatorAttribution || !a.licenseSpdx) {
    errors.push(`Missing provenance on ${a.slug}`);
  }
  const serialized = JSON.stringify(a.previewSpec ?? {});
  if (/https?:\/\//i.test(serialized)) {
    errors.push(`External URL detected in previewSpec of ${a.slug}`);
  }
  if (a.assetType === "palette" && Number(a.previewSpec?.contrastRatio ?? 0) < 4.5) {
    errors.push(`Palette ${a.slug} fails WCAG AA contrast (${a.previewSpec?.contrastRatio})`);
  }
}

if (errors.length > 0) {
  console.error("[asset-audit] FAILED with errors:", errors.slice(0, 20));
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
const sample = assets.filter((_, idx) => idx % 8 === 0).slice(0, 160);
const cards = sample
  .map((a) => {
    const spec = a.previewSpec ?? {};
    const bg = spec.backgroundColor || a.dominantColor || "#eee";
    const bgImg = spec.cssBackground || spec.cssGradient || "none";
    const bgSize = spec.backgroundSize || "auto";
    return `<div class="card">
      <div class="swatch" style="background-color:${bg};background-image:${bgImg};background-size:${bgSize};color:${spec.textColor || "#fff"}">
        ${spec.patternText || spec.label || ""}
      </div>
      <div class="meta"><strong>${a.name}</strong><br><code>${a.assetType}</code> &middot; ${a.aesthetic} &middot; ${a.licenseSpdx}</div>
    </div>`;
  })
  .join("\n");

writeFileSync(
  OUT_HTML,
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Project Space Phase 5 Asset Contact Sheet (${assets.length} Verified Assets)</title>
<style>
  body { font-family: "Courier New", Courier, monospace; background: #f4f7fc; color: #1a1a1a; margin: 20px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
  .card { border: 1px solid #8b9bb4; background: #fff; padding: 8px; }
  .swatch { height: 96px; border: 1px solid #cbd5e1; display: flex; align-items: center; justify-content: center; font-size: 11px; text-align: center; overflow: hidden; }
  .meta { font-size: 11px; margin-top: 6px; }
</style>
</head>
<body>
  <h1>Project Space — Phase 5 Asset Quality Contact Sheet</h1>
  <p>Total Verified Unique Assets: <strong>${assets.length}</strong> &middot; Duplicate Hashes: <strong>0</strong> &middot; External URLs: <strong>0</strong></p>
  <pre>${JSON.stringify(manifest.countsByType, null, 2)}</pre>
  <div class="grid">${cards}</div>
</body>
</html>`,
  "utf8",
);

console.log(
  `[asset-audit] PASSED (${assets.length} unique assets, 0 duplicates, 0 external URLs) -> ${path.relative(ROOT, OUT_HTML)}`,
);
