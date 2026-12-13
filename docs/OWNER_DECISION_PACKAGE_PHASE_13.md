# Owner Decision Package — Phase 13 (Final Platform Assurance)

**Prepared:** 2026-12 · **Branch:** `phase-13-final-platform-assurance` · **Baseline:** `v0.14.0-production-infrastructure` / `1d54e57`; docs tip `ced9f33`
**Supersedes (in part):** [`OWNER_DECISION_PACKAGE_PHASE_12.md`](OWNER_DECISION_PACKAGE_PHASE_12.md) where noted (email provider preference; concrete hosting split). Phase 12 items not repeated here remain as written there.
**Purpose:** give the owner one place to see every decision needed before staging/controlled launch, each with a **Recommended (Proposed)** option, alternatives, unknowns and the exact owner action.

> ## Read this first
>
> - **Nothing in this document is Accepted.** Every "Recommended" is **Proposed** only. A decision becomes final only when **you** record it in `docs/DECISION_REGISTER.md`. This package does not edit decisions into "Accepted".
> - **`FINANCE-PRODUCTION-ACTIVATION-GATE` and `PUBLIC-REGISTRATION` remain `Unset` (hard stops).** §20–§21 list prerequisites, **not** recommendations to switch them on.
> - **Pricing is `Unknown` unless a dated source is cited. None was verified for this package.** Figures in `INFRASTRUCTURE_BUDGET.md` are unverified planning ranges.
> - Vendors are **candidates, not endorsements.** Capabilities, regions, certifications, terms and legal suitability are **Unverified**.
> - **Deferring is a valid answer.** Deferred items keep their Production Readiness Register (PRR) gates as **Blocker**.
> - Not legal, tax, or financial advice.
> - No agent action in Phase 13 purchased, created accounts, changed DNS, sent email, called a paid API, migrated hosted Supabase, or deployed anything.

---

## Summary table

| # | Decision | Register ID(s) | Today | Recommended (Proposed) | PRR |
|---|---|---|---|---|---|
| 1 | Web hosting | `HOST-PROVIDER` | Proposed | **Vercel** for `apps/web` only | #2, #26 |
| 2 | Backend hosting (API/WebSocket/workers/sandbox) | `HOST-PROVIDER`, `PROD-LIKE-TOPOLOGY` | Proposed | **Railway** (`space-api`, `space-worker`, `space-sandbox`); Fly samples legacy | #2, #6, #30 |
| 3 | Database | `HOST-PROVIDER`, `BACKUP-RETENTION` | Unset / Proposed | **Keep Supabase Postgres** | #1, #3–#5 |
| 4 | Hosted migration approval | `HOSTED-MIGRATION-APPROVAL` | Unset | Owner approves per run | #1 |
| 5 | Transactional email | `EMAIL-PROVIDER` | Proposed (Postmark) | **Resend** (Postmark superseded as preferred) | #8 |
| 6 | Object storage | `STORAGE` | Proposed (R2) | **Cloudflare R2** | #7, #29, #31 |
| 7 | Managed Redis | `REDIS-PROVIDER` | Proposed | **Railway Redis** (`space-redis`); verify Lua + pub/sub; never public TCP | #6 |
| 8 | Monitoring & paging | `MONITORING-STACK` | Proposed | **Sentry + Better Stack** (deferred — no new paid monitoring in Railway prep) | #24, #36 |
| 9 | Audit immutability | *(new)* `AUDIT-ARCHIVAL` | — | Hash chain + object-locked archive | #14 |
| 10 | Age assurance | `AGE-ASSURANCE-PROVIDER` | Unset | **Provider-agnostic**; shortlist Yoti / Persona / Veriff | #11, #17 |
| 11 | Moderation vendors & dictionaries | `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE`, `MOD-FILTER-DICTIONARIES` | Unset | Escalation-only AI; AV **fail-closed**; no vendor named | #28 |
| 12 | Anti-bot | `ANTIBOT-PROVIDER` | Unset | Turnstile-class candidate | #9 |
| 13 | Launch media scope | `MEDIA-AUDIO-VIDEO-PIPELINE`, `MEDIA-AUDIO-VIDEO-MODERATION` | Unset | **Images-first** (needs your explicit ACK) | #34 |
| 14 | Infrastructure budget | `INFRA-BUDGET` | Unset | Owner-set hard cap + 80% alert | #2 |
| 15 | Controlled launch plan & caps | *(new)* `CONTROLLED-LAUNCH-PLAN` | — | Stages 0–7; placeholder caps | #27 |
| 16 | Brand, domain, sandbox domain | `BRAND-NAME`, `BRAND-DOMAIN`, `SANDBOX-DOMAIN` | Unset | Decide domain strategy | #26, #30 |
| 17 | Backup / RPO / RTO | `BACKUP-RETENTION`, `RPO-RTO-TARGETS` | Proposed | Ratify or amend | #3–#5 |
| 18 | Legal documents & SOPs | `LEGAL-*`, `LEGAL-REPORT` | Unset | Engage counsel; drafts provided | #16, #20–#22 |
| 19 | Provisional policy ratification | `XP-*`, `BLOG-*`, `PRO-*`, `PUNISH-*`, `STAFF-MATRIX` … | Provisional/Unset | List; ratify before relevant stage | #18, #19, #32, #33 |
| 20 | **Finance activation** | `FINANCE-PRODUCTION-ACTIVATION-GATE` | **Unset (hard stop)** | **Remains Unset** | #35 |
| 21 | **Public registration** | `PUBLIC-REGISTRATION` | **Unset (hard stop)** | **Remains Unset** | #27 |

