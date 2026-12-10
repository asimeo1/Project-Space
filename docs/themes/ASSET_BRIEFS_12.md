# Project Space — Representative Production-Grade Asset Briefs (All 12 Themes)

All 12 briefs below conform to the 20-field `ThemeAssetBriefV1` schema (`docs/themes/PRODUCTION_CATALOGUE_SCHEMA.md`) and cite verified primary references from `docs/themes/references/REFERENCE_CATALOGUE_420.json`.

---

## 1. Classic — `cl-icon-mail-unread-01`
- **Theme / Environment:** `classic` / `portal-daylight` | **Department:** Global Nav & Messaging | **Category:** `icon`
- **Historical References:** `CL-20`, `CL-27`, `CL-35`
- **Visual Description:** Crisp 16×16 pixel-shaded ivory envelope (`#FFFDF5`) sealed with a cobalt-blue top flap (`#2F5AA0`) and a 1px golden-amber "unread" spark (`#E59700`), framed by a crisp 1px dark navy outline (`#1E3A6E`).
- **Composition / Material / Lighting / Colour:** Centered on strict 16×16 grid; matte paper pixel shading; fixed upper-left 45° Win2K directional highlight; palette `#FFFDF5`, `#2F5AA0`, `#1E3A6E`, `#E59700` (neutral polarity).
- **Transparency / Placement / Resolution / Responsive:** 1-bit crisp PNG alpha; Layer 12 inline nav/inbox icon (`pointer-events: none`); master `64×64`, web `16×16` & `32×32` (`image-rendering: pixelated`); static on mobile 320px.
- **Animation:** Optional 2-frame stepped 1px envelope hop on verified unread arrival (<= 2 Hz; static under reduced motion).
- **Production Method & Instructions:** `lane_d_pixel_sprite`; author on strict 16×16 integer pixel grid with hand-tuned 1px bevel highlight.
- **Aesthetic Exclusions:** Flat monochrome outline SVG, glossy Aero glass bubble, blurred anti-aliased AI output.
- **Licensing / Provenance:** `CC0-1.0` original pixel art; zero FamFamFam Silk or MSN binary copying.
- **Visual Acceptance Criteria:** Reads cleanly at 16px on both `#2F5AA0` and `#FFFFFF`; zero fuzzy subpixel interpolation.

## 2. Cyberwave 2000 — `cw-hdr-orbital-console-01`
- **Theme / Environment:** `cyberwave` / `expansions-slate` | **Department:** Homepage & Global Header | **Category:** `header`
- **Historical References:** `CW-11`, `CW-12`, `CW-26`
- **Visual Description:** Asymmetric brushed-titanium architectural header assembly with 45° chamfered interlocking conduit ribs, partial concentric orbital gimbal ring on the right flank, desaturated steel-blue storm cloud plate behind a crisp 1px hairline coordinate reticle (`#131B26`, `#3A4C63`, `#B8C7D9`, `#5CC8F0`).
- **Composition / Material / Lighting / Colour:** Leaves center-left 60% unobstructed for brand title & nav; brushed anisotropic titanium + matte slate housing; cool top-left architectural rim light; dark polarity.
- **Transparency / Placement / Resolution / Responsive:** 8-bit alpha WebP/PNG defringed for `#131B26`; Layer 7 `header-wrap` (`pointer-events: none`); master `2880×480`, web `1440×240` (`<= 90 KB`) & `720×160`; crops cleanly to right-edge bracket at `320px`.
- **Animation:** Slow 24s linear cloud drift + crisp 180ms shutter reveal on load (static under reduced motion).
- **Production Method & Instructions:** `lane_a_3d_pbr` (Blender Cycles metallic BSDF) + crisp 1px SVG coordinate overlay.
- **Aesthetic Exclusions:** 2020s pink/magenta cyberpunk neon, glowing Tron honeycombs, modern blurred glassmorphism.
- **Licensing / Provenance:** `CC0-1.0` original 3D/vector composition.
- **Visual Acceptance Criteria:** Machined metal grain reads authentic; zero white halo on `#131B26`; nav links clear `>= 7:1` contrast.

