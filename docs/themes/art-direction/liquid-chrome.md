# Art-Direction Dossier — Liquid Chrome (`liquid-chrome`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1998–2004 | **Verified References:** `LC-01..LC-35` (see `docs/themes/research/liquid-chrome.md`)
> **Provisional Asset Capacity:** `450` distinct original assets (not a quota or cap)
> **Default Environment:** `mercury-void` | **Coordinated Environments:** `mercury-void`, `chrome-caramel`, `titanium-lab`, `smoked-quicksilver`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** dark (plus light titanium-lab)
- **Core Semantic Palette:** #0A0C0F mirror obsidian, #151A20 deep pewter card, #E8EDF2 liquid mercury, #D9A973 chrome caramel bronze, #8C99A8 liquid silver, #F0F4F8 crisp text
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Organic sculptural Sweep-NURBS metallic headers paired with razor-thin 1px architectural silver framing and sculpted KPT bevel tabs.

## 3. Materials & Surface Physics
Raytraced mirror mercury (roughness 0.04), burnished chrome caramel bronze-gold, cast liquid aluminum, refracting dark crystal.

## 4. Lighting Model
Split-horizon studio softbox reflections with crisp high-contrast metallic specular bands (zero soft neon glow).

## 5. Typography System
Default: Syne (sculptural avant-garde display) + IBM Plex Mono / Inter (technical studio body).

## 6. Iconography & Badges
Cast-mercury minimal 3D-shaded icons and crisp silver vector emblems.

## 7. 15-Layer Stage & Ornamentation Grammar
Sculptural twisted mercury/caramel Sweep-NURBS header pieces (Layer 7), faceted crystal corner shards (Layer 13), monochrome horizon reflection strips.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Fluid metallic sheen: smooth 350ms diagonal specular glint sweep on load/hover, calm sculptural easing.
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: Depthcore/Metalheart studio showcase; Profiles: gallery dossier; Forums: refined dark-pewter editorial tables; Messaging: sleek brushed-metal studio console.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
STRICTLY NO Cyberwave blue HUD wireframes/scanlines, NO 2020s rainbow iridescent oil-slick Lisa Frank chrome (per Evan Collins / LC-03).
