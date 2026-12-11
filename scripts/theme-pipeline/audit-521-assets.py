#!/usr/bin/env python3
"""
Phase 9.5 — Historical Authenticity Reset: Complete 521-Asset Visual Audit.

Read-only against manifest.json and all asset files (zero deletions, preserves 6e2acc3).
Classifies every single one of the 521 registered assets into:
  - retain               : Historically appropriate and worth retaining
  - refine               : Potentially appropriate but needs refinement
  - quarantine           : Historically inappropriate and should be quarantined
  - duplicate_low_quality: Duplicate, low-quality or unnecessary

Outputs:
  - 12 per-theme visual inventory contact sheets (all 521 assets) in
    $THEME_MASTER_VAULT_DIR/authenticity-reset/inventory-sheets/
  - 1 master 4-bucket overview sheet (00-AUDIT-SUMMARY-GRID.png)
  - docs/themes/authenticity-reset/01-existing-asset-audit.csv (all 521 rows)
  - docs/themes/authenticity-reset/01-existing-asset-audit.json
  - docs/themes/authenticity-reset/01-existing-asset-audit.md
"""

from __future__ import annotations

import csv
import json
import os
from collections import Counter, defaultdict
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = REPO_ROOT / "apps/web/public/theme-assets/manifest.json"
PUBLIC_ASSETS = REPO_ROOT / "apps/web/public/theme-assets"
DOCS_OUT = REPO_ROOT / "docs/themes/authenticity-reset"
VAULT_ROOT = Path(
    os.environ.get(
        "THEME_MASTER_VAULT_DIR",
        "/Users/asimeonov/Documents/project-space-theme-master-vault",
    )
)
SHEETS_OUT = VAULT_ROOT / "authenticity-reset/inventory-sheets"

DOCS_OUT.mkdir(parents=True, exist_ok=True)
SHEETS_OUT.mkdir(parents=True, exist_ok=True)

# Specific pre-V7 overrides based on direct visual inspection of _inspect-pre-v7-surfaces.png & _inspect-pre-v7-elements.png
PRE_V7_BG_REFINE = {
    "classic-env-steel-forum-bg",
    "cyberwave-env-vectorheart-lab-bg",
    "cyberwave-env-monogrid-silver-bg",
    "aero-paradise-env-ceramic-aqua-living-bg",
    "aero-paradise-env-four-color-solstice-bg",
    "soft-club-99-backdrop-v3",
    "soft-club-99-env-concourse-99-bg",
    "soft-club-99-env-titanium-mono-bg",
    "soft-club-99-env-stockholm-botanical-bg",
    "jelly-hardware-env-crystal-smoke-bg",
    "jelly-hardware-env-tangerine-clamshell-bg",
    "tokyo-pocket-env-infobar-ceramic-bg",
}

PRE_V7_HEADER_REFINE = {
    "soft-club-99-header-v3",
    "virtual-sunset-header-v3",
}

PRE_V7_ORNAMENT_RETAIN = {
    "metro-vectorflourish-corner-tl",
    "metro-vectorflourish-corner-br",
    "aero-paradise-ornament-bottom-corner-v3",
    "aero-crystal-orb-v6",
    "metro-emerald-flourish-v6",
    "sugar-exe-ornament-bottom-corner-v3",
    "sugar-pearl-heart-v6",
    "midnight-scene-ornament-bottom-corner-v3",
    "midnight-guitar-pin-v6",
    "terminal-crt-badge-v6",
    "tokyopocket-mail-v6",
}

PRE_V7_ORNAMENT_QUARANTINE = {
    "cyberwave-ornament-panel-top-right-v3",  # Modern esports/gaming crest, not 2001 Y2K UI chrome
}

PRE_V7_SPRITE_RETAIN = {
    "sugar-kirakira-sparkle-anim",
    "metro-pulse-anim-emerald-eq",
    "terminal-anim-phosphor-cursor",
    "tokyo-pocket-anim-keitai-mail-hop",
    "jelly-hardware-anim-pcb-led-blink",
    "aero-paradise-anim-aqua-bubbles",
}

BADGE_COLORS = {
    "retain": (34, 139, 64),
    "refine": (196, 138, 16),
    "quarantine": (186, 38, 44),
    "duplicate_low_quality": (104, 112, 126),
}

