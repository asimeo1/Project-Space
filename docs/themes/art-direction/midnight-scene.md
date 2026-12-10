# Art-Direction Dossier — Midnight Scene (`midnight-scene`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 2003–2009 | **Verified References:** `MS-01..MS-35` (see `docs/themes/research/midnight-scene.md`)
> **Provisional Asset Capacity:** `450` distinct original assets (not a quota or cap)
> **Default Environment:** `crimson-velvet` | **Coordinated Environments:** `crimson-velvet`, `xerox-basement`, `neon-checkerboard`, `nocturne-cult`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** dark
- **Core Semantic Palette:** #0B090C pitch void, #161117 velvet panel, #8B1720 MySpace oxblood crimson, #D62839 bright crimson accent, #E8E0E4 crisp pale parchment ink
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Sharp rigid 0px–1px borders, silver rivet corner pins, torn xerox deckle edges (Xerox Basement), checkerboard header strips (Neon Checkerboard), bold band-flyer block headers.

## 3. Materials & Surface Physics
Crushed matte velvet damask, photocopied halftone newsprint, masking tape, hammered pewter chains & safety pins.

## 4. Lighting Model
Dramatic underground gig-venue contrast — deep charcoal shadows with crisp crimson, parchment, or electric scene-pink accents.

## 5. Typography System
Default: Archivo Black / Space Grotesk (bold gig-poster display) + Work Sans / IBM Plex Mono (clean readable body).

## 6. Iconography & Badges
Doodle stars, safety pins, vinyl/cassette icons, torn-ticket badges, crisp dark-scene silhouettes.

## 7. 15-Layer Stage & Ornamentation Grammar
Subtle oxblood damask background tiles, torn paper & masking tape frames, safety-pin corner clips, checkerboard header trims.
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Sharp tactile zine energy: crisp 120ms snap hover states, 1-frame xerox inversion flash on active press (disabled under reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: 2005 MySpace music-scene portal; Profiles: band/zine layout frame; Forums: underground message board; Messaging: midnight bulletin/IM client.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
NO modern e-girl TikTok neon gradients, NO generic Halloween clipart pumpkins/bats, NO low-contrast dark-red-on-black body text.
