# Community Layouts Library & Retro Asset Catalogue Specification (Phase 5)

**Status:** Implemented on `phase-5-assets-community-layouts` (local/CI verified; awaiting owner review & merge approval)
**Security Policy Version:** `2026-12-p4-v2`
**Dependencies:** Phase 2 Universal Safety & Moderation (`v0.3.0-universal-moderation`), Phase 3 Public Platform (`v0.4.0-public-platform`), Phase 4 Profile Studio & Security Closure (`v0.5.0-profile-studio`)

---

## 1. Purpose & Creative Scope

Phase 5 delivers:
1. **Curated Retro Asset Library (1,285 verified original assets):** 1,200 deterministically generated Phase 5 original assets (`CC0-1.0` + 20 `SYSTEM-REFERENCE` font stacks) alongside the 85 Phase 4 starter assets, organized across **28 creative categories** and **8 official curated collections**, with **480 WebP display/thumbnail raster pairs** (`960` local S3Mock objects) and zero external URLs.
2. **12 Official Launch Layouts:** Professionally curated early-2000s starter themes compiled at security policy `2026-12-p4-v2`, available immediately for sandboxed preview, read-only source inspection, and one-click apply.
3. **Community Layouts Library (`/layouts`, `/layouts/[slug]`, `/layouts/mine`, `/layouts/submit`):** Discovery, search, isolated cross-origin sandbox preview, read-only View Source, non-destructive One-Click Apply with automatic backup snapshots, favorites, member safety reporting, and a creator submission workflow with mandatory human review.
4. **Governance & Atomic Security Revocation (`/admin/assets`, `/admin/layouts`):** RBAC + mandatory staff MFA + Step-Up MFA controls, real PostgreSQL KPIs, isolated staff sandbox review inspector, and atomic fallback propagation (`SecurityRevocationService`).

---

## 2. Asset Inventory & Honest Resource-Limited Disclosures

| Category | Count | Format / Provenance | Status |
| --- | ---: | --- | --- |
| Phase 4 Starter Retro Assets | 85 | Pure CSS tokens (`CC0-1.0`) | Shipped & Verified |
| Seamless Patterns | 250 | Deterministic procedural CSS (`CC0-1.0`) | Shipped & Verified |
| Pixel Backgrounds | 100 | Deterministic rasterized WebP display+thumb (`CC0-1.0`) | Shipped & Verified |
| Stylized Procedural Scenes | 80 | Deterministic rasterized WebP display+thumb (`CC0-1.0`) | Shipped & Verified |
| Tileable Textures | 100 | Deterministic rasterized WebP display+thumb (`CC0-1.0`) | Shipped & Verified |
| Multi-Stop Gradients | 100 | Pure CSS gradients (`CC0-1.0`) | Shipped & Verified |
| Color Palettes (WCAG AA >= 4.5:1) | 100 | Structured hex palettes (`CC0-1.0`) | Shipped & Verified |
| Borders & Frames | 50 | Pure CSS borders (`CC0-1.0`) | Shipped & Verified |
| Horizontal & Decorative Dividers | 100 | Pure CSS/glyph dividers (`CC0-1.0`) | Shipped & Verified |
| 88×31 Retro Stamps | 150 | Deterministic rasterized WebP display+thumb (`CC0-1.0`) | Shipped & Verified |
| 96×96 Stickers | 150 | Deterministic rasterized WebP display+thumb (`CC0-1.0`) | Shipped & Verified |
| Curated Classic Font Stacks | 20 | `SYSTEM-REFERENCE` safe system font stacks | Shipped & Verified |
| **Total Verified Catalogue** | **1,285** | **0 duplicate hashes, 0 external URLs** | **Active** |

### Honest Resource-Limited Deferrals (Never Faked or Scraped)
- **70 Photorealistic Licensed Stock Backgrounds:** Deferred to owner procurement (`ASSET-PHOTOREAL-LICENSING` in `DECISION_REGISTER.md`). Zero unverified web scrapes or AI-unlicensed images were bundled.
- **20 Self-Hosted WOFF2 Retro Webfonts:** Deferred to owner font-license acquisition (`ASSET-WOFF2-LICENSING` in `DECISION_REGISTER.md`). The 20 seeded font entries use verified zero-CDN `SYSTEM-REFERENCE` system stacks until licensed WOFF2 binaries are approved and hosted first-party.

