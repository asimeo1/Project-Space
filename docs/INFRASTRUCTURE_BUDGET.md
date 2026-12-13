# Infrastructure Budget (Phase 13 + Railway prep)

**As of:** **2026-12-13** · **Branch:** `launch/railway-staging-preparation`  
**Status:** **Estimates only. Proposed / unverified.** Supports `INFRA-BUDGET` (**Unset**) and `HOST-PROVIDER` (**Proposed:** Vercel web + Railway backends). Nothing is Accepted, purchased, or quoted. **No new paid monitoring** in this prep (Sentry/Better Stack remain deferred).  
**Builds on:** [`INFRASTRUCTURE_COST_MODEL.md`](INFRASTRUCTURE_COST_MODEL.md) (Phase 12) — remapped to Railway-first backends. **It does not replace it and does not verify any price.**

> ## How to read this document
>
> - **No live vendor pricing was fetched for this document.** Every vendor price is `Unknown`. Dollar ranges below are the **Phase 12 planning ranges (themselves unverified)**, re-mapped to the Proposed vendors. They are **order-of-magnitude planning hints, not quotes**.
> - **`Unknown` is deliberate** — do not substitute zero. A row marked `Unknown` is excluded from sums and listed as a gap.
> - **Driver quantities** (requests, storage, DB size, email volume, moderated items) in §4 are **arithmetic on stated assumptions** and are exact *given those assumptions*; the assumptions themselves are guesses (§4.1).
> - **Scenario dollar bands** in §4.3 are **interpolations of unverified tier ranges** and carry **low confidence**; above ~100k MAU they are `Unknown`.
> - Excludes: staff/contractor time, legal/compliance, domain purchases, payment-processor fees (finance not activated), pen tests, taxes/VAT.
> - Re-verify against live vendor pricing pages **before any purchase** and at least quarterly once spending begins.

---

## 1. Proposed stack and what each line pays for

| Line | Proposed vendor | Pricing model (general; **Unverified**) | Price today |
|---|---|---|---|
| Web hosting | Vercel (Next.js `apps/web`) | Per-seat/team plan + usage (bandwidth, function/compute, builds); free/hobby tiers may restrict commercial use — **check terms** | **Unknown** |
| API + workers + sandbox | **Railway** (`space-api`, `space-worker`, `space-sandbox`); Fly samples legacy | Per-service compute × uptime, volumes, bandwidth; lean ~shared-cpu-1x / ~1GB class as **estimate only** | **Unknown** |
| Database | Supabase Postgres (kept) | Plan + compute size + storage + optional PITR add-on + egress | **Unknown** (current hosted baseline: Micro compute, no paid add-ons, plan price not recorded) |
| Redis (AUTH + Lua + persistence; private) | **Railway Redis** (`space-redis`) Proposed; verify Lua/pubsub before Accept | Plugin / memory tier | **Unknown** |
| Object storage | Cloudflare R2 | Storage GB-month + operation classes; egress marketed as free (**Unverified**) | **Unknown** |
| CDN / WAF / DNS | Cloudflare | Free → paid plans | **Unknown** |
| Transactional email | Resend | Monthly volume tiers | **Unknown** |
| Error tracking | Sentry | Events/seat tiers | **Unknown** |
| Uptime/logs/on-call | Better Stack | Monitors, log GB, responders | **Unknown** |
| Moderation (text/image/OCR/AI) | Unselected | Per-call or per-image | **Unknown** (dominant variable) |
| Age assurance | Unselected (Yoti/Persona/Veriff shortlist) | Per verification | **Unknown** |
| Anti-bot | Unselected (Turnstile-class candidate) | Often free tier | **Unknown** |
| KMS / secrets | Unselected | Per key + requests | **Unknown** |
| Backups/PITR | Supabase add-on and/or logical dumps to separate bucket | Add-on + storage | **Unknown** |
| Second (sandbox) domain | Registrar | Annual | **Unknown** (not monthly) |
| Malware scanning | Self-hosted ClamAV worker (candidate) | Compute only | Counted in compute |
| Audio/video | Out of launch scope (images-first Proposed) | — | N/A until decided |

## 2. Tier definitions (carried from Phase 12, Proposed)

