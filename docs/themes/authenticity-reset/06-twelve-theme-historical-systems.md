# Phase 9.5 — Twelve-Theme Historical Design Systems

**Status:** All 12 themes implemented and verified (`0` WCAG 2.2 AA contrast violations across all 49 environments, `0px` structural border radius enforced, `0` mobile `390px` horizontal overflow, `0` console errors).  
**Approved Benchmark:** `Project Space Classic` (`classic`) at commit `8bce1e4` — preserved untouched.  
**Gate:** Awaiting owner visual approval across all twelve historical component systems before Phase 9.5 closure.

---

## Locked Structural Invariants (Verified Across All 12 Themes)

- Original website layout, section ordering, proportions, navigation structure, responsive breakpoints, and functional control placements remain 100% preserved.
- Strict `0px` structural border-radius verified on every structural component (`nonZeroRadii: []`) across all 6 departments for all 12 themes.
- Full 49-environment WCAG 2.2 AA contrast audit (`FULL_49_ENV_AUDIT=1`) passes with **0 violations**.
- All quarantined AI/generic assets remain excluded; only purpose-built CC0-1.0 pixel/UI micro-assets (16×16 icons, 12×12 status indicators, repeating divider tiles) authored from primary historical evidence are registered in `apps/web/public/theme-assets/manifest.json`.
- Zero database mutations or private data exposure in visual-QA captures (read-only Playwright fixture routes).

---

## Group A — Cyberwave 2000, Aero Paradise, Metro Pulse

1. **Cyberwave 2000 (`cyberwave`, 2000–2003)**
   - **Primary Historical References:** Early-2000s tech portals (`2Advanced Studios`, `Winamp 2.x/3`, `Direct-Visual-Study/cyber-2-13079357.jpg`, `cyber-flash-1-37800792.jpg`).
   - **Component System:** Dark steel technical chassis (`#0a111d`), gunmetal-to-navy segmented chrome bars, crisp 1px cyan telemetry rules (`#3ec6ff`), micro-segmented technical nav tabs, high-contrast metallic status pills, and 5 dedicated CC0-1.0 micro-assets (`cyber-icon-forum/mail/profile-16px`, `cyber-icon-online-12px`, `cyber-divider-tile`).

2. **Aero Paradise (`aero-paradise`, 2006–2009)**
   - **Primary Historical References:** Windows Vista / Windows 7 Aero Glass chrome, Frutiger Aero web portals (`Direct-Visual-Study/aero-2-13413458.jpg`, `aero-3-13413490.jpg`).
   - **Component System:** Luminous sky-blue specular split-gloss title bars, frosted translucent panel bodies, deep sapphire active nav tabs, aquatic glossy buttons with crisp inner highlights, and 5 dedicated CC0-1.0 micro-assets (`aero-icon-forum/mail/profile-16px`, `aero-icon-online-12px`, `aero-divider-tile`).

3. **Metro Pulse (`metro-pulse`, 2004–2012)**
   - **Verified Historical Form Reference:** Frutiger Metro / Vector Flourish motion-graphics interfaces (`Direct-Visual-Study/metro-1-39260922.jpg`, `metro-vf-2-45049508.jpg`) for halftone dot-matrix headers, concentric speaker-ring motifs, and hard-offset graphic framing.
   - **Owner-Approved Palette Interpretation:** Strictly **black (`#070b09`), dark-green (`#0e1713` / `#136f46`), and light-green (`#2dff7f` / `#56ff9b` / `#9cffad`)**, aligned directly with `packages/themes/src/styles/themes.css` semantic tokens. Zero magenta, pink, purple, cyan, or blue-grey decorative overrides; accessible semantic warning/error/danger states preserved. Protected by an automated CSS hue-envelope regression guard in `packages/themes/src/themes.test.ts`. Includes 5 black-and-green CC0-1.0 micro-assets (`metro-icon-forum/mail/profile-16px`, `metro-icon-online-12px`, `metro-divider-pulse-tile`) alongside `metro-proof-eq-24px.webp`.

