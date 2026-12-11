#!/usr/bin/env python3
"""
Lane D — Pixel Artwork, Surface Textures, Atmospheric Overlays, Custom Cursors,
Emoticons & Multi-Frame Animation Collections for ALL 12 Themes (Phase 9.5 V7).

Produces:
  - 12 bespoke tileable surface textures (128x128 RGBA)
  - 12 bespoke atmospheric overlays (256x256 RGBA)
  - 24 custom cursors (32x32 RGBA: default + pointer x 12 themes)
  - 72 aesthetic-specific emoticons (32x32 RGBA: 6 emotions x 12 themes)
  - 60 multi-frame animated WebP assets + GIF recordings (5 animation families x 12 themes):
      1. progress_animation (8 frames, 160x18)
      2. typing_indicator (6 frames, 64x24)
      3. notification_effect (8 frames, 48x48)
      4. celebration_effect (10 frames, 160x80)
      5. ambient_sticker (8 frames, 64x64)
"""

from __future__ import annotations

import math
import os
from pathlib import Path
from PIL import Image, ImageDraw

OUT_ROOT = Path(
    os.environ.get(
        "V7_PIXEL_OUT",
        "/Users/asimeonov/Documents/project-space-theme-master-vault/v7-masters/pixel",
    )
)
GIF_ROOT = Path(
    os.environ.get(
        "V7_GIF_OUT",
        "/Users/asimeonov/Documents/project-space-theme-master-vault/animations/phase95-v7",
    )
)
OUT_ROOT.mkdir(parents=True, exist_ok=True)
GIF_ROOT.mkdir(parents=True, exist_ok=True)

PALETTES = {
    "classic": ((47, 90, 160), (220, 232, 248), (255, 217, 102), (22, 49, 94)),
    "cyberwave": ((18, 30, 48), (102, 194, 255), (176, 228, 255), (8, 14, 24)),
    "aero-paradise": ((13, 132, 201), (126, 232, 250), (94, 242, 179), (8, 72, 112)),
    "metro-pulse": ((10, 15, 12), (24, 71, 37), (82, 224, 110), (156, 255, 173)),
    "soft-club-99": ((217, 226, 236), (159, 179, 200), (51, 78, 104), (36, 59, 83)),
    "sugar-exe": ((255, 158, 196), (255, 240, 246), (214, 51, 132), (122, 20, 72)),
    "midnight-scene": ((27, 20, 38), (157, 78, 221), (224, 170, 255), (14, 10, 20)),
    "liquid-chrome": ((42, 49, 61), (201, 214, 232), (245, 249, 255), (18, 22, 28)),
    "virtual-sunset": ((123, 44, 191), (255, 158, 187), (255, 214, 165), (64, 22, 102)),
    "terminal-86": ((9, 23, 12), (32, 89, 44), (126, 232, 150), (89, 201, 115)),
    "tokyo-pocket": ((220, 230, 216), (43, 110, 68), (255, 107, 157), (22, 41, 28)),
    "jelly-hardware": ((20, 163, 158), (139, 240, 234), (255, 183, 77), (11, 92, 97)),
}


