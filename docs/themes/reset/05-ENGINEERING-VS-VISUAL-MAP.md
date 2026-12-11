# Phase 9.5 Art-Direction Reset — Engineering vs. Visual Preservation Map & Public Copy Audit

**Purpose:** Satisfies Deliverables 13 (exact mapping of reusable engineering infrastructure vs. visual work requiring replacement) and Section 13 (complete audit of engineering/developer jargon in public and member-facing interfaces).

---

## 1. Reusable Engineering Infrastructure (PRESERVE INTACT)

All backend, database, security, validation, synchronization, accessibility, and administrative governance systems built on branch `phase-9.5-global-themes` (`7bd70280e495f9f70ba946fb9faacfc28e410437`) passed 6/6 remote CI jobs (`#48670736335`) and **must be preserved** without unnecessary rebuilding:

| Layer | Files / Modules to Preserve | Verified Capabilities |
| --- | --- | --- |
| **Database & Migrations** | `packages/db/migrations/0021_phase9_5_global_theme_engine.sql`, `packages/db/src/schema/themes.ts`, `packages/db/src/roles.ts`, `packages/db/src/rbac-catalogue.ts`, `packages/db/src/test-utils.ts` | 5 isolated `app` tables (`global_themes`, `global_theme_versions`, `global_theme_assets`, `user_appearance_preferences`, `theme_admin_actions`), least-privilege roles, append-only admin audit trigger, PG 16.6 & 17.12 verified. |
| **Public & Auth Theme APIs** | `apps/api/src/themes/theme-engine.service.ts`, `apps/api/src/themes/themes.controller.ts`, `apps/api/src/themes/cdn-purge.adapter.ts`, `apps/api/src/auth/auth.controller.ts` (logout cookie clear) | Public catalog, ETag + `must-revalidate` manifests, SHA-256 + magic-byte + safe SVG asset delivery, live `410 Gone` + `no-store` revocation, guest/account sync & conflict resolution, disabled-theme fallback, honest CDN purge abstraction. |
| **Admin Governance & Security** | `apps/api/src/themes/theme-admin.service.ts`, `apps/api/src/themes/themes-admin.controller.ts`, `apps/web/src/app/admin/themes/page.tsx`, `apps/web/src/components/admin/AdminShell.tsx` | Granular `themes.*` RBAC, mandatory staff MFA + fresh Step-Up MFA, Classic baseline disable protection, version activation/rollback, emergency asset revocation, provenance inspection, isolated Verdana admin portal. |
| **Shared Theme Contracts & Logic** | `packages/themes/src/schemas.ts`, `packages/themes/src/server.ts`, `packages/themes/src/validation/asset-security.ts`, `packages/themes/src/contracts/celebration.ts`, `packages/themes/src/sound/sound-engine.ts`, `packages/themes/src/registry/environments.ts`, `packages/themes/src/registry/departments.ts`, `packages/themes/src/registry/customization.ts` | Strict Zod manifest validation, server-only SHA-256/SVG checks, state-truthful celebration contract (refuses HTTP 200 alone; provider-neutral future settlement), optional Web Audio engine (off by default), 49-environment compatibility engine. |
| **SSR Zero-FOUC & Client Context** | `apps/web/src/app/layout.tsx` (SSR cookie reader & `<html data-*>` stamping), `apps/web/src/components/themes/ThemeProvider.tsx`, `apps/web/src/lib/themes-api.ts`, `apps/web/next.config.ts` (CSP headers) | Byte-0 SSR theme attribute stamping (zero flash of wrong theme), live preview state, client/server preference persistence, Profile Studio sandbox isolation preserved. |
| **Private Vault & Pipeline Core** | `scripts/theme-pipeline/lib.mjs`, `scripts/theme-pipeline/cli.mjs` | Configurable out-of-Git `THEME_MASTER_VAULT_DIR`, free-space guards, SHA-256 hashing, dHash duplicate review flagging (non-auto-rejecting), license manifest validation, rejected-asset archival, HTML contact-sheet builder, S3Mock sync. |
| **Automated Verification** | `packages/db/src/*.integration.test.ts`, `apps/api/src/themes/phase95-themes.integration.test.ts`, `apps/worker/src/*.integration.test.ts`, `apps/web/e2e/foundation-e2e.spec.ts` through `phase9-trust-progression.spec.ts` | Complete Phases 1–9 + 9.5 DB/API/Worker/Browser security & functional regression coverage. |

---

## 2. Visual, Compositional & Copy Layers Requiring Replacement (ONLY AFTER OWNER APPROVES CONCEPTS)

