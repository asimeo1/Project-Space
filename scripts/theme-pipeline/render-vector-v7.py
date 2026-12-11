#!/usr/bin/env python3
"""
Lane C — Detailed Vector Artwork Pipeline via Inkscape CLI (Phase 9.5 V7).

Authors rich, multi-path aesthetic-specific SVG artwork for all 12 Project Space themes
and renders them to crisp anti-aliased RGBA PNG masters using `/opt/homebrew/bin/inkscape`:
  - 12 theme-specific 9-slice interface frames (96x96)
  - 12 theme-specific hanging charms (128x160)
  - 12 theme-specific panel corner brackets (112x112)
  - 12 theme-specific supporter/achievement medallions (144x144)
  - 12 theme-specific celebration burst banners (256x128)
  - 96 aesthetic-specific functional vector icons (8 core UI icons x 12 themes, 48x48)
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

OUT_ROOT = Path(
    os.environ.get(
        "V7_VECTOR_OUT",
        "/Users/asimeonov/Documents/project-space-theme-master-vault/v7-masters/vector",
    )
)
OUT_ROOT.mkdir(parents=True, exist_ok=True)

THEME_STYLES = {
    "classic": {
        "c1": "#2f5aa0", "c2": "#dce6f5", "c3": "#ffd966", "stroke": "#16315e", "style": "bevel",
    },
    "cyberwave": {
        "c1": "#1a3352", "c2": "#66c2ff", "c3": "#a8e0ff", "stroke": "#336b9e", "style": "hud",
    },
    "aero-paradise": {
        "c1": "#0d84c9", "c2": "#7ee8fa", "c3": "#5ef2b3", "stroke": "#085585", "style": "gloss",
    },
    "metro-pulse": {
        "c1": "#0a0f0c", "c2": "#184725", "c3": "#52e06e", "stroke": "#9cffad", "style": "metro",
    },
    "soft-club-99": {
        "c1": "#d9e2ec", "c2": "#9fb3c8", "c3": "#334e68", "stroke": "#243b53", "style": "swiss",
    },
    "sugar-exe": {
        "c1": "#ff9ec4", "c2": "#fff0f6", "c3": "#d63384", "stroke": "#7a1448", "style": "kawaii",
    },
    "midnight-scene": {
        "c1": "#1b1426", "c2": "#9d4edd", "c3": "#e0aaff", "stroke": "#c77dff", "style": "scene",
    },
    "liquid-chrome": {
        "c1": "#2a313d", "c2": "#c9d6e8", "c3": "#ffffff", "stroke": "#7d8fa8", "style": "chrome",
    },
    "virtual-sunset": {
        "c1": "#7b2cbf", "c2": "#ff9ebb", "c3": "#ffd6a5", "stroke": "#4a196e", "style": "vapor",
    },
    "terminal-86": {
        "c1": "#09170c", "c2": "#20592c", "c3": "#7ee896", "stroke": "#59c973", "style": "crt",
    },
    "tokyo-pocket": {
        "c1": "#dce6d8", "c2": "#2b6e44", "c3": "#ff6b9d", "stroke": "#16291c", "style": "keitai",
    },
    "jelly-hardware": {
        "c1": "#14a39e", "c2": "#8bf0ea", "c3": "#ffb74d", "stroke": "#0b5c61", "style": "jelly",
    },
}


def render_svg(svg_content: str, svg_path: Path, png_path: Path, w: int, h: int) -> None:
    svg_path.write_text(svg_content, encoding="utf-8")
    subprocess.run(
        [
            "inkscape",
            str(svg_path),
            "--export-type=png",
            f"--export-filename={png_path}",
            f"--export-width={w}",
            f"--export-height={h}",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def build_9slice_svg(st: dict) -> str:
    c1, c2, c3, sk, kind = st["c1"], st["c2"], st["c3"], st["stroke"], st["style"]
    corner_detail = ""
    if kind == "kawaii":
        corner_detail = f'<circle cx="12" cy="12" r="5" fill="{c3}"/><circle cx="84" cy="12" r="5" fill="{c3}"/><circle cx="12" cy="84" r="5" fill="{c3}"/><circle cx="84" cy="84" r="5" fill="{c3}"/>'
    elif kind in ("hud", "crt", "metro"):
        corner_detail = f'<path d="M4,20 L4,4 L20,4 M76,4 L92,4 L92,20 M4,76 L4,92 L20,92 M76,92 L92,92 L92,76" fill="none" stroke="{c3}" stroke-width="3"/>'
    else:
        corner_detail = f'<rect x="6" y="6" width="10" height="10" fill="{c3}"/><rect x="80" y="6" width="10" height="10" fill="{c3}"/><rect x="6" y="80" width="10" height="10" fill="{c3}"/><rect x="80" y="80" width="10" height="10" fill="{c3}"/>'
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{c2}"/>
      <stop offset="100%" stop-color="{c1}"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="92" height="92" fill="none" stroke="{sk}" stroke-width="4"/>
  <rect x="7" y="7" width="82" height="82" fill="none" stroke="url(#g)" stroke-width="3"/>
  {corner_detail}
</svg>"""