New register IDs suggested above (`HOSTED-MIGRATION-APPROVAL`, `AUDIT-ARCHIVAL`, `CONTROLLED-LAUNCH-PLAN`, and optionally `HOST-WEB` / `HOST-BACKEND` / `REDIS-PROVIDER` if you want finer granularity than `HOST-PROVIDER`) are recorded as **Proposed or Unset only**.

---

## 1. Web hosting — `HOST-PROVIDER` (web)

| | |
|---|---|
| **Question** | Where does the Next.js web app run? |
| **Recommended (Proposed)** | **Vercel**, `apps/web` only; separate staging and production projects; same-origin `/api` rewrite to the backend |
| **Alternatives** | Self-hosted container on the same platform as the API (simplest cookie/IP semantics); Cloudflare-based hosting (not evaluated) |
| **Pros** | Strong Next.js fit; previews; low ops |
| **Cons / unknowns** | Rewrite-proxy client-IP and cookie behaviour **unverified** (`FINAL_SECURITY_AUDIT.md` R-01); plan terms for commercial use and seats **Unknown**; build-time baked origins; global security-header fix needed first (SA-001) |
| **Cost** | **Unknown** |
| **Owner action** | Approve or reject Vercel; create staging project when Stage 1 is authorised; see `VERCEL_DEPLOYMENT_RUNBOOK.md` |

## 2. Backend hosting — `HOST-PROVIDER`, `PROD-LIKE-TOPOLOGY`

| | |
|---|---|
| **Question** | Where do API, Socket.IO, workers and the sandbox renderer run? |
| **Recommended (Proposed)** | **Railway** services `space-api`, `space-worker`, `space-sandbox` (+ `space-redis`), EU region near the database; prefer dedicated Railway workspace before production secrets; **Fly.io** samples retained as legacy alternative (`RAILWAY_DEPLOYMENT_RUNBOOK.md`) |
| **Alternatives** | Other container PaaS; a VPS with Compose (cheaper, more ops/security burden); hyperscaler (most capable, most complex) |
| **Why not serverless** | Persistent WebSockets, long-running workers, FFmpeg/chain monitors |
| **Unknowns** | VM sizing for Argon2id memory; sticky-session/WebSocket behaviour; private networking to Supabase/Redis; worker multi-instance safety (`PRODUCTION_ACTIVATION_MATRIX.md` §3.1); pricing **Unknown** |
| **Owner action** | Pick vendor or defer; confirm region/data-residency expectations |

## 3. Database — keep Supabase Postgres

| | |
|---|---|
| **Recommended (Proposed)** | Keep Supabase as **managed Postgres only** (no Supabase Auth/SDK/Storage). Separate staging and production projects |
| **Alternatives** | Another managed Postgres; self-managed |
| **Unknowns** | Plan/compute, PITR price, pooler limits, default-privilege behaviour, IPv4/IPv6 reachability (`SUPABASE_MIGRATION_RUNBOOK.md` §9) |
| **Owner action** | Confirm; choose staging project; decide backup add-ons (§17) |

