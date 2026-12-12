# Phase 13 Implementation Plan — Final Platform Assurance

**Project:** Project Space (internal codename; public name/domain unset — `@retro-social/branding` / env only)
**Branch:** `phase-13-final-platform-assurance` (from `main`)
**Baseline:** `v0.14.0-production-infrastructure` / `1d54e57`; documentation tip `ced9f33`
**Schema baseline:** migrations `0000`–`0026` locally/CI, **224** `app` tables, 0 `public` tables. **Hosted Supabase remains on `0000`–`0003`** (untouched).
**Status of this document:** Draft plan. Nothing here is Accepted. No section claims production readiness.

> ## Read this first
>
> - Phase 13 is an **assurance and preparation** phase. It reviews, hardens, documents and rehearses locally. It does **not** deploy, purchase, activate vendors, migrate hosted Supabase, change DNS, send real email, take real payments, or enable public registration.
> - Every architecture default below is **Proposed only**. Decisions become final only when the owner records them in `docs/DECISION_REGISTER.md`.
> - `FINANCE-PRODUCTION-ACTIVATION-GATE` and `PUBLIC-REGISTRATION` remain **Unset** (hard stops).
> - Passing CI is **not** production readiness. Local rehearsal is **not** production evidence.
> - Where a code deliverable listed here has not landed on the branch, `docs/PHASE_13_ACCEPTANCE_REPORT.md` (authored at closure) is the authority on what was actually delivered. This plan states intent, not completion.

---

## 1. Locked defaults (Proposed only, never Accepted)

| Concern | Default (Proposed) | Alternative documented | Register ID(s) | Notes |
|---|---|---|---|---|
| Web frontend | **Vercel** — Next.js `apps/web` only | Self-hosted container | `HOST-PROVIDER` | Preview deployments must never reach production DB, finance or real email. |
| API + Socket.IO + workers + sandbox renderer | **Fly.io** containers | **Railway** | `HOST-PROVIDER`, `PROD-LIKE-TOPOLOGY` | Persistent WebSockets, FFmpeg, blockchain watchers and long-lived workers do not fit serverless functions. |
| Database | **Supabase Postgres kept** (Drizzle + `retro_migrator`; no Supabase Auth/SDK) | Other managed Postgres | `HOST-PROVIDER`, `BACKUP-RETENTION` | Opaque server-managed sessions remain the auth model. |
| Transactional email | **Resend** (supersedes Postmark as *preferred candidate*) | Postmark, other | `EMAIL-PROVIDER` | Keep Mailpit/in-memory for local/test. Delivery stays at-least-once with idempotency keys. |
| Object storage | **Cloudflare R2** (S3-compatible, behind `STORAGE-ABSTRACTION`) | Supabase Storage, AWS S3 | `STORAGE` | See `STORAGE_PROVIDER_EVALUATION.md`. |
| Redis | **Managed Redis with TLS + Lua** (persistence, AUTH) | Redis Cloud / Fly-hosted Redis; Lua-less serverless Redis is **not** acceptable | `HOST-PROVIDER` | Rate limiter and Socket.IO adapter require atomic scripts/pub-sub. |
| CDN / WAF | Cloudflare (already **Accepted** as `CDN-WAF`; activation `CDN-WAF-ACTIVATION` Proposed) | — | `CDN-WAF-ACTIVATION` | Not activated. |
| Monitoring | **Sentry + Better Stack** on top of Phase 12 in-app foundations | Alternatives in `MONITORING_PROVIDER_EVALUATION.md` | `MONITORING-STACK` | No fake production metrics. |
| Age assurance | **Provider-agnostic**; shortlist **Yoti / Persona / Veriff** | Any other vendor | `AGE-ASSURANCE-PROVIDER` | DOB ≠ verified. No credentials in Phase 13. |
| Malware/AV | **Fail-closed** | — | `MOD-OCR-IMAGE-MALWARE`, `MEDIA-AUDIO-VIDEO-MODERATION` | Publication without a configured scanner is refused. |
| Launch media scope | **Images-first launch** — *Proposed, needs explicit owner ACK* | Launch with audio/video | `MEDIA-AUDIO-VIDEO-PIPELINE` | Audio/video product surfaces are **kept**; only production *publication* stays gated. No silent removal. |
| Finance activation | **Unset** | — | `FINANCE-PRODUCTION-ACTIVATION-GATE` | Hard stop. |
| Public registration | **Unset** | — | `PUBLIC-REGISTRATION` | Hard stop; `PUBLIC_REGISTRATION_ENABLED` stays `false`. |

