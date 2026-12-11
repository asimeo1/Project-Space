# Phase 9.5 Art-Direction Reset — Historical Interface Reconstruction Dossier & Directly Inspected Visual References

**Purpose:** Satisfies Section 4 and Deliverables 2 & 3 — revisiting the 420-reference catalogue (`docs/themes/references/REFERENCE_CATALOGUE_420.json`), separating directly visually inspected original historical imagery from text-only search records, and deconstructing all 28 required interface elements across the five feasibility aesthetics.

---

## 1. Audit of Existing 420-Reference Catalogue (`REFERENCE_CATALOGUE_420.json`)

Direct programmatic audit of `docs/themes/references/REFERENCE_CATALOGUE_420.json`:
- Total entries: **`420`** (`35` per theme across 12 themes).
- `search_index_verified`: **`382`** (text/URL metadata only — **not** directly visually inspected).
- `search_index_verified_fetch_limited`: **`2`** (blocked/limited fetch — **not** directly visually inspected).
- `directly_fetched`: **`36`** (HTML text fetched — **not** directly visually inspected as screenshots).
- **Previously directly visually inspected screenshots:** **`0`**.

---

## 2. Directly Visually Inspected Historical Reference Plates (Study Vault Only — Never Copied)

All plates below were fetched during the Art-Direction Reset into the private out-of-Git study directory `/Users/asimeonov/Documents/project-space-theme-master-vault/references/direct-visual-study/` and **directly visually inspected pixel-by-pixel** via image inspection. Protected screenshots are referenced strictly for historical grammar, lighting, proportion, and layout study — zero protected logos, artwork, or characters are copied.

| Study ID | Theme | Original Artifact & Period | Direct Source URL | License / Rights | Verification Status | Direct Visual Takeaways Observed |
| --- | --- | --- | --- | --- | --- | --- |
| `VIS-CL-01` | Classic | **phpBB 2.0 `subSilver` Forum Portal (2001–2005)** | `https://upload.wikimedia.org/wikipedia/commons/d/d9/PhpBB_2.0.png` | GPL | `directly_visually_inspected` | Crisp `1px` `#006699` square outer table borders, `1px` white cell dividers, compact `25px` blue gradient table headers with bold orange/gold `#ffa34f` text, 12×13px multi-color pixel icons next to every nav link, bracketed `[ Administrator ]` text labels (zero pill badges), alternating `#efefef`/`#dee3e7` dense rows, top-left graphical logo. |
| `VIS-CL-02` | Classic | **Windows 98 Program Manager Dialog (1998)** | `https://upload.wikimedia.org/wikipedia/commons/5/58/Windows_98_Program_Manager_Run_box.png` | Public Domain | `directly_visually_inspected` | Authentic 2px asymmetric 3D bevels (`#ffffff`/`#dfdfdf` top-left vs. `#000000`/`#808080` bottom-right), deeply inset white text input & square checkbox, dark-to-medium blue gradient title bar, crisp rectangular bevel buttons. |
| `VIS-CY-01` | Cyberwave | **Chapter3 Website (2000)** — CARI Vectorheart Archive | `https://www.are.na/block/13079364` | Study Only (© Creator) | `directly_visually_inspected` | Crisp numbered modular nav indices (`01`, `02`, `03`), condensed uppercase micro-typography, hairline `1px` intersecting technical coordinate guides, explosive 3D geometric architecture invading the page canvas rather than sitting inside boxed margins. |
| `VIS-CY-02` | Cyberwave | **Teebee — *Through the Eyes of a Scorpion* (2001)** — CARI Archive | `https://www.are.na/block/13079357` | Study Only (© Creator) | `directly_visually_inspected` | Segmented horizontal tonal bars, stepped 5-block square status meter pips, razor-sharp wireframe 3D geometry, tight tracking uppercase display type, industrial monochrome/steel technical discipline. |
| `VIS-AE-01` | Aero Paradise | **Microsoft Silverlight Optical Glass Emblem (2007)** — CARI Frutiger Aero Archive | `https://www.are.na/block/13413427` | Study Only (© Microsoft) | `directly_visually_inspected` | Multi-shell translucent glass refraction with bright interior cerulean/aqua caustics, sharp specular top-left rim highlights, feathered inner light bounce, clean humanist sans-serif typography. |
| `VIS-AE-02` | Aero Paradise | **Humanist Frutiger/Myriad/Segoe Specimen** — CARI Frutiger Aero Archive | `https://www.are.na/block/13413490` | Study Only (CARI) | `directly_visually_inspected` | Open humanist counters, generous x-height, slight stroke modulation (never sterile neo-grotesque or monospace). |
| `VIS-AE-03` | Aero Paradise | **Universe of Particles Luminous Spatial Orbs (2010)** — CARI Frutiger Aero Archive | `https://www.are.na/block/13413458` | Study Only (CERN/CARI) | `directly_visually_inspected` | Luminous glowing aqua base rings, volumetric sphere shading, bright cool atmospheric depth. |
| `VIS-ME-01` | Metro Pulse | **Frutiger Metro / Vectorflourish Sound & Speakers Plate** — Are.na Archive | `https://www.are.na/block/39260922` | Study Only (© Creator) | `directly_visually_inspected` | Dense sweeping diagonal sound-wave ribbons, concentric intersecting circles, detailed speaker cones bursting from organic curling botanical flourishes and ink-splatter silhouettes across the entire composition. |
| `VIS-ME-02` | Metro Pulse | **Frutiger Metro / Vectorflourish Lime-Black Swirl & Halftone Plate** — Are.na Archive | `https://www.are.na/block/39263288` | Study Only (© Creator) | `directly_visually_inspected` | High-contrast black silhouettes over vibrant green ground, graduated halftone dot fades, bold spiral vines, vertical stem drips ending in circular nodes, stylized 6-petal vector star bursts. |
| `VIS-SU-01` | Sugar.exe | **Angel Sanctuary Japanese Sozai-ya Header Banner (1998–2004)** — Sozai Museum | `https://dmansweb.neocities.org/museumfeatured2` (`gifs/as0.gif`) | Study Only (© Kaoru) | `directly_visually_inspected` | Authentic crisp pixel-art cute animals (bunnies, kittens, puppies, squirrels) lined up directly beneath pastel graphical header lettering — characters physically integrated into banner framing rather than isolated in side gutters. |
| `VIS-ARCHIVE-BLOCKED` | All 5 | **Web Design Museum Galleries** (`myspace-in-2005`, `friendster-in-2005`, `2advanced-studios-v3-2001`, `windows-vista-in-2007`, `geocities-2002`) | `https://www.webdesignmuseum.org/...` | Study Only (© Owners) | `blocked_http_403_cloudflare` | Verified gallery URLs exist via search index; automated image fetch blocked with HTTP `403`. Explicitly NOT claimed as directly visually inspected in this session. |

