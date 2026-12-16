# Production Activation Matrix

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Every gate below remains `Not activated`.** Staging database Stage C/C.1/C.2 and owner-reported Railway deploys do **not** flip any gate. Identity/hosting decisions in the Decision Register are not activation evidence. This matrix records *separate* activation gates, their prerequisites, and the evidence the owner must record. It is a checklist, **not** an authorisation.
**Related:** [`CONTROLLED_LAUNCH_PLAN.md`](CONTROLLED_LAUNCH_PLAN.md) · [`PRODUCTION_READINESS_REGISTER.md`](PRODUCTION_READINESS_REGISTER.md) · [`DECISION_REGISTER.md`](DECISION_REGISTER.md) · [`OWNER_DECISION_PACKAGE_PHASE_13.md`](OWNER_DECISION_PACKAGE_PHASE_13.md)

> ## Rules
>
> 1. **No single bypass.** Each gate (G01–G18) is activated independently with its own owner authorisation. Activating one never implies another. In particular **G15 (Finance)**, **G16 (Discord)** and **G18 (Public registration)** are hard stops that remain **Unset**.
> 2. **Fail closed by default.** Every provider is inactive until its gate is activated; unconfigured providers return `503`/refuse. Local/synthetic adapters are rejected outside `APP_ENV=local`/`test`.
> 3. **Evidence over assertion.** A gate flips to `Activated` only when the evidence listed is recorded (date, operator, link). CI success alone is never sufficient.
> 4. **Staging first, production separate.** Each gate is activated on staging, verified, and then separately approved for production. Staging and production never share credentials.
> 5. **Rollback is pre-defined** and must be rehearsed on staging before production activation.
> 6. Statuses: `Not activated` · `Staging activated` · `Production activated`. At authoring, **all are `Not activated`**.
> 7. Owner decisions referenced stay **Proposed/Unset** — this document does not record any as Accepted.

---

## 1. Gate matrix

