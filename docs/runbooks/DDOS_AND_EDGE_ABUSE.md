# DDoS / Edge Abuse Response

**Status:** **DRAFT — not ratified by the owner, not rehearsed.** Supports PRR #23.  
**Depends on:** Accepted `CDN-WAF` (Cloudflare) — **activation remains Proposed / not purchased**. Until edge is live, treat this as a planning document plus local rate-limit fail-closed behaviour.

## 1. Symptoms

- Elevated 429 / 503 rates; Redis saturation; Argon2 queue depth; `/v1/health` OK but `/v1/health/ready` degraded.
- Origin CPU/memory climb without matching legitimate traffic.
- Auth endpoints (`/v1/auth/*`) disproportionately targeted.

## 2. Immediate actions (when edge is configured)

1. Confirm with origin metrics + Cloudflare analytics (or equivalent) — do **not** invent numbers in admin UI.
2. Enable / tighten WAF managed rules and bot fight mode **only** via the edge console (owner/ops with access); record who/when/why in the incident timeline.
3. Prefer **edge challenge / block** over origin changes. Do **not** disable auth rate limits or security invariants to “recover.”
4. If Redis is overwhelmed: follow [`REDIS_OUTAGE.md`](REDIS_OUTAGE.md). Rate limiting **fails closed** (`503`) on Redis outage — that is intentional backpressure, not a bug.
5. Consider temporary maintenance flags (`maintenanceMode`, `uploadsDisabled`, `financeInvoicesDisabled`) via `/admin/config` / maintenance API — **restrictive locks only**; never enable registration or finance.

## 3. Local / pre-edge posture

| Control | Behaviour |
|---|---|
| Auth rate limits | HMAC-keyed Redis counters; fail-closed on Redis outage |
| Global request budget | Configured via env; staging/production reject insecure transport |
| Public registration | Disabled (`PUBLIC_REGISTRATION_ENABLED=false`); rejected if true in staging/production |
| Synthetic finance / Mailpit | Rejected outside local/test |

## 4. Aftercare

- Export relevant `security_events` / `ops_structured_events` (append-only grants ≠ WORM).
- Review whether thresholds need owner-approved tuning (`AUTH-RATE-LIMITS` remains Proposed).
- Do **not** treat a local load smoke (`scripts/loadtest-phase12.mjs`) as DDoS capacity evidence.

## 5. Owner ratification blanks

| Field | Value |
|---|---|
| Edge account / zone | *TBD* |
| On-call contact | *TBD* |
| Challenge vs block preference | *TBD* |
| Tabletop date | *TBD* |