*(Irrelevant search hit `are.na/block/19772160` was visually inspected and immediately discarded because it depicted contemporary bedroom photography rather than a 2005 MySpace UI.)*

---

## 3. Complete 28-Element Historical Interface Deconstruction (Five Feasibility Themes)

### 3.1 Project Space Classic (~2003–2006 Social Web: MySpace / Friendster / Yahoo! / MSN / phpBB 2)
1. **Website Header:** Fixed-width (~900–960px) centered portal header with deep navy/royal blue (`#003399`–`#1a4e9a`) top utility band, left graphical wordmark, right compact search bar (`input` + `Go` bevel button), zero massive hero whitespace.
2. **Graphical Logo:** Original bespoke early-2000s raster/vector wordmark (`Project Space`) with subtle metallic bevel, crisp drop shadow, small pixel-globe/orbit emblem, and crisp tagline underneath — never plain flat HTML text.
3. **Navigation Bar:** Compact `24–26px` horizontal solid/gradient blue strip (`#6699cc` / `#336699`) with `1px` vertical pipe (`|`) or inset dividers between crisp 11px bold links.
4. **Navigation Buttons:** Square rectangular `1px`-bordered tabs or beveled early-web buttons (`border-radius: 0px`), subtle top highlight on active tab seamlessly joining content border.
5. **Section Headers:** Compact `22–24px` table-style header strips in iconic early-social blue (`#6699cc`, white bold text) and warm peach-orange (`#ffcc99`, bold `#cc6600` or `#000000` text), accompanied by a 16×16 pixel icon.
6. **Content Panels:** Square `1px` `#6699cc` or `#cccccc` outer border, `1px` white inner padding, alternating subtle cell tints (`#ffffff`, `#f2f5f9`, `#eef3fa`), zero rounded corners, zero drop shadows.
7. **Tables:** Dense `cellspacing="1"` bordered grids with shaded column headers (`#d5e4f5`), crisp row dividers, compact `4px 6px` cell padding.
8. **Forms:** Compact two-column aligned label/input tables (`11px` bold labels right-aligned or stacked tight), explicit inline validation text in red `#cc0000`.
9. **Input Fields:** Classic Windows-inset `1px` `#7f9db9` or 2px asymmetric bevel (`#808080`/`#404040` top-left, `#ffffff`/`#d4d0c8` bottom-right), crisp `#ffffff` fill, `0px` radius, `20–22px` height.
10. **Select Menus:** Native-style square bevelled dropdown box with sunken gray arrow button on the right (`border-radius: 0px`).
11. **Scrollbars:** Classic beveled gray track with raised square arrow endcaps and 3D bevel thumb (`scrollbar-color` + WebKit classic bevel styling where supported).
12. **Checkboxes:** Crisp `13×13px` inset square box (`border-radius: 0px`) with sharp black checkmark.
13. **Radio Buttons:** Classic recessed circular well with 2px shaded rim and crisp black center dot.
14. **Dialog Windows:** Classic OS-style framed popup (`2px` raised gray/blue outer bevel, `#003399`→`#3366cc` gradient title bar, bold white title, square `[X]` bevel button, bottom right-aligned `OK` / `Cancel` bevel buttons).
15. **Context Menus:** Crisp `2px` raised `#d4d0c8` / `#f4f4f4` menu box, `1px` etched horizontal separators, solid `#003399` hover highlight bar with white text.
16. **Tooltips:** Authentic pale butter-yellow `#ffffe1` box, `1px solid #000000` border, `11px` Tahoma/Verdana text, sharp `0px` corners, hard `1px` drop shadow.
17. **Status Bars:** Recessed `1px` sunken footer strip inside windows/panels displaying online counts, timestamps, or page status in `10–11px` muted slate.
18. **Loading Indicators:** Crisp pixel-art hourglass, spinning early-web globe, or segmented blue block progress strip.
19. **Progress Indicators:** Sunken `1px` trough filled with segmented `#003399` / `#3366cc` rectangular blocks (`8px` chunks with `2px` gaps).
20. **Icons:** Original crisp 16×16 multi-color pixel-art icons (envelope, friend silhouettes, house, star, wrench, lock, chat bubble, trophy, online blinking person) — no flat modern outline SVGs.
21. **Graphical Badges:** Authentic `88×31` pixel web buttons, micro `80×15` Antipixel badges, crisp bracketed text labels (`[ Online Now! ]`, `[ Gold #1 ]`) — zero modern rounded pill chips.
22. **Decorative Separators:** Classic `2px` etched horizontal `<hr>` bevels (`#808080` top / `#ffffff` bottom) or tiled pixel dot/dash rules.
23. **Footer Compositions:** Centered compact classic link row (`About | FAQ | Terms | Privacy | Safety | Contact`), copyright line, and row of original 88×31 Project Space badges.
24. **Website Density:** High, structured, immediately scannable multi-column portal density (~900–980px centered frame with tight `8–12px` gutters and `6–8px` panel padding).
25. **Typography Hierarchy:** **Verdana, Tahoma, Arial, Helvetica, sans-serif** default (`11px–12px` body, `11px` bold nav, `12px` bold section headers, `14–16px` bold page headings); `Courier New` preserved cleanly as an optional selectable font in Appearance Settings.
26. **Link Styling:** Classic underlined `#003399` / `#0000cc` links, distinct visited purple `#660099` / `#551a8b`, bright red or royal hover `#cc0000` / `#ff6600`.
27. **Hover & Pressed States:** Bevel buttons invert their top-left/bottom-right borders on `:active` with `1px` down-right text shift; nav items flip background/underline immediately (no slow modern easing).
28. **Animated Graphical Elements:** Subtle authentic early-2000s pixel micro-animations (`Online Now!` blinking pixel beacon, animated 88×31 badge shimmer, classic loading hourglass) respecting `prefers-reduced-motion`.

