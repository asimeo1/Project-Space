# Deploy Topology — Phase 13 (Proposed samples only)

**Status:** Proposed design + committed samples. **Nothing provisioned or deployed.**  
**Branch:** `phase-13-final-platform-assurance`  
**Related:** `PRODUCTION_ACTIVATION_MATRIX.md`, `deploy/fly/*.fly.toml.sample`, `vercel.json`, `runbooks/REDIS_MANAGED_EVALUATION.md`

## Process split

| Process | Host (Proposed) | Why separate | Sample / config |
|---|---|---|---|
| Next.js web (`apps/web`) | **Vercel** | SSR/static edge fit; no persistent WS/FFmpeg | `vercel.json`, `docs/VERCEL_DEPLOYMENT_RUNBOOK.md` |
| NestJS API + Socket.IO | **Fly.io** (Railway alt.) | Persistent WebSockets, Redis adapter, long-lived connections | `deploy/fly/api.fly.toml.sample` |
| Background workers | **Fly.io** (separate app) | Outbox, moderation, retention, finance synthetic, heartbeats | `deploy/fly/worker.fly.toml.sample` |
| Sandbox renderer | **Fly.io** (separate app, separate eTLD) | Isolation boundary for Profile Studio HTML/CSS | `deploy/fly/sandbox.fly.toml.sample` |
| Postgres | **Supabase** (existing) | Auth/RBAC/schema preserved; no Supabase Auth/SDK | `docs/SUPABASE_MIGRATION_RUNBOOK.md` |
| Redis | Managed (TLS + Lua + pub/sub) | Rate limit + Socket.IO adapter | `docs/runbooks/REDIS_MANAGED_EVALUATION.md` |
| Object storage | Cloudflare R2 (S3 API) | Quarantine / public / private / evidence | `docs/STORAGE_PROVIDER_EVALUATION.md` |
| Email | Resend adapter (inactive without secrets) | Transactional outbox | `docs/RESEND_SETUP_RUNBOOK.md` |

```text
Users → Vercel (web)
         └─ same-origin rewrite /api → Fly API
Users → Sandbox renderer (separate eTLD)
API  → Supabase Postgres + Managed Redis + R2
Worker → same backends + Resend outbox transport
```

## Worker inventory (single worker process today)

Local/CI runs one `apps/worker` process that hosts multiple loops. Production may keep that shape initially; split only when measured contention requires it.

| Loop / worker | Responsibility | Failure mode |
|---|---|---|
| Outbox email dispatcher | Auth/security/moderation/payment notices | Retry → DLQ (`dead`); no silent drop |
| Realtime outbox | Fan-out durable events to Redis bus | Backlog grows; reconnect clients |
| Moderation pipeline jobs | Automated decisions / provider calls | Content held; fail-closed |
| Retention / purge | Policy-bounded deletes | Skip cycle; alert on lag |
| Heartbeat (60s) | `ops_structured_events` liveness | External monitor detects gap |
| Finance synthetic / hold release | Local/test only paths | Production gated Unset |

Heartbeats, leases, and DLQ already exist in code. Hosted resource sizing is **Unknown** until staging load is measured; sample VMs use `shared-cpu-1x` / 1GB as a Lean starting point only.

## Realtime multi-instance requirements

1. Redis pub/sub adapter for Socket.IO across API replicas.
2. Sticky sessions **or** WebSocket-only transport with Redis adapter (see `REALTIME_ARCHITECTURE.md`).
3. Session revocation publishes control messages that disconnect all instances (regression covered in messaging suites; **managed Redis multi-instance drill still Externally unverified**).
4. Rate-limit Lua must fail closed (`503`) if Redis is down — never open the gate.

## Staging vs production isolation

- Separate Vercel projects, Fly orgs/apps, Supabase projects, Redis instances, R2 buckets, Resend keys, monitoring projects.
- Preview deployments must not use production DB or finance credentials (`VERCEL_DEPLOYMENT_RUNBOOK.md`).
- `APP_ENV=staging|production` refuses local providers (Mailpit, synthetic age, loopback Redis) per Phase 12 guards.

## Explicit non-claims

Committed samples and this document do **not** authorize deploy, purchase, DNS, or production activation.
