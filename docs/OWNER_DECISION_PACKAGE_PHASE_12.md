# Owner Decision Package — Phase 12 (Production Infrastructure)

**Prepared:** 2026-12-12 · **Branch:** `phase-12-production-infrastructure` · **Baseline:** `c9fdf57` / `v0.13.0-admin-expansion`  
**Purpose:** consolidate every owner decision needed before staging/production, with a **Recommended (Proposed)** option for each.

> ## Read this first
>
> - **Nothing in this document is Accepted.** Every "Recommended" option is **Proposed** only. Decisions become final only when the owner records them in `docs/DECISION_REGISTER.md`.
> - **Finance activation and public registration remain `Unset`.** This package gives *prerequisites*, not a recommendation to switch either on.
> - Vendor names are **candidates, not endorsements**. Pricing, availability, terms, regions, certifications and legal suitability have **not** been verified (see [`INFRASTRUCTURE_COST_MODEL.md`](INFRASTRUCTURE_COST_MODEL.md)).
> - Deferring any item is a valid answer. Deferred items keep their linked Production Readiness Register (PRR) gates as **Blocker**.

## Summary table

| # | Decision | Register ID(s) | Register status today | This package | PRR items |
|---|---|---|---|---|---|
| 1 | Hosting provider & topology | `HOST-PROVIDER` | Unset | Recommended (Proposed) | #2, #6 |
| 2 | Infrastructure budget | `INFRA-BUDGET` | Unset | Recommended (Proposed) | #2 |
| 3 | Transactional email | `EMAIL-PROVIDER` | Proposed (Postmark) | Recommended (Proposed) | #8 |
| 4 | Object storage / CDN | `STORAGE` | Proposed (Cloudflare R2) | Recommended (Proposed) | #7, #29, #31 |
| 5 | Backups, retention & RPO/RTO | *new IDs proposed below* | not registered | Recommended (Proposed) | #3, #4, #5 |
| 6 | Monitoring & alerting | *new ID proposed below* | not registered | Recommended (Proposed) | #24 |
| 7 | Moderation vendors | `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE`, `MOD-FILTER-DICTIONARIES` | Unset | Recommended (Proposed) | #28 |
| 8 | Audio/video (media AV) pipeline | `MEDIA-AUDIO-VIDEO-PIPELINE`, `MEDIA-AUDIO-VIDEO-MODERATION` | Unset | Recommended (Proposed) | #34 |
| 9 | Sandbox (untrusted) domain | `SANDBOX-DOMAIN` (with `BRAND-DOMAIN`) | Unset | Recommended (Proposed) | #26, #30 |
| 10 | Finance / payment activation | `FINANCE-PRODUCTION-ACTIVATION-GATE` | **Unset (hard stop)** | **Remains Unset** — prerequisites only | #35 |
| 11 | Public registration | `PUBLIC-REGISTRATION` | **Unset** | **Remains Unset** — prerequisites only | #27 |

New Decision Register IDs for items 5 and 6 (`BACKUP-RETENTION`, `RPO-RTO-TARGETS`, `MONITORING-STACK`) plus `CDN-WAF-ACTIVATION` and `PROD-LIKE-TOPOLOGY` are recorded as **Proposed** in `docs/DECISION_REGISTER.md` (nothing Accepted).

---

## 1. Hosting provider & topology — `HOST-PROVIDER` (Unset)

**Question:** where do web, API, worker and sandbox-renderer run, and where do Postgres/Redis live?

| Option | Sketch | Pros | Cons / unknowns |
|---|---|---|---|
| A | Managed container platform (separate staging + production projects) for the four container images; managed Postgres (continue Supabase, already the approved DB target); managed Redis; Cloudflare in front | Smallest ops burden; matches current Docker images; strong env separation by project/account | Per-vendor costs/limits unverified; Redis with TLS + Lua scripting support must be confirmed (rate limiter requires it) |
| B | Single VPS per environment running the production-like compose stack + managed Postgres | Lowest cost; simple | Manual patching/HA, single point of failure, more security work (host hardening, firewall) |
| C | Hyperscaler (container service + managed Postgres/Redis/KMS) | Native KMS/WAF/IAM; mature HA | Highest complexity/cost; IAM misconfiguration risk for a small team |

**Recommended (Proposed): Option A**, EU region (current hosted Postgres is West EU / Ireland), **separate** staging and production accounts/projects with no shared credentials.  
**Requirements regardless of option:** private networking or allow-listed DB access; TLS everywhere; Redis with persistence, AUTH, TLS and Lua; non-root containers (images already are); secrets injected from a platform secret store (not env files in git).  
**Owner action:** pick an option (or "defer"); name the vendor; confirm region and data-residency expectations.  
**Status after this package:** `Unset` → *Proposed (not Accepted)*.

## 2. Infrastructure budget — `INFRA-BUDGET` (Unset)

