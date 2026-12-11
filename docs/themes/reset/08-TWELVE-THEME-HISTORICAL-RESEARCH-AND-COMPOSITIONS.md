# Phase 9.5 — Expanded 12-Theme Historical Research & Composition-First Production Blueprint

**Status:** Active Artistic Quality Correction  
**Layout Constraint:** Original Project Space layout, 6-section homepage ordering, 14-item navigation, responsive grid, and strict `0px` right-angle structural geometry are **LOCKED**.  
**Quality Standard:** Visual quality is evaluated strictly by direct inspection in the live browser at intended display sizes. Simplistic procedural shapes, mirrored duplicates, and flat generic gradients are rejected.

---

## 1. Production Method Matrix (Right Tool for Each Visual Craft)

| Asset Class | Primary Production Method | Post-Processing / Optimization |
|---|---|---|
| **Scenic Environment Backdrops (`environment_backdrop`)** | Reference-guided `GenerateImage` (16:9 high-craft painted/photorealistic/editorial compositions) | ImageMagick / Pillow resize + WebP q86 + SHA-256 verification |
| **Coordinated Header Artwork (`header_banner`, `header_integrated`)** | Reference-guided `GenerateImage` (16:9 wide banners designed with dark/light safe text zones on left & right) | ImageMagick / Pillow crop to exact banner proportions + WebP |
| **Integrated Panel Ornaments & Mascots (`panel_crest_overflow`, `panel_top_left`, `panel_top_right`, `panel_bottom_corner`, `hanging_charm`)** | Reference-guided `GenerateImage` on clean solid backgrounds + ImageMagick alpha matting (`-fuzz` tuned per asset, visually inspected on checkerboard) | Verified true RGBA transparency, zero halo, strict `pointer-events: none` |
| **9-Slice Structural Frames (`panel_frame_9slice`)** | Blender 5.3.1 PBR metallic/optical renders OR crisp pixel-authored eyelet/bevel frames | Transparent center verified on checkerboard |
| **Pixel Icons (`16×16`), Diverse `88×31` Web Badges & Animated Sprites** | Deterministic pixel-grid authoring (Pillow) + lossless animated WebP | Strict nearest-neighbor (`image-rendering: pixelated`), zero anti-alias mush |

---

## 2. Historical Research & Coordinated Compositions (All 12 Themes)

### 2.1 Project Space Classic (`classic`, 1995–2007)
- **Specific Historical References:** MySpace 2004–2006 profile/home portals, LiveJournal 2003 steel-blue headers, phpBB 2.0 `subSilver` tables, early-2000s GeoCities/Tripod `88×31` micro-badge strips, Windows 98/2000 `DrawEdge` 3D bevels.
- **Materials & Interface Construction:** Crisp matte `#E9EDF3` page canvas, `#2F5AA0` steel-blue header bar with subtle early-2000s glossy top highlight, `#D7E2F0` / `#F5B95B` blue & warm-orange section title bars, explicit `#7F9DB9` / `#4A6583` 2px inset borders on login & search inputs (fixing the previously faint input borders).
- **Coordinated Artwork:**
  - Original graphical Project Space wordmark header banner (early-2000s portal badge + steel-blue beveled sky strip).
  - 4 genuinely distinct `88×31` pixel web badges (different layouts, icons, palettes, and typography — NOT recolours of one template).
  - Period pixel status indicators & decorative beveled dividers.
- **Animation Style:** Tactile 1px button press, crisp blinking online dot (`<= 1.5 Hz`), zero blur or modern bounce.

### 2.2 Cyberwave 2000 (`cyberwave`, 1998–2004)
- **Specific Historical References:** 2Advanced Studios v3 *Expansions* (2001), Designgraphik architectural portals, Wipeout 3 (1999) The Designers Republic HUD typography, Winamp 2.x metallic skins, Sony VAIO 2000 magnesium-alloy industrial design.
- **Materials & Lighting:** Brushed anodized titanium, recessed steel hex rivets, cool steel-blue (`#5CC8F0`) telemetry accents, crisp 1px conduit grid lines, overhead directional metallic rim lighting.
- **Coordinated Artwork:**
  - High-complexity brushed titanium architectural backdrop with subtle recessed blueprint conduits.
  - Intricate Y2K metallic architectural header banner (cool steel-blue optical horizon + layered titanium vents & telemetry markings).
  - Blender PBR steel 9-slice frame + reference-guided intricate metallic chrome architectural corner hardware.
- **Animation Style:** Mechanical iris/shutter snap, disciplined slow telemetry drift.