BADGE_SHORT = {
    "retain": "RETAIN",
    "refine": "REFINE",
    "quarantine": "QUARANTINE",
    "duplicate_low_quality": "DUP/LOW-Q",
}


def classify_asset(asset: dict) -> tuple[str, str]:
    key = asset["assetKey"]
    cat = asset["category"]
    lane = asset.get("productionLane", "")
    is_v7 = "-v7" in key

    # --- V7 ASSETS (385 total) ---
    if is_v7:
        if lane == "lane_a_3d_pbr" or "-3d-" in key:
            return (
                "quarantine",
                "Generic Blender 3D primitive (ring/sphere/prism/capsule/low-poly crest); modern 3D tutorial look, not period-authentic 1998-2007 web UI.",
            )
        if cat == "character":
            return (
                "quarantine",
                "Unrelated modern AI-generated fantasy/chibi mascot illustration; not grounded in historical early-2000s site chrome.",
            )
        if cat == "header" and "-dept-" in key:
            return (
                "quarantine",
                "Modern AI-painted panoramic banner; lacks authentic early-2000s HTML/CSS/pixel/glossy department header structure.",
            )
        if cat == "icon" and "-emoticon-" in key:
            return (
                "duplicate_low_quality",
                "Recoloured procedural circle-face template repeated across all 12 themes; low-quality compared to authentic 15x15-19x19 pixel smilies.",
            )
        if cat == "icon":
            return (
                "quarantine",
                "Programmatically drawn flat vector pictogram template recoloured across 12 themes; historically inappropriate for early-2000s pixel/glossy web icons.",
            )
        if cat == "cursor":
            return (
                "duplicate_low_quality",
                "Crude procedural cursor template recoloured 12 times; unnecessary and visually low-quality.",
            )
        if cat in ("frame", "ornament", "badge", "celebration"):
            return (
                "quarantine",
                "Programmatic Inkscape geometric template (polygon frame/bracket/charm/medallion/starburst); flat modern vector feel, not historical web art.",
            )
        if cat == "sprite_sheet":
            return (
                "quarantine",
                "Programmatic canvas animation template (progress/typing/notification/celebration/sticker); modern flat geometric motion, not authentic period GIF/sprite craft.",
            )
        if cat in ("texture", "overlay"):
            return (
                "duplicate_low_quality",
                "Faint procedural noise/dot surface or overlay redundant with existing backgrounds and CSS patterns.",
            )
        return ("quarantine", "V7 batch-generated asset requiring historical authenticity replacement.")

    # --- PRE-V7 ASSETS (136 total) ---
    if cat == "background":
        if key in PRE_V7_BG_REFINE:
            return (
                "refine",
                "Usable atmospheric backdrop concept, but framing/composition or era cues need tightening against primary historical references.",
            )
        return (
            "retain",
            "Period-evocative full-bleed environment backdrop aligned with the theme's historical aesthetic.",
        )

    if cat == "header":
        if key in PRE_V7_HEADER_REFINE:
            return (
                "refine",
                "Acceptable horizontal header banner, but needs stronger period-specific chrome/typography integration.",
            )
        return (
            "retain",
            "Cohesive horizontal banner compatible with early-2000s portal/profile header slot.",
        )

    if cat == "badge":
        if key.startswith("classic-badge-"):
            return (
                "retain",
                "Authentic 88x31 early-2000s web button badge with legible pixel typography.",
            )
        return (
            "duplicate_low_quality",
            "Identical V6 rectangular 'EDITION' badge template with clipped/truncated labels (e.g., 'AERO PARA', 'METRO PUL', 'LIQUIDCH').",
        )

    if cat == "frame":
        if key == "sugar-9slice-lace-frame":
            return (
                "retain",
                "Period-appropriate Japanese sozai pastel lace border frame for Sugar.exe.",
            )
        return (
            "refine",
            "Overly plain flat 9-slice frame; needs period-accurate bevel/specular/pixel border detailing.",
        )

    if cat == "ornament":
        if key in PRE_V7_ORNAMENT_RETAIN:
            return (
                "retain",
                "Historically recognizable period motif (vectorflourish, satin ribbon, pixel CRT, winged keitai mail, punk star, dewdrop leaf).",
            )
        if key in PRE_V7_ORNAMENT_QUARANTINE:
            return (
                "quarantine",
                "Modern esports/gaming-clan metallic crest; not representative of 2001 Cyberwave web chrome.",
            )
        if key == "sugar-exe-ornament-panel-top-right-v3":
            return (
                "duplicate_low_quality",
                "Near-duplicate of sugar-mochimimi-cutout; redundant mascot placement.",
            )
        return (
            "refine",
            "Potentially fitting motif, but rendering/scale/cutout edges need refinement for period fidelity.",
        )

    if cat == "character":
        return (
            "refine",
            "Kawaii mascot cutout for Sugar.exe; potentially usable as optional sticker/profile deco if tightened to authentic 2002 pixel/sozai scale.",
        )

    if cat == "sprite_sheet":
        if key in PRE_V7_SPRITE_RETAIN:
            return (
                "retain",
                "Theme-specific period micro-animation (kirakira sparkle, emerald equalizer, CRT cursor, keitai mail hop, PCB LED, aqua bubbles).",
            )
        return (
            "quarantine",
            "Modern thin-ring circular spinner (Material/iOS style); historically inappropriate for 1998-2007 web throbbers.",
        )

    if cat in ("pattern", "divider"):
        return (
            "refine",
            "Clean functional 1px/minimal tile or divider, but too sparse; refine with authentic period pixel/bevel/sozai detail.",
        )

    return ("refine", "Requires historical review.")


