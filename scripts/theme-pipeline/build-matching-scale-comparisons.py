#!/usr/bin/env python3
"""
Builds a high-resolution, matching-scale 1:1 side-by-side historical component
comparison plate for Phase 9.5, explicitly distinguishing:
  - [VERIFIED PRIMARY HISTORICAL REFERENCE]
  - [MODERN STYLISTIC / PALETTE INTERPRETATION]
"""

from __future__ import annotations

import os
from pathlib import Path
from PIL import Image, ImageDraw

VAULT = Path(
    os.environ.get(
        "THEME_MASTER_VAULT_DIR",
        "/Users/asimeonov/Documents/project-space-theme-master-vault",
    )
)
AUTH = VAULT / "authenticity-reset"
REF = VAULT / "references/direct-visual-study"


def fit_crop(im: Image.Image, target_w: int, target_h: int) -> Image.Image:
    im = im.convert("RGB")
    scale = min(target_w / im.width, target_h / im.height)
    nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    bg = Image.new("RGB", (target_w, target_h), (12, 16, 20))
    bg.paste(resized, ((target_w - nw) // 2, (target_h - nh) // 2))
    return bg


def main():
    out = AUTH / "00-matching-scale-historical-comparisons.png"
    cw, ch = 1800, 1980
    canvas = Image.new("RGB", (cw, ch), (10, 14, 18))
    draw = ImageDraw.Draw(canvas)

    draw.rectangle([0, 0, cw, 62], fill=(15, 38, 56))
    draw.text(
        (24, 14),
        "PROJECT SPACE PHASE 9.5 — MATCHING-SCALE SIDE-BY-SIDE COMPONENT COMPARISONS",
        fill=(255, 255, 255),
    )
    draw.text(
        (24, 36),
        "Explicitly distinguishing Verified Primary Historical References vs Modern Stylistic / Owner-Palette Interpretations",
        fill=(186, 224, 245),
    )

    pairs = [
        (
            "1. CLASSIC (Approved 8bce1e4) — [VERIFIED PRIMARY REF] phpBB 2.0 subSilver (2004)",
            REF / "classic-phpbb2-2004.png",
            "Project Space Classic — Forum Table & Headers (1:1 Portal Scale)",
            AUTH / "classic-system/02-classic-after-forum.png",
            (15, 77, 122),
        ),
        (
            "2. CYBERWAVE 2000 — [VERIFIED PRIMARY REF] 2001 Tech/Flash Portal Chassis",
            REF / "cyber-2-13079357.jpg",
            "Project Space Cyberwave 2000 — Steel HUD Homepage (WCAG AA Modern Contrast)",
            AUTH / "group-a/cyberwave-01-homepage.png",
            (20, 52, 88),
        ),
        (
            "3. AERO PARADISE — [VERIFIED PRIMARY REF] 2007 Frutiger Aero Glass UI",
            REF / "aero-2-13413458.jpg",
            "Project Space Aero Paradise — Specular Glass Homepage (0px Structural Radius)",
            AUTH / "group-a/aero-paradise-01-homepage.png",
            (12, 86, 128),
        ),
        (
            "4. METRO PULSE — [FORM REF + OWNER PALETTE INTERPRETATION] Vectorflourish / Black + Green",
            REF / "metro-1-39260922.jpg",
            "Project Space Metro Pulse — Restored Black / Dark-Green / Light-Green System",
            AUTH / "group-a/metro-pulse-01-homepage.png",
            (19, 111, 70),
        ),
        (
            "5. SUGAR.EXE — [VERIFIED PRIMARY REF] 2002 GeoCities / Japanese Sozai Pixel Page",
            REF / "sugar-geo-2-18377566.jpg",
            "Project Space Sugar.exe — Gingham Lace & Strawberry Pixel Chrome",
            AUTH / "group-b/sugar-exe-01-homepage.png",
            (148, 22, 80),
        ),
    ]

    pad = 22
    col_w = (cw - pad * 3) // 2
    row_h = 360
    for idx, (l_title, l_path, r_title, r_path, hbg) in enumerate(pairs):
        y = 80 + idx * (row_h + 18)
        for col_idx, (title, p) in enumerate([(l_title, l_path), (r_title, r_path)]):
            x = pad + col_idx * (col_w + pad)
            draw.rectangle([x, y, x + col_w, y + row_h], fill=(18, 22, 28), outline=hbg, width=2)
            draw.rectangle([x, y, x + col_w, y + 30], fill=hbg)
            draw.text((x + 10, y + 8), title, fill=(255, 255, 255))
            if p.exists():
                im = fit_crop(Image.open(p), col_w - 8, row_h - 38)
                canvas.paste(im, (x + 4, y + 34))
            else:
                draw.text((x + 16, y + 50), f"Missing: {p}", fill=(255, 110, 110))

    canvas.save(out)
    print(f"Saved {out}")


if __name__ == "__main__":
    main()