---

### 3.2 Cyberwave 2000 (~1998–2004 Y2K Futuristic Flash: 2Advanced v1–v3 / Derbauer / Chapter3)
1. **Website Header:** Full architectural titanium-steel command bridge with layered riveted plates, angled 45° chamfered wings, backlit ice-blue LCD readouts, recessed coordinate ticks, and integrated 3D chrome core geometry.
2. **Graphical Logo:** Precision-machined brushed steel & ice-blue glass wordmark (`PROJECT SPACE // SYS.01`) recessed inside a chamfered metallic chassis plate.
3. **Navigation Bar:** Segmented horizontal industrial switch rack — individual trapezoidal/chamfered metallic buttons separated by dark recessed grooves, each prefixed with a tiny numbered index (`01`..`14`) and status LED pip.
4. **Navigation Buttons:** Image-based 3-state brushed-steel plates (idle slate-steel, hover backlit cyan LED glow + crisp hairline underline, active depressed mechanical plate with amber/cyan indicator bar).
5. **Section Headers:** Machined aluminum/steel header trusses with diagonal chamfered endcaps, micro-pixel technical serial tags (`SEC-02 // DIRECTORY`), recessed screw/rivet details, and glowing 1px ice-blue horizon seam.
6. **Content Panels:** Nine-slice metallic industrial frames — gunmetal/slate-blue outer chassis (`#1d2a38`–`#3a5068`), razor-sharp `1px` specular silver top-left rim, chamfered corners, subtle technical grid backing (`#0c141d` / `#13202e`), layered translucent steel-blue sub-panes.
7. **Tables:** Crisp technical telemetry grids with hairline `1px` `#2a4158` cell lines, metallic gradient column headers, monospace/condensed tabular numbers, subtle alternating scan-tinted rows.
8. **Forms:** Engineered control-console forms with aligned micro-uppercase labels, backlit cyan focus frames, and precision segmented action bars.
9. **Input Fields:** Deeply recessed dark-slate LCD slots (`#070d14`) framed by a metallic bevel (`#0e1722` top/left, `#4b6884` bottom/right), crisp ice-blue text (`#d8eefc`), sharp `0–2px` chamfered corners.
10. **Select Menus:** Machined steel dropdown housing with a dedicated mechanical down-arrow toggle block and recessed indicator line.
11. **Scrollbars:** Narrow precision-machined steel track with knurled/grooved metallic grip thumb and crisp cyan active edge.
12. **Checkboxes:** Recessed metallic square toggle bay that illuminates with a crisp cyan/ice-blue LED square when checked.
13. **Radio Buttons:** Recessed octagonal/circular metallic socket with glowing ice-blue inner core pin.
14. **Dialog Windows:** Floating multi-layer industrial HUD window — heavy steel-blue top truss, diagonal corner notches, translucent smoked-blue glass overlay, technical status footer, and metallic `[CLOSE // X]` latch.
15. **Context Menus:** Sharp beveled brushed-steel drop plate with `1px` specular border, technical left index gutter, and ice-blue highlight bar.
16. **Tooltips:** Crisp dark-slate technical callout tag with `1px` `#6ec6ff` hairline frame, tiny corner ticks, and micro-pixel coordinates.
17. **Status Bars:** Integrated bottom telemetry strip with segmented load bars, live connection indicator LED, and micro-pixel status readout.
18. **Loading Indicators:** Segmented linear equalizer/capacitor charge bar or precision rotating wireframe polyhedron / calibrated scanner sweep (NOT a plain solid circle).
19. **Progress Indicators:** Machined trough with crisp glowing cyan/steel segmented LED blocks and percentage readout (`74%`).
20. **Icons:** Custom micro-machined steel & backlit cyan schematic icons (16×16 crisp technical symbols with specular bevels).
21. **Graphical Badges:** Industrial serial plates, metallic dog-tag rank badges, recessed LED status pills (chamfered/beveled, NEVER flat rounded modern pills).
22. **Decorative Separators:** Brushed-metal horizontal girder strips with calibrated millimeter ruler ticks, center diamond latch, and dual 1px light/shadow groove.
23. **Footer Compositions:** Full-width steel baseplate locking the architectural frame together, housing compact nav indices, system status LEDs, and technical colophon.
24. **Website Density:** High architectural precision (~960–1060px engineered frame), tight mechanical seams (`2–4px` gutters between linked chassis modules), zero floaty SaaS whitespace.
25. **Typography Hierarchy:** Crisp condensed technical display (`Orbitron` / `Chakra Petch` / `Eurostile`-inspired) for module headers + ultra-legible technical sans/mono (`IBM Plex Mono` / `Share Tech Mono` / `Inter` crisp small sizes) for readable body content; authentic micro-pixel labels for indices.
26. **Link Styling:** Crisp ice-blue `#7cd4ff`, visited cool silver-lavender `#9cb3d9`, hover white with subtle technical bracket or underline flash.
27. **Hover & Pressed States:** Crisp instantaneous mechanical light-up (LED pip switches slate → cyan/amber, bezel shifts inner bevel on click, subtle sound cue only if user explicitly enabled sounds).
28. **Animated Graphical Elements:** Calibrated radar/horizon scan sweeps, subtle metallic light-sheen pass across header truss, blinking status LEDs, smooth mechanical drawer/panel reveal (all pause cleanly under reduced motion).