| Tier | Intent | Assumptions |
|---|---|---|
| **Lean** | Internal/invite-only alpha, ≤ low hundreds of users, single region, no HA | 1 instance per service; small managed Postgres; small Redis; images only; minimal monitoring; no meaningful paid moderation volume |
| **Growth** | Public beta/early public, thousands of active users | 2+ instances web/API; larger Postgres with backups + PITR; CDN/WAF plan; paid moderation volume; richer monitoring |
| **HA** | Production with availability targets | Multi-zone/replicated Postgres with tested failover; Redis HA; ≥ 2 instances per service across zones; on-call tooling |

## 3. Monthly cost ranges by tier (USD; **unverified planning ranges**)

Source: Phase 12 `INFRASTRUCTURE_COST_MODEL.md`. Phase 13 changes **only the vendor mapping**, not the numbers, because no price was verified.

| Component | Lean | Growth | HA | Phase 13 mapping / note |
|---|---|---|---|---|
| Compute (web + API + worker + sandbox; prod + staging) | 40–120 | 200–800 | **Unknown** | Vercel (web) + Railway (API/worker/sandbox). Splitting web onto Vercel may add a per-seat/plan cost not in the Phase 12 range — **gap** |
| PostgreSQL (prod + staging) | 20–80 | 100–400 | **Unknown** | Supabase; two projects (staging/prod) |
| Backups / PITR | Unknown | Unknown | Unknown | Add-on price unverified |
| Redis (private + persistence) | 10–40 | 50–200 | **Unknown** | Must support Lua + pub/sub; never public TCP |
| Object storage + egress | 5–30 | 50–400 | Unknown | R2; media growth is the driver |
| CDN / WAF / DNS | 0–20 | 20–200 | Unknown | Cloudflare |
| Transactional email | 0–20 | 20–150 | Unknown | Resend |
| Moderation APIs (OCR/image/text) | 20–200+ | 200–2,000+ | Unknown | Vendors unselected |
| Secondary AI moderation | 0–100+ | 100–1,000+ | Unknown | Escalation-dependent |
| Age assurance | **Unknown** | **Unknown** | **Unknown** | Per-verification |
| Anti-bot | 0 if free tier applies (**unverified**) | Unknown | Unknown | |
| KMS / secrets | **Unknown** | **Unknown** | **Unknown** | |
| Monitoring (Sentry + Better Stack) | 0–30 | 30–150 | Unknown | Free tiers may suffice early (**unverified**) |
| Malware scanning | ~0 beyond compute | compute only | compute only | |
| A/V transcoding & moderation | N/A | **Unknown** | **Unknown** | Images-first Proposed |

### Roll-up (excluding every `Unknown` row)

| Tier | Known-range subtotal | Missing from the sum |
|---|---|---|
| **Lean** | **≈ 95–640 / month** | Backups/PITR, age assurance, KMS, domain, Vercel plan if beyond free, any vendor floor prices |
| **Growth** | **≈ 770–5,300+ / month** (open-ended `+` rows are lower bounds on the high end) | Backups/PITR, age assurance, KMS, anti-bot, HA items |
| **HA** | **Unknown** | Most rows lack a verified basis; **do not budget from this table** |

Arithmetic check of the Lean subtotal (low/high): compute 40/120 + Postgres 20/80 + Redis 10/40 + storage 5/30 + CDN 0/20 + email 0/20 + moderation 20/200 + secondary AI 0/100 + monitoring 0/30 = **95 / 640**. Growth: 200/800 + 100/400 + 50/200 + 50/400 + 20/200 + 20/150 + 200/2,000 + 100/1,000 + 30/150 = **770 / 5,300**.

## 4. User-scale scenarios (100 → 1M MAU)

### 4.1 Assumptions (all guesses; change them and recompute)

| # | Assumption | Value | Basis |
|---|---|---|---|
| A1 | DAU as share of MAU | **25 %** | Typical social-product stickiness range; **no product data** |
| A2 | Web+API requests per DAU per day | **60** | Browsing + realtime polling; **no measurement** |
| A3 | Peak-to-average request ratio | **5×** | Rule of thumb |
| A4 | Stored media + derivatives per MAU | **50 MB** | Images-first; heavy-tailed in reality |
| A5 | Database size per MAU | **5 MB** | Rows + indexes + ciphertext; **no measurement** |
| A6 | Transactional emails per MAU per month | **2** | Verification, recovery, notices |
| A7 | Items needing automated moderation per DAU per day | **1** | Posts, comments, uploads, messages sampled; **no measurement** |
| A8 | Month length for volume math | 30 days | |

