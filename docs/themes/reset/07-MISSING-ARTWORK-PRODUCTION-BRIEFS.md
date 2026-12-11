# Phase 9.5 — Missing Interface Artwork Production Briefs (5 Representative Themes)

**Status:** Production blueprints ready for execution **after** owner authorizes the lightweight open-source creative stack (`docs/themes/reset/06-CREATIVE-TOOLING-INVESTIGATION.md`).  
**Rule:** Zero primitive placeholder SVGs were generated to inflate the asset count. Every brief below targets **high-impact interface chrome and integrated ornamentation** (preserving the exact original Project Space layout and strict right-angle `0px` structural geometry).

---

## 1. Project Space Classic (`classic` — ~2004–2005 Early Social Portal)

### Brief `classic-wordmark-bevel`
- **Historical reference:** 2004–2005 MySpace / Friendster / phpBB2 subSilver header wordmarks (`classic-phpbb2-2004.png`).
- **Visual composition:** Horizontal graphical wordmark reading `Project Space` paired with a compact 24×24 pixel-art blue/silver orbit globe emblem on the left.
- **Material:** Crisp 2D bitmap typography with 1px dark navy drop shadow and subtle 2-tone steel-blue bevel edge (zero modern glossy gradients).
- **Colour palette:** `#ffffff`, `#dce8fc`, `#6699cc`, `#003399`, `#16305c`.
- **Transparency:** `alpha_1bit` (crisp pixel edges, transparent PNG/WebP).
- **Dimensions:** `260×40` px (1× native pixel crisp; 2× integer-scaled `@2x` at `520×80`).
- **Intended placement:** Top brand slot inside `PublicShell` header (`header_integrated`), replacing plain text logo.
- **Animation requirements:** None (static).
- **Recommended production tool:** LibreSprite + ImageMagick (`-filter Point`).
- **Acceptance criteria:** Zero anti-aliased muddiness, crisp readability on `#1c3d75`–`#2f5aa0` header gradient, `<= 12 KB` WebP.

### Brief `classic-pixel-icons-16`
- **Historical reference:** phpBB2 subSilver & Windows 98/XP 16×16 multi-color UI icons (`classic-phpbb2-2004.png`, `classic-win98-run-dialog.png`).
- **Visual composition:** 16-icon horizontal sprite sheet (`256×16` px, 16×16 grid): home, browse/binoculars, search/magnifier, envelope, mail-new, blog-page, bulletin-pin, forum-folder, groups-people, layouts-palette, trophy, lock, star, shield, user, settings-gear.
- **Material:** Hand-crafted 1px dark-outlined multi-color pixel art with classic 16–32 color indexed palette shading.
- **Colour palette:** Classic Win98/web-safe accents (`#003399`, `#6699cc`, `#ffcc33`, `#ff9933`, `#339933`, `#cc3333`, `#ffffff`, `#222222`).
- **Transparency:** `alpha_1bit` PNG/WebP (`image-rendering: pixelated`).
- **Dimensions:** `256×16` px (`16×16` per cell).
- **Intended placement:** Navigation bar links, panel headers, and primary action buttons via CSS sprite-sheet offsets.
- **Animation requirements:** None (static sprite sheet).
- **Recommended production tool:** LibreSprite + ImageMagick.
- **Acceptance criteria:** Every icon identifiable at 16×16 without zooming, zero modern monochrome stroke look, `<= 10 KB`.

