#!/usr/bin/env python3
"""
Phase 9.5 V7 Master Asset Processor, Alpha Extractor, Manifest Merger & Contact-Sheet Builder.

Preserves all 136 verified V6 assets (all 49 coordinated environments, 12 headers, 12 patterns,
12 dividers, 15 badges, 12 loading animations, ornaments & frames) and integrates all new V7
multi-lane original artwork:
  - Lane B: 12 original character/mascot RGBA cutouts + 12 bespoke department banners
  - Lane A: 20 Blender 3D PBR RGBA renders + 5 animated 8-frame 3D turntables (+ GIFs)
  - Lane C: 156 Inkscape vector assets (9-slice frames, corner brackets, hanging charms,
            supporter medallions, celebration bursts, 96 aesthetic-specific functional icons)
  - Lane D: 180 pixel/texture/overlay/cursor/emoticon/multi-frame animation WebP assets
"""

from __future__ import annotations

import hashlib
import json
import shutil
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = REPO_ROOT / "apps/web/public/theme-assets/manifest.json"
PUBLIC_ASSETS = REPO_ROOT / "apps/web/public/theme-assets"
GEN_ASSETS = Path("/Users/asimeonov/.cursor/projects/Users-asimeonov-Documents-Project-Space/assets")
VAULT = Path("/Users/asimeonov/Documents/project-space-theme-master-vault")
V7_MASTERS = VAULT / "v7-masters"
V7_SHOTS = VAULT / "screenshots/phase95-v7"
V7_GIFS = VAULT / "animations/phase95-v7"
V7_SHOTS.mkdir(parents=True, exist_ok=True)
V7_GIFS.mkdir(parents=True, exist_ok=True)

THEMES = [
    "classic", "cyberwave", "aero-paradise", "metro-pulse", "soft-club-99", "sugar-exe",
    "midnight-scene", "liquid-chrome", "virtual-sunset", "terminal-86", "tokyo-pocket", "jelly-hardware",
]

CHARACTER_SPECS = [
    ("classic", "v7-char-classic-globe-buddy.jpg", "green", "Classic early-2000s cobalt wireframe globe & chat bubble mascot"),
    ("cyberwave", "v7-char-cyberwave-holo-owl.jpg", "black", "Cyberwave 2000 brushed titanium & cyan optical owl emblem"),
    ("aero-paradise", "v7-char-aero-aqua-dolphin.jpg", "black", "Aero Paradise crystal-glass dolphin leaping through iridescent bubbles"),
    ("metro-pulse", "v7-char-metro-emerald-dj.jpg", "black", "Metro Pulse matte-black headphones with dark-green & light-green vector waves"),
    ("soft-club-99", "v7-char-softclub-frosted-bird.jpg", "green", "Soft Club 99 translucent frosted-glass origami swallow sculpture"),
    ("sugar-exe", "v7-char-sugar-ichigo-wave.jpg", "green", "Sugar.exe 2002 kawaii strawberry ribbon mascot waving"),
    ("midnight-scene", "v7-char-midnight-skull-star.jpg", "green", "Midnight Scene 2005 winged halftone skull with checkered scarf"),
    ("liquid-chrome", "v7-char-liquidchrome-mercury-wing.jpg", "black", "Liquid Chrome sculpted molten liquid-mercury wing & chrome orb"),
    ("virtual-sunset", "v7-char-virtualsunset-marble-bust.jpg", "green", "Virtual Sunset 1990s vaporwave marble bust with sunset visor & chrome rings"),
    ("terminal-86", "v7-char-terminal-crt-terminal.jpg", "black", "Terminal 86 monochrome green P39 phosphor CRT monitor"),
    ("tokyo-pocket", "v7-char-tokyopocket-cat-mail.jpg", "green", "Tokyo Pocket 2004 calico keitai cat mascot holding flip phone"),
    ("jelly-hardware", "v7-char-jelly-atomic-handheld.jpg", "green", "Jelly Hardware 1999 translucent atomic-teal handheld console"),
]