## 4. Hosted migration approval — `HOSTED-MIGRATION-APPROVAL`

Hosted Supabase is still on `0000`–`0003`; `0004`–`0029` are local/CI only (journal through underage-report migration `0029`). **Recommended (Proposed):** keep `HOSTED-MIGRATION-APPROVAL` **Unset** and approve **each** hosted run explicitly (SHA, target, backup id, window). Prerequisites: verified backup + restore, local upgrade rehearsal, runbook read. **Owner action:** none now; approve at Stage 1.

## 5. Transactional email — `EMAIL-PROVIDER`

| | |
|---|---|
| **Recommended (Proposed)** | **Resend**, dedicated sending subdomain, send-scoped API keys per environment, SPF + DKIM + DMARC (`p=none` → tighten after reports), bounce/complaint webhooks; **at-least-once** delivery with idempotency keys (never exactly-once) |
| **Supersedes** | Phase 12 preference for Postmark (Postmark remains a valid alternative; the code supports `postmark` today) |
| **Alternatives** | Postmark; other transactional providers; self-hosted SMTP (not recommended) |
| **Unknowns** | Pricing/limits; webhook specifics; DPA/region |
| **Owner action** | Confirm vendor; provide domain (§16); approve From identity; see `RESEND_SETUP_RUNBOOK.md` |

## 6. Object storage — `STORAGE`

| | |
|---|---|
| **Recommended (Proposed)** | **Cloudflare R2** via the existing S3 abstraction; five logical buckets per environment (quarantine, approved, assets-public, evidence, backups); evidence/backups may use S3 Object Lock if R2's lock support is insufficient |
| **Alternatives** | Supabase Storage (couples to DB vendor); AWS S3 + CloudFront |
| **Unknowns** | R2 pricing, presigned-URL/custom-domain constraints, object-lock support, residency |
| **Owner action** | Confirm; approve bucket naming/region; decide egress/cost tolerance; see `STORAGE_PROVIDER_EVALUATION.md` |

## 7. Managed Redis

| | |
|---|---|
| **Requirement** | TLS, AUTH, **Lua scripting**, persistence, pub/sub (rate limiter fails closed `503` without Redis; Socket.IO adapter) |
| **Recommended (Proposed)** | **Railway Redis** (`space-redis`) colocated with backends; private network only; verify Lua + pub/sub before Accept; **avoid** serverless/REST-only Redis that lacks Lua/pub-sub |
| **Unknowns** | Price; HA; failure behaviour |
| **Owner action** | Choose vendor; accept a staging verification test before production |

## 8. Monitoring — `MONITORING-STACK`

| | |
|---|---|
| **Recommended (Proposed)** | **Sentry** (errors; session replay **off**; PII scrubbing) + **Better Stack** (uptime, logs, on-call, optional status page), on top of Phase 12 in-app foundations |
| **Alternatives** | Grafana Cloud, Datadog, self-hosted; see `MONITORING_PROVIDER_EVALUATION.md` |
| **Unknowns** | Pricing, retention, plan features |
| **Owner action** | Confirm; define who is on call and what hours; set severity thresholds (Provisional in the catalogue) |

## 9. Audit immutability — PRR #14

Current logs are DB-permission append-only, **not** WORM or hash-chained. **Recommended (Proposed):** target design "hash chain + periodic export to an object-locked archive under separate credentials"; interim: batch export to locked storage. **Owner action:** decide scope (which tables), retention windows (`RETENTION` Unset), and who holds archive credentials.

## 10. Age assurance — `AGE-ASSURANCE-PROVIDER`

| | |
|---|---|
| **Recommended (Proposed)** | **Provider-agnostic** architecture (implemented as interface + synthetic local adapters only); **shortlist** Yoti, Persona, Veriff — none contacted |
| **Questions for you** | Mandatory vs opt-in for adult-gated features? Age *estimation* acceptable or documents only? How to handle 16–17 without ID? Retention of vendor references? Appeals path? Launch jurisdictions? |
| **Unknowns** | Pricing per verification, regions, DPA, biometric handling |
| **Owner action** | Decide policy questions; authorise vendor trials under DPA; see `AGE_ASSURANCE_ARCHITECTURE.md` |

## 11. Moderation vendors & dictionaries

