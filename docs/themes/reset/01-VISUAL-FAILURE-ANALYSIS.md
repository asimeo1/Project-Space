# Phase 9.5 Art-Direction Reset — Candid Analysis of Current Visual Failures

**Status:** Owner Visual Review — REJECTED (`phase-9.5-global-themes` baseline commit `7bd70280e495f9f70ba946fb9faacfc28e410437`).
**Scope:** Honest post-mortem of the rendered application screenshots for all five feasibility themes (`classic`, `cyberwave`, `aero-paradise`, `metro-pulse`, `sugar-exe`) prior to establishing a new historical art direction.

---

## 1. Root Structural Failure: "Modern Website With Retro Skins"

The rejected implementation committed a foundational methodological error: it started from the existing modern React/Next.js DOM skeleton (`apps/web/src/app/globals.css`, `PublicShell.tsx`, `page.tsx`, `settings/appearance/page.tsx`, `ThemedPrimitives.tsx`) and tried to turn it into five different historical eras by swapping CSS custom properties (`--ps-panel-bg`, `--ps-panel-radius`, `--ps-btn-radius`, font variables) and pinning a handful of isolated images into fixed viewport margins (`ThemeStage.tsx`).

The result was unmistakable in the live screenshots: **every single theme still looked like the exact same contemporary web app wearing a different color palette and wallpaper.**

### Systemic Modern UI Conventions That Broke Historical Illusion
1. **Identical section geometry across all five themes:** The homepage, header bar, supporter card grid, sign-in panel, welcome box, and settings page used the exact same flex/grid spacing, generous modern whitespace, identical panel proportions, and uniform box padding in every era.
2. **Modern rounded cards & uniform border radii:** Rounded cards (`border-radius: 10px–16px`), soft elevation shadows, and uniform rounded inputs made Aero Paradise, Sugar.exe, and `/settings/appearance` look like contemporary SaaS dashboards rather than 2001–2008 software or personal web portals.
3. **Modern pill badges & capsule buttons:** `.ps-pill`, `.ps-pill-accent`, rounded-pill CTA buttons (`border-radius: 999px` / `14px`), and modern pill tab bars (`Controls & Menus | Loading / Empty / Error | State-Truthful Celebrations`) immediately signal 2020s UI libraries (Tailwind / Radix / Material) — never 1999–2007 web design.
4. **Contemporary settings card grid:** `/settings/appearance` presented the 12 themes as a clean 4-column SaaS pricing-card grid with tag pills (`light`, `Free`, `Feasibility Slice`), clean modern dropdowns, and developer-facing demonstration tabs.
5. **Recolored flat navigation bar:** The 14-item navigation bar remained the exact same single flat CSS strip with text links in every theme — no graphical beveled buttons, no segmented mechanical switches, no Aqua glass nav pills with specular reflections, no pixel-tabbed directories, and no Japanese kirakira image buttons.
6. **Margin-only disconnected ornamentation (`ThemeStage.tsx`):** Because ornaments were restricted exclusively to `ornament_margin_left`, `ornament_margin_right`, and `ornament_mascot_corner`, decorative elements floated in empty side gutters completely detached from headers, section title bars, frames, dividers, and panels.
7. **Simplistic SVG & programmatic stand-ins:** Primitive geometric SVG outlines (Cyberwave side brackets, Aero leaf & circular bubbles, Metro 2-vine margins) and basic 4-frame Pillow loops (spinning cyan circle, pulsing circle orb, 5 equalizer bars, rotating pink 4-point star) read as crude placeholder graphics, not period artwork.
8. **Insufficient historical iconography:** The UI relied on tiny monochrome modern line icons (`RetroIcon`) instead of authentic 16×16 crisp pixel icons (Classic), micro-machined metallic LED/tech glyphs (Cyberwave), glossy skeuomorphic Vista/Aqua raster icons (Aero), bold black/green vector emblems (Metro), and animated pixel hearts/ribbons/sozai mini-icons (Sugar.exe).
9. **Research-to-Visual Gap:** Of the 420 entries in `docs/themes/references/REFERENCE_CATALOGUE_420.json`, `382` were `search_index_verified` text metadata, `2` were `search_index_verified_fetch_limited`, and `36` were `directly_fetched` HTML text — **zero (`0`) were directly visually inspected original historical screenshots** before designing the rejected UI.
10. **Developer & engineering language on public pages:** Visible public interfaces displayed `Phase 2`, `Phase 3`, `Phase 4`, `Phase 5`, `Phase 6`, `Phase 9`, `Phase 10`, `Feasibility Slice`, `12 Provisional Working Names`, `zero-FOUC SSR enabled`, `Layer 13`, `Layer 14 of the 15-layer theme engine`, `settlementState === "verified_authoritative"`, and `Test Unverified HTTP 200 (Must Suppress)`.

---

## 2. Per-Theme Visual Rejection Breakdown

### 2.1 Project Space Classic (`classic`) — Rejected
- **Observed failure:** Rendered in `Courier New` monospace across headings, nav, body copy, and forms, turning Classic into a minimalist modern retro-monospace site rather than an authentic ~2003–2006 MySpace/Friendster/Yahoo/MSN social portal.
- **Missing period essentials:**
  - No original graphical Project Space wordmark/logo (plain white HTML text on a dark blue gradient strip).
  - No authentic Verdana / Tahoma / Arial typographic hierarchy (Courier New should remain a user-selectable font option, NOT the primary Classic UI voice).
  - Modern rounded CTA buttons with modern line icons (`Browse Members`, `Search Directory`, `Read Safety Charter`) instead of bevelled rectangular 3D Windows-classic/early-web buttons or compact rectangular tab strips.
  - Missing classic inset (`border-style: inset` / `#7f9db9` & `#808080/#ffffff` double-bevel) inputs, classic visited-link contrast (`#003399` / `#660099`), compact blue/orange bar headers (`#6699cc` / `#ffcc99` table-style headers), authentic 16×16 pixel icons, original 88×31 web badges, horizontal bevel dividers, and dense early-2000s portal information density.

