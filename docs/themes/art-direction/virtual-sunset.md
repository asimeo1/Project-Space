# Art-Direction Dossier — Virtual Sunset (`virtual-sunset`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 2010–2015 (ref. 1979–1997) | **Verified References:** `VS-01..VS-35` (see `docs/themes/research/virtual-sunset.md`)
> **Provisional Asset Capacity:** `400` distinct original assets (not a quota or cap)
> **Default Environment:** `pacific-poolside` | **Coordinated Environments:** `pacific-poolside`, `atrium-plaza-1988`, `bryce-horizon`, `desktop-95-pastel`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light/pastel
- **Core Semantic Palette:** #EAF6FC serene sky, #5EA8DC Nagai cerulean, #FF9E8A sunset coral, #B6A6E9 dusk lavender, #C0C0C0 Win95 bevel chrome, #1B2A4A high-contrast deep twilight navy ink
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Classic Win95 / Mac System 7 2px beveled dialog frames enclosing calm pastel sky & perspective-grid vistas, terrazzo tile strips, generous spaced display titles via CSS letter-spacing.

## 3. Materials & Surface Physics
Flat Nagai gouache skies, smooth Roman Carrara marble (Met CC0 Apollo busts), Bryce chrome spheres, terrazzo mall stone, matte `#C0C0C0` desktop chrome.

## 4. Lighting Model
Calm late-afternoon Pacific twilight with soft coral-lavender horizon wash and clean sunlit pool reflections.

## 5. Typography System
Default: Space Grotesk (tracked via CSS letter-spacing on real ASCII text — NEVER broken Unicode fullwidth glyphs!) + Work Sans / IBM Plex Mono.

## 6. Iconography & Badges
1995 desktop pixel icons paired with palm/sun/bust/shell pastel emblems.

## 7. 15-Layer Stage & Ornamentation Grammar
Receding checkerboard water horizon, verified Met Open Access CC0 Roman marble Apollo bust (`03.12.10b`), palm-frond corner silhouettes, subtle optional VHS scanlines.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Calm dreamy drift: slow 40s horizon shimmer, crisp Win95 window open snaps (static under reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: serene pastel plaza & Bryce horizon; Profiles: Win95-framed gallery; Forums: crisp retro-pastel boards; Messaging: nostalgic 1995 mail/chat windows.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
STRICTLY NO dark-black neon Outrun/Synthwave sports cars or sliced laser suns, NO raw Unicode fullwidth text breaking screen readers, NO aggressive VHS glitch soup.