---

### 3.3 Aero Paradise (~2005–2009 Frutiger Aero / Windows Vista & 7 Aero / Aqua Glass)
1. **Website Header:** Luminous sunlit azure sky & crystal ocean horizon integrated into a wide translucent Aero glass header bar, overlapped organically by realistic dewy green foliage, water droplets, and refractive glass orbs.
2. **Graphical Logo:** Glossy translucent glass-and-water wordmark (`Project Space`) with specular upper curve reflection, bright aqua inner refraction, crisp white outer glow, and gleaming glass droplet emblem.
3. **Navigation Bar:** Layered Windows Vista/Apple Aqua-inspired glossy translucent glass toolbar — sharp `1px` dark outer hairline, `1px` inner white glass rim, upper half-height curved gloss highlight, subtle vertical glass separators.
4. **Navigation Buttons:** Authentic mid-2000s glossy gel/glass buttons with clear upper white specular reflection, glowing cerulean/emerald bottom inner caustic bounce, and crisp embossed white/deep-navy label (distinct from flat 2020s rounded pills).
5. **Section Headers:** Translucent frosted-glass title bars with diagonal Aero glass light-streaks, crisp inner white hairline bevel, glossy skeuomorphic 24×24 icon overlapping the left edge, and subtle engraved text shadow.
6. **Content Panels:** True Windows Aero nine-slice glass window frames — semi-translucent frosted glass outer bezel (`6–10px` thick with specular diagonal sheen + double hairline border + soft ambient outer shadow) framing a crisp, ultra-readable luminous white/ice-tinted inner content sheet.
7. **Tables:** Clean luminous glass-header data tables with soft sky-blue glossy column headers, faint aqua hairline row dividers, and glossy hover selection bar (like Windows Vista Explorer details view).
8. **Forms:** Clean humanist-sans form layout with glossy gel submit buttons, subtle luminous blue focus halos, and clear skeuomorphic field icons.
9. **Input Fields:** Crisp white recessed glass well with soft inner top shadow, `#89b5d6` outer border, glowing cyan-blue Vista focus rim (`#3c9ee7`), subtle `3px` glass corner radius.
10. **Select Menus:** Glossy glass-capped dropdown box with raised Aqua-blue specular chevron cap on the right edge.
11. **Scrollbars:** Translucent liquid-blue glass track with glossy pill-tube gel thumb displaying a crisp longitudinal white highlight strip.
12. **Checkboxes:** Glossy recessed 3D square glass tile (`2px` radius) with bright emerald/aqua gel checkmark and specular top highlight.
13. **Radio Buttons:** Glossy recessed 3D glass sphere well with luminous aqua-blue crystal orb center when selected.
14. **Dialog Windows:** Authentic Windows Vista/7 Aero frosted-glass dialog window — wide translucent glass border with diagonal specular reflections, glowing red/glass close button capsule in top-right title bar, white inner sheet, and subtle gray-blue bottom action bar with glossy bevelled buttons.
15. **Context Menus:** Luminous translucent frosted-white popup with left icon gutter, glossy sky-blue hover highlight bar with crisp inner glass rim.
16. **Tooltips:** Soft luminous glass/ivory Vista balloon tooltip with glossy top sheen, crisp thin sky-blue border, and soft drop shadow.
17. **Status Bars:** Subtle translucent Aero glass footer strip at window bottoms displaying glossy mini-status icons and crisp humanist text.
18. **Loading Indicators:** Glossy spinning Aqua/Aero glass ring with specular light highlight or luminous green Vista-style shimmering progress sweep.
19. **Progress Indicators:** Classic Windows Vista glowing emerald-green translucent glass bar with continuous horizontal specular sheen pulse inside a crisp recessed glass channel.
20. **Icons:** Rich photorealistic glossy skeuomorphic raster icons (glass globe, glossy envelope, crystal star, shiny padlock, translucent user bust, green orb) — zero flat minimal line icons.
21. **Graphical Badges:** Glossy glass orbs, refractive crystal shields, and metallic-rimmed skeuomorphic rank crests (NOT flat modern rounded chips).
22. **Decorative Separators:** Luminous thin aqua-glass reflection line fading transparently at both ends, or subtle dewy leaf/water-droplet flourish divider.
23. **Footer Compositions:** Translucent oceanic glass dock bar anchored cleanly over subtle sunlit underwater caustics and soft bokeh reflections.
24. **Website Density:** Balanced mid-2000s desktop-portal clarity (~980–1060px centered glass composition), structured multi-pane Windows/portal layout with crisp visual separation between frosted glass outer frames and high-contrast inner reading sheets.
25. **Typography Hierarchy:** Authentic humanist sans-serif (`Plus Jakarta Sans` / `Segoe UI` / `Frutiger`-inspired humanist stacks) — crisp, friendly, clean contrast (`#0d2a42` on luminous reading sheets, crisp shadowed white on deep cerulean glass bars).
26. **Link Styling:** Crisp ocean blue `#0066cc`, hover bright cerulean `#0099ff` with subtle underline, visited deep sapphire `#3b4fa8`.
27. **Hover & Pressed States:** Windows Aero luminous inner glass glow bloom on hover (brightening lower cyan caustic + outer sky halo), tactile downward glossy glass press on active.
28. **Animated Graphical Elements:** Gentle diagonal specular sheen gliding across glass title bars, slowly drifting backlit bokeh/water-caustic shimmer, realistic rising translucent bubbles (rendered/composited — never flat vector circles).

