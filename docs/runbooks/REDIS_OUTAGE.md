# Runbook — Redis Outage

**Status:** **DRAFT — not ratified, not rehearsed.** Part of PRR #6 / #23. Severity default: **SEV2**.  
**Scope:** loss of connectivity to, or loss of data in, Redis. Redis is used for **rate limiting** (Lua atomic scripts, HMAC-pseudonymised keys via `RATE_LIMIT_KEY_SECRET`), the Socket.IO adapter / realtime control channel (`ps:rt:control`), and related ephemeral coordination. **Sessions are PostgreSQL-backed, not Redis-backed.**

## 1. Platform behaviour during a Redis outage

| Component | Behaviour |
|---|---|
| Rate-limited endpoints (auth, registration, social writes, etc.) | **Fail closed**: `503 AUTH_SECURITY_DEPENDENCY_UNAVAILABLE` with `Retry-After` — the platform deliberately does **not** fall back to "no limit" |
| Logged-in browsing of read-only pages | Largely unaffected (no Redis session store) |
| `GET /v1/health/ready` | **503** (DB + Redis both probed) |
| Realtime (messaging/IM) | Realtime fan-out/control degrades; clients reconnect; authorization is re-checked on connect/join/send/reconnect |
| Login | Blocked (rate limiter dependency) — expect user-visible failures; staff may also be locked out of the admin portal |
| Registration | Blocked; remains disabled by config in staging/production anyway |
| Data loss risk | Rate-limit counters and ephemeral coordination only; losing them resets limits (briefly more permissive after recovery, then re-converges) |

## 2. Detect

- `/admin/infrastructure` (Redis component), `/admin/system-health`, `/v1/health/ready` 503, uptime monitor (once provisioned).
- API logs: `RateLimitUnavailableError`, `ECONNREFUSED`, TLS or AUTH errors; spike of `503 AUTH_SECURITY_DEPENDENCY_UNAVAILABLE`.

## 3. Triage

1. Provider-side outage vs network vs credential/TLS (recent `REDIS_URL` rotation) vs memory/eviction vs a bad config change.
2. Confirm the hosted Redis supports what the app needs: **Lua scripts, AUTH, TLS, persistence**. A provider/tier change that disables scripting breaks the limiter.
3. Check `maxmemory`/eviction policy: eviction of limiter keys is a correctness hazard — use a non-evicting policy for rate-limit data.

## 4. Contain

- **Do not** disable or bypass the rate limiter to "restore" login — this removes brute-force and registration abuse protections. There is no supported bypass; do not add one.
- If login for staff is required during the outage, restore Redis rather than weakening controls.
- Communicate: "some actions are temporarily unavailable"; avoid details.

## 5. Recover

| Cause | Action |
|---|---|
| Provider outage | Wait/failover per provider; no data migration needed |
| Credential/TLS | Fix `REDIS_URL` (staging/production reject loopback/local hosts and dev markers); redeploy; see `SECRET_EXPOSURE.md` for rotation |
| Memory/eviction | Increase memory; set non-evicting policy; investigate key growth |
| Instance replaced (data lost) | Acceptable: limiter state is ephemeral; restart API pods to reconnect; consider a brief heightened-vigilance window for auth abuse |

After Redis returns, API instances reconnect automatically; if not, restart them one at a time.

## 6. Verify recovery

1. `GET /v1/health/ready` → 200.
2. `/admin/infrastructure`: Redis `ok`.
3. Login succeeds for a test account; a rate-limited endpoint returns normal responses and, when hammered by a test client from loopback in **non-production** only, eventually returns `429` (limiter is active).
4. Realtime: connect two test sessions in staging and confirm message delivery and forced-disconnect on session revoke.
5. No residual `503 AUTH_SECURITY_DEPENDENCY_UNAVAILABLE` in logs.

## 7. After the incident

Review alerting gaps (PRR #24: Redis down alert is a required minimum alert), record observed duration, and capture whether hosted Redis met the TLS/persistence/Lua requirements.

## 8. Open items

- Hosted Redis not provisioned (PRR #6 **Blocker**); provider/tier unselected.
- HA/replication unbudgeted; failover behaviour untested.
- Local reproduction: `docker compose stop redis` on the local stack (never on shared environments), observe the fail-closed `503`, then `docker compose start redis`.