## 3. Aero Paradise — `ap-orn-glass-bubble-cluster-01`
- **Theme / Environment:** `aero-paradise` / `coral-reef-aquarium` | **Department:** Homepage & Profile Showcase | **Category:** `ornament`
- **Historical References:** `AP-01`, `AP-04`, `AP-28`
- **Visual Description:** Organic cluster of 5 physically refracted transparent soap/water bubbles with thin-film cyan/emerald/pearl rim refraction, crisp crescent upper-left window-sky specular reflection, and warm caustic bottom highlight (`#00B8FF`, `#2CE6B8`, `#FFFFFF`).
- **Composition / Material / Lighting / Colour:** Asymmetric top-right cluster leaving interactive buttons untouched; thin-film glass/soap physics (`IOR 1.333`); high-key sky HDRI; light/aqua polarity.
- **Transparency / Placement / Resolution / Responsive:** True 8-bit refractive glass alpha (physically transparent interior — NOT `rembg` cutout of opaque white!); Layer 13 `panel-corner-tr` (`pointer-events: none`, safe-zone 24px); master `1024×1024`, web `320×320` (`<= 45 KB`) & `160×160`; hidden at `320px`.
- **Animation:** Gentle 8s sinusoidal buoyancy float (paused offscreen & under reduced motion).
- **Production Method & Instructions:** `lane_a_3d_pbr` (Blender Cycles thin-film glass BSDF over transparent film, CC0 sky HDRI).
- **Aesthetic Exclusions:** Flat CSS `radial-gradient` circles, vector rings, opaque white-filled cutouts via naive background removal.
- **Licensing / Provenance:** `CC0-1.0` original render using CC0 HDRI.
- **Visual Acceptance Criteria:** Refraction composites cleanly over `#EEF8FF` and `#063B66` with zero milky fringe.

## 4. Metro Pulse — `mp-orn-emerald-vine-wrap-01`
- **Theme / Environment:** `metro-pulse` / `nocturne-flourish-damask` | **Department:** Forums & Blogs Frame | **Category:** `ornament`
- **Historical References:** `MP-04`, `MP-05`, `MP-07`, `MP-12`
- **Visual Description:** Sweeping Art-Nouveau-meets-street-vector curling botanical vine cluster bursting from behind the top-left panel corner: tapered Bezier tendrils, teardrop foliage leaves, two stylized 5-petal blossoms, and a radiating 45° emerald halftone dot fan (`#050807`, `#136F46`, `#2DFF7F`, `#FFFFFF`).
- **Composition / Material / Lighting / Colour:** Wraps 28px outside panel corner (`overflow-x: clip`) with zero overlap on content/buttons; crisp flat 2D layered ink vector; graphic contrast lighting; dark polarity.
- **Transparency / Placement / Resolution / Responsive:** Pure vector transparent SVG; Layer 8/13 `panel-corner-tl` (`pointer-events: none`); master `1200×1200` SVG, web SVGO minified `<= 18 KB`; scales to `48px` corner tuck on mobile, hidden at `320px` if cramped.
- **Animation:** `420ms` directional `stroke-dashoffset` unfolding draw on first view (static under reduced motion).
- **Production Method & Instructions:** `lane_c_vector` (parametric Bezier spine + Inkscape/SVGO craft cleanup).
- **Aesthetic Exclusions:** Windows 8 flat Live Tiles, 3D Aero water bubbles, primitive circles, Matrix falling code.
- **Licensing / Provenance:** `CC0-1.0` original vector artwork.
- **Visual Acceptance Criteria:** Curves mathematically smooth at 400% zoom; unmistakable 2006–2010 Vectorflourish identity; zero obscured controls.

## 5. Soft Club 99 — `sc-bg-concourse-dusk-01`
- **Theme / Environment:** `soft-club-99` / `concourse-99` | **Department:** Homepage & Profile Backdrop | **Category:** `background`
- **Historical References:** `SC-01`, `SC-03`, `SC-28`, `SC-29`, `SC-30`
- **Visual Description:** Empty vaulted glass-and-concrete urban transit concourse at overcast dusk, graded in a single-hue cool slate-sage duotone (`#9FB1BD`, `#7F9A8A`, `#CFD4D6`), subtle 35mm fine monochrome grain, and gentle lower-corridor architectural perspective.
- **Composition / Material / Lighting / Colour:** Calm negative space behind solid frosted-matte `#F4F6F5` content cards; architectural glass/concrete; diffuse overcast north light; light polarity.
- **Transparency / Placement / Resolution / Responsive:** Opaque WebP at Layer 4 `bg-illustration`; master `3200×1800` PNG, web `1920×1080` (`<= 135 KB`) & `960×1200` mobile WebP; static.
- **Animation:** Optional 600ms smooth crossfade on environment switch only (instant under reduced motion).
- **Production Method & Instructions:** `lane_e_cc0_archive` (verified CC0 architectural photograph graded deterministically via `sharp`).
- **Aesthetic Exclusions:** Chrome blobs, glowing neon, busy stickers, glossy Frutiger Aero water.
- **Licensing / Provenance:** Verified CC0 base photograph + `CC0-1.0` grading record with source URL & SHA-256.
- **Visual Acceptance Criteria:** Authentic to 1998 *Wallpaper\**; never competes with foreground typography.

