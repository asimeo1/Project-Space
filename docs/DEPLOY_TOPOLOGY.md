# Deploy Topology — Weblune staging map

**Status:** Accepted provider map. Staging backends reported deployed; public hostnames **not** connected. Activation gates remain Not activated.  
**Related:** [`WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`](WEBLUNE_BRAND_INFRA_DEPLOYMENT.md), `PRODUCTION_ACTIVATION_MATRIX.md`, `RAILWAY_DEPLOYMENT_RUNBOOK.md`, `VERCEL_DEPLOYMENT_RUNBOOK.md`, `deploy/railway/*`

Identity and hosting decisions do **not** authorize deploy, DNS, or public networking.

## Process split

| Process | Host | Public origin (when authorized) | Sample / config |
|---|---|---|---|
| Next.js web (`apps/web`) | **Vercel** | `https://weblune.space` | `vercel.json` (repo root), `VERCEL_DEPLOYMENT_RUNBOOK.md` |
| NestJS API + Socket.IO | **Railway `space-api`** | `https://api.weblune.space` | `deploy/railway/space-api.env.sample` |
| Background workers | **Railway `space-worker`** | none | `deploy/railway/space-worker.env.sample` |
| Sandbox renderer | **Railway `space-sandbox`** | `https://weblune.me` | `deploy/railway/space-sandbox.env.sample` |
| Postgres | **Supabase** staging `tiwkuxgetostpherkpsp` | private | Stage C/C.1/C.2 complete on staging |
| Redis | **Railway `space-redis`** | never public TCP | `deploy/railway/space-redis.notes.md` |
| Object storage | Cloudflare R2 EU | no public buckets | G06 Not activated |
| DNS | Cloudflare | records not connected | Registrar remains Vercel |
| Email | Resend adapter (inactive) | n/a | `RESEND_SETUP_RUNBOOK.md` |

```text
Users → Vercel (weblune.space)
         └─ same-origin rewrite /api → api.weblune.space (space-api)
Users → weblune.me (space-sandbox, distinct eTLD+1)
space-api / space-worker → Supabase Postgres + space-redis (private)
space-api ── signed render only ──► space-sandbox
```

Fly.io samples under `deploy/fly/` remain a **legacy alternative**.

## Staging vs production isolation

- Separate Vercel projects, Railway environments, Supabase projects, Redis instances, R2 buckets, and secrets.
- Preview deployments must not use production data or finance credentials.
- `APP_ENV=staging|production` refuses local providers and loopback `API_PUBLIC_ORIGIN`.
- Vercel deployment protection does not protect direct API, WebSocket, or sandbox access. See `WEBLUNE_STAGING_PROTECTION_REPORT.md`.

## Explicit non-claims

This document does **not** authorize public networking, DNS, Vercel deploy, provider activation, public registration, or payments.
