# Phase 9.5 Art-Direction Reset — Component Geometry & Integrated Multi-Anchor Ornamentation Specification

**Purpose:** Satisfies Sections 5, 11, 12 and Deliverables 4 & 11 — defining genuinely distinct period-authentic component constructions across all five feasibility themes over shared accessible semantic HTML, plus a controlled multi-anchor ornamentation architecture replacing the rejected viewport-margin-only strategy.

---

## 1. Elimination of Inherited Modern UI Conventions

The following contemporary conventions are explicitly **BANNED** as shared defaults across themes during post-approval implementation:
- Shared modern rounded card containers (`border-radius: 10px–16px` + diffuse SaaS drop shadows).
- Shared pill badges (`.ps-pill` / `border-radius: 999px`) and capsule CTA buttons.
- Uniform rounded rectangular navigation tabs and flat recolored nav bars.
- Contemporary 4-column SaaS pricing-card grids on `/settings/appearance`.
- Generic minimalist outline icons (`RetroIcon` monochrome strokes) replacing period iconography.
- Excessive modern vertical/horizontal whitespace that destroys early-2000s portal density.
- Uniform single-strategy CSS-only theming that forces all aesthetics into identical geometry.

Curved or glossy surfaces are permitted **only** when historically justified by that specific aesthetic (e.g., authentic multi-layer Windows Aero glass bezels and Aqua gel buttons in Aero Paradise; scalloped eyelet lace corners in Sugar.exe) — never as generic modern rounded cards.

---

## 2. Shared Semantic Core + Per-Theme Structural Construction Matrix

All five themes share the exact same accessible React/HTML functional components (`PublicShell`, `ThemedWindow`, `ThemedButton`, `ThemedNav`, `ThemedTable`, `ThemedInput`, `ThemedDialog`, `ThemedTooltip`, `ThemedContextMenu`, `ThemedToast`, `ThemedProgress`, `ThemedCelebration`). Visual geometry diverges structurally via **theme-specific nine-slice frames (`border-image` / 9-cell grid chrome), corner sprites, repeatable edge tiles, layered backgrounds, and theme-scoped icon sets** keyed off `html[data-theme="..."]`.

### 2.1 Project Space Classic (`classic`) — Square Table-Grid & 3D Bevel Construction
- **Frame / Panel:** `0px` radius, `1px solid #6699cc` outer rule + `1px` white inner padding + compact `22px` blue (`#6699cc`) or warm orange (`#ffcc99`) header bar (`border-bottom: 1px solid #4c7eb3`).
- **Buttons:** Authentic 2px asymmetric 3D bevel (`border-top: 2px solid #ffffff; border-left: 2px solid #ffffff; border-right: 2px solid #404040; border-bottom: 2px solid #404040; background: #d4d0c8` or classic blue-bevel `#336699`), inverting bevel + `1px` translate on `:active`.
- **Navigation:** Dense `24px` rectangular strip with `1px` vertical bevel dividers (`#1c457a` / `#5588c4`) + 16×16 crisp pixel icon beside primary items.
- **Inputs & Selects:** `0px` radius, classic 2px inset bevel (`#808080`/`#404040` top-left, `#ffffff`/`#d4d0c8` bottom-right), `#ffffff` fill.
- **Dialogs & Popups:** Classic Windows/early-web bevelled window box (`#ece9d8`/`#d4d0c8` body, `#003399`→`#3366cc` gradient title bar, square `[X]` bevel button).
- **Typography:** Default `Verdana, Tahoma, Arial, Helvetica, sans-serif` (`11–12px` body density); `Courier New` preserved as optional selectable font.
- **Icons & Badges:** Original 16×16 multi-color pixel-art sprite sheet + `88×31` / `80×15` pixel web buttons + `[ Bracketed ]` inline labels.

