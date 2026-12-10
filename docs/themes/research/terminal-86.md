<!-- Preserved verbatim historical research dossier for theme "terminal-86" (Phase 9.5). Verification status distinguishes directly fetched pages from search-index extracts and fetch-limited/offline archives. -->

# PART II: TERMINAL 86 (`terminal-86`)
**Scope:** Authentic monochrome CRT & retro computing terminals (1978–1992): DEC VT100/VT220, IBM 5151 & Monochrome Display Adapter (MDA), green phosphor (P39/P31/P1) & amber P3 phosphor CRT ergonomics, ANSI X3.64 / ECMA-48 & CP437 box-drawing/semigraphics, BBS / FidoNet / Teletext (Ceefax) / Minitel, and Norton Commander / Borland Turbo Vision / MS-DOS TUI conventions — with restrained scanlines and calm cursor motion free of eye-straining flicker.

> **Critical Historical Fact-Check Discovered During Research:** While the user brief mentions "IBM 5151 green P31 phosphor & amber P3 phosphor monitors", primary hardware records (`T8-08`, `T8-09`, `T8-12`) confirm that the **IBM 5151 Monochrome Display (1981) specifically used JEDEC `P39` high-persistence green phosphor** (chosen to suppress flicker at its 50 Hz vertical refresh rate, causing iconic trailing persistence), whereas **`P31` (`GH`, ZnS:Cu)** was a shorter-persistence yellowish-green phosphor used in oscilloscopes and many non-IBM monochrome monitors, **`P1` (`GJ`, 525 nm)** was classic green CRT phosphor, and **`P3` (602 nm)** was the standard amber phosphor (e.g., Wyse WY-50/WY-60 amber variants and Zenith/European ergonomic terminals). Incorporating this verified distinction makes `terminal-86` authentically accurate down to the phosphor physics!

---

## 1. Verified Reference Catalogue (`T8-01` – `T8-35`)

