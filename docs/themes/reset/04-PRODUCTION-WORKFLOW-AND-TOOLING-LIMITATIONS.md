# Phase 9.5 Art-Direction Reset — Revised Design-First Production Workflow, Concept Index & Candid Creative Tooling Limitations

**Branch:** `phase-9.5-global-themes`  
**Recoverable Engineering Baseline Commit:** `7bd70280e495f9f70ba946fb9faacfc28e410437`  
**Status:** **STOPPED AT SECTION 16 MANDATORY OWNER VISUAL APPROVAL GATE** — zero live website UI files, CSS, database schemas, or APIs have been modified during this reset.

---

## 1. Revised Design-First Production Workflow (Replacing the Failed Code-First Loop)

The rejected Phase 9.5 visual slice failed because we built CSS tokens, React wrappers, and disconnected margin graphics *first* and only looked at full-page screenshots *last*. Every future theme in Phase 9.5 (both the 5 feasibility themes and any subsequent waves) MUST follow this strict **8-stage Design-First Production Workflow**:

### Stage 1 — Direct Visual Historical Study (Mandatory Visual Inspection)
- Collect real, directly viewable screenshots from primary historical archives (Web Design Museum, Wayback Machine snapshots, Wikimedia Commons CC/PD OS & portal screenshots, Sozai Museum, verified Are.na period galleries).
- **Zero-substitution rule:** Text-only index records (`search_index_verified`) NEVER count as visual inspection. Every visual reference used to derive component proportions, density, iconography, or palette MUST be downloaded into `$THEME_MASTER_VAULT_DIR/references/` and visually inspected pixel-by-pixel.
- Complete the 28-element historical interface deconstruction before writing a single line of CSS or prompting a single concept.

### Stage 2 — Full-Page & Component-Sheet Visual Concept Design
- Design **complete desktop (16:9) full-page homepage compositions** AND **graphical component + ornamentation specification sheets** for each theme before building live UI components.
- Every concept MUST demonstrate:
  - True historical layout grammar (NOT a shared modern SaaS skeleton).
  - Bespoke graphical wordmark, period-authentic navigation bar, distinct panel frame construction, form controls, scrollbars, popups, icon family, dividers, and badges.
  - Multi-anchor integrated ornamentation (artwork interacting physically with headers, panel corners, title bars, and section dividers — never marooned in empty outer margins).
  - Clean member-facing copy (ZERO engineering jargon, ZERO `Phase N` strings, ZERO placeholder debug banners).
- Store all concept plates outside Git under `$THEME_MASTER_VAULT_DIR/concepts/` and label every image explicitly as **`DESIGN CONCEPT — NOT IMPLEMENTED WEBSITE SCREENSHOT`**.

### Stage 3 — Mandatory Owner Visual Approval Gate (Current Stop Point)
- Present all historical reconstruction findings, component/ornament specs, and full concept plates to the owner.
- **Hard stop:** Do NOT extract production slices, rewrite live React/CSS components, or generate bulk theme assets until the owner explicitly approves (or directs revisions to) the visual direction.

### Stage 4 — Production Asset Authoring & Slicing from Approved Concepts
- Only *after* owner concept approval, author production-ready transparent assets derived strictly from the approved compositions using the appropriate specialized craft pipeline per theme:
  - **Classic:** Crisp 1px-snapped `16×16` pixel icon sprite sheet (RGBA PNG/WebP, nearest-neighbor scaled), beveled graphical wordmark PNG/WebP, original `88×31` pixel web badges, classic pure-CSS 3D bevels (`border-style: outset/inset`).
  - **Cyberwave 2000:** 9-slice bolted brushed-steel frame PNG/WebP (`border-image-slice`), chamfered mechanical nav button state sprites (Normal/Hover/Pressed), bolted corner clasps, steel girder divider, 3D refractive ice-blue turbine header bridge, technical icon sheet.
  - **Aero Paradise:** 9-slice Windows Vista Aero translucent glass frame PNG/WebP (true alpha transparency + diagonal reflection sheen + double specular hairlines), layered glossy Aqua/Vista gel button slices, photorealistic RGBA cutout dewy leaves, crystal water droplets & glass orbs for `header_integrated` / `panel_top_left` / `panel_bottom_corner` anchors, high-craft `24×24` / `32×32` skeuomorphic raster icons.
  - **Metro Pulse:** Crisp vector-authored / ultra-sharp high-DPI RGBA cutouts strictly locked to **jet black (`#050806`), dark green (`#0d3b1c`/`#17632e`), bright light green (`#66ee2a`/`#88ff4d`), and white** — curling botanical Vectorflourish corner wraps, halftone dot fades, concentric circle bursts, directional arrow dividers, urban skyline silhouettes, angular diagonal title banners, and bold black-and-green vector silhouette icons.
  - **Sugar.exe:** True-alpha 9-slice scalloped white eyelet-lace frame PNG/WebP, gingham+lace tiled wallpaper, glossy pastel wordmark, scalloped lace nav button sprites, `16×16` pixel-art icon sprite sheet, pixel-heart & pearl-chain repeat dividers, twinkling kirakira animated WebP/APNG micro-glitter (`prefers-reduced-motion` static fallback), original `88×31` cute pixel banners, and clean-alpha cutout sprites of **Mochimimi** (peeking paws over `panel_top_right` / `panel_crest_overflow`) and **Puru** (dangling `hanging_charm` from `panel_top_left`).

