# Project Space — Sandbox Threat Model (Phase 4)

> **Status:** Implemented & verified via unit, API integration, DB role isolation, and real headless Chromium Playwright adversarial containment tests.
> **Service:** `apps/sandbox-renderer` + `packages/moderation/src/studio/*`.
> **Policy Version:** `CURRENT_SECURITY_POLICY_VERSION = "2026-12-p4-v2"` (hardened in Phase 4 Security Closure `P4-REV-01`..`P4-REV-08`).

---

## 1. Security Boundary & Trust Model

User-authored Profile Studio HTML and CSS are treated as **permanently untrusted input** — even after sanitization and moderation approval. Defense-in-depth is enforced across five independent layers:

| Layer | Control | Implementation |
| --- | --- | --- |
| **1. AST Sanitization** | Strict `parse5` HTML5 + `css-tree` CSS allowlist; escape decoding before inspection; `.ps-canvas` forced selector scoping; size & node/rule budgets | `packages/moderation/src/studio/html-css-sanitizer.ts`, `security-policy.ts` |
| **2. Entitlement & Media Verification** | Curated starter assets resolved server-side only; custom media must be owned by creator and `status = 'approved'` (Phase 2 quarantine) | `apps/api/src/studio/studio-assets.service.ts` |
| **3. Universal Moderation Gateway** | All publishes & restores moderated (`profile_layout_html_css`); monotonic promotion prevents stale revision regressions | `apps/api/src/studio/studio.service.ts`, `studio-promotion.ts`, `apps/worker/src/moderation-processor.ts` |
| **4. Origin & Privilege Isolation** | Separate `apps/sandbox-renderer` HTTP service on distinct origin (`SANDBOX_ORIGIN`); zero DB credentials, zero `@retro-social/db`, zero `@retro-social/config`, zero session cookies | `apps/sandbox-renderer/src/server.ts`, `render.ts`, `server.test.ts` |
| **5. Browser Containment** | `sandbox=""` (opaque null origin, zero JS, zero forms, zero popups, zero top-navigation) + `referrerPolicy="no-referrer"` + fail-closed CSP | `apps/web/src/app/u/[username]/page.tsx`, `apps/web/src/components/studio/StudioWorkspace.tsx`, `apps/sandbox-renderer/src/render.ts` |

---

## 2. Threat Matrix & Verified Mitigations

### T1 — Cross-Site Scripting (XSS) & Script Execution
- **Vectors:** `<script>`, `<svg onload>`, `<img onerror>`, `<iframe srcdoc>`, `<object>`, `<embed>`, `<math>`, `javascript:` / `vbscript:` / `data:text/html` URIs, `</style>` breakout injection inside CSS.
- **Mitigations:**
  - `parse5` allowlists only safe structural/formatting elements and strips all `on*` attributes, scriptable tags, and non-allowlisted URI schemes.
  - `apps/sandbox-renderer` neutralizes `</style` sequences before emitting `<style>` blocks.
  - Sandbox HTTP response emits `Content-Security-Policy: default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; font-src 'none'; connect-src 'none'; frame-src 'none'; media-src 'none'; ...`.
  - Host embeds iframe with `sandbox=""` (scripts disabled at browser level even if CSP were bypassed).

### T2 — CSS Exfiltration, External Beacons & CSS Escape Bypasses
- **Vectors:** `@import url("https://evil.test/...")`, `background-image: url("https://evil.test/track")`, CSS hex/backslash escape obfuscation (`\75\72\6c(...)`, `\65 xpression(...)`), `@font-face` external probes, `image-set()`, `cross-fade()`, `-moz-binding`, `behavior:`.
- **Mitigations:**
  - All CSS strings undergo full CSS escape decoding before security inspection.
  - `@import`, `@font-face`, `@namespace`, `@charset` at-rules are unconditionally stripped.
  - `url(...)` is rejected for every external URL; only server-resolved approved first-party media URLs (`allowedMediaUrls`) or safe CSS gradients are permitted.
  - Sandbox CSP enforces `connect-src 'none'`, `font-src 'none'`, and restricts `img-src` solely to configured first-party origins (`'self'` by default outside local/test).
  - Playwright E2E verifies `externalRequests === []` across the full adversarial SpaceHey import + publish + public view flow.

### T3 — Host UI Hijacking, Clickjacking & Phishing Overlays
- **Vectors:** `position: fixed`, `position: sticky`, extreme `z-index` (`999999`), negative margins (`margin-top: -500px`), targeting host selectors (`nav .links { display: none !important }`), `<form>` credential harvesting.
- **Mitigations:**
  - `css-tree` rewrites every allowed selector under `.ps-canvas` and drops attempts to target `html`, `body`, `nav`, or host classes.
  - `position: fixed` and `position: sticky` are rejected; `z-index` is clamped within safe canvas bounds (`0..50`); extreme negative margins/transforms are clamped or dropped.
  - `<form>`, `<input>`, `<button>`, `<select>`, `<textarea>` are stripped by the HTML allowlist AND blocked by `form-action 'none'` + `sandbox=""`.
  - Protected host navigation, report button, identity header, and `"View Standard Profile (Default Layout)"` toggle render outside the iframe in host DOM.

