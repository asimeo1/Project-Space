# Railway deploy samples

**Status:** Checklist samples for owner-operated staging. Agents do **not** create Railway services, connect GitHub auto-deploy, inject secrets, or deploy. Live Railway variables are not changed by these files.

**Owner project (dashboard IDs for checklist use):** project `983e1f7a-…` · staging environment `d4c83694-…` (full IDs in `docs/RAILWAY_DEPLOYMENT_RUNBOOK.md`).

| Sample | Service name (exact) | Builder |
|---|---|---|
| `space-api.env.sample` | `space-api` | `apps/api/Dockerfile` (build context = **repo root**) |
| `space-worker.env.sample` | `space-worker` | `apps/worker/Dockerfile` |
| `space-sandbox.env.sample` | `space-sandbox` | `apps/sandbox-renderer/Dockerfile` |
| `space-redis.notes.md` | `space-redis` | Railway Redis plugin |

Related: `docs/RAILWAY_DEPLOYMENT_RUNBOOK.md`, `docs/DEPLOY_TOPOLOGY.md`, Fly samples under `deploy/fly/` (legacy alternative; Railway is the current Proposed backend host).

## Hard rules (samples reinforce these)

1. Redis (`space-redis`) must **never** enable Public Access / TCP proxy.
2. Sandbox (`space-sandbox`) must stay **credential-free** (no `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, S3 keys).
3. Sandbox public hostname must be a **separate eTLD+1** from the app (`https://weblune.me` vs `https://weblune.space`). Do not connect DNS from this sample.
4. Prefer Railway **dashboard** settings over applying Config-as-Code; these files are checklists, not applied IaC.
5. Dockerfiles must stay Railway-compatible without service-ID-coupled cache mounts (`pnpm fetch` + layer cache; see `RAILWAY_DEPLOYMENT_RUNBOOK.md`).
