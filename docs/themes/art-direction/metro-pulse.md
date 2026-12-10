# Art-Direction Dossier — Metro Pulse (`metro-pulse`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 2004–2012 | **Verified References:** `MP-01..MP-35` (see `docs/themes/research/metro-pulse.md`)
> **Provisional Asset Capacity:** `600` distinct original assets (not a quota or cap)
> **Default Environment:** `nocturne-flourish-damask` | **Coordinated Environments:** `nocturne-flourish-damask`, `pulse-oscilloscope`, `urban-halftone-rooftop`, `kinetic-concentric-blades`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** dark
- **Core Semantic Palette:** #070B09 obsidian ground, #0E1713 matte forest-slate card, #136F46 mid-emerald, #2DFF7F electric lime-green, #00E5B0 aqua pulse, #FFFFFF stark graphic white, #E8F5EE readable body ink
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Crisp angular graphic cards with 2px emerald accent rules, asymmetric vectorflourish botanical tendrils erupting outside panel bounds (overflow-x: clip), diagonal blade header dividers, concentric target rings.

## 3. Materials & Surface Physics
Flat crisp high-contrast 2D graphic ink, screenprint halftone dot gradients, subtle matte paper/damask backing, razor-sharp silhouette cutouts.

## 4. Lighting Model
High-contrast graphic spotlighting: stark white negative space and luminous lime/emerald accents popping against deep obsidian.

## 5. Typography System
Default: Space Grotesk (bold condensed graphic display) + Inter / DM Sans (clean body). Accessible override: Atkinson Hyperlegible / Lexend.

## 6. Iconography & Badges
Bold high-contrast graphic vector icons paired with mini equalizer bars, starbursts, and stylized silhouette emblems.

## 7. 15-Layer Stage & Ornamentation Grammar
Intricate curling botanical vector vines wrapping panel corners (Layer 8/13), 45° radial halftone fans, green-on-black oscilloscope audio waveform dividers (Layer 10), sweeping multi-strand ribbons (Layer 7).
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Directional kinetic vector unfolding: 300ms–420ms stroke-dashoffset vine reveals, crisp horizontal blade slides, rhythmic oscilloscope pulse dividers (paused offscreen/reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: nocturnal music-and-design Vectorflourish stage; Profiles: framed showcase wrapped by curling corner vines; Forums: razor-sharp dark-emerald graphic boards; Messaging: soundstage IM with waveform status strip.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
STRICTLY NOT Windows 8 flat Live Tiles, NOT recoloured Frutiger Aero bubbles, NOT primitive clipart circles/stars, NOT Matrix falling green characters.
