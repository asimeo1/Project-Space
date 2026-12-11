# Phase 9.5 — Historical Authenticity Reset: Complete 521-Asset Visual Audit

- **Frozen V7 Baseline Commit:** `6e2acc3` (preserved intact on `phase-9.5-global-themes`; zero masters deleted)
- **Total Registered Assets Audited:** **521** (136 pre-V7 + 385 V7)
- **Quarantine Policy:** Reversible `quarantined_inactive` disposition only — **no files deleted**.
- **Visual Contact Sheets:** All 12 per-theme sheets (`01-classic-audit.png` .. `12-jelly-hardware-audit.png`) + `00-AUDIT-SUMMARY-GRID.png` in `$THEME_MASTER_VAULT_DIR/authenticity-reset/inventory-sheets/`.
- **Full 521-Row Machine Register:** `docs/themes/authenticity-reset/01-existing-asset-audit.csv` & `.json`.

## 1. Executive Classification Totals (All 521 Assets)

| Classification | Recommended Reversible Status | Count | % of 521 | Candid Summary |
|---|---|---:|---:|---|
| **Retain** (`retain`) | `active` | **64** | 12.3% | Period-evocative environment backdrops, horizontal headers, authentic 88×31 Classic badges, Metro vectorflourish corners, Sugar.exe lace frame/ribbon, pixel CRT/keitai icons, and period micro-animations. |
| **Refine** (`refine`) | `review_refine` | **53** | 10.2% | Potentially fitting backdrops/frames/ornaments/dividers/patterns that need tightening to match primary 1998–2007 references. |
| **Quarantine** (`quarantine`) | `quarantined_inactive` | **273** | 52.4% | Historically inappropriate V7 Blender 3D primitives (25), AI fantasy mascots (12), AI panoramic banners (12), procedural Inkscape flat vector icon/frame/charm/medallion/burst templates (156), procedural canvas animations (60), modern thin-ring spinners (7), and esports crest (1). |
| **Duplicate / Low-Quality** (`duplicate_low_quality`) | `quarantined_inactive` | **131** | 25.1% | Clipped V6 `'EDITION'` badges (11), recoloured procedural emoticon templates (72), recoloured procedural cursors (24), redundant procedural textures/overlays (24), and duplicate Sugar.exe mascot cutout (1). |

## 2. Specific Audit of Rejected V7 Production Lanes

| Asset Group | Count | Disposition | Why It Fails Historical Authenticity |
|---|---:|---|---|
| **Blender 3D PBR primitives** (`*-3d-orb-ring`, `poly-crest`, `hanging-charm`, `supporter-prism`, `turntable-anim`) | 25 | `quarantine` | Generic Blender tutorial rings, spheres, icosahedra, capsules, and prisms. Early-2000s web UI (Vista Aero, Y2K HUDs, iMac G3) used bespoke beveled chrome, real software buttons, and era-specific photography — never floating low-poly geometric prisms or generic glass donuts. |
| **AI Character Mascots** (`*-character-mascot-v7`) | 12 | `quarantine` | Modern stylized fantasy/chibi mascots (e.g., crystal dolphin in a bubble, hooded neon girl, wizard terminal bot). Real 1999–2007 portals, forums, and personal sites did not float modern AI fantasy mascots over page corners. |
| **AI Panoramic Department Banners** (`*-dept-*-banner-v7`) | 12 | `quarantine` | Modern AI-painted illustrations rather than authentic early-2000s HTML/CSS/pixel/glossy department bars. |
| **Inkscape Flat Vector Templates** (`icon`, `frame`, `corner-bracket`, `hanging-charm`, `supporter-medallion`, `celebration-burst`) | 156 | `quarantine` | Identical programmatic vector geometry recoloured 12 times. Authentic 1998–2007 UI used crisp 16×16 pixel icons (FamFamFam Silk, phpBB, Win98), glossy 3D Aqua/Vista icons, or hand-pixelled Japanese sozai — not modern flat SVG icon templates. |
| **Recoloured Procedural Emoticons & Cursors** | 96 | `duplicate_low_quality` | Crude procedural circle faces and arrows recoloured across 12 themes; vastly inferior to authentic 15×15–19×19 phpBB/MSN/Yahoo! pixel smilies. |
| **Clipped V6 `'EDITION'` Badges** (`*-badge-v6`) | 11 | `duplicate_low_quality` | Same rectangular template repeated 11 times with truncated text (`AERO PARA`, `METRO PUL`, `LIQUIDCH`, `VIRTUAL S`, `TOKYO POC`, `JELLY HAR`). |
| **Modern Thin-Ring Loading Spinners** (pre-V7) | 7 | `quarantine` | Modern Material/iOS-style thin circular rings, not period-authentic 1999–2007 throbbers/progress bars. |