| ID | Title | Verified URL | Date / Era | Type | Key Visual Characteristics | Licensing Note |
|---|---|---|---|---|---|---|
| **T8-01** | Computer History Museum DEC Timeline: *VT100* | http://archive.computerhistory.org/resources/text/DEC/dec.digital_(DEC)_timeline_1957-1997.102630354/1978-3.htm | Aug 1978 | Museum Timeline Archive | Documents DEC’s first ANSI-compliant video terminal and de facto industry standard. | Archival historical record (CHM); citation only. |
| **T8-02** | Wikipedia: *VT100* | https://en.wikipedia.org/wiki/VT100 | Aug 1978 | Hardware History Entry | 12" CRT, `80×24` or `132×14` columns, Intel 8080 CPU, ANSI X3.64 escape codes, smooth scrolling, bold/underline/reverse-video/double-width lines, box-drawing graphics. | CC BY-SA 4.0 text. |
| **T8-03** | VT100.net: *VT220 Programmer Reference Manual, Ch. 1: Terminal Overview* | https://vt100.net/docs/vt220-rm/chapter1.html | Nov 1983 | Primary Hardware Manual (WebFetch verified) | Exact display geometry: `24×80` (`800×240 px`, `7×10` dot matrix in `10×10` cell) or `24×132` (`1188×240 px`); 5 character sets, downloadable soft fonts, reverse video, underline, bold, double-height/width lines. | Preserved DEC technical manual; technical specification facts are uncopyrightable. |
| **T8-04** | VT100.net / Richard Shuford: *DEC Video Terminals — The VT100 and its Successors* | https://vt100.net/shuford/terminal/dec.html | 1978–1995 | Technical Archive Essay | Traces ANSI X3.64 (late 1977) through VT100, VT102, VT220, and VT240/241 ReGIS/Sixel terminals. | Archived technical documentation; reference only. |
| **T8-05** | Wikipedia: *VT220* | https://en.wikipedia.org/wiki/VT220 | Nov 1983 | Hardware History Entry | Compact monochrome 12" CRT with iconic LK201 keyboard, international DEC Multinational Character Set (MCS), available in green, amber, or white phosphor tubes. | CC BY-SA 4.0 text. |
| **T8-06** | CHM Bitsavers: *Datapro Reports — Display Terminals: Market Overview* (PDF) | http://bitsavers.computerhistory.org/pdf/datapro/alphanumeric_terminals/Datapro_C25-010_199106.pdf | June 1989 / June 1991 | Primary Industry Report | Confirms nearly 80% of asynchronous terminals emulated DEC VT100 / ANSI X3.64; documents dominance of DEC, Wyse (~50% independent market), TeleVideo, and ADDS. | Copyrighted McGraw-Hill historical report archived on Bitsavers; factual reference only. |
| **T8-07** | CHM Bitsavers: *Datapro Reports — Wyse Technology Display Terminals* (PDF) | http://bitsavers.computerhistory.org/pdf/datapro/alphanumeric_terminals/Datapro_C25_Wyse.pdf | Late 1980s | Primary Hardware Spec Sheet | Documents Wyse WY-50, WY-60 (green, amber, or paper-white characters; 7 pages display memory; VT100/IBM PC emulation), WY-75 (VT100), and WY-85 (VT220). | Archival industry report; factual reference only. |
| **T8-08** | Computer History Museum Catalog: *IBM 5151 Monochrome Monitor* | https://www.computerhistory.org/collections/catalog/102689954 | 1981 (unit dated Oct 1982) | Museum Artifact Record (WebFetch verified) | Physical artifact record (`102689954`): 14¾"×10⅝"×14" industrial beige chassis, 19 lb CRT, iconic companion to the IBM PC 5150. | CHM catalog metadata; artifact photography © CHM. |
| **T8-09** | Wikipedia: *IBM 5151* | https://en.wikipedia.org/wiki/IBM_5151 | 1981 | Hardware History Entry | **Crucial spec:** 11.5" etched anti-glare CRT, `720×350` TTL resolution, `50 Hz` vertical / `18.432 kHz` horizontal scan, **high-persistence `P39` green phosphor** (3 brightness states: off, normal, bright). | CC BY-SA 4.0 text. |
| **T8-10** | Wikipedia: *IBM Monochrome Display Adapter (MDA)* | https://en.wikipedia.org/wiki/IBM_Monochrome_Display_Adapter | 1981 | Video Standard Spec | Text-only `80×25` display with ultra-crisp `9×14` character cells (`7×11` glyph + spacing), fixed ROM CP437 characters, hardware attributes: normal, underline, bright (bold), reverse video, blinking. | CC BY-SA 4.0 text. |
| **T8-11** | Wikipedia: *Monochrome monitor* | https://en.wikipedia.org/wiki/Monochrome_monitor | 1960s–1980s | Hardware Survey | Compares `P1` green, `P3` amber (adopted widely in 1980s ergonomics to reduce blue-light glare), and `P4` page-white phosphors; explains burn-in, afterglow ghosting, and Hercules `720×348` monochrome graphics. | CC BY-SA 4.0 text. |
| **T8-12** | Wikipedia: *Phosphor* | https://en.wikipedia.org/wiki/Phosphor | JEDEC Standard | Physics / Optical Reference | Spectral & persistence table: `P1` (`GJ`, 525 nm green, 1–100 ms), `P3` (602 nm yellow/amber, ~13 ms medium), `P31` (`GH`, ZnS:Cu yellowish-green, 0.01–1 ms short/medium). | CC BY-SA 4.0 text. |
| **T8-13** | Internet Archive: *BYTE Magazine Vol. 8 No. 11: "Inside the IBM PC"* | https://archive.org/stream/byte-magazine-1983-11-rescan/1983_11_BYTE_08-11_Inside_the_IBM_PC_djvu.txt | Nov 1983 | Period Magazine Archive | Contemporary 1983 developer perspective praising IBM monochrome display’s superior text crispness over CGA color, reverse-video comfort toggles, and reduced eyestrain ergonomics. | Archival magazine scan (Internet Archive); historical citation only. |
| **T8-14** | Unicode Consortium: *Official Microsoft CP437 to Unicode Mapping Table* (`CP437.TXT`) | https://www.unicode.org/Public/MAPPINGS/VENDORS/MICSFT/PC/CP437.TXT | 1996 (mapping 1981 ROM) | Official Encoding Standard | Authoritative hex mapping of CP437 shade blocks (`0xB0` ░, `0xB1` ▒, `0xB2` ▓) and single/double box-drawing glyphs (`0xB3–0xDA`) to Unicode `U+2500–U+2593`. | Open technical mapping table (Unicode Consortium / Microsoft). |
| **T8-15** | Wikipedia: *Code page 437* | https://en.wikipedia.org/wiki/Code_page_437 | 1981 | Character Encoding Entry | Documents original IBM PC hardware ROM 256-glyph set (OEM-US / PC-8): 95 printable ASCII + 33 graphic control-code glyphs + 128 extended box-drawing, block-shading, math, and accented glyphs. | CC BY-SA 4.0 text. |
| **T8-16** | Wikipedia: *Box-drawing characters* | https://en.wikipedia.org/wiki/Box-drawing_characters | 1978–1990s | Typography / Semigraphics Spec | Compares DOS CP437 single/double/mixed box-drawing glyphs, Unix/BBS VT100 `ESC ( 0` line-drawing, and Teletext `2×3` mosaic blocks; explains strict monospace cell-connection requirements. | CC BY-SA 4.0 text. |
| **T8-17** | Wikipedia: *DEC Special Graphics* | https://en.wikipedia.org/wiki/DEC_Special_Graphics | 1978 | Character Set Spec | 7-bit VT100 alternate line-drawing character set toggled via `ESC ( 0` / `ESC ( B` for drawing forms and menus on serial terminals without 8-bit CP437. | CC BY-SA 4.0 text. |
| **T8-18** | INT 10h: *The Ultimate Oldschool PC Font Pack (v2.2)* | https://int10h.org/oldschool-pc-fonts/ | 2016–2020 (preserving 1981–1992 ROMs) | Open Font Preservation (WebFetch verified) | 200+ pixel-accurate & CRT-aspect-corrected `.ttf`/`.woff` reproductions of DOS/BIOS/MDA/EGA/VGA hardware fonts (IBM, Wyse, Compaq, Tandy). | **CC BY-SA 4.0** — legally usable with attribution & ShareAlike compliance (or check Project Space CSP `font-src 'none'` for sandbox). |
| **T8-19** | INT 10h: *Oldschool PC Font Pack — Font Index* | https://int10h.org/oldschool-pc-fonts/fontlist/ | 1981–1990 hardware ROMs | Technical Font Specimen Index | Documents non-square CRT pixel aspect ratios (`5:6`, `3:4`, `4:3`) and exact cell grids: IBM BIOS `8×8`, IBM MDA `9×14`, EGA `8×14`/`9×14`, and iconic VGA `9×16`. | **CC BY-SA 4.0** (INT 10h / VileR). |
| **T8-20** | INT 10h: *Olympiad: IBM Prototype Fonts Unearthed* | https://int10h.org/blog/2016/03/olympiad-ibm-prototype-fonts-unearthed/ | Dec 1983–Mid 1985 (published 2016) | Primary Historical Artifact Study | Archival recovery of 25 IBM Austin floppies showing bitmap type design (`9×20` Austin, `8×14` EGA) for the IBM RT PC (`6150`) workstation. | Research/blog archive by VileR; check license per font artifact. |
| **T8-21** | Wikipedia: *ANSI escape code* | https://en.wikipedia.org/wiki/ANSI_escape_code | 1970s–1980s (ANSI X3.64 / ECMA-48) | Protocol Standard Entry | In-band `ESC [` (`CSI`) signaling for cursor movement, screen clearing, and SGR attributes (bold, underline, inverse, 16-color palette). | CC BY-SA 4.0 text. |
| **T8-22** | Wikipedia: *ANSI.SYS* | https://en.wikipedia.org/wiki/ANSI.SYS | 1983 (MS-DOS 2.0+) | OS Driver History | Documents DOS `ANSI.SYS` CSI subset (`CUU/CUD/CUF/CUB`, `CUP`, `ED/EL`, `SGR 0..47`), 16 foreground / 8 background colors, and BBS terminal emulation usage. | CC BY-SA 4.0 text. |
| **T8-23** | 16colo.rs: *ACiD Productions Group Archive* | https://16colo.rs/group/acid | Sept 1990–1992+ | Primary ANSI Art Archive (WebFetch verified) | Preserves original 1990–1992 monthly artpacks (`acid_a-d`, `acdu1190`, `acdu0692`–`acdu1292`), showcasing CP437 shade-gradient lettering, double-line frames, and 16-color BBS banners. | Archival preservation of individual scene artists’ works — study structural conventions only, do not copy packs. |
| **T8-24** | 16colo.rs: *1992 ANSI Art Packs Index* | https://16colo.rs/year/1992/ | 1992 | Primary ANSI Art Index | Index of 1992 scene releases (`aaa-vol2`, `acdu0692`–`acdu1292`, `ansitoon`, `anssmp50`), demonstrating peak pre-Web BBS graphic typography. | Individual artist rights preserved by archive; study only. |
| **T8-25** | 16colo.rs: *iCEPACK November 1992 Release NFO (`ICE11-92.NFO`)* | https://16colo.rs/pack/icepk-11/ICE11-92.NFO | Nov 1992 | Primary Period `.NFO` Document | Authentic 1992 BBS release-note conventions: fixed 80-column text layout, block-character group banners, memberlists, and greeting logs. | Scene archival artifact; reference stylistic structure only. |
| **T8-26** | Textfiles.com: *Ian Davis's TheDraw Documentation* | http://etext.textfiles.com/computers/DOCUMENTATION/thedraw.txt | 1986–1993 | Primary Software Manual | Manual for the pioneering 1986 DOS ANSI/ASCII screen editor (`80×50` canvas, ANSI animation, BBS screen export) that defined BBS banner design. | Historical shareware manual archived at textfiles.com. |
| **T8-27** | Textfiles.com: *ACiDDraw v1.2 Documentation* | http://web.textfiles.com/software/aciddraw.txt | 1994–1995 | Primary Software Manual | Documents box-drawing header framing (`³ Introduction ³ / ÀÄÄÄÙ` in raw CP437), VGA viewing, multi-page editing, and iCE Color (disabling blink bit for 16 background colors). | Historical freeware documentation archived at textfiles.com. |
| **T8-28** | Textfiles.com: Michael A. Hargadon Thesis, *"Like City Lights, Receding: ANSi Artwork and the Digital Underground, 1985–2000"* | http://pdf.textfiles.com/academics/mhargadon-thesis.pdf | 1985–2000 (academic thesis) | Academic Thesis (PDF) | Comprehensive scholarly history of FidoNet (1984, peaking at ~35,000 nodes), Echomail/Netmail, TheDraw (1986), ACiD/iCE artpacks, and transition from 80×25 BBS menus to long-scroll ANSI canvases. | Academic thesis copyright (Michael A. Hargadon); scholarly citation only. |
| **T8-29** | Textfiles.com: *Artscene Artpacks Archive* | http://artscene.textfiles.com/artpacks/ | Early 1990s | Archival Portal | Curated preservation of BBS monthly `.ZIP` artpacks explaining how dial-up couriers distributed ANSI/ASCII art across boards globally. | Historical archive portal (Jason Scott / textfiles.com). |
| **T8-30** | Textfiles.com: *FidoNet — Technology, Use, Tools, and History* | http://www.textfiles.com/bbs/FIDONET/JENNINGS/HISTORY/history.html | 1984–1986 | Primary Network History | Traces Tom Jennings’s 1984 MS-DOS Fido BBS store-and-forward mail exchange, "National Mail Hour", and the Oct 1986 `zone:net/node.point` addressing hierarchy. | Historical archival text; factual reference. |
| **T8-31** | Internet Archive: Jason Scott, *BBS: The Documentary* | https://archive.org/details/BBS.The.Documentary/ | 2005 (covering 1978–1995) | Documentary Archive (WebFetch verified) | 8-episode oral/visual history of dial-up BBSes, SysOp culture, FidoNet politics, ANSI artscene, and monochrome/color dial-up terminal screens. | **CC BY-SA 3.0 US** (explicitly verified via WebFetch!). |
| **T8-32** | Internet Archive: *Norton Commander 1.0 IBM PC Floppy Image* | https://archive.org/details/000219-NortonCommander10 | May 1986 | Primary Software Artifact | John Socha / Peter Norton Computing’s seminal 1986 dual-pane Orthodox File Manager: side-by-side CP437 framed directory panels, bottom `F1`–`F10` function-key bar, monochrome-compatible layout. | Copyrighted commercial software preserved for archival study; generic dual-pane/function-bar TUI conventions are industry-standard patterns. |
| **T8-33** | Wikipedia: *Borland Turbo Vision* | https://en.wikipedia.org/wiki/Turbo_Vision | 1990 (C++ PD ~1997) | TUI Framework History | Codified the golden-age DOS TUI widget vocabulary: top menu bar with highlighted Alt-mnemonics, overlapping double-bordered windows with shadow drops (`░` / dark attributes), `[ OK ]` / `[ Cancel ]` brackets, radio `(•)` & check `[X]` controls, bottom status bar. | CC BY-SA 4.0 text; Borland C++ Turbo Vision source released to Public Domain ~1997. |
| **T8-34** | Computer History Museum Revolution: *Minitel* | https://www.computerhistory.org/revolution/the-web/20/379/2117 | 1981–1982 (service to 2012) | Museum Exhibit Record | Telic Alcatel French Teletel videotex terminal: compact 9" monochrome greyscale CRT (`40×25` videotex cells), mosaic semigraphics, bold double-height directory headings, inverted key prompts (`ENVOI`, `SUITE`, `RETOUR`). | CHM exhibit metadata; photo © Mark Richards. |
| **T8-35** | Wikipedia: *Teletext character set* (World System Teletext / Ceefax) | https://en.wikipedia.org/wiki/Teletext_character_set | 1974–1992+ (ETS 300 706) | Broadcast Display Standard | `40×24` broadcast information grid, `2×3` contiguous/separated mosaic semigraphic blocks, 7-color + black primaries, double-height header rows, 3-digit page-index navigation (`P100`). | CC BY-SA 4.0 text; ETS 300 706 open technical standard. |