| Layer | Files to Replace / Refactor Post-Approval | Why Replacement Is Required |
| --- | --- | --- |
| **Theme Typography Defaults** | `packages/themes/src/registry/themes.ts` (`classic` default body/heading font), `packages/themes/src/registry/typography.ts` | Classic currently defaults to `courier-new` monospace. Must switch Classic default to authentic `Verdana / Tahoma / Arial` hierarchy while keeping `Courier New` as an optional user-selectable font. |
| **Theme Slot & Ornament Schema** | `packages/themes/src/types.ts`, `packages/themes/src/schemas.ts` (additive slot enum extension) | Current slot list (`environment_backdrop`, `header_banner`, `ornament_margin_left`, `ornament_margin_right`, `ornament_mascot_corner`) enforces margin-only placement. Must add nine-slice frame slices, corner/edge/divider sprites, button states, graphical wordmarks, and multi-anchor ornament slots. |
| **Global Theme CSS & Modern Tokens** | `packages/themes/src/styles/themes.css`, public chrome sections of `apps/web/src/app/globals.css` | Currently renders the same modern rounded cards, capsule buttons, `.ps-pill` badges, and uniform spacing with swapped colors. Must be rebuilt around distinct per-theme historical component constructions (square bevels, 9-slice image borders, Aero glass chrome, Vectorflourish frames, Japanese lace/scalloped frames). |
| **Ornamentation Engine** | `apps/web/src/components/themes/ThemeStage.tsx` | Must evolve from viewport-gutter image pins into a controlled multi-anchor ornament renderer supporting header-integrated, panel-corner, panel-crest overflow, hanging charms, frame-wrapping artwork, cross-section backdrops, and graphical section dividers — with reserved space and `pointer-events: none`. |
| **Shared Themed UI Primitives & Chrome** | `apps/web/src/components/themes/ThemedPrimitives.tsx`, `apps/web/src/components/PublicShell.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/settings/appearance/page.tsx` | Must remove modern pill badges, rounded SaaS theme cards, flat recolored nav strips, and modern modals; render genuinely distinct period-authentic component geometry over shared accessible HTML; replace developer showcase tab on `/settings/appearance` with clean member-facing appearance previews. |
| **Rejected Feasibility Asset Slice** | `apps/web/public/theme-assets/*`, `scripts/theme-pipeline/build-feasibility-slice.mjs` | Current 23 assets (flat SVG brackets/leaves/bubbles/vines, basic 4-frame Pillow shapes) are visually rejected. Post-approval, replace by extracting graphical wordmarks, 9-slice frames, button states, pixel/skeuomorphic icon sets, dividers, and integrated ornaments directly from owner-approved compositions. |
| **Phase 9.5 E2E Visual Assertions** | `apps/web/e2e/phase95-global-themes.spec.ts` | Update selectors/checks once redesigned UI components and public-copy cleanup land, adding visual diff checks against approved concepts while keeping zero-FOUC, 320px reflow, non-obstruction, and `/admin` isolation checks intact. |

---

## 3. Section 13 Public-Facing Engineering & Developer Language Audit

Every public and member-facing file in `apps/web/src/app/` and `apps/web/src/components/` (excluding `admin/*`) was audited. All items below must be removed, rewritten into natural member-facing language, or relocated to `/admin/*` / dev tools during the post-approval visual implementation pass:

### A. `/settings/appearance` (`apps/web/src/app/settings/appearance/page.tsx`) — Highest Priority
- Line 159: `"Appearance preferences saved to your account and synced across SSR."` → Rewrite to `"Appearance preferences saved to your account."`
- Line 169: `"Guest appearance preferences saved to your browser cookie (zero-FOUC SSR enabled)."` → Rewrite to `"Appearance preferences saved for this browser."`
- Line 233: `"Guest preferences persist locally via SSR cookie without requiring an account."` → Rewrite to `"Guest preferences are saved in this browser without needing an account."`
- Line 261: `"1. Official Foundational Themes (12 Provisional Working Names)"` → Rewrite to `"Choose a Site Theme"` (keep provisional-name tracking in `docs/DECISION_REGISTER.md` and `/admin/themes` only).
- Lines 287–288: `<span className="ps-pill ps-pill-accent">Feasibility Slice</span>` → Remove completely from public UI.
- Line 592: `"Manifest: v... · Active assets: N · Production status: Provisional (pending owner visual review)"` → Remove from public UI (keep in `/admin/themes`).
- Lines 605–782: Entire `"4. Shared Theme-Aware Interface Showcase"` section (including `"Layer 13"`, `"Layer 14 of the 15-layer theme engine"`, `"settlementState === 'verified_authoritative'"`, `"Test Unverified HTTP 200 (Must Suppress)"`, `"Suppressed: HTTP 200 received with settlementState: 'pending'"`) → Relocate technical test harness to an admin/dev diagnostic route (`/admin/themes` preview tab or dev-only route); replace on `/settings/appearance` with a clean, natural live theme preview box.

