# Art-Direction Dossier — Aero Paradise (`aero-paradise`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 2004–2013 | **Verified References:** `AP-01..AP-35` (see `docs/themes/research/aero-paradise.md`)
> **Provisional Asset Capacity:** `600` distinct original assets (not a quota or cap)
> **Default Environment:** `aurora-observatory` | **Coordinated Environments:** `aurora-observatory`, `coral-reef-aquarium`, `archibiotic-meadow`, `ceramic-aqua-living`, `four-color-solstice`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light
- **Core Semantic Palette:** #DDF4FF sky base, #0A4F7D deep ocean, #00A8E8 vibrant cyan, #1BC47D eco-emerald, #F7FCFF luminous glass surface, #082B44 high-contrast deep ocean ink
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Smooth 8px–14px rounded Aero window frames, 1px crisp white inner specular rim inside translucent outer glass border, curved two-stage 50%-split glossy pill/gel buttons, wet-floor reflection bars.

## 3. Materials & Surface Physics
Physically convincing refractive glass (IOR 1.333), liquid water droplets, ceramic white porcelain, sunlit foliage & clear sky depth, crisp specular top-half sheen.

## 4. Lighting Model
High-key daylight sky illumination with additive RGB cyan/emerald bounce light, crisp crescent window-sky reflections, soft aquatic caustics.

## 5. Typography System
Default: Plus Jakarta Sans / Inter (clean humanist sans echoing Frutiger/Segoe UI without infringing proprietary Microsoft Segoe UI or Linotype Frutiger binaries). Accessible override: Atkinson Hyperlegible.

## 6. Iconography & Badges
Glossy skeuomorphic aqua/glass 3D-shaded icons with subtle internal highlight arcs and soft drop shadows.

## 7. 15-Layer Stage & Ornamentation Grammar
Aurora sky ribbons & sunlit eco-meadow backdrops (Layer 4), translucent floating refractive bubble clusters & dewdrops (Layer 13, safe-zone bounded), bokeh light flare overlay (Layer 5).
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Fluid buoyancy: 320ms–480ms cubic-bezier(0.22, 1, 0.36, 1) smooth gliding transitions, gentle 8s sinusoidal bubble float, liquid shimmer hover sweep.
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: luminous glass observatory portal; Profiles: clear-sky showcase card; Forums: translucent aqua glass tables with high-contrast readable inner backing; Messaging: crisp Wii/Vista glass chat window.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
NO flat modern matte glassmorphism without specular gloss, NO dark cyberpunk neon, NO naive rembg white-halo bubble cutouts, NO Windows/Apple/Nintendo logos.
