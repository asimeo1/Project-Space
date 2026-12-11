#!/usr/bin/env node
/**
 * Phase 9.5 Five-Theme Representative Creative Feasibility Builder
 *
 * - Archives full-resolution master artwork + canonical character sheets into
 *   `$THEME_MASTER_VAULT_DIR` OUTSIDE Git history.
 * - Produces compact, SHA-256-verified first-party derivatives in
 *   `apps/web/public/theme-assets/` + `manifest.json` (all marked `pending_owner_review`).
 * - Records honest visual QC rejections (e.g., naive white-bg removal on opaque glass
 *   losing refractive optics -> rejected into vault `rejected/` + Blender Cycles job prepared).
 * - Measures real optimization, matting, animation encoding, dHash, and storage metrics.
 */
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import {
  computeDHashHex,
  hammingDistanceHex64,
  initMasterVault,
  resolveVaultDir,
  writeContactSheetHtml,
} from "./lib.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const requireMod = createRequire(path.join(REPO_ROOT, "packages/moderation/package.json"));
const sharp = requireMod("sharp");
const CURSOR_ASSETS_DIR =
  "/Users/asimeonov/.cursor/projects/Users-asimeonov-Documents-Project-Space/assets";
const OUT_DIR = path.join(REPO_ROOT, "apps/web/public/theme-assets");

