#!/usr/bin/env python3
"""
Phase 9.5 — Group B Historical Component Systems Micro-Assets
Themes: Sugar.exe, Tokyo Pocket, Midnight Scene, Soft Club 99.

Authors ONLY the small, purposeful 16x16 / 12x12 / 32x8 period UI micro-assets
(100% original CC0-1.0, lossless WebP, crisp pixel craftsmanship, zero bloat).
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = REPO_ROOT / "apps/web/public/theme-assets/manifest.json"
ASSETS_DIR = REPO_ROOT / "apps/web/public/theme-assets"
VAULT = Path(
    os.environ.get(
        "THEME_MASTER_VAULT_DIR",
        "/Users/asimeonov/Documents/project-space-theme-master-vault",
    )
)
OUT_DIR = VAULT / "authenticity-reset/group-b"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def draw_grid(grid: list[str], pal: dict[str, tuple[int, int, int, int]]) -> Image.Image:
    im = Image.new("RGBA", (len(grid[0]), len(grid)), (0, 0, 0, 0))
    px = im.load()
    for y, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch in pal:
                px[x, y] = pal[ch]
    return im


def main() -> None:
    specs: list[tuple[str, str, str, str, str, str, Image.Image]] = []

    # 1. SUGAR.EXE (1998-2008 Japanese sozai-ya)
    sg = {
        "O": (158, 26, 88, 255),
        "P": (255, 198, 226, 255),
        "H": (244, 114, 182, 255),
        "W": (255, 255, 255, 255),
        "M": (134, 239, 172, 255),
    }
    specs.append(("sugar-exe", "sugar-icon-forum-16px", "sugar-icon-forum-16px.webp", "icon", "sugar_icon_forum", "Sugar.exe 16x16 pixel diary forum icon", draw_grid([
        "................",
        "..OOOOOOOOOOO...",
        "..OPWWWWWWWWOO..",
        "..OPWWWHHHWWWO..",
        "..OPWWWWWWWWWO..",
        "..OPWWHHHHWWWO..",
        "..OPWWWWWWWWWO..",
        "..OPWWHHHHWWWO..",
        "..OPWWWWWWWWWO..",
        "..OPWWHHWWWWWO..",
        "..OPWWWWWWWWWO..",
        "..OPPPPPPPPPPO..",
        "..OOOOOOOOOOOO..",
        "................",
        "................",
        "................",
    ], sg)))
    specs.append(("sugar-exe", "sugar-icon-mail-16px", "sugar-icon-mail-16px.webp", "icon", "sugar_icon_mail", "Sugar.exe 16x16 pixel love-letter mail icon", draw_grid([
        "................",
        "................",
        ".OOOOOOOOOOOOOO.",
        ".OWWWWWWWWWWWWO.",
        ".OOWWWWWWWWWWOO.",
        ".OWOOWWWWWWOOWO.",
        ".OWWWOOWWOOWWWO.",
        ".OWWWWHHHWWWWWO.",
        ".OWWWWOHOWWWWWO.",
        ".OWWWPOPOPWWWWO.",
        ".OWWPPPPPPPWWO..",
        ".OPPPPPPPPPPPPO.",
        ".OOOOOOOOOOOOOO.",
        "................",
        "................",
        "................",
    ], sg)))
    specs.append(("sugar-exe", "sugar-icon-profile-16px", "sugar-icon-profile-16px.webp", "icon", "sugar_icon_profile", "Sugar.exe 16x16 pixel ribbon profile charm", draw_grid([
        "................",
        "................",
        "..OOOO....OOOO..",
        ".OHHHHO..OHHHHO.",
        ".OHWWHHOOHHWWHO.",
        ".OHHHHHHHHOHHHO.",
        "..OOOHHWWHOOOO..",
        "....OHHHHHHO....",
        "...OOHHWWHOO....",
        "..OHHHO..OHHHO..",
        "..OHHO....OHHO..",
        "..OOO......OOO..",
        "................",
        "................",
        "................",
        "................",
    ], sg)))
    specs.append(("sugar-exe", "sugar-icon-online-12px", "sugar-icon-online-12px.webp", "icon", "sugar_icon_online", "Sugar.exe 12x12 mint sparkle star online LED", draw_grid([
        "............",
        ".....OO.....",
        "....OMMO....",
        ".OOOMWWMO00.",
        ".OMMMWWMMMO.",
        "..OOMMMMOO..",
        "...OMMMMO...",
        "..OMMOOMMO..",
        "..OOO..OOO..",
        "............",
        "............",
        "............",
    ], {**sg, "0": (158, 26, 88, 255)})))

    # 2. TOKYO POCKET (1999-2009 INFOBAR / i-mode keitai)
    tk = {
        "K": (34, 39, 50, 255),
        "R": (217, 56, 41, 255),
        "I": (250, 248, 242, 255),
        "B": (29, 59, 115, 255),
        "G": (34, 197, 94, 255),
    }
    specs.append(("tokyo-pocket", "tokyo-icon-forum-16px", "tokyo-icon-forum-16px.webp", "icon", "tokyo_icon_forum", "Tokyo Pocket 16x16 keitai BBS tile icon", draw_grid([
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KRRRRKIIIIIIKK.",
        ".KRRRRKIIIIIIKK.",
        ".KKKKKKKKKKKKKK.",
        ".KIIIIKBBBBBBKK.",
        ".KIIIIKBBBBBBKK.",
        ".KKKKKKKKKKKKKK.",
        ".KBBBBKIIIIIIKK.",
        ".KBBBBKIIIIIIKK.",
        ".KKKKKKKKKKKKKK.",
        ".KIIIIKRRRRRRKK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], tk)))
    specs.append(("tokyo-pocket", "tokyo-icon-mail-16px", "tokyo-icon-mail-16px.webp", "icon", "tokyo_icon_mail", "Tokyo Pocket 16x16 i-mode mail icon", draw_grid([
        "................",
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KIIIIIIIIIIIIK.",
        ".KKIIIIIIIIIIKK.",
        ".KIKKIIIIIIKKIK.",
        ".KIIKKIIIIKKIIK.",
        ".KIIIKKIIKKIIIK.",
        ".KIIIIKRRKIIIIK.",
        ".KIIIIKRRKIIIIK.",
        ".KIIIIIIIIIIIIK.",
        ".KBBBBBBBBBBBBK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], tk)))
    specs.append(("tokyo-pocket", "tokyo-icon-profile-16px", "tokyo-icon-profile-16px.webp", "icon", "tokyo_icon_profile", "Tokyo Pocket 16x16 keitai contact charm", draw_grid([
        "................",
        "....KKKKKKKK....",
        "...KIIIIIIIIK...",
        "...KIKKKKKKIK...",
        "...KIKIIIIKIK...",
        "...KIKKKKKKIK...",
        "...KIIIIIIIIK...",
        "..KKKKKKKKKKKK..",
        "..KRRRKKBBBBBK..",
        "..KRRRKKBBBBBK..",
        "..KKKKKKKKKKKK..",
        "..KIIIKKIIIIKK..",
        "..KKKKKKKKKKKK..",
        "................",
        "................",
        "................",
    ], tk)))
    specs.append(("tokyo-pocket", "tokyo-icon-online-12px", "tokyo-icon-online-12px.webp", "icon", "tokyo_icon_online", "Tokyo Pocket 12x12 keitai green signal bars LED", draw_grid([
        "............",
        "........GG..",
        "........GG..",
        ".....GG.GG..",
        ".....GG.GG..",
        "..GG.GG.GG..",
        "..GG.GG.GG..",
        "..GG.GG.GG..",
        ".KKKKKKKKKK.",
        "............",
        "............",
        "............",
    ], tk)))
    specs.append(("tokyo-pocket", "tokyo-divider-infobar-tile", "tokyo-divider-infobar-tile.webp", "divider", "section_divider", "Tokyo Pocket 32x8 INFOBAR ceramic mosaic divider", draw_grid([
        "................................",
        "KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK",
        "KRRRRRRKIIIIIIIKBBBBBBBKIIIIIIIK",
        "KRRRRRRKIIIIIIIKBBBBBBBKIIIIIIIK",
        "KRRRRRRKIIIIIIIKBBBBBBBKIIIIIIIK",
        "KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK",
        "................................",
        "................................",
    ], tk)))

    # 3. MIDNIGHT SCENE (2003-2009 MySpace band-page crimson velvet & zine)
    ms = {
        "K": (13, 9, 11, 255),
        "R": (176, 22, 54, 255),
        "H": (255, 110, 140, 255),
        "W": (245, 237, 240, 255),
    }
    specs.append(("midnight-scene", "midnight-icon-forum-16px", "midnight-icon-forum-16px.webp", "icon", "midnight_icon_forum", "Midnight Scene 16x16 zine flyer forum icon", draw_grid([
        "................",
        ".RRRRRRRRRRRRRR.",
        ".RKKKKKKKKKKKKR.",
        ".RKWWWWWWWWWWKR.",
        ".RKKKKKKKKKKKKR.",
        ".RKHRHRHRHRHRKR.",
        ".RKRHRHRHRHRHKR.",
        ".RKKKKKKKKKKKKR.",
        ".RKWWWWWWKKKKKR.",
        ".RKKKKKKKKKKKKR.",
        ".RKWWWWWWWWKKKR.",
        ".RKKKKKKKKKKKKR.",
        ".RRRRRRRRRRRRRR.",
        "................",
        "................",
        "................",
    ], ms)))
    specs.append(("midnight-scene", "midnight-icon-mail-16px", "midnight-icon-mail-16px.webp", "icon", "midnight_icon_mail", "Midnight Scene 16x16 crimson wax-seal mail icon", draw_grid([
        "................",
        "................",
        ".HHHHHHHHHHHHHH.",
        ".HKKKKKKKKKKKKH.",
        ".HKWKKKKKKKKWKH.",
        ".HKKWKKKKKKWKKH.",
        ".HKKKWKKKKWKKKH.",
        ".HKKKKRRRRKKKKH.",
        ".HKKKKRHHKRKKKH.",
        ".HKKKKRRRRKKKKH.",
        ".HKKKKKKKKKKKKH.",
        ".HRRRRRRRRRRRRH.",
        ".HHHHHHHHHHHHHH.",
        "................",
        "................",
        "................",
    ], ms)))
    specs.append(("midnight-scene", "midnight-icon-profile-16px", "midnight-icon-profile-16px.webp", "icon", "midnight_icon_profile", "Midnight Scene 16x16 crimson pixel star profile icon", draw_grid([
        "................",
        ".......HH.......",
        "......HRRH......",
        "......HRRH......",
        ".HHHHHRRRRHhhhh.",
        "..HRRRRRRRRRRH..",
        "...HRRRWWRRRH...",
        "....HRRRRRRH....",
        "...HRRRRRRRRH...",
        "..HRRRH..HRRRH..",
        "..HRRH....HRRH..",
        "..HHH......HHH..",
        "................",
        "................",
        "................",
        "................",
    ], {**ms, "h": (255, 110, 140, 255)})))
    specs.append(("midnight-scene", "midnight-icon-online-12px", "midnight-icon-online-12px.webp", "icon", "midnight_icon_online", "Midnight Scene 12x12 crimson pulse online LED", draw_grid([
        "............",
        "...HHHHHH...",
        "..HRRRRRRH..",
        ".HRWWRRRRRH.",
        ".HRWRRRRRRH.",
        ".HRRRRRRRRH.",
        ".HRRRRRRRRH.",
        "..HRRRRRRH..",
        "...HHHHHH...",
        "............",
        "............",
        "............",
    ], ms)))
    specs.append(("midnight-scene", "midnight-divider-checker-tile", "midnight-divider-checker-tile.webp", "divider", "section_divider", "Midnight Scene 32x8 black/crimson 4px checkerboard divider", draw_grid([
        "RRRRKKKKRRRRKKKKRRRRKKKKRRRRKKKK",
        "RRRRKKKKRRRRKKKKRRRRKKKKRRRRKKKK",
        "RRRRKKKKRRRRKKKKRRRRKKKKRRRRKKKK",
        "RRRRKKKKRRRRKKKKRRRRKKKKRRRRKKKK",
        "KKKKRRRRKKKKRRRRKKKKRRRRKKKKRRRR",
        "KKKKRRRRKKKKRRRRKKKKRRRRKKKKRRRR",
        "KKKKRRRRKKKKRRRRKKKKRRRRKKKKRRRR",
        "KKKKRRRRKKKKRRRRKKKKRRRRKKKKRRRR",
    ], ms)))

    # 4. SOFT CLUB 99 (1996-2003 Swiss architectural frosted editorial)
    sc = {
        "D": (38, 59, 52, 255),
        "S": (124, 143, 135, 255),
        "L": (222, 232, 227, 255),
        "W": (255, 255, 255, 255),
        "G": (52, 168, 120, 255),
    }
    specs.append(("soft-club-99", "softclub-icon-forum-16px", "softclub-icon-forum-16px.webp", "icon", "softclub_icon_forum", "Soft Club 99 16x16 Swiss editorial index icon", draw_grid([
        "................",
        ".DDDDDDDDDDDDDD.",
        ".DWWWWWWWWWWWWD.",
        ".DWDDWWSSSSSSWD.",
        ".DWWWWWWWWWWWWD.",
        ".DSSSSSSSSSSSSD.",
        ".DWLWWWWWWWWLWD.",
        ".DWLWWDDDDWWLWD.",
        ".DWLWWWWWWWWLWD.",
        ".DWLWWDDDDWWLWD.",
        ".DWLWWWWWWWWLWD.",
        ".DWWWWWWWWWWWWD.",
        ".DDDDDDDDDDDDDD.",
        "................",
        "................",
        "................",
    ], sc)))
    specs.append(("soft-club-99", "softclub-icon-mail-16px", "softclub-icon-mail-16px.webp", "icon", "softclub_icon_mail", "Soft Club 99 16x16 architectural mail envelope", draw_grid([
        "................",
        "................",
        ".DDDDDDDDDDDDDD.",
        ".DWWWWWWWWWWWWD.",
        ".DDWWWWWWWWWWDD.",
        ".DWDDWWWWWWDDWD.",
        ".DWWWDDWWDDWWWD.",
        ".DWWWWWDDWWWWWD.",
        ".DWWWWWLLWWWWWD.",
        ".DWWWWLLLLWWWWD.",
        ".DWWWLLLLLLWWWD.",
        ".DLLLLLLLLLLLLD.",
        ".DDDDDDDDDDDDDD.",
        "................",
        "................",
        "................",
    ], sc)))
    specs.append(("soft-club-99", "softclub-icon-profile-16px", "softclub-icon-profile-16px.webp", "icon", "softclub_icon_profile", "Soft Club 99 16x16 minimalist geometric profile badge", draw_grid([
        "................",
        ".DDDDDDDDDDDDDD.",
        ".DLLLLLLLLLLLLD.",
        ".DLWWDDDDDDWWLD.",
        ".DLWWDWWWWWDWLD.",
        ".DLWWDWWWWWDWLD.",
        ".DLWWDDDDDDWWLD.",
        ".DLLLLLLLLLLLLD.",
        ".DLWDDDDDDDDWLD.",
        ".DLWDGGGGGGDWLD.",
        ".DLWDDDDDDDDWLD.",
        ".DLLLLLLLLLLLLD.",
        ".DDDDDDDDDDDDDD.",
        "................",
        "................",
        "................",
    ], sc)))
    specs.append(("soft-club-99", "softclub-icon-online-12px", "softclub-icon-online-12px.webp", "icon", "softclub_icon_online", "Soft Club 99 12x12 calm sage-mint square LED", draw_grid([
        "............",
        ".DDDDDDDDDD.",
        ".DGGGGGGGGD.",
        ".DGWWGGGGGD.",
        ".DGWGGGGGGD.",
        ".DGGGGGGGGD.",
        ".DGGGGGGGGD.",
        ".DGGGGGGGGD.",
        ".DDDDDDDDDD.",
        "............",
        "............",
        "............",
    ], sc)))
    specs.append(("soft-club-99", "softclub-divider-swiss-tile", "softclub-divider-swiss-tile.webp", "divider", "section_divider", "Soft Club 99 32x9 Swiss hairline & architectural square divider", draw_grid([
        "................................",
        "..............DDDD..............",
        "..............DLLD..............",
        "SSSSSSSSSSSSSSDLLDSSSSSSSSSSSSSS",
        "WWWWWWWWWWWWWWDDDDWWWWWWWWWWWWWW",
        "................................",
        "................................",
        "................................",
        "................................",
    ], sc)))

    manifest = json.loads(MANIFEST_PATH.read_text())
    new_keys = {s[1] for s in specs}
    manifest["assets"] = [a for a in manifest["assets"] if a["assetKey"] not in new_keys]

    for theme_key, key, fname, cat, slot, alt, im in specs:
        tdir = ASSETS_DIR / theme_key
        tdir.mkdir(parents=True, exist_ok=True)
        out_path = tdir / fname
        im.save(out_path, format="WEBP", lossless=True, quality=100)
        rel = f"{theme_key}/{fname}"
        manifest["assets"].append(
            {
                "assetKey": key,
                "themeKey": theme_key,
                "environmentKey": None,
                "category": cat,
                "department": "global",
                "slot": slot,
                "mimeType": "image/webp",
                "width": im.width,
                "height": im.height,
                "provenanceSummary": f"Original Phase 9.5 Group B Historical Design System: hand-authored pixel/UI asset ({im.width}x{im.height}, CC0-1.0).",
                "productionLane": "lane_d_pixel_sprite",
                "transparencyMode": "alpha_rgba",
                "sha256": sha256_file(out_path),
                "byteLength": out_path.stat().st_size,
                "altText": alt,
                "decorative": True,
                "licenseSpdx": "CC0-1.0",
                "countsAsDistinctOriginal": True,
                "visualReviewStatus": "pending_owner_review",
                "availabilityStatus": "active",
                "cachePolicy": "revalidated_short",
                "publicUrl": f"/theme-assets/{rel}",
                "relativePath": rel,
            }
        )

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    # Render crisp 1x + 3x contact sheet of all 19 Group B micro-assets
    cw, ch = 220, 92
    cols = 5
    rows = 4
    canvas = Image.new("RGB", (cols * cw, rows * ch + 40), (242, 240, 244))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, 0, cols * cw, 36], fill=(38, 59, 52))
    d.text((12, 11), "GROUP B MICRO-ASSETS (SUGAR.EXE / TOKYO POCKET / MIDNIGHT SCENE / SOFT CLUB 99) — 1x + 3x", fill=(255, 255, 255))
    for i, (tk, k, fn, *_rest) in enumerate(specs):
        r, c = divmod(i, cols)
        x0, y0 = c * cw, r * ch + 40
        bg = (18, 12, 15) if tk == "midnight-scene" else (255, 255, 255)
        fg = (245, 237, 240) if tk == "midnight-scene" else (24, 24, 28)
        d.rectangle([x0 + 3, y0 + 3, x0 + cw - 4, y0 + ch - 4], fill=bg, outline=(124, 143, 135))
        im = Image.open(ASSETS_DIR / tk / fn).convert("RGBA")
        canvas.paste(im, (x0 + 16, y0 + 26), im)
        z = im.resize((im.width * 3, im.height * 3), Image.Resampling.NEAREST)
        canvas.paste(z, (x0 + 62, y0 + 16), z)
        d.text((x0 + 8, y0 + ch - 18), f"{k}"[:31], fill=fg)
    out_sheet = OUT_DIR / "00-group-b-micro-assets-sheet.png"
    canvas.save(out_sheet)
    print(f"Registered {len(specs)} Group B micro-assets. Sheet saved to {out_sheet}")


if __name__ == "__main__":
    main()