### 2.3 Aero Paradise (`aero-paradise`, 2004–2013)
- **Specific Historical References:** Windows Vista Aurora & Bliss-successor daylight meadows (2006–2007), Frutiger Aero stock photography (Asadal / Getty 2006–2009), macOS Leopard reflective dock, Nintendo Wii ceramic clarity, Sony Ericsson 2007 aquatic themes.
- **Materials & Lighting:** Photorealistic sunlit green foliage & clear tropical water, refractive glass bubbles with specular crescent highlights, translucent frosted white-blue window glass with crisp top-50% specular split, high-contrast deep cobalt primary buttons.
- **Coordinated Artwork:**
  - Full photorealistic sunlit eco-meadow & crystal aquatic sky backdrop (replacing any flat turquoise gradient!).
  - Photorealistic sunlit water + lush green foliage + floating glass bubbles header banner.
  - Blender refractive glass 9-slice frame + detailed transparent RGBA water droplet & leaf ornament cluster.
- **Animation Style:** Buoyant gentle water/bubble glide, crisp specular glass sheen.

### 2.4 Metro Pulse (`metro-pulse`, 2004–2011)
- **Specific Historical References:** Frutiger Metro / Vectorflourish (2005–2008), Xbox 360 Blades dark-green graphic sweeps, mid-2000s Nike/iPod silhouette vector murals, Japanese Shibuya-kei / club flyer botanical-urban vector collages.
- **Strict Palette Lock:** Obsidian black (`#050806`), deep emerald dark green (`#0D3B1C`, `#17632E`), vibrant lime/mint light green (`#2DFF7F`, `#66EE2A`), and crisp white (`#FFFFFF`). **Zero off-palette colors.**
- **Coordinated Artwork:**
  - Elaborate interconnected botanical-urban vector backdrop (layered halftone dot clouds, curling filigree vines, intersecting circles, city skyline silhouettes, graphic ribbons).
  - High-density Vectorflourish header banner with sound-wave equalizer bars, directional arrows, and layered floral silhouettes.
  - Connected top-left & bottom-right botanical-geometric panel corner ornaments.
- **Animation Style:** Crisp graphic slide, rhythmic equalizer pulse (`<= 2 Hz`).

### 2.5 Sugar.exe (`sugar-exe`, 2000–2008)
- **Specific Historical References:** GeoCities Japan *sozai-ya* (material shops, 2001–2006), Fumi Community, Purikura sticker booths, NTT DoCoMo FOMA 900i Deco-mail, Angel Blue / Mezopiano pastel stationery (strictly **zero** Sanrio/San-X IP).
- **Materials & Lighting:** Pastel strawberry gingham, delicate eyelet lace, glossy sugar-pink chrome hearts, pearl bead chains, rhinestone glints, satin ribbon bows.
- **Coordinated Artwork:**
  - Soft gingham, pastel lace, pearl & ribbon backdrop composition.
  - Strawberry-cream lace, satin bow & rhinestone graphical header banner.
  - Original **Mochimimi** (cream kitten with pink gingham bow) & **Puru** (lavender lop bunny hanging keitai charm) transparent RGBA cutouts + second Mochimimi sticker pose + pixel eyelet lace 9-slice frame + 6-frame lossless animated pixel sparkles.
- **Animation Style:** Stepped 4–6 frame kira-kira pixel sparkle glints and gentle charm sway.

### 2.6 Soft Club 99 (`soft-club-99`, 1996–2003)
- **Specific Historical References:** *Wallpaper** magazine (1996–2001), Peter Zumthor's Kunsthaus Bregenz etched glass facade, MUJI late-90s industrial minimalism, Japanese Shibuya CD obi-strips, The Designers Republic minimal sleeves.
- **Materials & Lighting:** Diffused northern gallery daylight, etched frosted architectural glass, muted sage (`#5C736B`), warm alabaster concrete (`#EEF1EF`), slate-blue hairline rules (`#9FB1BD`).
- **Coordinated Artwork:**
  - Architectural frosted daylight glass & muted sage gallery wall backdrop.
  - Minimalist late-90s editorial header banner with soft etched glass panels & subtle architectural grid lines.
  - Restrained architectural hairline corner bracket accents (zero visual clutter).

### 2.7 Midnight Scene (`midnight-scene`, 2003–2009)
- **Specific Historical References:** 2005–2007 MySpace band layouts, photocopied basement punk/emo zines, crimson velvet damask wallpapers, Warped Tour flyer xerox halftone grain, safety-pin & masking-tape collage aesthetics.
- **Materials & Lighting:** Deep obsidian (`#0B090C`), oxblood crimson velvet damask (`#8B1720`, `#D62839`), distressed xerox paper edges, metallic silver safety pins, crisp high-contrast `#E8E0E4` readable typography.
- **Coordinated Artwork:**
  - Deep crimson velvet damask & subtle photocopied zine texture backdrop.
  - High-contrast crimson velvet, halftone rose & xerox collage header banner.
  - Transparent RGBA metallic safety-pin / torn zine corner ornament.