---

## 2. Non-negotiables

1. **No** public Vercel deploy, paid infrastructure purchase, hosted Supabase mutation/migration, real Resend send, DNS change, production secret creation, live moderation/age/anti-bot/finance/Discord activation, real wallet address/xpub/key, public registration, merge to `main`, release tag, or "production-ready" declaration.
2. **No Accepted decisions.** Decision Register entries touched in Phase 13 are `Proposed` or `Unset` only.
3. **No fake data.** No invented moderation, security, admin or financial metrics; no placeholder security; synthetic data is labelled and excluded from production rankings.
4. **Fail closed.** Unconfigured providers return `503`/refuse; synthetic/local adapters remain hard-blocked outside `APP_ENV=local`/`test`.
5. **No invented findings.** The security audit records only issues that were actually observed; no Critical vulnerability is asserted without a reproduction.
6. **Honest classification.** Use: Complete · Complete locally · Production-compatible · Externally unverified · Partial · Missing · Deferred · Blocked. Do not mark an item Complete because a category or table exists.
7. **No parallel stacks.** Strengthen existing modules (`packages/moderation`, `apps/api/src/*`, `apps/worker/src/*`); do not duplicate.
8. **No stack replacement** without a Decision Register entry. Opaque sessions, NestJS, Next.js, Drizzle, Postgres are fixed.
9. **No changes to Pro pricing, XP numbers, blog weights, or punishment durations.** Provisional policy stays provisional.
10. **Safety is never traded for cost.** Budget safeguards never disable moderation, age gates, rate limits or audit.
11. **Not legal advice.** Policy/legal documents are drafts for lawyer review.
12. **Owner-executable ops.** Runbooks are written for the owner/operator to run; agents do not execute them against hosted systems.

---

## 3. Workstreams A–Q

Order follows dependency. "Docs" are those in this branch; "Code" items are implemented only where locally verifiable.

