# Art-Direction Dossier — Soft Club 99 (`soft-club-99`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1996–2003 | **Verified References:** `SC-01..SC-35` (see `docs/themes/research/soft-club-99.md`)
> **Provisional Asset Capacity:** `250` distinct original assets (not a quota or cap)
> **Default Environment:** `bregenz-daylight` | **Coordinated Environments:** `bregenz-daylight`, `concourse-99`, `titanium-mono`, `stockholm-botanical`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light (plus titanium-mono dark)
- **Core Semantic Palette:** #EEF1EF etched gallery mist, #F7F9F8 frosted card, #CFD7D3 hairline border, #5C736B muted sage-slate, #202A27 architectural charcoal ink
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Minimal Swiss editorial grid, generous calm whitespace, 1px hairline dividers, subtle 2px radius, Japanese CD obi-strip vertical metadata column styling.

## 3. Materials & Surface Physics
Etched frosted Bregenz glass, bead-blasted anodized aluminum/titanium, unbleached matte gallery stock, subtle 35mm monochrome film grain.

## 4. Lighting Model
Diffuse overcast architectural north daylight; zero harsh specular glare or neon contrast.

## 5. Typography System
Default: Work Sans / Inter (echoing Linotype Univers 1997 Swiss humanist clarity) + IBM Plex Mono for obi-strip catalog numbers.

## 6. Iconography & Badges
Minimal 1px fine-line architectural icons and quiet typographic labels.

## 7. 15-Layer Stage & Ornamentation Grammar
Intentionally restrained (never padded): calm duotone architectural concourse backdrop, subtle registration ticks, whisper-light 35mm grain.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Serene architectural dissolve: 240ms–360ms ease-out opacity & subtle 4px glide transitions; zero bounce or flash.
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
All departments adopt serene editorial gallery rhythm with disciplined hierarchy and zero visual noise.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
NO decorative clutter, NO Y2K chrome blobs, NO glossy Aero water, NO glitter, NO loud saturated colors.