### 2.8 Liquid Chrome (`liquid-chrome`, 1998–2004)
- **Specific Historical References:** *Metalheart* (2001) & Depthcore art collectives, Rob Chapman × The Attik's 1998 "chrome caramel" sculptures, Cinema 4D / 3ds Max R3 Sweep-NURBS studio mercury renders.
- **Materials & Lighting:** Mirror-polished molten mercury silver (`#E8EDF2`), warm metallic bronze caramel (`#D9A973`), deep studio obsidian (`#0A0C0F`), sharp studio softbox specular reflections (no 2020s rainbow oil-slick).
- **Coordinated Artwork:**
  - Sculptural molten chrome & bronze caramel ribbons over studio obsidian backdrop.
  - Mirror-mercury & warm bronze sculptural header banner.
  - Blender/reference-guided liquid chrome sculptural corner crest.

### 2.9 Virtual Sunset (`virtual-sunset`, 2010–2015, ref. 1979–1997)
- **Specific Historical References:** Hiroshi Nagai's 1980s flat-color Pacific poolside paintings, Jon Jerde's Horton Plaza terrazzo mall atriums, Bryce 3D twilight horizons, Classical Roman marble busts, Windows 95 beveled dialog chrome.
- **Materials & Lighting:** Pastoral twilight coral-peach (`#FF9E8A`), cerulean pool blue (`#5EA8DC`), soft lavender (`#B6A6E9`), crisp Win95 silver-bevel panels, warm sunset horizon glow (zero Outrun black/magenta sports cars).
- **Coordinated Artwork:**
  - Hiroshi Nagai–inspired twilight palm & turquoise pool horizon backdrop.
  - Pastel sunset atrium horizon with marble colonnade & serene twilight sky header banner.
  - Transparent RGBA classical marble bust & palm corner ornament.

### 2.10 Terminal 86 (`terminal-86`, 1978–1992)
- **Specific Historical References:** IBM 5151 monochrome P39 green phosphor monitor, DEC VT220 terminal, Norton Commander 3.0 TUI panels, ANSI/CP437 box-drawing technical workstations.
- **Materials & Lighting:** Deep CRT charcoal-green (`#07100A`), calibrated P39 phosphor green (`#3CD070`), P3 amber status highlights (`#FFB649`), crisp phosphor scanline micro-texture, zero RGB chromatic aberration or eye-fatiguing flicker.
- **Coordinated Artwork:**
  - Authentic hardware-calibrated P39 phosphor grid & subtle curved-bezel workstation backdrop.
  - Crisp IBM 5151 / VT220 technical schematic & phosphor status header banner.
  - Crisp pixel CP437 corner brackets & blinking 1 Hz phosphor cursor indicator.

### 2.11 Tokyo Pocket (`tokyo-pocket`, 1999–2009)
- **Specific Historical References:** NTT DoCoMo i-mode (1999), Naoto Fukasawa's au INFOBAR (2003) Nishikigoi ceramic keypad tiles, Marc Newson's talby, Kisekae-Tool flip-phone standby themes, crisp `32×32` Machi-Chara pixel mascots.
- **Materials & Lighting:** Bright TFT-LCD daylight white (`#F8FAF7`), INFOBAR Nishikigoi vermilion (`#E63946`), emerald (`#00A86B`), crisp pixel-grid borders, modular ceramic tile geometry.
- **Coordinated Artwork:**
  - Crisp Shibuya daylight pixel-grid & INFOBAR modular ceramic tile backdrop.
  - Tokyo flip-phone standby daylight sky + modular Nishikigoi tile header banner.
  - Original `32×32` animated Machi-Chara pixel sprite mascot (stepped 4-frame hop).

### 2.12 Jelly Hardware (`jelly-hardware`, 1997–2004)
- **Specific Historical References:** 1998 iMac G3 Bondi Blue, 1998 Game Boy Color Atomic Purple, 1999 iBook Clamshell, Crystal Xbox — translucent molded 3mm polycarbonate shells showing internal copper PCB traces & recessed screw bosses.
- **Materials & Lighting:** Translucent Bondi Blue (`#008B9B`) & Atomic Purple (`#9B6BFF`) injection-molded polycarbonate, visible internal circuit-board trace geometry, chrome screw bosses, soft breathing power-LED glow.
- **Coordinated Artwork:**
  - Translucent Bondi Blue & Atomic Purple polycarbonate shell with subtle internal PCB trace backdrop.
  - Molded translucent Bondi Blue hardware casing, recessed vents & glowing LED pipe header banner.
  - Transparent RGBA molded polycarbonate corner boss & LED ornament.

---

## 3. Department-Specific Composition Rules

All 12 themes automatically adapt their graphic density per department via `DEPARTMENT_COMPOSITION_RULES` (`packages/themes/src/registry/departments.ts`):
- **Homepage / Profiles / Achievements:** Full coordinated backdrop, header artwork, 9-slice frames, and integrated panel ornaments.
- **Forums / Blogs / Communities:** Full header & backdrop with restrained edge ornamentation so thread & article reading stays crisp.
- **Messaging / Auth / Security / Settings:** Calm reading-focus mode — backdrop & header tint preserved, distracting ambient overlays suppressed, high-contrast inputs enforced.
- **Admin / Moderation & Profile Studio:** Strictly isolated from global theme ornamentation.