| ID | Workstream | Goal | Docs | Code / tests (local only) | External dependency left open |
|---|---|---|---|---|---|
| **A** | Complete platform audit | PRR #1–#36 matrix; requirements traceability; fix material gaps (dead UI, authz holes, unbounded ops) | this plan; `PHASE_13_REQUIREMENTS_TRACEABILITY.md` | Fix defects found; regression tests | Owner decisions |
| **B** | Security assurance | Systematic review web/API/worker/DB/Redis/storage/sandbox/realtime/auth/admin/moderation/payments/CI | `FINAL_SECURITY_AUDIT.md`; extend `PHASE_12_AUTHZ_REGRESSION_INDEX.md` | Regression tests for any real finding; cross-origin cookie/CSRF/CORS tests for Vercel↔API | Independent external review |
| **C** | Algorithm assurance | Register + assurance of critical algorithms | `ALGORITHM_REGISTRY.md`; `ALGORITHM_ASSURANCE_REPORT.md` | Boundary/concurrency/duplicate/outage/versioned-policy tests | Owner ratification of provisional weights |
| **D** | Automated moderation | Strengthen existing pipeline; eval harness; provider evaluation | `MODERATION_EVALUATION_REPORT.md` | Synthetic multilingual corpus (EN/BG/JA + obfuscation), adapter contract tests | Vendor selection, DPAs, live evaluation on real data (not done) |
| **E** | Age assurance & minor safety | Provider-independent session/callback/result model | `AGE_ASSURANCE_ARCHITECTURE.md` | Extend `apps/api/src/auth/providers/security-boundaries.ts`; synthetic local/test only; 16–17 regression | Vendor, DPA, legal review |
| **F** | Media & storage | R2 recommendation; bucket separation; fail-closed AV publish | `STORAGE_PROVIDER_EVALUATION.md` | Pipeline hardening in `packages/moderation/src/media.ts`, `apps/api/src/moderation/media-quarantine.service.ts` | Bucket provisioning, AV vendor |
| **G** | Vercel preparation | Monorepo project config, headers, env audit, preview isolation | `VERCEL_DEPLOYMENT_RUNBOOK.md` | Sample config only; `NEXT_PUBLIC_*` audit | Vercel account, domain |
| **H** | Supabase migration prep | Disposable rehearsal `0004`–`0026`; runbook | `SUPABASE_MIGRATION_RUNBOOK.md` | Local rehearsal scripts/tests | **Hosted apply — owner only** |
| **I** | Resend integration | Config enum + adapter + outbox transport, inactive without secrets | `RESEND_SETUP_RUNBOOK.md` | `resend` config value; provider + transport with contract tests against a mock | Account, DNS (SPF/DKIM/DMARC), API key |
| **J** | Redis / realtime / workers | Topology + sizing; multi-instance Socket.IO revocation regression | topology section in `PRODUCTION_ACTIVATION_MATRIX.md` | Regression tests | Managed Redis provisioning |
| **K** | Financial assurance | Review six engines; keep gate Unset | notes in `FINAL_SECURITY_AUDIT.md`, `ALGORITHM_ASSURANCE_REPORT.md` | Exactness/ordering tests | External validation milestone (10 gates) |
| **L** | Monitoring & ops | Provider evaluation; alert catalogue; WORM design | `MONITORING_PROVIDER_EVALUATION.md` | Hooks into `/admin/{logs,infrastructure,readiness}`; local failure drills | Vendor accounts, paging |
| **M** | Infrastructure budget | Lean/growth/HA + scale scenarios | `INFRASTRUCTURE_BUDGET.md` | — | Live pricing verification |
| **N** | Visual & functional QA | Route inventory; dead/misleading UI; theme/a11y smoke | notes in acceptance report | UI fixes (incl. `apps/web/src/app/invite/page.tsx` placeholder) | Human design review |
| **O** | Privacy / legal / policy | Data-processing inventory; **draft** policy set | drafts only (lawyer review) | Propagation checks | Counsel |
| **P** | Controlled launch & onboarding | Stages 0–7; invite-only registration; activation matrix | `CONTROLLED_LAUNCH_PLAN.md`; `PRODUCTION_ACTIVATION_MATRIX.md` | Hashed single-use invite tokens, expiry, revoke, caps — **without** setting `PUBLIC_REGISTRATION_ENABLED=true` | Owner stage approvals |
| **Q** | Acceptance & owner package | Owner package; acceptance report; register/PRR/progress updates; local + remote CI | `OWNER_DECISION_PACKAGE_PHASE_13.md`; `PHASE_13_ACCEPTANCE_REPORT.md` | Full suite; push; CI | Owner review |

### Workstream checklists

- [ ] **A** PRR matrix (§4) reviewed; each blocker has requirement, current code, gap, risk, proposed resolution, provider, credentials needed, owner decision, cost band, verification, activation prerequisite.
- [ ] **A** Traceability matrix produced with honest classifications.
- [ ] **B** Findings register populated only with observed issues; residual risks recorded.
- [ ] **B** Skipped scanners labelled *skipped*, not passed.
- [ ] **C** Registry IDs resolve to real paths; coverage statuses honest.
- [ ] **D** Eval harness uses synthetic corpus only; no live-data accuracy claims.
- [ ] **E** DOB-only never produces `verified`; unverified DOB change never relaxes adult gates.
- [ ] **F** Quarantine/public/private/derivative/evidence/backup separation documented; AV publish refuses when scanner unconfigured.
- [ ] **G–J** Runbooks owner-executable; no agent-executed hosted step.
- [ ] **K** `FINANCE-PRODUCTION-ACTIVATION-GATE` still Unset; no real addresses/keys anywhere.
- [ ] **L** No fabricated production metrics in admin views.
- [ ] **M** Every price is either dated-and-sourced or `Unknown`.
- [ ] **P** Public registration remains disabled; invite flow cannot bypass age, email, ToS, anti-bot.
- [ ] **Q** Full local suite green; branch pushed; remote CI green; clean tree; **stop**.

---

## 4. PRR #1–#36 dependency matrix

"Phase13Deliverable" states what Phase 13 produces toward the item. **No Phase 13 deliverable by itself closes a Blocker** unless the item is purely documentary and the owner ratifies it. Gate columns are as recorded in `docs/PRODUCTION_READINESS_REGISTER.md` (S = Staging, P = Prod Deploy, R = Public Reg; B = Blocker, N = Non-blocker).