**Recommended (Proposed):** plan against the **Lean** column of the cost model (planning range roughly **USD 95–640 / month** before backups, KMS, age assurance and domain; the earlier `ARCHITECTURE.md` early-stage band was ≈ 150–400; all **unverified**), with an explicit owner-set **monthly hard cap** and 80% alert. Growth/HA tiers are decided only after measured traffic.  
**Decision needed from owner:** a monthly cap number and whether staging may run continuously or on-demand.  
**Status:** `Unset` → *Proposed (not Accepted)*. Figures are planning ranges, **not** quotes.

## 3. Transactional email — `EMAIL-PROVIDER` (Proposed: Postmark)

**Options:** Postmark (current Proposed) · another transactional provider · self-hosted SMTP (not recommended: deliverability/abuse burden).  
**Recommended (Proposed):** keep **Postmark** (or equivalent transactional-only provider) with a dedicated sending subdomain; **send-only** API token scope; SPF + DKIM + DMARC (start `p=none`, move to `quarantine`/`reject` after monitoring); bounce and complaint webhooks feeding the outbox; keep delivery semantics **at-least-once with idempotency keys**.  
**Prereqs:** domain (`BRAND-DOMAIN`) decided; provider account; DNS control.  
**Config guard today:** `local_mailpit`/`in_memory_test` rejected outside local.  
**Owner action:** confirm vendor; supply domain; approve sending identity (From address).

## 4. Object storage & CDN — `STORAGE` (Proposed: Cloudflare R2)

**Recommended (Proposed):** S3-compatible storage (Cloudflare R2 candidate, kept behind the existing `STORAGE-ABSTRACTION`) with **two buckets per environment** — private **quarantine** and **approved** — least-privilege per-bucket tokens, signed URLs for private access, and CDN delivery for approved public derivatives only. Lifecycle rules for quarantine expiry follow the still-Unset `MEDIA-RETENTION-WINDOWS`.  
**Alternatives:** AWS S3 + CloudFront; other S3-compatible hosts.  
**Constraints:** S3Mock stays local-only; the config guard already rejects loopback/non-HTTPS storage in staging/production.  
**Owner action:** confirm vendor; approve bucket naming/region; decide egress/cost tolerance.

## 5. Backups, retention & RPO/RTO — PRR #3, #4, #5