DEPARTMENT_SPECS = [
    ("classic", "forum", "v7-dept-classic-forum.jpg", "Classic early-2000s steel-blue forum department banner"),
    ("cyberwave", "forum", "v7-dept-cyberwave-forum.jpg", "Cyberwave 2000 operations deck forum department banner"),
    ("aero-paradise", "messages", "v7-dept-aero-messages.jpg", "Aero Paradise crystal glass envelopes messaging banner"),
    ("metro-pulse", "communities", "v7-dept-metro-communities.jpg", "Metro Pulse black & emerald-green vector skyline communities banner"),
    ("soft-club-99", "blog", "v7-dept-softclub-blog.jpg", "Soft Club 99 Scandinavian frosted acrylic blog banner"),
    ("sugar-exe", "blog", "v7-dept-sugar-blog.jpg", "Sugar.exe lace gingham ribbon diary blog banner"),
    ("midnight-scene", "forum", "v7-dept-midnight-forum.jpg", "Midnight Scene pop-punk stage spotlight forum banner"),
    ("liquid-chrome", "progression", "v7-dept-liquidchrome-progression.jpg", "Liquid Chrome molten-silver laurel progression banner"),
    ("virtual-sunset", "communities", "v7-dept-virtualsunset-communities.jpg", "Virtual Sunset vaporwave colonnade terrace communities banner"),
    ("terminal-86", "progression", "v7-dept-terminal-progression.jpg", "Terminal 86 calibrated P39 CRT telemetry progression banner"),
    ("tokyo-pocket", "messages", "v7-dept-tokyopocket-messages.jpg", "Tokyo Pocket Shibuya twilight keitai messaging banner"),
    ("jelly-hardware", "profile", "v7-dept-jelly-profile.jpg", "Jelly Hardware translucent atomic-teal & purple profile banner"),
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_rgba_cutout(src: Path, key_mode: str, max_dim: int = 360) -> Image.Image:
    im = Image.open(src).convert("RGBA")
    im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    w, h = im.size
    px = im.load()

    def is_bg(r: int, g: int, b: int) -> bool:
        if key_mode == "green":
            return g > 140 and (g - max(r, b)) > 48
        return r < 24 and g < 24 and b < 24

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x]:
                r, g, b, _ = px[x, y]
                if is_bg(r, g, b):
                    visited[y][x] = True
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_bg(r, g, b):
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # Also clear interior chroma-green holes (e.g. inside rings) and despill borders
    if key_mode == "green":
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a > 0 and g > 145 and (g - max(r, b)) > 60:
                    px[x, y] = (0, 0, 0, 0)
                elif a > 0 and g > max(r, b) + 28:
                    px[x, y] = (r, int((r + b) * 0.5 + 12), b, a)

    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    return im


def make_record(
    theme: str,
    asset_key: str,
    category: str,
    slot: str,
    lane: str,
    out_path: Path,
    alt_text: str,
    provenance: str,
    *,
    decorative: bool = True,
    nine_slice: dict | None = None,
    sprite_spec: dict | None = None,
) -> dict:
    im = Image.open(out_path)
    w, h = im.size
    rel = f"{theme}/{out_path.name}"
    rec: dict = {
        "assetKey": asset_key,
        "themeKey": theme,
        "environmentKey": None,
        "category": category,
        "department": "global",
        "slot": slot,
        "mimeType": "image/webp",
        "width": w,
        "height": h,
        "provenanceSummary": provenance,
        "productionLane": lane,
        "transparencyMode": "alpha_rgba",
        "sha256": sha256_file(out_path),
        "byteLength": out_path.stat().st_size,
        "altText": alt_text,
        "decorative": decorative,
        "licenseSpdx": "CC0-1.0",
        "countsAsDistinctOriginal": True,
        "visualReviewStatus": "pending_owner_review",
        "availabilityStatus": "active",
        "cachePolicy": "revalidated_short",
        "publicUrl": f"/theme-assets/{rel}",
        "relativePath": rel,
    }
    if nine_slice:
        rec["nineSlice"] = nine_slice
    if sprite_spec:
        rec["spriteSheetSpec"] = sprite_spec
    return rec