### Brief `classic-web-badges-88x31`
- **Historical reference:** 2002–2005 88×31 micro-buttons (100% original Project Space copy; zero third-party Firefox/IE/phpBB trademarks).
- **Visual composition:** Set of 4 original right-angle 88×31 pixel badges: `PROJECT SPACE`, `CSS CUSTOM`, `SAFE COMMUNITY`, `RETRO WEB`.
- **Material:** 1px dark outer border, 1px white inner bevel, crisp 5px bitmap pixel font, tiny 12×12 left emblem.
- **Colour palette:** `#003399`, `#6699cc`, `#ffcc99`, `#336699`, `#ffffff`, `#111111`.
- **Transparency:** `opaque` PNG/WebP.
- **Dimensions:** `88×31` px each.
- **Intended placement:** Footer badge strip (`footer` / `section_divider`).
- **Animation requirements:** None.
- **Recommended production tool:** LibreSprite + Python Pillow/ImageMagick.
- **Acceptance criteria:** Exact `88×31` pixel geometry, right-angle corners, zero third-party logos, `<= 4 KB` each.

---

## 2. Cyberwave 2000 (`cyberwave` — ~2001 Y2K Industrial Flash Interface)

### Brief `cyberwave-9slice-steel-frame`
- **Historical reference:** 2000–2002 2Advanced Studios v2/v3, Derbauer, Chapter3 (`cyber-3-13079364.jpg`, `cyber-2-13079357.jpg`).
- **Visual composition:** Right-angle 9-slice brushed titanium & gunmetal steel frame (`96×96` master tile, `24px` slice borders) featuring corner micro-rivets, machined 1px bright silver inner lip, recessed slate-blue outer bevel, and subtle millimeter tick marks along the top/bottom rails.
- **Material:** Brushed anisotropic anodized titanium + dark gunmetal steel with subtle ice-blue specular edge catch.
- **Colour palette:** `#0b141e`, `#182a3d`, `#3a5673`, `#6b93b8`, `#a9cbe8`, `#5ec8ff`.
- **Transparency:** `alpha_8bit` RGBA PNG/WebP (transparent center fill so live HTML panel backgrounds stay crisp and accessible).
- **Dimensions:** `96×96` px (`border-image-slice: 24`).
- **Intended placement:** Applied via CSS `border-image` on `.retro-panel` and `.ps-window` (`frame` category).
- **Animation requirements:** None (static frame).
- **Recommended production tool:** Blender (`bpy` orthographic PBR metal render) + ImageMagick 9-slice verification.
- **Acceptance criteria:** Seamless tiling on arbitrary panel widths/heights, strict 90° outer corners, zero neon-purple gaming tropes, `<= 28 KB`.

### Brief `cyberwave-header-turbine-bridge`
- **Historical reference:** 2001 2Advanced / Y2K Flash architectural top-bridge centerpiece.
- **Visual composition:** Wide right-angle brushed-steel architectural header overlay with riveted metallic wings framing a subtle recessed ice-blue refractive turbine ring integrated behind the header right/center area without obscuring the `Project Space` wordmark or search box.
- **Material:** Machined brushed aluminum, smoked glass aperture, cool ice-blue backlight.
- **Colour palette:** `#071019`, `#1e354d`, `#4c7093`, `#8bb4d9`, `#5ec8ff`.
- **Transparency:** `alpha_8bit` RGBA WebP/PNG.
- **Dimensions:** `1200×110` px.
- **Intended placement:** `header_integrated` layer behind header text (`pointer-events: none`, safe contrast backdrop).
- **Animation requirements:** Optional slow ambient turbine shimmer (`prefers-reduced-motion: reduce` freezes cleanly on frame 0).
- **Recommended production tool:** Blender (`bpy` Metal Cycles/EEVEE RGBA render) + FFmpeg/ImageMagick.
- **Acceptance criteria:** Header text contrast `>= 7:1` over bridge, crisp metallic shading, `<= 65 KB`.

### Brief `cyberwave-steel-divider-and-icons`
- **Historical reference:** 2001 Y2K industrial technical UI icons & truss separators.
- **Visual composition:** (a) Seamless repeatable `240×14` px horizontal machined steel girder divider with tick marks; (b) `256×16` px technical steel-and-ice-blue icon sprite sheet (`16×16` cells).
- **Material:** Crisp metallic grey/cyan micro-machined iconography.
- **Colour palette:** `#0b141e`, `#6b93b8`, `#cde8ff`, `#5ec8ff`.
- **Transparency:** `alpha_8bit` PNG/WebP.
- **Dimensions:** `240×14` px divider + `256×16` px sprite sheet.
- **Intended placement:** `section_divider` + nav/panel headers.
- **Animation requirements:** None.
- **Recommended production tool:** Inkscape CLI + ImageMagick.
- **Acceptance criteria:** Razor-sharp at 1×/2×, zero flat generic stroke icons, `<= 18 KB` total.