---

### 3.4 Metro Pulse (~2005–2010 Frutiger Metro / Vectorflourish — Strictly Black, Dark Green & Light Green)
1. **Website Header:** Bold, high-impact black & dark-emerald editorial header exploded across by sweeping **light-green (`#7dff3a` / `#4ce024`) and dark-green (`#115c26` / `#0a3a18`)** Vectorflourish botanical vines, concentric circles, halftone dot bursts, diagonal stripes, and stylized urban skyline silhouettes.
2. **Graphical Logo:** Bold mid-2000s geometric/editorial wordmark (`PROJECT SPACE`) interlocked with curling vector tendrils, directional arrows, and glowing lime-green halftone flare.
3. **Navigation Bar:** Sharp angular black-and-dark-green editorial menu strip with diagonal 45° sliced dividers, bold uppercase/geometric labels, and vibrant lime-green directional arrow indicator on the active tab.
4. **Navigation Buttons:** Crisp rectangular or diagonally chamfered graphic blocks (strictly black, dark green, light green — zero rounded pills, zero off-palette colors) with halftone hover fills and sharp arrow glyphs.
5. **Section Headers:** High-contrast graphic banners built from black & dark-green diagonal ribbons, embedded halftone fades, concentric ring bursts, and curling vector flourishes extending seamlessly past the header edge into adjacent framing.
6. **Content Panels:** Crisp editorial black/charcoal frames (`#0a0e0b` / `#101712`) edged with sharp `1–2px` dark-green (`#1f6e33`) and bright light-green (`#76ff33`) accent rules, square or angled corners, and dense corner-hugging Vectorflourish clusters anchored directly onto panel borders.
7. **Tables:** Sharp high-contrast editorial listing tables with bold black/dark-green headers, crisp `1px` dark-emerald grid lines, bright lime-green tabular highlights, and clean rhythmic row alternation.
8. **Forms:** Tight graphic-editorial forms with bold geometric labels, crisp black fields with lime-green focus rules, and sharp angular submit buttons.
9. **Input Fields:** Matte black `#060907` rectangular fields with `1px` `#287a3d` border, crisp `#e9ffe8` text, brightening to sharp `#7dff3a` border + subtle halftone corner accent on focus (`0px` radius).
10. **Select Menus:** Sharp rectangular black dropdown with a vibrant dark-green/light-green directional chevron block.
11. **Scrollbars:** Minimal dark-charcoal track with sharp rectangular bright-green thumb and diagonal graphic grip lines.
12. **Checkboxes:** Crisp square `#080c09` box with `#2d8a45` border and bold geometric `#7dff3a` vector check/fill.
13. **Radio Buttons:** Concentric black & light-green target rings (echoing Frutiger Metro concentric-circle motif).
14. **Dialog Windows:** Sharp-edged black editorial popup framed by dark-green double rules, a diagonal lime-green vectorflourish title banner, and an angular `[X]` button.
15. **Context Menus:** Crisp matte-black popup (`1px` `#4ce024` frame) with sharp left directional chevron and inverted light-green-on-black active highlight.
16. **Tooltips:** Crisp bright light-green (`#7dff3a`) callout tag with bold black geometric text and sharp directional pointer triangle.
17. **Status Bars:** Compact black editorial ticker bar featuring subtle green sound-wave bars, directional `>>>` chevrons, and crisp metadata.
18. **Loading Indicators:** Crisp monochrome-green animated equalizer wave, rotating concentric vector rings, or sweeping directional chevron sequence (`>>>`).
19. **Progress Indicators:** Sharp rectangular dark-green channel filled with bright lime-green diagonal-striped graphic bars.
20. **Icons:** Bold crisp mid-2000s black/dark-green/light-green vector silhouette & geometric emblem icons (headphones, speaker, vinyl/disc, directional arrow, urban tower, vine leaf, chat speech bubble).
21. **Graphical Badges:** Sharp rectangular or ribbon-cut editorial badges in black/dark-green/light-green with halftone texture — zero modern rounded pills, zero unrelated magenta/cyan/yellow accents.
22. **Decorative Separators:** Integrated horizontal vectorflourish vine-and-halftone dividers with concentric circle nodes and directional arrows.
23. **Footer Compositions:** Full-width deep-black urban silhouette & rising green vectorflourish horizon anchoring the bottom of the page.
24. **Website Density:** Energetic, editorial mid-2000s music/design portal density (~980–1060px composition) with bold graphic rhythm, diagonal motion lines, and large interconnected background flourishes linking sections together.
25. **Typography Hierarchy:** Bold mid-2000s geometric/humanist display headings (`Syne` / `Space Grotesk` / `Inter` ExtraBold tight-tracked) paired with crisp legible sans-serif body (`Inter` / `Work Sans`), strictly high-contrast white/mint-white on deep black/forest surfaces.
26. **Link Styling:** Crisp bright light-green `#80ff44`, visited muted sage-emerald `#5fb86c`, hover bright white with sharp green underline/arrow.
27. **Hover & Pressed States:** Instant high-contrast graphic inversion (black-on-lime swap, diagonal stripe slide, arrow nudge).
28. **Animated Graphical Elements:** Directional graphic ribbons sliding smoothly, green sound-wave equalizer pulses, subtle concentric ring ripples, halftone shimmer (respecting reduced motion).