def build_corner_bracket_svg(st: dict) -> str:
    c1, c2, c3, sk, kind = st["c1"], st["c2"], st["c3"], st["stroke"], st["style"]
    if kind == "metro":
        body = f"""<path d="M8,104 L8,8 L104,8" fill="none" stroke="{c3}" stroke-width="6"/>
  <path d="M18,86 C18,38 38,18 86,18" fill="none" stroke="{c2}" stroke-width="8"/>
  <circle cx="24" cy="24" r="10" fill="{c3}"/><circle cx="48" cy="22" r="5" fill="{sk}"/><circle cx="22" cy="48" r="5" fill="{sk}"/>"""
    elif kind == "kawaii":
        body = f"""<path d="M10,98 Q14,14 98,10" fill="none" stroke="{c1}" stroke-width="8" stroke-linecap="round"/>
  <circle cx="26" cy="26" r="12" fill="{c2}" stroke="{sk}" stroke-width="2.5"/>
  <path d="M26,20 C23,16 17,18 19,24 C21,29 26,32 26,32 C26,32 31,29 33,24 C35,18 29,16 26,20 Z" fill="{c3}"/>
  <circle cx="52" cy="18" r="5" fill="{c2}" stroke="{sk}" stroke-width="1.5"/>
  <circle cx="18" cy="52" r="5" fill="{c2}" stroke="{sk}" stroke-width="1.5"/>"""
    elif kind == "scene":
        body = f"""<polygon points="8,8 88,8 68,24 24,24 24,68 8,88" fill="{c1}" stroke="{c3}" stroke-width="3"/>
  <polygon points="32,16 36,26 46,26 38,32 41,42 32,36 23,42 26,32 18,26 28,26" fill="{c2}" stroke="{c3}" stroke-width="1.5"/>"""
    else:
        body = f"""<path d="M8,96 L8,8 L96,8 L84,20 L20,20 L20,84 Z" fill="{c1}" stroke="{sk}" stroke-width="2.5"/>
  <path d="M16,74 L16,16 L74,16" fill="none" stroke="{c3}" stroke-width="3"/>
  <circle cx="24" cy="24" r="6" fill="{c2}" stroke="{sk}" stroke-width="1.5"/>"""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112 112">{body}</svg>'


