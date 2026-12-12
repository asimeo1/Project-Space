# System Architecture

## Overview

Modular monolith on **TypeScript + Node.js**, split into deployable processes that share one codebase:

| Process | App | Role |
|---|---|---|
| Web | `apps/web` | Next.js public site + admin UI |
| API | `apps/api` | NestJS REST + Socket.IO gateway |
| Worker | `apps/worker` | Interval pollers over Postgres (transactional outbox + job tables) for moderation, media, email, XP, payments, realtime fan-out (no BullMQ/Redis job queue) |
| Sandbox | `apps/sandbox-renderer` | Untrusted profile/layout HTML host |

Shared packages: `packages/shared` (types), `packages/db` (Drizzle schema + migrations + server client), `packages/moderation` (parsers/filters), `packages/design-tokens`, `packages/branding`, `packages/config`, `packages/logger`.

Phase **1B** delivers the identity/security schema foundation in `packages/db` (users, credentials, sessions, tokens, MFA, age, consent, RBAC, audit, outbox). Auth **endpoints** remain Phase 1C. Social/blog/forum tables are **not** created early.

## High-level diagram

```mermaid
flowchart TB
  user[Browser] --> cf[Cloudflare_CDN_WAF]
  cf --> web[Next.js_Web_Admin]
  cf --> api[NestJS_API]
  web --> api
  api --> pg[(PostgreSQL)]
  api --> redis[(Redis)]
  api --> s3[(Object_Storage)]
  api --> outbox[Postgres_Transactional_Outbox]
  outbox --> workers[Worker_Pollers]
  workers --> pg
  workers --> s3
  workers --> modProviders[Moderation_Providers]
  api --> ws[Socket_Gateway]
  ws --> redis
  sandbox[Profile_Sandbox_Origin] --> assets[Approved_Assets_CDN]
  user --> sandbox
```

## Domain modules

Identity · Accounts · Profiles · ProfileRendering · ProfileEditor · Friends · Feed · Posts · Blogs · BlogQualityEngine · BlogRanking · Comments · Messaging · Forums · Communities · Layouts · Assets · Search · Progression · Achievements · Leaderboards · Subscriptions · Moderation · Enforcement · Reports · Appeals · Incidents · Administration · Analytics · Notifications · AuditLogging · Security · Branding · Media · LinkPolicy · RateLimit

### Blogs Quality & Ranking Architecture (Phase 6+ — planned, not implemented in Phase 1B)

The **Blog Quality Engine** and **Blog Ranking Engine** operate as worker/API components **strictly downstream of Universal Safety Moderation** (see [`BLOGS_SPECIFICATION.md`](BLOGS_SPECIFICATION.md)):

```mermaid
flowchart LR
  blogSubmit[Blog_Or_Revision] --> safetyMod[Universal_Safety_Moderation_Fail_Closed]
  safetyMod -->|quarantine_or_reject| safetyBlock[Blocked_Or_Quarantined]
  safetyMod -->|approved| detChecks[Deterministic_Spam_Duplicate_Checks]
  detChecks --> aiQuality[AI_Quality_Assessment_Structured_Advisory]
  aiQuality -->|outage_fallback| unrankedApproved[Approved_No_Quality_Ranked_Discovery]
  aiQuality -->|scored| rankingEngine[Organic_And_Personalised_Ranking]
```

- Mandatory safety moderation is **fail-closed**; a Blog Quality Engine outage never bypasses safety and instead excludes unassessed entries from quality-ranked discovery (`Top Entries`, `For You`, `Rising Blogs`).
- Deterministic checks (hashing, near-duplicate shingles, repetition/entropy, burst rules) run before AI calls; AI outputs are structured advisory JSON only and never trigger privileged account actions.
- All discovery and recommendation queries enforce visibility, minor protections, blocks, moderation states, and account restrictions.

### Dependency rules

1. **Enforcement** is a dependency of every write-capable social module.
2. **Moderation** sits in front of publish/deliver paths.
3. Clients never assign XP, roles, entitlements, or punishment state.
4. Community roles never grant platform admin powers.
5. Sandbox origin has no access to session cookies or admin APIs.

## Request path (authenticated write)

1. Cloudflare (WAF, bot score, TLS)
2. NestJS AuthGuard (session)
3. EnforcementGuard (account status: mute/suspend/terminate)
4. RateLimitInterceptor
5. DTO validation
6. Permission / privacy checks
7. Moderation pre-check (sync or async pending)
8. Persist + emit events
9. Audit / security log as required

## Realtime

- Socket.IO on API with Redis adapter
- Rooms: `user:{id}`, `conversation:{id}`, `admin:alerts` (permissioned)
- Events: message create/remove, unread, restriction update, session revoke, notification badge
- Clients reconcile via REST after reconnect; WS is not sole source of truth

## Profile rendering isolation

1. Approved profile document stored server-side
2. Sandbox serves static sanitized HTML/CSS under strict CSP (no scripts)
3. Parent page embeds iframe from sandbox origin
4. Platform chrome (nav, report, block) remains outside iframe
5. Admin previews use the same or stronger isolation

## Media pipeline

Upload (signed) → quarantine bucket → type/size/malware/re-encode/EXIF strip → moderation → approved bucket/CDN URL → revoke on quarantine