| # | PRR item | S | P | R | Phase13Deliverable (WS) | Closes the gate? | Still needed from owner / outside |
|---|---|---|---|---|---|---|---|
| 1 | Hosted migrations `0004`–`0026` | B | B | B | Local rehearsal + `SUPABASE_MIGRATION_RUNBOOK.md` (H) | **No** | Owner-approved hosted apply via `retro_migrator`, `verify-full` TLS |
| 2 | Separate production environment | N | B | B | Topology in `VERCEL_DEPLOYMENT_RUNBOOK.md`, `PRODUCTION_ACTIVATION_MATRIX.md` (G, P) | **No** | Distinct staging/prod accounts; no shared credentials |
| 3 | Backup retention | N | B | B | Retention proposal carried in runbook (H) | **No** | Activate PITR/dumps; owner ratify `BACKUP-RETENTION` |
| 4 | Restore verification | N | B | B | Strengthen local drill (H) | **No** — hosted restore unverified | Hosted full-ownership restore drill |
| 5 | RPO/RTO | N | B | B | Proposed targets restated (H) | **No** | Owner ratify `RPO-RTO-TARGETS`; measured timings |
| 6 | Hosted Redis | B | B | B | Evaluation + topology (J) | **No** | Provision TLS+Lua Redis; load test |
| 7 | Object storage | B | B | B | `STORAGE_PROVIDER_EVALUATION.md` (F) | **No** | R2 buckets, signed access, lifecycle |
| 8 | Transactional email | B | B | B | Resend adapter + setup runbook (I) | **No** | Account, DNS auth records, provider secret injection, delivery-event webhooks live |
| 9 | Anti-bot | B | B | B | Provider evaluation, local synthetic only (P) | **No** | Vendor activation (`ANTIBOT-PROVIDER` Unset) |
| 10 | Breached-password check | N | B | B | Review of interface/wiring (B) | **No** | Enable k-anonymity provider |
| 11 | Age assurance | N | B (adult) | B | `AGE_ASSURANCE_ARCHITECTURE.md` + provider-independent model (E) | **No** | Vendor, DPA, legal sign-off |
| 12 | MFA KMS/HSM | B | B | B | Design notes in security audit (B) | **No** | Provision KMS (`MFA-KMS-PROVIDER` Unset) |
| 13 | Key rotation | B | B | B | Rotation SOP outline in audit (B) | **No** | KMS + rehearsed re-encryption |
| 14 | Immutable audit archival | N | B | B | WORM design in `MONITORING_PROVIDER_EVALUATION.md` (L) | **No** — DB logs are not WORM | External WORM sink / hash chain |
| 15 | Evidence/abuse retention | N | B | B | Data inventory (O) | **No** | Legal windows (Unset) |
| 16 | Legal reporting (CSAM/imminent harm) | N | B | B | Question list for counsel (O) | **No** | Counsel-approved SOP (`LEGAL-REPORT` Unset) |
| 17 | Adult–minor policies | N | B | B | Regression for 16–17 protections (E) | **No** | Owner final policy |
| 18 | Staff permission matrix | N | B | B | Review in security audit (B) | **No** | Owner sign-off `STAFF-MATRIX` |
| 19 | Punishment durations | N | B | B | None (no change to numbers) | **No** | Owner sets values |
| 20 | Privacy policy | N | B | B | **Draft** only (O) | **No** | Counsel review/publish |
| 21 | Terms of service | N | B | B | **Draft** only (O) | **No** | Counsel review/publish |
| 22 | Community standards | N | B | B | **Draft** only (O) | **No** | Owner approve/publish |
| 23 | Incident response runbooks | N | B | B | Local failure drills (L) | **No** — Phase 12 drafts unratified | Owner ratify + tabletop recorded |
| 24 | Monitoring & alerting | B | B | B | `MONITORING_PROVIDER_EVALUATION.md`, alert catalogue (L) | **No** | Vendor accounts + tested paging |
| 25 | Production load testing | N | B | B | Sizing notes in budget (M) | **No** | Production-equivalent load run |
| 26 | Branding & domain | N | B | B | Domain-dependent steps listed in runbooks (G, I) | **No** | `BRAND-NAME`, `BRAND-DOMAIN`, `SANDBOX-DOMAIN` |
| 27 | Public registration approval | N | N | B | Invite-only registration (P); flag stays `false` | **No** — hard stop | Owner sign-off after #1–#26 |
| 28 | Moderation providers & dictionaries | B | B | B | `MODERATION_EVALUATION_REPORT.md`, contract tests (D) | **No** | Vendor, DPA, owner dictionaries |
| 29 | Showcases / media CDN / profile defaults | B | B | B | Storage evaluation (F) | **No** | Hosted bucket + age vendor + payment gate |
| 30 | Sandbox domain & signing-secret rotation | B | B | B | Topology in runbooks (G, J) | **No** | Separate eTLD+1; managed key rotation |
| 31 | Licensed stock backgrounds / WOFF2 / asset CDN | B | B | B | None beyond bucket notes (F) | **No** | Licences, hosted asset bucket |
| 32 | Blog Quality AI provider / weights | B | B | B | Algorithm registry flags provisional (C) | **No** | Vendor + owner ratification |
| 33 | Progression rule approval | B | B | B | Algorithm registry flags provisional (C) | **No** | Owner ratify XP/levels/ranks |
| 34 | Audio/video pipeline & moderation | B | B | B | Images-first proposal; AV fail-closed (F, D) | **No** | Owner ACK; vendor |
| 35 | Live payments / crypto / Discord / tax | B | B | B | Final assurance review (K); gate Unset | **No** — hard stop | External validation milestone (10 gates) + explicit activation |
| 36 | Phase 11/12 admin & ops console | B | B | B | Hooks for external sinks (L) | **No** | Log sink, metrics, paging, WORM |

