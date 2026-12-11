# Art-Direction Dossier — Terminal 86 (`terminal-86`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1978–1992 | **Verified References:** `T8-01..T8-35` (see `docs/themes/research/terminal-86.md`)
> **Provisional Asset Capacity:** `150` distinct original assets (not a quota or cap)
> **Default Environment:** `phosphor-5151` | **Coordinated Environments:** `phosphor-5151`, `amber-vt220`, `commander-86`, `videotex-bbs-91`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** dark
- **Core Semantic Palette:** #07100A etched CRT glass, #0C1A11 terminal panel, #3CD070 calibrated IBM 5151 P39 phosphor green, #1E5933 dim border, #FFB649 VT220 P3 amber
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Strict character-cell alignment, crisp CP437 double-line outer and single-line inner SVG/CSS box borders (aria-hidden), function-key footer hint bar, zero rounded pills.

## 3. Materials & Surface Physics
Etched anti-glare monochrome CRT glass, crisp phosphor luminescence, subtle 3px horizontal scanline grid (opacity <= 0.12).

## 4. Lighting Model
Gentle monochrome phosphor emission with calibrated comfort contrast (>= 9:1 AAA) and zero blinding neon bloom.

## 5. Typography System
Default: JetBrains Mono / VT323 (crisp terminal monospace honoring IBM MDA 9×14 and VT220 clarity). Accessible override: Atkinson Hyperlegible.

## 6. Iconography & Badges
1-bit pixel/ANSI technical glyphs and explicit [TEXT] bracket controls.

## 7. 15-Layer Stage & Ornamentation Grammar
Intentionally minimal (150 provisional capacity — never inflated): CP437 SVG box borders, status line telemetry, steady block cursor.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
220ms P39 phosphor-decay fade on focus/hover + calm 1.0s block cursor blink (strictly <= 1 Hz; static under reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
All departments transform cleanly into an authentic, razor-sharp 1986 BBS / Norton Commander / VT220 workstation.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
STRICTLY NO 50Hz screen flicker, NO RGB chromatic aberration (physically impossible on monochrome CRTs!), NO fish-eye barrel warp, NO blinding #00FF00 on #000000, NO Matrix rain.
