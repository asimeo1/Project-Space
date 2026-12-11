import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const VAULT_SUBDIRECTORIES = [
  "references",
  "briefs",
  "inbox",
  "masters",
  "blender",
  "vectors",
  "characters",
  "animations",
  "licensed-sources",
  "licenses",
  "tmp",
  "derivatives",
  "contact-sheets",
  "reviews",
  "rejected",
  "versions",
];

/**
 * Resolves the private master artwork vault directory outside the application Git repository.
 * Refuses any path inside the Git working tree to prevent large master binaries from entering Git history.
 */
export function resolveVaultDir(env = process.env) {
  const configured = env.THEME_MASTER_VAULT_DIR?.trim();
  const candidate = configured
    ? path.resolve(configured)
    : path.resolve(REPO_ROOT, "..", "project-space-theme-master-vault");

  const relToRepo = path.relative(REPO_ROOT, candidate);
  if (relToRepo === "" || (!relToRepo.startsWith("..") && !path.isAbsolute(relToRepo))) {
    throw new Error(
      `THEME_MASTER_VAULT_DIR ("${candidate}") MUST be outside the application Git repository ("${REPO_ROOT}").`,
    );
  }
  return candidate;
}

/**
 * Queries real filesystem free space using `df -k` on the closest existing ancestor directory.
 */
export function getFreeDiskGiB(targetPath) {
  let probe = path.resolve(targetPath);
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  const out = execFileSync("df", ["-k", probe], { encoding: "utf8" }).trim().split("\n");
  const last = out[out.length - 1] ?? "";
  const parts = last.trim().split(/\s+/);
  const availKiB = Number(parts[3] ?? 0);
  if (!Number.isFinite(availKiB) || availKiB <= 0) {
    return 0;
  }
  return Number((availKiB / (1024 * 1024)).toFixed(2));
}

export function assertSafeFreeSpace(targetPath, requiredMinFreeGiB = 10) {
  const freeGiB = getFreeDiskGiB(targetPath);
  if (freeGiB < requiredMinFreeGiB) {
    throw new Error(
      `Storage safeguard triggered for "${targetPath}": only ${freeGiB} GiB free (minimum required: ${requiredMinFreeGiB} GiB). Mount an external SSD or free space before writing large master assets.`,
    );
  }
  return freeGiB;
}

export function initMasterVault(vaultDir, opts = {}) {
  const minFreeGiB = Number(opts.minFreeGiB ?? process.env.THEME_VAULT_MIN_FREE_GB ?? 10);
  const freeGiB = assertSafeFreeSpace(vaultDir, minFreeGiB);
  fs.mkdirSync(vaultDir, { recursive: true });
  for (const sub of VAULT_SUBDIRECTORIES) {
    fs.mkdirSync(path.join(vaultDir, sub), { recursive: true });
  }
  const manifestPath = path.join(vaultDir, "VAULT_MANIFEST.json");
  const manifest = {
    schemaVersion: "1.0.0",
    createdOrVerifiedAt: new Date().toISOString(),
    vaultDir,
    freeDiskGiBAtInit: freeGiB,
    minFreeDiskSafeguardGiB: minFreeGiB,
    subdirectories: VAULT_SUBDIRECTORIES,
    gitIsolationPolicy: "NEVER commit master vault files into ordinary application Git history.",
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}

export function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Computes a 64-bit difference hash (dHash) from an image buffer using sharp (9x8 grayscale).
 * Used strictly to FLAG suspicious near-duplicates for human review — NEVER to blindly
 * auto-reject legitimate animation poses or coordinated component variants.
 */
export async function computeDHashHex(sharpModule, inputBuffer) {
  const { data } = await sharpModule(inputBuffer)
    .greyscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = "";
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x] ?? 0;
      const right = data[y * 9 + x + 1] ?? 0;
      bits += left > right ? "1" : "0";
    }
  }
  return BigInt("0b" + bits)
    .toString(16)
    .padStart(16, "0");
}

export function hammingDistanceHex64(hashA, hashB) {
  let diff = BigInt("0x" + hashA) ^ BigInt("0x" + hashB);
  let count = 0;
  while (diff > 0n) {
    count += Number(diff & 1n);
    diff >>= 1n;
  }
  return count;
}

/**
 * Evaluates seamless tile border continuity by comparing opposite edge pixel rows/columns.
 * Lower mean absolute difference (0..255) means cleaner seamless wrapping.
 */