---

## 3. Aero Paradise (`aero-paradise` — ~2006–2008 Frutiger Aero / Windows Vista Glass)

### Brief `aero-9slice-glass-frame`
- **Historical reference:** Windows Vista Aero glass window chrome & Microsoft Silverlight 2007 (`aero-1-13413427.jpg`, `aero-3-13413490.jpg`).
- **Visual composition:** Right-angle translucent frosted-glass 9-slice border frame (`96×96` master, `20px` slice) with crisp dark-cerulean outer hairline, bright white inner specular reflection rim, and subtle diagonal glass light sheen.
- **Material:** Physically shaded optical glass with translucent alpha refraction and specular Fresnel edge.
- **Colour palette:** `#0f568a`, `#4cb5f5`, `#bfeaff`, `#ffffff`.
- **Transparency:** `alpha_8bit` RGBA PNG/WebP (true semi-transparent glass rim, transparent interior).
- **Dimensions:** `96×96` px (`border-image-slice: 20`).
- **Intended placement:** `.retro-panel` and `.ps-window` (`frame` category), strict `0px` right-angle corners.
- **Animation requirements:** None.
- **Recommended production tool:** Blender (`bpy` physical glass shader with transparent film RGBA) + ImageMagick.
- **Acceptance criteria:** Real optical glass depth without milky white halos, strict right-angle geometry, `<= 25 KB`.

### Brief `aero-header-foliage-droplets`
- **Historical reference:** 2006–2008 Frutiger Aero glass-meets-nature web headers.
- **Visual composition:** Two asymmetrical transparent cutout clusters (`panel_top_left` / `header_integrated` corners) of sunlit dewy emerald leaves with photorealistic refractive crystal water droplets designed to hug the top corners of the header and hero panels without covering text.
- **Material:** Photorealistic translucent backlit emerald leaf veins + clear refractive water droplets with crisp white caustics.
- **Colour palette:** `#1e7e34`, `#52c41a`, `#a7f350`, `#38bdf8`, `#ffffff`.
- **Transparency:** `alpha_8bit` RGBA WebP/PNG (clean feathered alpha, zero white matte fringe).
- **Dimensions:** `240×140` px (left) and `240×140` px (right).
- **Intended placement:** `header_integrated` and `panel_top_right` anchors (`pointer-events: none`, reserved padding).
- **Animation requirements:** None (static crisp render).
- **Recommended production tool:** Blender (`bpy` translucent leaf shader + refractive water spheres) + ImageMagick.
- **Acceptance criteria:** Zero flat vector look, zero text obstruction at 320px–1440px, `<= 45 KB` each.

### Brief `aero-skeuomorphic-icons-24`
- **Historical reference:** Windows Vista / Mac OS X Aqua / Frutiger Aero glossy raster icons.
- **Visual composition:** `384×24` px horizontal sprite sheet (`16` glossy skeuomorphic `24×24` icons: glass globe, glossy envelope, shiny gold star, green leaf, water drop, crystal user, glass camera, emerald orb, trophy, lock, folder, search lens, speech bubble, music note, palette, gear).
- **Material:** Multi-layer specular gloss, internal caustic bounce light, soft drop shadow.
- **Colour palette:** Cerulean `#0ea5e9`, emerald `#22c55e`, amber `#f59e0b`, pure white `#ffffff`.
- **Transparency:** `alpha_8bit` RGBA PNG/WebP.
- **Dimensions:** `384×24` px (`24×24` per cell).
- **Intended placement:** Navigation bar, panel headers, primary action buttons.
- **Animation requirements:** None.
- **Recommended production tool:** Blender (`bpy` orthographic glossy icon rig) + ImageMagick montage.
- **Acceptance criteria:** Unmistakably 2007 glossy skeuomorphic icons, crisp at 16px–24px display size, `<= 35 KB`.