## 3. Breakdown by Theme (All 12 Themes)

| Theme | Total | Retain | Refine | Quarantine | Dup/Low-Q | Contact Sheet |
|---|---:|---:|---:|---:|---:|---|
| `classic` | 42 | 7 | 4 | 21 | 10 | `01-classic-audit.png` |
| `cyberwave` | 46 | 3 | 6 | 26 | 11 | `02-cyberwave-audit.png` |
| `aero-paradise` | 48 | 6 | 6 | 25 | 11 | `03-aero-paradise-audit.png` |
| `metro-pulse` | 42 | 9 | 2 | 20 | 11 | `04-metro-pulse-audit.png` |
| `soft-club-99` | 40 | 0 | 8 | 21 | 11 | `05-soft-club-99-audit.png` |
| `sugar-exe` | 46 | 8 | 6 | 21 | 11 | `06-sugar-exe-audit.png` |
| `midnight-scene` | 41 | 6 | 3 | 21 | 11 | `07-midnight-scene-audit.png` |
| `liquid-chrome` | 45 | 5 | 3 | 26 | 11 | `08-liquid-chrome-audit.png` |
| `virtual-sunset` | 45 | 4 | 4 | 26 | 11 | `09-virtual-sunset-audit.png` |
| `terminal-86` | 40 | 6 | 2 | 21 | 11 | `10-terminal-86-audit.png` |
| `tokyo-pocket` | 41 | 6 | 4 | 20 | 11 | `11-tokyo-pocket-audit.png` |
| `jelly-hardware` | 45 | 4 | 5 | 25 | 11 | `12-jelly-hardware-audit.png` |

## 4. Breakdown by Category (All 14 Categories)

| Category | Total | Retain | Refine | Quarantine | Dup/Low-Q |
|---|---:|---:|---:|---:|---:|
| `icon` | 168 | 0 | 0 | 96 | 72 |
| `sprite_sheet` | 78 | 5 | 0 | 73 | 0 |
| `ornament` | 58 | 8 | 11 | 39 | 0 |
| `background` | 48 | 36 | 12 | 0 | 0 |
| `badge` | 32 | 4 | 0 | 17 | 11 |
| `header` | 24 | 10 | 2 | 12 | 0 |
| `cursor` | 24 | 0 | 0 | 0 | 24 |
| `frame` | 15 | 1 | 2 | 12 | 0 |
| `character` | 14 | 0 | 2 | 12 | 0 |
| `pattern` | 12 | 0 | 12 | 0 | 0 |
| `divider` | 12 | 0 | 12 | 0 | 0 |
| `celebration` | 12 | 0 | 0 | 12 | 0 |
| `texture` | 12 | 0 | 0 | 0 | 12 |
| `overlay` | 12 | 0 | 0 | 0 | 12 |

## 5. Next Step Under Freeze

No files have been deleted and no live UI code has been altered. Once the owner approves the historical evidence boards (`02-historical-evidence-12-themes.md`), legal sourcing strategy (`03-asset-sourcing-strategy.md`), and the 5-component authenticity proof (`04-historical-authenticity-proof.md`), the quarantined assets can be cleanly flipped to `availabilityStatus: 'disabled'` (or `'revoked'`) via the existing reversible Theme Admin / manifest pipeline without losing a single master file.