| Topic | Options | Recommended (Proposed) |
|---|---|---|
| Backup method | (a) Provider PITR add-on; (b) scheduled encrypted logical dumps to separate object storage; (c) both | **(c) Both** for production: PITR for fine-grained recovery, plus daily encrypted logical dump to a *separate account/bucket* with object-lock/versioning. (Backups do **not** close PRR #14: immutable audit archival is a separate WORM/hash-chain item.) |
| Retention (logical) | various | **14 daily / 8 weekly / 6 monthly**, subject to legal retention and deletion obligations (`RETENTION` Unset) |
| Encryption | provider-managed vs client-side | Client-side encryption with a **backup key separate from DB credentials** (per `SECRETS_INVENTORY.md`) |
| RPO | 24 h / 1 h / 5 min | **≤ 15 min with PITR; ≤ 24 h worst case from logical dump** |
| RTO | 24 h / 8 h / 4 h / 1 h | **≤ 4 h** for database restore in lean tier; tighten only with HA budget |
| Restore drills | ad hoc vs scheduled | **Quarterly** full restore drill incl. ownership/privilege rebuild and 4-role probe, plus a pre-launch drill; record timings |

**Evidence available now:** logical restore on a disposable local DB (`scripts/backup-restore-drill.mjs`) — **not** a substitute for the hosted drill.  
**Owner action:** ratify RPO/RTO and retention (these drive cost); choose backup vendor/location.

## 6. Monitoring & alerting — PRR #24

**Recommended (Proposed):** keep the in-app Phase 12 foundations (structured events, `/admin/infrastructure`, `/admin/logs`, alert-rule records) and add **external**: (1) an uptime monitor on `/v1/health` + `/v1/health/ready` + sandbox `/health` + homepage; (2) a log shipper/aggregator with retention matching the Unset retention decisions and redaction already applied at source; (3) error tracking; (4) a metrics/dashboards service for 5xx rate, Argon2 saturation, outbox DLQ depth, Redis/DB reachability; (5) alert delivery to **email + one chat/pager channel** with an on-call owner. Prefer free/low tiers until traffic exists.  
**Required alerts (minimum):** API/web down, DB or Redis unreachable, 5xx spike, outbox DLQ > 0 for N minutes, worker heartbeat absent (local emitter exists: `apps/worker` writes `worker.heartbeat` into `ops_structured_events` every 60s — external paging still required), disk/connection saturation, certificate expiry.  
**Honesty constraint:** until delivery and paging are tested end-to-end, readiness keeps #24 as **Blocker**.  
**Owner action:** pick vendors (or defer), name the on-call contact, set alert channels.

## 7. Moderation vendors — `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE`, `MOD-FILTER-DICTIONARIES`

**Context:** all adapters fail closed (`unconfigured_fail_closed`) outside `local`; suspected CSAM bypasses general-purpose AI entirely and requires a specialist hash-matching/reporting path (`LEGAL-REPORT`, Unset).

| Capability | Recommended (Proposed) approach | Notes / unknowns |
|---|---|---|
| Secondary AI moderation | Shortlist 2 candidate vendors for a **paid-tier-free** evaluation using **synthetic and public test data only**; require a DPA, zero-retention/no-training terms, EU processing option | Vendors **not** selected here; pricing/terms unverified |
| OCR / image classification | Evaluate a managed image-moderation API against the existing provider interface | Dominant cost variable at scale |
| Malware scanning | **Self-hosted ClamAV** (or equivalent) in an isolated worker container as the lowest-cost default | Signature freshness + resource sizing to verify |
| CSAM specialist matching | Engage a recognised specialist hash-matching service **with legal counsel**; no implementation without the `LEGAL-REPORT` SOP | Do not self-build; do not send suspected material to general AI |
| Filter dictionaries | Owner/legal-approved multilingual dictionaries, dry-run before activation (existing mechanism) | `MOD-FILTER-DICTIONARIES` Unset |

**Owner action:** approve an evaluation (with budget) or defer; no vendor is activated by this package.

## 8. Media audio/video pipeline — `MEDIA-AUDIO-VIDEO-PIPELINE`, `MEDIA-AUDIO-VIDEO-MODERATION`

**Options:** (a) launch **without** audio/video uploads (images only); (b) isolated self-hosted FFmpeg worker + specialist AV moderation vendor; (c) managed transcoding/streaming service + vendor moderation.  
**Recommended (Proposed): (a) for the first controlled launch**, keeping `MEDIA_AV_PIPELINE_UNCONFIGURED` fail-closed; revisit (b)/(c) after image moderation and storage are proven. Local FFmpeg stays `APP_ENV=local` only.  
**Owner action:** confirm AV is out of launch scope or approve a later evaluation.

## 9. Sandbox (untrusted) domain — `SANDBOX-DOMAIN` (with `BRAND-DOMAIN`)

**Requirement (already enforced by config validation):** the sandbox origin must be HTTPS on a **different registrable domain (eTLD+1)** from the app, and must not equal any CORS origin.  
**Recommended (Proposed):** register a **dedicated, unrelated-looking second domain** used *only* for the sandbox renderer (no cookies, no auth, no email), with its own DNS zone/WAF rules and separate signing-key ring. Do not use a subdomain of the main domain.  
**Dependencies:** `BRAND-NAME`/`BRAND-DOMAIN` decide the primary domain first.  
**Owner action:** approve domain purchase (outside the repo) once the brand is chosen.

## 10. Finance / payment activation — `FINANCE-PRODUCTION-ACTIVATION-GATE` (**remains Unset, hard stop**)

**No recommendation to activate.** Activation requires, in order: Phase 10 **External Validation Milestone** gates 1–9 (independent security/code review; Stripe and PayPal sandbox; BTC/LTC testnet; Ethereum Sepolia; Solana Devnet; independent blockchain provider cross-checks; real Discord sync; financial recovery/incident testing) → legal/tax review → KMS/HSM for finance keys (`FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX`) → explicit written owner approval.  
**Phase 12 safeguards (not activation):** the `financeInvoicesDisabled` maintenance lock can *block* invoice creation but can never enable it; config guards reject synthetic finance variables outside local/test.  
**Owner action:** none required now. Keep `Unset`.

## 11. Public registration — `PUBLIC-REGISTRATION` (**remains Unset**)

**No recommendation to enable.** Prerequisites before any discussion: all PRR #1–#26 satisfied with recorded evidence; legally reviewed Privacy Policy, Terms and Community Standards (#20–#22); production age assurance (#11) and anti-bot (#9); email (#8); moderation providers (#28); incident runbooks ratified and rehearsed (#23); monitoring live (#24); production-equivalent load test (#25); final adult–minor policies (#17).  
**If/when discussed (Proposed sequencing, Phase 13):** invite-only/internal first → closed alpha → moderated beta → gradual public, each with an owner go/no-go.  
**Safeguards:** config rejects `PUBLIC_REGISTRATION_ENABLED=true` in staging/production; the `registrationDisabled` maintenance lock can block registration but never enable it.  
**Owner action:** none required now. Keep `Unset`.

---

## Owner response sheet (blank — owner completes)

| # | Decision | Owner response (Approve Proposed / Choose other / Defer) | Date | Initials |
|---|---|---|---|---|
| 1 | Hosting provider & topology | | | |
| 2 | Infrastructure budget (monthly cap) | | | |
| 3 | Transactional email | | | |
| 4 | Object storage / CDN | | | |
| 5 | Backups, retention, RPO/RTO | | | |
| 6 | Monitoring & alerting | | | |
| 7 | Moderation vendors | | | |
| 8 | Audio/video pipeline | | | |
| 9 | Sandbox domain | | | |
| 10 | Finance activation | *Remains Unset* | | |
| 11 | Public registration | *Remains Unset* | | |

Responses must be transcribed into `docs/DECISION_REGISTER.md` (with guard/config updates and tests in the same change) before any item is treated as decided.