---

## 4. Metro Pulse (`metro-pulse` — ~2006–2009 Frutiger Metro / Vectorflourish)

### Brief `metro-vectorflourish-corner-wraps`
- **Historical reference:** 2006–2009 Frutiger Metro / Vectorflourish editorial graphics (`metro-1-39260922.jpg`, `metro-2-39263288.jpg`, `metro-vf-2-45049508.jpg`).
- **Visual composition:** Interconnected curling botanical vector vines, concentric circles, graduated halftone dot bursts, and directional chevron arrows built as tight corner-hugging wraps (`panel_top_left` & `panel_bottom_corner`) + header framing cluster (`header_integrated`).
- **Material:** Crisp flat high-contrast mid-2000s vector art (zero 3D gloss, zero soft airbrush blur).
- **Colour palette:** **STRICT 4-COLOR LOCK:** jet black `#050806`, dark forest green `#0d3b1c` / `#17632e`, vibrant electric light green `#2dff7f` / `#66ee2a`, crisp white `#ffffff` — **ZERO magenta, cyan, yellow, or orange**.
- **Transparency:** `vector_transparent` (clean sanitized SVG + 2× RGBA WebP fallback).
- **Dimensions:** `220×160` px corner wraps; `1200×120` px header wrap.
- **Intended placement:** `header_integrated`, `panel_top_left`, `panel_bottom_corner`, `section_divider`.
- **Animation requirements:** None (static razor-sharp vector).
- **Recommended production tool:** Inkscape CLI (true Bézier paths + halftone clones) + ImageMagick.
- **Acceptance criteria:** Zero off-palette hex values anywhere in file, zero margin-only detachment, `<= 25 KB` sanitized SVG.

### Brief `metro-equalizer-loader-and-icons`
- **Historical reference:** 2007–2009 Frutiger Metro music/editorial icons & equalizer bars.
- **Visual composition:** (a) Bold black-and-light-green vector silhouette icon sprite sheet (`256×16` px, 16 icons); (b) 8-frame animated light-green equalizer loading bar (`64×16` px sprite strip).
- **Material:** Sharp geometric flat vector silhouettes.
- **Colour palette:** `#050806`, `#17632e`, `#2dff7f`, `#66ee2a`, `#ffffff`.
- **Transparency:** `alpha_8bit` PNG/WebP.
- **Dimensions:** `256×16` px icons + `512×16` px (8 frames × `64×16`) equalizer strip.
- **Intended placement:** Nav icons, panel headers, and `ThemedLoading` indicator.
- **Animation requirements:** `steps(8)` CSS sprite animation at 10 fps; freezes cleanly on frame 0 when `prefers-reduced-motion: reduce`.
- **Recommended production tool:** Inkscape CLI + ImageMagick + FFmpeg.
- **Acceptance criteria:** Crisp high-contrast silhouettes, strict green/black palette, `<= 15 KB` total.

---

## 5. Sugar.exe (`sugar-exe` — ~2002–2005 Japanese Kirakira / Sozai-ya / Purikura)