---

## 2. Historical Context & Timeline

Terminal 86 spans the **14-year golden era of character-cell computing (1978–1992)**, moving from serial mainframe video display terminals to structured desktop TUIs and dial-up civic networks:

1. **1978–1981 — The ANSI Terminal & Crisp Monochrome Business Standard:**
   - **Aug 1978:** DEC introduces the **VT100** (`T8-01`, `T8-02`), adopting the late-1977 **ANSI X3.64** control standard (`T8-04`, `T8-21`) and DEC Special Graphics line-drawing (`T8-17`). Over 6 million VT-series terminals and millions of emulators follow (`T8-06`).
   - **1981:** IBM launches the IBM PC 5150 paired with the **Monochrome Display Adapter (MDA)** (`T8-10`) and **IBM 5151** 12" CRT (`T8-08`, `T8-09`). Rather than fuzzy color RF output, MDA delivers razor-sharp `9×14` character cells (`720×350` grid) using **Code Page 437** (`T8-14`, `T8-15`) and **high-persistence `P39` green phosphor**, proving monochrome text could be crisp, calm, and legible for 8-hour workdays (`T8-13`).
2. **1981–1984 — Videotex Mass Networks & Amber Ergonomics:**
   - **1981–1982:** France’s PTT rolls out **Minitel** (`T8-34`) nationwide alongside the UK’s **BBC Ceefax** Teletext (`T8-35`, started 1974, expanded across the 1980s)—teaching millions of non-programmers structured `40`-column menu navigation, inverted action prompts, and mosaic semigraphics.
   - **Nov 1983:** DEC introduces the **VT220** (`T8-03`, `T8-05`), followed closely by **Wyse WY-50 / WY-60 / WY-75 / WY-85** (`T8-07`), popularizing **P3 amber phosphor** (`602 nm`, `T8-11`, `T8-12`)—widely favored in European and enterprise ergonomics for low blue-light glare and warm contrast.
   - **1984:** Tom Jennings connects MS-DOS Fido BBS nodes into **FidoNet** (`T8-28`, `T8-30`), establishing store-and-forward `Netmail` and `Echomail` (1986) across `zone:net/node.point` addresses.
