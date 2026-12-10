# Project Space — Production Catalogue Schema, Counting Rules & Delivery Guarantees

## 1. Production Asset Brief Schema (`ThemeAssetBriefV1`)

Every planned graphical asset must be represented as a validated JSON brief stored under `$THEME_MASTER_VAULT_DIR/briefs/<themeKey>/<assetId>.json` (validated via `@retro-social/themes` Zod schema `ThemeAssetBriefV1Schema`).

| # | Field | Type | Purpose |
| --- | --- | --- | --- |
| 1 | `assetId` | `string` (`^[a-z0-9-]+$`) | Stable canonical asset identifier (e.g. `cw-hdr-orbital-console-01`) |
| 2 | `themeKey` / `environmentKey` | `ThemeKey` / `string` | Owning official theme and primary coordinated environment |
| 3 | `intendedDepartment` | `DepartmentKey[]` | Target website departments (`home`, `profile`, `forum`, `messages`, `feed`, `blog`, `bulletins`, `communities`, `progression`, `settings`, `auth`, `global`) |
| 4 | `assetCategory` | `AssetCategory` | `background`, `pattern`, `texture`, `overlay`, `header`, `footer`, `frame`, `ornament`, `icon`, `character`, `sprite_sheet`, `divider`, `badge`, `cursor`, `celebration`, `sound` |
| 5 | `historicalReferenceIds` | `string[]` (min 1) | Verified IDs from `docs/themes/references/REFERENCE_CATALOGUE_420.json` |
| 6 | `visualDescription` | `string` (min 40 chars) | Period-authentic visual description — generic buzzwords rejected |
| 7 | `compositionRequirements` | `string` | Framing, focal balance, unobstructed safe zones for UI copy |
| 8 | `materialRequirements` | `string` | Exact surface physics (e.g., matte paper, anisotropic titanium, IOR 1.333 glass, polycarbonate, xerox newsprint) |
| 9 | `lightingRequirements` | `string` | Light direction, key/rim temperature, specular vs diffuse behavior |
| 10 | `colourRequirements` | `{ paletteHex: string[]; polarity: "light" \| "dark" \| "neutral"; contrastNotes: string }` | Explicit palette hexes and WCAG 2.2 AA contrast expectations |
| 11 | `transparencyRequirements` | `{ mode: "opaque" \| "alpha_8bit" \| "alpha_1bit" \| "vector_transparent"; defringeTargetHex?: string }` | Exact alpha/transparency constraints (prevents halo artifacts) |
| 12 | `placementRequirements` | `{ layer: 1..15; anchor: string; pointerEvents: "none"; safeZonePx: number }` | 15-layer stage slot and non-obstruction guarantee |
| 13 | `resolutionRequirements` | `{ masterWidth: number; masterHeight: number; webDesktopWidth: number; webMobileWidth?: number; maxDesktopBytes: number }` | Master and web derivative dimensions and transfer budgets |
| 14 | `responsiveBehaviour` | `{ desktop: string; tablet: string; mobile320: string }` | Behavior at desktop, tablet, and WCAG 2.2 AA `320px` reflow |
| 15 | `animationRequirements` | `{ animated: boolean; technique?: string; frames?: number; fps?: number; maxHz: number; reducedMotionFallback: string }` | Motion specification enforcing `<= 3 Hz` flash safety and static fallback |
| 16 | `productionMethod` | `"lane_a_3d_pbr" \| "lane_b_reference_ai" \| "lane_c_vector" \| "lane_d_pixel_sprite" \| "lane_e_cc0_archive"` | Option D production lane |
| 17 | `positiveGenerationInstructions` | `string` | Concrete material/geometry/craft prompt or script instructions |
| 18 | `aestheticExclusions` | `string[]` (min 2) | Explicit anachronisms, clichés, and prohibited IP exclusions |
| 19 | `licensingAndProvenance` | `{ licenseSpdx: string; originalIpDeclaration: boolean; upstreamSources: string[]; commercialUseVerified: boolean }` | Auditable legal provenance |
| 20 | `visualAcceptanceCriteria` | `string[]` (min 2) | Objective review checklist required before owner sign-off |