### Stage 5 — Packaging, SHA-256 Pinning & Theme Manifest Registration
- Optimize assets through the existing verified pipeline (`scripts/theme-pipeline/`): WebP/PNG/AVIF encoding, strict byte-budget verification, real alpha-channel verification, SHA-256 integrity hashing, and `ThemeManifest` registration in `packages/themes/`.
- Store all high-resolution lossless masters, source files, and alpha-cutout PSD/XCF/SVG/BLEND archives in `$THEME_MASTER_VAULT_DIR` (outside Git).

### Stage 6 — Semantic Component Refactor & Public Copy Cleanup
- Refactor the presentation layer *only* (`packages/themes/src/styles/themes.css`, `apps/web/src/components/PublicShell.tsx`, `ThemedPrimitives.tsx`, `ThemeStage.tsx` → 11-anchor `ThemeOrnamentLayer`) while keeping all verified DB/API/RBAC/SSR/session/celebration contracts untouched (per `docs/themes/reset/05-ENGINEERING-VS-VISUAL-MAP.md`).
- Execute every line-by-line public copy cleanup item from `05-ENGINEERING-VS-VISUAL-MAP.md` (zero developer jargon, move preview/debug/celebration test harnesses to `/admin/themes`).

### Stage 7 — Side-by-Side Live Browser Visual Fidelity Diff
- Capture real Playwright screenshots of the live rendered Next.js site at `1440×900`, `1280×720`, `768×1024`, and `390×844` across all 5 themes on `/`, `/settings/appearance`, `/u/[username]`, and `/leaderboards`.
- Visually inspect every rendered screenshot side-by-side against its approved Stage 2 concept plate using `Read`:
  - Reject automatically if any panel defaults back to a generic rounded SaaS card, if ornaments detach from frames, if contrast drops below WCAG 2.2 AA, if text wraps/clips behind ornaments, or if Metro Pulse introduces a single off-palette pixel.

### Stage 8 — Full Verification Gate & CI Sign-Off
- Run all Phase 1–9 + Phase 9.5 DB, API, Worker, Web, Accessibility, Reduced-Motion, Performance, and Browser E2E test suites before requesting final merge sign-off.

---

## 2. Complete Index & Candid Visual Audit of Generated Concept Plates

All 10 concept plates are stored outside Git in `/Users/asimeonov/Documents/project-space-theme-master-vault/concepts/phase95-reset/` at `1280×720` (`16:9`).

> **CRITICAL LABEL:** Every single image listed below is a **`DESIGN CONCEPT — NOT IMPLEMENTED WEBSITE SCREENSHOT`**. No live website UI code was changed to produce them. Text inside AI-generated concept plates is illustrative only; real production UI text will be rendered as crisp accessible HTML/CSS typography.

