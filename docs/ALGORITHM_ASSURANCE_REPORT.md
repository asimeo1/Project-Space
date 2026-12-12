# Algorithm Assurance Report

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Baseline:** `v0.14.0-production-infrastructure` (`1d54e57`), docs tip `ced9f33`
**Companion:** [`ALGORITHM_REGISTRY.md`](ALGORITHM_REGISTRY.md) (IDs referenced below)
**Prepared:** 2026-12 · **Status:** Draft assurance assessment — **not** a certification, **not** a formal verification, **not** a production-readiness claim.

> ## Scope and limits of this report
>
> - The evidence method used for the coverage table in §3 is a **static symbol search** of the repository's test files (is the registered symbol or its module referenced by a test?), plus the test inventory present at baseline. **Test execution results are not reproduced here**; CI status is recorded in `docs/PHASE_13_ACCEPTANCE_REPORT.md` when authored.
> - "No direct reference found" means exactly that. The behaviour may still be exercised **indirectly** through integration/property/E2E tests; line/branch coverage has **not** been measured.
> - Nothing here validates behaviour of external providers (payments, moderation vendors, age-assurance vendors, email, storage, Redis, hosting). Those are **Externally unverified**.
> - No machine-learning model exists in the registry. This report does not assess model accuracy, because there is none to assess; where a vendor model is later configured, `MODERATION_EVALUATION_REPORT.md` governs evaluation.
> - Provisional policy values (XP amounts, level curve, blog weights/thresholds, Pro price, confirmation thresholds, punishment durations) are assessed for **mechanism correctness only**, not for suitability.

---

## 1. Verification principles

