# Project Space — Profile Studio Specification (Phase 4)

> **Status:** Implemented on `phase-4-profile-studio` (pending owner review & merge gate).
> **Scope:** Advanced Profile Studio (Visual Editor, CodeMirror 6 HTML/CSS Editor, Split View, Real-Time Sandboxed Preview, 12 Decorative Placement Zones, 85 Original Curated Retro Assets, Bidirectional Visual↔Code Sync, SpaceHey Import Diagnostics, Redacted Portable Export, Version History & Restore, Non-Destructive Reset to Default, and Host-Controlled Public Rendering).
> **Immutable Master Source:** `docs/ORIGINAL_MASTER_SPECIFICATION.md`.

---

## 1. Architecture Overview

The Profile Studio gives creators authentic early-2000s creative freedom on their own profile canvas while strictly isolating custom markup and styles from platform chrome, navigation, authentication cookies, and host UI.

Core architectural pillars:

1. **Canonical Structured Document (`ProfileLayoutDocumentV1`)** in `packages/shared/src/studio.ts`:
   - Versioned JSON schema (`schemaVersion: 1`) capturing theme colors, borders, spacing, typography (`fontSlug`, `headingFontSlug`, `baseFontSizePx`, `lineHeight`), `pageBackgroundMode` (`solid` | `gradient` | `pattern` | `image`), section layout (`sections`, `subsections`, `blocks`), 12 decorative placement zones (`decorations`), and preserved Tier-3 `advancedCodeIslands`.
   - Default factory: `createDefaultProfileLayoutDocument()` using `courier_new`, `pal_classic_blue_white`, and two clean retro starter sections (`About Me`, `Interests & Links`).
2. **Deterministic Generator + Bidirectional Sync (`packages/moderation/src/studio/layout-engine.ts`)**:
   - **Visual → Code:** `generateLayoutSource(doc)` produces clean, deterministic `.ps-canvas`-scoped HTML and CSS with explicit `data-ps-section`, `data-ps-block`, and `data-ps-zone` markers plus preserved `advancedCodeIslands`.
   - **Code → Visual (4-Tier Preservation Model):** `syncCodeToDocument(html, css, existingDoc)` parses edits with `parse5` and `css-tree`:
     - **Tier 1:** Exact Visual↔Code round-trip for known studio controls (colors, borders, curated font stack, section titles/blocks, decorative zones).
     - **Tier 2:** Safe custom styling applied to existing elements/selectors mapped back onto the structured document where representable.
     - **Tier 3:** Valid, policy-compliant advanced HTML/CSS (e.g., complex multi-selector retro styles, animations, custom layouts) preserved intact inside `advancedCodeIslands` without silent destruction when returning to Visual mode.
     - **Tier 4:** Disallowed/hostile constructs (`<script>`, event handlers, `<form>`, external URLs, `@import`, fixed/sticky breakout overlays, negative margin hijacking) stripped or rejected with structured, line-referenced diagnostics.
3. **Hardened AST Sanitization (`packages/moderation/src/studio/html-css-sanitizer.ts`)**:
   - Built on `parse5` (HTML5 tree parser) and `css-tree` (CSS AST parser) — never regex-only sanitization.
   - Policy version constant: `CURRENT_SECURITY_POLICY_VERSION = "2026-12-p4-v2"` (reconciled in Phase 5 closure).
   - Measured local AST benchmark (`scripts/benchmark-phase4-studio.mjs`, 100 iterations):
     - `sanitizeStudioHtml (adversarial)`: p50 = 1.11ms, p95 = 8.60ms (budget < 150ms)
     - `sanitizeStudioCss (adversarial)`: p50 = 1.30ms, p95 = 4.24ms (budget < 150ms)
     - `compileLayoutForSandbox (full)`: p50 = 1.39ms, p95 = 2.20ms (budget < 150ms)
     - `syncCodeToDocument (roundtrip)`: p50 = 1.43ms, p95 = 2.53ms (budget < 150ms)
     - `analyzeSpaceHeyImport`: p50 = 0.50ms, p95 = 1.19ms (budget < 150ms)

---

## 2. Typography & Curated Font Library

- **Global Platform Typography:** Courier New monospace (`--font-ui: "Courier New", Courier, "Nimbus Mono PS", "Liberation Mono", monospace`) across all public pages and Standard Profiles.
- **Admin Portal Isolation:** Admin routes retain crisp sans-serif (`--font-admin-ui: Verdana, Tahoma, "DejaVu Sans", sans-serif`) via `.admin-shell`.
- **11 Curated System-Safe Profile Studio Fonts** (`CURATED_STUDIO_FONTS` in `packages/shared/src/studio.ts`):
  - `courier_new` (default), `verdana`, `tahoma`, `trebuchet_ms`, `georgia`, `times_new_roman`, `arial`, `lucida_console`, `impact`, `comic_sans_ms`, `palatino`.
  - Zero external `@font-face` or third-party font CDN requests (`font-src 'none'` in sandbox CSP).