def build_hanging_charm_svg(st: dict) -> str:
    c1, c2, c3, sk = st["c1"], st["c2"], st["c3"], st["stroke"]
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 160">
  <defs>
    <linearGradient id="hg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{c2}"/>
      <stop offset="100%" stop-color="{c1}"/>
    </linearGradient>
  </defs>
  <line x1="64" y1="0" x2="64" y2="56" stroke="{sk}" stroke-width="3" stroke-dasharray="5,3"/>
  <circle cx="64" cy="24" r="6" fill="{c3}" stroke="{sk}" stroke-width="2"/>
  <circle cx="64" cy="44" r="5" fill="{c2}" stroke="{sk}" stroke-width="2"/>
  <polygon points="64,56 96,94 64,148 32,94" fill="url(#hg)" stroke="{sk}" stroke-width="3.5"/>
  <polygon points="64,70 82,94 64,130 46,94" fill="{c3}" fill-opacity="0.88" stroke="{sk}" stroke-width="2"/>
  <circle cx="64" cy="94" r="9" fill="{c2}" stroke="{sk}" stroke-width="2"/>
</svg>"""


def build_supporter_medallion_svg(st: dict) -> str:
    c1, c2, c3, sk = st["c1"], st["c2"], st["c3"], st["stroke"]
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <defs>
    <radialGradient id="mg" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="{c2}"/>
      <stop offset="100%" stop-color="{c1}"/>
    </radialGradient>
  </defs>
  <polygon points="72,8 88,24 110,20 116,42 136,54 128,76 136,98 116,110 110,132 88,128 72,140 56,128 34,132 28,110 8,98 16,76 8,54 28,42 34,20 56,24" fill="url(#mg)" stroke="{sk}" stroke-width="3"/>
  <circle cx="72" cy="74" r="42" fill="{c1}" stroke="{c3}" stroke-width="3"/>
  <polygon points="72,42 81,62 103,64 86,78 91,100 72,88 53,100 58,78 41,64 63,62" fill="{c3}" stroke="{sk}" stroke-width="2"/>
</svg>"""


def build_celebration_svg(st: dict) -> str:
    c1, c2, c3, sk = st["c1"], st["c2"], st["c3"], st["stroke"]
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 128">
  <g stroke="{sk}" stroke-width="2">
    <polygon points="128,12 142,48 180,48 150,70 162,108 128,84 94,108 106,70 76,48 114,48" fill="{c3}"/>
    <circle cx="46" cy="40" r="14" fill="{c2}"/>
    <circle cx="210" cy="40" r="14" fill="{c2}"/>
    <polygon points="32,88 46,72 60,88 46,104" fill="{c1}"/>
    <polygon points="196,88 210,72 224,88 210,104" fill="{c1}"/>
    <path d="M16,64 Q64,20 128,64 T240,64" fill="none" stroke="{c2}" stroke-width="4"/>
  </g>