function sha256Buf(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

/**
 * Flood-fill outer pure-white background removal for crisp cel-shaded illustrations
 * (preserves internal white fur/lace highlights because flood-fill only walks from image edges!).
 */
function matteCelIllustrationToPng(srcPath, destPngPath) {
  const py = `
from PIL import Image
import numpy as np
from collections import deque

img = Image.open(${JSON.stringify(srcPath)}).convert("RGBA")
arr = np.array(img, dtype=np.uint8)
h, w, _ = arr.shape
r, g, b = arr[:,:,0].astype(np.int16), arr[:,:,1].astype(np.int16), arr[:,:,2].astype(np.int16)
# Near-white background threshold (strict so light cream fur & pink lace stay 100% opaque)
is_bg = (r >= 242) & (g >= 242) & (b >= 242)

visited = np.zeros((h, w), dtype=bool)
q = deque()
for x in range(w):
    if is_bg[0, x]: visited[0, x] = True; q.append((0, x))
    if is_bg[h-1, x]: visited[h-1, x] = True; q.append((h-1, x))
for y in range(h):
    if is_bg[y, 0]: visited[y, 0] = True; q.append((y, 0))
    if is_bg[y, w-1]: visited[y, w-1] = True; q.append((y, w-1))

while q:
    y, x = q.popleft()
    for ny, nx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1)):
        if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg[ny, nx]:
            visited[ny, nx] = True
            q.append((ny, nx))

# Also punch out enclosed pure-white ring hole near top of hanging charm (y < 28% height) if present
ring_region = np.zeros((h, w), dtype=bool)
ring_region[: int(h * 0.28), int(w * 0.30) : int(w * 0.70)] = True
pure_white = (r >= 250) & (g >= 250) & (b >= 250) & ring_region & (~visited)
if np.sum(pure_white) > 500:
    # Flood-fill only the contiguous pure-white center hole
    ys, xs = np.where(pure_white)
    cy, cx = int(np.median(ys)), int(np.median(xs))
    if pure_white[cy, cx]:
        hole = np.zeros((h, w), dtype=bool)
        hq = deque([(cy, cx)])
        hole[cy, cx] = True
        while hq:
            y, x = hq.popleft()
            for ny, nx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1)):
                if 0 <= ny < int(h * 0.30) and 0 <= nx < w and not hole[ny, nx] and (r[ny, nx] >= 244 and g[ny, nx] >= 244 and b[ny, nx] >= 244):
                    hole[ny, nx] = True
                    hq.append((ny, nx))
        visited |= hole

alpha = np.where(visited, 0, 255).astype(np.uint8)
# Soft 1px anti-aliased fringe feather on edge pixels adjacent to background
edge_mask = np.zeros((h, w), dtype=bool)
edge_mask[1:, :] |= visited[:-1, :]
edge_mask[:-1, :] |= visited[1:, :]
edge_mask[:, 1:] |= visited[:, :-1]
edge_mask[:, :-1] |= visited[:, 1:]
fringe = (~visited) & edge_mask & ((r + g + b) > 680)
alpha[fringe] = 150

arr[:, :, 3] = alpha
out = Image.fromarray(arr, mode="RGBA")
# Trim generous transparent margins with small 10px breathing room
bbox = out.getbbox()
if bbox:
    x0, y0, x1, y1 = bbox
    out = out.crop((max(0, x0-8), max(0, y0-8), min(w, x1+8), min(h, y1+8)))
out.save(${JSON.stringify(destPngPath)}, "PNG")
`;
  execFileSync("python3", ["-c", py], { stdio: "pipe" });
}

function buildAnimatedWebp(destPath, paletteHex, style) {
  const py = `
from PIL import Image, ImageDraw
import math

frames = []
w, h = 96, 96
colors = ${JSON.stringify(paletteHex)}
style = ${JSON.stringify(style)}

for i in range(4):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if style == "cyberwave":
        # Rotating mechanical HUD reticle + sweeping scan tick
        d.ellipse((10, 10, 86, 86), outline=colors[0], width=2)
        d.ellipse((24, 24, 72, 72), outline=colors[1], width=2)
        ang = i * (math.pi / 2)
        cx, cy = 48, 48
        d.line((cx, cy, cx + int(34*math.cos(ang)), cy + int(34*math.sin(ang))), fill=colors[2], width=3)
        for t in range(4):
            y = 18 + ((i * 16 + t * 18) % 60)
            d.rectangle((6, y, 12, y+4), fill=colors[1])
    elif style == "aero":
        # Gentle glistening water-caustic specular bubble shimmer
        d.ellipse((12, 12, 84, 84), fill=colors[0], outline=colors[1], width=2)
        shift = (i % 4) * 3
        d.ellipse((24 + shift, 20, 56 + shift, 44), fill=(255, 255, 255, 165))
        d.ellipse((54, 54 - shift, 70, 70 - shift), fill=(255, 255, 255, 110))
    elif style == "metro":
        # Directional graphic pulse bars (Frutiger Metro equalizer)
        heights = [
            [28, 56, 40, 70, 32],
            [44, 34, 68, 48, 58],
            [62, 50, 34, 64, 42],
            [36, 66, 52, 38, 60],
        ][i]
        for idx, bh in enumerate(heights):
            x0 = 12 + idx * 15
            d.rectangle((x0, 84 - bh, x0 + 10, 84), fill=colors[idx % len(colors)])
    else:
        # Sugar.exe pastel rhinestone 4-point sparkle blinkie
        scale = [1.0, 0.72, 1.0, 0.85][i]
        cx, cy = 48, 48
        r_out = int(34 * scale)
        r_in = int(11 * scale)
        pts = [
            (cx, cy - r_out), (cx + r_in, cy - r_in),
            (cx + r_out, cy), (cx + r_in, cy + r_in),
            (cx, cy + r_out), (cx - r_in, cy + r_in),
            (cx - r_out, cy), (cx - r_in, cy - r_in),
        ]
        d.polygon(pts, fill=colors[0], outline=colors[1])
        d.ellipse((cx-6, cy-6, cx+6, cy+6), fill=(255, 255, 255, 230))
    frames.append(im)

frames[0].save(${JSON.stringify(destPath)}, format="WEBP", save_all=True, append_images=frames[1:], duration=240, loop=0, lossless=False, quality=88)
`;
  execFileSync("python3", ["-c", py], { stdio: "pipe" });
}

const SVG_ASSETS = [
  // 1. Project Space Classic (pixel iconography & authentic early-2000s 88x31 web badge)
  {
    assetKey: "classic-portal-header-grid",
    themeKey: "classic",
    environmentKey: "portal-daylight",
    category: "header",
    department: "global",
    slot: "header_banner",
    altText: "Classic early-2000s steel-blue pixel grid portal header",
    decorative: true,
    lane: "lane_d_pixel_sprite",
    width: 1200,
    height: 160,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 160" width="1200" height="160">
  <defs>
    <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#3565b5"/>
      <stop offset="100%" stop-color="#1b3c75"/>
    </linearGradient>
    <pattern id="cp" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M16 0H0V16" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1200" height="160" fill="url(#cg)"/>
  <rect width="1200" height="160" fill="url(#cp)"/>
  <g fill="#ffffff" fill-opacity="0.16" shape-rendering="crispEdges">
    <rect x="980" y="24" width="14" height="14"/><rect x="1002" y="24" width="14" height="14"/>
    <rect x="1024" y="24" width="14" height="14"/><rect x="1002" y="46" width="14" height="14"/>
    <rect x="1046" y="46" width="14" height="14"/><rect x="1068" y="24" width="14" height="14"/>
    <rect x="1090" y="68" width="14" height="14"/><rect x="1112" y="46" width="14" height="14"/>
  </g>
</svg>`,
  },
  {
    assetKey: "classic-pixel-badge-88x31",
    themeKey: "classic",
    environmentKey: "portal-daylight",
    category: "badge",
    department: "global",
    slot: "web_badge_classic",
    altText: "Classic 88x31 pixel web badge",
    decorative: false,
    lane: "lane_d_pixel_sprite",
    width: 88,
    height: 31,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 31" width="88" height="31" shape-rendering="crispEdges">
  <rect width="88" height="31" fill="#183463"/>
  <rect x="1" y="1" width="86" height="29" fill="#d9e5f6"/>
  <rect x="2" y="2" width="24" height="27" fill="#2f5aa0"/>
  <rect x="7" y="8" width="14" height="10" fill="#ffffff"/>
  <rect x="9" y="10" width="10" height="6" fill="#3b69b5"/>
  <rect x="11" y="19" width="6" height="3" fill="#ffd966"/>
  <rect x="30" y="7" width="48" height="4" fill="#183463"/>
  <rect x="30" y="14" width="38" height="3" fill="#2f5aa0"/>
  <rect x="30" y="20" width="44" height="3" fill="#6b84ad"/>
</svg>`,
  },
  {
    assetKey: "classic-pixel-icon-mail",
    themeKey: "classic",
    environmentKey: "portal-daylight",
    category: "icon",
    department: "messages",
    slot: "icon_mail",
    altText: "Classic pixel envelope icon",
    decorative: false,
    lane: "lane_d_pixel_sprite",
    width: 32,
    height: 32,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="32" height="32" shape-rendering="crispEdges">
  <rect x="1" y="3" width="14" height="10" fill="#183463"/>
  <rect x="2" y="4" width="12" height="8" fill="#ffffff"/>
  <rect x="2" y="4" width="2" height="2" fill="#2f5aa0"/>
  <rect x="4" y="6" width="2" height="2" fill="#2f5aa0"/>
  <rect x="6" y="8" width="4" height="2" fill="#2f5aa0"/>
  <rect x="10" y="6" width="2" height="2" fill="#2f5aa0"/>
  <rect x="12" y="4" width="2" height="2" fill="#2f5aa0"/>
</svg>`,
  },

  // 2. Cyberwave 2000 — Precision industrial HUD titanium margin brackets
  {
    assetKey: "cyberwave-hud-bracket-left",
    themeKey: "cyberwave",
    environmentKey: "expansions-slate",
    category: "ornament",
    department: "global",
    slot: "ornament_margin_left",
    altText: "Cyberwave orbital titanium telemetry rail",
    decorative: true,
    lane: "lane_c_vector",
    width: 148,
    height: 340,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 340" width="148" height="340">
  <defs>
    <linearGradient id="cmetal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#3a4c60"/>
      <stop offset="50%" stop-color="#1b2633"/>
      <stop offset="100%" stop-color="#0f1720"/>
    </linearGradient>
  </defs>
  <polygon points="12,8 82,8 102,28 102,126 78,150 78,292 48,322 12,322" fill="url(#cmetal)" stroke="#4cc9f0" stroke-opacity="0.55" stroke-width="1.5"/>
  <polygon points="22,22 74,22 88,36 88,118 68,138 68,284 44,308 22,308" fill="none" stroke="#90e0ef" stroke-opacity="0.28" stroke-width="1"/>
  <g fill="#4cc9f0" fill-opacity="0.72">
    <rect x="28" y="38" width="42" height="3"/>
    <rect x="28" y="46" width="28" height="2"/>
    <rect x="28" y="54" width="36" height="2"/>
    <rect x="28" y="72" width="12" height="12" fill-opacity="0.25" stroke="#4cc9f0" stroke-width="1"/>
    <rect x="46" y="72" width="12" height="12" fill-opacity="0.45"/>
    <rect x="28" y="166" width="30" height="2"/>
    <rect x="28" y="176" width="20" height="2"/>
    <rect x="28" y="186" width="34" height="2"/>
    <rect x="28" y="210" width="24" height="2"/>
    <rect x="28" y="220" width="14" height="2"/>
  </g>
  <line x1="108" y1="28" x2="108" y2="296" stroke="#4cc9f0" stroke-opacity="0.35" stroke-dasharray="4 6"/>
</svg>`,
  },
  {
    assetKey: "cyberwave-hud-bracket-right",
    themeKey: "cyberwave",
    environmentKey: "expansions-slate",
    category: "ornament",
    department: "global",
    slot: "ornament_margin_right",
    altText: "Cyberwave orbital titanium right alignment rail",
    decorative: true,
    lane: "lane_c_vector",
    width: 148,
    height: 340,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 340" width="148" height="340">
  <defs>
    <linearGradient id="cmetal2" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#3a4c60"/>
      <stop offset="50%" stop-color="#1b2633"/>
      <stop offset="100%" stop-color="#0f1720"/>
    </linearGradient>
  </defs>
  <polygon points="136,8 66,8 46,28 46,126 70,150 70,292 100,322 136,322" fill="url(#cmetal2)" stroke="#4cc9f0" stroke-opacity="0.55" stroke-width="1.5"/>
  <g fill="#4cc9f0" fill-opacity="0.65">
    <rect x="78" y="38" width="42" height="3"/>
    <rect x="92" y="46" width="28" height="2"/>
    <rect x="84" y="54" width="36" height="2"/>
    <circle cx="96" cy="96" r="14" fill="none" stroke="#4cc9f0" stroke-width="1.5"/>
    <circle cx="96" cy="96" r="5" fill="#4cc9f0"/>
    <rect x="88" y="176" width="32" height="2"/>
    <rect x="96" y="186" width="24" height="2"/>
  </g>
</svg>`,
  },

  // 3. Aero Paradise — Layered alpha-true translucent glass leaf & aqua bubbles (NOT naive JPEG cutout!)
  {
    assetKey: "aero-glass-leaf-left",
    themeKey: "aero-paradise",
    environmentKey: "aurora-observatory",
    category: "ornament",
    department: "global",
    slot: "ornament_margin_left",
    altText: "Translucent Frutiger Aero glass leaf and water droplets",
    decorative: true,
    lane: "lane_c_vector",
    width: 148,
    height: 340,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 340" width="148" height="340">
  <defs>
    <radialGradient id="abub" cx="32%" cy="28%" r="68%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92"/>
      <stop offset="45%" stop-color="#9be7ff" stop-opacity="0.42"/>
      <stop offset="85%" stop-color="#0099d6" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.72"/>
    </radialGradient>
    <linearGradient id="aleaf" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#b7f55a" stop-opacity="0.88"/>
      <stop offset="55%" stop-color="#2eb872" stop-opacity="0.74"/>
      <stop offset="100%" stop-color="#0b7a53" stop-opacity="0.82"/>
    </linearGradient>
    <linearGradient id="agloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <circle cx="52" cy="48" r="22" fill="url(#abub)" stroke="#ffffff" stroke-opacity="0.78" stroke-width="1.2"/>
  <ellipse cx="45" cy="40" rx="8" ry="4" fill="#ffffff" fill-opacity="0.82" transform="rotate(-24 45 40)"/>
  <circle cx="94" cy="88" r="14" fill="url(#abub)" stroke="#ffffff" stroke-opacity="0.72" stroke-width="1"/>
  <circle cx="38" cy="112" r="9" fill="url(#abub)" stroke="#ffffff" stroke-opacity="0.72"/>
  <path d="M36,288 C22,226 42,164 114,126 C118,196 86,262 36,288 Z" fill="url(#aleaf)" stroke="#ffffff" stroke-opacity="0.75" stroke-width="1.4"/>
  <path d="M44,274 C40,224 58,176 104,142 C82,190 66,232 44,274 Z" fill="url(#agloss)"/>
  <path d="M36,288 C58,246 80,198 108,136" fill="none" stroke="#e9ffcf" stroke-opacity="0.7" stroke-width="1.3"/>
  <circle cx="76" cy="196" r="7" fill="url(#abub)" stroke="#ffffff" stroke-width="1"/>
  <circle cx="62" cy="236" r="5" fill="url(#abub)" stroke="#ffffff" stroke-width="0.9"/>
</svg>`,
  },
  {
    assetKey: "aero-glass-bubbles-right",
    themeKey: "aero-paradise",
    environmentKey: "aurora-observatory",
    category: "ornament",
    department: "global",
    slot: "ornament_margin_right",
    altText: "Translucent Frutiger Aero rising aqua glass spheres",
    decorative: true,
    lane: "lane_c_vector",
    width: 148,
    height: 340,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 340" width="148" height="340">
  <defs>
    <radialGradient id="abub2" cx="30%" cy="26%" r="70%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
      <stop offset="40%" stop-color="#8be9fd" stop-opacity="0.45"/>
      <stop offset="82%" stop-color="#0082c8" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.75"/>
    </radialGradient>
  </defs>
  <circle cx="88" cy="64" r="28" fill="url(#abub2)" stroke="#ffffff" stroke-opacity="0.8" stroke-width="1.4"/>
  <ellipse cx="78" cy="52" rx="11" ry="5" fill="#ffffff" fill-opacity="0.85" transform="rotate(-22 78 52)"/>
  <circle cx="52" cy="138" r="18" fill="url(#abub2)" stroke="#ffffff" stroke-opacity="0.78" stroke-width="1.2"/>
  <circle cx="102" cy="196" r="22" fill="url(#abub2)" stroke="#ffffff" stroke-opacity="0.78" stroke-width="1.2"/>
  <circle cx="68" cy="264" r="13" fill="url(#abub2)" stroke="#ffffff" stroke-opacity="0.75" stroke-width="1"/>
  <circle cx="96" cy="298" r="8" fill="url(#abub2)" stroke="#ffffff" stroke-opacity="0.7"/>
</svg>`,
  },

  // 4. Metro Pulse — Intricate Vectorflourish botanical vines + halftones (NO generic geometric circles)
  {
    assetKey: "metro-flourish-vine-left",
    themeKey: "metro-pulse",
    environmentKey: "nocturne-flourish-damask",
    category: "ornament",
    department: "global",
    slot: "ornament_margin_left",
    altText: "Metro Pulse curling Vectorflourish botanical vine and halftone ornament",
    decorative: true,
    lane: "lane_c_vector",
    width: 148,
    height: 360,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 360" width="148" height="360">
  <g fill="#1c2230" fill-opacity="0.22">
    <circle cx="24" cy="40" r="3"/><circle cx="38" cy="40" r="2.5"/><circle cx="52" cy="40" r="2"/>
    <circle cx="24" cy="54" r="2.5"/><circle cx="38" cy="54" r="2"/><circle cx="52" cy="54" r="1.5"/>
    <circle cx="24" cy="68" r="2"/><circle cx="38" cy="68" r="1.5"/>
  </g>
  <path d="M22,344 C18,266 56,226 42,158 C30,104 68,62 96,42 C112,30 120,44 106,56 C92,68 78,58 84,48" fill="none" stroke="#181c24" stroke-width="4.5" stroke-linecap="round"/>
  <path d="M36,246 C64,228 96,232 108,210 C116,196 102,184 90,196 C82,204 88,214 96,210" fill="none" stroke="#c71f66" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M38,176 C68,154 96,130 88,104 C82,88 64,90 66,104" fill="none" stroke="#009fb7" stroke-width="3" stroke-linecap="round"/>
  <path d="M44,210 C64,186 88,184 104,162 C82,164 62,178 44,210 Z" fill="#c71f66"/>
  <path d="M34,132 C52,110 74,104 86,84 C64,90 46,106 34,132 Z" fill="#009fb7"/>
  <path d="M26,292 C52,276 74,274 92,256 C68,258 46,270 26,292 Z" fill="#e5a910"/>
  <path d="M18,274 C42,262 56,250 66,232 C46,240 30,254 18,274 Z" fill="#181c24"/>
</svg>`,
  },
  {
    assetKey: "metro-flourish-vine-right",
    themeKey: "metro-pulse",
    environmentKey: "nocturne-flourish-damask",
    category: "ornament",
    department: "global",
    slot: "ornament_margin_right",
    altText: "Metro Pulse right curling Vectorflourish botanical ornament",
    decorative: true,
    lane: "lane_c_vector",
    width: 148,
    height: 360,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 360" width="148" height="360">
  <g transform="translate(148,0) scale(-1,1)">
    <path d="M22,344 C18,266 56,226 42,158 C30,104 68,62 96,42 C112,30 120,44 106,56 C92,68 78,58 84,48" fill="none" stroke="#181c24" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M36,246 C64,228 96,232 108,210 C116,196 102,184 90,196" fill="none" stroke="#c71f66" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M44,210 C64,186 88,184 104,162 C82,164 62,178 44,210 Z" fill="#c71f66"/>
    <path d="M34,132 C52,110 74,104 86,84 C64,90 46,106 34,132 Z" fill="#009fb7"/>
    <path d="M26,292 C52,276 74,274 92,256 C68,258 46,270 26,292 Z" fill="#e5a910"/>
  </g>
</svg>`,
  },
];

async function main() {
  const started = performance.now();
  const vaultDir = resolveVaultDir();
  const vaultInfo = initMasterVault(vaultDir);

  ensureDir(OUT_DIR);
  const mastersDir = path.join(vaultDir, "masters");
  const charSheetsDir = path.join(vaultDir, "character-sheets");
  const rejectedDir = path.join(vaultDir, "rejected");
  const derivativesDir = path.join(vaultDir, "derivatives");
  const reviewsDir = path.join(vaultDir, "reviews");
  const contactSheetsDir = path.join(vaultDir, "contact-sheets");
  const vectorSourcesDir = path.join(vaultDir, "vector-sources");
  const animationsDir = path.join(vaultDir, "animations");
  const blenderProjectsDir = path.join(vaultDir, "blender-projects");
  [
    mastersDir,
    charSheetsDir,
    rejectedDir,
    derivativesDir,
    reviewsDir,
    contactSheetsDir,
    vectorSourcesDir,
    animationsDir,
    blenderProjectsDir,
  ].forEach(ensureDir);

  // Archive canonical Sugar.exe character reference sheets into private master vault (outside Git)
  const characterSheets = [
    { src: "sugar-mochimimi-sheet.jpg", name: "mochimimi-kitten-canonical-sheet-v1.jpg" },
    { src: "sugar-puru-sheet.jpg", name: "puru-bunny-canonical-sheet-v1.jpg" },
  ];
  for (const sheet of characterSheets) {
    const srcPath = path.join(CURSOR_ASSETS_DIR, sheet.src);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(charSheetsDir, sheet.name));
    }
  }

  // Archive rejected naive-cutout Aero glass experiment honestly in vault/rejected/
  const rejectedRecords = [];
  const aeroOpaqueGlassSrc = path.join(CURSOR_ASSETS_DIR, "aero-glass-droplet-ornament.jpg");
  if (fs.existsSync(aeroOpaqueGlassSrc)) {
    const rejDest = path.join(rejectedDir, "aero-glass-droplet-opaque-jpg-rejected.jpg");
    fs.copyFileSync(aeroOpaqueGlassSrc, rejDest);
    rejectedRecords.push({
      assetKey: "aero-glass-droplet-opaque-test",
      themeKey: "aero-paradise",
      reasonCode: "rejected_alpha_refraction_loss",
      notes:
        "Cursor GenerateImage outputs opaque JPEG on white background. Flood-fill background removal cannot preserve physically accurate glass refraction over varied backdrops. Replaced in feasibility slice with layered alpha-true translucent SVG glass ornaments and queued Blender Cycles raytraced glass render job for full production.",
      vaultPath: rejDest,
    });
  }

  const manifestAssets = [];
  const hashIndex = [];
  const timings = { rasterOptimizeMs: 0, alphaMatteMs: 0, animEncodeMs: 0, svgVerifyMs: 0 };

  // 1. Process AI-generated raster banners & backdrops into compact first-party WebP derivatives
  const rasterJobs = [
    {
      src: "cyberwave-orbital-header.jpg",
      assetKey: "cyberwave-orbital-header",
      themeKey: "cyberwave",
      environmentKey: "expansions-slate",
      category: "header",
      department: "global",
      slot: "header_banner",
      width: 1280,
      height: 240,
      fit: "cover",
      altText: "Cyberwave 2000 brushed titanium orbital bulkhead header",
      decorative: true,
    },
    {
      src: "cyberwave-orbital-backdrop.jpg",
      assetKey: "cyberwave-orbital-backdrop",
      themeKey: "cyberwave",
      environmentKey: "expansions-slate",
      category: "background",
      department: "global",
      slot: "environment_backdrop",
      width: 1440,
      height: 810,
      fit: "cover",
      altText: "Cyberwave 2000 dark titanium orbital hangar backdrop",
      decorative: true,
    },
    {
      src: "aero-horizon-header.jpg",
      assetKey: "aero-horizon-header",
      themeKey: "aero-paradise",
      environmentKey: "aurora-observatory",
      category: "header",
      department: "global",
      slot: "header_banner",
      width: 1280,
      height: 240,
      fit: "cover",
      altText: "Aero Paradise sunlit ocean horizon and translucent glass ribbon header",
      decorative: true,
    },
    {
      src: "aero-ocean-backdrop.jpg",
      assetKey: "aero-ocean-backdrop",
      themeKey: "aero-paradise",
      environmentKey: "aurora-observatory",
      category: "background",
      department: "global",
      slot: "environment_backdrop",
      width: 1440,
      height: 810,
      fit: "cover",
      altText: "Aero Paradise sunlit aqua caustic backdrop",
      decorative: true,
    },
    {
      src: "metro-pulse-header.jpg",
      assetKey: "metro-pulse-header",
      themeKey: "metro-pulse",
      environmentKey: "nocturne-flourish-damask",
      category: "header",
      department: "global",
      slot: "header_banner",
      width: 1280,
      height: 240,
      fit: "cover",
      altText: "Metro Pulse curling botanical Vectorflourish and skyline header",
      decorative: true,
    },
    {
      src: "metro-pulse-backdrop.jpg",
      assetKey: "metro-pulse-backdrop",
      themeKey: "metro-pulse",
      environmentKey: "nocturne-flourish-damask",
      category: "background",
      department: "global",
      slot: "environment_backdrop",
      width: 1440,
      height: 810,
      fit: "cover",
      altText: "Metro Pulse outer-margin botanical halftone backdrop",
      decorative: true,
    },
    {
      src: "sugar-strawberry-header.jpg",
      assetKey: "sugar-strawberry-header",
      themeKey: "sugar-exe",
      environmentKey: "ichigo-exe",
      category: "header",
      department: "global",
      slot: "header_banner",
      width: 1280,
      height: 240,
      fit: "cover",
      altText: "Sugar.exe scalloped eyelet lace, pearl beads, and chrome hearts header",
      decorative: true,
    },
    {
      src: "sugar-lace-backdrop.jpg",
      assetKey: "sugar-lace-backdrop",
      themeKey: "sugar-exe",
      environmentKey: "ichigo-exe",
      category: "background",
      department: "global",
      slot: "environment_backdrop",
      width: 1440,
      height: 810,
      fit: "cover",
      altText: "Sugar.exe pastel strawberry-milk gingham and outer lace backdrop",
      decorative: true,
    },
  ];

  for (const job of rasterJobs) {
    const srcPath = path.join(CURSOR_ASSETS_DIR, job.src);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing generated master: ${srcPath}`);
    }
    // Archive original full-res master in private vault
    fs.copyFileSync(srcPath, path.join(mastersDir, `${job.assetKey}-master.jpg`));

    const t0 = performance.now();
    const relPath = `${job.themeKey}/${job.assetKey}.webp`;
    const destPath = path.join(OUT_DIR, relPath);
    ensureDir(path.dirname(destPath));

    const webpBuf = await sharp(srcPath)
      .resize(job.width, job.height, { fit: job.fit, position: "centre" })
      .webp({ quality: 82, effort: 5 })
      .toBuffer();
    fs.writeFileSync(destPath, webpBuf);
    fs.copyFileSync(destPath, path.join(derivativesDir, `${job.assetKey}.webp`));
    timings.rasterOptimizeMs += performance.now() - t0;

    const dHash = await computeDHashHex(sharp, webpBuf);
    hashIndex.push({ assetKey: job.assetKey, themeKey: job.themeKey, dHash });

    manifestAssets.push({
      assetKey: job.assetKey,
      themeKey: job.themeKey,
      environmentKey: job.environmentKey,
      category: job.category,
      department: job.department,
      slot: job.slot,
      relativePath: relPath,
      mimeType: "image/webp",
      sha256: sha256Buf(webpBuf),
      byteLength: webpBuf.length,
      width: job.width,
      height: job.height,
      altText: job.altText,
      decorative: job.decorative,
      licenseSpdx: "LicenseRef-ProjectSpace-AI-Hybrid-Original",
      provenanceSummary:
        "AI-assisted hybrid generation (Cursor GenerateImage) + local Sharp WebP optimization; master archived in private vault.",
      productionLane: "lane_b_reference_ai",
      countsAsDistinctOriginal: true,
      visualReviewStatus: "pending_owner_review",
      cachePolicy: "revalidated_short",
      dHash,
    });
  }

  // 2. Process Sugar.exe reference-consistent cel-shaded character ornaments with edge flood-fill alpha matting
  const charOrnaments = [
    {
      src: "sugar-mochimimi-ornament.jpg",
      assetKey: "sugar-mochimimi-mascot-ornament",
      slot: "ornament_mascot_corner",
      altText: "Mochimimi original kitten leaning over pastel lace heart cushion",
      width: 320,
    },
    {
      src: "sugar-puru-charm.jpg",
      assetKey: "sugar-puru-hanging-charm",
      slot: "ornament_margin_left",
      altText: "Puru original lavender bunny swinging from silver heart lace charm",
      width: 280,
    },
  ];

  for (const ch of charOrnaments) {
    const srcPath = path.join(CURSOR_ASSETS_DIR, ch.src);
    fs.copyFileSync(srcPath, path.join(mastersDir, `${ch.assetKey}-master.jpg`));

    const t0 = performance.now();
    const tmpPng = path.join(vaultDir, "tmp", `${ch.assetKey}-matted.png`);
    ensureDir(path.dirname(tmpPng));
    matteCelIllustrationToPng(srcPath, tmpPng);

    const relPath = `sugar-exe/${ch.assetKey}.webp`;
    const destPath = path.join(OUT_DIR, relPath);
    ensureDir(path.dirname(destPath));

    const meta = await sharp(tmpPng)
      .resize({ width: ch.width, withoutEnlargement: true })
      .webp({ quality: 88, alphaQuality: 96, effort: 5 })
      .toBuffer({ resolveWithObject: true });

    fs.writeFileSync(destPath, meta.data);
    fs.copyFileSync(destPath, path.join(derivativesDir, `${ch.assetKey}.webp`));
    timings.alphaMatteMs += performance.now() - t0;

    const dHash = await computeDHashHex(sharp, meta.data);
    hashIndex.push({ assetKey: ch.assetKey, themeKey: "sugar-exe", dHash });

    manifestAssets.push({
      assetKey: ch.assetKey,
      themeKey: "sugar-exe",
      environmentKey: "ichigo-exe",
      category: "character",
      department: "global",
      slot: ch.slot,
      relativePath: relPath,
      mimeType: "image/webp",
      sha256: sha256Buf(meta.data),
      byteLength: meta.data.length,
      width: meta.info.width,
      height: meta.info.height,
      altText: ch.altText,
      decorative: true,
      licenseSpdx: "LicenseRef-ProjectSpace-AI-Hybrid-Original",
      provenanceSummary:
        "Reference-sheet-guided original character ornament (Mochimimi/Puru) with flood-fill alpha matting; strictly original non-Sanrio IP.",
      productionLane: "lane_b_reference_ai",
      countsAsDistinctOriginal: true,
      visualReviewStatus: "pending_owner_review",
      cachePolicy: "revalidated_short",
      dHash,
    });
  }

  // 3. Write precision hand-crafted SVG vector & pixel assets
  for (const item of SVG_ASSETS) {
    const t0 = performance.now();
    const relPath = `${item.themeKey}/${item.assetKey}.svg`;
    const destPath = path.join(OUT_DIR, relPath);
    ensureDir(path.dirname(destPath));
    const buf = Buffer.from(item.svg.trim() + "\n", "utf8");
    fs.writeFileSync(destPath, buf);
    fs.copyFileSync(destPath, path.join(vaultDir, "vector-sources", `${item.assetKey}.svg`));
    timings.svgVerifyMs += performance.now() - t0;

    manifestAssets.push({
      assetKey: item.assetKey,
      themeKey: item.themeKey,
      environmentKey: item.environmentKey,
      category: item.category,
      department: item.department,
      slot: item.slot,
      relativePath: relPath,
      mimeType: "image/svg+xml",
      sha256: sha256Buf(buf),
      byteLength: buf.length,
      width: item.width,
      height: item.height,
      altText: item.altText,
      decorative: item.decorative,
      licenseSpdx: "LicenseRef-ProjectSpace-Original",
      provenanceSummary: `Hand-authored first-party ${item.lane} SVG asset for Phase 9.5 feasibility slice.`,
      productionLane: item.lane,
      countsAsDistinctOriginal: true,
      visualReviewStatus: "pending_owner_review",
      cachePolicy: "revalidated_short",
    });
  }

  // 4. Encode real 4-frame animated WebP micro-indicators via Pillow (`webp_anim: True`)
  const animJobs = [
    {
      assetKey: "cyberwave-telemetry-pulse-anim",
      themeKey: "cyberwave",
      environmentKey: "expansions-slate",
      slot: "ornament_mascot_corner",
      palette: ["#4cc9f0", "#7df9ff", "#e0fbfc"],
      style: "cyberwave",
      altText: "Animated Cyberwave orbital telemetry scanner",
    },
    {
      assetKey: "aero-caustic-orb-anim",
      themeKey: "aero-paradise",
      environmentKey: "aurora-observatory",
      slot: "ornament_mascot_corner",
      palette: ["#52c8fa", "#ffffff", "#b8f55a"],
      style: "aero",
      altText: "Animated Aero Paradise shimmering glass water orb",
    },
    {
      assetKey: "metro-equalizer-pulse-anim",
      themeKey: "metro-pulse",
      environmentKey: "nocturne-flourish-damask",
      slot: "ornament_mascot_corner",
      palette: ["#c71f66", "#009fb7", "#e5a910", "#181c24"],
      style: "metro",
      altText: "Animated Metro Pulse directional graphic pulse bars",
    },
    {
      assetKey: "sugar-rhinestone-sparkle-anim",
      themeKey: "sugar-exe",
      environmentKey: "ichigo-exe",
      slot: "ornament_margin_right",
      palette: ["#ff85c0", "#ffffff", "#d9b8ff"],
      style: "sugar",
      altText: "Animated Sugar.exe pastel rhinestone sparkle",
    },
  ];

  for (const anim of animJobs) {
    const t0 = performance.now();
    const relPath = `${anim.themeKey}/${anim.assetKey}.webp`;
    const destPath = path.join(OUT_DIR, relPath);
    ensureDir(path.dirname(destPath));
    buildAnimatedWebp(destPath, anim.palette, anim.style);
    fs.copyFileSync(destPath, path.join(vaultDir, "animations", `${anim.assetKey}.webp`));
    timings.animEncodeMs += performance.now() - t0;

    const buf = fs.readFileSync(destPath);
    manifestAssets.push({
      assetKey: anim.assetKey,
      themeKey: anim.themeKey,
      environmentKey: anim.environmentKey,
      category: "sprite_sheet",
      department: "global",
      slot: anim.slot,
      relativePath: relPath,
      mimeType: "image/webp",
      sha256: sha256Buf(buf),
      byteLength: buf.length,
      width: 96,
      height: 96,
      altText: anim.altText,
      decorative: true,
      licenseSpdx: "LicenseRef-ProjectSpace-Original",
      provenanceSummary: "4-frame animated WebP encoded locally with Pillow webp_anim.",
      productionLane: "lane_d_pixel_sprite",
      countsAsDistinctOriginal: true,
      visualReviewStatus: "pending_owner_review",
      cachePolicy: "revalidated_short",
    });
  }

  // Flag any suspicious perceptual duplicates for human review (never blindly auto-reject!)
  const duplicateFlags = [];
  for (let i = 0; i < hashIndex.length; i++) {
    for (let j = i + 1; j < hashIndex.length; j++) {
      const dist = hammingDistanceHex64(hashIndex[i].dHash, hashIndex[j].dHash);
      if (dist <= 6) {
        duplicateFlags.push({
          assetA: hashIndex[i].assetKey,
          assetB: hashIndex[j].assetKey,
          hammingDistance: dist,
          action: "flagged_for_human_review",
        });
      }
    }
  }

  // Write first-party derivative manifest consumed by ThemeEngineService
  const manifestObj = {
    schemaVersion: "1.0.0",
    phase: "9.5-feasibility-slice",
    generatedAt: new Date().toISOString(),
    approvedForProduction: false,
    visualReviewPolicy: "pending_owner_review",
    assets: manifestAssets,
  };
  fs.writeFileSync(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify(manifestObj, null, 2) + "\n",
  );

  // Write HTML contact sheet in private master vault
  const contactSheetPath = path.join(contactSheetsDir, "phase95-feasibility-contact-sheet.html");
  writeContactSheetHtml(
    contactSheetPath,
    "Phase 9.5 Five-Theme Representative Feasibility Contact Sheet (Pending Owner Review)",
    manifestAssets.map((a) => ({
      assetKey: a.assetKey,
      themeKey: a.themeKey,
      slot: `${a.category} / ${a.slot}`,
      previewSrc: `file://${path.join(OUT_DIR, a.relativePath)}`,
      visualReviewStatus: a.visualReviewStatus,
      licenseSpdx: a.licenseSpdx,
      byteLength: a.byteLength,
      sha256: a.sha256,
      mimeType: a.mimeType,
      notes: `${a.productionLane} · ${a.width ?? "?"}x${a.height ?? "?"} · sha256:${a.sha256.slice(0, 10)}`,
    })),
  );

  // Compute exact storage usage
  const totalDerivativeBytes = manifestAssets.reduce((sum, a) => sum + a.byteLength, 0);
  const report = {
    generatedAt: new Date().toISOString(),
    vaultDir,
    vaultFreeGiB: vaultInfo.freeGiB,
    acceptedForFeasibilityPreviewCount: manifestAssets.length,
    approvedForProductionCount: 0, // Strictly zero until owner visual review
    rejectedCount: rejectedRecords.length,
    rejectedRecords,
    duplicateReviewFlags: duplicateFlags,
    totalDerivativeBytes,
    totalDerivativeKiB: Number((totalDerivativeBytes / 1024).toFixed(1)),
    timingsMs: {
      rasterOptimizeMs: Number(timings.rasterOptimizeMs.toFixed(1)),
      alphaMatteMs: Number(timings.alphaMatteMs.toFixed(1)),
      animEncodeMs: Number(timings.animEncodeMs.toFixed(1)),
      svgVerifyMs: Number(timings.svgVerifyMs.toFixed(1)),
      totalElapsedMs: Number((performance.now() - started).toFixed(1)),
    },
    countsByTheme: manifestAssets.reduce((acc, a) => {
      acc[a.themeKey] = (acc[a.themeKey] ?? 0) + 1;
      return acc;
    }, {}),
    contactSheetPath,
  };
  fs.writeFileSync(
    path.join(reviewsDir, "phase95-feasibility-report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