### 4.2 Derived driver quantities (exact given A1–A8)

| MAU | DAU | API req / day | Avg RPS | Peak RPS (×5) | Media stored | DB size | Emails / month | Moderated items / month |
|---|---|---|---|---|---|---|---|---|
| **100** | 25 | 1,500 | 0.017 | 0.09 | 5 GB | 0.5 GB | 200 | 750 |
| **1,000** | 250 | 15,000 | 0.17 | 0.87 | 50 GB | 5 GB | 2,000 | 7,500 |
| **10,000** | 2,500 | 150,000 | 1.7 | 8.7 | 500 GB | 50 GB | 20,000 | 75,000 |
| **100,000** | 25,000 | 1,500,000 | 17.4 | 86.8 | 5 TB | 500 GB | 200,000 | 750,000 |
| **1,000,000** | 250,000 | 15,000,000 | 173.6 | 868 | 50 TB | 5 TB | 2,000,000 | 7,500,000 |

(Storage uses decimal GB/TB. Peak RPS is API-level and ignores WebSocket connection counts, which matter more for realtime messaging: concurrent connections ≈ a fraction of DAU — **no model**, see §4.4.)

### 4.3 Cost bands per scenario (**low-confidence interpolation of unverified ranges**)

| MAU | Closest tier | Estimated monthly band (USD) | Per-MAU/month | Confidence | Notes |
|---|---|---|---|---|---|
| **100** | Lean (low) | **≈ 95–250** | ≈ 0.95–2.50 | Low | Fixed costs dominate; staging doubles part of compute/DB |
| **1,000** | Lean (high) | **≈ 250–640** | ≈ 0.25–0.64 | Low | Moderation volume still small at 7.5k items/month |
| **10,000** | Growth (low) | **≈ 770–2,000** | ≈ 0.08–0.20 | Low | Backups/PITR, age assurance, KMS **not included** |
| **100,000** | Growth (high) → HA | **≈ 2,500–5,300+ for non-HA; HA Unknown** | ≈ 0.03–0.05+ | Very low | Moderation (750k items/month) and storage/egress dominate; vendor volume pricing and negotiated plans change everything |
| **1,000,000** | Beyond model | **Unknown** | **Unknown** | None | Structural changes likely (read replicas, sharded/queued moderation, dedicated realtime tier, CDN strategy, negotiated vendor contracts). Do not extrapolate dollars from this document |

The "Per-MAU" column is band ÷ MAU and shows the **shape** (strong fixed-cost effect at small scale), not a forecast.

### 4.4 Structural observations by scale (qualitative; not measured)