3. **1986–1992 — Structured Desktop TUIs & The BBS ANSI Artscene:**
   - **May 1986:** John Socha releases **Norton Commander 1.0** (`T8-32`), inventing the dual-pane Orthodox File Manager with CP437 double-line frames, highlighted selection bars, and the iconic bottom `F1`–`F10` function-key strip. The same year, Ian Davis releases **TheDraw** (`T8-26`), igniting BBS ANSI banner and menu design.
   - **1990–1992:** Borland ships **Turbo Vision** (`T8-33`), and Microsoft ships `EDIT.COM` (MS-DOS 5.0, 1991), perfecting character-cell pull-down menus, keyboard mnemonic accelerators (`Alt+F`), bracketed buttons (`[ OK ]`), and character-cell drop shadows (`░`). Concurrently, **ACiD Productions** (Sept 1990) and **iCE** (`T8-23`–`T8-25`, `T8-28`, `T8-29`) elevate CP437 block-shading (`░▒▓█`) and ANSI color into a mature visual language before the World Wide Web’s 1994–1995 ascendancy.

---

## 3. Distinct Visual Motifs, Materials, Lighting, Composition

- **Core Visual Motifs:**
  - **Strict Character-Cell Grid Geometry:** Every rule, panel, scrollbar, progress bar, and shadow snaps cleanly to an aligned monospace column/row grid (`80`-column aesthetic rhythm on desktop; fluid clean reflow on narrow `375px` mobile viewports without breaking box alignment).
  - **CP437 & VT100 Semigraphics (`T8-14`, `T8-16`, `T8-17`):** Double-line outer frames (`╔═╗║╚═╝`), single-line inner dividers (`┌─┐│└─┘`), mixed T-junctions (`╠═╣`, `╟─╢`), shade ramps (`░ ▒ ▓ █`) for subtle headers, scrollbars, and Turbo Vision drop-shadows.
  - **Hardware Text Attributes (`T8-03`, `T8-10`):** Authentic monochrome hierarchy relies on **4 luminance/inversion states**, not arbitrary rainbow colors: *Dim/Muted* (grid lines, metadata), *Normal* (body text), *Bright/Bold* (headings, active labels), *Reverse Video* (selected row, active tab, keycap badge, cursor block), plus *Underline* for links/hotkeys.
  - **Function-Key & Status Strips:** Bottom `F1 Help | F2 Menu | F3 View ...` command bar (`T8-32`) and top single-line system status bar (`NODE 1:234/56 · 2400 BAUD · VT220 · ONLINE`, `T8-30`).
