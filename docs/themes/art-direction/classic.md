# Art-Direction Dossier — Project Space Classic (`classic`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 1995–2007 | **Verified References:** `CL-01..CL-35` (see `docs/themes/research/classic.md`)
> **Provisional Asset Capacity:** `200` distinct original assets (not a quota or cap)
> **Default Environment:** `portal-daylight` | **Coordinated Environments:** `portal-daylight`, `steel-forum`, `homestead-desk`, `luna-afternoon`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light
- **Core Semantic Palette:** #FFFFFF page, #E9EDF3 muted, #2F5AA0 nav, #1C3D75 nav-dark, #1E3A6E header, #003399 link, #8FA1BA border, #111111 text, #FFDF9E–#F5B95B orange accent
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Sharp 0px–2px rectangular frames, 1px solid steel borders, 2px upper-left 45° Win32 DrawEdge outset/inset bevels on buttons and table headers, compact early-2000s portal density.

## 3. Materials & Surface Physics
Opaque matte paper panels, flat metallic header gradients (#E8EFF9 → #CEDCF0), zero backdrop-filter blur, zero glassmorphism.

## 4. Lighting Model
Strict fixed upper-left 45° light source (1px white top/left highlight, 1px dark steel bottom/right shadow).

## 5. Typography System
Default: Courier New (body & headings, preserving approved Project Space Classic visual regression baseline). Accessible alternatives: Atkinson Hyperlegible, Lexend, Verdana.

## 6. Iconography & Badges
16×16 and 24×24 crisp pixel-shaded retro web icons (1-bit alpha, pixelated rendering), classic 88×31 web badges, folder/envelope/star sprites.

## 7. 15-Layer Stage & Ornamentation Grammar
Minimal disciplined framing: subtle 4px dot background pattern, horizontal hairline dividers, optional 88×31 footer badge strip. Zero heavy floating foreground props.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Crisp instant / 100ms–140ms tactile button press shift (1px down-right), subtle 2-frame pixel hover indicator; zero bouncy springs or glassy blurs.
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: 2-column classic social portal; Profiles: framed modules respecting Profile Studio sandbox; Forums: phpBB2 subSilver tabular density; Messaging: classic desktop mail + retro IM window chrome.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
No modern SaaS pill cards, no glassmorphism, no Tailwind slate gradients, no neon cyberpunk glow, no rounded-2xl floating shadows, no embedded proprietary Microsoft TTFs.
