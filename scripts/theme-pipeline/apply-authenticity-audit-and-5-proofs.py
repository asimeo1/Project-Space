#!/usr/bin/env python3
"""
Phase 9.5 — Controlled Implementation:
  1. Applies the 521-asset audit classifications reversibly in manifest.json:
     - 64 retain               -> availabilityStatus='active',   visualReviewStatus='pending_owner_review'
     - 53 refine               -> availabilityStatus='draft',    visualReviewStatus='draft'
     - 273 quarantine          -> availabilityStatus='disabled', visualReviewStatus='rejected'
     - 131 duplicate_low_qual  -> availabilityStatus='disabled', visualReviewStatus='rejected'
     Zero files deleted.
  2. Exports ONLY the 6 tiny hand-authored pixel/raster proof micro-assets
     (100% original CC0-1.0, zero Blender primitives, zero AI prompts, zero third-party license risk)
     for the 5 approved controlled component proofs:
     Classic, Cyberwave, Aero Paradise, Metro Pulse, Sugar.exe.
"""

from __future__ import annotations

import hashlib
import json
import math
from collections import Counter
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = REPO_ROOT / "apps/web/public/theme-assets/manifest.json"
AUDIT_PATH = REPO_ROOT / "docs/themes/authenticity-reset/01-existing-asset-audit.json"
PUBLIC_ASSETS = REPO_ROOT / "apps/web/public/theme-assets"


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def draw_pixel_sprite(grid: list[str], palette: dict[str, tuple[int, int, int, int]]) -> Image.Image:
    im = Image.new("RGBA", (len(grid[0]), len(grid)), (0, 0, 0, 0))
    px = im.load()
    for y, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch in palette:
                px[x, y] = palette[ch]
    return im


