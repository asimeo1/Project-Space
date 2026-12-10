# Project Space — Asset Architecture & Licensing (Phase 4)

> **Status:** Implemented in `packages/db/src/starter-assets.ts` + migration `0011_phase4_profile_studio.sql` + `apps/api/src/studio/studio-assets.service.ts`.
> **Guiding Rule:** Every bundled starter asset is 100% original procedural CSS/metadata authored for Project Space under `CC0-1.0` with **zero third-party scraped files, zero copyrighted sprites, and zero external URLs**.

---

## 1. Curated Starter Retro Asset Catalogue (85 Assets)

Seeded idempotently into `app.profile_layout_assets` via `seedStarterStudioAssets()`:

| Asset Type | Count | Description |
| --- | ---: | --- |
| `palette` | 12 | Early-2000s web palettes (Classic Blue & White, Neon Arcade, Y2K Pink Pixel, CRT Terminal Green, Grunge Zine, Vapor Dusk, Pastel Diary, Cyber Ice, Sepia Scrapbook, Midnight Synth, Bubblegum Pop, Amber Monochrome) |
| `background_pattern` | 20 | Pure-CSS repeating tiling patterns (checkerboards, scanlines, gingham, graph paper, diagonal stripes, polka dots, starfields, circuit grids, plaid, pixel bricks) |
| `gradient` | 15 | Authentic multi-stop retro gradients & metallic bevel backdrops |
| `css_graphic` | 16 | Pure-CSS decorative borders, window frames, marquee headers, pixel corner accents, bevel boxes |
| `divider` | 12 | Retro horizontal rule & ASCII/pixel-inspired section dividers |
| `badge` | 10 | Early-2000s 88×31-inspired pure-CSS micro-badges & profile stamps |
| **Total** | **85** | **100% `CC0-1.0`, `is_curated = true`, `is_active = true`** |

---

## 2. Provenance & Licensing Metadata

Every row in `app.profile_layout_assets` records explicit licensing provenance:
- `license_code`: `"CC0-1.0"` (validated non-empty)
- `provenance_author`: `"Project Space Studio (Original Procedural Asset)"`
- `provenance_source`: `"internal://packages/db/src/starter-assets.ts"`
- `spec_json`: Pure structured CSS/color/token payload — never remote `http(s)://` URLs.

No external CDN, unverified public-domain scrape, or third-party font/image pack is included.

---

## 3. Custom User Studio Media Uploads (Phase 2 Quarantine Integration)

Users may also upload custom background or decorative images via:
1. `POST /v1/profile/studio/media/uploads/initiate` — validates MIME (`image/png`, `image/jpeg`, `image/webp`, `image/gif`) and size limits; writes a `quarantined` row in `app.media_assets` (`asset_purpose = 'profile_studio_asset'`) and issues a presigned S3 upload URL targeting the `quarantine` bucket.
2. `POST /v1/profile/studio/media/uploads/:mediaId/complete` — verifies upload integrity via Phase 2 `MediaPipelineService` (magic-byte sniffing, `sharp` re-encoding & EXIF stripping, quarantine scan) and queues moderation.
3. **Entitlement Enforcement (`StudioAssetsService.resolveAndVerifyEntitlements`):**
   - Custom media referenced in a layout must belong to `ownerUserId` and have `status = 'approved'`.
   - On `publishLayout` (`strictPublish: true`), any unapproved, quarantined, rejected, or foreign-owned `mediaId` is rejected fail-closed (`403` / `400`).
   - On public view, `/v1/media/:id/file` independently enforces `status = 'approved'` fail-closed, ensuring moderator revocation immediately stops serving the file.

---

## 4. Per-User Asset Favorites & Recently Used

Stored in `app.user_favorite_assets (user_id, asset_id)` with composite PK, `is_favorite`, and `last_used_at`, exposed via:
- `GET /v1/profile/studio/assets` & `GET /v1/studio/assets` (paginated 24/page, filtering by `assetType`, `category`, `aesthetic`, `dominantColor`, `collection`, `q`, `freeOnly`, `favoritesOnly`, `recentOnly`, `sort`)
- `POST /v1/profile/studio/assets/:assetId/use`
- `POST /v1/profile/studio/assets/:assetId/favorite`
- `DELETE /v1/profile/studio/assets/:assetId/favorite`

---

## 5. Phase 5 Expanded Retro Asset Catalogue (1,285 Total Verified Assets)

Phase 5 expands the catalogue via reproducible deterministic scripts (`scripts/generate-phase5-assets.mjs`, `scripts/generate-asset-contact-sheet.mjs`, `scripts/sync-phase5-assets-s3.mjs`, and `packages/db/src/phase5-seed.ts`):
- **1,200 Phase 5 original assets** + **85 Phase 4 starters** = **1,285 verified unique assets** (`0` duplicate hashes, `0` external URLs, WCAG AA >= 4.5:1 contrast verified across all 100 palettes, all **20** `SYSTEM-REFERENCE` font stacks wired across `CURATED_STUDIO_FONTS` and `ALLOWED_FONT_FAMILY_NAMES`, and motif-distinct raster generators hashing rendered WebP display bytes under `schemaVersion: "phase5-v2"`).
- `GET /v1/studio/assets/:slug/file` enforces live revocation checks, `isAssetTierEntitledForUser(entitlementTier)` (`403` fail-closed on unentitled tiers), and S3 object availability (`404`/`503` fail-closed — zero synthetic 1×1 WebP fallback).
- **480 WebP display + thumbnail pairs** (`960` objects) rasterized via `sharp` and stored locally in S3Mock `approved` bucket, streamed through `GET /v1/studio/assets/:slug/file?variant=display|thumb` with live revocation checks (`404` immediately on revoke), `X-Content-Type-Options: nosniff`, and `Cross-Origin-Resource-Policy: cross-origin`.
- **8 Curated Official Collections** (`app.asset_collections`) and **28 Creative Categories** (`app.creative_categories`).
- **Honest Resource-Limited Disclosures:** 70 photorealistic stock backgrounds (`ASSET-PHOTOREAL-LICENSING`) and 20 self-hosted WOFF2 webfonts (`ASSET-WOFF2-LICENSING`) are explicitly deferred pending owner licensing approval — zero unverified scrapes or unlicensed binaries were included.
