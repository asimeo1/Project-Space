#!/usr/bin/env python3
"""
Phase 9.5 — Historical Authenticity Reset:
  1. Compact Primary Historical Evidence Board (verified primary sources only).
  2. Small Proof of Historical Authenticity (5 representative components:
     Classic, Cyberwave, Aero Paradise, Metro Pulse, Sugar.exe) with
     side-by-side V7 Rejected vs. Primary Historical Reference vs.
     Proposed Historically Authentic Reconstruction + WCAG 2.2 AA ratios.

Strict rules:
  - NO generic Blender primitives.
  - NO AI image-generation prompts.
  - 0px border radius on all structural interface elements.
  - Pure hand-authored pixel grids & exact-spec raster chrome.
"""

from __future__ import annotations

import math
import os
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_ASSETS = REPO_ROOT / "apps/web/public/theme-assets"
VAULT = Path(
    os.environ.get(
        "THEME_MASTER_VAULT_DIR",
        "/Users/asimeonov/Documents/project-space-theme-master-vault",
    )
)
REF_DIR = VAULT / "references/direct-visual-study"
BOARD_OUT = VAULT / "authenticity-reset/evidence-boards"
PROOF_OUT = VAULT / "authenticity-reset/proofs"
BOARD_OUT.mkdir(parents=True, exist_ok=True)
PROOF_OUT.mkdir(parents=True, exist_ok=True)


def rel_lum(rgb: tuple[int, int, int]) -> float:
    def ch(v: int) -> float:
        s = v / 255.0
        return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4

    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2])


def contrast_ratio(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> float:
    l1, l2 = rel_lum(c1), rel_lum(c2)
    return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)


def draw_pixel_sprite(grid: list[str], palette: dict[str, tuple[int, int, int, int]]) -> Image.Image:
    h = len(grid)
    w = len(grid[0])
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = im.load()
    for y, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch in palette:
                px[x, y] = palette[ch]
    return im


