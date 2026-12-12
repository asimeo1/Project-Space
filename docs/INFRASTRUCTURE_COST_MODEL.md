# Infrastructure Cost Model (Phase 12 — Proposed planning ranges)

**As of:** **2026-12** (prepared 2026-12-12)  
**Status:** **Proposed / unverified.** Supports `INFRA-BUDGET` (**Unset**) and `HOST-PROVIDER` (**Unset**). Nothing here is Accepted.

> ## Disclaimer (dated 2026-12)
>
> - These are **order-of-magnitude planning ranges in USD per month**, derived from the earlier estimate bands in `docs/ARCHITECTURE.md` ("Infrastructure cost model — verify before purchase") and engineering judgement. **No vendor was contacted and no price was verified.** They are **not quotes**.
> - Cloud pricing, free tiers, plan names, regional pricing, egress charges, taxes and currency rates change frequently. Anything older than a few months must be re-verified before budgeting.
> - **`Unknown`** means "not estimated because it is vendor-dependent and unverified" — it is deliberately not a number. Do not substitute zero.
> - Excludes: staff/contractor time, legal/compliance review, domain purchases, payment-processor fees (finance is not activated), security audits, and VAT/GST.
> - Staging is assumed to be a **reduced** copy of production, not free.

## Tier definitions (Proposed)

| Tier | Intent | Assumptions |
|---|---|---|
| **Lean** | Internal/alpha, ≤ low hundreds of users, single region, no HA | One instance per service, small managed Postgres, small managed Redis, images-only media, basic monitoring, no paid moderation volume |
| **Growth** | Public beta/early public, thousands of active users | 2+ instances for web/API, larger Postgres, backups + PITR, CDN/WAF plan, paid moderation volume, richer monitoring |
| **HA** | Production with availability targets | Multi-zone/replicated Postgres with automated failover, Redis HA, ≥ 2 instances per service across zones, tested failover, on-call tooling |

## Monthly cost ranges (USD, unverified)

| Component | Lean | Growth | HA | Notes |
|---|---|---|---|---|
| Compute (web + API + worker + sandbox renderer; prod + staging) | 40–120 | 200–800 | **Unknown** (assume ≥ Growth × ~1.5–2 for redundancy; unverified) | Four images; sandbox renderer must be separate origin |
| PostgreSQL (managed, prod + staging) | 20–80 | 100–400 | **Unknown** (HA/replica pricing is vendor-specific) | Current hosted baseline: Supabase Micro compute, zero paid add-ons — **plan price Unknown here** |
| Backups / PITR add-on | Unknown | Unknown | Unknown | Provider-specific; logical dump storage itself is small (see object storage) |
| Redis (managed, TLS + persistence) | 10–40 | 50–200 | **Unknown** | Must support Lua scripts + AUTH + TLS |
| Object storage + egress | 5–30 | 50–400 | Unknown | Media-heavy growth is the main driver; backup bucket extra |
| CDN / WAF / DNS | 0–20 | 20–200 | Unknown | Plan-dependent |
| Transactional email | 0–20 | 20–150 | Unknown | Volume-dependent; verification + recovery emails only |
| Moderation APIs (OCR/image/text) | 20–200+ | 200–2,000+ | Unknown | **Dominant variable**; vendors unselected |
| Secondary AI moderation | 0–100+ | 100–1,000+ | Unknown | Escalation volume dependent; vendor unselected |
| Age assurance | **Unknown** | **Unknown** | **Unknown** | Vendor unset (`AGE-ASSURANCE-PROVIDER`) |
| Anti-bot (e.g., Turnstile-class) | 0 (if a free tier applies — **unverified**) | Unknown | Unknown | `ANTIBOT-PROVIDER` Unset |
| KMS / secrets manager | **Unknown** | **Unknown** | **Unknown** | `MFA-KMS-PROVIDER`, `OUTBOX-KMS-PROVIDER`, `FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX` Unset |
| Monitoring / logs / error tracking / uptime | 0–30 | 30–150 | Unknown | Free tiers may suffice early (**unverified**) |
| Malware scanning (self-hosted ClamAV worker) | ~0 beyond compute | Compute only | Compute only | Counted in compute |
| Audio/video transcoding & AV moderation | Not applicable (out of launch scope) | **Unknown** | **Unknown** | Proposed to defer (`MEDIA-AUDIO-VIDEO-PIPELINE`) |
| Second (sandbox) domain | Unknown (annual registration, billed outside monthly run-rate) | — | — | Not a monthly line item |

## Roll-up (order of magnitude, **excluding all `Unknown` rows**)

| Tier | Known-range subtotal | What is missing |
|---|---|---|
| Lean | **≈ 95–640** | Backups/PITR, age assurance, KMS, domain, any paid vendor fees not listed |
| Growth | **≈ 770–5,300+** | Backups/PITR, age assurance, KMS, anti-bot, HA-related items |
| HA | **Unknown** | Most rows lack a verified basis; do not budget from this table |

(Sums of the low and high ends of the listed ranges; the open-ended `+` rows are lower bounds on the high end.) The Lean subtotal brackets the earlier `ARCHITECTURE.md` early-stage band (**≈ 150–400**); the Growth subtotal overlaps its **≈ 800–2.5k** band but is wider because moderation volume dominates. Treat both as **planning hints only**.

## What to verify before any purchase

1. Current list prices and included quotas for the chosen host, Postgres, Redis, storage/egress, CDN/WAF and email vendors (screenshot/date each).
2. Whether the chosen Redis supports Lua scripting, TLS and persistence at the target tier (rate limiter and Socket.IO adapter depend on it).
3. Moderation/AI/age-assurance vendors: per-call pricing, minimums, DPA/retention terms, regional processing.
4. Egress behaviour for media and backup restores (a restore drill can incur egress).
5. Staging policy: always-on vs on-demand (can roughly halve non-production spend; **unverified**).
6. Owner-set **monthly hard cap** and 80% alert (see `OWNER_DECISION_PACKAGE_PHASE_12.md` §2).

## Review cadence

Re-verify this model **before any purchase** and at least quarterly once spending begins; update the "As of" date with each review.