- **Materials & Physicality:**
  - Deep matte dark-glass CRT phosphor substrate—**never pure `#000000` harsh void**, but physically grounded dark-tinted CRT glass (`#0A110C` deep phosphor green-black, `#120D07` warm amber-charcoal, or `#0B1020` cobalt-blue DOS TUI canvas) with etched anti-glare matte finish (`T8-09`).
  - Subtle **chassis bezel framing** (optional on outer container): warm industrial putty/beige (`#C9C2B2`, IBM 5151 / VT220 hardware shell `T8-08`) or charcoal matte aluminum.
- **Lighting & Phosphor Palettes (Physically Grounded via `T8-09`, `T8-11`, `T8-12`):**
  - *IBM 5151 `P39` / `P31` Green Phosphor:* Substrate `#08110B`, Dim `#1F5C35`, Normal `#39C46B`, Bright/Highlight `#8CFFAD` (restrained phosphor bloom: `0 0 6px rgba(57, 196, 107, 0.22)` — legible without halo blur).
  - *Ergonomic `P3` Amber Phosphor (`602 nm`):* Substrate `#140E07`, Dim `#7D4D14`, Normal `#E89B2D`, Bright/Highlight `#FFD27D` (highest long-session reading comfort; low blue-light glare `T8-11`).
  - *Page-White `P4` / Minitel Monochrome:* Substrate `#111317`, Dim `#6E7681`, Normal `#D8DEE9`, Bright `#FFFFFF` (with subtle cyan/greyscale videotex accents).
  - *Norton Commander / Turbo Vision Cobalt-Cyan TUI (`T8-32`, `T8-33`):* Deep DOS Blue (`#000084` / refined `#0D1E4C`), Bright Cyan (`#55FFFF` / `#4EE0E0`), Crisp Light Grey (`#C8D0DC`), Highlight Yellow (`#F5E066`), Inverted Teal Bar (`#008B8B` with `#091326` ink).
- **Composition:**
  - High information density organized with architectural rigor: dual-pane vertical splits (Norton Commander `T8-32`), neatly tiled rectangular dialog boxes with clear keyboard mnemonics (Turbo Vision `T8-33`), and strict tabular alignment for forums, directories, and message indexes.

---

## 4. Typography (Period-Authentic + Accessible Pairing)

*Project Space Alignment:* `docs/DESIGN_SYSTEM.md` already uses `"Courier New", Courier, "Nimbus Mono PS", "Liberation Mono", monospace` for public UI and enforces `font-src 'none'` inside the untrusted profile sandbox. Terminal 86 harmonizes naturally with this architecture!

- **Period-Authentic Archetypes:**
  - *Hardware ROM Bitmap Lineages (`T8-03`, `T8-10`, `T8-18`, `T8-19`):* IBM MDA `9×14`, IBM VGA `9×16` (the quintessential DOS/BBS typeface with crisp serifs on `I`/`l` and slashed/dotted `0`), DEC VT220 `7×10` in `10×10` cell, and IBM RT PC *Olympiad* (`T8-20`).
  - *Self-Hosted Open Option (Platform Chrome Only, Subject to CSP):* **The Ultimate Oldschool PC Font Pack v2.2** (`T8-18`, **CC BY-SA 4.0**) provides pixel-perfect & CRT-aspect-corrected `.woff` versions of `IBM VGA 9x16` and `IBM MDA` for display headers/chrome *outside* the `font-src 'none'` sandbox (note: per `DESIGN_SYSTEM.md`, **never** use raw pixel fonts for long-form body copy or critical accessibility text!).