| Gate | Capability | Proposed provider / mechanism | Register / PRR | Status | Prerequisites (must all hold) | Evidence to record | Rollback |
|---|---|---|---|---|---|---|---|
| **G01** | **Vercel web hosting** | Vercel (`apps/web` only) | `HOST-PROVIDER` (Accepted) · PRR #2, #26 | Not activated | `BRAND-DOMAIN` (or internal host plan); Railway `space-api` staging up; SA-001 global headers fixed; client-IP trust verified (FINAL_SECURITY_AUDIT R-01); preview isolation | Build log; header matrix; cookie/CSRF checks; no-secret bundle scan (`VERCEL_DEPLOYMENT_RUNBOOK.md` §11) | Roll back deployment; unassign domain |
| **G02** | **Backend hosting (API + Socket.IO + workers + sandbox)** | **Railway** (`space-api`, `space-worker`, `space-sandbox`; Redis `space-redis`) | `HOST-PROVIDER` (Accepted), `PROD-LIKE-TOPOLOGY` · PRR #2, #30 | **Not activated**. Owner reported staging deploys; commit SHA, public HTTPS, and `/ready` remain unverified. | Separate staging/prod envs & secrets; prefer dedicated Railway workspace before prod secrets; container images from pinned SHA; private Redis (never public TCP); sticky/WS strategy; non-root images (exist); Dockerfiles (exist); `SANDBOX-DOMAIN` distinct eTLD+1 | Deployment record; `/v1/health/ready`; heartbeat visible externally | Scale to 0 / redeploy previous deployment (schema-compatible only) |
| **G03** | **Supabase hosted migration** | `retro_migrator` over `verify-full` | `HOSTED-MIGRATION-APPROVAL` · PRR #1 | Not activated. Staging C/C.1/C.2 schema is present; gate evidence is still incomplete for activation. | Verified backup + restore (G05); local upgrade rehearsal; owner approval; baseline hash check | `pnpm db:status` before/after; role probes; change record (`SUPABASE_MIGRATION_RUNBOOK.md`) | Restore backup into new instance or forward-fix migration (no down migrations) |
| **G04** | **Managed Redis** | **Railway Redis** (`space-redis`) Proposed; Lua + pub/sub verification pending | `REDIS-PROVIDER` (Proposed) · PRR #6 | Not activated | Private network only; Lua scripting & AUTH/TLS verified on the chosen tier; `RATE_LIMIT_KEY_SECRET` set; failure behaviour (`503`) confirmed; never enable public TCP | Contract test run against the service; rate-limit test; Socket.IO multi-instance test | Point `REDIS_URL` back; API fails closed meanwhile |
| **G05** | **Backups and restore** | Provider PITR and/or encrypted logical dumps to separate bucket | `BACKUP-RETENTION`, `RPO-RTO-TARGETS` (Proposed) · PRR #3, #4, #5 | Not activated | Backup key distinct from DB creds; separate account/bucket; restore drill incl. ownership/privilege rebuild | Restore drill log with timings; 4-role probe results | N/A (add-on); keep previous backups |
| **G06** | **Object storage (R2)** | Cloudflare R2 EU jurisdiction; staging buckets named in `WEBLUNE_BRAND_INFRA_DEPLOYMENT.md` | `STORAGE` (Accepted) · PRR #7, #29, #31 | Not activated. Bucket connectivity and permission probes remain unverified. | Token scoping; quarantine has no public route; signed-URL behaviour verified; lifecycle windows set (`MEDIA-RETENTION-WINDOWS` Unset) | Adapter contract test; promotion flow with synthetic images; purge/legal-hold test | Disable uploads (`uploads` flag); revert endpoint config |
| **G07** | **Transactional email** | Resend | `EMAIL-PROVIDER` (Proposed → Resend) · PRR #8 | Not activated | Domain verified; SPF/DKIM aligned, DMARC `p=none`→policy plan; scoped API key; bounce/complaint webhook verified; outbox DLQ alert (AL-09) | Test mail headers; DLQ drill; idempotency drill (`RESEND_SETUP_RUNBOOK.md` §9) | Revoke key; `EMAIL_PROVIDER=unconfigured` ⇒ outbox queues, nothing sent |
| **G08** | **Monitoring & paging** | Sentry + Better Stack (Proposed) | `MONITORING-STACK` (Proposed) · PRR #24, #36 | Not activated | PII scrubbing verified; session replay off; external heartbeat; alert catalogue AL-01…AL-20 subset live; paging tested end-to-end | Deliberate-outage drill with time-to-notify | Disable DSNs/tokens (adapters inert) |
| **G09** | **Audit WORM / tamper-evidence** | Hash chain + object-locked archive (target design D) | PRR #14 | Not activated | Design implemented; archive credentials separated; retention windows set (`RETENTION` Unset) | Verification run showing detected tamper in a test | N/A |
| **G10** | **Automated moderation (text/AI)** | Vendor TBD | `MOD-AI-PROVIDER`, `MOD-FILTER-DICTIONARIES` (Unset) · PRR #28 | Not activated | Vendor selected; DPA; owner-approved dictionaries; evaluation on **consented/representative** data (not synthetic only); `MODERATION_PROVIDER_MODE` set; fail-closed behaviour on outage verified | Evaluation report with real-data metrics; outage drill | Revert to `unconfigured_fail_closed` (content held) |
| **G11** | **Image / malware / CSAM-specialist scanning** | Vendor TBD (+ optional self-hosted ClamAV) | `MOD-OCR-IMAGE-MALWARE` (Unset) · PRR #28, #16 | Not activated | Scanner decision; specialist hash-matching legal pathway (`LEGAL-REPORT`); **AV fail-closed** (no publish without scan) | Scan-and-reject test with safe test vectors (e.g. EICAR-class); outage ⇒ hold | Disable uploads |
| **G12** | **Age assurance (verified unlock)** | Provider-agnostic; shortlist Yoti / Persona / Veriff | `AGE-ASSURANCE-PROVIDER` (Unset) · `AGE-REGISTRATION-SELF-DECLARED-16PLUS` (Accepted) · PRR #11, #17 | Not activated (registration self-declare OK locally; **verified adult / legal still Blocker**) | Vendor + DPA + legal copy where required; callback authenticity; ≥ test suite in `AGE_ASSURANCE_ARCHITECTURE.md` §7; do not unlock adult caps from DOB alone | Sandbox verification run; negative tests | Disable initiation endpoint; accounts stay `self_declared` |
| **G13** | **Anti-bot** | Cloudflare Turnstile-class candidate | `ANTIBOT-PROVIDER` (Unset) · PRR #9 | Not activated | Site/secret keys per env; hostname binding (`ANTIBOT_EXPECTED_HOSTNAME`); fail-closed on provider outage decided | Challenge success/failure tests | Switch to stricter rate limits; registration flag locked |
| **G14** | **Media scope (images-first / audio-video)** | Images only at launch (**Proposed, needs explicit owner ACK**) | `MEDIA-AUDIO-VIDEO-PIPELINE`, `MEDIA-AUDIO-VIDEO-MODERATION` (Unset) · PRR #34 | Not activated | Owner ACK of images-first; AV product surfaces **retained** with publication refused (`503 MEDIA_AV_PIPELINE_UNCONFIGURED`), not silently removed; messaging to users | Owner decision recorded; UI states honest | N/A |
| **G15** | **Finance (Stripe / PayPal / crypto / ledger activation)** | Existing engines (disabled) | `FINANCE-PRODUCTION-ACTIVATION-GATE` (**Unset, hard stop**) · PRR #35 | **Not activated** | Phase 10 External Validation Milestone gates 1–10 complete; legal/tax review; owner offline treasury xpubs (no keys in platform); live rate feeds decision | Per-gate external evidence (all currently **Pending/Unverified**) | `finance_invoices` lock; disable method |
| **G16** | **Discord bot / role sync** | Discord OAuth bot (allowlisted roles) | Discord decisions (Unset) · PRR #35 | **Not activated** | Real Discord app credentials; allowlisted roles; live sync test | Live sync verification | Disable worker/credential |
| **G17** | **Invite-only registration** | Hashed single-use invite tokens | PRR #27 (prep only) | Not activated | Invite flow implemented + tested (cannot bypass age/email/ToS/anti-bot); caps; revocation; G07, G13 active; legal docs published (PRR #20–#22) | Test evidence; cap enforcement test | Cap = 0; revoke invites; `registration` flag |
| **G18** | **Public registration** | `PUBLIC_REGISTRATION_ENABLED` (code-gated off in staging/production) | `PUBLIC-REGISTRATION` (**Unset, hard stop**) · PRR #27 | **Not activated** | **All PRR #1–#26 satisfied with evidence**; Controlled Launch Stages 2–5 completed; explicit recorded owner sign-off | Owner sign-off entry; readiness review | Re-lock `registration` flag; revert to invite-only |