---

## Group B — Sugar.exe, Tokyo Pocket, Midnight Scene, Soft Club 99

4. **Sugar.exe (`sugar-exe`, 1999–2004)**
   - **Primary Historical References:** GeoCities / Japanese Sozai pixel homepages (`Direct-Visual-Study/sugar-geo-2-18377566.jpg`, `sugar-sozai-museum.gif`).
   - **Component System:** Scalloped strawberry-cream gingham/lace borders, magenta pixel-title bars with crisp white typography, pastel-rose inset boxes, heart/ribbon pixel micro-icons, and 5 dedicated CC0-1.0 micro-assets (`sugar-icon-forum/mail/profile-16px`, `sugar-icon-online-12px`, `sugar-divider-tile`).

5. **Tokyo Pocket (`tokyo-pocket`, 1998–2003)**
   - **Primary Historical References:** Japanese mobile/pocket-station web design, keitai portals, and `sozai` pixel shrines (`Direct-Visual-Study/sozai-angel-sanctuary-profile-1998.gif`).
   - **Component System:** Compact mint-and-teal pocket-LCD framing, crisp dark-teal title headers, dense Japanese portal table grids, clean pixel UI badges, and 5 dedicated CC0-1.0 micro-assets (`tokyo-icon-forum/mail/profile-16px`, `tokyo-icon-online-12px`, `tokyo-divider-tile`).

6. **Midnight Scene (`midnight-scene`, 2004–2008)**
   - **Primary Historical References:** Early-2000s scene/emo Myspace profiles, dark music zines, and nocturnal bulletin boards.
   - **Component System:** Velvet-obsidian panels (`#0e0a10`), deep crimson-to-burgundy double-ruled headers, rose-silver typography, high-contrast nocturnal badges (`#29121a` / `#ff9cb2`), and 5 dedicated CC0-1.0 micro-assets (`midnight-icon-forum/mail/profile-16px`, `midnight-icon-online-12px`, `midnight-divider-tile`).

7. **Soft Club 99 (`soft-club-99`, 1997–2001)**
   - **Primary Historical References:** Gen-X Soft Club editorial design, Sega Dreamcast / PlayStation 1 ambient web portals, cool daylight minimalism.
   - **Component System:** Airy slate-blue editorial framing, frosted ice-blue panel headers, soft tabular rules, calm cerulean interactive buttons, and 4 dedicated CC0-1.0 micro-assets (`softclub-icon-forum/mail/profile-16px`, `softclub-icon-online-12px`).

---

## Group C — Liquid Chrome, Virtual Sunset, Terminal 86, Jelly Hardware

8. **Liquid Chrome (`liquid-chrome`, 1999–2003)**
   - **Primary Historical References:** Y2K brushed-aluminum & liquid-mercury industrial interfaces, Silicon Graphics IRIX / metallic Winamp skins.
   - **Component System:** Anodized dark-mercury surfaces, multi-stop specular chrome bevel headers, brushed metallic buttons, cool titanium secondary environment support (`titanium-lab`), and 5 dedicated CC0-1.0 micro-assets (`chrome-icon-forum/mail/profile-16px`, `chrome-icon-online-12px`, `chrome-divider-tile`).

9. **Virtual Sunset (`virtual-sunset`, 1992–1996)**
   - **Primary Historical References:** Hiroshi Nagai coastal pastels, Windows 95 3D beveled dialog chrome, early-90s vaporwave/multimedia CD-ROM UI.
   - **Component System:** Pastel horizon gradient stage, authentic 2px 3D Win95 bevels (`#ffffff` top-left, `#594a6e` bottom-right), teal-to-violet gradient title bars, crisp lavender interest tables, and 5 dedicated CC0-1.0 micro-assets (`sunset-icon-forum/mail/profile-16px`, `sunset-icon-online-12px`, `sunset-divider-tile`).