- **Accessible System-Safe Pairing (Universal + Sandbox-Safe):**
  - *Primary Body & TUI Chrome:* `"IBM Plex Mono", "Liberation Mono", "Consolas", "Lucida Console", "Courier New", Courier, monospace` — clean, open-counter monospace with unambiguous `0`/`O` and `1`/`l`/`I` distinction, `14px–16px` body size, generous `1.45–1.55` line-height (never cramped `1.0` terminal line-height for long reading!).
  - *Display / Panel Titles:* Uppercase monospace with reverse-video highlight blocks or subtle double-height proportional styling (echoing VT100/Teletext double-height headers `T8-03`, `T8-35`) while maintaining real semantic `<h1>`–`<h3>` DOM tags.
  - *Accessibility Guard for Box-Drawing Characters:* All decorative CP437 box-drawing frames (`╔═╗`, `░▒▓`) MUST either be rendered via CSS borders/repeating-linear-gradients OR wrapped in `aria-hidden="true"` so screen readers do not vocalize `"box drawings double horizontal..."` 80 times!

---

## 5. Backgrounds, Textures, Patterns, Atmospheric Overlays

- **Backgrounds:**
  - Matte dark CRT phosphor glass with an ultra-subtle radial vignette (brighter center `#0C1710` gently tapering to `#050A07` at corners — mimicking physical CRT tube curvature falloff without distorting text geometry!).
  - Turbo Vision / DOS desktop backdrop pattern: quiet `2×2` stippled shade-grid (`░` texture rendered as an inline SVG/CSS micro-pattern at `4–8%` opacity on `#0D1E4C` or `#0A140D`).
- **Textures & Scanlines (STRICTLY Anti-Eyestrain):**
  - *Restrained Horizontal Scanlines:* `repeating-linear-gradient(to bottom, transparent 0px, transparent 2px, rgba(0, 0, 0, 0.14) 3px)` — subtle enough that body text maintains > 7:1 WCAG AAA contrast and causes zero moiré shimmer during scrolling.
  - *Anti-Glare Etch:* Optional whisper-light static micro-grain (`opacity: 0.025`) echoing the IBM 5151’s etched glass surface (`T8-09`).
- **Strictly Forbidden Overlays:**
  - **NO 50 Hz/60 Hz screen flicker, NO high-frequency rolling hum bars, NO chromatic aberration RGB fringing** (monochrome CRTs had ONE phosphor layer—RGB fringing on a green/amber CRT is both physically false and eye-straining!), and **NO extreme barrel-warp CRT curvature** that distorts clickable buttons or causes motion sickness.

---

## 6. Interface Treatments, Iconography, Ornamentation, Animation Techniques

- **Interface Treatments:**
  - **Authentic TUI Controls (`T8-32`, `T8-33`):**
    - Rectangular sharp-cornered panels (`border-radius: 0`) using clean double-line CSS `border: 3px double` or crisp `1px solid` rules with inset title badges (`═[ PANEL TITLE ]═`).
    - Bracketed TUI buttons: `[ SUBMIT ]`, `[ CANCEL ]`, `[ F1 HELP ]` with solid reverse-video hover/focus states (`background: var(--phosphor-normal); color: var(--crt-bg)`) and Turbo Vision 1-cell offset shadow (`box-shadow: 6px 6px 0 rgba(0, 0, 0, 0.55)`).
    - Authentic keyboard-first visual cues: underlined mnemonic hotkeys (`<u>F</u>ile`, `<u>R</u>eply`), tabular `[X]` checkboxes and `(•)` radio controls, and a persistent optional bottom `F1`–`F10` shortcut legend on desktop.
    - Classic focus ring: high-contrast reverse-video block or crisp 2px solid bright phosphor outline (exceeding WCAG 2.4.7 visibility).
- **Iconography (Semigraphic & Minimal Pixel Symbols):**
  - Rather than glossy illustrations, Terminal 86 uses crisp `16×16` 1-bit / 2-tone phosphor-tinted pixel glyphs and CP437/ASCII micro-symbols: `[■]` online indicator, `►` active pointer, `≡` menu/directory, `✉` netmail, `★` achievement, `▒` scrollbar thumb, `▲/▼` sort arrows, and clean Teletext-inspired `2×3` mosaic mini-badges (`T8-35`).
- **Ornamentation:**
  - ASCII/CP437 section dividers (`├──────────────┤`, `══════════════`), single-line status headers (`SESSION: ACTIVE | NODE 086 | 80-COL`), and clean `.NFO`-inspired framed profile banners (`T8-25`) built with accessible semantic markup.
- **Animation Techniques (Calm & Physically Accurate):**
  - **Calm Block/Underline Cursor (`█` / `_`):** Steady, slow `1.0s` `step-end` toggle (or gentle smooth pulse) strictly on active prompt/heading cursors — disabled under `prefers-reduced-motion: reduce`.
  - **Subtle Phosphor Afterglow (`P39` Tribute, `T8-09`):** Brief `180ms–240ms` soft opacity/color fade-out on hover/active row transitions (`transition: background-color 220ms ease-out`), evoking IBM 5151 `P39` phosphor decay without ever smearing scrolling text!
  - **Optional Discrete Boot/Connect Header Reveal:** Single calm line-by-line fade on profile banner load (never blocking interaction or delaying content read).

---