| # | Vault Filename | Theme | Deliverable Type | Honest Visual Inspection Result | Minor Illustrative Artifacts Noted Candidly |
|---|---|---|---|---|---|
| 1 | `concept-01-classic-homepage.jpg` | **Classic** (~2004–2005) | Full Homepage Design Concept | **PASS** — Unmistakably reads as a genuine 2004–2005 MySpace/Friendster/phpBB2 portal: graphical beveled `Project Space` wordmark with orbit emblem, compact royal-blue nav bar with 16×16 pixel icons, Verdana/Tahoma hierarchy, peach-orange & blue table headers, deeply inset inputs, 3D beveled rectangular buttons, underlined blue links, dense 3-column portal grid, 88×31 badge footer. | (a) Bottom illustrative badges include third-party "phpBB2 / Firefox / IE 6.0" marks — production will use 100% original Project Space 88×31 pixel badges (as shown on sheet #6); (b) subtle 3px rounding on outer box corners — production CSS will enforce crisp `0px` square corners. |
| 2 | `concept-02-cyberwave-homepage.jpg` | **Cyberwave 2000** (~2001) | Full Homepage Design Concept | **PASS** — Authentic 2001 2Advanced/Derbauer industrial Flash chassis: brushed silver-blue titanium wings flanking a refractive 3D ice-blue turbine core, precision metallic `PROJECT SPACE` wordmark, riveted chamfered numbered nav rack (`01 HOME`..`08 LAYOUTS`) with glowing cyan LED pips, bolted 9-slice steel-blue frames, millimeter tick rulers, recessed LCD login inputs, cyan segmented LED meters, zero modern gaming-neon tropes. | Illustrative tagline under logo reads `"AUTHENTIC 2001 // Y2K..."` — production will display clean product/portal micro-copy only (e.g., `"MEMBER NETWORK // ONLINE"`). |
| 3 | `concept-03-aero-paradise-homepage.jpg` | **Aero Paradise** (~2006–2008) | Full Homepage Design Concept | **PASS** — Flagship 2007 Windows Vista Aero / Frutiger Aero portal: sunlit sky, crystal ocean horizon, photorealistic dewy emerald leaves & water droplets organically overlapping the translucent frosted-glass Aero header and bottom window edges, authentic Vista double-hairline glass window chrome with diagonal reflection streaks, glossy skeuomorphic raster icons, luminous Aqua/Vista gel buttons, crisp white readable content sheets. | Decorative desktop window minimize/maximize/close buttons on static panels will be replaced in production with pure translucent glass title headers (or non-interactive ornamental glass sheen) so users are not misled into thinking static portal cards are closable OS windows. |
| 4 | `concept-04-metro-pulse-homepage.jpg` | **Metro Pulse** (~2006–2009) | Full Homepage Design Concept | **PASS** — Strict palette discipline (**exclusively jet black, dark forest green, bright electric light green, and crisp white** — zero magenta/cyan/yellow!), sweeping interconnected Vectorflourish botanical curling vines wrapping over the wordmark and every section frame, halftone dot bursts, concentric circles, directional chevron arrows, sound-wave equalizers, diagonal 45° sliced nav bar, and black urban skyline silhouettes. | Minor concept-copy specialization ("music community") — production copy stays general Project Space social/creative portal copy while keeping the exact Vectorflourish visual system. |
| 5 | `concept-05-sugar-exe-homepage.jpg` | **Sugar.exe** (~2002–2005) | Full Homepage Design Concept (v2 — regenerated after v1 had empty boxes) | **PASS** — Richly populated authentic 2003 Japanese kirakira / sozai-ya portal: pastel strawberry-cream gingham & white eyelet lace backdrop, glossy pearl bubble `Project Space` wordmark with satin bows & draped pearl chains, scalloped lace image nav buttons with pixel icons, 9-slice scalloped eyelet-lace frames with dotted pink stitching, pixel-heart & pearl dividers, dark-plum readable copy, **Mochimimi** peeking cleanly beside Welcome text without obscuring copy, and **Puru** dangling as a beaded silver-heart phone charm off the left frame edge. Zero Sanrio IP. | v1 was rejected and regenerated because panels were empty; v2 passes all density, readability, and mascot-integration criteria. Footer badges will use authentic `88×31` pixel link banners in production. |
| 6 | `concept-06-classic-components.jpg` | **Classic** | Component & Ornamentation Sheet | **PASS** — Cleanly presents graphical blue nav strip with pixel icons, Gray/Blue 3D button state matrix (Normal/Hover/Pressed/Disabled), 0px square Blue & Orange panels, Classic Alert popup with beveled `[X]`, inset inputs, dropdown, checkboxes/radios, Win98/XP scrollbar, 16×16 multi-color pixel icon set, and 100% original 88×31 pixel badges (`PROJECT SPACE`, `CSS CUSTOM`, `PRO MEMBER`, `RETRO WEB`). | All labels crisp and accurately spelled. |
| 7 | `concept-07-cyberwave-components.jpg` | **Cyberwave 2000** | Component & Ornamentation Sheet | **PASS** — Cleanly presents segmented mechanical switch-rack nav, chamfered metallic button states (Normal / backlit ice-blue Hover / Pressed / Disabled), bolted 9-slice brushed-steel panel frame with millimeter ruler, industrial modal window, recessed dark LCD form controls + brushed-metal scrollbar + cyan LED progress bar, technical steel-and-cyan icon set, and integrated metallic ornaments (bolted corner bracket clasps, steel girder divider, 3D turbine centerpiece). | Two harmless AI illustrative label typos (`RECRESSED` instead of `RECESSED`; section numbered `7` twice instead of `6` and `7`). Visual geometry is 100% production-blueprint accurate. |
| 8 | `concept-08-aero-paradise-components.jpg` | **Aero Paradise** | Component & Ornamentation Sheet | **PASS** — Cleanly presents curved translucent cerulean glass nav bar, glossy Aqua/Vista gel button states (Normal / bright cyan Hover / Pressed / Disabled), Windows Vista Aero 9-slice frosted-glass window frame, translucent Aero popup dialog, glossy recessed form controls + Aqua scrollbar + glowing green Vista progress bar, glossy skeuomorphic raster icon set, and photorealistic dewy leaves & crystal water bubbles overlapping edges. | All labels crisp and accurately spelled. |
| 9 | `concept-09-metro-pulse-components.jpg` | **Metro Pulse** | Component & Ornamentation Sheet | **PASS** — Cleanly presents exact 4-color swatch lock (`#050806`, `#0d3b1c`/`#17632e`, `#66ee2a`/`#88ff4d`, `#ffffff`), angular 45°-sliced nav bar, sharp graphic button states, editorial 9-slice panel frame with diagonal halftone title banner & curling botanical Vectorflourish corner wraps, angular Metro popup dialog, sharp form controls + grooved green scrollbar + equalizer progress bar, bold black-and-green vector silhouette icons, and integrated Vectorflourish ornament kit. | One harmless AI label typo (`grooved scrollar`). Palette and geometry are 100% strict. |
| 10 | `concept-10-sugar-exe-components.jpg` | **Sugar.exe** | Component & Ornamentation Sheet (v2 — regenerated after v1 had garbled labels & sewing buttons) | **PASS** — Cleanly presents scalloped lace nav buttons with pixel icons, rectangular scalloped lace UI button states (`NORMAL`/`HOVER`/`PRESSED`/`DISABLED`), 9-slice scalloped eyelet-lace panel with gingham title bar, satin bows, **Mochimimi** peeking over the top edge & **Puru** dangling from the right corner, cute form controls (input, gingham select, pixel-heart progress bar, gingham scrollbar), crisp 16×16 pixel icons, draped pearl swags, twinkling pixel kirakira sparkles, and original 88×31 `PROJECT SPACE` / `SUGAR.EXE` banners. | v1 was rejected and regenerated. In v2, the `Notice` popup box was inadvertently labeled `FORM CONTROLS` above it while the middle `POPUP DIALOG` area shows decorative pink petal pieces — noted candidly as an illustrative concept-sheet artifact only. |

---

## 3. Candid Creative Tooling Limitations Report (Section 15, Deliverable 14)

To prevent repeating the failure of forcing primitive scripts or opaque generators to pretend to be production creative software, here is an exact, unvarnished audit of what the current environment **can** and **cannot** do:

### 3.1 What Current Environment Tools Can Do Well
- **Cursor `GenerateImage`:** Strong at full-composition art-direction concepts, moodboards, lighting/material exploration, character pose ideation, and opaque tiled/scenic backdrops (`1280×720` / `16:9` JPEG).
- **Node.js + `sharp` / Python `Pillow` / macOS `sips`:** Strong at deterministic resizing, WebP/PNG/AVIF encoding, SHA-256 manifest verification, sprite-sheet packing, 9-slice cropping *from clean RGBA masters*, and automated Playwright visual diffing.
- **Pure CSS / HTML Architecture:** Fully capable of rendering pixel-crisp `Classic` 3D bevels, exact `border-image` 9-slice rendering, custom scrollbars, `backdrop-filter` glass compositing, and 11-anchor `ThemeOrnamentLayer` layout once clean transparent RGBA/SVG assets exist.

### 3.2 Hard Tooling Limitations Blocking Bulk / Final Production Asset Extraction Today
1. **No native transparent alpha-channel generation:** `GenerateImage` outputs **opaque JPEG** files only. While simple solid-background cutouts (e.g., flat stickers) can sometimes be chroma-keyed via Python/Pillow, **translucent refractive glass** (Aero Paradise 9-slice window borders, clear water droplets, crystal soap bubbles with specular highlights + alpha refraction) and **fine scalloped eyelet lace** (Sugar.exe semi-transparent lace fringes + anti-aliased shadows) **cannot** be cleanly keyed from opaque JPEGs without ugly halo fringes or destroyed transparency.
2. **No editable vector output:** `GenerateImage` outputs raster pixels, not clean Bézier `.svg` paths. Metro Pulse's Vectorflourish botanical curling vines, halftone bursts, concentric circles, and crisp silhouette icons need true vector authoring (or ultra-clean high-DPI alpha renders) so edges stay razor-sharp on 2×/3× Retina displays at tiny file sizes.
3. **No pixel-grid-locked sprite editor:** `GenerateImage` produces painterly/anti-aliased approximations of pixel art rather than true `16×16` indexed-pixel sprites snapped to an exact integer pixel grid (needed for Classic and Sugar.exe `16×16` icon sheets and `88×31` badges).
4. **No bulk programmatic image-generation API:** `GenerateImage` is interactive per tool call, not a scripted batch asset pipeline for dozens of multi-state UI slices and icon sets.
5. **Missing local creative production software on this machine (confirmed during environment audit):**
   - `blender` — **Not installed** (needed for physically-based RGBA refractive Aero glass frames, water droplets, crystal bubbles, and Cyberwave 3D chrome turbine/bevelled metallic chassis renders).
   - `inkscape` — **Not installed** (needed for crisp editable Vectorflourish SVG paths, halftones, and silhouette icons for Metro Pulse).
   - `gimp` / `krita` / `imagemagick` — **Not installed** (needed for precision alpha masking, 9-slice seam painting, and layer-exact UI component slicing).
   - `aseprite` (or `libresprite`) — **Not installed** (needed for pixel-exact `16×16` icon sprites, `88×31` web badges, and crisp twinkling pixel kirakira APNG/WebP frames for Classic and Sugar.exe).
   - Local diffusion weights (SDXL / Flux / ComfyUI) — **Not installed**, and internal macOS disk has **`~33 GiB` free** (insufficient for multi-model local checkpoint libraries; external SSD recommended if local diffusion is ever adopted).
6. **Constraint respected:** Per owner instructions, **zero** system-wide creative applications were installed and **zero** paid services were purchased during this reset.

### 3.3 Recommended Production Tooling Path (Once Owner Approves Concepts)
After the owner approves the 5 theme concepts (or requests targeted visual adjustments), production asset slicing can proceed cleanly via one of three owner-chosen paths:
- **Path A (Recommended Hybrid Craft Pipeline — Zero Paid Subscriptions):** Owner installs free/open-source CLI-capable craft tools (`Inkscape`, `Blender`, `ImageMagick`, and `LibreSprite`/`GIMP`, optionally on external storage if space is tight) OR supplies hand-authored transparent PNG/SVG/BLEND slices into `$THEME_MASTER_VAULT_DIR/masters/`, and engineering runs automated 9-slice extraction, sprite-sheet assembly, WebP/AVIF encoding, SHA-256 pinning, and live semantic UI integration.
- **Path B (Phased One-Theme-at-a-Time Vertical Slice):** Start live implementation with **Classic** (which relies predominantly on pure CSS 3D bevels + deterministic pixel-grid PNG icon/badge generation via Node/Pillow scripts with zero complex glass refraction) to prove the refactored `PublicShell`, `ThemedPrimitives`, and 11-anchor `ThemeOrnamentLayer` + public copy cleanup first, before tackling photorealistic Aero glass and Cyberwave 3D metal.
- **Path C (Owner/Artist-Provided Production UI Kits):** Owner or a dedicated UI/pixel/3D/vector artist produces the exact 9-slice PNGs, icon sprite sheets, and transparent ornament cutouts matching the approved concept sheets, and engineering integrates them verbatim via the verified Phase 9.5 theme engine.

---

## 4. Verification of All 14 Section 15 Deliverables

| # | Section 15 Required Deliverable | Location / Artifact |
|---|---|---|
| 1 | Candid Visual Failure Analysis | `docs/themes/reset/01-VISUAL-FAILURE-ANALYSIS.md` |
| 2 | Historical Interface Reconstruction Dossier (direct visual inspection + 28 elements × 5 themes) | `docs/themes/reset/02-HISTORICAL-INTERFACE-RECONSTRUCTION.md` + `$THEME_MASTER_VAULT_DIR/references/direct-visual-study/` |
| 3 | Per-Theme Component Geometry Specification | `docs/themes/reset/03-COMPONENT-GEOMETRY-AND-ORNAMENTATION-SPEC.md` (Parts 1–2) |
| 4 | Controlled Multi-Anchor Ornamentation Specification | `docs/themes/reset/03-COMPONENT-GEOMETRY-AND-ORNAMENTATION-SPEC.md` (Parts 3–5) |
| 5 | Complete Redesigned Concept: **Classic** | `$THEME_MASTER_VAULT_DIR/concepts/phase95-reset/concept-01-classic-homepage.jpg` (**DESIGN CONCEPT**) |
| 6 | Complete Redesigned Concept: **Cyberwave 2000** | `$THEME_MASTER_VAULT_DIR/concepts/phase95-reset/concept-02-cyberwave-homepage.jpg` (**DESIGN CONCEPT**) |
| 7 | Complete Redesigned Concept: **Aero Paradise** | `$THEME_MASTER_VAULT_DIR/concepts/phase95-reset/concept-03-aero-paradise-homepage.jpg` (**DESIGN CONCEPT**) |
| 8 | Complete Redesigned Concept: **Metro Pulse** (strict black/dark green/light green) | `$THEME_MASTER_VAULT_DIR/concepts/phase95-reset/concept-04-metro-pulse-homepage.jpg` (**DESIGN CONCEPT**) |
| 9 | Complete Redesigned Concept: **Sugar.exe** | `$THEME_MASTER_VAULT_DIR/concepts/phase95-reset/concept-05-sugar-exe-homepage.jpg` (**DESIGN CONCEPT**) |
| 10 | Representative Graphical Component Sheets (nav bars, buttons, panels, popups, inputs, icons, badges) | `$THEME_MASTER_VAULT_DIR/concepts/phase95-reset/concept-06-*.jpg` through `concept-10-*.jpg` (**DESIGN CONCEPTS**) |
| 11 | Representative Integrated Ornamentation Examples | Embedded directly inside both all 5 homepage concepts (`01`–`05`) and Section 7 / frame panels of all 5 component sheets (`06`–`10`) |
| 12 | Public Copy Cleanup Audit (all engineering jargon to remove/relocate) | `docs/themes/reset/05-ENGINEERING-VS-VISUAL-MAP.md` (Part 2 — line-by-line file & symbol table) |
| 13 | Engineering-vs-Visual Preservation Map + Revised Production Workflow | `docs/themes/reset/05-ENGINEERING-VS-VISUAL-MAP.md` (Part 1) & `docs/themes/reset/04-PRODUCTION-WORKFLOW-AND-TOOLING-LIMITATIONS.md` (Section 1) |
| 14 | Honest Creative Tooling Limitations Report | `docs/themes/reset/04-PRODUCTION-WORKFLOW-AND-TOOLING-LIMITATIONS.md` (Section 3) |

---

## 5. Section 16 Mandatory Stop Gate

Work on `phase-9.5-global-themes` is now **PAUSED** awaiting explicit owner review and visual approval of these 14 deliverables.

Confirmed untouched during this reset:
- Baseline commit `7bd70280e495f9f70ba946fb9faacfc28e410437` preserved intact on `phase-9.5-global-themes`.
- Zero live UI code, CSS, database migrations, API routes, hosted Supabase state, or `main` branch touched.
- Zero large image assets committed to Git (all historical study screenshots and concept plates reside strictly in `$THEME_MASTER_VAULT_DIR`).
- Zero system-wide software installed, zero paid services purchased, Phase 10 NOT started.