| Scale | What probably breaks first (hypotheses to test, PRR #25) |
|---|---|
| ≤ 1k | Nothing capacity-related; operational discipline (backups, alerts) dominates |
| 10k | Argon2id login bursts on small API instances; PG connection pool sizing (8 API + 4 worker + 2 ops per instance on Supavisor session mode); outbox/worker lag; moderation provider rate limits |
| 100k | DB size/IO and indexes; Redis memory/ops for rate limiting + Socket.IO; storage/egress; moderation cost; realtime fan-out across API instances; need for read scaling |
| 1M | Architecture and vendor-plan limits; legal/ops staffing (trust & safety) rather than infra alone |

## 5. Cost-driver sensitivity (what moves the bill)

| Driver | Direction | Mitigation that never weakens safety |
|---|---|---|
| Moderated items × per-item price | Linear; likely dominant | Deterministic prefilters first (already built); batch/cache identical content (hash); cap AI escalation by policy, **not** by disabling moderation |
| Media storage & egress | Linear in uploads; egress free-ish on R2 (**Unverified**) | Images-first; quotas; lifecycle expiry of quarantine; no video at launch |
| Realtime connections | Concurrent connections ∝ DAU | Per-user connection cap (`REALTIME_MAX_CONNECTIONS_PER_USER`); sticky/WS-only deployment |
| Argon2id CPU | Login/register bursts | Concurrency semaphore (built); size instances by load test |
| Staging parity | Doubles non-prod spend | On-demand staging; scale-to-zero where supported (**verify**) |
| Log/event volume | Ingestion-priced vendors | Ship redacted, sampled logs; set retention; ingestion caps |
| Age-assurance volume | Per-verification | Verify only when a user requests an adult-gated feature (opt-in) |

## 6. Lifetime Pro ($5 provisional) sustainability sensitivity

**The Pro price and quotas are not changed by this document.** `PROVISIONAL_PRO_PRICE_USD_CENTS = 500` in `packages/shared/src/payments.ts`; quotas in `PROPOSED_PRO_COMMERCIAL_QUOTAS` are Provisional.

A one-time payment funds an **unbounded future cost stream** per user (storage, backups, egress, email, moderation of their content, support). Break-even is a function of **net proceeds** and **monthly cost per Pro user**:

```
months_covered = net_proceeds_per_pro_user / monthly_cost_per_pro_user
```

Net proceeds = $5 − payment-processor fees − chain/network or conversion costs (**fee schedules Unknown**). The matrix below uses **hypothetical** net proceeds and **hypothetical** monthly costs purely to show sensitivity — these are **not** estimates of either quantity.

| Hypothetical net per Pro user | $0.01 / month | $0.05 / month | $0.10 / month | $0.25 / month |
|---|---|---|---|---|
| **$3.50** | 350 months (~29 yrs) | 70 months (~5.8 yrs) | 35 months (~2.9 yrs) | 14 months (~1.2 yrs) |
| **$4.00** | 400 months (~33 yrs) | 80 months (~6.7 yrs) | 40 months (~3.3 yrs) | 16 months (~1.3 yrs) |
| **$4.50** | 450 months (~38 yrs) | 90 months (~7.5 yrs) | 45 months (~3.8 yrs) | 18 months (~1.5 yrs) |

Reading: if a heavy Pro user costs ≥ ~$0.10/month (hypothetical), a $5 one-time payment is exhausted in roughly 3–4 years. Therefore: (a) quotas must be conservative, (b) storage must be priced from **verified** R2/egress rates, (c) the owner should decide an explicit policy for heavy users (quota caps, cold-storage tier, or revisiting price) — **owner decision; not made here**. Light users are cheap; the risk is the tail.

## 7. Budget alerts and safeguards (Proposed)

| Safeguard | Detail |
|---|---|
| Owner-set **monthly hard cap** and **80% alert** | Number is an owner decision (`INFRA-BUDGET` Unset) |
| Vendor-side spend limits/alerts where available | **Verify per vendor**; many plans do not hard-stop |
| Ingestion/egress caps | Logs, errors, R2 operations |
| Moderation volume alerting | Track items/day vs expected; investigate spikes (could be abuse) |
| **Degrade by closing intake, never by removing safety** | On budget pressure use maintenance flags (registration, uploads, invoice creation) and invite caps. **Never** disable moderation, age gates, rate limiting, audit logging, or fail-closed behaviours to save money |
| Monthly budget review | Re-verify prices; update "As of" date |

## 8. Pre-purchase verification checklist

1. Capture current pricing pages (dated screenshots) for Vercel, Fly.io, Supabase, Redis vendor, R2, Cloudflare, Resend, Sentry, Better Stack, chosen moderation and age vendors.
2. Confirm Vercel plan terms for commercial use and team seats; confirm Fly.io VM sizing needed for Argon2id (memory) and FFmpeg (if ever enabled).
3. Confirm Redis tier supports Lua, TLS, persistence, pub/sub throughput.
4. Confirm Supabase plan, compute add-on, PITR price/retention, pooler limits, egress.
5. Estimate staging policy (always-on vs on-demand).
6. Measure real traffic and storage per user during Controlled Launch Stages 1–3; replace A1–A7.
7. Re-run §3–§6 with verified numbers and publish a new "As of" date.

## 9. Classification

| Item | Classification |
|---|---|
| Cost model structure, drivers, scenarios | **Complete (documentation)** |
| Any dollar figure | **Estimate / unverified**; `Unknown` where stated |
| HA tier and ≥1M MAU | **Unknown** |
| `INFRA-BUDGET` | **Unset** — owner must choose a cap |
