#!/usr/bin/env python3
"""
Phase 9.5 — Group C Historical Component Systems Micro-Assets
Themes: Liquid Chrome, Virtual Sunset, Terminal 86, Jelly Hardware.

Authors ONLY the small, purposeful 16x16 / 12x12 / 32x9 period UI micro-assets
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
OUT_DIR = VAULT / "authenticity-reset/group-c"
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

    # 1. LIQUID CHROME (1998-2004 Metalheart / brushed mercury)
    lc = {
        "K": (16, 20, 26, 255),
        "D": (66, 78, 92, 255),
        "S": (148, 166, 186, 255),
        "W": (235, 244, 255, 255),
        "C": (110, 210, 240, 255),
    }
    specs.append(("liquid-chrome", "chrome-icon-forum-16px", "chrome-icon-forum-16px.webp", "icon", "chrome_icon_forum", "Liquid Chrome 16x16 brushed-steel forum plate", draw_grid([
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KWWWWWWWWWWWWK.",
        ".KSSSSSSSSSSSSK.",
        ".KDDDDDDDDDDDDK.",
        ".KSSWWWWWWWWSSK.",
        ".KDDDDDDDDDDDDK.",
        ".KSSWWWWWWWWSSK.",
        ".KDDDDDDDDDDDDK.",
        ".KSSWWWWWWSSSSK.",
        ".KSSSSSSSSSSSSK.",
        ".KDDDDDDDDDDDDK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], lc)))
    specs.append(("liquid-chrome", "chrome-icon-mail-16px", "chrome-icon-mail-16px.webp", "icon", "chrome_icon_mail", "Liquid Chrome 16x16 metallic mail capsule", draw_grid([
        "................",
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KWWWWWWWWWWWWK.",
        ".KKSSSSSSSSSSKK.",
        ".KWKKSSSSSSKKWK.",
        ".KSSWKKSSKKWSSK.",
        ".KDDDDWKKWDDDDK.",
        ".KDDDDDCCDDDDDK.",
        ".KDDSSSSSSSSDDK.",
        ".KSSSSSSSSSSSSK.",
        ".KDDDDDDDDDDDDK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], lc)))
    specs.append(("liquid-chrome", "chrome-icon-profile-16px", "chrome-icon-profile-16px.webp", "icon", "chrome_icon_profile", "Liquid Chrome 16x16 mercury profile emblem", draw_grid([
        "................",
        ".....KKKKKK.....",
        "....KWWWWWWK....",
        "....KWSSSSWK....",
        "....KSSSSSSK....",
        "....KDDDDDDK....",
        ".....KKKKKK.....",
        "...KKWWWWWWKK...",
        "..KWWSSSSSSWWK..",
        "..KSSSSSSSSSSK..",
        "..KDDDDDDDDDDK..",
        "..KDDDDDDDDDDK..",
        "..KKKKKKKKKKKK..",
        "................",
        "................",
        "................",
    ], lc)))
    specs.append(("liquid-chrome", "chrome-icon-online-12px", "chrome-icon-online-12px.webp", "icon", "chrome_icon_online", "Liquid Chrome 12x12 mercury-cyan status LED", draw_grid([
        "............",
        "..KKKKKKKK..",
        ".KWWWWWWWWK.",
        ".KWCCCCCCWK.",
        ".KWCWWCCCWK.",
        ".KWCCCCCCWK.",
        ".KSDDDDDDSK.",
        ".KDDDDDDDDK.",
        "..KKKKKKKK..",
        "............",
        "............",
        "............",
    ], lc)))
    specs.append(("liquid-chrome", "chrome-divider-rivet-tile", "chrome-divider-rivet-tile.webp", "divider", "section_divider", "Liquid Chrome 32x9 brushed-steel & rivet divider", draw_grid([
        "................................",
        "..............KKKK..............",
        "WWWWWWWWWWWWWWKWWKWWWWWWWWWWWWWW",
        "SSSSSSSSSSSSSSKSSKSSSSSSSSSSSSSS",
        "DDDDDDDDDDDDDDKDDKDDDDDDDDDDDDDD",
        "..............KKKK..............",
        "................................",
        "................................",
        "................................",
    ], lc)))

    # 2. VIRTUAL SUNSET (Vaporwave / Hiroshi Nagai / Win95 marble-teal-magenta)
    vs = {
        "K": (42, 24, 64, 255),
        "T": (0, 148, 168, 255),
        "P": (236, 98, 160, 255),
        "Y": (255, 206, 118, 255),
        "W": (255, 250, 255, 255),
    }
    specs.append(("virtual-sunset", "sunset-icon-forum-16px", "sunset-icon-forum-16px.webp", "icon", "sunset_icon_forum", "Virtual Sunset 16x16 Win95-teal forum window icon", draw_grid([
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KTTTTTTTTTTTTK.",
        ".KTWWTTTTTTWWWK.",
        ".KKKKKKKKKKKKKK.",
        ".KWWWWWWWWWWWWK.",
        ".KWPPPPPPPPPPWK.",
        ".KWWWWWWWWWWWWK.",
        ".KWTTTTTTTTTTWK.",
        ".KWWWWWWWWWWWWK.",
        ".KWPPPPPPWWWWWK.",
        ".KWWWWWWWWWWWWK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], vs)))
    specs.append(("virtual-sunset", "sunset-icon-mail-16px", "sunset-icon-mail-16px.webp", "icon", "sunset_icon_mail", "Virtual Sunset 16x16 pastel sunset mail icon", draw_grid([
        "................",
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KYYYYYYYYYYYYK.",
        ".KKYYYYYYYYYYKK.",
        ".KYKKYYYYYYKKYK.",
        ".KPPYKKYYKKYPPK.",
        ".KPPPPPKKPPPPPK.",
        ".KPPPPKTTKPPPPK.",
        ".KPPPKTTTTKPPPK.",
        ".KPPKTTTTTTKPPK.",
        ".KTTTTTTTTTTTTK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], vs)))
    specs.append(("virtual-sunset", "sunset-icon-profile-16px", "sunset-icon-profile-16px.webp", "icon", "sunset_icon_profile", "Virtual Sunset 16x16 sunset horizon profile icon", draw_grid([
        "................",
        ".KKKKKKKKKKKKKK.",
        ".KPPPPPPPPPPPPK.",
        ".KPPPYYYYYYPPPK.",
        ".KPPYYYYYYYYPPK.",
        ".KPPYYYYYYYYPPK.",
        ".KKKKKKKKKKKKKK.",
        ".KTTTTTTTTTTTTK.",
        ".KTWWTTTTTTWWTK.",
        ".KTTTTTTTTTTTTK.",
        ".KTTWWWWWWWWTTK.",
        ".KTTTTTTTTTTTTK.",
        ".KKKKKKKKKKKKKK.",
        "................",
        "................",
        "................",
    ], vs)))
    specs.append(("virtual-sunset", "sunset-icon-online-12px", "sunset-icon-online-12px.webp", "icon", "sunset_icon_online", "Virtual Sunset 12x12 cyan-teal jewel online LED", draw_grid([
        "............",
        "...KKKKKK...",
        "..KTTTTTTK..",
        ".KTWWTTTTTK.",
        ".KTWTTTTTTK.",
        ".KTTTTTTTTK.",
        ".KTTPPPPTTK.",
        "..KPPPPPPK..",
        "...KKKKKK...",
        "............",
        "............",
        "............",
    ], vs)))
    specs.append(("virtual-sunset", "sunset-divider-grid-tile", "sunset-divider-grid-tile.webp", "divider", "section_divider", "Virtual Sunset 32x9 teal/magenta sunset horizon divider", draw_grid([
        "................................",
        "..............PPPP..............",
        "TTTTTTTTTTTTTTYYYYTTTTTTTTTTTTTT",
        "PPPPPPPPPPPPPPYYYYPPPPPPPPPPPPPP",
        "..............TTTT..............",
        "................................",
        "................................",
        "................................",
        "................................",
    ], vs)))

    # 3. TERMINAL 86 (1978-1992 IBM 5151 P39 / VT220 / CP437)
    t86 = {
        "K": (6, 14, 8, 255),
        "G": (56, 232, 108, 255),
        "D": (24, 120, 54, 255),
        "W": (196, 255, 212, 255),
    }
    specs.append(("terminal-86", "term86-icon-forum-16px", "term86-icon-forum-16px.webp", "icon", "term86_icon_forum", "Terminal 86 16x16 CP437 BBS terminal icon", draw_grid([
        "................",
        ".GGGGGGGGGGGGGG.",
        ".GKKKKKKKKKKKKG.",
        ".GKGGWWKKKKKKKG.",
        ".GKKKKKKKKKKKKG.",
        ".GKGGGGGGGGGGKG.",
        ".GKKKKKKKKKKKKG.",
        ".GKGGKKGGGGGGKG.",
        ".GKKKKKKKKKKKKG.",
        ".GKGGKKGGGGKKKG.",
        ".GKKKKKKKKKKKKG.",
        ".GDDDDDDDDDDDDG.",
        ".GGGGGGGGGGGGGG.",
        "................",
        "................",
        "................",
    ], t86)))
    specs.append(("terminal-86", "term86-icon-mail-16px", "term86-icon-mail-16px.webp", "icon", "term86_icon_mail", "Terminal 86 16x16 phosphor mail packet icon", draw_grid([
        "................",
        "................",
        ".GGGGGGGGGGGGGG.",
        ".GKKKKKKKKKKKKG.",
        ".GKGGKKKKKKGGKG.",
        ".GKKGGKKKKGGKKG.",
        ".GKKKGGKKGGKKKG.",
        ".GKKKKGGGGKKKKG.",
        ".GKKKKKWWKKKKKG.",
        ".GKKKKKKKKKKKKG.",
        ".GKDDDDDDDDDDKG.",
        ".GKKKKKKKKKKKKG.",
        ".GGGGGGGGGGGGGG.",
        "................",
        "................",
        "................",
    ], t86)))
    specs.append(("terminal-86", "term86-icon-profile-16px", "term86-icon-profile-16px.webp", "icon", "term86_icon_profile", "Terminal 86 16x16 CRT operator prompt icon", draw_grid([
        "................",
        ".GGGGGGGGGGGGGG.",
        ".GKKKKKKKKKKKKG.",
        ".GKGGKKKKKKKKKG.",
        ".GKKGGKKKKKKKKG.",
        ".GKKKGGKKKKKKKG.",
        ".GKKGGKKKKKKKKG.",
        ".GKGGKKWWWWWWKG.",
        ".GKKKKKKKKKKKKG.",
        ".GKDDDDDDDDDDKG.",
        ".GKKKKKKKKKKKKG.",
        ".GKKKKKKKKKKKKG.",
        ".GGGGGGGGGGGGGG.",
        "................",
        "................",
        "................",
    ], t86)))
    specs.append(("terminal-86", "term86-icon-online-12px", "term86-icon-online-12px.webp", "icon", "term86_icon_online", "Terminal 86 12x12 phosphor carrier-detect block LED", draw_grid([
        "............",
        ".GGGGGGGGGG.",
        ".GKKKKKKKKG.",
        ".GKGGGGGGKG.",
        ".GKGWWGGGKG.",
        ".GKGGGGGGKG.",
        ".GKGGGGGGKG.",
        ".GKKKKKKKKG.",
        ".GGGGGGGGGG.",
        "............",
        "............",
        "............",
    ], t86)))
    specs.append(("terminal-86", "term86-divider-cp437-tile", "term86-divider-cp437-tile.webp", "divider", "section_divider", "Terminal 86 32x8 CP437 double-rule phosphor divider", draw_grid([
        "................................",
        "...............GG...............",
        "GGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGG",
        "...............GG...............",
        "DDDDDDDDDDDDDDGGGGDDDDDDDDDDDDDD",
        "...............GG...............",
        "................................",
        "................................",
    ], t86)))

    # 4. JELLY HARDWARE (1997-2004 Bondi Blue iMac G3 / Atomic Purple polycarbonate)
    jh = {
        "O": (0, 82, 98, 255),
        "B": (0, 158, 178, 255),
        "H": (158, 240, 250, 255),
        "W": (255, 255, 255, 255),
        "G": (46, 214, 134, 255),
    }
    specs.append(("jelly-hardware", "jelly-icon-forum-16px", "jelly-icon-forum-16px.webp", "icon", "jelly_icon_forum", "Jelly Hardware 16x16 Bondi polycarbonate forum icon", draw_grid([
        "................",
        ".OOOOOOOOOOOOOO.",
        ".OHHHHHHHHHHHHO.",
        ".OHWWWWWWWHHHHO.",
        ".OBBBBBBBBBBBBO.",
        ".OBWWBBBBBBBBBO.",
        ".OBBBBBBBBBBBBO.",
        ".OBWWWWWWWWBBBO.",
        ".OBBBBBBBBBBBBO.",
        ".OBWWWWWWBBBBBO.",
        ".OBBBBBBBBBBBBO.",
        ".OHHHHHHHHHHHHO.",
        ".OOOOOOOOOOOOOO.",
        "................",
        "................",
        "................",
    ], jh)))
    specs.append(("jelly-hardware", "jelly-icon-mail-16px", "jelly-icon-mail-16px.webp", "icon", "jelly_icon_mail", "Jelly Hardware 16x16 translucent polycarbonate mail icon", draw_grid([
        "................",
        "................",
        ".OOOOOOOOOOOOOO.",
        ".OHHHHHHHHHHHHO.",
        ".OOHHHHHHHHHHOO.",
        ".OHOOHHHHHHOOHO.",
        ".OBBBOOBBOOBBBO.",
        ".OBBBBBOOBBBBBO.",
        ".OBBBBOHHOBBBBO.",
        ".OBBBOHHHHOBBBO.",
        ".OBBOHHHHHHOBBO.",
        ".OHHHHHHHHHHHHO.",
        ".OOOOOOOOOOOOOO.",
        "................",
        "................",
        "................",
    ], jh)))
    specs.append(("jelly-hardware", "jelly-icon-profile-16px", "jelly-icon-profile-16px.webp", "icon", "jelly_icon_profile", "Jelly Hardware 16x16 translucent hardware profile icon", draw_grid([
        "................",
        ".....OOOOOO.....",
        "....OHHHHHHO....",
        "....OHWWHHHO....",
        "....OBBBBBBO....",
        "....OBBBBBBO....",
        ".....OOOOOO.....",
        "...OOHHHHHHOO...",
        "..OHHWWBBBBHHO..",
        "..OBBBBBBBBBBO..",
        "..OBBBBBBBBBBO..",
        "..OBBBBBBBBBBO..",
        "..OOOOOOOOOOOO..",
        "................",
        "................",
        "................",
    ], jh)))
    specs.append(("jelly-hardware", "jelly-icon-online-12px", "jelly-icon-online-12px.webp", "icon", "jelly_icon_online", "Jelly Hardware 12x12 polycarbonate green power LED", draw_grid([
        "............",
        "...OOOOOO...",
        "..OGGGGGGO..",
        ".OGWWGGGGGO.",
        ".OGWGGGGGGO.",
        ".OGGGGGGGGO.",
        ".OGGGGGGGGO.",
        "..OGGGGGGO..",
        "...OOOOOO...",
        "............",
        "............",
        "............",
    ], jh)))
    specs.append(("jelly-hardware", "jelly-divider-vent-tile", "jelly-divider-vent-tile.webp", "divider", "section_divider", "Jelly Hardware 32x9 polycarbonate pinstripe & vent divider", draw_grid([
        "................................",
        "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
        "BBBB..BBBB..BBBB..BBBB..BBBB..BB",
        "OOOO..OOOO..OOOO..OOOO..OOOO..OO",
        "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        "................................",
        "................................",
        "................................",
        "................................",
    ], jh)))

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
                "provenanceSummary": f"Original Phase 9.5 Group C Historical Design System: hand-authored pixel/UI asset ({im.width}x{im.height}, CC0-1.0).",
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

    # Render crisp 1x + 3x contact sheet of all 20 Group C micro-assets
    cw, ch = 220, 92
    cols = 5
    rows = 4
    canvas = Image.new("RGB", (cols * cw, rows * ch + 40), (22, 26, 32))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, 0, cols * cw, 36], fill=(16, 20, 26))
    d.text((12, 11), "GROUP C MICRO-ASSETS (LIQUID CHROME / VIRTUAL SUNSET / TERMINAL 86 / JELLY HARDWARE) — 1x + 3x", fill=(235, 244, 255))
    for i, (tk, k, fn, *_rest) in enumerate(specs):
        r, c = divmod(i, cols)
        x0, y0 = c * cw, r * ch + 40
        bg = (242, 248, 252) if tk in ("virtual-sunset", "jelly-hardware") else (14, 18, 22)
        fg = (24, 28, 34) if tk in ("virtual-sunset", "jelly-hardware") else (220, 244, 232)
        d.rectangle([x0 + 3, y0 + 3, x0 + cw - 4, y0 + ch - 4], fill=bg, outline=(110, 160, 185))
        im = Image.open(ASSETS_DIR / tk / fn).convert("RGBA")
        canvas.paste(im, (x0 + 16, y0 + 26), im)
        z = im.resize((im.width * 3, im.height * 3), Image.Resampling.NEAREST)
        canvas.paste(z, (x0 + 62, y0 + 16), z)
        d.text((x0 + 8, y0 + ch - 18), f"{k}"[:31], fill=fg)
    out_sheet = OUT_DIR / "00-group-c-micro-assets-sheet.png"
    canvas.save(out_sheet)
    print(f"Registered {len(specs)} Group C micro-assets. Sheet saved to {out_sheet}")


if __name__ == "__main__":
    main()