def make_texture(theme: str, pal: tuple, out: Path) -> None:
    c1, c2, c3, c4 = pal
    img = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if theme in ("terminal-86", "cyberwave"):
        for y in range(0, 128, 4):
            d.line([(0, y), (128, y)], fill=(*c2, 22), width=1)
        for x in range(0, 128, 16):
            d.line([(x, 0), (x, 128)], fill=(*c3, 14), width=1)
    elif theme == "sugar-exe":
        for y in range(0, 128, 16):
            for x in range(0, 128, 16):
                if ((x // 16) + (y // 16)) % 2 == 0:
                    d.rectangle([x, y, x + 15, y + 15], fill=(*c1, 22))
    elif theme == "metro-pulse":
        for r in range(12, 128, 24):
            d.ellipse([64 - r, 64 - r, 64 + r, 64 + r], outline=(*c3, 24), width=2)
    elif theme == "midnight-scene":
        for y in range(0, 128, 8):
            for x in range(0, 128, 8):
                if ((x // 8) + (y // 8)) % 2 == 0:
                    d.rectangle([x, y, x + 7, y + 7], fill=(*c2, 18))
    elif theme in ("liquid-chrome", "soft-club-99"):
        for y in range(0, 128, 2):
            alpha = 12 + (y % 8) * 2
            d.line([(0, y), (128, y)], fill=(*c2, alpha), width=1)
    else:
        for y in range(0, 128, 16):
            for x in range(0, 128, 16):
                d.ellipse([x + 6, y + 6, x + 9, y + 9], fill=(*c2, 26))
    img.save(out, "WEBP", quality=88, method=6)


def make_overlay(theme: str, pal: tuple, out: Path) -> None:
    c1, c2, c3, c4 = pal
    img = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if theme in ("aero-paradise", "jelly-hardware"):
        for cx, cy, r in [(48, 52, 28), (192, 74, 22), (120, 184, 34), (210, 200, 16)]:
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(*c2, 42), width=2)
            d.ellipse([cx - r + 6, cy - r + 6, cx - r + 14, cy - r + 14], fill=(255, 255, 255, 54))
    elif theme == "sugar-exe":
        for cx, cy in [(36, 40), (140, 72), (212, 136), (76, 198), (188, 220)]:
            d.line([(cx - 8, cy), (cx + 8, cy)], fill=(*c3, 55), width=2)
            d.line([(cx, cy - 8), (cx, cy + 8)], fill=(*c3, 55), width=2)
    elif theme == "terminal-86":
        for y in range(0, 256, 3):
            d.line([(0, y), (256, y)], fill=(0, 0, 0, 34), width=1)
    else:
        for i in range(0, 256, 32):
            d.line([(0, i), (i, 0)], fill=(*c3, 24), width=2)
    img.save(out, "WEBP", quality=86, method=6)


def make_cursors(theme: str, pal: tuple, tdir: Path) -> None:
    c1, c2, c3, c4 = pal
    # Default arrow cursor (32x32)
    cur = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(cur)
    d.polygon([(3, 2), (3, 26), (9, 20), (14, 29), (18, 27), (13, 18), (22, 18)], fill=(*c2, 255), outline=(*c4, 255))
    d.polygon([(6, 7), (6, 19), (11, 15), (16, 15)], fill=(*c3, 230))
    cur.save(tdir / f"{theme}-cursor-default-v7.webp", "WEBP", lossless=True)

    # Pointer cursor (32x32)
    ptr = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(ptr)
    d.rectangle([10, 4, 15, 18], fill=(*c2, 255), outline=(*c4, 255))
    d.rectangle([15, 11, 24, 25], fill=(*c2, 255), outline=(*c4, 255))
    d.rectangle([9, 16, 22, 28], fill=(*c3, 255), outline=(*c4, 255))
    ptr.save(tdir / f"{theme}-cursor-pointer-v7.webp", "WEBP", lossless=True)


def make_emoticons(theme: str, pal: tuple, tdir: Path) -> None:
    c1, c2, c3, c4 = pal
    emotions = ["happy", "wink", "heart", "cool", "surprised", "music"]
    for emo in emotions:
        img = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        if emo == "heart":
            d.ellipse([4, 6, 17, 19], fill=(*c3, 255), outline=(*c4, 255))
            d.ellipse([15, 6, 28, 19], fill=(*c3, 255), outline=(*c4, 255))
            d.polygon([(5, 14), (27, 14), (16, 28)], fill=(*c3, 255))
        elif emo == "music":
            d.rectangle([12, 6, 26, 11], fill=(*c3, 255), outline=(*c4, 255))
            d.line([(13, 10), (13, 23)], fill=(*c4, 255), width=3)
            d.line([(25, 10), (25, 21)], fill=(*c4, 255), width=3)
            d.ellipse([7, 20, 15, 27], fill=(*c2, 255), outline=(*c4, 255))
            d.ellipse([19, 18, 27, 25], fill=(*c2, 255), outline=(*c4, 255))
        else:
            d.ellipse([3, 3, 29, 29], fill=(*c2, 255), outline=(*c4, 255), width=2)
            if emo == "cool":
                d.rectangle([7, 11, 15, 16], fill=(*c4, 255))
                d.rectangle([17, 11, 25, 16], fill=(*c4, 255))
                d.line([(15, 13), (17, 13)], fill=(*c4, 255), width=2)
                d.arc([10, 17, 22, 25], 15, 165, fill=(*c4, 255), width=2)
            elif emo == "wink":
                d.ellipse([10, 11, 13, 14], fill=(*c4, 255))
                d.line([(18, 13), (23, 13)], fill=(*c4, 255), width=2)
                d.arc([10, 16, 22, 24], 15, 165, fill=(*c4, 255), width=2)
            elif emo == "surprised":
                d.ellipse([10, 11, 13, 14], fill=(*c4, 255))
                d.ellipse([19, 11, 22, 14], fill=(*c4, 255))
                d.ellipse([13, 18, 19, 24], fill=(*c3, 255), outline=(*c4, 255))
            else:
                d.ellipse([10, 11, 13, 14], fill=(*c4, 255))
                d.ellipse([19, 11, 22, 14], fill=(*c4, 255))
                d.arc([9, 15, 23, 24], 15, 165, fill=(*c4, 255), width=2)
        img.save(tdir / f"{theme}-emoticon-{emo}-v7.webp", "WEBP", lossless=True)


def save_anim(frames: list[Image.Image], webp_path: Path, gif_path: Path, duration: int) -> None:
    frames[0].save(
        webp_path,
        "WEBP",
        save_all=True,
        append_images=frames[1:],
        duration=duration,
        loop=0,
        lossless=False,
        quality=88,
    )
    frames[0].save(
        gif_path,
        "GIF",
        save_all=True,
        append_images=frames[1:],
        duration=duration,
        loop=0,
        disposal=2,
    )


def make_animations(theme: str, pal: tuple, tdir: Path) -> None:
    c1, c2, c3, c4 = pal

    # 1. Progress animation (8 frames, 160x18)
    prog_frames = []
    for f in range(8):
        im = Image.new("RGBA", (160, 18), (*c1, 235))
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 159, 17], outline=(*c4, 255), width=1)
        for i in range(10):
            x = 4 + ((i * 16 + f * 4) % 148)
            d.rectangle([x, 3, min(156, x + 10), 14], fill=(*c3, 245))
        prog_frames.append(im)
    save_anim(
        prog_frames,
        tdir / f"{theme}-anim-progress-v7.webp",
        GIF_ROOT / f"{theme}-anim-progress-v7.gif",
        110,
    )

    # 2. Typing indicator (6 frames, 64x24)
    type_frames = []
    for f in range(6):
        im = Image.new("RGBA", (64, 24), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.rectangle([2, 2, 61, 21], fill=(*c1, 225), outline=(*c3, 255), width=1)
        for idx, cx in enumerate((18, 32, 46)):
            bounce = -3 if (f % 3) == idx else 0
            col = c3 if (f % 3) == idx else c2
            d.ellipse([cx - 4, 8 + bounce, cx + 4, 16 + bounce], fill=(*col, 255))
        type_frames.append(im)
    save_anim(
        type_frames,
        tdir / f"{theme}-anim-typing-v7.webp",
        GIF_ROOT / f"{theme}-anim-typing-v7.gif",
        160,
    )

    # 3. Notification effect (8 frames, 48x48)
    notif_frames = []
    for f in range(8):
        im = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        r = 10 + (f * 2)
        alpha = max(30, 220 - f * 24)
        d.ellipse([24 - r, 24 - r, 24 + r, 24 + r], outline=(*c3, alpha), width=2)
        d.ellipse([15, 15, 33, 33], fill=(*c1, 255), outline=(*c3, 255), width=2)
        d.ellipse([21, 21, 27, 27], fill=(*c2, 255))
        notif_frames.append(im)
    save_anim(
        notif_frames,
        tdir / f"{theme}-anim-notification-v7.webp",
        GIF_ROOT / f"{theme}-anim-notification-v7.gif",
        130,
    )

    # 4. Celebration effect (10 frames, 160x80)
    cel_frames = []
    for f in range(10):
        im = Image.new("RGBA", (160, 80), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        t = f / 9.0
        for k in range(12):
            ang = (k / 12.0) * math.tau + t * 0.6
            dist = 8 + t * 56
            px = int(80 + math.cos(ang) * dist)
            py = int(40 + math.sin(ang) * dist * 0.55)
            col = c3 if k % 2 == 0 else c2
            sz = max(2, int(6 * (1 - t * 0.5)))
            d.rectangle([px - sz, py - sz, px + sz, py + sz], fill=(*col, int(255 * (1 - t * 0.35))))
        d.ellipse([68, 28, 92, 52], fill=(*c1, 240), outline=(*c3, 255), width=2)
        cel_frames.append(im)
    save_anim(
        cel_frames,
        tdir / f"{theme}-anim-celebration-v7.webp",
        GIF_ROOT / f"{theme}-anim-celebration-v7.gif",
        110,
    )

    # 5. Ambient sticker (8 frames, 64x64)
    stk_frames = []
    for f in range(8):
        im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        dy = int(round(math.sin((f / 8.0) * math.tau) * 3))
        d.polygon(
            [(32, 10 + dy), (40, 26 + dy), (56, 28 + dy), (44, 39 + dy), (47, 54 + dy), (32, 46 + dy), (17, 54 + dy), (20, 39 + dy), (8, 28 + dy), (24, 26 + dy)],
            fill=(*c3, 255),
            outline=(*c4, 255),
        )
        d.ellipse([26, 26 + dy, 38, 38 + dy], fill=(*c2, 255))
        stk_frames.append(im)
    save_anim(
        stk_frames,
        tdir / f"{theme}-anim-sticker-v7.webp",
        GIF_ROOT / f"{theme}-anim-sticker-v7.gif",
        140,
    )


def main() -> int:
    for theme, pal in PALETTES.items():
        tdir = OUT_ROOT / theme
        tdir.mkdir(parents=True, exist_ok=True)
        make_texture(theme, pal, tdir / f"{theme}-texture-surface-v7.webp")
        make_overlay(theme, pal, tdir / f"{theme}-overlay-atmosphere-v7.webp")
        make_cursors(theme, pal, tdir)
        make_emoticons(theme, pal, tdir)
        make_animations(theme, pal, tdir)
        print(f"[Pixel/Anim V7] Generated textures, overlays, cursors, emoticons & 5 animations for {theme}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
