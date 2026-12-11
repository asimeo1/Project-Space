# Phase 9.5 — Controlled Historical Authenticity Implementation Report

- **Frozen V7 Baseline Preserved:** `6e2acc3` (zero masters deleted; all 12 themes, 49 environments, appearance settings, WCAG 2.2 AA protections, layout contracts, and security infrastructure preserved).
- **Authenticity Reset Audit Preserved:** `0cfd803`.
- **Scope:** Reversible application of the 521-asset audit + controlled implementation of ONLY the 5 approved historical component proofs (`classic`, `cyberwave`, `aero-paradise`, `metro-pulse`, `sugar-exe`). No V8 bulk artwork generation, no expansion to the remaining 7 themes, no merge to `main`, no hosted Supabase changes, no deploy, no Phase 10.

---

## 1. Exact Asset Availability Counts (`manifest.json` & Postgres `global_theme_assets`)

| Status Bucket | `availabilityStatus` | `visualReviewStatus` | Count | Notes |
|---|---|---|---:|---|
| **Retained (Active)** | `active` | `pending_owner_review` | **64** | Historically appropriate backdrops, headers, 88×31 Classic badges, Metro vectorflourish, Sugar lace frame, pixel CRT/keitai icons, period micro-animations. |
| **Controlled Proof Micro-Assets (Active, Experimental)** | `active` | `pending_owner_review` | **6** | Hand-authored 100% original `CC0-1.0` micro-assets for the 5 proofs (`classic-proof-folder-16px`, `cyberwave-proof-glyph-16px`, `aero-proof-orb-24px`, `metro-proof-eq-24px`, `sugar-proof-heart-13px`, `sugar-proof-divider-tile`). |
| **Refinement Candidates (Review State)** | `draft` | `draft` | **53** | Explicitly held in draft/review state; excluded from active production manifests and never represented as approved. |
| **Quarantined (Disabled)** | `disabled` | `rejected` | **273** | All Blender 3D primitives (25), AI mascots (12), AI department banners (12), Inkscape flat vector templates (156), procedural canvas animations (60), modern thin-ring spinners (7), esports crest (1). |
| **Duplicate / Low-Quality (Disabled)** | `disabled` | `rejected` | **131** | Clipped `"EDITION"` badges (11), recoloured procedural emoticons (72), recoloured cursors (24), redundant textures/overlays (24), duplicate cutout (1). |
| **Total Registered** | — | — | **527** | **70 active / 53 draft-review / 404 disabled / 0 masters deleted.** |

- **API & Cache Consistency:** `apps/api/src/themes/theme-engine.service.ts` now seeds `availabilityStatus` directly from `manifest.json` (instead of hardcoding `"active"`), serves ONLY `availabilityStatus === "active"` in ETag-validated manifests, returns `404 THEME_ASSET_UNAVAILABLE` for disabled assets, and returns `410 Gone` + `no-store` for revoked assets.
- **Broken / Unresolved References:** **0** (`PublicShell.tsx` references only the 4 retained Classic 88×31 badges; `ThemeProvider.tsx` & `ThemeStage.tsx` cleanly omit non-active slots with zero 404s and zero console errors).

---

## 2. Licensing Verification & Uncertainty Disclosure

- **Third-Party Packs Imported in This Controlled Experiment:** **None (0)**. All 6 experimental proof micro-assets are 100% original in-house hand-authored pixel/raster works (`CC0-1.0`).
- **Historical Reference Screenshots:** Strictly study-only (`$THEME_MASTER_VAULT_DIR/references/direct-visual-study/`); none are served or redistributed in production.
- **Third-Party Licensing Uncertainty (Before Any Future Import):** Candidate packs listed in `03-asset-sourcing-strategy.md` (Tango Desktop Project, FamFamFam Silk, Fugue Icons, Crystal Clear / Nuvola) have **not** been imported yet. Before any future import, each upstream archive's verbatim `COPYING`/`LICENSE`/`README` file, exact version, author, and attribution scope must be inspected and logged in `docs/themes/LICENSES.manifest.json`.

---

## 3. Component-Specific Accessibility & Real-Website QA Results

- **Permanent 49-Environment WCAG 2.2 AA Browser Contrast Audit (`FULL_49_ENV_AUDIT=1`):** **0 violations across all 49 environments of all 12 themes** (report saved at `$THEME_MASTER_VAULT_DIR/authenticity-reset/live-renders/contrast-audit-49env-after.json`).
- **Structural Border Radius:** Strictly `0px` across all structural panels, headers, inputs, and buttons in all 5 proof themes.
- **Responsive & Interactive Checks (`phase95-global-themes.spec.ts` — 4/4 passed):**
  - SSR zero-FOUC on byte 0 (`cyberwave`)
  - Desktop (`1280×800`) homepage, forum, messages, profile, interactive dropdown & modal dialog
  - Mobile `390px` (`cyberwave-home-mobile-390px.png`) and `320px` reflow (`sugar-exe-appearance-320px.png`)
  - 150% text scaling, `prefers-reduced-motion`, keyboard focus visibility, `/admin` visual isolation, zero console errors, zero layout shifts.
- **Visual Evidence Plates:**
  - Master comparison plate (real website vs. primary historical references + mobile/modal/V7-before): `$THEME_MASTER_VAULT_DIR/authenticity-reset/live-renders/00-REAL-SITE-VS-HISTORICAL-COMPARISON.png`
  - Individual desktop & mobile renders: `$THEME_MASTER_VAULT_DIR/authenticity-reset/live-renders/`