## 7. Department-Specific Visual Possibilities (Mapped to Project Space Surfaces)

1. **Profiles & Profile Studio:**
   - Profiles become personal dial-up BBS nodes or VT220 dossiers: top status bar showing member handle & node ID, dual-column Norton Commander-style layout (`Bio & Interests` left pane | `Friends & Bulletins` right pane), clean reverse-video section tabs, and `aria-hidden` double-bordered module frames.
   - Profile Studio includes a clean Turbo Vision-style split editor (visual/HTML-CSS code editor + live sandbox preview) with keyboard-accessible controls and always-visible Report/Block/View Default Layout actions.
2. **Landing / Showcase Surface:**
   - Styled like a crisp 1986 dial-up welcome screen / videotex index (`P100 INDEX`): restrained ASCII/box-frame welcome header, tabular *Top Pro Supporters* (ranks 1–3 denoted by bright phosphor/gold-amber highlight bars + `[#1]`–`[#3]` badges), and clean *New Members* node directory.
3. **Feed, Blogs & Bulletins:**
   - **Feed / Bulletins:** Structured like FidoNet `Echomail` / BBS bulletin digests (`T8-28`, `T8-30`) — crisp timestamped headers (`FROM:`, `DATE:`, `SUBJ:`), hairline `─` separators, and comfortable `65–75ch` reading measure (`80`-column inspired!) for optimal readability.
   - **Blogs:** Long-form articles styled like clean plain-text RFCs / technical manuals with numbered section headings, subtle left-bar quote markers (`│`), and distraction-free P3 amber or P4 page-white reading mode.
4. **Forums & Groups (Interest Communities):**
   - Natural masterpiece for Terminal 86: classic dense data tables (`DESIGN_SYSTEM.md`) styled directly after BBS message-base indexes and Norton Commander file panes — fixed-width columns for `THREAD`, `AUTHOR`, `REPLIES`, `LAST POST`, reverse-video row selection, and classic numbered pagination `[ 1 ] [ 2 ] [ 3 ]`.
5. **Instant Messenger (Realtime DM / Group Chat):**
   - Styled after classic IRC / BBS real-time teleconference / Minitel chat (`T8-34`): clean `[HH:MM] <handle>` prefix alignment, subtle `─` unread divider, high-contrast command input bar (`> Type message...`), and clear status indicators (`[ONLINE]`, `[AWAY]`, `[IDLE]`).
6. **Progression, Achievements & Leaderboards:**
   - Achievements presented as monochrome phosphor badge plaques with CP437 shaded progress bars (`[████████░░░░] 67%`), XP ledger styled as an authentic terminal audit table, and Leaderboards as crisp ranked console tables.
7. **Layout & Creative Asset Library:**
   - Pre-built accessible CP437 CSS border presets, 4 coordinated phosphor/TUI palettes, original 16×16 1-bit pixel icon sheets, and semantic `.NFO`-inspired header templates.

---

## 8. Refined 4 Coordinated Environments for Terminal 86

Grounded directly in hardware and TUI primary archives (`T8-01`–`T8-35`):

1. **Environment 1: `Phosphor 5151` (IBM 5151 MDA `P39` Green Console)**
   - *Historical anchors:* `T8-08`, `T8-09`, `T8-10`, `T8-12`, `T8-13`.
   - *Palette:* Deep etched CRT glass (`#07100A`), dim frame (`#1E5933`), normal `P39` green (`#3CD070`), bright highlight (`#98FFB8`), reverse-video ink (`#051008`).
   - *Visual signature:* Crisp `9×14`-proportioned monospace density, single/double CP437 box frames, subtle `220ms` phosphor-decay hover transitions, razor-sharp underline/bold/reverse hierarchy, whisper-light scanlines.
2. **Environment 2: `Amber VT220` (Ergonomic `P3` Amber Serial Workstation)**
   - *Historical anchors:* `T8-03`, `T8-05`, `T8-07`, `T8-11`, `T8-12`.
   - *Palette:* Warm smoked-glass charcoal (`#140E07`), muted bronze-amber (`#7E4E16`), normal `P3` `602 nm` amber (`#ECA032`), bright gold-amber (`#FFD685`), reverse ink (`#140E07`).
   - *Visual signature:* Designed specifically for extended reading comfort (low blue-light fatigue), DEC VT220 status line & LK201-inspired `Set-Up` / `On-Line` indicators, subtle `DEC Special Graphics` single-line rules.
3. **Environment 3: `Commander 86` (Norton Commander / Borland Turbo Vision Cobalt-Cyan TUI)**
   - *Historical anchors:* `T8-16`, `T8-32`, `T8-33`.
   - *Palette:* Classic DOS cobalt blue (`#0C1F4A`), panel surface (`#102960`), bright cyan headers (`#5CE6E6`), crisp bone-white body (`#E2E8F0`), active highlight yellow (`#F6E05E`), inverted teal focus bar (`#128A8A` + `#08142E` ink), stippled `░` backdrop.
   - *Visual signature:* Dual-pane orthogonal structure, overlapping double-bordered dialogs with character-cell drop shadows, `[ OK ]` bracket buttons, top Alt-mnemonic menu bar, and bottom `F1`–`F10` action bar.