### Brief `sugar-9slice-lace-frame`
- **Historical reference:** 2002–2005 Japanese sozai-ya / personal homepage lace borders (`sozai-angel-sanctuary-rabbit-1998.gif`).
- **Visual composition:** Right-angle 9-slice white eyelet-lace & dotted-pink-stitch frame (`96×96` master, `24px` slice) with tiny repeating eyelet cutouts, 1px pastel rose outer edge, and crisp dashed inner stitch line.
- **Material:** Pixel-crisp kawaii textile lace + delicate pastel stitching.
- **Colour palette:** `#ffffff`, `#fff5fa`, `#ffd1e8`, `#f09bc6`, `#e07ab1`.
- **Transparency:** `alpha_8bit` RGBA PNG/WebP (transparent center fill).
- **Dimensions:** `96×96` px (`border-image-slice: 24`).
- **Intended placement:** `.retro-panel` and `.ps-window` (`frame` category), strict `0px` right-angle outer box.
- **Animation requirements:** None.
- **Recommended production tool:** LibreSprite + ImageMagick.
- **Acceptance criteria:** Crisp repeating lace without blurry JPEG artifacts, readable dark-plum `#4d0f31` text inside, `<= 18 KB`.

### Brief `sugar-kirakira-icons-dividers-and-sparkles`
- **Historical reference:** Classic Japanese sozai-ya `16×16` pixel icons, pixel-heart pearl dividers, and twinkling kirakira GIFs.
- **Visual composition:** (a) `256×16` px `16×16` pixel icon sprite sheet (pixel heart, envelope, ribbon bow, strawberry, sparkle star, diary, tiny crown, music note, camera, teacup, etc.); (b) `160×14` px repeatable pixel-heart & pearl-chain divider; (c) 6-frame twinkling pixel kirakira sparkle sprite (`96×16` px, 6 frames × `16×16`).
- **Material:** Crisp 1px-outlined Japanese sozai-ya pixel art (`image-rendering: pixelated`).
- **Colour palette:** `#ff66aa`, `#ff99cc`, `#ffd1e8`, `#fff0a8`, `#a8e6ff`, `#ffffff`, `#6b2145`.
- **Transparency:** `alpha_1bit` PNG/WebP.
- **Dimensions:** `256×16` px icons + `160×14` px divider + `96×16` px sparkle strip.
- **Intended placement:** Nav links, panel title accents, `section_divider`, and `foreground_micro_detail` corner sparkles.
- **Animation requirements:** `steps(6)` twinkling loop at 6 fps; static frame 0 under `prefers-reduced-motion: reduce`.
- **Recommended production tool:** LibreSprite + ImageMagick + FFmpeg.
- **Acceptance criteria:** Authentic pixel-grid precision (zero soft AI blur), zero Sanrio IP, `<= 16 KB` total.

### Brief `sugar-mascot-frame-cutouts`
- **Historical reference:** Original Project Space mascots **Mochimimi** (cream pastel kitten with pink gingham bow) and **Puru** (lavender lop-eared bunny phone-strap charm) — zero Sanrio IP.
- **Visual composition:** Clean true-alpha RGBA cutouts posed specifically to interact with right-angle panel edges: (a) Mochimimi (`140×110` px) peeking over a panel top edge with paws resting flush on the border (`panel_crest_overflow`); (b) Puru (`90×150` px) hanging from a silver heart clasp attached to a panel side edge (`hanging_charm`).
- **Material:** Soft pastel Japanese illustration with crisp dark-plum lineart and zero white fringe.
- **Colour palette:** `#fff9f0`, `#f8b4d9`, `#d8c2ff`, `#4d0f31`, `#ffffff`.
- **Transparency:** `alpha_8bit` RGBA PNG/WebP (clean hand-verified alpha mask).
- **Dimensions:** `140×110` px and `90×150` px.
- **Intended placement:** `panel_crest_overflow` and `hanging_charm` anchors (`pointer-events: none`, collapses cleanly below `768px` so mobile content is never covered).
- **Animation requirements:** Optional gentle 3° pendulum sway on Puru (`prefers-reduced-motion: reduce` disables).
- **Recommended production tool:** GIMP / Krita (alpha cutout from existing vault masters `sugar-mochimimi-mascot-ornament-master.jpg` & `sugar-puru-hanging-charm-master.jpg`) + ImageMagick.
- **Acceptance criteria:** Zero opaque background box, zero halo fringe on gingham/lace backgrounds, zero Sanrio resemblance, `<= 35 KB` each.