**Dependency hints (non-exhaustive):** G03 requires G05; G07 requires `BRAND-DOMAIN`; G17 requires G07 + G13 (+ G10–G11 for UGC); G18 requires everything above except G15/G16; G15 is independent of G18 but both are hard stops.

## 2. Activation order (suggested, Proposed)

```
G02 → G03(+G05) → G04 → G06 → G01 → G08 → G07 → G13 → G11 → G10 → G12 → G09 → G14 → G17
                                                                            (then, separately)  G18   and  G15/G16
```
Rationale: foundations first; user-facing and safety providers before inviting anyone; commercial and public gates last and independent.

## 3. Deployment topology and sizing notes (WS-J)

### 3.1 Processes

| Process | Image | Runs | Instances (starting point, Proposed) | Notes |
|---|---|---|---|---|
| Web | `apps/web` | Next.js | Vercel-managed | Not on Fly.io |
| API | `apps/api` | NestJS HTTP + Socket.IO (`RealtimeGateway`) | 1 (Lean) → ≥ 2 (Growth) | Multi-instance requires Redis adapter/pub-sub (`RealtimeBusService`), sticky or WebSocket-only transport; DB pool 8/instance (per integration plan) |
| Worker | `apps/worker` | **Single process runs all workers** (moderation, outbox, retention, phase 5–10 workers, heartbeat) | 1 at Lean | **Multi-instance safety of each worker (leases / `FOR UPDATE SKIP LOCKED` / idempotency) is not re-assessed here — verify before running > 1 instance**. DB pool `max: 8` in `main.ts` |
| Sandbox renderer | `apps/sandbox-renderer` | Zero-privilege HTTP renderer | 1 → 2 | **Separate registrable domain**; no DB/Redis/secrets other than its signing keys |
| Postgres | Supabase | Managed | 1 (Lean) | Pool budget: API 8 + worker 4–8 + ops 2 per instance × instances must fit the plan's limit (**Unknown**) |
| Redis | Managed | TLS + Lua | 1 (Lean) → HA | Used by rate limiter (fail-closed) and Socket.IO |
| Object store | R2 | Buckets per §G06 | — | |

