#!/usr/bin/env python3
"""
Phase 9.5 — Group A Historical Component Systems Micro-Assets
Themes: Cyberwave 2000, Aero Paradise, Metro Pulse.

Authors ONLY the small, purposeful 16x16 / 12x12 / 32x10 period UI micro-assets
(100% original CC0-1.0, lossless WebP, crisp pixel/geometric craftsmanship, zero bloat).
Does NOT touch Classic or any other theme. Does NOT delete any masters.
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
OUT_DIR = VAULT / "authenticity-reset/group-a"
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
    # Tuple: (themeKey, assetKey, filename, category, slot, altText, image)

    # =========================================================================
    # 1. CYBERWAVE 2000 (1998-2004) — Technical HUD wireframe & cyan telemetry
    # =========================================================================
    cw_pal = {
        "O": (12, 32, 52, 255),
        "C": (56, 189, 248, 255),
        "W": (224, 246, 255, 255),
        "D": (34, 96, 140, 255),
        "M": (77, 232, 159, 255),
    }
    specs.append((
        "cyberwave", "cyberwave-icon-forum-16px", "cyberwave-icon-forum-16px.webp",
        "icon", "cyberwave_icon_forum", "Cyberwave 16x16 technical HUD forum node grid icon",
        draw_grid([
            "................",
            ".CCCCCCCCCCCCCC.",
            ".COOOOOOOOOOOOC.",
            ".COWWCCDDWWWWOC.",
            ".COOOOOOOOOOOOC.",
            ".CODDDDDDDDDDOC.",
            ".COCCOOCCOOCCOC.",
            ".COCCOOCCOOCCOC.",
            ".COOOOOOOOOOOOC.",
            ".COCCOOCCOOCCOC.",
            ".COCCOOCCOOCCOC.",
            ".COOOOOOOOOOOOC.",
            ".CCCCCCCCCCCCCC.",
            "................",
            "................",
            "................",
        ], cw_pal),
    ))
    specs.append((
        "cyberwave", "cyberwave-icon-mail-16px", "cyberwave-icon-mail-16px.webp",
        "icon", "cyberwave_icon_mail", "Cyberwave 16x16 datagram packet mail icon",
        draw_grid([
            "................",
            "................",
            ".CCCCCCCCCCCCCC.",
            ".COOOOOOOOOOOOC.",
            ".CWOCCCCCCCCOWC.",
            ".COWOCCCCCCOWOC.",
            ".COOWOCCCCOWOOC.",
            ".COOOWOCCOWOOOC.",
            ".COOOOWWWOOOOOC.",
            ".COOOODDDDOOOOC.",
            ".COODDDDDDDDOOC.",
            ".COOOOOOOOOOOOC.",
            ".CCCCCCCCCCCCCC.",
            "................",
            "................",
            "................",
        ], cw_pal),
    ))
    specs.append((
        "cyberwave", "cyberwave-icon-profile-16px", "cyberwave-icon-profile-16px.webp",
        "icon", "cyberwave_icon_profile", "Cyberwave 16x16 biometric HUD profile reticle icon",
        draw_grid([
            "................",
            ".CCC........CCC.",
            ".C............C.",
            ".C...CCCCCC...C.",
            "....COOWWOOC....",
            "....COCCCCOC....",
            "....COCCCCOC....",
            ".....CCCCCC.....",
            "...CCCCCCCCCC...",
            "..COODDDDDDOOC..",
            "..CODDDDDDDDOC..",
            "..CCCCCCCCCCCC..",
            ".C............C.",
            ".CCC........CCC.",
            "................",
            "................",
        ], cw_pal),
    ))
    specs.append((
        "cyberwave", "cyberwave-icon-online-12px", "cyberwave-icon-online-12px.webp",
        "icon", "cyberwave_icon_online", "Cyberwave 12x12 lit HUD telemetry status LED",
        draw_grid([
            "............",
            ".CCCCCCCCCC.",
            ".COOOOOOOOC.",
            ".COMMMMMMOC.",
            ".COMWWMMMOC.",
            ".COMMMMMMOC.",
            ".COMMMMMMOC.",
            ".COMMMMMMOC.",
            ".COOOOOOOOC.",
            ".CCCCCCCCCC.",
            "............",
            "............",
        ], cw_pal),
    ))
    specs.append((
        "cyberwave", "cyberwave-icon-info-16px", "cyberwave-icon-info-16px.webp",
        "icon", "cyberwave_icon_info", "Cyberwave 16x16 HUD telemetry info diamond icon",
        draw_grid([
            "................",
            ".......CC.......",
            "......COOC......",
            ".....COCCOC.....",
            "....COCWWCOC....",
            "...COCCWWCCOC...",
            "..COCCCCCCCCOC..",
            ".COCCCWWWWCCCOC.",
            ".COCCCCWWCCCCOC.",
            "..COCCCWWCCCOC..",
            "...COCCWWCCOC...",
            "....COCWWCOC....",
            ".....COCCOC.....",
            "......COOC......",
            ".......CC.......",
            "................",
        ], cw_pal),
    ))

    # =========================================================================
    # 2. AERO PARADISE (2005-2011) — Glossy specular glass & aquatic daylight
    # =========================================================================
    aero_pal = {
        "O": (4, 68, 105, 255),
        "H": (164, 234, 255, 255),
        "W": (255, 255, 255, 255),
        "A": (22, 138, 188, 255),
        "D": (8, 92, 138, 255),
        "G": (46, 204, 113, 255),
        "E": (18, 148, 76, 255),
    }
    specs.append((
        "aero-paradise", "aero-icon-forum-16px", "aero-icon-forum-16px.webp",
        "icon", "aero_icon_forum", "Aero Paradise 16x16 glossy aqua glass forum tile",
        draw_grid([
            "................",
            ".OOOOOOOOOOOOOO.",
            ".OHHHHHHHHHHHHO.",
            ".OHWWWWWWHHHHHO.",
            ".OHHHHHHHHHHHHO.",
            ".OAAAAAAAAAAAAO.",
            ".OAAWWWWWWWWAAO.",
            ".ODDDDDDDDDDDDO.",
            ".ODWWWWWWWWWDD0.",
            ".ODDDDDDDDDDDDO.",
            ".ODWWWWWWDDDDDO.",
            ".ODDDDDDDDDDDDO.",
            ".OOOOOOOOOOOOOO.",
            "................",
            "................",
            "................",
        ], {**aero_pal, "0": (4, 68, 105, 255)}),
    ))
    specs.append((
        "aero-paradise", "aero-icon-mail-16px", "aero-icon-mail-16px.webp",
        "icon", "aero_icon_mail", "Aero Paradise 16x16 glossy ice-aqua mail envelope",
        draw_grid([
            "................",
            "................",
            ".OOOOOOOOOOOOOO.",
            ".OHHHHHHHHHHHHO.",
            ".OOHHHHHHHHHHOO.",
            ".OHOOHHHHHHOOHO.",
            ".OAAAOOAAOOAAAO.",
            ".ODDDDDOODDDDDO.",
            ".ODDDDOHHODDDDO.",
            ".ODDDOHHHHODDDO.",
            ".ODDOHHHHHHODDO.",
            ".ODHHHHHHHHHHDO.",
            ".OOOOOOOOOOOOOO.",
            "................",
            "................",
            "................",
        ], aero_pal),
    ))
    specs.append((
        "aero-paradise", "aero-icon-profile-16px", "aero-icon-profile-16px.webp",
        "icon", "aero_icon_profile", "Aero Paradise 16x16 glossy aqua/emerald avatar orb",
        draw_grid([
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "....OHWWHHHO....",
            "....OAAAAAAO....",
            "....ODDDDDDO....",
            ".....OOOOOO.....",
            "...OOGGGGGGOO...",
            "..OGGWWGGGGGGO..",
            "..OGGGGGGGGGGO..",
            "..OEEEEEEEEEEO..",
            "..OEEEEEEEEEEO..",
            "..OOOOOOOOOOOO..",
            "................",
            "................",
            "................",
        ], aero_pal),
    ))
    specs.append((
        "aero-paradise", "aero-icon-online-12px", "aero-icon-online-12px.webp",
        "icon", "aero_icon_online", "Aero Paradise 12x12 luminous emerald-aqua droplet LED",
        draw_grid([
            "............",
            "...OOOOOO...",
            "..OGGGGGGO..",
            ".OGWWGGGGGO.",
            ".OGWGGGGGGO.",
            ".OGGGGGGGGO.",
            ".OEEEEEEEGO.",
            ".OEEEEEEEO..",
            "..OEEEEEO...",
            "...OOOOOO...",
            "............",
            "............",
        ], aero_pal),
    ))
    specs.append((
        "aero-paradise", "aero-divider-aqua-tile", "aero-divider-aqua-tile.webp",
        "divider", "section_divider", "Aero Paradise 32x10 refractive aqua-glass hairline & bead divider",
        draw_grid([
            "................................",
            "..............OOOO..............",
            ".............OHWWHO.............",
            "AAAAAAAAAAAAOHHHHHHOAAAAAAAAAAAA",
            "HHHHHHHHHHHHODDDDDDOHHHHHHHHHHHH",
            ".............ODDDDO.............",
            "..............OOOO..............",
            "................................",
            "................................",
            "................................",
        ], aero_pal),
    ))

    # =========================================================================
    # 3. METRO PULSE (2004-2012) — Approved Black, Dark-Green & Light-Green
    #    Frutiger Metro / Vector Equalizer Micro-Assets
    # =========================================================================
    mp_pal = {
        "K": (7, 11, 9, 255),       # Deep black-green chassis (#070b09)
        "M": (19, 111, 70, 255),    # Approved dark green (#136f46)
        "C": (45, 255, 127, 255),   # Approved vibrant light green (#2dff7f)
        "L": (156, 255, 173, 255),  # Approved pale mint-green (#9cffad)
        "W": (238, 248, 242, 255),  # Crisp green-tinted white (#eef8f2)
    }
    specs.append((
        "metro-pulse", "metro-icon-forum-16px", "metro-icon-forum-16px.webp",
        "icon", "metro_icon_forum", "Metro Pulse 16x16 graphic speaker-ring forum icon",
        draw_grid([
            "................",
            "....CCCCCCCC....",
            "..CCKKKKKKKKCC..",
            ".CKKKMMMMMMKKKC.",
            ".CKKMKKKKKKMKKC.",
            ".CKMKCCCCCCKMKC.",
            ".CKMKCKWWKCKMKC.",
            ".CKMKCKWWKCKMKC.",
            ".CKMKCCCCCCKMKC.",
            ".CKKMKKKKKKMKKC.",
            ".CKKKMMMMMMKKKC.",
            "..CCKKKKKKKKCC..",
            "....CCCCCCCC....",
            "................",
            "................",
            "................",
        ], mp_pal),
    ))
    specs.append((
        "metro-pulse", "metro-icon-mail-16px", "metro-icon-mail-16px.webp",
        "icon", "metro_icon_mail", "Metro Pulse 16x16 dark-green and light-green vector mail icon",
        draw_grid([
            "................",
            "................",
            ".MMMMMMMMMMMMMM.",
            ".MKKKKKKKKKKKKM.",
            ".MKCCKKKKKKCCKM.",
            ".MKKCCKKKKCCKKM.",
            ".MKKKCCKKCCKKKM.",
            ".MKKKKCCCCKKKKM.",
            ".MKKKKKWWKKKKKM.",
            ".MKKKKKKKKKKKKM.",
            ".MKCCCCCCCCCCKM.",
            ".MKKKKKKKKKKKKM.",
            ".MMMMMMMMMMMMMM.",
            "................",
            "................",
            "................",
        ], mp_pal),
    ))
    specs.append((
        "metro-pulse", "metro-icon-profile-16px", "metro-icon-profile-16px.webp",
        "icon", "metro_icon_profile", "Metro Pulse 16x16 geometric headphone profile icon",
        draw_grid([
            "................",
            "....CCCCCCCC....",
            "...CKKKKKKKKC...",
            "..CKKMMMMMMKKC..",
            ".MMKMWWWWWWMKMM.",
            ".MMKMWWWWWWMKMM.",
            ".MMKKMMMMMMKKMM.",
            "....KKKKKKKK....",
            "..CCCCCCCCCCCC..",
            ".CKKMMMMMMMMKKC.",
            ".CKMMMMMMMMMMKC.",
            ".CKMMMMMMMMMMKC.",
            "..CCCCCCCCCCCC..",
            "................",
            "................",
            "................",
        ], mp_pal),
    ))
    specs.append((
        "metro-pulse", "metro-icon-online-12px", "metro-icon-online-12px.webp",
        "icon", "metro_icon_online", "Metro Pulse 12x12 electric-lime concentric pulse dot",
        draw_grid([
            "............",
            "...LLLLLL...",
            "..LKKKKKKL..",
            ".LKLLLLLLKL.",
            ".LKLWWLLLKL.",
            ".LKLLLLLLKL.",
            ".LKLLLLLLKL.",
            "..LKKKKKKL..",
            "...LLLLLL...",
            "............",
            "............",
            "............",
        ], mp_pal),
    ))
    specs.append((
        "metro-pulse", "metro-divider-pulse-tile", "metro-divider-pulse-tile.webp",
        "divider", "section_divider", "Metro Pulse 32x10 black and green equalizer bar divider",
        draw_grid([
            "................................",
            "....MM........CC........LL......",
            "....MM..CC....CC..MM....LL......",
            "CC..MM..CC..MMCC..MM..CCLL..MM..",
            "CCCCCCCCMMMMMMMMCCCCCCCCMMMMMMMM",
            "....MM..CC....CC..MM....LL......",
            "................................",
            "................................",
            "................................",
            "................................",
        ], mp_pal),
    ))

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
                "provenanceSummary": f"Original Phase 9.5 Group A Historical Design System: hand-authored pixel/UI asset ({im.width}x{im.height}, CC0-1.0).",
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

    # Render crisp 1x + 3x contact sheet of all 15 Group A micro-assets
    cw, ch = 220, 96
    cols = 5
    rows = 3
    canvas = Image.new("RGB", (cols * cw, rows * ch + 40), (20, 26, 36))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, 0, cols * cw, 36], fill=(12, 22, 34))
    d.text((12, 11), "GROUP A MICRO-ASSETS (CYBERWAVE 2000 / AERO PARADISE / METRO PULSE) — 1x NATIVE + 3x ZOOM", fill=(235, 246, 255))
    for i, (tk, k, fn, *_rest) in enumerate(specs):
        r, c = divmod(i, cols)
        x0, y0 = c * cw, r * ch + 40
        bg = (238, 248, 255) if tk == "aero-paradise" else (18, 24, 34)
        fg = (17, 24, 39) if tk == "aero-paradise" else (230, 242, 255)
        d.rectangle([x0 + 3, y0 + 3, x0 + cw - 4, y0 + ch - 4], fill=bg, outline=(56, 189, 248))
        im = Image.open(ASSETS_DIR / tk / fn).convert("RGBA")
        canvas.paste(im, (x0 + 16, y0 + 28), im)
        z = im.resize((im.width * 3, im.height * 3), Image.Resampling.NEAREST)
        canvas.paste(z, (x0 + 62, y0 + 16), z)
        d.text((x0 + 8, y0 + ch - 18), f"{k}"[:31], fill=fg)
    out_sheet = OUT_DIR / "00-group-a-micro-assets-sheet.png"
    canvas.save(out_sheet)
    print(f"Registered {len(specs)} Group A micro-assets. Sheet saved to {out_sheet}")


if __name__ == "__main__":
    main()