Unapproved objects never receive public URLs.

## Subscriptions

Stripe Billing → verified webhooks → idempotent `payment_events` → `entitlements` → badge / exclusive assets / supporter leaderboard eligibility

## Scaling path

1. Vertical scale API/web; separate worker replicas
2. Postgres read replicas for leaderboards/feeds
3. Redis cluster for rate limits / Socket.IO
4. Split realtime gateway only when needed
5. Avoid premature microservice split of domain modules

## Environments

| Env | Purpose |
|---|---|
| local | Docker Compose (loopback-bound): Postgres, Redis, S3Mock (S3-compatible), Mailpit |
| staging | Production-like; same fail-closed config validation as production; real WAF rules in monitor mode |
| production | Origin shielded; admin behind stronger access; object storage S3-compatible (Cloudflare R2 proposed, Decision `STORAGE` Proposed) |

Separation rules and what each environment rejects: [`PRODUCTION_ENVIRONMENT_MODEL.md`](PRODUCTION_ENVIRONMENT_MODEL.md). Secrets: [`SECRETS_INVENTORY.md`](SECRETS_INVENTORY.md). Infra threats: [`INFRASTRUCTURE_THREAT_MODEL.md`](INFRASTRUCTURE_THREAT_MODEL.md).

## Security hardening emphasis

- All application logic in TypeScript/Node — not static HTML sites
- Server-authoritative authorization and enforcement
- UGC HTML/CSS treated as hostile input
- Mandatory staff MFA
- Tamper-evident audit for consequential admin actions
- Secrets never in frontend bundles

## Real-time authorization (P0-10)

Socket.IO is a transport, not an authorization store.

Authorization checks occur at:

1. Connection authenticate (valid session; not revoked)  
2. Room join (conversation membership / permission)  
3. Every outbound send attempt  
4. History fetch APIs  
5. Reconnect (re-validate session + membership)  

Immediate revocation / room kick when:

- Suspension, termination, emergency restriction  
- Session revoke  
- Removed from conversation/group  
- Block relationship changes affecting the conversation  
- Relevant privacy or age-restriction changes  

Clients with an old socket **must not** continue receiving privileged events after revocation — server leaves rooms and may force disconnect.  
DB membership and message visibility remain authoritative. Use **transactional outbox** (`outbox_events`) for events that must commit with DB state (message create/delete, restriction updates).

## Security implementation timing (P0-11)

| Phase | Required protection |
|---|---|
| 1 | Auth rate limits; secure config validation; secrets; trusted proxy; security events; basic anti-abuse; monitoring skeleton |
| 2 | Distributed social rate limits; moderation queues; abuse detection |
| 3+ | Secure each new endpoint as introduced |
| 12 | Production WAF tuning, DDoS validation, load tests — **not** first introduction of fundamentals |

## Data protection & ops (cross-cutting)

- Data minimisation; retention categories; legal holds; deletion/export lifecycle  
- Privacy-conscious analytics (no private message bodies)  
- Backup/restore, incident response, queue health, provider outage runbooks, deployment rollback  

## Object storage environments

Application code must talk to an **S3-compatible API** through a provider-independent client abstraction (endpoint, region, credentials, buckets, path-style). Do **not** couple features to S3Mock, MinIO, LocalStack, or a single production vendor SDK behaviour beyond the S3 API.

| Environment | Technology | Role | Mandatory? |
|---|---|---|---|
| Local development | **adobe/s3mock** (`127.0.0.1:9090`) | Lightweight S3 API stand-in for Compose | Yes for default local Compose |
| Optional integration | **LocalStack** (S3 subset) | Broader AWS emulation when needed | **No** — never require for day-to-day dev |
| Production (future) | S3-compatible provider (proposed: Cloudflare R2; Decision `STORAGE` still Proposed) | Approved + quarantine buckets; CDN for approved assets | Chosen before staging media |

**Limits:** Passing tests against S3Mock does **not** certify production object-storage compatibility. When `STORAGE` is accepted, add provider-specific integration tests (presign, ACL/public URL policy, multipart if used, quarantine isolation).

## Infrastructure cost model (estimates — verify before purchase)

Assumptions: single primary region; managed Postgres; managed Redis; R2/S3; Cloudflare; transactional email; moderation/AI variable.

| Component | Early (~1k DAU) | Growth (~10k DAU) | Notes |
|---|---|---|---|
| Compute (web+api+worker) | $40–120 | $200–800 | Verify host pricing |
| PostgreSQL | $20–80 | $100–400 | HA increases cost |
| Redis | $10–40 | $50–200 | |
| Object storage + egress | $5–30 | $50–400 | Media heavy |
| CDN/WAF | $0–20 | $20–200 | CF plans vary |
| Transactional email | $0–20 | $20–150 | |
| Moderation APIs | $20–200+ | $200–2k+ | Dominant variable |
| AI moderation | $0–100+ | $100–1k+ | Escalation volume |
| Age assurance | $0–TBD | TBD | Vendor unset |
| Monitoring | $0–30 | $30–150 | |
| Stripe fees | % of revenue | % of revenue | Not hosting |

**Totals (order-of-magnitude, unverified):** early $150–400; growth $800–2.5k; scale much higher with moderation/media. Mark all figures as **requiring verification** — do not treat as quotes.
