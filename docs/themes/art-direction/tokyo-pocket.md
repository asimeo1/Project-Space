# Art-Direction Dossier — Tokyo Pocket (`tokyo-pocket`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1999–2009 | **Verified References:** `TP-01..TP-35` (see `docs/themes/research/tokyo-pocket.md`)
> **Provisional Asset Capacity:** `500` distinct original assets (not a quota or cap)
> **Default Environment:** `shibuya-day` | **Coordinated Environments:** `shibuya-day`, `yamanote-night`, `infobar-ceramic`, `stn-pocket-green`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light (plus yamanote-night dark)
- **Core Semantic Palette:** #F8FAF7 bright TFT-LCD white, #E6EFE8 soft LCD tray, #1A2421 crisp pixel ink, #E63946 INFOBAR vermilion, #00A86B Yamanote transit green, #FFB703 station amber
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Compact keitai LCD status header (signal bars, battery pip, clock aesthetic), INFOBAR-inspired modular ceramic tile navigation keys, crisp 1px–2px pixel frames, Bayer-dithered banner strips.

## 3. Materials & Surface Physics
Reflective/transmissive TFT-LCD subpixel grid, glossy ceramic keypad tiles (au INFOBAR), crisp 16-color pixel art.

## 4. Lighting Model
Clean Japanese pocket LCD clarity (bright paper-white daylight or crisp indigo backlit night commute).

## 5. Typography System
Default: DotGothic16 (SIL OFL 1.1 authentic Japanese bitmap pixel clarity!) + Work Sans / IBM Plex Mono for crisp readable body prose.

## 6. Iconography & Badges
Original 12×12 and 20×20 keitai pixel pictograms (studying Kurita grid principles — NEVER copying DoCoMo/Apple/Unicode emoji artwork!).

## 7. 15-Layer Stage & Ornamentation Grammar
Original Machi-Chara 32×32 commuter calico cat sprite (4-frame idle/envelope-hop), isometric pixel Tokyo skyline header strip, dangling miniature transit strap charm.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Crisp stepped LCD animation: 5fps steps(4) Machi-Chara sprite hop, snappy 120ms keypad tile press (static under reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: bustling Shibuya pocket portal; Profiles: Kisekae-Tool personal keitai standby screen; Forums: crisp LCD bulletin threads; Messaging: authentic i-mode / Sha-Mail mobile inbox.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
NO Sugar.exe lace/rhinestones/pink chrome, NO blurry anti-aliased AI pixel mush, NO copied DoCoMo Kurita emoji or Sanrio characters.