### 2.2 Cyberwave 2000 (`cyberwave`) — Nine-Slice Machined Titanium & Chamfered Industrial Construction
- **Frame / Panel:** Nine-slice PNG/WebP metallic frame (`border-image-source` + `border-image-slice: 18 fill`) featuring brushed steel-blue outer chassis, 45° chamfered corners (`clip-path` fallback for inner panes), `1px` bright silver top-left bevel, recessed corner rivets, and dark slate-grid interior (`#0b141e`).
- **Buttons:** 3-state image-sliced mechanical plates (idle brushed slate, hover backlit cyan LED edge + glow pip, pressed inset mechanical latch) with crisp chamfered corners (`4px` diagonal cut, zero rounded pills).
- **Navigation:** Segmented mechanical switch rack — linked trapezoidal/chamfered metal buttons with micro-pixel index prefixes (`01`..`14`) and glowing status LED pips.
- **Inputs & Selects:** Recessed dark-LCD trough (`#060d14`) with machined inner metal lip and glowing `#5ec8ff` focus frame.
- **Dialogs & Popups:** Multi-layered steel HUD overlay window with heavy top engineering truss, diagonal corner notches, translucent smoked-blue glass backing, and `[CLOSE // X]` latch.
- **Icons & Badges:** Machined steel-and-cyan 16×16 technical schematic sprites + industrial serial dog-tag plates.

### 2.3 Aero Paradise (`aero-paradise`) — Nine-Slice Windows Aero Glass & Skeuomorphic Gel Construction
- **Frame / Panel:** Authentic two-shell nine-slice Aero window frame: outer translucent frosted-glass bezel (`8px` border width, crisp dark `#1b4f72` outer hairline + bright `1px` inner white glass reflection + diagonal Aero gloss reflection sweep + ambient drop shadow) wrapping a high-contrast luminous white/ice reading sheet (`#f8fdff`).
- **Buttons:** Authentic layered Vista/Aqua gel buttons — upper 50% crisp curved white specular reflection, glowing cerulean/emerald bottom internal caustic glow, `1px` crisp rim, and deep readable label with subtle specular shadow (strictly skeuomorphic gel, NOT flat modern pills).
- **Navigation:** Translucent glossy glass toolbar (`32px`) with full-width curved upper specular sheen, subtle vertical etched glass dividers, and luminous active glass well.
- **Inputs & Selects:** Recessed crisp white glass wells with soft top inner shadow, `#7cb3d8` border, and glowing cyan Vista focus halo (`0 0 0 2px rgba(60, 170, 245, 0.45)`).
- **Dialogs & Popups:** True Windows Vista/7 Aero frosted-glass dialog with wide translucent glass border, glossy red/crystal top-right close cap, white inner sheet, and subtle bottom action dock.
- **Icons & Badges:** High-craft raster glossy skeuomorphic icons (24×24 / 32×32 glass orbs, crystal globes, shiny envelopes, glossy water droplets — NEVER flat SVGs).

### 2.4 Metro Pulse (`metro-pulse`) — Strictly Black / Dark-Green / Light-Green Angular Editorial & Vectorflourish Construction
- **Color Discipline (Strict):** Exclusively **black** (`#050806`, `#0c120e`), **dark green** (`#0d3b1c`, `#17632e`, `#22883f`), **light green** (`#66ee2a`, `#88ff4d`, `#c8ffad`), and crisp readable **white / pale-mint** (`#f2fff0`) for high-contrast text. Zero off-palette magenta, cyan, or yellow accents.
- **Frame / Panel:** Sharp `0px`-radius or 45°-notched black editorial boxes edged by crisp `2px` dark-green / light-green double rules, integrated diagonal ribbon headers, and dense corner-wrapped botanical Vectorflourish graphics physically overlapping the outer frame corners.
- **Buttons:** Sharp rectangular or diagonally sliced graphic buttons (`0px` radius) with black/dark-green fills, bright light-green borders, halftone dot corner fade, and crisp directional `>` arrows that invert cleanly on hover.
- **Navigation:** Bold angular black editorial bar with diagonal `45°` green separators, geometric uppercase labels, and bright light-green underline/arrow indicator.
- **Inputs & Selects:** Sharp `#050806` rectangular fields with `#22883f` border, crisp `#f2fff0` text, and sharp `#88ff4d` focus border.
- **Dialogs & Popups:** High-contrast black editorial window with bold diagonal green-and-halftone title banner, sharp `2px` `#66ee2a` frame, and angular `[X]` button.
- **Icons & Badges:** Crisp black/dark-green/light-green geometric & silhouette vector emblems + diagonal ribbon badges.