## 6. Sugar.exe — `se-char-mochimimi-lean-01`
- **Theme / Environment:** `sugar-exe` / `lace-gingham-sozai` | **Department:** Profiles & Progression Panel | **Category:** `character`
- **Historical References:** `SE-05`, `SE-20`, `SE-24`
- **Visual Description:** **100% original Project Space mascot "Mochi-Mimi"** — a plump cream-colored lop-eared kitten/bunny character with soft rosy oval cheeks, tiny dark berry dot eyes (`#3B1C30`), a strawberry-gingham satin ribbon tied around one ear, resting two paws over the top edge of a content panel while holding a miniature silver clamshell charm. Crisp uniform `2px` berry-plum lineart (`#591036`), high-key *purikura* `bihaku` cel shading, 4-point star sparkles.
- **Composition / Material / Lighting / Colour:** Paws overlap top panel border by 6px with zero overlap on heading text; crisp cel-shaded sticker illustration; high-key pastel studio fill; light polarity.
- **Transparency / Placement / Resolution / Responsive:** Clean 8-bit alpha PNG/WebP with zero white fringe; Layer 13 `panel-top-edge` (`pointer-events: none`); master `1024×768`, web `220×165` (`<= 38 KB`) + 4-frame blinking sprite strip; collapses to `96×72` on mobile, hidden when `decorationIntensity = 'off'`.
- **Animation:** 4-frame blink/ear-twitch `steps(4)` loop every 4.5s (static frame 0 under reduced motion).
- **Production Method & Instructions:** `lane_b_reference_ai` (canonical turnaround sheet approved by owner -> reference-guided consistent pose generation -> alpha matting + crisp outline cleanup -> sprite strip packing).
- **Aesthetic Exclusions:** ANY likeness to Sanrio (Hello Kitty/My Melody/Cinnamoroll), San-X, Narumiya, Unicode emojis, or crude vector clipart.
- **Licensing / Provenance:** Original Project Space character design; tagged `pending_owner_review` until owner verifies 0% trademark resemblance.
- **Visual Acceptance Criteria:** Unmistakably original cute 2002 Japanese *sozai-ya* character craft; clean alpha edges; consistent face across poses.

## 7. Midnight Scene — `ms-frame-xerox-torn-01`
- **Theme / Environment:** `midnight-scene` / `xerox-basement` | **Department:** Bulletins & Blogs | **Category:** `frame`
- **Historical References:** `MS-26`, `MS-32`, `MS-34`, `MS-35`
- **Visual Description:** High-contrast photocopied newsprint torn deckle-edge top/bottom border with coarse xerox toner speckle (`#111111` on `#E8E3D8`), translucent masking tape corners (`#C7B68A`), and a silver safety pin clipping the upper-right margin.
- **Composition / Material / Lighting / Colour:** Wraps panel top/bottom edges keeping prose area 100% flat clean; tactile newsprint + brushed steel safety pin; flat xerox scan + crisp specular pin; dark/zine polarity.
- **Transparency / Placement / Resolution / Responsive:** Alpha WebP at Layer 9 `panel-frame` (`pointer-events: none`); master `2000×160`, web `1000×80` (`<= 28 KB`); clips cleanly at `320px`.
- **Animation:** Static frame (1-frame xerox inversion flash on CTA active press only; disabled under reduced motion).
- **Production Method & Instructions:** `lane_c_vector` / `lane_e_cc0_archive` hybrid (CC0 torn paper + toner threshold + metallic pin).
- **Aesthetic Exclusions:** Rounded SaaS cards, modern e-girl purple neon, generic Halloween bats/clipart.
- **Licensing / Provenance:** `CC0-1.0` original / CC0 paper base.
- **Visual Acceptance Criteria:** Tactile basement-zine authenticity; body text maintains `>= 10:1` contrast.

