# Art-Direction Dossier — Sugar.exe (`sugar-exe`)

> **Status:** Provisional working name & art direction (`approved_for_production = false`).
> **Historical Era:** 2000–2008 | **Verified References:** `SE-01..SE-35` (see `docs/themes/research/sugar-exe.md`)
> **Provisional Asset Capacity:** `650` distinct original assets (not a quota or cap)
> **Default Environment:** `ichigo-exe` | **Coordinated Environments:** `ichigo-exe`, `lace-gingham-sozai`, `purikura-booth-2002`, `deco-den-pearl`

## 1. Visual Polarity & Palette Architecture
- **Polarity:** light
- **Core Semantic Palette:** #FFF3F8 strawberry milk ground, #FFFFFF scalloped card, #FF8EC2 candy pink chrome, #FFD8EB soft blush, #C7A6FF pastel lavender, #591036 deep berry high-contrast ink (WCAG AAA!)
- **WCAG 2.2 AA Guarantee:** All body text `>= 4.5:1`, UI components & large display text `>= 3:1`, focus rings `>= 3:1` unobstructed (WCAG 2.4.11).

## 2. Structural Geometry & Component Framing
Playful .exe mini-window titlebars with pixel minimize/heart/close icons, scalloped eyelet-lace borders, 2px crisp berry-plum outlines, beveled pastel jelly buttons, 150×20 blinkie & 88×31 sozai trays.

## 3. Materials & Surface Physics
Pastel gingham fabric, scalloped cotton lace, faceted rhinestones & cabochon pearls, glossy pink chrome hearts, cel-shaded kawaii sticker paper.

## 4. Lighting Model
High-key purikura bihaku studio illumination — bright, airy, zero muddy gray shadows, crisp white 4-point star sparkles.

## 5. Typography System
Default: M PLUS Rounded 1c / Nunito (friendly rounded Maru-moji spirit) + Silkscreen for crisp pixel badges. Accessible override: Atkinson Hyperlegible.

## 6. Iconography & Badges
20×20 pixel deco-mail (decome) animated icons, chrome hearts, ribbons, stars, miniature clamshell phones, original candy/stationery icons.

## 7. 15-Layer Stage & Ornamentation Grammar
Original Project Space mascots Mochimimi (cream lop-eared bunny/kitten) & Puru (fluffy pastel bunny) leaning over panel edges, dangling pearl/bead strap charms, glitter sparkle dividers, fixed bottom-right mini mascot sticker (non-obstructing).
- All decorative layers (`Layer 1–8`, `Layer 13`) strictly enforce `pointer-events: none`, safe-zone clearances around interactive controls, and clean collapse/reflow at `320px` CSS viewport width.

## 8. Motion & Optional Sound Identity
Playful stepped kawaii charm: 4-frame blinking & ear-twitch sprite sheets (steps(4)), gentle pendulum charm sway, subtle sparkle twinkle (<= 2.5 Hz; static under reduced motion).
- Flash rate strictly `<= 3 Hz` (WCAG 2.3.1). Under `prefers-reduced-motion: reduce` or user `reducedMotionMode`, all ambient animations freeze cleanly to resting frames.
- Optional sound cues strictly **disabled by default** (`soundEffectsEnabled: false`).

## 9. Department-Specific Composition Rules
Homepage: cheerful Japanese sozai-ya portal; Profiles: decorated purikura/kiriban showcase with leaning Mochimimi mascot; Forums: lace-framed pastel boards; Messaging: keitai deco-mail inbox & cute IM window.

## 10. Explicit Aesthetic Exclusions (Mandatory Rejection Criteria)
STRICTLY ZERO Sanrio (Hello Kitty/My Melody/Cinnamoroll), San-X, Narumiya, or other protected character IP; NO Unicode emoji substitutes; NO primitive MS Paint clipart; NO unreadable pale-pink-on-white text.