## 2. Anti-Inflation Asset Counting Rules

Provisional planning capacity across all 12 themes is **5,200 distinct original assets** (`classic: 200`, `cyberwave: 500`, `aero-paradise: 600`, `metro-pulse: 600`, `soft-club-99: 250`, `sugar-exe: 650`, `midnight-scene: 450`, `liquid-chrome: 450`, `virtual-sunset: 400`, `terminal-86: 150`, `tokyo-pocket: 500`, `jelly-hardware: 450`).

- This capacity is **NOT** a quota or maximum. Actual counts are determined by complete department compositions.
- **NOT counted as distinct original assets:**
  - Individual animation frames of a single sprite sheet or animated WebP.
  - Format conversions (`PNG` -> `WebP` / `AVIF`).
  - Responsive resolution variants (`desktop` vs `mobile` vs `2x`).
  - Trivial hue/brightness recolours or perceptual near-duplicates (`pHash`/`dHash` flagged unless artistically justified by a distinct composition/pose).
- **Similarity Flagging Rule:** Perceptual hashing (`pHash`/`dHash`) flags suspicious duplicates for **human review**; it must **never** blindly auto-reject legitimate multi-pose character animations, coordinated corner sets, or deliberate component state variants.

## 3. Asset Delivery, Caching, Revocation & Honest Limitations

### Content-Addressed Immutable Delivery vs. Immediate Revocation
1. **Active Theme Manifest (`GET /v1/themes/:themeKey/manifest`):**
   - Served with `Cache-Control: public, max-age=60, stale-while-revalidate=120, must-revalidate` and a strong `ETag` derived from `(activeVersionId, manifestSha256, updatedAt)`.
   - Rolling back a theme version or revoking an asset atomically updates PostgreSQL, changes the manifest `ETag`, drops revoked asset URLs from the active manifest, and triggers `CdnPurgeAdapter.purgeSurrogateKeys(["theme-manifest:<themeKey>", "theme-asset:<assetKey>"])`.
2. **Revocable / Live-Checked Asset Delivery (`GET /v1/themes/assets/:assetKey/file`):**
   - Requests carrying an outdated or revoked `assetKey` check live database `availability_status` before streaming bytes; revoked assets immediately return **`410 Gone`** with `Cache-Control: no-store`.
   - **Honest Browser Cache Limitation:** Neither HTTP `Cache-Control: immutable` nor CDN surrogate-key purging can remotely evict an asset file already stored inside an end-user's private browser disk cache! Therefore:
     - Standard theme assets that require prompt revocation guarantees are served with **short-lived revalidated caching** (`Cache-Control: public, max-age=300, must-revalidate` + `ETag`) rather than 1-year `immutable`, OR when long-lived versioned URLs (`?v=<sha256>`) are used for immutable static derivatives, the active manifest stops referencing the revoked hash immediately on next manifest fetch (`<= 60s`), and client rendering strictly resolves asset URLs only from the active manifest (never hardcoding static asset URLs).
     - Revocation guarantee: New page loads after manifest refresh (`<= 60s`) and all origin/CDN requests for the revoked asset stop serving it immediately (`410 Gone`), while existing already-loaded browser tabs fall back safely on next manifest check or error handler.
3. **Security & Isolation Guarantees:**
   - First-party same-origin delivery only (`X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`).
   - Strictly isolated from Phase 2 `media_objects`, Phase 4/5 `profile_layout_assets`, and `apps/sandbox-renderer` (which preserves `font-src 'none'`, `script-src 'none'`, `SANDBOX_POLICY_VERSION = "2026-12-p4-v2"`).
   - Private master storage paths (`THEME_MASTER_VAULT_DIR`) and credentials are NEVER exposed in public manifests or API responses.