</svg>"""


ICON_PATHS = {
    "home": lambda c1, c2, c3, sk: f'<polygon points="24,6 42,22 37,22 37,42 11,42 11,22 6,22" fill="{c2}" stroke="{sk}" stroke-width="2.5"/><rect x="19" y="28" width="10" height="14" fill="{c3}" stroke="{sk}" stroke-width="2"/>',
    "mail": lambda c1, c2, c3, sk: f'<rect x="6" y="12" width="36" height="24" fill="{c2}" stroke="{sk}" stroke-width="2.5"/><polyline points="6,12 24,27 42,12" fill="none" stroke="{c3}" stroke-width="3"/>',
    "forum": lambda c1, c2, c3, sk: f'<rect x="6" y="8" width="26" height="20" fill="{c2}" stroke="{sk}" stroke-width="2.5"/><rect x="16" y="20" width="26" height="18" fill="{c3}" stroke="{sk}" stroke-width="2.5"/>',
    "blog": lambda c1, c2, c3, sk: f'<rect x="10" y="6" width="28" height="36" fill="{c2}" stroke="{sk}" stroke-width="2.5"/><line x1="15" y1="15" x2="33" y2="15" stroke="{sk}" stroke-width="2.5"/><line x1="15" y1="23" x2="33" y2="23" stroke="{c3}" stroke-width="2.5"/><line x1="15" y1="31" x2="27" y2="31" stroke="{sk}" stroke-width="2.5"/>',
    "group": lambda c1, c2, c3, sk: f'<circle cx="17" cy="17" r="6" fill="{c2}" stroke="{sk}" stroke-width="2"/><circle cx="31" cy="17" r="6" fill="{c3}" stroke="{sk}" stroke-width="2"/><path d="M7,38 C7,28 27,28 27,38 Z" fill="{c2}" stroke="{sk}" stroke-width="2"/><path d="M21,38 C21,28 41,28 41,38 Z" fill="{c3}" stroke="{sk}" stroke-width="2"/>',
    "trophy": lambda c1, c2, c3, sk: f'<path d="M12,8 L36,8 L34,24 C33,30 29,32 24,32 C19,32 15,30 14,24 Z" fill="{c3}" stroke="{sk}" stroke-width="2.5"/><rect x="20" y="32" width="8" height="6" fill="{c2}" stroke="{sk}" stroke-width="2"/><rect x="14" y="38" width="20" height="4" fill="{c1}" stroke="{sk}" stroke-width="2"/>',
    "bell": lambda c1, c2, c3, sk: f'<path d="M24,8 C16,8 12,14 12,22 L10,33 L38,33 L36,22 C36,14 32,8 24,8 Z" fill="{c3}" stroke="{sk}" stroke-width="2.5"/><circle cx="24" cy="38" r="4" fill="{c2}" stroke="{sk}" stroke-width="2"/>',
    "settings": lambda c1, c2, c3, sk: f'<circle cx="24" cy="24" r="14" fill="{c2}" stroke="{sk}" stroke-width="3" stroke-dasharray="6,4"/><circle cx="24" cy="24" r="6" fill="{c3}" stroke="{sk}" stroke-width="2"/>',
}


def build_icon_svg(icon_name: str, st: dict) -> str:
    c1, c2, c3, sk, kind = st["c1"], st["c2"], st["c3"], st["stroke"], st["style"]
    frame = ""
    if kind in ("hud", "crt", "metro"):
        frame = f'<rect x="2" y="2" width="44" height="44" fill="{c1}" fill-opacity="0.88" stroke="{sk}" stroke-width="2"/>'
    elif kind in ("gloss", "jelly"):
        frame = f'<rect x="2" y="2" width="44" height="44" rx="10" fill="{c1}" fill-opacity="0.28" stroke="{sk}" stroke-width="2"/>'
    elif kind == "kawaii":
        frame = f'<circle cx="24" cy="24" r="21" fill="{c2}" stroke="{c1}" stroke-width="2.5"/>'
    inner = ICON_PATHS[icon_name](c1, c2, c3, sk)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">{frame}{inner}</svg>'


def main() -> int:
    total = 0
    for theme, st in THEME_STYLES.items():
        tdir = OUT_ROOT / theme
        tdir.mkdir(parents=True, exist_ok=True)
        jobs = [
            (f"{theme}-frame-9slice-v7", build_9slice_svg(st), 96, 96),
            (f"{theme}-corner-bracket-v7", build_corner_bracket_svg(st), 112, 112),
            (f"{theme}-hanging-charm-v7", build_hanging_charm_svg(st), 128, 160),
            (f"{theme}-supporter-medallion-v7", build_supporter_medallion_svg(st), 144, 144),
            (f"{theme}-celebration-burst-v7", build_celebration_svg(st), 256, 128),
        ]
        for icon_name in ICON_PATHS:
            jobs.append((f"{theme}-icon-{icon_name}-v7", build_icon_svg(icon_name, st), 48, 48))

        for stem, svg_str, w, h in jobs:
            render_svg(svg_str, tdir / f"{stem}.svg", tdir / f"{stem}.png", w, h)
            total += 1
        print(f"[Inkscape V7] Rendered {len(jobs)} vector assets for {theme}")
    print(f"[Inkscape V7] Total vector assets rendered: {total}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