4. **Environment 4: `Videotex & BBS 1991` (FidoNet / Minitel / Ceefax Dial-Up Board)**
   - *Historical anchors:* `T8-21`, `T8-23`, `T8-25`, `T8-28`, `T8-30`, `T8-34`, `T8-35`.
   - *Palette:* Charcoal broadcast/CRT matte (`#101216`), crisp page-white `P4` primary text (`#E5E9F0`), disciplined ANSI/Teletext semantic accents — cyan links (`#5EEAD4`), yellow category headers (`#FACC15`), green online status (`#4ADE80`), soft coral alert (`#FB7185`) — always strictly high-contrast on dark matte.
   - *Visual signature:* Structured `40`/`80`-column board index headers (`P100` / `NODE 1:234/86`), inverted Minitel-style action badges (`[ENVOI]` / `[POST]`), restrained `.NFO`/CP437 banner headers, and clean mosaic semigraphic category dividers.

---

## 9. Explicit Aesthetic Exclusions & Licensing Considerations

### Explicit Aesthetic Exclusions (What `terminal-86` MUST NEVER Become)
1. **NO "Matrix Digital Rain" / Hollywood Hacker Clichés:** No falling neon-green katakana rain, no glowing skulls, no fake scrolling `ACCESS GRANTED / BREACHING FIREWALL` progress bars, and no fabricated vanity telemetry metrics (explicitly forbidden by Project Space rules).
2. **NO Eye-Straining CRT Gimmicks:** No 50 Hz flashing/flickering overlays, no chromatic RGB aberration (monochrome CRTs are single-phosphor!), no fish-eye screen curvature distortion, no unreadable tiny `8px` pixel fonts for body prose, and no blinding `#00FF00` pure-neon green on `#000000` pure black (use calibrated physical phosphor luminance `#3CD070` on `#07100A`).
3. **NO Modern Cyberpunk / Synthwave Bleed:** Keep `terminal-86` strictly rooted in utilitarian 1978–1992 computing ergonomics, telecom directories, and structured TUIs—never magenta-purple sci-fi neon.
4. **NO Fake Broken TUI Controls:** Every visible `[F1]` or menu item must either trigger a real accessible interaction or be omitted; never ship decorative non-functional menus.

### Licensing Considerations
- **Fonts:**
  - *System-safe monospace stack* (`Courier New`, `Liberation Mono`, `Consolas`, `Lucida Console`) requires zero licensing and complies with Project Space's strict `font-src 'none'` sandbox CSP (`docs/DESIGN_SYSTEM.md`).
  - *The Ultimate Oldschool PC Font Pack v2.2* (`T8-18`, `T8-19`) is licensed under **CC BY-SA 4.0** — if self-hosted for *non-sandbox* display headers, Project Space must include proper attribution to VileR / INT 10h and honor ShareAlike terms for any derivative font files.
- **Standards & Character Sets:**
  - **CP437 (`T8-14`)**, **Unicode Box-Drawing (`U+2500–U+259F`)**, **ANSI X3.64 / ECMA-48 (`T8-21`)**, and **World System Teletext (`T8-35`)** are open technical standards / uncopyrightable character encodings — completely safe to implement directly.
- **Software UI & Artscene Artifacts:**
  - *Norton Commander* (`T8-32`) trademarks and original binaries remain proprietary (Symantec/Gen Digital); however, generic dual-pane file layouts and bottom function-key legends are uncopyrightable functional conventions.
  - *Borland C++ Turbo Vision* (`T8-33`) source was released to the Public Domain (~1997), and generic character-mode dialog/shadow widgets are standard TUI idioms.
  - *16colo.rs / ACiD / iCE ANSI artpacks* (`T8-23`–`T8-25`) remain copyrighted by their individual scene authors — **never copy or embed historical `.ANS` art**; author original Project Space ASCII/CP437 headers from scratch.
  - *BBS: The Documentary* (`T8-31`) is **CC BY-SA 3.0 US** (for reference/citation).

---

## 10. Access & Verification Limitations (Terminal 86)
- **Direct `WebFetch` vs. Search-Index Verification:** Primary portals `vt100.net/docs/vt220-rm/chapter1.html` (`T8-03`), `computerhistory.org/collections/catalog/102689954` (`T8-08`), `int10h.org/oldschool-pc-fonts/` (`T8-18`), `16colo.rs/group/acid` (`T8-23`), and `archive.org/details/BBS.The.Documentary/` (`T8-31`) were directly verified via `WebFetch`. Binary/large archival PDFs and plain-text archives (`bitsavers.computerhistory.org` Datapro PDFs `T8-06`/`T8-07`, `mhargadon-thesis.pdf` `T8-28`, `textfiles.com` `.txt` manuals `T8-26`/`T8-27`, and `archive.org` OCR scans `T8-13`) were verified via `WebSearch` full-text extraction (as `WebFetch` does not fetch binary PDFs).
- **ANSI Visual Artwork Inspection:** While `16colo.rs` metadata, dates, group rosters, and `.NFO` text (`T8-23`–`T8-25`) were verified directly, rendered binary `.ANS` canvas bitmap images were not visually rendered in a browser during this read-only text-research pass.
- **ECMA-48 Direct Portal Query:** A combined search query targeting `ecma-international.org` did not return direct ECMA PDF links in that batch; ANSI X3.64 / ECMA-48 control-sequence facts were instead cross-verified via DEC's primary VT220 Programmer Reference Manual (`T8-03`), Datapro's 1989/1991 industry reports (`T8-06`), and technical reference entries (`T8-21`, `T8-22`).
