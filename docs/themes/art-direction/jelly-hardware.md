# Art-Direction Dossier — Jelly Hardware (`jelly-hardware`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1997–2004 | **Verified References:** `JH-01..JH-35` (see `docs/themes/research/jelly-hardware.md`)
> **Provisional Asset Capacity:** `450` distinct original assets (not a quota or cap)
> **Default Environment:** `bondi-blue` | **Coordinated Environments:** `bondi-blue`, `atomic-purple`, `tangerine-clamshell`, `crystal-smoke`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light (Bondi/Tangerine) & dark (Atomic Purple/Crystal Smoke)
- **Core Semantic Palette:** #EBF7F8 Bondi frost, #008B9B Bondi sea-glass, #1A132B Atomic Purple shell, #9B6BFF violet glow, #FF7A1A Tangerine, #0C2E34 high-contrast ink
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Molded 3mm curved translucent polycarbonate shells, corner recessed injection-molded Philips screw bosses, horizontal iMac pinstripes, raised pill-shaped Aqua/hardware buttons, tiny power LED light pipes.

## 3. Materials & Surface Physics
Injection-molded translucent tinted polycarbonate (GE Plastics Lexan look), frosted internal diffusion shield, faint 45° emerald internal PCB traces (9% opacity), rubberized grip bumpers.

## 4. Lighting Model
Internal diffused subsurface plastic glow + crisp 3mm molded edge specular highlight + soft breathing sleep-LED indicator.

## 5. Typography System
Default: Plus Jakarta Sans / Inter (clean Apple Charcoal/Lucida-era industrial clarity) + IBM Plex Mono for molded chassis serial markings.

## 6. Iconography & Badges
Translucent candy-polycarbonate tactile hardware icons with recessed bevel housings.

## 7. 15-Layer Stage & Ornamentation Grammar
Corner molded screw bosses (Layer 9/13), faint internal PCB trace or pinstripe backplane (Layer 2/3), glowing power LED status light pipe.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Tactile industrial hardware physics: 180ms physical button depress spring, slow 0.25 Hz breathing power LED (static under reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: Bondi Blue industrial desktop showcase; Profiles: translucent hardware cartridge card; Forums: crisp pinstripe/PCB tables; Messaging: translucent handheld communicator.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
NO Frutiger Aero tropical fish/nature meadows, NO flat featureless glassmorphism, NO Apple/Nintendo/Sony/Xbox trademarks or logos.
