# Art-Direction Dossier — Cyberwave 2000 (`cyberwave`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1998–2004 | **Verified References:** `CW-01..CW-35` (see `docs/themes/research/cyberwave.md`)
> **Provisional Asset Capacity:** `500` distinct original assets (not a quota or cap)
> **Default Environment:** `expansions-slate` | **Coordinated Environments:** `expansions-slate`, `vectorheart-lab`, `prophecy-graphite`, `monogrid-silver`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** dark (plus light vectorheart-lab/monogrid-silver)
- **Core Semantic Palette:** #0E1621 deep slate ground, #162233 machined panel, #26384F gunmetal, #4B6584 titanium bevel, #B8C7D9 brushed silver, #5CC8F0 telemetry cyan, #E5A93C amber status, #E8F0F8 primary text
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
45° chamfered corner cuts (clip-path polygons), interlocking modular conduit frames, crisp 1px technical hairlines, asymmetric recessed console headers, coordinate registration ticks.

## 3. Materials & Surface Physics
Brushed anisotropic titanium, matte architectural slate, smoked dark acrylic viewports, micro-perforated vent grilles, crisp specular chrome edges.

## 4. Lighting Model
Cool steel-blue architectural rim lighting from top-left, crisp 1px metallic edge highlights, restrained pinpoint micro-LED status pips (never soft neon bloom).

## 5. Typography System
Default: Chakra Petch / Space Grotesk (headings) + IBM Plex Mono / Inter (body & telemetry metadata). Accessible override: Atkinson Hyperlegible / Lexend.

## 6. Iconography & Badges
Precision geometric schematics, technical target reticles, crisp 1px vector-mechanical glyph icons, numbered module indices (01//NAV, 02//FEED).

## 7. 15-Layer Stage & Ornamentation Grammar
Machined orbital header assembly (Layer 7), corner coordinate brackets (Layer 9/13), faint desaturated storm-cloud & wireframe schematic backdrop (Layer 4/5), micro-grid overlay (Layer 2).
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Mechanical precision: 160ms–220ms linear/cubic-bezier(0.2, 0.9, 0.3, 1) iris shutter reveals, crisp stepped telemetry lock-in, slow 24s atmospheric cloud drift (paused offscreen/reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: 2Advanced orbital command portal; Profiles: modular dossier readout; Forums: structured technical logbook; Messaging: encrypted console relay & crisp IM terminal.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
STRICTLY NO 2020s pink/magenta cyberpunk neon, NO synthwave grid sunsets, NO glowing Tron honeycombs, NO blurred modern dark-mode SaaS glassmorphism.
