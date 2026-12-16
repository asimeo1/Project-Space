# Weblune theme asset audit and missing-art brief

**Status:** Repository audit for the twelve-theme overhaul. New and existing artwork remains `approvedForProduction: false`.  
**Branch:** `themes/global-overhaul`  
**Manifest:** `apps/web/public/theme-assets/manifest.json` (589 records, 132 active, 53 draft, 404 disabled)

Runtime ignores disabled assets. Active backdrop, header, panel, divider, and icon files were reused before any replacement claim.

## Provenance and licensing

Active records use `licenseSpdx: Project-Space-Original` unless a record states otherwise. Dimensions and public URLs are recorded on each manifest entry. No production approval was granted in this pass.

## Active runtime usage

| Theme | Active count | Integrated in this pass |
|---|---|---|
| classic | 16 | Header banner, dividers, 88×31 badges; photographic backdrop stays off to keep the portal restrained |
| cyberwave | 9 | Backdrop, header, environment backdrops, icons |
| aero-paradise | 12 | Backdrop, header, crystal orb panel ornament, divider, loader |
| metro-pulse | 15 | Backdrop, header, flourish corners, divider, loader |
| sugar-exe | 14 | Backdrop, header, lace frame, sparkle/heart anchors, divider |
| soft-club-99 | 5 | Icons and divider only; restrained identity kept in CSS |
| midnight-scene | 11 | Backdrop at low opacity, header, guitar pin re-anchored to the panel edge |
| liquid-chrome | 10 | Backdrop, header, divider, icons |
| virtual-sunset | 9 | Environment backdrops, divider, icons; header banner still inactive in the manifest |
| terminal-86 | 11 | Backdrop at low opacity, header, CRT badge, divider |
| tokyo-pocket | 11 | Backdrop, header, mail charm re-enabled, divider, loader |
| jelly-hardware | 9 | Backdrop, header, divider, loader |

## Decoration architecture

Viewport-gutter ornaments are retired. Panel anchors (`panel_top_left`, `panel_top_right`, `panel_bottom_corner`, `panel_crest_overflow`, `hanging_charm`) remain `pointer-events: none`. Header banners stay behind wordmark/search safe areas. Compact headers swap to the compact BrandMark placement; missing marks stay text.

## Missing-art brief

The following reviewed production marks are still absent. Do not invent or silently approve them:

1. Per-theme wordmark, compact mark, desktop header, compact header, decorative mark, and 88×31 badge for all twelve themes (`BRAND-LOGO` remains Unset).
2. Virtual Sunset `header_banner` is present in the manifest but not active.
3. Soft Club 99 has no active backdrop or header banner.
4. Margin/mascot ornament packs remain unused after the gutter retirement; replacements should be panel- or header-anchored WebP/SVG with transparent backgrounds, documented dimensions, and `approvedForProduction: false` until owner review.

If a sourced or generated asset is not good enough for a theme, keep the CSS/text fallback and leave this brief open.