## 8. Liquid Chrome — `lc-hdr-caramel-mercury-01`
- **Theme / Environment:** `liquid-chrome` / `chrome-caramel` | **Department:** Communities & Profile Hero | **Category:** `header`
- **Historical References:** `LC-03`, `LC-05`, `LC-11`, `LC-20`, `LC-34`
- **Visual Description:** Sculptural twisted Sweep-NURBS molten metal ribbons intertwining burnished "chrome caramel" bronze-gold (`#D9A973` → `#F5DFC0`) and mirror mercury (`#E8EDF2`) emerging asymmetrically from deep espresso void (`#110E0D`) with split-horizon softbox reflections.
- **Composition / Material / Lighting / Colour:** Right-weighted sculptural centerpiece keeping left typography clean; raytraced mirror metal (`roughness: 0.04`); studio horizon HDRI; dark polarity.
- **Transparency / Placement / Resolution / Responsive:** 8-bit alpha WebP at Layer 7 `header-wrap`; master `2880×560`, web `1440×280` (`<= 95 KB`) & `720×180`; compact crop at `320px`.
- **Animation:** Single diagonal `350ms` specular sheen sweep on load/hover (static under reduced motion).
- **Production Method & Instructions:** `lane_a_3d_pbr` (Blender Cycles Sweep NURBS metallic BSDF + studio horizon HDRI).
- **Aesthetic Exclusions:** Cyberwave blue HUD wireframes, scanlines, 2020s rainbow oil-slick iridescent chrome (`LC-03`).
- **Licensing / Provenance:** `CC0-1.0` original 3D render.
- **Visual Acceptance Criteria:** Physically convincing raytraced reflections; unmistakably distinct from Cyberwave 2000.

## 9. Virtual Sunset — `vs-hero-apollo-plaza-01`
- **Theme / Environment:** `virtual-sunset` / `bryce-horizon` | **Department:** Homepage & Achievements | **Category:** `header`
- **Historical References:** `VS-19`, `VS-23`, `VS-25`, `VS-27`, `VS-33`
- **Visual Description:** Serene Bryce 3D-inspired pastel twilight: flat cerulean-apricot-lavender sky (`#5EA8DC` → `#FF9E8A` → `#B6A6E9`), calm receding perspective checkerboard water plane, single floating chrome sphere, and offset classical marble Apollo bust (`Met Open Access CC0 03.12.10b`).
- **Composition / Material / Lighting / Colour:** Framed inside crisp `#C0C0C0` Win95 bevelled viewport; flat-color sky + marble + mirror sphere; golden-rose rim light; pastel/light polarity.
- **Transparency / Placement / Resolution / Responsive:** Opaque WebP at Layer 4; master `2560×960`, web `1280×480` (`<= 105 KB`) & `640×320`; crops cleanly to horizon at `320px`.
- **Animation:** Calm static composition (optional 40s gentle reflection shimmer; static under reduced motion).
- **Production Method & Instructions:** `lane_a_3d_pbr` + `lane_e_cc0_archive` composite with verified Met Museum CC0 Apollo marble head (`03.12.10b`).
- **Aesthetic Exclusions:** Dark-black Outrun synthwave, sports cars, sliced laser suns, raw fullwidth Unicode `ＡＥＳＴＨＥＴＩＣ` DOM text.
- **Licensing / Provenance:** Met Museum Open Access `CC0-1.0` (`03.12.10b`) + original composite.
- **Visual Acceptance Criteria:** Calm 2011–2015 pastoral vaporwave; readable UI chrome over frame.

## 10. Terminal 86 — `t8-frame-vt220-box-01`
- **Theme / Environment:** `terminal-86` / `phosphor-5151` | **Department:** Forums & Messaging | **Category:** `frame`
- **Historical References:** `T8-03`, `T8-09`, `T8-10`, `T8-14`, `T8-16`
- **Visual Description:** Precision CP437 double-line outer frame and single-line inner rule system rendered as crisp 1px SVG/CSS primitives in calibrated IBM 5151 **`P39`** phosphor green (`#3CD070` active, `#1E5933` frame) on etched CRT glass (`#07100A`), paired with whisper-light 3px scanlines (`opacity: 0.12`).
- **Composition / Material / Lighting / Colour:** Pure edge frame (`aria-hidden="true"` so screen readers never read box-drawing glyph names); phosphor luminescence; dark polarity.
- **Transparency / Placement / Resolution / Responsive:** Transparent inline SVG/CSS (`<= 4 KB`) at Layer 9 `panel-frame`; crisp at all widths including `320px`.
- **Animation:** Calm `220ms` `P39` phosphor-decay hover fade + `1.0s` block cursor (paused under reduced motion).
- **Production Method & Instructions:** `lane_d_pixel_sprite` (deterministic SVG/CSS).
- **Aesthetic Exclusions:** 50Hz screen flicker, RGB chromatic aberration (impossible on monochrome CRTs), fish-eye barrel warp, blinding `#00FF00` on `#000000`, Matrix rain.
- **Licensing / Provenance:** `CC0-1.0` original SVG/CSS.
- **Visual Acceptance Criteria:** Exceeds `9:1` AAA contrast; zero eye strain; clean `320px` reflow.

