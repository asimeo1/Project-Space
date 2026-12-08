# System Architecture

## Overview

Modular monolith on **TypeScript + Node.js**, split into deployable processes that share one codebase:

| Process | App | Role |
|---|---|---|
| Web | `apps/web` | Next.js public site + admin UI |
| API | `apps/api` | NestJS REST + Socket.IO gateway |
| Worker | `apps/worker` | BullMQ jobs (moderation, media, email, XP) |
| Sandbox | `apps/sandbox-renderer` | Untrusted profile/layout HTML host |

Shared packages: `packages/shared` (types), `packages/db` (Drizzle schema), `packages/moderation` (parsers/filters), `packages/design-tokens`, `packages/branding`, `packages/config`.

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
  api --> queue[BullMQ]
  queue --> workers[Worker_Processes]
  workers --> pg
  workers --> s3
  workers --> modProviders[Moderation_Providers]
  api --> ws[Socket_Gateway]
  ws --> redis
  sandbox[Profile_Sandbox_Origin] --> assets[Approved_Assets_CDN]
  user --> sandbox
```

## Domain modules

Identity · Accounts · Profiles · ProfileRendering · ProfileEditor · Friends · Feed · Posts · Comments · Messaging · Forums · Communities · Layouts · Assets · Search · Progression · Achievements · Leaderboards · Subscriptions · Moderation · Enforcement · Reports · Appeals · Incidents · Administration · Analytics · Notifications · AuditLogging · Security · Branding · Media · LinkPolicy · RateLimit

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
| local | Docker Compose: Postgres, Redis, MinIO |
| staging | Production-like; real WAF rules in monitor mode |
| production | Origin shielded; admin behind stronger access |

## Security hardening emphasis

- All application logic in TypeScript/Node — not static HTML sites
- Server-authoritative authorization and enforcement
- UGC HTML/CSS treated as hostile input
- Mandatory staff MFA
- Tamper-evident audit for consequential admin actions
- Secrets never in frontend bundles