### T4 — Unauthorized Capability Token Access & Replay
- **Vectors:** Forged render URLs, guessed bundle IDs, direct requests to `/v1/internal/sandbox/bundles/:tokenHash`, replay of captured HMAC headers, expired bundles, private draft preview enumeration.
- **Mitigations:**
  - Capability tokens are 256-bit cryptographically random values (`randomBytes(32).toString("base64url")`); only their SHA-256 hash (`token_hash`) is stored in `app.sandbox_render_bundles`.
  - `apps/sandbox-renderer` authenticates internal fetches to `/v1/internal/sandbox/bundles/:tokenHash` using versioned HMAC-SHA256 over `v1:${keyId}:${timestamp}:GET:${tokenHash}` with `SANDBOX_RENDER_SIGNING_KEYS` / `SANDBOX_RENDER_SIGNING_SECRET` (required ≥ 32 chars, distinct from `SESSION_SECRET`, non-placeholder in staging/prod, distinct registrable domain between `PUBLIC_ORIGIN` and `SANDBOX_ORIGIN` in production).
  - Host web responses on studio, profile, and layout routes emit `Content-Security-Policy: frame-src <SANDBOX_ORIGIN>; frame-ancestors 'none'; object-src 'none'; base-uri 'self'` locking iframe embeds exclusively to the configured sandbox origin.
  - API verifies signatures using `crypto.timingSafeEqual`, enforces strict 64-hex `tokenHash` validation, enforces ±60s timestamp replay window, rejects stale `securityPolicyVersion` bundles and missing `ownerSessionId` draft previews (`410 GONE`), and re-verifies live mutual-block status on `community_layout_preview` and live active staff roles on `admin_layout_preview`.
  - `apps/sandbox-renderer` independently enforces `data.securityPolicyVersion === SANDBOX_POLICY_VERSION` (failing closed with `502` on drift) and isolates `.ps-code-island` with `contain: layout style paint !important; overflow: hidden !important`.
  - Expired bundles are automatically purged by `apps/worker/src/retention-purge.ts`.
  - `retro_worker_runtime` has zero access to `app.profile_layout_drafts` and only column-scoped `(id, expires_at)` delete privileges on `app.sandbox_render_bundles`.

### T5 — Policy Drift & Stale Sanitized Output
- **Vector:** Historical published revisions compiled under an older security policy version after a new hardening rule ships.
- **Mitigation:** `getPublicUserLayout()` compares `rev.securityPolicyVersion` against `CURRENT_SECURITY_POLICY_VERSION`. On mismatch, it transparently re-compiles and re-verifies entitlements from `canonicalDocumentJson` (failing closed to Standard Profile if rejected).

### T6 — Denial of Service (Parser / Payload Exhaustion)
- **Mitigations:**
  - Hard import size cap: `256 KiB` (`413 IMPORT_PAYLOAD_TOO_LARGE`).
  - Hard `STUDIO_BUDGETS` caps on HTML bytes, CSS bytes, DOM nodes, DOM nesting depth, CSS rules, declarations, and section/block counts.
  - Local AST benchmark confirms worst-case adversarial p95 = **8.60ms** (< 150ms budget).

---

## 3. Verification Evidence

- `packages/moderation/src/studio/phase4-studio-sanitizer.test.ts` (22 unit/adversarial tests)
- `apps/sandbox-renderer/src/server.test.ts` (5 isolation/CSP/HMAC/boundary tests)
- `apps/api/src/studio/phase4-studio.integration.test.ts` (API auth, CSRF, optimistic locking, HMAC, moderation, visibility/block, import/export, restore, reset)
- `apps/web/e2e/phase4-profile-studio.spec.ts` (headless Chromium browser containment, zero external network requests, mobile 375x812 viewport, Standard Profile toggle)

---

## 4. Phase 4 Closure (`2026-12-p4-v2`) & Phase 5 Threat Mitigations

- **T7 — Community Layout Impersonation & Phishing (`scanLayoutForImpersonation`):** Blocks community submissions attempting to spoof login forms, password inputs, payment/billing prompts, forged Staff/Admin/Pro Supporter badges, or interactive form elements.
- **T8 — Personal Data Leakage on Shared Layouts (`redactLayoutForCommunitySubmission`):** Strips personal bio copy, handles, and private user media references (`ps-media://...`) before saving or previewing community layouts, replacing them with synthetic demo member data.
- **T9 — Revoked Asset / Compromised Layout Blast Radius (`SecurityRevocationService` & `0012`/`0013`):** Every sandbox bundle records `asset_refs_json`, `community_layout_id`, and `revoked_at`. On asset or layout revocation (Step-Up MFA required), `GET /v1/studio/assets/:slug/file` returns `404`, active sandbox bundles are stamped `revoked_at` (renderer returns `410 GONE`), and affected live profiles atomically fall back to Standard Profile (`has_custom_layout = false`, `fallback_enforced_reason = 'security_revocation'`) without punishing innocent adopters.
- **T10 — Versioned HMAC & Renderer Abuse:** `apps/sandbox-renderer` signs internal fetches with canonical `v1:<keyId>:<ts>:GET:<hash>` supporting multi-key rotation (`SANDBOX_RENDER_SIGNING_KEYS`) and per-IP token-bucket rate limiting (`429 Too Many Requests`).
- **Phase 5 Verification Evidence:**
  - `apps/api/src/layouts/phase5-layouts.integration.test.ts` (asset discovery/streaming, revocation `404`/`410`/Standard fallback, adult-only submission, impersonation block, redaction, mandatory `pending_human_review`, staff approval, one-click apply with backup + anti-gaming self-apply exclusion)
  - `apps/worker/src/phase5-workers.integration.test.ts` (`PopularityMetricsWorker` & `SecurityRevocationWorker` under least-privilege `retro_worker_runtime`)
  - `apps/web/e2e/phase5-assets-layouts.spec.ts` (Studio asset pagination/filter/insert, Community Layouts preview/source/one-click apply, creator submit, admin review & Step-Up MFA revocation)