### B. Homepage (`apps/web/src/app/page.tsx`)
- Line 133: `"Phase 10 Pro Supporter rankings pending"` → Honest user-facing notice: `"Supporter rankings opening soon"`.
- Line 142: `"Pro Supporter memberships and verified rankings launch in Phase 10. No simulated supporters or spend metrics are displayed."` → Honest user-facing notice: `"Pro Supporter memberships and rankings are not open yet."`
- Lines 249–250: `"Phase 3 Standard Profiles, Friends, Top Friends, Favorites, Blocks, and Member Discovery are live — protected by Phase 2 Universal Moderation and server-side privacy enforcement."` → Rewrite to natural community copy describing profiles, Top Friends, forums, blogs, messaging, and community safety without phase numbers.
- Lines 378–379: `"Full sandboxed HTML/CSS themes arrive in Phase 4."` → Outdated AND developer jargon (Profile Studio already exists!); rewrite to describe custom profile designs in plain member language.
- Line 393: `"Every profile update and uploaded avatar passes through our Phase 2 quarantine and moderation gateway..."` → Rewrite to `"Profile updates and uploaded images are reviewed by our safety filters before appearing publicly."`

### C. Shared Public Components (`apps/web/src/components/`)
- `FutureFeatureNotice.tsx` lines 48–51: `"content or fabricated metrics during Phase 3."` / `"Available right now in Phase 3:"` → Rewrite to plain honest `"Coming Soon"` language without phase numbers.
- `ThemedPrimitives.tsx` lines 474–477: `"Authoritative Rank Advancement"`, `"Authoritative Supporter Settlement"`, `"Authoritative Achievement Unlocked"` → Rewrite visible user labels to `"Rank Up!"`, `"Supporter Status Active"`, `"Achievement Unlocked!"` (while preserving exact strict `evaluateCelebrationEligibility` verification underneath).
- `ThemedPrimitives.tsx` line 515: `"contracts only — no payments or purchases are active in Phase 9.5."` → Rewrite to `"Supporter memberships are not available yet."`
- `studio/AssetBrowserModal.tsx` lines 176 & 218: `"quarantine storage"`, `"Phase 2 quarantine, EXIF..."` → Rewrite to plain safety-check copy (`"Uploaded images are automatically checked for safety before appearing on your profile."`).
- `studio/StudioWorkspace.tsx` line 1394: `"Generating sandboxed preview..."` → Rewrite to `"Generating profile preview..."`.

### D. Other Public Routes (`apps/web/src/app/`)
- `about/page.tsx` line 30: `"Phase 2 quarantine and automated/human moderation"` → Remove `"Phase 2 quarantine"`; explain safety review clearly in plain language.
- `u/[username]/page.tsx` lines 422, 425, 541, 558, 574, 582–583: Remove `"Coming in Phase 5"`, `"Coming in Phase 10"`, `"(Sandboxed)"`, and stale `"Profile Comments & Member Blog (Phase 6)"` text; keep honest plain-language notices only for features genuinely not yet active (e.g. Pro Supporter Badges, Profile Music Player).
- `profile/edit/page.tsx` lines 182, 190, 209, 310: Remove `"quarantine storage"`, `"Phase 2 moderation"`, and `"sandboxed HTML/CSS"`; use plain `"safety review"` and `"custom HTML/CSS in Profile Studio"`.
- `messages/compose/page.tsx` lines 56 & 191: Replace `"uploaded to quarantine"` / `"quarantined & scanned"` with `"uploaded for safety review"` / `"checked for safety"`.
- `layouts/page.tsx` lines 101 & 237: Replace `"sandboxed previews & sanitized"` / `"Clean sandboxed HTML/CSS"` with `"live previews & verified HTML/CSS"`.
- `leaderboards/page.tsx` line 150, `leaderboards/supporters/page.tsx` lines 8–10, `supporters/page.tsx` lines 8–10, `invite/page.tsx` lines 8–10: Remove all `"Phase 9"` / `"Phase 10"` / `"Phase 3"` references while keeping honest notices that Pro Supporter memberships and invite codes are not open yet.
