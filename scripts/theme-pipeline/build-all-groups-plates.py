#!/usr/bin/env python3
"""
Builds compact, high-resolution visual evidence & matching-scale historical comparison
plates for Groups A, B, and C (Phase 9.5 — 11 remaining historical component systems,
preserving Classic at commit 8bce1e4 as the approved benchmark).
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


def fit_box(im: Image.Image, w: int, h: int) -> Image.Image:
    im = im.convert("RGB")
    scale = min(w / im.width, h / im.height)
    nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
    return im.resize((nw, nh), Image.Resampling.LANCZOS)


def paste_card(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    x: int,
    y: int,
    w: int,
    h: int,
    title: str,
    img_path: Path,
    header_bg: tuple[int, int, int] = (24, 38, 60),
    border_col: tuple[int, int, int] = (64, 88, 120),
):
    draw.rectangle([x, y, x + w, y + h], fill=(18, 22, 28), outline=border_col, width=1)
    bar_h = 26
    draw.rectangle([x, y, x + w, y + bar_h], fill=header_bg)
    draw.text((x + 8, y + 7), title, fill=(255, 255, 255))
    if img_path.exists():
        im = Image.open(img_path)
        thumb = fit_box(im, w - 8, h - bar_h - 8)
        ox = x + (w - thumb.width) // 2
        oy = y + bar_h + (h - bar_h - thumb.height) // 2
        canvas.paste(thumb, (ox, oy))
    else:
        draw.text((x + 12, y + 40), f"Missing: {img_path.name}", fill=(255, 120, 120))


def build_group_a():
    out = AUTH / "group-a/00-group-a-evidence-plate.png"
    cw, ch = 2200, 1340
    canvas = Image.new("RGB", (cw, ch), (12, 16, 24))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, cw, 56], fill=(15, 29, 51))
    draw.text(
        (24, 18),
        "PROJECT SPACE PHASE 9.5 — GROUP A HISTORICAL COMPONENT SYSTEMS (Cyberwave 2000 | Aero Paradise | Metro Pulse) + PRIMARY REFERENCES",
        fill=(255, 255, 255),
    )

    rows = [
        (
            "CYBERWAVE 2000 (2000-2003 Winamp/2Advanced)",
            "cyberwave",
            REF / "cyber-2-13079357.jpg",
            "Ref: 2001 Web/Flash Portal",
            (20, 42, 74),
            (62, 198, 255),
        ),
        (
            "AERO PARADISE (2006-2009 Vista/Frutiger Aero)",
            "aero-paradise",
            REF / "aero-2-13413458.jpg",
            "Ref: 2007 Frutiger Aero UI",
            (15, 76, 117),
            (94, 210, 255),
        ),
        (
            "METRO PULSE (2004-2012 Approved Black / Dark-Green / Light-Green Frutiger Metro)",
            "metro-pulse",
            REF / "metro-1-39260922.jpg",
            "Ref: 2006 Vector Metro (Form Ref)",
            (19, 111, 70),
            (45, 255, 127),
        ),
    ]

    pad = 16
    cols = 6
    card_w = (cw - pad * (cols + 1)) // cols
    card_h = 395
    for r_idx, (label, slug, ref_path, ref_label, hbg, bcol) in enumerate(rows):
        y = 72 + r_idx * (card_h + 18)
        items = [
            (ref_label, ref_path),
            (f"{slug} — Homepage", AUTH / f"group-a/{slug}-01-homepage.png"),
            (f"{slug} — Forums", AUTH / f"group-a/{slug}-02-forum.png"),
            (f"{slug} — Profile", AUTH / f"group-a/{slug}-03-profile.png"),
            (f"{slug} — Messaging", AUTH / f"group-a/{slug}-04-messaging.png"),
            (f"{slug} — Dialog", AUTH / f"group-a/{slug}-06-dialog.png"),
        ]
        for c_idx, (title, path) in enumerate(items):
            x = pad + c_idx * (card_w + pad)
            paste_card(canvas, draw, x, y, card_w, card_h, title, path, hbg, bcol)

    canvas.save(out)
    print(f"Saved {out}")


def build_group_b():
    out = AUTH / "group-b/00-group-b-evidence-plate.png"
    cw, ch = 2200, 1580
    canvas = Image.new("RGB", (cw, ch), (18, 14, 22))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, cw, 56], fill=(92, 20, 62))
    draw.text(
        (24, 18),
        "PROJECT SPACE PHASE 9.5 — GROUP B HISTORICAL COMPONENT SYSTEMS (Sugar.exe | Tokyo Pocket | Midnight Scene | Soft Club 99)",
        fill=(255, 255, 255),
    )

    rows = [
        ("sugar-exe", REF / "sugar-geo-2-18377566.jpg", "Ref: 2002 GeoCities/Sozai", (148, 22, 80), (242, 119, 173)),
        ("tokyo-pocket", REF / "sozai-angel-sanctuary-profile-1998.gif", "Ref: 1998 JP Pixel Sozai", (15, 118, 110), (94, 234, 212)),
        ("midnight-scene", AUTH / "group-b/midnight-scene-05-appearance.png", "midnight-scene — Appearance", (110, 16, 38), (217, 56, 90)),
        ("soft-club-99", AUTH / "group-b/soft-club-99-05-appearance.png", "soft-club-99 — Appearance", (42, 88, 128), (138, 198, 232)),
    ]

    pad = 16
    cols = 6
    card_w = (cw - pad * (cols + 1)) // cols
    card_h = 360
    for r_idx, (slug, first_path, first_label, hbg, bcol) in enumerate(rows):
        y = 70 + r_idx * (card_h + 16)
        items = [
            (first_label, first_path),
            (f"{slug} — Homepage", AUTH / f"group-b/{slug}-01-homepage.png"),
            (f"{slug} — Forums", AUTH / f"group-b/{slug}-02-forum.png"),
            (f"{slug} — Profile", AUTH / f"group-b/{slug}-03-profile.png"),
            (f"{slug} — Messaging", AUTH / f"group-b/{slug}-04-messaging.png"),
            (f"{slug} — Dialog", AUTH / f"group-b/{slug}-06-dialog.png"),
        ]
        for c_idx, (title, path) in enumerate(items):
            x = pad + c_idx * (card_w + pad)
            paste_card(canvas, draw, x, y, card_w, card_h, title, path, hbg, bcol)

    canvas.save(out)
    print(f"Saved {out}")


def build_group_c():
    out = AUTH / "group-c/00-group-c-evidence-plate.png"
    cw, ch = 2200, 1580
    canvas = Image.new("RGB", (cw, ch), (10, 14, 18))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, cw, 56], fill=(16, 48, 58))
    draw.text(
        (24, 18),
        "PROJECT SPACE PHASE 9.5 — GROUP C HISTORICAL COMPONENT SYSTEMS (Liquid Chrome | Virtual Sunset | Terminal 86 | Jelly Hardware)",
        fill=(255, 255, 255),
    )

    rows = [
        ("liquid-chrome", (42, 54, 68), (146, 168, 190)),
        ("virtual-sunset", (107, 41, 117), (192, 132, 252)),
        ("terminal-86", (14, 64, 34), (51, 255, 119)),
        ("jelly-hardware", (0, 109, 128), (94, 210, 232)),
    ]

    pad = 16
    cols = 6
    card_w = (cw - pad * (cols + 1)) // cols
    card_h = 360
    for r_idx, (slug, hbg, bcol) in enumerate(rows):
        y = 70 + r_idx * (card_h + 16)
        items = [
            (f"{slug} — Homepage", AUTH / f"group-c/{slug}-01-homepage.png"),
            (f"{slug} — Forums", AUTH / f"group-c/{slug}-02-forum.png"),
            (f"{slug} — Profile", AUTH / f"group-c/{slug}-03-profile.png"),
            (f"{slug} — Messaging", AUTH / f"group-c/{slug}-04-messaging.png"),
            (f"{slug} — Appearance", AUTH / f"group-c/{slug}-05-appearance.png"),
            (f"{slug} — Dialog", AUTH / f"group-c/{slug}-06-dialog.png"),
        ]
        for c_idx, (title, path) in enumerate(items):
            x = pad + c_idx * (card_w + pad)
            paste_card(canvas, draw, x, y, card_w, card_h, title, path, hbg, bcol)

    canvas.save(out)
    print(f"Saved {out}")


if __name__ == "__main__":
    build_group_a()
    build_group_b()
    build_group_c()