---

## 3. Decorative Placement Zones & Asset Integration

12 explicit decorative zones (`DECORATIVE_PLACEMENT_ZONES`):

`page_frame`, `header_banner`, `avatar_frame`, `section_divider`, `section_header_accent`, `left_column_top`, `left_column_bottom`, `right_column_top`, `right_column_bottom`, `footer_ribbon`, `corner_stamp_tl`, `corner_stamp_br`.

Each zone supports curated starter assets (patterns, gradients, CSS retro graphics, dividers, pixel badges) or owner-approved custom media uploaded through the Phase 2 quarantine pipeline (`POST /v1/profile/studio/media/uploads/initiate` → S3Mock quarantine → `complete` → moderation/scanning → approved media).

---

## 4. Workspace Modes & UX (`/profile/studio`)

- **Modes:** `Visual Editor` (Theme, Layout/Sections, 12 Decorative Zones), `Code Editor` (CodeMirror 6 HTML/CSS editors with line numbers & diagnostics), and `Split View` (side-by-side editing + real-time isolated sandbox preview).
- **Optimistic Concurrency:** Draft saves (`PUT /v1/profile/studio/draft`) enforce `expectedDraftVersion` and return HTTP `409 DRAFT_VERSION_CONFLICT` on stale tabs.
- **Asset Browser Modal:** Filterable by type (`palette`, `background_pattern`, `gradient`, `css_graphic`, `divider`, `badge`), aesthetic, color, keyword search, and per-user favorites.
- **Import / Export Modal:**
  - **SpaceHey / Legacy HTML+CSS Import (`POST /v1/profile/studio/import`):** 256 KiB safety cap, deterministic diagnostic report (`detectedFormat`, `preservedElements`, `strippedScriptsCount`, `strippedFormsCount`, `externalUrlsStripped`, `selectorRewrites`, `warnings`), persisted to `app.profile_layout_imports` with 30-day retention purge.
  - **Portable Export (`GET /v1/profile/studio/export`):** Redacts all internal user IDs, email addresses, session tokens, private media URLs, and server hostnames; exports clean JSON + sanitized HTML/CSS bundle.
- **Version History & Restore (`GET /v1/profile/studio/revisions`, `POST /v1/profile/studio/revisions/:revisionId/restore`):**
  - Immutable revision archive (`app.profile_layout_revisions`).
  - Restoring any non-rejected/non-quarantined revision re-validates capabilities, entitlements, and Phase 2 moderation before promotion.
- **Non-Destructive Reset to Default (`POST /v1/profile/studio/reset-default`):**
  - Deactivates `has_custom_layout` on `app.profile_layouts` without deleting revision history, user data, friends, or profile fields.

---

## 5. Moderation & Public Rendering Contract

- **Zero Moderation Bypass:** Every `POST /v1/profile/studio/publish` and `restoreRevision` routes through `ModerationGatewayService.submitContentForModeration()` with `contentType: "profile_layout_html_css"`.
- **Stale Revision Guard:** `applyStudioLayoutModerationOutcomeInTx()` and `apps/worker/src/moderation-processor.ts` (`applyPhase4LayoutPromotion()`) enforce monotonic `published_revision_number` checks so an older delayed moderation decision can never overwrite a newer published revision.
- **Host-Controlled Public Profile Integration (`/u/[username]`):**
  - `GET /v1/users/:username/layout` enforces identical Phase 3 `ProfileVisibilityPolicyService.canViewProfile()` checks (visibility, age assurance, suspension, mutual blocks) before minting a short-lived opaque capability token (10-minute TTL).
  - Public profile renders a host-owned control bar (`"View Standard Profile (Default Layout)"` toggle) and embeds the custom layout inside a bounded `sandbox=""` `referrerPolicy="no-referrer"` iframe pointing exclusively to `SANDBOX_ORIGIN/render/:token`.
  - Protected host UI (`top_navigation`, `profile_identity_header`, `contact_and_report_panel`, `standard_profile_toggle`, `moderation_banner`, `footer`) lives strictly outside the iframe and cannot be obscured or hidden by custom CSS.
  - **Phase 4 Closure & Phase 5 Studio Integrations:** Adds drag-and-drop section reordering, per-section typography, linear/radial gradient builder, background pattern scale controls, draggable Split View resizer, local draft recovery banner, paginated 1,285-asset `AssetBrowserModal` (24/page, Collections, Textures/Borders/Fonts, live Asset Inspector, Recently Used), and `"Share to Library"` Community Layouts submission handoff (`/layouts/submit`).
