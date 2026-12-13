# Managed Redis Evaluation (Phase 13)

**Status:** Draft evaluation — no provider purchased or activated.  
**Date:** 2026-12-12  
**Requirements:** TLS, AUTH, Lua atomic scripts (rate limiter), Pub/Sub (Socket.IO adapter), persistence options, connection limits compatible with API + worker + realtime.

## Compatibility checklist

| Capability | Required by | Notes |
|---|---|---|
| TLS (`rediss://`) | Staging/prod config | Staging/production must not use loopback Redis |
| AUTH password | All hosted | Dedicated `RATE_LIMIT_KEY_SECRET` remains separate |
| Lua scripts | `AuthRateLimitService` | Fail closed with 503 if Redis/Lua unavailable |
| Pub/Sub | Socket.IO Redis adapter / realtime bus | Multi-instance API |
| Persistence | Preferred | RDB/AOF or provider snapshot |
| Eviction | Prefer `noeviction` or carefully sized | Rate-limit keys must not silently disappear under memory pressure |

## Candidates (Proposed shortlist)

| Provider | Fit | Caveats | Pricing |
|---|---|---|---|
| **Fly Redis / Upstash Redis** (evaluate carefully) | Convenient with Fly topology | Confirm Lua + pub/sub parity; some serverless Redis offerings restrict Lua | **Unknown** — verify official pricing before purchase |
| **Redis Cloud** | Full Redis feature set | Separate vendor account | **Unknown** |
| **Railway Redis** (`space-redis`) | Colocated with Proposed Railway backends; private by default | Confirm AUTH + Lua + pub/sub; **never** enable Public Access / TCP proxy | **Unknown** |
| Redis Cloud / Fly Redis / Render Redis | Full-featured or colocated alternatives | Confirm TLS + Lua + pub/sub | **Unknown** |

**Recommendation (Proposed):** **Railway Redis** for the Vercel+Railway topology (`REDIS-PROVIDER` Proposed), after verifying Lua atomic scripts and pub/sub. Prefer full-featured Redis over Lua-limited serverless tiers. Do not choose solely on free-tier marketing. See `RAILWAY_DEPLOYMENT_RUNBOOK.md`.

## Activation prerequisites

1. Owner Accepts Redis provider decision.
2. Staging Redis provisioned separately from production.
3. Secrets injected via host secret store (not git).
4. Rate-limit + realtime regression against TLS Redis.
5. Outage runbook tabletop (`docs/runbooks/REDIS_OUTAGE.md`).