## 11. Tokyo Pocket — `tp-sprite-machichara-cat-01`
- **Theme / Environment:** `tokyo-pocket` / `shibuya-day` | **Department:** Profiles & Notifications | **Category:** `sprite_sheet`
- **Historical References:** `TP-01`, `TP-24`, `TP-27`, `TP-28`, `TP-33`
- **Visual Description:** Original `32×32` isometric-crisp Japanese *Machi-Chara* pixel-art calico commuter cat wearing a Yamanote-green transit scarf and holding a miniature flip-phone (`#1D242B` outline, `#F5F7F2` fur, `#E63946` collar, `#80C241` scarf), 4-frame idle/hop sprite strip.
- **Composition / Material / Lighting / Colour:** Anchored in standby status bar & unread-mail toast; strict 16-color TFT-LCD pixel palette; flat pixel lighting; light/LCD polarity.
- **Transparency / Placement / Resolution / Responsive:** 1-bit sharp PNG alpha (`image-rendering: pixelated`); Layer 13/15 (`pointer-events: none`); native `128×32` 4-frame strip rendered at `2x` (`64×64`), `1x` at `320px`.
- **Animation:** `steps(4)` at `5 fps` (`<= 3 Hz` flash-safe; static frame 0 under reduced motion).
- **Production Method & Instructions:** `lane_d_pixel_sprite` pixel-grid authoring.
- **Aesthetic Exclusions:** Sugar.exe pink chrome/lace/rhinestones, blurry anti-aliased AI scaling, copied DoCoMo Kurita emoji or Sanrio IP.
- **Licensing / Provenance:** `CC0-1.0` original pixel sprite.
- **Visual Acceptance Criteria:** Razor-sharp integer pixels; authentic 2004–2008 keitai charm.

## 12. Jelly Hardware — `jh-panel-atomic-pcb-01`
- **Theme / Environment:** `jelly-hardware` / `atomic-purple` | **Department:** Settings, Profile & Audio | **Category:** `frame`
- **Historical References:** `JH-14`, `JH-18`, `JH-32`, `JH-33`, `JH-34`
- **Visual Description:** Moulded translucent Atomic Purple polycarbonate shell (`rgba(116, 74, 198, 0.28)` over smoked deep violet `#1E1630`) revealing faint 45°-routed emerald internal PCB traces (`#10B981` at 9% opacity), four corner recessed Philips-head screw bosses, curved 3mm top-edge specular lip, and subtle warm red LED light-pipe accent (`#EF4444`).
- **Composition / Material / Lighting / Colour:** Inner reading region backed by high-contrast frosted smoked-violet shield (`rgba(20, 14, 34, 0.88)`) guaranteeing `>= 10:1` text contrast; injection-molded polycarbonate + matte PCB; soft edge speculars; dark polarity.
- **Transparency / Placement / Resolution / Responsive:** Seamless SVG PCB trace layer + alpha PNG/WebP screw bosses at Layer 3 + Layer 9 (`pointer-events: none`); master `1024×1024` PCB SVG + `256×256` screw bosses (`<= 24 KB` web); bosses scale down cleanly at `320px`.
- **Animation:** Breathing `0.25 Hz` LED sleep pulse (static under reduced motion).
- **Production Method & Instructions:** `lane_a_3d_pbr` (Blender polycarbonate screw bosses) + `lane_c_vector` (procedural 45° PCB trace SVG).
- **Aesthetic Exclusions:** Frutiger Aero tropical fish/nature, featureless modern glassmorphism, Nintendo/Apple logos.
- **Licensing / Provenance:** `CC0-1.0` original hardware-inspired render & SVG.
- **Visual Acceptance Criteria:** Shell reads physically 3mm thick; text clears WCAG 2.2 AA comfortably.