Summary: Phase 13 **prepares** every row; it **closes none**.

---

## 5. Dependency order (high level)

```
A (audit) ──► B (security) ──► C (algorithms) ──► D (moderation) ──► E (age)
                                   │                                   │
                                   ▼                                   ▼
                              F (media/storage) ──► G (Vercel) ──► H (Supabase) ──► I (Resend)
                                                                         │
                         J (Redis/workers) ◄─────────────────────────────┘
                              │
                              ▼
        K (finance) ──► L (monitoring) ──► M (budget) ──► N (QA) ──► O (legal) ──► P (launch) ──► Q (acceptance)
```

## 6. Verification approach

| Layer | Method | What it proves | What it does **not** prove |
|---|---|---|---|
| Static | typecheck, lint (package-boundary rules), format | Compilation, boundaries | Behaviour |
| Unit / property | Vitest | Pure logic invariants | Provider behaviour |
| Integration | PostgreSQL 16/17, Redis 7.4, Mailpit in CI | Local DB/role/ledger invariants | Hosted Supabase behaviour, managed Redis behaviour |
| Browser E2E | Playwright Chromium | Local UI flows | Cross-browser, production CDN |
| Supply chain | dependency audit gate, Gitleaks | Known-advisory and secret regressions | Zero-day or unlisted risk; any *skipped* scanner is labelled skipped |
| Rehearsal | Local production-like compose | Image wiring | Hosting, capacity, HA |

## 7. Stop gate

Phase 13 **stops** when all of the following hold. Do not proceed beyond them without explicit owner instruction:

1. Branch `phase-13-final-platform-assurance` pushed; full local suite green; remote CI green; working tree clean.
2. `docs/PHASE_13_ACCEPTANCE_REPORT.md` records honest classifications and open blockers.
3. Decision Register, PRR, `DEVELOPMENT_PROGRESS.md`, `IMPLEMENTATION_ROADMAP.md` updated with **Proposed/Unset** only.
4. **Not done, by design:** merge to `main`, release tag, deploy, hosted migrate, DNS, purchases, activation, Phase 14.

Owner review is the next step; this document does not authorise anything beyond it.

## 8. Out of scope (explicitly)

Phase 14 work; any live vendor integration test with real credentials; real-money testing; public registration; production domain purchase; legal opinion; replacing the stack.

## 9. References

`docs/PRODUCTION_READINESS_REGISTER.md` · `docs/DECISION_REGISTER.md` · `docs/PHASE_12_IMPLEMENTATION_PLAN.md` · `docs/PHASE_12_ACCEPTANCE_REPORT.md` · `docs/OWNER_DECISION_PACKAGE_PHASE_12.md` · `docs/INFRASTRUCTURE_COST_MODEL.md` · `docs/DATABASE_MIGRATION_RUNBOOK.md` · `docs/runbooks/`