### 2.5 Sugar.exe (`sugar-exe`) — Nine-Slice Scalloped Lace, Pixel-Stitch & Kirakira Construction
- **Frame / Panel:** Nine-slice scalloped white eyelet-lace & pastel-pink border frame (`border-image` scalloped lace trim + outer `#e87db4` hairline + inner `1px dashed #f5b3d6` stitch rule) framing a creamy-white `#fffdfe` reading box.
- **Buttons:** Decorative Japanese sozai-ya image-framed buttons — glossy strawberry-cream/lavender-milk candy surface, white dotted inner stitch, tiny 10×10 pixel heart or bow icon beside bold dark-plum `#520d32` label.
- **Navigation:** Individual scalloped/lace-trimmed image tabs or decorative horizontal pastel ribbon buttons with pixel-art mini-icons (heart, diary, letter, ribbon, sparkle) — zero flat modern text bars.
- **Inputs & Selects:** Creamy-white rectangular fields with `1px dotted #de74ab` or double pastel-pink border, cute heart-arrow dropdown cap, and soft rose focus glow.
- **Dialogs & Popups:** Authentic kawaii mini popup window — scalloped pastel gingham title bar with pixel ribbon & heart icons, pearl-bead corner studs, creamy-white interior, and cute `[×]` square bow button.
- **Icons & Badges:** Original 14×14 / 16×16 Japanese pixel-art icons (pixel hearts, bows, strawberries, sparkles, envelopes, stars), authentic `88×31` kawaii link banners, and animated pixel glitter — zero system emojis, zero Sanrio IP.

---

## 3. Controlled Multi-Anchor Integrated Ornamentation Architecture

Replaces the rejected viewport-margin-only `ThemeStage.tsx` architecture (which stranded artwork in empty desktop side gutters). Every ornament is placed via **explicit structural anchor slots** attached directly to headers, panels, dividers, and multi-section backdrops, with strict accessibility & non-obstruction guarantees.

### 3.1 Eleven Controlled Ornament Anchor Types

| Anchor Slot Key | Attachment Target | Example Usage Across Themes | Non-Obstruction & Reserved-Space Rule |
| --- | --- | --- | --- |
| `header_integrated` | Inside & overlapping top brand header chassis | Classic pixel banner accent; Cyberwave steel bridge & chrome core; Aero sunlit water/foliage header; Metro diagonal botanical explosion; Sugar.exe eyelet lace & peeking mascot crest | Header reserves exact explicit height (`padding-top`/`min-height`); text sits on a dedicated contrast-verified plate above art (`z-index` separation). |
| `panel_top_left` | Anchored to top-left outer corner of designated hero/primary panels | Cyberwave bolted steel bracket; Aero dewy leaf cluster; Metro curling vine + concentric rings; Sugar.exe satin bow / pixel heart cluster | Positioned with controlled negative offset (`-10px` to `-18px`) strictly outside the inner content box; `pointer-events: none`. |
| `panel_top_right` | Anchored to top-right outer corner of panels | Classic pixel corner star/badge; Cyberwave telemetry serial plate; Aero water droplet cluster; Metro halftone burst + arrows; Sugar.exe rhinestone heart | Never overlaps close `[X]` buttons or header action links (auto-reserves `padding-right` or shifts cleanly). |
| `panel_bottom_corner` | Anchored to bottom-left or bottom-right panel edge | Cyberwave lower corner chassis clamp; Aero crystal glass orb & splash; Metro trailing vine tendrils; Sugar.exe **Mochimimi** kitten peeking up over lower frame corner | Strict `max-height` clamp & `pointer-events: none`; never covers pagination, submit buttons, or form controls. |
| `hanging_charm` | Suspended vertically from a header bar or panel lower/side corner | Sugar.exe **Puru** lop-eared bunny beaded phone-strap charm dangling from header/panel edge; Cyberwave suspended telemetry tag | Anchored via `top: 100%` into reserved margin or vertical inter-panel channel; hides cleanly below `1080px` viewport width. |
| `panel_crest_overflow` | Extends upward *above* a panel's top border | Sugar.exe mascot paws/ears peeking over top of Welcome panel; Aero glossy lush leaf rising above window top rim; Metro vine crest breaking above section header | Parent container declares explicit `margin-top` clearance (`>= 24px`) so overflowing artwork never collides with the section above it. |
| `frame_wrap` | Wraps continuously around 2+ edges of a panel frame | Cyberwave heavy armored side girders; Metro interconnected vines & sound-waves hugging left+top edges; Sugar.exe pearl chain & scalloped lace wrapping panel edges | Rendered as CSS `border-image` / pseudo-frame wrapper around panel padding box so inner text always has guaranteed safe inset. |
| `cross_section_backdrop` | Spans behind multiple stacked sections within the page wrapper | Metro sweeping black/green Vectorflourish ribbons flowing seamlessly behind Header → Supporters → Welcome → New Members; Aero sunlit water caustics spanning behind glass windows | Strictly `z-index` beneath panel surfaces; panels maintain opaque or contrast-verified frosted-glass reading sheets above it. |
| `section_divider` | Horizontal graphical separator placed *between* major page sections | Classic 2px beveled rule + pixel divider; Cyberwave calibrated metallic ruler girder; Aero luminous glass water-line; Metro halftone & arrow ribbon; Sugar.exe pixel lace & heart chain | Occupies real block flow height (`12–28px`, `aria-hidden="true"`) so zero overlap is ever possible. |
| `panel_edge_repeat` | Repeatable vertical/horizontal graphical edge tile (`background-repeat`) | Sugar.exe repeating white eyelet lace / pearl bead trim; Cyberwave repeating machined tread/rivet seam; Classic repeating pixel dot border | Applied cleanly to dedicated border/padding tracks (`border-image` or edge track elements). |
| `foreground_micro_detail` | Tiny non-obstructive specular glints or pixel sparkles anchored strictly to border rims | Sugar.exe twinkling 6-frame pixel kirakira glints on frame corners; Aero subtle specular light gleam on glass rim; Cyberwave blinking `4px` status LED on corner plate | Strictly `<= 24×24px`, anchored strictly to border frames (never over text), `pointer-events: none`, freezes cleanly under `reducedMotionMode`. |