| | |
|---|---|
| **Recommended (Proposed)** | Deterministic filters first; **one** secondary AI provider for escalations only; image/OCR provider; **fail-closed AV** (e.g. self-hosted ClamAV worker candidate); CSAM specialist hash-matching **with counsel** — **no vendor named or recommended** until a representative evaluation exists |
| **Your decisions** | Approve dictionaries (EN/BG/JA) and thresholds; human-review staffing; data-processing terms |
| **Unknowns** | Everything vendor-specific; real accuracy (**not evaluated**) |
| **Owner action** | Authorise vendor trials; supply/approve dictionaries; see `MODERATION_EVALUATION_REPORT.md` |

## 12. Anti-bot — `ANTIBOT-PROVIDER`

**Recommended (Proposed):** a Turnstile-class provider via the existing `AntiBotProvider` interface (adapter exists); pricing/free-tier **Unverified**. Required before any invite-only launch. **Owner action:** approve vendor; supply site/secret keys per environment.

## 13. Launch media scope — images-first (**needs your explicit ACK**)

| | |
|---|---|
| **Recommended (Proposed)** | Launch with **images** only. Audio/video **product surfaces are kept**; production *publication* stays refused (`503 MEDIA_AV_PIPELINE_UNCONFIGURED`) until `MEDIA-AUDIO-VIDEO-PIPELINE` and `MEDIA-AUDIO-VIDEO-MODERATION` are decided. No silent removal of audio/video features |
| **Alternative** | Delay launch until AV transcoding + AV moderation are chosen (adds vendor cost/complexity) |
| **Why** | AV moderation (speech-to-text, frame sampling, hash-matching) is the highest-cost, highest-risk piece; deferring keeps risk bounded |
| **Owner action** | **Reply with ACK or rejection.** Silence is not consent; the status stays Proposed |

## 14. Infrastructure budget — `INFRA-BUDGET`

**Recommended (Proposed):** plan against **Lean** (≈ 95–640 USD/month known-range subtotal, **unverified**, excludes several `Unknown` rows) with an **owner-set monthly hard cap** and 80% alert; revisit at Stage 3 using measured traffic. Scale scenarios (100 → 1M MAU) and Pro-price sustainability sensitivity are in `INFRASTRUCTURE_BUDGET.md`. **Owner action:** state a cap; decide staging policy (always-on vs on-demand).

## 15. Controlled launch — stages and caps

**Recommended (Proposed):** adopt `CONTROLLED_LAUNCH_PLAN.md` Stages 0–7 with **placeholder** caps (25 → 150 → 1,000 → 5,000). Invite-only throughout until your separate `PUBLIC-REGISTRATION` decision. **Owner action:** set caps and observation periods; name moderation/on-call owners; approve each stage transition explicitly.

## 16. Brand, domain, sandbox domain

`BRAND-NAME`, `BRAND-DOMAIN`, `SANDBOX-DOMAIN` are **Unset**. Needed for: email DNS, Vercel domains, cookies, CSP `frame-src`, Cloudflare. **Recommended (Proposed):** pick the product domain and a **separate registrable domain** for the untrusted sandbox renderer; use internal hostnames for staging until decided. **Owner action:** decide names/domains; the platform does not buy domains for you.

## 17. Backup / RPO / RTO — `BACKUP-RETENTION`, `RPO-RTO-TARGETS`

Carried from Phase 12 (Proposed): 14 daily / 8 weekly / 6 monthly encrypted logical dumps + PITR where available; RPO ≤ 15 min with PITR (≤ 24 h from logical dump); RTO ≤ 4 h lean-tier DB restore; quarterly restore drills. **Owner action:** ratify or amend; authorise PITR add-on (price **Unknown**); require a hosted restore drill before Stage 2.

## 18. Legal documents and SOPs

Needed before any real users: Terms of Service, Privacy Policy (must disclose server-side moderation, third-party processors, retention), Community Standards, Cookie/consent notice if required, DPA register, CSAM/imminent-harm reporting SOP, breach notification SOP, data-subject-rights process, age-assurance copy. Phase 13 provides **drafts for lawyer review only**. **Owner action:** engage counsel in your target jurisdictions; approve publication.

## 19. Provisional policy values awaiting ratification