### 2.2 Cyberwave 2000 (`cyberwave`) — Rejected
- **Observed failure:** Looked like a modern dark-mode developer/gaming dashboard with dark navy rectangular boxes, cyan accents, two thin flat SVG outline brackets floating in empty side margins, and a simplistic cyan circle spinning in the bottom-right corner.
- **Missing period essentials:**
  - No 1998–2004 Flash / 2Advanced / Y2K industrial architectural framing (no brushed silver-blue titanium bezels, bolted mechanical corners, diagonal 45-degree chamfered steel seams, recessed LCD readouts, or layered translucent glass-over-metal sub-windows).
  - Navigation remained plain white text links on a dark bar instead of segmented mechanical switches, micro-pixel labels (`01 // HOME`, `02 // BROWSE`), LED status pips, and image-based metallic bevelled buttons.
  - Header artwork sat passively behind plain text instead of integrating into an engineered architectural command frame with a bespoke metallic Cyberwave wordmark and chrome focal geometry.

### 2.3 Aero Paradise (`aero-paradise`) — Rejected
- **Observed failure:** Rendered as flat white rounded cards floating on a bright teal water wallpaper, flanked by a flat vector green leaf SVG, flat circular SVG bubbles, and a crude flat blue circle animation in the corner.
- **Missing period essentials:**
  - Zero realistic Windows Vista / 7 Aero or Frutiger Aero glass construction (no translucent frosted glass window borders with double specular edge highlights, dark outer hairlines + inner white glass bevels, title-bar diagonal glass sheen, or realistic depth drop shadows).
  - Primitive SVG shapes (`aero-glass-leaf-left.svg`, `aero-glass-bubbles-right.svg`) cannot imitate photorealistic water droplets, refractive glass orbs, lush dewy foliage, or aquatic reflections.
  - Buttons looked like flat modern blue pill buttons rather than layered Aqua/Aero gel buttons with upper half-height specular gloss sweeps, inner bottom caustics, and skeuomorphic glossy raster icons.
  - Natural foliage, droplets, and water elements floated in outer margins instead of organically overlapping header edges, wrapping panel corners, and integrating into window framing.

### 2.4 Metro Pulse (`metro-pulse`) — Rejected
- **Observed failure:** Rendered as plain dark-green rectangular boxes over a grey-green repeating tile with two disconnected side vines containing off-palette magenta, cyan, and yellow accents, plus a crude 5-bar multicolored equalizer in the corner.
- **Missing period essentials:**
  - Violated the requested **black, dark green, and light green** visual identity by introducing unmotivated magenta, cyan, and yellow colors across the header, vines, and equalizer.
  - Vines sat isolated in side margins instead of forming dense, sweeping, interconnected Vectorflourish / Frutiger Metro compositions (curling botanical flourishes, halftone dot bursts, intersecting concentric circles, directional chevron arrows, sound-wave ribbons, diagonal urban silhouettes) flowing seamlessly behind and around headers, section bars, and panel corners.
  - Section headers and buttons were plain flat green rectangles rather than bold mid-2000s graphic editorial headers with diagonal cuts, halftone fades, and crisp vector framing.

### 2.5 Sugar.exe (`sugar-exe`) — Rejected
- **Observed failure:** Looked like a contemporary rounded pink SaaS app on pink gingham wallpaper, with a basic 4-point pink star spinning in the top-right and two isolated mascot characters floating far out in the margins (disconnected from any panel or chrome), plus initially broken white-on-pale-pink header contrast.
- **Missing period essentials:**
  - Lacked authentic 2000–2005 Japanese kirakira / sozai-ya / purikura / keitai deco-den craftsmanship: no scalloped or eyelet lace graphical borders, no beaded pearl chains or rhinestone edge strips, no pixel-art hearts/bows/ribbons, no decorative image title bars, no image-based kawaii navigation buttons, no miniature twinkling pixel glitter sprites, and no cute framed popup windows.
  - Even though the original non-Sanrio mascots (**Mochimimi** pastel kitten and **Puru** lop-eared bunny) had promising character appeal and clean alpha extraction, they floated detached in empty side gutters instead of visually peeking over panel tops, leaning against section frames, or dangling as authentic beaded phone-strap charms from header/panel corners.
  - The right-margin animated asset was a primitive rotating geometric 4-point diamond rather than authentic multi-frame pixel kirakira glitter/rhinestone sparkles.

---

## 3. Core Takeaways Governing the Reset

1. **Design-first, never CSS-skin-first:** Complete, period-authentic homepage and component designs must be visually inspected and approved by the owner **before** a single live UI component is refactored or production asset batch is extracted.
2. **Direct visual reference grounding:** Historical UI decisions must be derived from directly inspected archived period screenshots, not text-only search summaries.
3. **Distinct per-theme component construction:** Each theme must define its own historical frame, button, navigation, input, table, dialog, scrollbar, icon, and divider construction (including nine-slice image frames, repeatable graphical edges, bevels, and pixel borders) over shared accessible semantic HTML.
4. **Integrated multi-anchor ornamentation:** Artwork must anchor to headers, panel corners, panel crests, dividers, and frame edges with reserved layout space and `pointer-events: none` — never exiled solely to viewport gutters.
5. **Zero developer jargon in public UX:** All `Phase N`, `SSR`, `FOUC`, `Feasibility Slice`, `Layer N`, and internal contract terminology must be purged from public/member pages and kept strictly in admin/dev diagnostics.