### 3.2 Worker inventory (from `apps/worker/src`)

Moderation (`ModerationJobProcessor`), outbox email (`OutboxEmailDispatcher`), retention purge (`RetentionPurgeWorker` — **hard-blocked in staging/prod** by config), layout popularity & security revocation (`phase5-workers.ts`), blog quality/scheduled publication/ranking/engagement fraud/bulletin expiry (`phase6-workers.ts`), forum reconcile/notification (`phase7-workers.ts`), realtime outbox/messaging notification/purge (`phase8-workers.ts`), progression event/pending-hold/achievement/fraud/leaderboard snapshot/reconciliation (`phase9-workers.ts`), payments: invoice expiry/reward outbox/supporter leaderboard/Discord sync/financial reconciliation (`phase10-workers.ts` — live provider/feed/Discord calls are **fail-closed (`503`) outside local/test** per PRR #35; worker-level gating should be re-confirmed in the acceptance report), heartbeat (`heartbeat.ts`).

### 3.3 Sizing caveats

No production-equivalent load test exists (PRR #25). Memory is dominated by Argon2id (`ARGON2_MEMORY_KIB`, concurrency cap `ARGON2_MAX_CONCURRENCY`) on the API; FFmpeg is **not** deployed in production (AV pipeline fail-closed). Vendor VM sizes and prices are **Unknown**. Treat all instance counts as hypotheses to be measured in Stage 1–3.

## 4. Environment separation requirements

| Rule | Detail |
|---|---|
| Accounts | Separate Vercel projects, Fly.io orgs/apps, Supabase projects, Redis instances, R2 buckets/tokens, Resend keys, Sentry/Better Stack projects for staging vs production |
| Secrets | Per-environment, platform secret store; no secret in Git, Vercel `NEXT_PUBLIC_*`, or chat; rotation dates recorded (`SECRETS_INVENTORY.md`) |
| Data | No production data in staging; synthetic only; staging cannot reach production DB |
| Config guard | `APP_ENV` staging/production reject local providers, loopback storage, `PUBLIC_REGISTRATION_ENABLED=true` |
| Finance | Disabled in both; `approved_for_production` flags unset |

## 5. Evidence log (to be completed by the owner)

| Gate | Env | Activated on | By | Evidence link | Notes |
|---|---|---|---|---|---|
| G01–G18 | — | — | — | — | *Empty at authoring.* |

## 6. Classification

| Item | Classification |
|---|---|
| Matrix definition | **Complete (documentation)** |
| Every gate | **Not activated** |
| Hard stops (G15, G16, G18) | **Unset** |
