# Phase 1A Security Review — Dependency Advisories

**Date:** 2026-12-09  
**Scope:** Full and production-only `pnpm audit` after Phase 1A foundation.  
**Method:** Document every remaining advisory; apply compatible transitive patches only; do not suppress findings; do not force major upgrades solely to clear audit output.

## Executive summary

| Audit | Before remediation | After remediation |
|---|---|---|
| Full | 39 advisories (3 critical, 12 high, 20 moderate, 4 low) | 22 advisories (3 critical, 4 high, 13 moderate, 2 low) |
| Production-only | 23 advisories (0 critical, 11 high, 10 moderate, 2 low) | **6 advisories (0 critical, 3 high, 3 moderate)** |

Compatible `pnpm.overrides` cleared Nest/Express multipart and query-string advisories without upgrading NestJS major.

**Production critical:** none remaining.  
**Unresolved production high:** PostCSS (via Next.js pin) ×2; Zod ×1 — explicit acceptance required before public exposure.  
**Dev-only critical:** Vitest UI / Tinypool — not shipped in production runtime; deferred major Vitest upgrade.

---

## Remediation applied (compatible)

Root `package.json` `pnpm.overrides`:

| Package | Forced version | Reason |
|---|---|---|
| `multer` | `2.5.0` | Patch Nest `@nestjs/platform-express` transitive DoS advisories |
| `body-parser` | `1.20.9` | Patch Express body parser DoS / limit advisories |
| `qs` | `>=6.16.1` (resolved `6.17.1`) | Patch query-string DoS / array-limit advisories |
| `file-type` | `21.3.2` | Patch ASF/ZIP parser DoS advisories |

**Not applied (breaking or unreviewed major):** NestJS 11.1.18+, Zod 4.6.6+, Vitest 3.2.6+/4.x, PostCSS override under Next’s locked `8.4.31` (attempted pin deferred after install-policy review; Next still resolves `postcss@8.4.31`).

### Advisories resolved by overrides (17)

| Severity | Package | Advisory | Title (short) |
|---|---|---|---|
| high | multer | GHSA-xf7r-hgr6-v32p | DoS via incomplete cleanup |
| high | multer | GHSA-v52c-386h-88mc | DoS via resource exhaustion |
| high | multer | GHSA-5528-5vmv-3xc2 | DoS via uncontrolled recursion |
| high | multer | GHSA-72gw-mp4g-v24j | DoS via deeply nested field names |
| high | multer | GHSA-wc9g-mqfw-jrwm | DoS via crafted multipart field names |
| high | multer | GHSA-535w-7cp7-47q4 | DoS via oversized array index |
| high | multer | GHSA-q7qp-rjg7-q26m | DoS via pending async fileFilter |
| moderate | multer | GHSA-3p4h-7m6x-2hcm | Incomplete cleanup of aborted uploads |
| low | multer | GHSA-qvfw-j98x-7q72 | File size limit bypass race |
| high | body-parser | GHSA-27r3-jxmh-p828 | DoS via trailing bytes after compressed body |
| low | body-parser | GHSA-v422-hmwv-36x6 | Invalid limit value silent disable |
| moderate | qs | GHSA-q8mj-m7cp-5q26 | `stringify` crash on null/undefined |
| moderate | qs | GHSA-x5fp-wj9c-mxmx | Array-limit bypass via bracket keys |
| moderate | qs | GHSA-4mjr-xmp4-gh2g | DoS via attacker-controlled `isBuffer` |
| moderate | qs | GHSA-6pq8-jhm2-2vcw | `arrayFormat: 'comma'` TypeError |
| moderate | file-type | GHSA-5v7r-6r5c-r473 | ASF parser infinite loop |
| moderate | file-type | GHSA-j47w-4g3g-c36v | ZIP decompression bomb |

**Verified installed:** `@nestjs/platform-express` → `multer@2.5.0`. Typecheck, lint, tests, and production builds re-run after overrides: **pass**.

---

## Remaining production advisories (must review)

### P1 — PostCSS via Next.js (2× high, 2× moderate)

| Field | Detail |
|---|---|
| Vulnerable package | `postcss` |
| Installed version | `8.4.31` |
| Advisories | **GHSA-6g55-p6wh-862q** (high, CVE-2026-45623); **GHSA-r28c-9q8g-f849** (high, CVE-2026-73646); **GHSA-qx2v-qp2m-jg93** (moderate, CVE-2026-41305); **GHSA-fxqj-rqcc-2cmp** (moderate, CVE-2026-69153) |
| Dependency chain | `apps/web` → `next@15.5.29` → `postcss@8.4.31` |
| Affected functionality | PostCSS source-map auto-load / CSS stringify when processing CSS strings; potential local file read of `.map` / XSS if untrusted CSS is stringified into HTML `<style>` |
| Classification | **Production** (Next runtime dependency) |
| Reachable now? | **Low for Phase 1A.** No user-submitted CSS processing pipeline yet. Next uses PostCSS at build/dev for app styles under developer control. Profile/layout UGC CSS is **not** implemented in 1A. Risk rises when sandbox/layout CSS ingestion begins. |
| Patched versions | `>=8.5.23` covers the incomplete-fix moderate; highs need `>=8.5.12` / `>=8.5.18` |
| Recommended remediation | Prefer Next.js release that bumps PostCSS; if blocked, carefully evaluate `pnpm.overrides.postcss=8.5.34` and re-run Next build/tests. Do not claim clear until verified. |
| Breaking changes | Override may diverge from Next’s tested PostCSS pin. |
| Temporary mitigations | Do not process untrusted CSS with PostCSS; keep UGC CSS out of Next’s PostCSS pipeline; sandbox UGC separately (already planned). |