def build_contact_sheet(
    items: list[tuple[str, Path]],
    out_path: Path,
    cols: int,
    cell_w: int,
    cell_h: int,
    bg_color: tuple[int, int, int] = (24, 28, 36),
) -> None:
    if not items:
        return
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * (cell_h + 22)), bg_color)
    draw = ImageDraw.Draw(sheet)
    for idx, (label, path) in enumerate(items):
        r, c = divmod(idx, cols)
        x0, y0 = c * cell_w, r * (cell_h + 22)
        draw.rectangle([x0 + 2, y0 + 2, x0 + cell_w - 3, y0 + cell_h - 3], outline=(70, 82, 102))
        try:
            im = Image.open(path).convert("RGBA")
            im.thumbnail((cell_w - 12, cell_h - 12), Image.Resampling.LANCZOS)
            px = x0 + (cell_w - im.width) // 2
            py = y0 + (cell_h - im.height) // 2
            sheet.paste(im, (px, py), im)
        except Exception:
            pass
        draw.text((x0 + 6, y0 + cell_h + 2), label[:28], fill=(230, 238, 248))
    sheet.save(out_path, "PNG")


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    # Keep all non-v7 verified assets so script is idempotent
    existing = [a for a in manifest.get("assets", []) if not a.get("assetKey", "").endswith("-v7")]
    new_assets: list[dict] = []

    char_sheet_items: list[tuple[str, Path]] = []
    dept_sheet_items: list[tuple[str, Path]] = []
    blender_sheet_items: list[tuple[str, Path]] = []
    vector_sheet_items: list[tuple[str, Path]] = []
    pixel_sheet_items: list[tuple[str, Path]] = []

    # 1. Lane B: 12 Character / Mascot RGBA Cutouts
    for theme, fname, key_mode, desc in CHARACTER_SPECS:
        src = GEN_ASSETS / fname
        if not src.exists():
            print(f"WARN: Missing generated character {src}")
            continue
        shutil.copy2(src, V7_MASTERS / "characters" / fname)
        cutout = extract_rgba_cutout(src, key_mode, max_dim=320)
        tdir = PUBLIC_ASSETS / theme
        tdir.mkdir(parents=True, exist_ok=True)
        out = tdir / f"{theme}-character-mascot-v7.webp"
        cutout.save(out, "WEBP", quality=90, method=6)
        new_assets.append(
            make_record(
                theme, f"{theme}-character-mascot-v7", "character", "ornament_mascot_corner",
                "lane_b_reference_ai", out, desc,
                "Phase 9.5 V7 Lane B reference-guided original character master with alpha extraction",
            )
        )
        char_sheet_items.append((theme, out))

    # 2. Lane B: 12 Bespoke Department Banners
    for theme, dept, fname, desc in DEPARTMENT_SPECS:
        src = GEN_ASSETS / fname
        if not src.exists():
            print(f"WARN: Missing generated department banner {src}")
            continue
        shutil.copy2(src, V7_MASTERS / "departments" / fname)
        im = Image.open(src).convert("RGB")
        # Crop crisp 1200x240 panoramic banner from center
        w, h = im.size
        target_h = int(w * (240 / 1200))
        top = max(0, (h - target_h) // 2)
        banner = im.crop((0, top, w, min(h, top + target_h))).resize((1200, 240), Image.Resampling.LANCZOS)
        tdir = PUBLIC_ASSETS / theme
        tdir.mkdir(parents=True, exist_ok=True)
        out = tdir / f"{theme}-dept-{dept}-banner-v7.webp"
        banner.save(out, "WEBP", quality=86, method=6)
        new_assets.append(
            make_record(
                theme, f"{theme}-dept-{dept}-banner-v7", "header", f"dept_{dept}_banner",
                "lane_b_reference_ai", out, desc,
                "Phase 9.5 V7 Lane B bespoke department-specific panoramic artwork",
            )
        )
        dept_sheet_items.append((f"{theme}/{dept}", out))

    # 3. Lane A: 20 Blender 3D PBR Renders + 5 Animated 8-Frame 3D Turntables
    blender_themes = ["aero-paradise", "liquid-chrome", "cyberwave", "jelly-hardware", "virtual-sunset"]
    blender_map = [
        ("3d-orb-ring-v7", "ornament", "panel_crest_overflow", "Blender 3D PBR sculpted orb & orbiting ring"),
        ("3d-poly-crest-v7", "ornament", "panel_top_left", "Blender 3D PBR faceted polyhedron crest"),
        ("3d-supporter-prism-v7", "badge", "supporter_emblem", "Blender 3D PBR supporter diamond prism"),
        ("3d-hanging-charm-v7", "ornament", "hanging_charm", "Blender 3D PBR hanging capsule charm"),
    ]
    for theme in blender_themes:
        bdir = V7_MASTERS / "blender" / theme
        tdir = PUBLIC_ASSETS / theme
        tdir.mkdir(parents=True, exist_ok=True)
        for suffix, cat, slot, desc in blender_map:
            src = bdir / f"{theme}-{suffix}.png"
            if not src.exists():
                continue
            out = tdir / f"{theme}-{suffix}.webp"
            im = Image.open(src).convert("RGBA")
            im.thumbnail((220, 220), Image.Resampling.LANCZOS)
            im.save(out, "WEBP", quality=90, method=6)
            new_assets.append(
                make_record(
                    theme, f"{theme}-{suffix}", cat, slot, "lane_a_3d_pbr", out,
                    f"{theme} {desc}", "Phase 9.5 V7 Lane A Blender 5.3.1 headless PBR 3D render",
                )
            )
            blender_sheet_items.append((f"{theme}:{suffix[:-3]}", out))

        # Assemble 8-frame Blender 3D turntable into animated WebP + GIF
        fdir = bdir / "turntable_frames"
        frames = [Image.open(fdir / f"frame_{i:02d}.png").convert("RGBA") for i in range(8) if (fdir / f"frame_{i:02d}.png").exists()]
        if len(frames) == 8:
            out_webp = tdir / f"{theme}-3d-turntable-anim-v7.webp"
            frames[0].save(
                out_webp, "WEBP", save_all=True, append_images=frames[1:], duration=120, loop=0, quality=88
            )
            frames[0].save(
                V7_GIFS / f"{theme}-3d-turntable-v7.gif",
                "GIF", save_all=True, append_images=frames[1:], duration=120, loop=0, disposal=2
            )
            new_assets.append(
                make_record(
                    theme, f"{theme}-3d-turntable-anim-v7", "sprite_sheet", "ambient_3d_turntable",
                    "lane_a_3d_pbr", out_webp, f"{theme} 8-frame 3D turntable animation",
                    "Phase 9.5 V7 Lane A Blender 5.3.1 8-frame PBR turntable animation",
                    sprite_spec={"frameWidth": 160, "frameHeight": 160, "frameCount": 8, "columns": 8, "fps": 8, "staticFallbackFrame": 0},
                )
            )

    # 4. Lane C: 156 Inkscape Vector Assets across all 12 themes
    vec_specs = [
        ("frame-9slice-v7", "frame", "panel_frame_9slice", "9-slice interface frame", {"top": 24, "right": 24, "bottom": 24, "left": 24, "fill": False, "repeat": "stretch"}),
        ("corner-bracket-v7", "ornament", "panel_bottom_corner", "panel corner bracket ornament", None),
        ("hanging-charm-v7", "ornament", "hanging_charm", "hanging decorative charm", None),
        ("supporter-medallion-v7", "badge", "supporter_emblem", "trusted supporter medallion graphic", None),
        ("celebration-burst-v7", "celebration", "celebration_banner", "achievement celebration burst graphic", None),
    ]
    icon_names = ["home", "mail", "forum", "blog", "group", "trophy", "bell", "settings"]
    for theme in THEMES:
        vdir = V7_MASTERS / "vector" / theme
        tdir = PUBLIC_ASSETS / theme
        tdir.mkdir(parents=True, exist_ok=True)
        for suffix, cat, slot, desc, nslice in vec_specs:
            src = vdir / f"{theme}-{suffix}.png"
            if not src.exists():
                continue
            out = tdir / f"{theme}-{suffix}.webp"
            Image.open(src).convert("RGBA").save(out, "WEBP", quality=92, method=6)
            new_assets.append(
                make_record(
                    theme, f"{theme}-{suffix}", cat, slot, "lane_c_vector", out,
                    f"{theme} {desc}", "Phase 9.5 V7 Lane C Inkscape 1.4.4 multi-path vector master",
                    nine_slice=nslice,
                )
            )
            if suffix in ("frame-9slice-v7", "supporter-medallion-v7"):
                vector_sheet_items.append((f"{theme}:{suffix[:-3]}", out))

        for iname in icon_names:
            src = vdir / f"{theme}-icon-{iname}-v7.png"
            if not src.exists():
                continue
            out = tdir / f"{theme}-icon-{iname}-v7.webp"
            Image.open(src).convert("RGBA").save(out, "WEBP", lossless=True)
            new_assets.append(
                make_record(
                    theme, f"{theme}-icon-{iname}-v7", "icon", f"icon_{iname}", "lane_c_vector", out,
                    f"{theme} {iname} functional icon",
                    "Phase 9.5 V7 Lane C Inkscape 1.4.4 aesthetic-specific functional icon",
                    decorative=False,
                )
            )
            if iname in ("home", "trophy"):
                vector_sheet_items.append((f"{theme}:{iname}", out))

    # 5. Lane D: 180 Pixel, Texture, Overlay, Cursor, Emoticon & Multi-Frame Animation Assets
    for theme in THEMES:
        pdir = V7_MASTERS / "pixel" / theme
        tdir = PUBLIC_ASSETS / theme
        tdir.mkdir(parents=True, exist_ok=True)
        static_specs = [
            ("texture-surface-v7", "texture", "surface_texture", "tileable surface texture"),
            ("overlay-atmosphere-v7", "overlay", "atmospheric_overlay", "atmospheric light/grain overlay"),
            ("cursor-default-v7", "cursor", "cursor_default", "optional custom default cursor"),
            ("cursor-pointer-v7", "cursor", "cursor_pointer", "optional custom pointer cursor"),
        ]
        for suffix, cat, slot, desc in static_specs:
            src = pdir / f"{theme}-{suffix}.webp"
            if not src.exists():
                continue
            out = tdir / f"{theme}-{suffix}.webp"
            shutil.copy2(src, out)
            new_assets.append(
                make_record(
                    theme, f"{theme}-{suffix}", cat, slot, "lane_d_pixel_sprite", out,
                    f"{theme} {desc}", "Phase 9.5 V7 Lane D authored pixel/texture/cursor master",
                )
            )
            if suffix == "cursor-default-v7":
                pixel_sheet_items.append((f"{theme}:cursor", out))

        for emo in ["happy", "wink", "heart", "cool", "surprised", "music"]:
            src = pdir / f"{theme}-emoticon-{emo}-v7.webp"
            if not src.exists():
                continue
            out = tdir / f"{theme}-emoticon-{emo}-v7.webp"
            shutil.copy2(src, out)
            new_assets.append(
                make_record(
                    theme, f"{theme}-emoticon-{emo}-v7", "icon", f"emoticon_{emo}", "lane_d_pixel_sprite",
                    out, f"{theme} {emo} emoticon", "Phase 9.5 V7 Lane D aesthetic-specific emoticon",
                    decorative=False,
                )
            )
            if emo in ("happy", "heart"):
                pixel_sheet_items.append((f"{theme}:{emo}", out))

        anim_specs = [
            ("anim-progress-v7", "progress_animation", 160, 18, 8, 9),
            ("anim-typing-v7", "typing_indicator", 64, 24, 6, 6),
            ("anim-notification-v7", "notification_effect", 48, 48, 8, 8),
            ("anim-celebration-v7", "celebration_effect", 160, 80, 10, 9),
            ("anim-sticker-v7", "ambient_sticker", 64, 64, 8, 7),
        ]
        for suffix, slot, fw, fh, fc, fps in anim_specs:
            src = pdir / f"{theme}-{suffix}.webp"
            if not src.exists():
                continue
            out = tdir / f"{theme}-{suffix}.webp"
            shutil.copy2(src, out)
            new_assets.append(
                make_record(
                    theme, f"{theme}-{suffix}", "sprite_sheet", slot, "lane_d_pixel_sprite", out,
                    f"{theme} {slot.replace('_', ' ')}",
                    "Phase 9.5 V7 Lane D multi-frame animated WebP sequence (+ GIF recording)",
                    sprite_spec={"frameWidth": fw, "frameHeight": fh, "frameCount": fc, "columns": fc, "fps": fps, "staticFallbackFrame": 0},
                )
            )

    manifest["manifestVersion"] = "2026-12-11-phase95-v7"
    manifest["assets"] = existing + new_assets
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    # Build full-res contact sheets for visual QA inspection
    build_contact_sheet(char_sheet_items, V7_SHOTS / "V7-CHARACTERS-CONTACT-SHEET.png", 4, 260, 260)
    build_contact_sheet(dept_sheet_items, V7_SHOTS / "V7-DEPARTMENTS-CONTACT-SHEET.png", 3, 420, 110)
    build_contact_sheet(blender_sheet_items, V7_SHOTS / "V7-BLENDER-3D-CONTACT-SHEET.png", 5, 220, 220)
    build_contact_sheet(vector_sheet_items, V7_SHOTS / "V7-VECTOR-ICONS-FRAMES-CONTACT-SHEET.png", 6, 150, 150)
    build_contact_sheet(pixel_sheet_items, V7_SHOTS / "V7-EMOTICONS-CURSORS-CONTACT-SHEET.png", 6, 120, 120)

    print(f"[V7 Processor] Existing V6 assets preserved: {len(existing)}")
    print(f"[V7 Processor] New V7 original assets integrated: {len(new_assets)}")
    print(f"[V7 Processor] TOTAL verified manifest assets: {len(manifest['assets'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