def build_proof_assets() -> list[dict]:
    entries: list[dict] = []

    def register(
        im: Image.Image,
        theme: str,
        filename: str,
        asset_key: str,
        category: str,
        slot: str,
        alt: str,
        prov: str,
    ) -> None:
        out_path = PUBLIC_ASSETS / theme / filename
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="WEBP", lossless=True, quality=100)
        rel = f"{theme}/{filename}"
        entries.append(
            {
                "assetKey": asset_key,
                "themeKey": theme,
                "environmentKey": None,
                "category": category,
                "department": "global",
                "slot": slot,
                "mimeType": "image/webp",
                "width": im.width,
                "height": im.height,
                "provenanceSummary": prov,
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

    # 1. Classic 16x16 hand-pixelled forum folder icon
    classic_grid = [
        "................",
        "..OOOOO.........",
        ".OYYYYYO........",
        ".OYYYYYYOOOOOOO.",
        ".OHHHHHHHHHHHHO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        ".OYYYYYYYYYYYYO.",
        "..OOOOOOOOOOOO..",
        "................",
        "................",
    ]
    register(
        draw_pixel_sprite(
            classic_grid,
            {
                "O": (28, 61, 90, 255),
                "Y": (255, 218, 108, 255),
                "H": (255, 246, 204, 255),
            },
        ),
        "classic",
        "classic-proof-folder-16px.webp",
        "classic-proof-folder-16px",
        "icon",
        "proof_header_icon",
        "Classic 16x16 pixel forum folder icon",
        "Original Phase 9.5 controlled proof: hand-authored 16x16 pixel folder icon inspired by phpBB 2.0 subSilver / Win98.",
    )

    # 2. Cyberwave 16x16 hand-pixelled technical HUD glyph
    cyber_grid = [
        "................",
        "..CCCCCCCCCCCC..",
        ".C............C.",
        ".C..cccccccc..C.",
        ".C..c......c..C.",
        ".C..c..WW..c..C.",
        ".C..c..WW..c..C.",
        ".C..c......c..C.",
        ".C..cccccccc..C.",
        ".C............C.",
        "..CCCCCCCCCCCC..",
        ".....C....C.....",
        "...CCCCCCCCCC...",
        "................",
        "................",
        "................",
    ]
    register(
        draw_pixel_sprite(
            cyber_grid,
            {
                "C": (56, 189, 248, 255),
                "c": (36, 124, 176, 255),
                "W": (238, 246, 255, 255),
            },
        ),
        "cyberwave",
        "cyberwave-proof-glyph-16px.webp",
        "cyberwave-proof-glyph-16px",
        "icon",
        "proof_header_icon",
        "Cyberwave 16x16 pixel HUD terminal glyph",
        "Original Phase 9.5 controlled proof: hand-authored 16x16 pixel technical glyph inspired by chapter3.net (2000) and Y2K HUDs.",
    )

    # 3. Aero Paradise 24x24 crescent-highlight glass orb icon
    orb = Image.new("RGBA", (24, 24), (0, 0, 0, 0))
    px = orb.load()
    for y in range(24):
        for x in range(24):
            dx, dy = (x - 11.5) / 10.5, (y - 11.5) / 10.5
            r = math.hypot(dx, dy)
            if r <= 1.0:
                if r > 0.88:
                    px[x, y] = (3, 74, 112, 255)
                else:
                    g_val = int(125 + 95 * max(0.0, dy))
                    b_val = int(185 + 65 * max(0.0, dy))
                    r_val = int(12 + 80 * max(0.0, dy))
                    if dy < -0.15 and math.hypot(dx * 1.1, (dy + 0.48) * 1.6) < 0.68:
                        r_val = min(255, r_val + 180)
                        g_val = min(255, g_val + 110)
                        b_val = min(255, b_val + 70)
                    px[x, y] = (r_val, g_val, b_val, 255)
    register(
        orb,
        "aero-paradise",
        "aero-proof-orb-24px.webp",
        "aero-proof-orb-24px",
        "icon",
        "proof_header_icon",
        "Aero Paradise 24x24 glossy glass orb icon",
        "Original Phase 9.5 controlled proof: hand-authored 24x24 layered specular glass orb inspired by Vista Aero / Silverlight (2007).",
    )

    # 4. Metro Pulse 24x16 crisp 5-bar emerald pixel equalizer
    eq = Image.new("RGBA", (24, 16), (0, 0, 0, 0))
    eqd = ImageDraw.Draw(eq)
    heights = [7, 13, 10, 15, 6]
    for i, bh in enumerate(heights):
        bx = 1 + i * 5
        for seg in range(0, bh, 3):
            col = (134, 239, 172, 255) if seg >= 9 else (34, 197, 94, 255)
            eqd.rectangle([bx, 15 - seg - 1, bx + 2, 15 - seg], fill=col)
    register(
        eq,
        "metro-pulse",
        "metro-proof-eq-24px.webp",
        "metro-proof-eq-24px",
        "icon",
        "proof_header_icon",
        "Metro Pulse 5-bar emerald pixel equalizer",
        "Original Phase 9.5 controlled proof: strict black/dark-green/light-green 5-bar pixel equalizer inspired by Frutiger Metro (2006).",
    )

    # 5. Sugar.exe 13x11 hand-pixelled sozai pixel heart
    heart_grid = [
        "..OOO...OOO..",
        ".OPPPOPOPPPO.",
        "OPWWPPPPPPPPO",
        "OPWPPPPPPPPPO",
        "OPPPPPPPPPPPO",
        ".OPPPPPPPPPO.",
        "..OPPPPPPPO..",
        "...OPPPPPO...",
        "....OPPPO....",
        ".....OPO.....",
        "......O......",
    ]
    heart = draw_pixel_sprite(
        heart_grid,
        {"O": (122, 16, 66, 255), "P": (255, 130, 190, 255), "W": (255, 255, 255, 255)},
    )
    register(
        heart,
        "sugar-exe",
        "sugar-proof-heart-13px.webp",
        "sugar-proof-heart-13px",
        "icon",
        "proof_header_icon",
        "Sugar.exe 13x11 pixel heart icon",
        "Original Phase 9.5 controlled proof: hand-pixelled 13x11 heart inspired by 1998-2004 Japanese Sozai-kan pixel art.",
    )

    # 6. Sugar.exe 28x11 repeating pixel-heart & dot divider tile
    tile = Image.new("RGBA", (28, 11), (0, 0, 0, 0))
    tile.paste(heart, (0, 0), heart)
    td = ImageDraw.Draw(tile)
    td.rectangle([17, 4, 19, 6], fill=(235, 110, 170, 255))
    td.rectangle([22, 4, 23, 5], fill=(248, 170, 208, 255))
    register(
        tile,
        "sugar-exe",
        "sugar-proof-divider-tile.webp",
        "sugar-proof-divider-tile",
        "divider",
        "section_divider",
        "Sugar.exe repeating pixel heart and pastel dot divider",
        "Original Phase 9.5 controlled proof: repeating 28x11 pixel-heart & dot divider inspired by Japanese Sozai-kan homepages.",
    )

    return entries


def main() -> None:
    audit = json.loads(AUDIT_PATH.read_text())
    audit_by_key = {r["assetKey"]: r["classification"] for r in audit["assets"]}

    manifest = json.loads(MANIFEST_PATH.read_text())
    proof_keys = {
        "classic-proof-folder-16px",
        "cyberwave-proof-glyph-16px",
        "aero-proof-orb-24px",
        "metro-proof-eq-24px",
        "sugar-proof-heart-13px",
        "sugar-proof-divider-tile",
    }

    # Remove any prior proof entries if re-run idempotently
    base_assets = [a for a in manifest["assets"] if a["assetKey"] not in proof_keys]
    assert len(base_assets) == 521, f"Expected 521 audited assets, found {len(base_assets)}"

    for a in base_assets:
        cls = audit_by_key[a["assetKey"]]
        if cls == "retain":
            a["availabilityStatus"] = "active"
            a["visualReviewStatus"] = "pending_owner_review"
        elif cls == "refine":
            a["availabilityStatus"] = "draft"
            a["visualReviewStatus"] = "draft"
        else:  # quarantine or duplicate_low_quality
            a["availabilityStatus"] = "disabled"
            a["visualReviewStatus"] = "rejected"

    proof_entries = build_proof_assets()
    manifest["assets"] = base_assets + proof_entries
    manifest["auditPolicy"] = {
        "baselineCommit": "6e2acc3",
        "auditedAssets": 521,
        "retainedActive": 64,
        "refinementDraft": 53,
        "quarantinedDisabled": 273,
        "duplicateLowQualityDisabled": 131,
        "controlledProofMicroAssetsActive": len(proof_entries),
        "mastersDeleted": 0,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    counts = Counter((a["availabilityStatus"], a["visualReviewStatus"]) for a in manifest["assets"])
    print("Updated manifest.json:", len(manifest["assets"]), "total entries")
    for k, v in sorted(counts.items()):
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