### 3.2 Mandatory Safety, Responsive & Accessibility Rules for Integrated Ornaments
1. **Pointer-Event Isolation:** Every ornamental container and image carries `pointer-events: none`, `user-select: none`, and `aria-hidden="true"`. Automated Playwright hit-testing must continue verifying that zero nav links, buttons, inputs, or dialog controls are intercepted.
2. **Reserved Space, Never Text Collision:** Anchors that overlap panel frames (`panel_top_left`, `panel_crest_overflow`, `frame_wrap`) rely on explicit CSS custom properties (`--ps-ornament-clearance-top`, `--ps-frame-inset`) so text and controls never intersect artwork pixels.
3. **Responsive Collapse Matrix:**
   - Desktop (`>= 1200px`): Full multi-anchor ornamentation (`header_integrated`, `frame_wrap`, `panel_crest_overflow`, `hanging_charm`, `cross_section_backdrop`, `section_divider`).
   - Tablet (`768px–1199px`): Keep `header_integrated`, `section_divider`, `panel_edge_repeat`, and compact corner anchors; collapse side-protruding `hanging_charm` ornaments to prevent horizontal overflow.
   - Narrow Mobile (`320px–767px`): Keep `header_integrated` (scaled cleanly), `section_divider`, and nine-slice `panel_edge_repeat` borders; hide protruding corner/hanging charms to guarantee `<= 2px` horizontal overflow at `320px` (WCAG 1.4.10 Reflow).
4. **Decoration Intensity & Department Rules:**
   - `full`: All 11 anchor classes active where department permits.
   - `balanced`: Header, nine-slice frames, dividers, and primary hero corner anchors active; secondary panel corners simplified.
   - `minimal`: Nine-slice frames, typography, and subtle dividers only.
   - `off`: Zero raster ornaments; clean high-contrast period structural CSS retained.
   - Calm departments (`messages`, `forum` compose/reading panes, `auth`) automatically suppress distracting corner/crest overflow while preserving authentic period frame geometry.
5. **Reduced Motion & High Contrast:** Under `prefers-reduced-motion: reduce` or user `reducedMotionMode = "reduced"`, all animated sprites/gleams switch cleanly to static crisp first frames or CSS pauses. Under `highContrastMode = "enhanced"`, reading sheets enforce opaque high-contrast backgrounds and crisp `2px` borders while dimming backdrop flourishes.