10. **Terminal 86 (`terminal-86`, 1978–1992)**
    - **Primary Historical References:** IBM 5151 P39 green phosphor CRT, DEC VT220 amber terminals, Norton Commander 1986 & ANSI BBS bulletin boards.
    - **Component System:** CSS-variable-driven monochrome phosphor framing (cleanly adapts across all 4 phosphor environments: `phosphor-5151`, amber, cyan, monochrome), `[ Bracketed ]` BBS navigation tabs, inverted-video active tabs, scanline CRT backdrop, and 5 dedicated CC0-1.0 micro-assets (`term-icon-forum/mail/profile-16px`, `term-icon-online-12px`, `term-divider-tile`).

11. **Jelly Hardware (`jelly-hardware`, 1998–2001)**
    - **Primary Historical References:** 1998 Apple iMac G3 Bondi Blue / Tangerine Clamshell industrial design, Mac OS 8.5 Platinum pinstripes, translucent hardware plastics.
    - **Component System:** Translucent Bondi Blue (`#006d80`) and Tangerine Clamshell (`#b84a00`) panel headers, horizontal Mac OS 8.5 pinstripes on light environments, dark translucent support for `atomic-purple` and `crystal-smoke`, and 5 dedicated CC0-1.0 micro-assets (`jelly-icon-forum/mail/profile-16px`, `jelly-icon-online-12px`, `jelly-divider-tile`).

---

## Verified Historical References vs. Modern Stylistic Interpretations

- **Directly Grounded in Inspected Primary Historical References:**
  - `classic` (`phpBB 2.0 subSilver`, Windows 98/2000 dialog chrome — approved benchmark `8bce1e4`)
  - `cyberwave` (`2Advanced` / `Winamp 2.x` steel HUD chassis, `cyber-2-13079357.jpg`)
  - `aero-paradise` (Windows Vista / Frutiger Aero specular glass chrome, `aero-2-13413458.jpg`)
  - `sugar-exe` (GeoCities / Japanese Sozai pixel homepages, `sugar-geo-2-18377566.jpg`, `sugar-sozai-museum.gif`)
  - `tokyo-pocket` (Japanese keitai / `sozai` pixel shrines, `sozai-angel-sanctuary-profile-1998.gif`, INFOBAR ceramic-tile layout)
  - `terminal-86` (IBM 5151 P39 green phosphor / DEC VT220 / ANSI BBS bracketed menus)
  - `jelly-hardware` (1998 iMac G3 Bondi Blue & Tangerine Clamshell / Mac OS 8.5 Platinum pinstripes)
- **Historical Form Grounding + Intentional Modern / Owner-Approved Stylistic Interpretations:**
  - `metro-pulse` (Frutiger Metro / Vectorflourish halftone & concentric-ring form language adapted to the owner-approved strictly **black, dark-green, and light-green** palette, enforced by automated CSS regression testing in `packages/themes/src/themes.test.ts`)
  - `midnight-scene`, `soft-club-99`, `liquid-chrome`, `virtual-sunset` (period aesthetic systems — 2005 MySpace scene zines, late-90s Gen-X Soft Club Swiss editorial, Y2K SGI/liquid-mercury chrome, and Nagai/Win95 vaporwave — calibrated to modern WCAG 2.2 AA contrast ratios and strict `0px` structural border-radius invariants)

## Visual Evidence Vault Paths

- Matching-Scale Side-by-Side Comparison Plate: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/00-matching-scale-historical-comparisons.png`

- Group A Plate: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/group-a/00-group-a-evidence-plate.png`
- Group A Micro-Assets Sheet: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/group-a/00-group-a-micro-assets-sheet.png`
- Group B Plate: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/group-b/00-group-b-evidence-plate.png`
- Group B Micro-Assets Sheet: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/group-b/00-group-b-micro-assets-sheet.png`
- Group C Plate: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/group-c/00-group-c-evidence-plate.png`
- Group C Micro-Assets Sheet: `/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/group-c/00-group-c-micro-assets-sheet.png`