---

## 3. Creator Submission, Privacy Redaction & Mandatory Human Review

Every member submission (`POST /v1/layouts/submissions` or `POST /v1/layouts/submissions/:id/revisions`) passes through six fail-closed gates:
1. **Standing & Minor Safety Gate:** Requires an active adult-verified account (`user_age_state.age_band === 'adult'`), zero active `suspension`/`permanent_termination`/`read_only`/`posting_restriction`/`profile_editing` enforcements, and enforces a 10/24h submission velocity cap.
2. **Automatic Personal-Data Redactor (`redactLayoutForCommunitySubmission`):** Strips all personal bio copy, handles, and private uploaded `mediaId` references (`ps-media://...`), replacing text with synthetic demo member placeholders while preserving visual theme, typography, layout columns, borders, and curated library asset slugs.
3. **AST Compilation & Sanitization (`compileLayoutForSandbox` at `2026-12-p4-v2`):** Rejects any submission failing strict HTML/CSS allowlisting or referencing unapproved/revoked assets.
4. **Deterministic Impersonation Scanner (`scanLayoutForImpersonation`):** Blocks fake login/password prompts, payment/billing dialogs, forged Pro Supporter/Staff/Admin badges, enforcement notices, and interactive `<form>`/`<input>`/`<button>` controls.
5. **Duplicate Prohibited Hash Blocking:** Rejects resubmission of any `payload_sha256` previously marked `rejected`, `quarantined`, or `removed`.
6. **Phase 2 Universal Moderation Gateway + Mandatory Human Review:** Routes through `ModerationGatewayService` (`contentType: "community_layout_submission"`). Even when automated moderation returns clean, the layout and revision are strictly held in `pending_human_review` — **community layouts NEVER auto-publish**. Only an authorized staff reviewer with live MFA (`layouts.review`) may promote a revision to `published`.

---

## 4. One-Click Apply & Anti-Gaming Popularity Metrics

- **Non-Destructive Apply (`POST /v1/layouts/:slug/apply`):**
  - Verifies all template assets are active and entitled (`strictPublish: true`).
  - Automatically backs up the member's pre-apply Studio draft into `app.profile_layout_revisions` (`status: 'superseded'`).
  - Merges ONLY the template visual theme, `layoutColumns`, decorations, `customCss`, and section style accents via `mergeCommunityLayoutIntoUserDraft()`, strictly preserving the member's personal sections, bio copy, friends list, and identity.
  - Stamps `derived_from_layout_id` and `derived_from_layout_revision_id` on `app.profile_layout_drafts` (and on `app.profile_layout_revisions` when `publishNow: true`) so future security revocations know exact blast radius.
- **Anti-Gaming Popularity (`PopularityMetricsWorker`):**
  - Deduplicated per `(user_id, layout_id)` in `app.community_layout_applications`.
  - Creator self-applies (`is_self_apply = true`) are excluded from `qualified_apply_count`.
  - Score formula: `50%` normalized qualified unique non-self applies + `35%` unique favorites + `15%` 90-day recency decay.

---

## 5. Atomic Security Revocation & Standard Profile Fallback

`SecurityRevocationService` (API step-up MFA endpoints `POST /v1/admin/assets/:id/revoke` and `POST /v1/admin/layouts/:id/revoke`) and `SecurityRevocationWorker` enforce atomic blast-radius containment:
1. Marks target asset (`availability_status = 'revoked'`, `moderation_status = 'quarantined'`) or community layout (`status = 'removed'`) and its revisions immediately unavailable.
2. Immediately stops binary asset serving (`GET /v1/studio/assets/:slug/file` returns `404`).
3. Stamps `revoked_at` on all matching active `app.sandbox_render_bundles` (preview bundles & derived user profile bundles -> renderer immediately returns `410 GONE`).
4. Propagates graceful Standard Profile fallback (`has_custom_layout = false`, `fallback_enforced_reason = 'security_revocation'`) across every affected live `app.profile_layouts` row while preserving all member profile text, bio, and social data.
5. Writes immutable `app.security_revocations` and `app.audit_logs` entries.
