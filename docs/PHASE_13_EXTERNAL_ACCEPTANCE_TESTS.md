# Phase 13 — External Acceptance Tests (Executable, Not Run)

**Status:** Spec only. **None of these tests have been executed against hosted vendors.**  
**Purpose:** exact owner/operator steps for risks that cannot be reproduced fully on disposable local infrastructure (FINAL_SECURITY_AUDIT R-01…R-05, Resend, managed Redis).

## EA-01 — Vercel ↔ API same-origin cookies / CSRF

**Prereq:** Staging Vercel web + Fly API; `PUBLIC_ORIGIN` matches Vercel host; rewrite `/api → API`.

1. Load `/login` on the Vercel host; confirm `Set-Cookie` for session uses `Secure`, `HttpOnly`, `SameSite=Lax` (or Strict) and `__Host-` prefix **only if** cookie path/host rules still hold behind the rewrite.
2. Complete login; mutate via `POST /api/v1/...` with CSRF header/cookie pair from same origin — expect **2xx**.
3. Replay mutation with missing/invalid CSRF — expect **403**.
4. From a foreign origin browser page, credentialed `fetch` to the API origin directly — expect CORS deny (no `Access-Control-Allow-Origin: *` with credentials).

**Pass:** CSRF holds on same-origin rewrite path; no wildcard credentialed CORS.  
**Blocker if fail:** do not proceed to invite alpha.

## EA-02 — Forwarded client IP trust

**Prereq:** Documented `TRUSTED_PROXY_HOPS` for Vercel→Fly (or Cloudflare→origin) hop count.

1. With `TRUSTED_PROXY_HOPS=0`, send `X-Forwarded-For: 1.2.3.4` — rate-limit key must use socket/peer IP, not the spoofed value.
2. Set hops to the real proxy count; confirm rightmost trusted client hop is selected (see `client-ip.ts` unit matrix).
3. Confirm `CF-Connecting-IP` / `CF-IPCountry` ignored unless `TRUST_CLOUDFLARE_HEADERS=true` **and** hops > 0.

**Pass:** spoofed leftmost XFF cannot bypass IP limits.  
**Not run in Phase 13.**

## EA-03 — WebSocket Origin + multi-instance revocation

1. Connect Socket.IO with disallowed `Origin` — handshake rejected.
2. Login on instance A; revoke session; confirm disconnect on instance B within one control-bus cycle (managed Redis pub/sub).

**Pass:** revoked sessions cannot remain connected across instances.  
**Externally unverified** until managed Redis + ≥2 API machines exist.

## EA-04 — Resend send + webhook authenticity

1. Configure staging `EMAIL_PROVIDER=resend` with scoped key; send one verification mail via outbox.
2. Confirm `Idempotency-Key` header on provider logs; retry same outbox row does not double-deliver.
3. Deliver a signed bounce/complaint event to `POST /v1/webhooks/email/resend` with valid Svix headers — reject forged, replayed, malformed, expired, and duplicate events; confirm suppression + outbox `delivery_outcome` reconciliation.
4. **Current code honesty:** route is mounted and covered by local/CI fixtures; **live Resend delivery and webhook secret remain inactive** (fail-closed without `RESEND_WEBHOOK_SECRET`). EA-04 still requires a real staging account/DNS activation before external pass.

## EA-05 — Managed Redis Lua rate-limit fail-closed

1. Point staging API at managed Redis TLS URL; run auth burst — limiter works.
2. Block Redis network — login/register return **503**, never open.

## Classification

All EA-* remain **Externally unverified** until an operator records date, environment, and evidence links in `PRODUCTION_ACTIVATION_MATRIX.md`.
