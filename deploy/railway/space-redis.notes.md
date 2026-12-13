# space-redis — Railway Redis plugin notes

**Status:** Sample notes only. Nothing provisioned by agents.

## Required settings

| Setting | Value |
|---|---|
| Service name | `space-redis` (exact) |
| Public Access / TCP proxy | **OFF — never enable** |
| Network | Private only (`*.railway.internal`) |
| Consumer URL | Private `REDIS_URL` referenced as `${{space-redis.REDIS_URL}}` from `space-api` / `space-worker` |
| Persistence | Enable volume / provider persistence appropriate to the plugin |
| Region | Same EU region as API/worker, near Supabase |

## Compatibility to verify before Accepting `REDIS-PROVIDER`

- AUTH on connection string
- Lua atomic scripts (auth rate limiter) — fail closed with HTTP `503` if unavailable
- Pub/Sub for Socket.IO Redis adapter
- Persistence / eviction policy that does not silently drop rate-limit keys under pressure

See `docs/runbooks/REDIS_MANAGED_EVALUATION.md` and `docs/runbooks/REDIS_OUTAGE.md`.

## Hard stop

Do **not** publish Redis to the public internet. Do **not** put `REDIS_URL` on `space-sandbox`.