| # | Principle | Applied how |
|---|---|---|
| P1 | **Fail closed** | Every security/safety/money algorithm must deny, hold, or return `503` on missing/invalid input or unavailable dependency. Fail-open is a defect. |
| P2 | **Server-authoritative** | Client claims (age, role, price, XP, status, allocation) are never trusted; the server recomputes. |
| P3 | **Determinism where promised** | Pure functions are tested with fixed inputs and, for money/ranking, property/randomised-ordering tests. Versioned policy IDs are asserted. |
| P4 | **Exact arithmetic for money** | Integer/BigInt only; no floating point; round-trip invariants. |
| P5 | **Idempotency and duplicate safety** | Replays, duplicate webhooks/events and double-submits must not double-apply (DB uniqueness, `FOR UPDATE`, advisory locks). |
| P6 | **Concurrency safety** | Race-prone paths (friend requests, invoice settlement, session activity, migrations) need real-database concurrency tests, not mocks alone. |
| P7 | **Boundary values** | Caps and thresholds (input sizes, rule counts, confirmation depth, value tiers) are tested at, below and above the boundary. |
| P8 | **Outage behaviour** | Redis/DB/provider outage behaviour is asserted (e.g. rate limiter `503`), not assumed. |
| P9 | **Provisional ≠ approved** | Provisional rules fail closed in staging/production until `approved_for_production` or an Accepted register entry exists. |
| P10 | **Honest labelling** | Classification vocabulary: **Covered (direct)**, **Covered (indirect only)**, **Gap**, **Externally unverified**, **Provisional policy**. A gap is stated as a gap. |
| P11 | **No invented ML/accuracy claims** | Synthetic corpora measure plumbing, not real-world precision/recall. |
| P12 | **Auditability** | Algorithms with side effects write append-only audit/ledger records; tamper-proof archival is a separate (unmet) requirement (PRR #14). |

## 2. Test inventory at baseline (relevant subset)

Unit/property: `packages/moderation/src/{moderation,studio/module-css-compiler,studio/studio-sanitizer,blogs/blog-quality,forums/forum-moderation,communities/community-theme-validator}.test.ts`, `packages/shared/src/{payments,progression}.test.ts`, `packages/db/src/{age,db-guard,identity,message-crypto,outbox-email,tls,security-gate,events}.test.ts`, `apps/api/src/auth/{auth.primitives,rate-limit,account-eligibility,phase1d-rbac-mfa}.test.ts`, `apps/api/src/admin/phase12/maintenance-gate.test.ts`, `apps/api/src/payments/payments.unit.test.ts`, `apps/api/src/payments/verification/verification-engine.property.test.ts`, `apps/api/src/portfolios/media-transcode.adapter.test.ts`, `apps/worker/src/{heartbeat,outbox-dispatcher,bootstrap}.test.ts`, `packages/config/src/server.test.ts`, `packages/logger/src/redact.test.ts`.

Integration (real PostgreSQL 16/17, Redis 7.4, Mailpit in CI): `apps/api/src/**/phase*.integration.test.ts` (moderation, social, studio, layouts, forums, messaging, progression, payments, safety, themes, admin), `apps/api/src/auth/*integration*`, `apps/api/src/payments/verification/phase10-assurance.integration.test.ts`, `apps/worker/src/**/*.integration.test.ts`, `packages/db/src/*.integration.test.ts` (foundation, concurrency, reset-rebuild, migrator-role, roles, schema-integrity).

Browser E2E: Playwright Chromium smoke (CI job *Browser E2E Smoke*), including Phase 4 adversarial containment.

## 3. Coverage status by registry ID

Legend — **D** Covered (direct): symbol/module referenced by a test file. **I** Covered (indirect only): no direct symbol reference found; plausibly exercised via named integration/property tests; **not measured**. **X** Externally unverified. **P** Provisional policy.

| ID | Algorithm | Evidence found (indicative) | Status | Gap / action in Phase 13 |
|---|---|---|---|---|
| ALG-AUTH-001 | Argon2id + PHC bounds | `auth.primitives.test.ts`, `auth.integration.test.ts` (module-level) | I | Add direct bound-edge tests (min memory/time, max PHC length); production sizing needs load test (PRR #25) |
| ALG-AUTH-002 | Token generation/digest | `auth.primitives.test.ts`, `identity.test.ts` | I | Direct entropy/digest-format assertions |
| ALG-AUTH-003 | Session lifecycle | `auth.integration.test.ts` | I | Confirm revocation-on-eligibility-change and concurrent-activity tests remain present |
| ALG-AUTH-004 | CSRF / same-origin | `auth.primitives.test.ts`, `auth.integration.test.ts` | I | **Cross-origin (Vercel↔API) matrix test required** (see Security Audit SA-ARCH items) |
| ALG-AUTH-005 | Safe redirect | `auth.primitives.test.ts` (**direct**) | D | Boundary corpus (scheme-relative, backslash, encoded) review |
| ALG-AUTH-006 | Trusted client IP | `auth.primitives.test.ts` (**direct**) | D | Re-verify against chosen host's proxy header semantics |
| ALG-AUTH-007 | Redis rate limiter | `rate-limit.test.ts`, `rate-limit.integration.test.ts` | D (module) | Assert outage → `503` and malformed-response rejection explicitly; managed-Redis Lua behaviour **X** |
| ALG-AUTH-008 | MFA / key provider | `phase1d-rbac-mfa.test.ts`, `phase1d-rbac-mfa.integration.test.ts` | D (module) | KMS provider **X** (Unset) |
| ALG-AUTH-009 | Identity policy | `identity.test.ts` | D (module) | — |
| ALG-AUTH-010 | Recovery / verification tokens | `auth-stage1c3-and-audit.integration.test.ts` | I | — |
| ALG-AUTH-011 | Account eligibility | `account-eligibility.test.ts` | D (module) | — |
| ALG-AUTH-012 | RBAC | `phase1d-rbac-mfa*.test.ts`, `phase12-security.regression.test.ts` | D (module) | Extend authz regression index for Phase 13 surfaces |
| ALG-AUTH-013 | Registration pipeline | `auth.integration.test.ts`, `maintenance-gate.test.ts` | I | Invite-only path (if landed) must have tests proving it cannot bypass age/email/ToS/anti-bot |
| ALG-AGE-001 | Age evaluation | `packages/db/src/age.test.ts` | D | Boundary: birthday today, Feb 29, timezone-independent date parts |
| ALG-AGE-002 | Age-assurance boundary | `auth.integration.test.ts` (indirect) | I | **Direct tests**: DOB-only never `verified`; stub rejected in staging/prod; unverified DOB change never relaxes adult gate |
| ALG-AGE-003 | Adult↔minor gating | `phase3-profiles.integration.test.ts`, `phase8-messaging-communities.integration.test.ts` | I / P | Final policy **Provisional** (`MSG-ADULT-MINOR`) |
| ALG-MOD-001 | Moderation pipeline | `moderation.test.ts` (module), `phase2-moderation.integration.test.ts`, `moderation-processor.integration.test.ts` | D (module) | Versioned-policy and provider-outage cases; real vendor **X** |
| ALG-MOD-002 | Text filter | `moderation.test.ts`, `phase11-admin.integration.test.ts` (filter false-positive admin) | D (module) | Multilingual EN/BG/JA + obfuscation synthetic corpus (WS-D) |
| ALG-MOD-003 | Link policy | `moderation.test.ts` (**direct**: `evaluateLinkPolicy`) | D | Boundary corpus (IDN, userinfo, port, shorteners) |
| ALG-MOD-004 | Media sanitisation | `moderation.test.ts` (**direct**: `detectMagicBytesFormat`), `phase2-moderation.integration.test.ts` | D | Polyglot/oversize/decompression-bomb limits; scanner **X** |
| ALG-MOD-005 | Policy catalogue | `phase1e-account-safety.test.ts` | D (module) | Durations/escalation **Unset** |
| ALG-MOD-006 | Enforcement precedence | `phase1e-1f-safety-admin.integration.test.ts` | I / P | — |
| ALG-MOD-007 | Cases / appeals | `phase1e-1f-safety-admin.integration.test.ts` | I | — |
| ALG-MOD-008 | Abuse signals | `phase1e-1f-safety-admin.integration.test.ts` | I / P | Retention **Unset** |
| ALG-MOD-009 | Removal propagation | `phase6-social.integration.test.ts` | I | Realtime/search propagation under multi-instance **X** |
| ALG-MOD-010 | Retention purge | `retention-purge.integration.test.ts` (**direct**) | D | Windows **Unset**; hard-blocked in staging/prod |
| ALG-SBX-001 | Studio HTML/CSS sanitiser | `studio-sanitizer.test.ts`, `phase4-studio.integration.test.ts`, Chromium containment E2E | D (module) | Adversarial corpus extension (WS-B) |
| ALG-SBX-002 | Module CSS compiler | `module-css-compiler.test.ts` (**direct**) | D | Fuzz-style cap boundary tests |
| ALG-SBX-003 | Layout / theme validators | `community-theme-validator.test.ts`, `phase5-layouts.integration.test.ts` | D (module) | — |
| ALG-SBX-004 | Sandbox signing / CSP | `apps/sandbox-renderer/src/{server,boundary}.test.ts` | D (module) | Separate eTLD+1 deployment **X** |
| ALG-SBX-005 | BBCode parser | `forum-moderation.test.ts` (**direct**: `bbcodeToSafeHtml`) | D | Depth/node cap boundaries |
| ALG-SBX-006 | Blog sanitiser + SimHash | `blog-quality.test.ts` (module); no direct `computeSimhash64` reference found | I | Direct SimHash determinism/collision-sanity test |
| ALG-SBX-007 | FFmpeg arg/path guards | `media-transcode.adapter.test.ts` | D | Production AV pipeline **X** (Unset) |
| ALG-RNK-001 | Blog quality score | `blog-quality.test.ts`; no direct `computeWeightedBlogQualityScore` reference found | I / P | Direct weight-sum/threshold tests; weights **Provisional** |
| ALG-RNK-002 | Blog ranking | `phase6-workers.integration.test.ts` | I / P | Weights **Provisional** |
| ALG-RNK-003 | Engagement fraud | `phase6-workers.integration.test.ts` | I / P | — |
| ALG-RNK-004 | Feed / visibility | `phase6-social.integration.test.ts` | I | — |
| ALG-RNK-005 | Discovery / New Members | `phase3-profiles.integration.test.ts` | I / P | Fairness/rotation policy **Provisional** |
| ALG-RNK-006 | Layout popularity | `phase5-workers.integration.test.ts` | I / P | — |
| ALG-PRG-001 | Level curve | `packages/shared/src/progression.test.ts` | D (module) | Monotonicity/boundary tests; curve **Provisional** |
| ALG-PRG-002 | XP ledger | `phase9-progression.integration.test.ts`, `phase9-workers.integration.test.ts` | I / P | Duplicate-event, reversal, concurrent-award tests to confirm; provisional rules fail closed |
| ALG-PRG-003 | Achievements | `phase9-progression.integration.test.ts`, `progression-artwork.test.ts` | I / P | — |
| ALG-PRG-004 | Progression fraud/reconcile | `phase9-workers.integration.test.ts` | I | — |
| ALG-PRG-005 | Leaderboards | `phase9-progression.integration.test.ts` (**direct**: `LeaderboardsService`) | D | Tie-break determinism with `compareLeaderboardEntries` |
| ALG-PRG-006 | Trust eligibility | `phase9-progression.integration.test.ts` (**direct**) | D / P | Level **Provisional** |
| ALG-MSG-001 | Message crypto | `message-crypto.test.ts` (**direct**) | D | KMS **X** |
| ALG-MSG-002 | Outbox envelope | `outbox-email.test.ts`; `outbox-dispatcher.integration.test.ts` | D (module) | Key-rotation re-encryption rehearsal |
| ALG-MSG-003 | Realtime bus/gateway | `phase8-realtime-review.integration.test.ts` | I | Multi-instance + session-revocation regression (WS-J); managed Redis **X** |
| ALG-MSG-004 | Direct-contact decision | `phase8-messaging-communities.integration.test.ts` | I / P | — |
| ALG-FIN-001 | Exact money math | `packages/shared/src/payments.test.ts`, `payments.unit.test.ts` | D (module) | Round-trip and rounding-direction invariants |
| ALG-FIN-002 | Invoice state machine | `payments.unit.test.ts`, `phase10-payments.integration.test.ts` | D (module) | Exhaustive transition-matrix test |
| ALG-FIN-003 | 14-layer engine | `verification-engine.property.test.ts`, `phase10-assurance.integration.test.ts` | I | Property tests cover randomised ordering per register; **X** vs real providers |
| ALG-FIN-004 | Per-asset adapters | same | I / **X** | **No live sandbox/testnet run executed** (all `Unverified`) |
| ALG-FIN-005 | Confirmation/finality | same | I / P | Thresholds **Provisional**; reorg/RBF live **X** |
| ALG-FIN-006 | Attribution | `phase10-assurance.integration.test.ts` | I | Concurrency race tests recorded in PRR as verified locally |
| ALG-FIN-007 | Cross-check | same | I / **X** | Needs two real independent operators |
| ALG-FIN-008 | Financial security | same | I | — |
| ALG-FIN-009 | Ledger | `phase10-payments.integration.test.ts` | I | DB-enforced balance; runtime-role denial tests |
| ALG-FIN-010 | Watch-only guard | `payments.test.ts` | D (module) | — |
| ALG-FIN-011 | Entitlements | `phase10-payments.integration.test.ts` | I / P | Price/milestones **Provisional** |
| ALG-FIN-012 | Reconciliation workers | `phase10-workers.integration.test.ts` | I | — |
| ALG-OPS-001 | Outbox dispatch | `outbox-dispatcher.test.ts`, `outbox-dispatcher.integration.test.ts` | D | Resend transport contract tests (WS-I); provider **X** |
| ALG-OPS-002 | Maintenance gate | `maintenance-gate.test.ts` (**direct**) | D | — |
| ALG-OPS-003 | Log redaction | `phase12-security.regression.test.ts`, `packages/logger/src/redact.test.ts`; no direct `redactLogValue` reference found | I | Direct tests for `ops-redaction.ts` key/string patterns |
| ALG-OPS-004 | Heartbeat | `heartbeat.test.ts` (**direct**) | D | Production emission **X** |
| ALG-OPS-005 | DB target guard | `db-guard.test.ts`, `tls.test.ts` | D (module) | — |
| ALG-OPS-006 | Config validation | `packages/config/src/server.test.ts` | D | Add `resend` provider rules when enum extended |
| ALG-OPS-007 | Probes / readiness | `phase12-ops.integration.test.ts` | I | No synthetic green; hosted probes **X** |

### Summary counts (68 registry rows)

| Category | Meaning | Count (status column, as written above) |
|---|---|---|
| **D** | A test file references the symbol or its module | 33 |
| **I** | No direct reference found; integration/property tests plausibly exercise | 35 |
| Rows additionally flagged **P** (Provisional policy) in the status column | Policy values awaiting owner ratification | 14 (more rows mention provisional policy in the gap column) |
| Rows additionally flagged **X** (Externally unverified) in the status column | Depend on a provider/hosting not exercised | 2 in the status column; **many more** carry an external dependency noted in the gap column (all payment adapters, KMS, managed Redis, moderation/AV vendors, age vendor, email, storage) |

These counts describe how the table above was labelled. They are **not** coverage percentages: the method is symbol search, not coverage instrumentation, and "D" does not imply adequacy.

## 4. Highest-priority assurance gaps (honest list)

| # | Gap | Why it matters | Planned handling (Phase 13) |
|---|---|---|---|
| G1 | Cross-origin cookie/CSRF/CORS matrix not proven for Vercel-hosted web talking to a separately hosted API | A topology change can silently weaken CSRF/cookie assumptions (`__Host-` cookies are host-only) | Same-origin `/api` rewrite default; regression tests; verify before any preview/prod |
| G2 | Age-assurance boundary lacks direct tests for the "DOB never verified" and "stub rejected in prod" invariants | Core child-safety invariant | **Closed (local)** — `age-assurance.boundary.test.ts` (extension) |
| G3 | Direct tests missing for `computeSimhash64`, `computeWeightedBlogQualityScore`, `redactLogValue` | Silent regression risk | **Closed (local)** — `blog-quality.test.ts` + `ops-redaction.test.ts` (extension) |
| G4 | Rate limiter: explicit outage/malformed-reply assertions should be confirmed | Fail-closed claim must be tested, not assumed | Confirm/add (WS-B/J) |
| G5 | Payment verification has **zero** live sandbox/testnet evidence | Money path | Remains **Externally unverified**; gate Unset |
| G6 | Realtime revocation across multiple API instances on managed Redis not exercised | Revoked session could remain connected | Multi-instance regression (WS-J) |
| G7 | Multilingual moderation (EN/BG/JA) and obfuscation have only synthetic evidence | False sense of accuracy | Synthetic harness, labelled as plumbing only (WS-D) |
| G8 | Provisional XP/blog/threshold values could be mistaken as approved | Governance | Registry + PRR #32/#33 keep **Provisional**; prod fail-closed |
| G9 | Argon2id cost parameters unsized for production CPU | Login DoS vs. security tradeoff | Production-equivalent load test (PRR #25) |
| G10 | Line/branch coverage never measured | Cannot claim coverage % | Report as unknown; optional instrumentation later |

## 5. What this report does **not** claim

- No algorithm is "formally verified", "audited by a third party", or "production-ready".
- No external provider has been exercised against any algorithm.
- "Direct" does not mean "adequate": a referenced symbol can still be under-tested.
- Provisional numbers are **not** endorsed.

## 6. Re-assessment triggers

Re-run this assessment when: a registry algorithm changes; a provider is activated; the hosting topology is decided; a Provisional value is ratified; or any `Gap` in §4 is closed (update the row, do not delete history).