export async function measureSeamlessContinuity(sharpModule, inputBuffer) {
  const { data, info } = await sharpModule(inputBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  let horizDiff = 0;
  for (let y = 0; y < height; y++) {
    const leftIdx = (y * width + 0) * channels;
    const rightIdx = (y * width + (width - 1)) * channels;
    for (let c = 0; c < 3; c++) {
      horizDiff += Math.abs((data[leftIdx + c] ?? 0) - (data[rightIdx + c] ?? 0));
    }
  }
  let vertDiff = 0;
  for (let x = 0; x < width; x++) {
    const topIdx = x * channels;
    const botIdx = ((height - 1) * width + x) * channels;
    for (let c = 0; c < 3; c++) {
      vertDiff += Math.abs((data[topIdx + c] ?? 0) - (data[botIdx + c] ?? 0));
    }
  }
  const meanHoriz = horizDiff / Math.max(1, height * 3);
  const meanVert = vertDiff / Math.max(1, width * 3);
  return {
    width,
    height,
    meanHorizontalEdgeDelta: Number(meanHoriz.toFixed(2)),
    meanVerticalEdgeDelta: Number(meanVert.toFixed(2)),
    passesSeamlessHeuristic: meanHoriz < 24 && meanVert < 24,
  };
}

/**
 * Generates a self-contained HTML contact sheet displaying alpha-checkerboard previews,
 * dimensions, byte weights, SHA-256 prefixes, license/provenance, and review status.
 */
export function writeContactSheetHtml(outputPath, title, items) {
  const cards = items
    .map((item) => {
      const flagBadge = item.similarityFlag
        ? `<div class="flag">SIMILARITY FLAG: review vs ${item.similarityFlag.matchedAssetKey} (dHash dist=${item.similarityFlag.hammingDistance})</div>`
        : "";
      const imgSrc = item.previewDataUri ?? item.relativePreviewPath ?? "";
      return `
      <article class="card">
        <div class="preview">
          ${imgSrc ? `<img src="${imgSrc}" alt="${escapeHtml(item.altText || item.assetKey)}" />` : `<span>(no preview)</span>`}
        </div>
        <div class="meta">
          <strong>${escapeHtml(item.assetKey)}</strong>
          <div>Theme: <code>${escapeHtml(item.themeKey)}</code> · Slot: <code>${escapeHtml(item.slot)}</code></div>
          <div>${item.width ?? "?"}×${item.height ?? "?"} · ${(item.byteLength / 1024).toFixed(1)} KB · <code>${escapeHtml(item.mimeType)}</code></div>
          <div>SHA-256: <code>${escapeHtml(item.sha256.slice(0, 16))}…</code></div>
          <div>License: <code>${escapeHtml(item.licenseSpdx)}</code> · Lane: <code>${escapeHtml(item.productionLane)}</code></div>
          <div>Status: <span class="status">${escapeHtml(item.visualReviewStatus)}</span> · Distinct Original: <strong>${item.countsAsDistinctOriginal ? "YES" : "NO (variant)"}</strong></div>
          ${flagBadge}
        </div>
      </article>`;
    })
    .join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 20px; background: #141820; color: #e8eef5; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  .sub { color: #9fb0c5; font-size: 13px; margin-bottom: 18px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
  .card { background: #1d2430; border: 1px solid #354257; border-radius: 6px; overflow: hidden; }
  .preview {
    height: 170px; display: flex; align-items: center; justify-content: center; padding: 10px;
    background-image: linear-gradient(45deg, #2b3442 25%, transparent 25%),
      linear-gradient(-45deg, #2b3442 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #2b3442 75%),
      linear-gradient(-45deg, transparent 75%, #2b3442 75%);
    background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0;
  }
  .preview img { max-width: 100%; max-height: 150px; object-fit: contain; }
  .meta { padding: 10px 12px; font-size: 12px; line-height: 1.5; }
  code { background: #0f141c; padding: 1px 4px; border-radius: 3px; }
  .status { color: #ffd166; font-weight: 700; }
  .flag { margin-top: 6px; padding: 4px 6px; background: #4a2810; color: #ffcf8b; border-radius: 4px; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="sub">Generated ${new Date().toISOString()} · ${items.length} assets · All unreviewed assets remain <code>pending_owner_review</code> (never auto-approved).</div>
  <section class="grid">${cards}</section>
</body>
</html>`;

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, "utf8");
}

function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