---

### 3.5 Sugar.exe (~2000–2006 Japanese Kirakira / Sozai-ya / Purikura / Keitai Deco-Den)
1. **Website Header:** Rich decorative Japanese personal-web header framed in scalloped white eyelet lace, pastel strawberry-cream gingham, shimmering pearl strands, twinkling pixel hearts/sparkles, and a cute original non-Sanrio character illustration leaning directly over the top title banner.
2. **Graphical Logo:** Hand-crafted glossy pastel/pearl bubble-lettered wordmark (`Project Space` with tiny pixel hearts, chrome-silver heart charm, ribbon bow, and dainty kirakira star glints).
3. **Navigation Bar:** Authentic early-2000s Japanese sozai-ya **image-based navigation strip** — individual decorative scalloped/lace-trimmed pastel square-oval buttons with tiny 12×12 pixel icons (heart, envelope, star, ribbon, diary, teddy/paw) and crisp dotted inner stitching.
4. **Navigation Buttons:** Cute tiled-lace or glossy-candy bordered image buttons with white dashed stitching, tiny pink pixel-heart hover swap, and dainty pressed bounce (NOT flat modern Bootstrap/Tailwind pills).
5. **Section Headers:** Decorative graphical title bars (`26–30px`) featuring pastel gingham/stripe fills, scalloped lace bottom trim, tiny pixel ribbon bows on left & right ends, and original cute pixel mini-icons.
6. **Content Panels:** Nine-slice scalloped white-lace & dotted-stitch frames (`border-image` lace trim, crisp `#f090bc` outer border, inner dashed white/pink stitch border, creamy white `#fffcfe` reading box) with hanging beaded phone charms and small character stickers anchored directly to frame corners and crests.
7. **Tables:** Cute pastel bordered diary/BBS tables with alternating `#ffffff` / `#fff2f8` rows, dotted `#f2a8cb` inner dividers, and tiny pixel-heart row bullets.
8. **Forms:** Compact Japanese personal-web guestbook/profile form layout with cute pixel bullet labels, dotted pastel input borders, and glossy heart/ribbon image submit buttons.
9. **Input Fields:** Crisp white `#ffffff` fields with `1px` dotted or scalloped-pink border (`#df78aa`), soft pastel inner shadow, cute pixel cursor/focus halo.
10. **Select Menus:** Pastel-pink bordered rectangular dropdown with a cute white/pink heart-arrow toggle square.
11. **Scrollbars:** Authentic 2001–2005 IE/Japanese-web custom pastel scrollbar (pale strawberry-milk track `#ffe6f2`, glossy baby-pink thumb `#ff9ec9` with white highlight border and pink arrow caps).
12. **Checkboxes:** Cute crisp `14×14px` pastel-pink bordered square filled with a tiny crisp pixel heart or berry check when selected.
13. **Radio Buttons:** Dainty pearl-rimmed circular button filling with a shiny pink gem/heart center.
14. **Dialog Windows:** Authentic kawaii mini popup window — scalloped pastel-pink title bar with pixel heart/ribbon icon, pearl-beaded border, cute square `[×]` bow button, creamy white body, and decorative lace-trimmed action buttons.
15. **Context Menus:** Dainty lace-edged creamy-white menu with dotted pink inner rule, pixel-heart bullets, and soft cotton-candy hover highlight.
16. **Tooltips:** Cute pastel-cream sticker note with `1px` dotted rose border, tiny corner sparkle pixel, and dark-plum readable text.
17. **Status Bars:** Cute bottom diary/marquee-inspired status strip (`★ Online Members · Pixel Counter ★` without intrusive scrolling marquee motion) featuring crisp pixel star dividers.
18. **Loading Indicators:** Animated pixel-art bouncing ribbon heart, twinkling 6-frame kirakira glitter cluster, or hopping mini pixel bunny/kitten sprite.
19. **Progress Indicators:** Pastel ribbon trough filled with repeating crisp pixel hearts or shimmering pink-pearl candy segments.
20. **Icons:** Crisp original 14×14 / 16×16 Japanese sozai-ya pixel icons (pixel hearts, ribbon bows, strawberries, star wands, envelopes with heart seals, diary books, camera/purikura, keychains) — zero generic modern vector icons or system emojis.
21. **Graphical Badges:** Authentic `88×31` Japanese link-banner (`バナー`) pixel buttons, rhinestone heart stamps, and scalloped sticker badges — zero modern SaaS pill tags.
22. **Decorative Separators:** Authentic Japanese sozai-ya horizontal pixel-art dividers (repeating pixel lace ribbon, tiny pixel hearts & pearls chain, mini twinkling star line).
23. **Footer Compositions:** Scalloped lace footer band bordered by a repeating pixel-heart & pearl garland, original cute 88×31 banners, and crisp dark-plum links.
24. **Website Density:** Cozy, richly decorated, diary/BBS-dense early-2000s Japanese personal-site feel (~880–960px centered layout) where lace frames, dividers, and characters hug content containers closely without sparse SaaS margins.
25. **Typography Hierarchy:** Crisp rounded Japanese-web sans (`M PLUS Rounded 1c` + crisp pixel/small-size headings) with strict dark-plum `#4d0f31` text on light creamy/white panels ensuring WCAG AA/AAA readability over every pastel surface.
26. **Link Styling:** Crisp berry-rose `#b01866`, visited lavender-plum `#73329c`, hover bright hot-pink `#e61e7d` with dotted underline (`border-bottom: 1px dotted`).
27. **Hover & Pressed States:** Classic sozai-ya playful micro-shift (`1px` nudge, pixel heart switches pink → sparkling gold/white, subtle glitter twinkle on button hover).
28. **Animated Graphical Elements:** Authentic multi-frame twinkling pixel kirakira glitter, gently swaying beaded phone-strap charm (`Puru` bunny keychain hanging from a panel corner), blinking pixel hearts, and animated pixel dividers (all freeze cleanly under reduced motion). **Zero Sanrio IP** — strictly original mascots (**Mochimimi** pastel kitten & **Puru** lop-eared bunny) refined to interact naturally with section frames.
