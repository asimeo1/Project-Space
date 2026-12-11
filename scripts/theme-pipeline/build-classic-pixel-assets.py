#!/usr/bin/env python3
"""
Phase 9.5 — Historical Design Quality Gate (Project Space Classic ONLY).

Authors ONLY the 8 missing, genuinely needed early-2000s Classic pixel assets
(16x16 icons, 12x12 online status LED, 24x9 etched portal divider tile) on exact
pixel grids (100% original CC0-1.0, lossless WebP, crisp 1px outlines, zero blur).

Does NOT touch any other theme. Does NOT delete any masters.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = REPO_ROOT / "apps/web/public/theme-assets/manifest.json"
CLASSIC_DIR = REPO_ROOT / "apps/web/public/theme-assets/classic"
VAULT = Path(
    os.environ.get(
        "THEME_MASTER_VAULT_DIR",
        "/Users/asimeonov/Documents/project-space-theme-master-vault",
    )
)
SHEET_OUT = VAULT / "authenticity-reset/classic-system"
SHEET_OUT.mkdir(parents=True, exist_ok=True)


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
    specs: list[tuple[str, str, str, str, str, Image.Image]] = []

    # 1. Mail envelope (16x16)
    mail_im = draw_grid(
        [
            "................",
            "................",
            ".OOOOOOOOOOOOOO.",
            ".OWWWWWWWWWWWWO.",
            ".OOWWWWWWWWWWOO.",
            ".OWOOWWWWWWOOWO.",
            ".OWWWOOWWOOWWWO.",
            ".OWWWWWOOWWWWWO.",
            ".OWWWWOYYOWWWWO.",
            ".OWWWOYYYYOWWWO.",
            ".OWWOYYYYYYOWWO.",
            ".OWOYYYYYYYYOWO.",
            ".OYYYYYYYYYYYYO.",
            ".OOOOOOOOOOOOOO.",
            "................",
            "................",
        ],
        {
            "O": (24, 56, 88, 255),
            "W": (255, 255, 255, 255),
            "Y": (242, 224, 168, 255),
        },
    )
    specs.append(("classic-icon-mail-16px", "classic-icon-mail-16px.webp", "icon", "classic_icon_mail", "Classic 16x16 pixel mail envelope icon", mail_im))

    # 2. Profile / Buddy bust (16x16)
    prof_im = draw_grid(
        [
            "................",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "....OSWSSSSO....",
            "....OSSSSSSO....",
            "....OSSSSSSO....",
            ".....OOOOOO.....",
            "...OOBBBBBBOO...",
            "..OBBWWBBBBBB0..",
            "..OBBBBBBBBBBO..",
            "..OBBBBBBBBBBO..",
            "..OBBBBBBBBBBO..",
            "..OBBBBBBBBBBO..",
            "..OOOOOOOOOOOO..",
            "................",
            "................",
        ],
        {
            "O": (24, 56, 88, 255),
            "0": (24, 56, 88, 255),
            "S": (255, 218, 178, 255),
            "W": (255, 245, 230, 255),
            "B": (44, 118, 184, 255),
        },
    )
    specs.append(("classic-icon-profile-16px", "classic-icon-profile-16px.webp", "icon", "classic_icon_profile", "Classic 16x16 pixel profile buddy icon", prof_im))

    # 3. Forum topic page (16x16)
    forum_im = draw_grid(
        [
            "................",
            "..OOOOOOOOO.....",
            "..OWWWWWWWOO....",
            "..OWWWWWWWOGO...",
            "..OWWBBBBWOGGO..",
            "..OWWWWWWWOOOO..",
            "..OWWBBBBBBWWO..",
            "..OWWWWWWWWWWO..",
            "..OWWBBBBBBWWO..",
            "..OWWWWWWWWWWO..",
            "..OWWBBBBWWWWO..",
            "..OWWWWWWWWWWO..",
            "..OWWWWWWWWWWO..",
            "..OOOOOOOOOOOO..",
            "................",
            "................",
        ],
        {
            "O": (24, 56, 88, 255),
            "W": (255, 255, 255, 255),
            "G": (210, 224, 236, 255),
            "B": (64, 120, 170, 255),
        },
    )
    specs.append(("classic-icon-forum-16px", "classic-icon-forum-16px.webp", "icon", "classic_icon_forum", "Classic 16x16 pixel forum topic page icon", forum_im))

    # 4. Search magnifying glass (16x16)
    search_im = draw_grid(
        [
            "................",
            "...OOOOOO.......",
            "..OCCCCCCOO.....",
            ".OCWWCCCCCC0....",
            ".OCWCCCCCCCO....",
            ".OCCCCCCCCCO....",
            ".OCCCCCCCCCO....",
            "..OCCCCCCOO.....",
            "...OOOOOOHHO....",
            "........OHHHO...",
            ".........OHHHO..",
            "..........OHHHO.",
            "...........OHHO.",
            "............OO..",
            "................",
            "................",
        ],
        {
            "O": (24, 56, 88, 255),
            "0": (24, 56, 88, 255),
            "C": (152, 212, 245, 255),
            "W": (255, 255, 255, 255),
            "H": (166, 120, 62, 255),
        },
    )
    specs.append(("classic-icon-search-16px", "classic-icon-search-16px.webp", "icon", "classic_icon_search", "Classic 16x16 pixel search magnifying glass icon", search_im))

    # 5. Online status LED orb (12x12)
    online_im = draw_grid(
        [
            "............",
            "...OOOOOO...",
            "..OGGGGGGO..",
            ".OGWWGGGGGO.",
            ".OGWGGGGGGO.",
            ".OGGGGGGGGO.",
            ".OGGGGGDDGO.",
            ".OGGGGDDDGO.",
            "..OGGDDDGO..",
            "...OOOOOO...",
            "............",
            "............",
        ],
        {
            "O": (18, 72, 32, 255),
            "G": (52, 204, 88, 255),
            "D": (26, 148, 56, 255),
            "W": (235, 255, 240, 255),
        },
    )
    specs.append(("classic-icon-status-online-12px", "classic-icon-status-online-12px.webp", "icon", "classic_icon_online", "Classic 12x12 pixel online status LED orb", online_im))

    # 6. Golden padlock (16x16)
    lock_im = draw_grid(
        [
            "................",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OSSOOOOSSO...",
            "...OSO....OSO...",
            "...OSO....OSO...",
            "..OOOOOOOOOOOO..",
            "..OYYYYYYYYYYO..",
            "..OYHYYYYYYYYO..",
            "..OYYYYOOYYYYO..",
            "..OYYYYOOYYYYO..",
            "..OYYYYYYYYYYO..",
            "..OYYYYYYYYYYO..",
            "..OOOOOOOOOOOO..",
            "................",
            "................",
        ],
        {
            "O": (48, 42, 28, 255),
            "S": (184, 194, 206, 255),
            "Y": (244, 198, 72, 255),
            "H": (255, 244, 196, 255),
        },
    )
    specs.append(("classic-icon-lock-16px", "classic-icon-lock-16px.webp", "icon", "classic_icon_lock", "Classic 16x16 pixel golden padlock icon", lock_im))

    # 7. Win98 Dialog Info icon (16x16)
    info_im = draw_grid(
        [
            "................",
            "....OOOOOOOO....",
            "..OOBBBBBBBBOO..",
            ".OBBWWBBBBBBBBO.",
            ".OBBBBBWWBBBBBO.",
            ".OBBBBBWWBBBBBO.",
            ".OBBBBBBBBBBBBO.",
            ".OBBBBWWWBBBBBO.",
            ".OBBBBBWWBBBBBO.",
            ".OBBBBBWWBBBBBO.",
            ".OBBBBBWWBBBBBO.",
            ".OBBBBWWWWBBBBO.",
            "..OOBBBBBBBBOO..",
            "....OOOOOOOO....",
            "................",
            "................",
        ],
        {
            "O": (16, 48, 96, 255),
            "B": (30, 110, 184, 255),
            "W": (255, 255, 255, 255),
        },
    )
    specs.append(("classic-icon-info-16px", "classic-icon-info-16px.webp", "icon", "classic_icon_info", "Classic 16x16 pixel dialog info icon", info_im))

    # 8. Etched Portal Divider Tile (24x9)
    div_im = draw_grid(
        [
            "........................",
            "...........O............",
            "..........OBO...........",
            "DDDDDDDDDOBWWODDDDDDDDDD",
            "WWWWWWWWWOOBOOWWWWWWWWWW",
            "..........OBO...........",
            "...........O............",
            "........................",
            "........................",
        ],
        {
            "O": (0, 102, 153, 255),
            "B": (92, 166, 209, 255),
            "W": (255, 255, 255, 255),
            "D": (142, 168, 194, 255),
        },
    )
    specs.append(("classic-divider-portal-tile", "classic-divider-portal-tile.webp", "divider", "section_divider", "Classic 24x9 etched pixel-diamond portal divider tile", div_im))

    manifest = json.loads(MANIFEST_PATH.read_text())
    new_keys = {s[0] for s in specs}
    manifest["assets"] = [a for a in manifest["assets"] if a["assetKey"] not in new_keys]

    for key, fname, cat, slot, alt, im in specs:
        out_path = CLASSIC_DIR / fname
        im.save(out_path, format="WEBP", lossless=True, quality=100)
        rel = f"classic/{fname}"
        manifest["assets"].append(
            {
                "assetKey": key,
                "themeKey": "classic",
                "environmentKey": None,
                "category": cat,
                "department": "global",
                "slot": slot,
                "mimeType": "image/webp",
                "width": im.width,
                "height": im.height,
                "provenanceSummary": f"Original Phase 9.5 Classic Historical Design Gate: hand-authored pixel asset ({im.width}x{im.height}, CC0-1.0).",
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

    # Render a crisp 1x + 3x contact sheet of all 9 Classic pixel assets for visual inspection
    all_classic_px = [("classic-proof-folder-16px", CLASSIC_DIR / "classic-proof-folder-16px.webp")] + [
        (s[0], CLASSIC_DIR / s[1]) for s in specs
    ]
    cw, ch = 220, 110
    canvas = Image.new("RGB", (3 * cw, 3 * ch + 40), (235, 240, 246))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, 0, 3 * cw, 36], fill=(15, 77, 122))
    d.text((12, 11), "PROJECT SPACE CLASSIC - 9 HAND-PIXELLED ASSETS (1x NATIVE + 3x ZOOM)", fill=(255, 255, 255))
    for i, (k, p) in enumerate(all_classic_px):
        r, c = divmod(i, 3)
        x0, y0 = c * cw, r * ch + 40
        d.rectangle([x0 + 4, y0 + 4, x0 + cw - 5, y0 + ch - 5], fill=(255, 255, 255), outline=(0, 102, 153))
        im = Image.open(p).convert("RGBA")
        # 1x native on left
        canvas.paste(im, (x0 + 22, y0 + 36), im)
        # 3x nearest zoom on right
        z = im.resize((im.width * 3, im.height * 3), Image.Resampling.NEAREST)
        canvas.paste(z, (x0 + 72, y0 + 22), z)
        d.text((x0 + 10, y0 + ch - 20), f"{k} ({im.width}x{im.height})"[:34], fill=(17, 17, 17))
    out_sheet = SHEET_OUT / "00-classic-pixel-icons-sheet.png"
    canvas.save(out_sheet)
    print(f"Registered {len(specs)} Classic pixel assets. Sheet saved to {out_sheet}")


if __name__ == "__main__":
    main()