| Area | IDs | Phase 13 stance |
|---|---|---|
| XP amounts, level curve, ranks, achievements, community level | `XP-AMOUNTS`, `XP-LEVELS`, `XP-RANKS`, `ACHIEVEMENTS`, `COMMUNITY-LEVEL` | Provisional rules **fail closed** in staging/production until `approved_for_production`; not changed |
| Blog quality/ranking weights & AI thresholds | `BLOG-QUALITY-WEIGHTS`, `BLOG-RANKING-WEIGHTS`, `BLOG-AI-THRESHOLDS` | Provisional; not changed |
| Pro price ($5), quotas, milestones | `PRO-QUOTA-ALLOWANCES`, payment provisional constants | Provisional; **not changed**; sustainability sensitivity in budget doc |
| Punishment durations/escalation | `PUNISH-DURATIONS`, `PUNISH-ESCALATION` | Unset |
| Staff permission matrix | `STAFF-MATRIX`, `RBAC-DEFAULT-PERMISSION-MATRIX` | Proposed bundles |
| Adult↔minor messaging, minor visibility | `MSG-ADULT-MINOR`, `MINOR-CONTENT-VISIBILITY`, `CHILD-DEFAULTS-PROPOSED` | Proposed |
| Retention windows | `RETENTION`, `SAFETY-EVIDENCE-RETENTION`, `ABUSE-SIGNAL-RETENTION`, `AUTH-TELEMETRY-RETENTION`, `MEDIA-RETENTION-WINDOWS` | Unset |
| Licensed assets | `ASSET-PHOTOREAL-LICENSING`, `ASSET-WOFF2-LICENSING` | Unset |

**Owner action:** ratify the ones required for the stage you intend next (see activation matrix and launch plan); defer others explicitly.

## 20. Finance activation — `FINANCE-PRODUCTION-ACTIVATION-GATE` — **remains Unset (hard stop)**

Prerequisites only (**not** a recommendation to activate): complete the Phase 10 External Validation Milestone (all 10 gates currently **Pending**): independent security/source review; Stripe sandbox; PayPal sandbox; BTC/LTC testnet; Ethereum Sepolia; Solana Devnet; independent chain-provider cross-checks; real Discord role sync; recovery/incident drills; **explicit activation approval**. Plus tax/legal review, owner-controlled watch-only treasury xpubs (the platform never holds keys), live exchange-rate feed decision, refund/dispute policy, finance on-call. All six methods are **Disabled (fail-closed `503`)** and **Unverified** against any live provider.

## 21. Public registration — `PUBLIC-REGISTRATION` — **remains Unset (hard stop)**

Prerequisites only: **all PRR #1–#26 satisfied with evidence**, Controlled Launch Stages 2–5 completed, explicit recorded sign-off. `PUBLIC_REGISTRATION_ENABLED=true` is rejected by the production/staging config guard by design.

---

## Setup checklist for the owner (what *you* must provide)

| # | Item | Needed for | Phase 13 provides |
|---|---|---|---|
| 1 | Decision on domain(s) and registrar access | G01, G07, G13 | Runbooks |
| 2 | Accounts: Vercel, Railway (prefer dedicated workspace), Supabase (staging + prod), Redis (Railway plugin or Accepted alternative), Cloudflare (R2 + CDN), Resend; Sentry/Better Stack deferred until monitoring gate | Stage 1 | Runbooks/evaluations |
| 3 | Budget cap + billing alerts | All | Budget model |
| 4 | Legal counsel engaged | Stage 2 | Drafts + question list |
| 5 | Named incident/on-call and moderation reviewers | Stage 2 | Runbooks, alert catalogue |
| 6 | Vendor trials under DPA (moderation, age assurance, anti-bot) | Stage 2–3 | Evaluation criteria |
| 7 | ACK on images-first scope | Stage 2 | Proposal |
| 8 | Approval of each hosted migration run | Stage 1+ | Runbook |
| 9 | Secret generation/rotation process (KMS choice) | Stage 1 | Inventory |
| 10 | Stage transition approvals | Each stage | Go/no-go checklist |

## What you should **not** do yet

Do not enable public registration, activate finance, set any `approved_for_production` flag, connect a live payment/Discord credential, point a Vercel preview at production, or share credentials between staging and production.

## Response template (copy into the Decision Register when ready)

```
Decision ID: <ID>   Status: Accepted | Rejected | Deferred   Date: <YYYY-MM-DD>
Chosen option: <…>   Conditions: <…>   Owner: <name>   Evidence/links: <…>
```