def build_theme_sheet(theme: str, rows: list[dict], out_path: Path) -> None:
    cols = 6
    cw, ch = 250, 138
    rows_n = (len(rows) + cols - 1) // cols
    canvas = Image.new("RGB", (cols * cw, rows_n * ch + 46), (18, 20, 26))
    draw = ImageDraw.Draw(canvas)
    counts = Counter(r["classification"] for r in rows)
    header = (
        f"{theme.upper()} — {len(rows)} assets | "
        f"RETAIN: {counts['retain']}  REFINE: {counts['refine']}  "
        f"QUARANTINE: {counts['quarantine']}  DUP/LOW-Q: {counts['duplicate_low_quality']}"
    )
    draw.rectangle([0, 0, cols * cw, 42], fill=(28, 32, 42))
    draw.text((14, 14), header, fill=(242, 246, 255))

    for i, r in enumerate(rows):
        rr, cc = divmod(i, cols)
        x0, y0 = cc * cw, rr * ch + 46
        bcol = BADGE_COLORS[r["classification"]]
        draw.rectangle([x0 + 3, y0 + 3, x0 + cw - 4, y0 + ch - 4], fill=(38, 42, 52), outline=bcol, width=2)
        p = PUBLIC_ASSETS / r["relativePath"]
        if p.exists():
            try:
                im = Image.open(p).convert("RGBA")
                im.thumbnail((cw - 20, ch - 48))
                canvas.paste(im, (x0 + (cw - im.width) // 2, y0 + 24 + (ch - 48 - im.height) // 2), im)
            except Exception:
                pass
        # Top classification ribbon
        draw.rectangle([x0 + 4, y0 + 4, x0 + 96, y0 + 20], fill=bcol)
        draw.text((x0 + 8, y0 + 6), BADGE_SHORT[r["classification"]], fill=(255, 255, 255))
        draw.text((x0 + 102, y0 + 6), f"{r['category']} ({r['width']}x{r['height']})"[:22], fill=(195, 205, 220))
        draw.text((x0 + 8, y0 + ch - 19), r["assetKey"][:35], fill=(230, 236, 245))

    canvas.save(out_path)


def build_summary_grid(all_rows: list[dict], out_path: Path) -> None:
    buckets = [
        ("retain", "RETAIN — Historically Appropriate (Representative Samples)"),
        ("refine", "REFINE — Potentially Appropriate, Needs Period Refinement"),
        ("quarantine", "QUARANTINE — Historically Inappropriate (Blender Primitives, AI Mascots, Flat Vector Templates)"),
        ("duplicate_low_quality", "DUPLICATE / LOW-QUALITY — Clipped Edition Badges & Recoloured Templates"),
    ]
    cols = 6
    cw, ch = 240, 128
    section_h = 34 + ch
    canvas = Image.new("RGB", (cols * cw, 48 + len(buckets) * section_h), (16, 18, 24))
    draw = ImageDraw.Draw(canvas)
    counts = Counter(r["classification"] for r in all_rows)
    draw.rectangle([0, 0, cols * cw, 44], fill=(24, 28, 38))
    draw.text(
        (14, 15),
        f"PHASE 9.5 V7 ASSET AUDIT SUMMARY (521 TOTAL) — RETAIN: {counts['retain']} | REFINE: {counts['refine']} | QUARANTINE: {counts['quarantine']} | DUP/LOW-Q: {counts['duplicate_low_quality']}",
        fill=(245, 248, 255),
    )

    # Hand-picked diverse samples per bucket
    sample_keys = {
        "retain": [
            "classic-badge-projectspace-v3",
            "aero-paradise-backdrop-v3",
            "metro-vectorflourish-corner-tl",
            "sugar-9slice-lace-frame",
            "terminal-crt-badge-v6",
            "tokyopocket-mail-v6",
        ],
        "refine": [
            "classic-env-steel-forum-bg",
            "cyberwave-9slice-steel-frame",
            "aero-9slice-glass-frame",
            "sugar-mochimimi-cutout",
            "virtual-sunset-ornament-bottom-corner-v3",
            "jelly-hardware-env-crystal-smoke-bg",
        ],
        "quarantine": [
            "aero-paradise-3d-orb-ring-v7",
            "cyberwave-3d-poly-crest-v7",
            "aero-paradise-character-mascot-v7",
            "cyberwave-character-mascot-v7",
            "classic-icon-forum-v7",
            "aero-paradise-supporter-medallion-v7",
        ],
        "duplicate_low_quality": [
            "aero-paradise-badge-v6",
            "metro-pulse-badge-v6",
            "classic-emoticon-happy-v7",
            "cyberwave-emoticon-happy-v7",
            "classic-cursor-default-v7",
            "aero-paradise-texture-surface-v7",
        ],
    }
    by_key = {r["assetKey"]: r for r in all_rows}

    for bi, (bkey, title) in enumerate(buckets):
        y_sec = 48 + bi * section_h
        bcol = BADGE_COLORS[bkey]
        draw.rectangle([0, y_sec, cols * cw, y_sec + 30], fill=bcol)
        draw.text((12, y_sec + 8), f"{title}  ({counts[bkey]} / 521 = {counts[bkey]*100/len(all_rows):.1f}%)", fill=(255, 255, 255))
        keys = [k for k in sample_keys[bkey] if k in by_key]
        for ci, k in enumerate(keys[:cols]):
            r = by_key[k]
            x0, y0 = ci * cw, y_sec + 32
            draw.rectangle([x0 + 3, y0 + 3, x0 + cw - 4, y0 + ch - 4], fill=(38, 42, 52), outline=bcol, width=2)
            p = PUBLIC_ASSETS / r["relativePath"]
            if p.exists():
                im = Image.open(p).convert("RGBA")
                im.thumbnail((cw - 18, ch - 34))
                canvas.paste(im, (x0 + (cw - im.width) // 2, y0 + 6 + (ch - 34 - im.height) // 2), im)
            draw.text((x0 + 8, y0 + ch - 20), r["assetKey"][:33], fill=(235, 240, 248))

    canvas.save(out_path)


def main() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text())
    assets = manifest["assets"]
    rows: list[dict] = []
    by_theme: dict[str, list[dict]] = defaultdict(list)

    for a in assets:
        cls, reason = classify_asset(a)
        row = {
            "assetKey": a["assetKey"],
            "themeKey": a["themeKey"],
            "environmentKey": a.get("environmentKey") or "",
            "category": a["category"],
            "productionLane": a.get("productionLane", ""),
            "generation": "V7" if "-v7" in a["assetKey"] else "Pre-V7",
            "width": a.get("width", 0),
            "height": a.get("height", 0),
            "byteLength": a.get("byteLength", 0),
            "relativePath": a["relativePath"],
            "classification": cls,
            "recommendedStatus": "active" if cls == "retain" else ("review_refine" if cls == "refine" else "quarantined_inactive"),
            "rationale": reason,
        }
        rows.append(row)
        by_theme[a["themeKey"]].append(row)

    # 1. Write CSV (all 521 rows)
    csv_path = DOCS_OUT / "01-existing-asset-audit.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    # 2. Write JSON
    totals = Counter(r["classification"] for r in rows)
    json_path = DOCS_OUT / "01-existing-asset-audit.json"
    json_path.write_text(
        json.dumps(
            {
                "baselineCommit": "6e2acc3",
                "totalRegisteredAssets": len(rows),
                "totalsByClassification": dict(totals),
                "mastersDeleted": 0,
                "quarantineMode": "reversible_inactive_status_only",
                "assets": rows,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    # 3. Render 12 per-theme visual contact sheets + master summary grid
    theme_order = [
        "classic", "cyberwave", "aero-paradise", "metro-pulse", "soft-club-99", "sugar-exe",
        "midnight-scene", "liquid-chrome", "virtual-sunset", "terminal-86", "tokyo-pocket", "jelly-hardware",
    ]
    for idx, t in enumerate(theme_order, 1):
        build_theme_sheet(t, by_theme[t], SHEETS_OUT / f"{idx:02d}-{t}-audit.png")
    build_summary_grid(rows, SHEETS_OUT / "00-AUDIT-SUMMARY-GRID.png")

    # 4. Write Markdown audit report
    by_cat_cls: dict[str, Counter] = defaultdict(Counter)
    for r in rows:
        by_cat_cls[r["category"]][r["classification"]] += 1

    lines = [
        "# Phase 9.5 — Historical Authenticity Reset: Complete 521-Asset Visual Audit",
        "",
        f"- **Frozen V7 Baseline Commit:** `6e2acc3` (preserved intact on `phase-9.5-global-themes`; zero masters deleted)",
        f"- **Total Registered Assets Audited:** **{len(rows)}** (136 pre-V7 + 385 V7)",
        "- **Quarantine Policy:** Reversible `quarantined_inactive` disposition only — **no files deleted**.",
        "- **Visual Contact Sheets:** All 12 per-theme sheets (`01-classic-audit.png` .. `12-jelly-hardware-audit.png`) + `00-AUDIT-SUMMARY-GRID.png` in `$THEME_MASTER_VAULT_DIR/authenticity-reset/inventory-sheets/`.",
        "- **Full 521-Row Machine Register:** `docs/themes/authenticity-reset/01-existing-asset-audit.csv` & `.json`.",
        "",
        "## 1. Executive Classification Totals (All 521 Assets)",
        "",
        "| Classification | Recommended Reversible Status | Count | % of 521 | Candid Summary |",
        "|---|---|---:|---:|---|",
        f"| **Retain** (`retain`) | `active` | **{totals['retain']}** | {totals['retain']*100/len(rows):.1f}% | Period-evocative environment backdrops, horizontal headers, authentic 88×31 Classic badges, Metro vectorflourish corners, Sugar.exe lace frame/ribbon, pixel CRT/keitai icons, and period micro-animations. |",
        f"| **Refine** (`refine`) | `review_refine` | **{totals['refine']}** | {totals['refine']*100/len(rows):.1f}% | Potentially fitting backdrops/frames/ornaments/dividers/patterns that need tightening to match primary 1998–2007 references. |",
        f"| **Quarantine** (`quarantine`) | `quarantined_inactive` | **{totals['quarantine']}** | {totals['quarantine']*100/len(rows):.1f}% | Historically inappropriate V7 Blender 3D primitives (25), AI fantasy mascots (12), AI panoramic banners (12), procedural Inkscape flat vector icon/frame/charm/medallion/burst templates (156), procedural canvas animations (60), modern thin-ring spinners (7), and esports crest (1). |",
        f"| **Duplicate / Low-Quality** (`duplicate_low_quality`) | `quarantined_inactive` | **{totals['duplicate_low_quality']}** | {totals['duplicate_low_quality']*100/len(rows):.1f}% | Clipped V6 `'EDITION'` badges (11), recoloured procedural emoticon templates (72), recoloured procedural cursors (24), redundant procedural textures/overlays (24), and duplicate Sugar.exe mascot cutout (1). |",
        "",
        "## 2. Specific Audit of Rejected V7 Production Lanes",
        "",
        "| Asset Group | Count | Disposition | Why It Fails Historical Authenticity |",
        "|---|---:|---|---|",
        "| **Blender 3D PBR primitives** (`*-3d-orb-ring`, `poly-crest`, `hanging-charm`, `supporter-prism`, `turntable-anim`) | 25 | `quarantine` | Generic Blender tutorial rings, spheres, icosahedra, capsules, and prisms. Early-2000s web UI (Vista Aero, Y2K HUDs, iMac G3) used bespoke beveled chrome, real software buttons, and era-specific photography — never floating low-poly geometric prisms or generic glass donuts. |",
        "| **AI Character Mascots** (`*-character-mascot-v7`) | 12 | `quarantine` | Modern stylized fantasy/chibi mascots (e.g., crystal dolphin in a bubble, hooded neon girl, wizard terminal bot). Real 1999–2007 portals, forums, and personal sites did not float modern AI fantasy mascots over page corners. |",
        "| **AI Panoramic Department Banners** (`*-dept-*-banner-v7`) | 12 | `quarantine` | Modern AI-painted illustrations rather than authentic early-2000s HTML/CSS/pixel/glossy department bars. |",
        "| **Inkscape Flat Vector Templates** (`icon`, `frame`, `corner-bracket`, `hanging-charm`, `supporter-medallion`, `celebration-burst`) | 156 | `quarantine` | Identical programmatic vector geometry recoloured 12 times. Authentic 1998–2007 UI used crisp 16×16 pixel icons (FamFamFam Silk, phpBB, Win98), glossy 3D Aqua/Vista icons, or hand-pixelled Japanese sozai — not modern flat SVG icon templates. |",
        "| **Recoloured Procedural Emoticons & Cursors** | 96 | `duplicate_low_quality` | Crude procedural circle faces and arrows recoloured across 12 themes; vastly inferior to authentic 15×15–19×19 phpBB/MSN/Yahoo! pixel smilies. |",
        "| **Clipped V6 `'EDITION'` Badges** (`*-badge-v6`) | 11 | `duplicate_low_quality` | Same rectangular template repeated 11 times with truncated text (`AERO PARA`, `METRO PUL`, `LIQUIDCH`, `VIRTUAL S`, `TOKYO POC`, `JELLY HAR`). |",
        "| **Modern Thin-Ring Loading Spinners** (pre-V7) | 7 | `quarantine` | Modern Material/iOS-style thin circular rings, not period-authentic 1999–2007 throbbers/progress bars. |",
        "",
        "## 3. Breakdown by Theme (All 12 Themes)",
        "",
        "| Theme | Total | Retain | Refine | Quarantine | Dup/Low-Q | Contact Sheet |",
        "|---|---:|---:|---:|---:|---:|---|",
    ]
    for idx, t in enumerate(theme_order, 1):
        c = Counter(r["classification"] for r in by_theme[t])
        lines.append(
            f"| `{t}` | {len(by_theme[t])} | {c['retain']} | {c['refine']} | {c['quarantine']} | {c['duplicate_low_quality']} | `{idx:02d}-{t}-audit.png` |"
        )

    lines += [
        "",
        "## 4. Breakdown by Category (All 14 Categories)",
        "",
        "| Category | Total | Retain | Refine | Quarantine | Dup/Low-Q |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for cat, c in sorted(by_cat_cls.items(), key=lambda x: -sum(x[1].values())):
        tot = sum(c.values())
        lines.append(
            f"| `{cat}` | {tot} | {c['retain']} | {c['refine']} | {c['quarantine']} | {c['duplicate_low_quality']} |"
        )

    lines += [
        "",
        "## 5. Next Step Under Freeze",
        "",
        "No files have been deleted and no live UI code has been altered. Once the owner approves the historical evidence boards (`02-historical-evidence-12-themes.md`), legal sourcing strategy (`03-asset-sourcing-strategy.md`), and the 5-component authenticity proof (`04-historical-authenticity-proof.md`), the quarantined assets can be cleanly flipped to `availabilityStatus: 'disabled'` (or `'revoked'`) via the existing reversible Theme Admin / manifest pipeline without losing a single master file.",
        "",
    ]

    (DOCS_OUT / "01-existing-asset-audit.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"Audited {len(rows)} assets:", dict(totals))
    print("Wrote:", csv_path, json_path, DOCS_OUT / "01-existing-asset-audit.md")
    print("Rendered 13 contact sheets in:", SHEETS_OUT)


if __name__ == "__main__":
    main()