### P2 — Zod memory exhaustion (1× high)

| Field | Detail |
|---|---|
| Vulnerable package | `zod` |
| Installed version | `3.25.76` |
| Advisory | **GHSA-mrhx-c7xc-m3w5** (CVE-2023-54404) |
| Dependency chain | `packages/config` → `zod@3.25.76` (consumed by api/web/worker) |
| Affected functionality | Unbounded array schema validation can exhaust memory |
| Classification | **Production** |
| Reachable now? | **Limited.** Config schemas validate environment/config, not arbitrary public payloads. Only array field today is `corsOrigins` from env. No public request-body Zod validation surface in 1A. Advisory `vulnerable_versions: <4.6.6` spans Zod 3; **patch only published on Zod 4.6.6+**. |
| Patched versions | `>=4.6.6` (major) |
| Recommended remediation | Stay on Zod 3 for 1A/1B. When introducing user-input schemas, enforce `.max()` on arrays/records. Plan Zod 4 migration as a dedicated change with test coverage — not a blind bump. |
| Breaking changes | Zod 3 → 4 API changes. |
| Temporary mitigations | Bound all arrays; reject oversized request bodies at HTTP layer when APIs appear (1C+). |

### P3 — `@nestjs/core` SSE injection (1× moderate)

| Field | Detail |
|---|---|
| Vulnerable package | `@nestjs/core` |
| Installed version | `10.4.22` |
| Advisory | **GHSA-36xv-jgw5-4q75** (CVE-2026-35515) |
| Dependency chain | `apps/api` → `@nestjs/core@10.4.22` / `@nestjs/platform-express@10.4.22` |
| Affected functionality | `SseStream._transform()` interpolates `message.type` / `message.id` into SSE output |
| Classification | **Production** |
| Reachable now? | **No.** Codebase has no `@Sse` / SSE stream usage in Phase 1A. |
| Patched versions | `>=11.1.18` |
| Recommended remediation | Defer Nest 10 → 11 until a dedicated upgrade window (Express 5 / peer changes). Re-audit before enabling SSE. |
| Breaking changes | Nest major; possible Express 5. |
| Temporary mitigations | Do not expose SSE endpoints until Nest ≥11.1.18. |

---

## Remaining development / tooling advisories

These are **not** production runtime dependencies of the API/web/worker services. They matter for developer machines and CI runners.

### Critical (dev)

| Package | Version | Advisory | Reachability | Remediation |
|---|---|---|---|---|
| `vitest` | 2.1.9 | **GHSA-5xrq-8626-4rwp** — Vitest UI arbitrary file read/exec when UI server listening (esp. network-exposed, Windows) | Not used: tests run `vitest run` (no UI / `--api` exposure) | Upgrade to Vitest `>=3.2.6` in a dedicated PR; keep UI unbound to LAN |
| `tinypool` | 1.1.1 (via vitest) | **GHSA-5gmw-xhrv-c9v3**, **GHSA-85c8-ppgw-ccpr** — prototype pollution → RCE in worker options | Requires attacker-controlled pool options in test tooling | Comes with Vitest major; do not override Tinypool 2.x under Vitest 2 without compatibility proof |

### High (dev)

| Package | Version | Advisory | Notes |
|---|---|---|---|
| `vite` | 5.4.21 (via vitest) | **GHSA-587h-7wmj-h5pm** | `launch-editor` Windows path bypass; Vitest/Vite dev path only |

### Moderate / low (dev)

Primarily Vitest/Vite/`@vitest/mocker`/esbuild advisories requiring Vitest 4.x or Vite 6.4.4+. Track with the Vitest upgrade. esbuild via `tsup` (build tooling) includes low Windows path-traversal on esbuild **dev server** — not used in production serving.

---

## Architecture reachability notes (Phase 1A)

- Public registration disabled (`PUBLIC_REGISTRATION_ENABLED=false`); production validation rejects enabling it.
- No auth, messaging, media upload, or UGC CSS pipelines implemented.
- Sandbox reports `securityImplemented: false` and does not render untrusted HTML.
- Multer is present transitively via Nest platform-express; no upload endpoints yet, but patched multer reduces latent risk when uploads arrive.
- Object storage is config-only in 1A; S3Mock is local-dev only — see Architecture object-storage section.

---

## Explicit acceptance / blockers

| Item | Severity | Production? | Decision for Phase 1B gate |
|---|---|---|---|
| PostCSS via Next 15.5.29 | high ×2 + moderate ×2 | Yes | **Accept temporarily** for 1B with mitigation (no untrusted CSS); remediate before UGC CSS / public launch |
| Zod 3.25.76 | high | Yes | **Accept temporarily** with bounded schemas; Zod 4 later |
| Nest SSE | moderate | Yes | **Accept** — not reachable; Nest 11 planned upgrade |
| Vitest/Tinypool criticals | critical | No (dev) | **Accept for 1B** with “no Vitest UI on network”; schedule Vitest ≥3.2.6 |

No unresolved **production critical** advisories remain after overrides.

---

## Re-verification after dependency changes

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | Pass |
| `pnpm typecheck` | Pass |
| `pnpm lint` | Pass |
| `pnpm test` | Pass (13 unit tests across packages with tests) |
| `pnpm build` | Pass |
| `pnpm audit --prod` | 6 findings (documented; not suppressed) |
| `pnpm audit` (full) | 22 findings (documented; not suppressed) |

---

## Change log

| Date | Change |
|---|---|
| 2026-12-09 | Initial Phase 1A security review; applied multer/body-parser/qs/file-type overrides; documented remaining Nest/PostCSS/Zod/Vitest findings |
