# Backpressure & Rate Limits (Phase 12)

**Status:** Engineering reference. Thresholds remain **Proposed** (`AUTH-RATE-LIMITS`).

## Fail-closed Redis outage

When Redis is unreachable, auth rate limiting raises `RateLimitUnavailableError` and the API responds **503** (does not silently allow). See `apps/api/src/auth/rate-limit.service.ts` and `docs/runbooks/REDIS_OUTAGE.md`.

Staging/production must use TLS Redis with AUTH; local-marker credentials are rejected by config validation.

## Backpressure layers (implemented locally)

1. **Per-route auth budgets** (register/login/recovery/session/sensitive) — Redis counters with HMAC-keyed identifiers.
2. **Global request budget** — configurable ceiling; exhaustion returns 429/503 per handler contract.
3. **Maintenance locks** — can additionally block registration, uploads, and invoice creation (never enable them).
4. **Worker outbox** — at-least-once pollers with leases; DLQ growth is an ops signal (`/admin/infrastructure`), not auto-drop.

## What this is not

- Not a guarantee against volumetric DDoS at the origin (needs edge/`CDN-WAF` activation).
- Not production capacity sizing (see `scripts/loadtest-phase12.mjs` hardware disclaimer).
- Not permission to weaken limits during incidents.
