# Phase 9.5 — Legal Asset Sourcing Strategy

This strategy separates every candidate graphical material into five strict legal buckets so Project Space achieves genuine 1998–2007 visual authenticity **with zero copyright infringement and zero false claims about archived web art**.

> **Core Legal Rule:** Archived web artwork (GeoCities, Wayback Machine, fan-made Japanese sozai, classic OS bitmaps, Winamp skins, MySpace layouts, 2Advanced Flash files) is **NOT automatically free to reuse**. Even when a 1999 site has disappeared, copyright remains active for decades. Archived web art belongs strictly in **Category 4 (Study Only — Do Not Copy)** unless an explicit public-domain dedication or compatible open license is verified and recorded in `docs/themes/LICENSES.manifest.json`.

---

## Category 1: Public-Domain Assets (`CC0` / `PD`) — Ready for Direct Use or Adaptation

| Source | Era / Style Fit | License | Permitted Use | Themes Served |
|---|---|---|---|---|
| **Tango Desktop Project** (`tango-icon-theme` 0.8.90, 2005–2009) | Authentic 2005–2009 16×16 & 22×22 desktop/web icons with crisp 1px outlines & subtle top gloss | **Public Domain** (explicitly dedicated to PD in 2009) | Direct use, pixel-retouching, palette adaptation, commercial & non-commercial, no attribution legally required (credit kept in `LICENSES.manifest.json`) | `classic`, `aero-paradise`, `soft-club-99`, `jelly-hardware` |
| **Unicode CP437 / IBM VGA Box-Drawing & Block Elements** (`U+2500–U+259F`) | Authentic 1984–1993 DOS / BBS / Norton Commander TUI borders, progress bars, shade blocks | **Standard Character Set / PD** | Direct use in CSS/HTML/bitmap renders | `terminal-86` |
| **OpenGameArt / Wikimedia Commons Verified CC0 Pixel & Texture Packs** (must verify individual file CC0 record before import) | Retro 16×16 pixel UI, classic tileable gingham/checkerboard/scanline patterns | **CC0-1.0** | Direct use & modification after per-file provenance verification | `classic`, `sugar-exe`, `midnight-scene`, `tokyo-pocket` |

---

## Category 2: Openly Licensed Assets (`CC-BY` / `MIT` / `BSD` / `LGPL`) — Usable with License Compliance

| Source | Era / Style Fit | License | Required Compliance | Themes Served |
|---|---|---|---|---|
| **FamFamFam Silk Icons** (Mark James, 2005–2006 — 1,000 crisp 16×16 PNG icons) | **The** quintessential 2005–2008 early-Web 2.0 / classic forum & portal 16×16 icon family | **CC-BY 2.5** (or CC-BY 3.0) | Attribution link/notice in `docs/themes/LICENSES.manifest.json` & `/about` credits; derivatives allowed | `classic`, `aero-paradise`, `soft-club-99` |
| **FamFamFam Mini & Flag Icons** (2005) | Authentic 16×11 / 16×16 early-2000s micro-UI icons | **Public Domain / Freeware** (verify exact zip README before use) | Retain source notice | `classic`, `cyberwave` |
| **Fugue Icons** (Yusuke Kamiyamane, 2008–2012 — 3,570 16×16 crisp pixel icons) | Authentic late-2000s Japanese/portal crisp 16×16 pixel icons | **CC-BY 3.0** | Attribution notice required | `classic`, `tokyo-pocket`, `sugar-exe` |
| **Crystal Clear / Nuvola Icon Themes** (Everaldo Coelho / David Vignoni, 2004–2006) | Authentic 2004–2006 glossy Aqua/Aero 16×16 & 24×24 glass icons | **LGPL-2.1** | Keep LGPL license text & source attribution; bundle as standalone image assets (no static code linking issue) | `aero-paradise`, `jelly-hardware` |
| **OpenMoji / Twemoji** (only if pixel-adapted; generally too modern for 1999–2005, prefer original 15×15 pixel smilies) | Modern flat emoji (not primary choice for early-2000s themes) | **CC-BY-SA 4.0 / CC-BY 4.0** | Avoid for primary retro smilies; prefer original 15×15 pixel reconstructions | Limited / fallback only |

---

## Category 3: Assets Requiring Explicit Permission (Do NOT Import Without Written License)

- **Independent Japanese Sozai creators (1998–2006):** Many surviving *sozai* archives allow personal non-commercial use with a mandatory backlink ("linkware") but prohibit redistribution inside software platforms or commercial products. Written permission is required before using any original file.
- **Classic independent pixel-art & 88×31 badge artists:** Individual pixel icons, blinkies, and stamps on Neocities / personal archives require explicit author permission.
- **Period photography (Y2K club flyers, architectural photos, 1990s mall interiors):** Requires explicit photographer license or verified CC0/CC-BY-compatible Wikimedia/Unsplash provenance (never scraped blindly).

---

## Category 4: Study-Only References (May Be Studied for Design Grammar, NEVER Copied)

- **Proprietary OS & software bitmaps:** Windows 95 / 98 / XP / Vista Aero chrome & icons, Mac OS 8/9 Platinum & Aqua icons, Winamp 2.x/3.x skins, MSN/AIM/Yahoo! Messenger smilies, Xbox 360 Blades UI, Nintendo Wii & Game Boy Color IP.
- **Proprietary websites & archives:** phpBB `subSilver` (GPL-2.0 — study structure/bevels, write original CSS/pixel icons), vBulletin, MySpace, LiveJournal, 2Advanced Studios, `chapter3.net`, archived GeoCities pages.
- **Copyrighted media & brand art:** Record sleeves (DJ Teebee, Todd Edwards, Designers Republic), Sanrio/Bandai/Nintendo characters, NTT DoCoMo i-mode official emoji bitmaps, Hiroshi Nagai / Eizin Suzuki paintings.

---

## Category 5: Artwork Requiring Original Historical Reconstruction (In-House Craft)

Where no public-domain or cleanly licensed period asset matches Project Space's exact slot, dimensions, and WCAG 2.2 AA contrast requirements, we reconstruct **original** artwork strictly following the measured historical grammar from `02-historical-evidence-12-themes.md` — **never** using generic Blender tutorial primitives or broad AI fantasy prompts:

1. **Pixel-snapped 16×16 / 15×15 / 12×12 hand-authored pixel art** (authored on exact pixel grids with intentional 1px outlines, 1–2 pixel specular highlights, and zero blurry anti-aliasing):
   - Classic 15×15 forum smilies & 88×31 portal buttons
   - Sugar.exe 1px dotted lace dividers, 13×11 pixel hearts/ribbons, 2-frame kirakira sparkles
   - Tokyo Pocket 12×12 keitai icons & 2-frame mail/signal animations
   - Midnight Scene checkerboard dividers & 1-bit zine stamps
2. **Exact-specification CSS + crisp raster chrome** (preserving `0px` border radius on all structural interface containers):
   - Classic phpBB/Win98 1px outset/inset beveled section headers & table bars
   - Cyberwave 2000 hairline technical HUD headers (`01 // SECTION`), chamfered micro-tick dividers, and 1px grid stripes
   - Aero Paradise authentic two-stop top-half specular glass titlebars & glossy pill buttons (with verified `>= 4.5:1` dark-glass text backing)
   - Metro Pulse crisp vectorflourish corner accents (flat solid emerald/black curves + concentric halftone rings, zero muddy gradients)
3. **Retained & refined curated backdrops** (the 64 retained + 53 refine-able pre-V7 backdrops/headers audited in `01-existing-asset-audit.md`, tightened against primary references).