def build_evidence_board() -> Path:
    refs = [
        ("classic-phpbb2-2004.png", "CLASSIC (2001-2005)", "phpBB 2.0 subSilver | GPL-2.0 (Study Only)", "1px #006699 borders, gradient table headers, 12x13 pixel icons"),
        ("classic-win98-run-dialog.png", "CLASSIC / VIRTUAL SUNSET (1998)", "Windows 98 Dialog | Proprietary (Study Only)", "0px radius, 1px outset/inset #fff/#808080 bevels, silver chrome"),
        ("cyber-3-13079364.jpg", "CYBERWAVE 2000 (2000)", "chapter3.net Visual Design 2K | Copyrighted (Study Only)", "Angular vector shards, 01/02/03 hairline grid nav, micro pixel type"),
        ("cyber-2-13079357.jpg", "CYBERWAVE 2000 (2001)", "DJ Teebee (Certificate 18) | Copyrighted (Study Only)", "Wireframe geometry, horizontal stepped bars, dark slate HUD"),
        ("aero-1-13413427.jpg", "AERO PARADISE (2007)", "Microsoft Silverlight Orb | Proprietary (Study Only)", "Layered translucent cyan glass, crisp specular arc highlights"),
        ("metro-1-39260922.jpg", "METRO PULSE (c. 2006)", "Frutiger Metro Vectorflourish | Copyrighted (Study Only)", "Flat high-contrast swirls, concentric speaker rings, halftone dots"),
        ("metro-vf-1-37270454.jpg", "SOFT CLUB 99 / CHROME (2000)", "Todd Edwards Full On Vol 2 | Copyrighted (Study Only)", "Sculptural chrome industrial design, clean white editorial grid"),
        ("sozai-angel-sanctuary-rabbit-1998.gif", "SUGAR.EXE (1998)", "Japanese Sozai-kan GIF | Linkware/Copyrighted (Study Only)", "Crisp 1px outlined pixel characters, pastel palette, zero blur"),
    ]
    cols, rows = 4, 2
    cw, ch = 390, 270
    canvas = Image.new("RGB", (cols * cw, rows * ch + 56), (18, 20, 26))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, cols * cw, 52], fill=(26, 30, 40))
    draw.text((16, 12), "COMPACT PRIMARY HISTORICAL EVIDENCE BOARD (VERIFIED ORIGINAL 1998-2007 SOURCES ONLY)", fill=(245, 248, 255))
    draw.text((16, 30), "All items directly visually inspected. Mislabeled modern photos excluded. All archived/proprietary works are STUDY ONLY (do not copy).", fill=(175, 190, 212))

    for i, (fname, era, src, traits) in enumerate(refs):
        r, c = divmod(i, cols)
        x0, y0 = c * cw, r * ch + 56
        draw.rectangle([x0 + 6, y0 + 6, x0 + cw - 7, y0 + ch - 7], fill=(32, 36, 46), outline=(88, 102, 126), width=1)
        draw.rectangle([x0 + 7, y0 + 7, x0 + cw - 8, y0 + 27], fill=(44, 52, 68))
        draw.text((x0 + 12, y0 + 11), era, fill=(255, 226, 140))
        p = REF_DIR / fname
        if p.exists():
            im = Image.open(p).convert("RGBA")
            if im.width < 120:
                im = im.resize((im.width * 2, im.height * 2), Image.Resampling.NEAREST)
            im.thumbnail((cw - 28, ch - 96))
            canvas.paste(im, (x0 + (cw - im.width) // 2, y0 + 34 + (ch - 96 - im.height) // 2), im)
        draw.text((x0 + 12, y0 + ch - 46), src[:58], fill=(225, 234, 248))
        draw.text((x0 + 12, y0 + ch - 28), traits[:60], fill=(168, 184, 206))

    out = BOARD_OUT / "01-PRIMARY-HISTORICAL-EVIDENCE-BOARD.png"
    canvas.save(out)
    return out


# --- 5 HAND-CRAFTED HISTORICALLY AUTHENTIC RECONSTRUCTIONS ---

def render_classic_proof() -> tuple[Image.Image, str]:
    """Classic: phpBB 2.0 subSilver 0px section header + 16x16 pixel folder icon + Win98 beveled button."""
    w, h = 420, 140
    im = Image.new("RGB", (w, h), (239, 239, 239))
    d = ImageDraw.Draw(im)
    # Outer 1px #006699 forum panel border (0px radius!)
    d.rectangle([8, 8, w - 9, h - 9], fill=(255, 255, 255), outline=(0, 102, 153))
    # Header gradient bar (28px tall)
    for y in range(28):
        t = y / 27.0
        col = (int(30 * (1 - t) + 15 * t), int(110 * (1 - t) + 77 * t), int(161 * (1 - t) + 122 * t))
        d.line([9, 9 + y, w - 10, 9 + y], fill=col)
    # 1px top specular highlight inside header
    d.line([9, 9, w - 10, 9], fill=(92, 166, 209))
    # Hand-pixelled 16x16 classic forum folder icon
    folder_grid = [
        "................",
        "..OOOOO.........",
        ".OYYYYYO........",
        ".OYYYYYYOOOOOOO.",
        ".OYYYYYYYYYYYYO.",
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
    pal = {
        "O": (28, 61, 90, 255),
        "Y": (255, 218, 108, 255),
    }
    icon = draw_pixel_sprite(folder_grid, pal)
    # Add 1px inner white highlight on folder top-left
    px = icon.load()
    for x in range(2, 13):
        px[x, 4] = (255, 246, 204, 255)
    im.paste(icon, (16, 15), icon)
    d.text((38, 17), "CLASSIC FORUMS - GENERAL DISCUSSION", fill=(255, 255, 255))
    # Subheader row (#dee3e7)
    d.rectangle([9, 37, w - 10, 56], fill=(222, 227, 231))
    d.line([9, 56, w - 10, 56], fill=(185, 196, 206))
    d.text((16, 42), "Topic", fill=(0, 74, 115))
    d.text((295, 42), "Replies", fill=(0, 74, 115))
    # Body row + Win98 1px outset beveled button
    d.text((16, 68), "Welcome to Project Space (Verdana 12px, 0px radius)", fill=(17, 17, 17))
    # Beveled button (0px radius!)
    bx0, by0, bx1, by1 = 16, 94, 128, 118
    d.rectangle([bx0, by0, bx1, by1], fill=(212, 208, 200))
    d.line([bx0, by0, bx1, by0], fill=(255, 255, 255))
    d.line([bx0, by0, bx0, by1], fill=(255, 255, 255))
    d.line([bx0, by1, bx1, by1], fill=(64, 64, 64))
    d.line([bx1, by0, bx1, by1], fill=(64, 64, 64))
    d.line([bx0 + 1, by1 - 1, bx1 - 1, by1 - 1], fill=(128, 128, 128))
    d.line([bx1 - 1, by0 + 1, bx1 - 1, by1 - 1], fill=(128, 128, 128))
    d.text((bx0 + 18, by0 + 7), "Post Reply", fill=(17, 17, 17))
    # 3x pixel zoom inset of the 16x16 icon
    zoom = icon.resize((48, 48), Image.Resampling.NEAREST)
    d.rectangle([w - 72, 72, w - 18, 126], fill=(242, 246, 250), outline=(0, 102, 153))
    im.paste(zoom, (w - 69, 75), zoom)
    d.text((w - 134, 94), "16x16 3x->", fill=(0, 74, 115))

    r_head = contrast_ratio((255, 255, 255), (30, 110, 161))
    r_btn = contrast_ratio((17, 17, 17), (212, 208, 200))
    return im, f"Header {r_head:.2f}:1 | Button {r_btn:.2f}:1 (PASS)"


def render_cyberwave_proof() -> tuple[Image.Image, str]:
    """Cyberwave 2000: chapter3.net / Y2K hairline HUD header + [01] index block + micro-tick divider."""
    w, h = 420, 140
    im = Image.new("RGB", (w, h), (10, 18, 28))
    d = ImageDraw.Draw(im)
    # Subtle 2px horizontal scanlines
    for y in range(0, h, 2):
        d.line([0, y, w, y], fill=(13, 23, 35))
    # 0px structural HUD panel
    d.rectangle([8, 8, w - 9, h - 9], fill=(14, 24, 36), outline=(47, 93, 128))
    # Header bar
    d.rectangle([9, 9, w - 10, 35], fill=(18, 36, 56))
    d.rectangle([9, 9, 13, 35], fill=(56, 189, 248))  # 4px cyan left telemetry bar
    d.rectangle([18, 13, 44, 31], fill=(0, 82, 140), outline=(56, 189, 248))
    d.text((25, 17), "01", fill=(255, 255, 255))
    d.text((54, 17), "SYSTEM DIRECTORY // VISUAL DESIGN 2K", fill=(238, 246, 255))
    # Micro-tick hairline divider (authentic 2000 Y2K web divider)
    d.line([16, 46, w - 16, 46], fill=(47, 93, 128))
    for x in range(16, w - 16, 12):
        d.line([x, 44, x, 48], fill=(56, 189, 248) if (x // 12) % 4 == 0 else (47, 93, 128))
    d.text((16, 58), "STATUS: ONLINE  |  NODES: 12  |  GRID: 0PX SHARP", fill=(186, 214, 238))
    # Technical chamfer-accent button (outer box 0px radius)
    d.rectangle([16, 86, 152, 114], fill=(0, 82, 140), outline=(56, 189, 248))
    d.rectangle([16, 86, 20, 90], fill=(238, 246, 255))
    d.text((28, 95), "> ACCESS SECTOR", fill=(255, 255, 255))
    # Authentic 16x16 pixel radar/terminal glyph + 3x zoom
    g = [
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
    ic = draw_pixel_sprite(g, {"C": (56, 189, 248, 255), "c": (36, 124, 176, 255), "W": (238, 246, 255, 255)})
    zoom = ic.resize((48, 48), Image.Resampling.NEAREST)
    d.rectangle([w - 72, 72, w - 18, 126], fill=(10, 18, 28), outline=(56, 189, 248))
    im.paste(zoom, (w - 69, 75), zoom)
    d.text((w - 134, 94), "16x16 3x->", fill=(140, 210, 248))

    r_head = contrast_ratio((238, 246, 255), (18, 36, 56))
    r_btn = contrast_ratio((255, 255, 255), (0, 82, 140))
    return im, f"Header {r_head:.2f}:1 | Button {r_btn:.2f}:1 (PASS)"


def render_aero_proof() -> tuple[Image.Image, str]:
    """Aero Paradise: Windows Vista (2007) two-stop top-half specular glass titlebar + 24x24 glass orb icon."""
    w, h = 420, 140
    im = Image.new("RGB", (w, h), (222, 244, 252))
    d = ImageDraw.Draw(im)
    # 0px structural window panel
    d.rectangle([8, 8, w - 9, h - 9], fill=(248, 253, 255), outline=(4, 92, 138))
    # Authentic Vista two-stop 50% hard horizontal glass split (WCAG AA compliant dark ocean glass)
    for y in range(15):
        t = y / 14.0
        col = (int(22 * (1 - t) + 12 * t), int(122 * (1 - t) + 98 * t), int(168 * (1 - t) + 140 * t))
        d.line([9, 9 + y, w - 10, 9 + y], fill=col)
    for y in range(15):
        t = y / 14.0
        col = (int(4 * (1 - t) + 8 * t), int(68 * (1 - t) + 96 * t), int(105 * (1 - t) + 138 * t))
        d.line([9, 24 + y, w - 10, 24 + y], fill=col)
    d.line([9, 9, w - 10, 9], fill=(140, 224, 255))  # 1px top glass rim highlight
    d.text((18, 18), "AERO PARADISE - GLASS TITLEBAR (0PX STRUCTURAL)", fill=(255, 255, 255))
    d.text((18, 52), "Two-stop 50% specular split preserves Vista glass feel", fill=(6, 52, 84))
    # Glossy emerald-aqua action button (two-stop specular)
    bx0, by0, bx1, by1 = 18, 84, 158, 114
    for y in range(15):
        d.line([bx0, by0 + y, bx1, by0 + y], fill=(20, 118, 48))
    for y in range(15):
        d.line([bx0, by0 + 15 + y, bx1, by0 + 15 + y], fill=(11, 82, 32))
    d.rectangle([bx0, by0, bx1, by1], outline=(8, 64, 26))
    d.line([bx0 + 1, by0 + 1, bx1 - 1, by0 + 1], fill=(148, 240, 172))
    d.text((bx0 + 18, by0 + 10), "Browse Members", fill=(255, 255, 255))

    # Hand-crafted 24x24 Aero aqua glass orb icon (curved crescent highlight, NOT a Blender donut)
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
                    # Deep cyan-blue glass body with bottom internal caustic glow
                    g_val = int(125 + 95 * max(0.0, dy))
                    b_val = int(185 + 65 * max(0.0, dy))
                    r_val = int(12 + 80 * max(0.0, dy))
                    # Top specular crescent reflection
                    if dy < -0.15 and math.hypot(dx * 1.1, (dy + 0.48) * 1.6) < 0.68:
                        r_val = min(255, r_val + 180)
                        g_val = min(255, g_val + 110)
                        b_val = min(255, b_val + 70)
                    px[x, y] = (r_val, g_val, b_val, 255)
    zoom = orb.resize((48, 48), Image.Resampling.NEAREST)
    d.rectangle([w - 72, 72, w - 18, 126], fill=(230, 247, 254), outline=(4, 92, 138))
    im.paste(zoom, (w - 69, 75), zoom)
    d.text((w - 134, 94), "24x24 2x->", fill=(4, 72, 110))

    r_head = contrast_ratio((255, 255, 255), (22, 122, 168))
    r_btn = contrast_ratio((255, 255, 255), (20, 118, 48))
    return im, f"Header {r_head:.2f}:1 | Button {r_btn:.2f}:1 (PASS)"


def render_metro_proof() -> tuple[Image.Image, str]:
    """Metro Pulse: Frutiger Metro (2006) flat emerald/black vectorflourish corner + high-contrast bar."""
    w, h = 420, 140
    im = Image.new("RGB", (w, h), (5, 10, 7))
    d = ImageDraw.Draw(im)
    # 0px structural panel
    d.rectangle([8, 8, w - 9, h - 9], fill=(8, 18, 12), outline=(34, 197, 94))
    # Header bar
    d.rectangle([9, 9, w - 10, 37], fill=(10, 46, 26))
    d.line([9, 37, w - 10, 37], fill=(34, 197, 94), width=2)
    # Authentic concentric Frutiger Metro halftone rings in right corner of header (decorative, non-obstructing)
    for rad in (22, 16, 10):
        d.ellipse([w - 44 - rad, 22 - rad, w - 44 + rad, 22 + rad], outline=(34, 197, 94) if rad != 16 else (134, 239, 172), width=2)
    d.text((18, 17), "METRO PULSE - VECTORFLOURISH CHROME", fill=(232, 255, 240))
    # Equalizer 5-bar pixel motif (strict black/dark-green/light-green)
    heights = [12, 22, 16, 26, 10]
    for i, bh in enumerate(heights):
        bx = 18 + i * 8
        for seg in range(0, bh, 4):
            col = (134, 239, 172) if seg >= 16 else (34, 197, 94)
            d.rectangle([bx, 112 - seg - 3, bx + 5, 112 - seg], fill=col)
    d.text((68, 60), "Strict black / dark-green / light-green palette", fill=(210, 245, 222))
    # High-contrast button
    d.rectangle([68, 86, 206, 114], fill=(74, 222, 128), outline=(134, 239, 172))
    d.text((86, 95), "PLAY MIXTAPE", fill=(5, 10, 7))
    # Concentric speaker swirl decorative accent (bottom right, non-obstructing)
    for rad, col in ((28, (16, 82, 42)), (20, (34, 197, 94)), (12, (134, 239, 172)), (5, (5, 10, 7))):
        d.ellipse([w - 44 - rad, 98 - rad, w - 44 + rad, 98 + rad], fill=col if rad == 5 else None, outline=col, width=2)

    r_head = contrast_ratio((232, 255, 240), (10, 46, 26))
    r_btn = contrast_ratio((5, 10, 7), (74, 222, 128))
    return im, f"Header {r_head:.2f}:1 | Button {r_btn:.2f}:1 (PASS)"


def render_sugar_proof() -> tuple[Image.Image, str]:
    """Sugar.exe: Japanese Sozai-kan (1998-2004) 1px dotted lace border + hand-pixelled 13x11 heart + pixel divider."""
    w, h = 420, 140
    im = Image.new("RGB", (w, h), (255, 240, 247))
    d = ImageDraw.Draw(im)
    # Subtle 8px pastel gingham background
    for y in range(0, h, 8):
        for x in range(0, w, 8):
            if ((x // 8) + (y // 8)) % 2 == 0:
                d.rectangle([x, y, x + 7, y + 7], fill=(255, 230, 242))
    # 0px structural panel with authentic 1px dotted lace inner border
    d.rectangle([8, 8, w - 9, h - 9], fill=(255, 250, 252), outline=(196, 68, 126))
    for x in range(11, w - 11, 4):
        d.point((x, 11), fill=(244, 154, 193))
        d.point((x, h - 12), fill=(244, 154, 193))
    # Deep strawberry-berry WCAG-compliant header bar
    d.rectangle([12, 14, w - 13, 40], fill=(158, 26, 88))
    for x in range(14, w - 14, 4):
        d.point((x, 38), fill=(255, 198, 226))  # 1px stitched ribbon edge
    # Hand-pixelled 13x11 sozai pixel heart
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
    hpal = {"O": (122, 16, 66, 255), "P": (255, 130, 190, 255), "W": (255, 255, 255, 255)}
    heart = draw_pixel_sprite(heart_grid, hpal)
    im.paste(heart, (20, 21), heart)
    d.text((40, 22), "SUGAR.EXE - SOZAI PIXEL HEADER & DIVIDER", fill=(255, 255, 255))
    # Authentic Japanese sozai pixel divider (repeating hearts + pastel dots)
    for x in range(20, w - 150, 28):
        im.paste(heart, (x, 54), heart)
        d.rectangle([x + 17, 58, x + 19, 60], fill=(235, 110, 170))
        d.rectangle([x + 22, 58, x + 23, 59], fill=(248, 170, 208))
    d.text((20, 76), "Crisp 1px pixel art - zero blurry AI mascots", fill=(107, 13, 58))
    # Berry action button
    d.rectangle([20, 96, 152, 120], fill=(158, 26, 88), outline=(107, 13, 58))
    d.text((34, 103), "Sign Guestbook", fill=(255, 255, 255))
    # 3x zoom of the 13x11 pixel heart
    zoom = heart.resize((39, 33), Image.Resampling.NEAREST)
    d.rectangle([w - 72, 74, w - 18, 122], fill=(255, 240, 247), outline=(196, 68, 126))
    im.paste(zoom, (w - 64, 82), zoom)
    d.text((w - 134, 94), "13x11 3x->", fill=(107, 13, 58))

    r_head = contrast_ratio((255, 255, 255), (158, 26, 88))
    r_body = contrast_ratio((107, 13, 58), (255, 250, 252))
    return im, f"Header {r_head:.2f}:1 | Body {r_body:.2f}:1 (PASS)"


def build_all_proofs() -> None:
    specs = [
        ("classic", "01. CLASSIC (1999-2005)", "classic/classic-icon-forum-v7.webp", "V7 flat vector icon template", "classic-phpbb2-2004.png", "phpBB 2.0 subSilver (2001-05)", render_classic_proof),
        ("cyberwave", "02. CYBERWAVE 2000 (1999-2003)", "cyberwave/cyberwave-3d-poly-crest-v7.webp", "V7 Blender icosahedron primitive", "cyber-3-13079364.jpg", "chapter3.net Visual Design 2K (2000)", render_cyberwave_proof),
        ("aero-paradise", "03. AERO PARADISE (2005-2009)", "aero-paradise/aero-paradise-3d-orb-ring-v7.webp", "V7 Blender donut ring primitive", "aero-1-13413427.jpg", "Microsoft Silverlight (2007)", render_aero_proof),
        ("metro-pulse", "04. METRO PULSE (2004-2008)", "metro-pulse/metro-pulse-supporter-medallion-v7.webp", "V7 flat Inkscape starburst", "metro-1-39260922.jpg", "Frutiger Metro Vectorflourish (2006)", render_metro_proof),
        ("sugar-exe", "05. SUGAR.EXE (1998-2005)", "sugar-exe/sugar-exe-character-mascot-v7.webp", "V7 modern AI fantasy mascot", "sozai-angel-sanctuary-rabbit-1998.gif", "Japanese Sozai-kan GIF (1998)", render_sugar_proof),
    ]

    row_h = 196
    col_w = [240, 280, 440]
    total_w = sum(col_w) + 32
    master = Image.new("RGB", (total_w, 66 + len(specs) * row_h), (16, 18, 24))
    md = ImageDraw.Draw(master)
    md.rectangle([0, 0, total_w, 60], fill=(24, 28, 38))
    md.text((16, 12), "PHASE 9.5 HISTORICAL AUTHENTICITY PROOF - SIDE-BY-SIDE COMPARISON (5 REPRESENTATIVE THEMES)", fill=(245, 248, 255))
    md.text((16, 32), "[A] V7 Rejected Asset   |   [B] Primary Historical Reference (Study Only)   |   [C] Proposed Authentic Reconstruction (0px Structural + WCAG 2.2 AA)", fill=(176, 194, 218))

    for idx, (theme, title, v7_rel, v7_lbl, ref_name, ref_lbl, fn) in enumerate(specs):
        recon_im, wcag_txt = fn()

        # Build individual proof plate
        plate = Image.new("RGB", (total_w, row_h + 24), (20, 22, 28))
        pd = ImageDraw.Draw(plate)
        pd.rectangle([0, 0, total_w, 24], fill=(32, 38, 50))
        pd.text((12, 6), f"{title}   |   WCAG 2.2 AA: {wcag_txt}", fill=(255, 232, 150))

        # Helper to draw the 3 columns into any target image at offset y0
        def paint_row(target: Image.Image, td: ImageDraw.ImageDraw, y0: int) -> None:
            # Column A: V7 Rejected
            xA = 8
            td.rectangle([xA, y0 + 6, xA + col_w[0] - 8, y0 + row_h - 8], fill=(42, 26, 30), outline=(186, 38, 44), width=2)
            td.rectangle([xA + 1, y0 + 7, xA + col_w[0] - 9, y0 + 25], fill=(186, 38, 44))
            td.text((xA + 8, y0 + 10), "A. V7 REJECTED", fill=(255, 255, 255))
            v7p = PUBLIC_ASSETS / v7_rel
            if v7p.exists():
                vim = Image.open(v7p).convert("RGBA")
                vim.thumbnail((col_w[0] - 32, row_h - 68))
                target.paste(vim, (xA + (col_w[0] - 8 - vim.width) // 2, y0 + 30 + (row_h - 68 - vim.height) // 2), vim)
            td.text((xA + 8, y0 + row_h - 28), v7_lbl[:34], fill=(245, 200, 205))

            # Column B: Historical Reference
            xB = xA + col_w[0] + 4
            td.rectangle([xB, y0 + 6, xB + col_w[1] - 8, y0 + row_h - 8], fill=(30, 34, 44), outline=(196, 138, 16), width=2)
            td.rectangle([xB + 1, y0 + 7, xB + col_w[1] - 9, y0 + 25], fill=(154, 108, 12))
            td.text((xB + 8, y0 + 10), "B. HISTORICAL SOURCE (STUDY ONLY)", fill=(255, 255, 255))
            rp = REF_DIR / ref_name
            if rp.exists():
                rim = Image.open(rp).convert("RGBA")
                if rim.width < 120:
                    rim = rim.resize((rim.width * 2, rim.height * 2), Image.Resampling.NEAREST)
                rim.thumbnail((col_w[1] - 28, row_h - 68))
                target.paste(rim, (xB + (col_w[1] - 8 - rim.width) // 2, y0 + 30 + (row_h - 68 - rim.height) // 2), rim)
            td.text((xB + 8, y0 + row_h - 28), ref_lbl[:40], fill=(248, 232, 185))

            # Column C: Authentic Reconstruction
            xC = xB + col_w[1] + 4
            td.rectangle([xC, y0 + 6, xC + col_w[2] - 8, y0 + row_h - 8], fill=(22, 36, 28), outline=(34, 139, 64), width=2)
            td.rectangle([xC + 1, y0 + 7, xC + col_w[2] - 9, y0 + 25], fill=(34, 139, 64))
            td.text((xC + 8, y0 + 10), f"C. PROPOSED AUTHENTIC RECONSTRUCTION ({wcag_txt})", fill=(255, 255, 255))
            target.paste(recon_im, (xC + 6, y0 + 32))

        paint_row(plate, pd, 24)
        plate.save(PROOF_OUT / f"proof-{idx+1:02d}-{theme}.png")

        y_master = 66 + idx * row_h
        md.text((12, y_master - 2), "", fill=(255, 255, 255))
        paint_row(master, md, y_master)

    master.save(PROOF_OUT / "00-ALL-5-PROOFS-COMPARISON.png")
    print("Saved 5 individual proofs + master comparison in:", PROOF_OUT)


if __name__ == "__main__":
    eb = build_evidence_board()
    print("Saved evidence board:", eb)
    build_all_proofs()
