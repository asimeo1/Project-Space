# Railway Deployment Runbook (API / worker / sandbox / Redis)

**Project:** Weblune (public) / Project Space (internal Railway project name) · **Updated:** 2026-12-16  
**Status:** **Owner-executable dashboard checklist.** Owner **reported** staging deploys; agents do **not** deploy. Commit SHAs and public HTTPS remain unverified. Canonical record: `WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`.  
**Related:** `deploy/railway/*`, `docs/DEPLOY_TOPOLOGY.md`, `docs/PRODUCTION_ACTIVATION_MATRIX.md` (G02), `docs/VERCEL_DEPLOYMENT_RUNBOOK.md`, `docs/SANDBOX_THREAT_MODEL.md`

> ## Hard boundaries
>
> - Agents do **not** create Railway services, connect billing, inject secrets, enable GitHub auto-deploy, or run `railway` CLI against live projects.
> - This runbook does **not** authorize public registration, finance activation, Resend activation, hosted Supabase migration, or production DNS.
> - Prefer **dashboard settings + these samples** over Config-as-Code. Railway’s newer Config-as-Code is opt-in / evolving — do not treat repo samples as applied IaC.
> - Fly samples under `deploy/fly/` had historical PORT / `main.js` mismatches; Railway must use `PORT` injection, `dist/main.mjs` (API/worker), `dist/server.js` (sandbox), health `/v1/health` + readiness `/v1/health/ready` (API), `/health` (sandbox).
> - **Dockerfile cache mounts:** Railway only accepts `--mount=type=cache,id=s/<serviceId>-<target>,target=<target>` ([docs](https://docs.railway.com/builds/dockerfiles#cache-mounts)). Plain `id=pnpm-store` fails validation. Repo Dockerfiles **do not** use BuildKit cache mounts; they use portable `pnpm fetch` + Docker layer caching + `PNPM_STORE_DIR` inside the build stage (no hardcoded Railway service IDs).

---

## 1. Locked topology (owner brief)

| Component | Host | Notes |
|---|---|---|
| Next.js web (`apps/web`) | **Vercel** | See `VERCEL_DEPLOYMENT_RUNBOOK.md`; `/api` server-only proxy → `space-api` |
| NestJS API + Socket.IO | Railway **`space-api`** | Public HTTPS; `API_HOST=0.0.0.0`; private Redis |
| Background worker | Railway **`space-worker`** | **No** public domain; single replica initially |
| Sandbox renderer | Railway **`space-sandbox`** | Public only on **separate eTLD+1**; credential-free |
| Redis | Railway **`space-redis`** | **Never** public TCP |
| Postgres | Existing **Supabase** | Do **not** migrate schema from this runbook |
| Email | Resend (inactive) | Do not activate here |
| Object storage / antibot | R2 / Turnstile **Proposed** | Not purchased here |
| Monitoring | Sentry / Better Stack **deferred** | No new paid monitoring in this prep |

```text
Users → Vercel (web)
         └─ same-origin /api proxy → space-api (Railway, public HTTPS)
Users → space-sandbox (Railway, separate eTLD+1 only)
space-api / space-worker → Supabase Postgres + space-redis (private)
space-api ── signed render only ──► space-sandbox
```

### Dashboard IDs (owner checklist)

| Resource | ID / name |
|---|---|
| Railway project | `983e1f7a-…` (complete in dashboard; do not paste live secrets into git) |
| Staging environment | `d4c83694-…` |
| Production environment | Separate env within project or dedicated workspace (see §8) — **do not** share staging secrets |

Region: prefer **EU** near the existing Supabase region.

---

## 2. Per-service dashboard checklist

Deploy order: **`space-redis` → `space-api` → `space-worker` → `space-sandbox`**.

Access apps and policies must exist before public DNS or public Railway HTTPS. Confirm the owner-confirmed private API hostname and `PORT`, then set `SANDBOX_API_INTERNAL_ORIGIN` **before** deploying the new sandbox image and **before** protecting or exposing the public API origin. The HMAC bundle fetch skips Access; the sandbox must not use `https://api.weblune.space`. Canonical sequence: `WEBLUNE_STAGING_PROTECTION_REPORT.md` §9.

### 2.1 `space-redis` (plugin)

- [ ] Add Railway Redis plugin named exactly `space-redis` in the **staging** environment.
- [ ] Confirm **Public Access / TCP proxy is OFF**.
- [ ] Confirm private `REDIS_URL` is available for variable references (`${{space-redis.REDIS_URL}}`).
- [ ] Enable persistence / volume per plugin defaults; note eviction policy.
- [ ] **Do not** attach a public domain.

### 2.2 `space-api`

- [ ] Create service named exactly `space-api`.
- [ ] Connect GitHub repo; set **Dockerfile path** = `apps/api/Dockerfile` (or `RAILWAY_DOCKERFILE_PATH=apps/api/Dockerfile`).
- [ ] **Root Directory** = empty (monorepo root = build context). Do **not** set Root Directory to `apps/api`.
- [ ] Confirm the image builds without BuildKit cache-mount validation errors (repo Dockerfiles avoid non-portable `id=pnpm-store` mounts).
- [ ] Watch paths / auto-deploy: **OFF** until owner authorizes (prefer **manual** first staging deploy).
- [ ] Keep public HTTPS disabled until Access is in place. Vercel `API_INTERNAL_ORIGIN` must be `https://api.weblune.space`, not a generated Railway hostname.
- [ ] Health check path: `/v1/health` (liveness). After boot, verify `/v1/health/ready` manually.
- [ ] Variables: copy checklist from `deploy/railway/space-api.env.sample` (no secret values in git).
  - Required bind: `API_HOST=0.0.0.0`; rely on Railway `PORT`.
  - `REDIS_URL=${{space-redis.REDIS_URL}}`
  - Staging Supabase `DATABASE_URL` only (not production).
  - `PUBLIC_REGISTRATION_ENABLED=false`, `INVITE_ONLY_REGISTRATION_ENABLED=false` until launch gates.
- [ ] Confirm WebSockets / Socket.IO work through Railway HTTPS proxy (sticky or Redis adapter).
- [ ] Lean size estimate only: ~shared-cpu-1x / ~1GB class (align with Fly samples — **not** a purchase commitment).

### 2.3 `space-worker`

- [ ] Create service named exactly `space-worker`.
- [ ] Dockerfile path = `apps/worker/Dockerfile`; Root Directory empty.
- [ ] **No public domain.**
- [ ] Auto-deploy OFF until authorized; manual first deploy.
- [ ] Variables from `deploy/railway/space-worker.env.sample`.
- [ ] Restart policy: restart on failure; observe structured readiness logs (no HTTP health): `worker_process_started`, `worker_redis_ok`, `worker_database_ok`, `worker_processors_enabled` / `worker_ready` (processors may run), `worker_phase9_baseline_ok` (requires prior `pnpm db:init:phase9-baseline`), and heartbeat without `worker_heartbeat_unavailable`. See `docs/PHASE9_BASELINE_INITIALIZATION.md` and `docs/STAGE_C2_WORKER_BASELINE_HEARTBEAT_APPROVAL.md`.
- [ ] Replicas: **1** initially.

### 2.4 `space-sandbox`

- [ ] Create service named exactly `space-sandbox`.
- [ ] Dockerfile path = `apps/sandbox-renderer/Dockerfile`; Root Directory empty.
- [ ] Public hostname **only** after `SANDBOX-DOMAIN` is decided — must be a **different registrable domain** than the app (`packages/config` eTLD+1 check). Keep that hostname unpublished until Access App B exists.
- [ ] Set `SANDBOX_API_INTERNAL_ORIGIN` to the owner-confirmed private API origin **before** deploying this image. Do not deploy the Access-aware sandbox while that value is unset or still points at `https://api.weblune.space`.
- [ ] Variables from `deploy/railway/space-sandbox.env.sample` — **signing secret only**.
- [ ] Confirm **absent**: database/redis URLs, session HMAC material, object-storage credentials, messaging/MFA/outbox key rings, Resend and payment credentials.
- [ ] Health: `/health`.
- [ ] Private Railway mesh alone is **insufficient** for the sandbox threat model — see §3.

---

## 3. Sandbox threat model vs Railway

| Control | Required? | Railway private net alone? |
|---|---|---|
| Separate eTLD+1 public hostname | **Yes** (`SANDBOX-DOMAIN` Accepted: `https://weblune.me`; hosting records not connected) | **No** — private DNS ≠ browser origin isolation |
| Credential-free process | **Yes** | **No** — mis-set vars defeat isolation |
| API → sandbox only via signed render bundles | **Yes** | N/A — application control |
| Fail-closed CSP / `sandbox=""` iframe | **Yes** | N/A — web + renderer |

**`SANDBOX-DOMAIN` is Accepted as `https://weblune.me`.** Do not point staging sandbox at the same registrable domain as the web app. Hosting records and public networking remain unauthorized from this runbook.

---

## 4. GitHub auto-deploy controls

- Prefer **manual Deploy** for the first staging pass.
- Keep branch auto-deploy **off** until the owner explicitly authorizes a branch (this prep branch does not authorize production).
- Rollback: Railway **deployment history → Redeploy** previous successful deployment (schema-compatible images only; do not roll forward hosted Supabase from this checklist).

---

## 5. Environment variable matrices (names only)

Full templates: `deploy/railway/*.env.sample` and repo `.env.example` / `packages/config/src/server.ts`.

| Variable family | `space-api` | `space-worker` | `space-sandbox` | `space-redis` |
|---|---|---|---|---|
| `PORT` (injected) | yes | n/a | yes | n/a |
| `API_HOST` / `SANDBOX_HOST` = `0.0.0.0` | yes | n/a | yes | n/a |
| `DATABASE_URL` | yes | yes | **forbidden** | n/a |
| `REDIS_URL` (private) | yes | yes | **forbidden** | plugin |
| Session / rate-limit / MFA / msg / outbox secrets | yes (as needed) | as needed | **forbidden** | n/a |
| `SANDBOX_RENDER_SIGNING_*` | API may hold verifier/signer as designed | usually no | **yes (only privileged secret)** | n/a |
| `PUBLIC_REGISTRATION_ENABLED` | `false` | `false` | n/a | n/a |
| `PUBLIC_ORIGIN` / `SANDBOX_ORIGIN` / `CORS_ORIGINS` | `https://weblune.space` / `https://weblune.me` / `https://weblune.space` | same origins required by shared config | `https://weblune.space` / `https://weblune.me` | n/a |
| `API_PUBLIC_ORIGIN` | **required:** `https://api.weblune.space` | **required** (shared fail-closed config) | n/a | n/a |
| `STAGING_ACCESS_*` placeholders | required in staging | required in staging (shared config) | n/a | n/a |
| `SANDBOX_API_INTERNAL_ORIGIN` | n/a | n/a | `http://<owner-confirmed-private-hostname>:<PORT>` | n/a |
| `BRAND_DISPLAY_NAME` | `Weblune` | `Weblune` | n/a | n/a |
| S3 / Resend / payments | only when separately activated | only when separately activated | **forbidden** | n/a |

---

## 6. Spending (estimates only)

| Service | Lean starting class (estimate) | Notes |
|---|---|---|
| `space-api` | ~1 vCPU shared / ~1 GB | Aligns with Fly `shared-cpu-1x` / 1024mb sample |
| `space-worker` | ~1 vCPU shared / ~1 GB | Single replica |
| `space-sandbox` | ~0.5–1 GB | Smaller OK if CPU-light |
| `space-redis` | plugin default | Confirm memory vs rate-limit key volume |

Prices and plan limits are **Unknown** here — verify in Railway billing UI before purchase/scale. No agent purchases.

---

## 7. Deploy verification (owner, after first manual deploy)

1. `space-redis` reachable only privately from `space-api`.
2. `GET https://<space-api>/v1/health` → 200; `GET …/v1/health/ready` after deps up.
3. Worker logs show ready/heartbeat; no public URL.
4. Sandbox `/health` 200; confirm credential env empty; confirm distinct hostname plan.
5. Vercel staging rewrite points at staging `space-api` only.
6. Rate-limit fail-closed: with Redis stopped, auth-sensitive routes return `503` (not open).
7. **Hard stops still in force:** no public registration, no hosted migrate beyond already-applied baseline, no Resend/payments activation, no production secrets in staging.

---

## 8. Shared Railway workspace security

**Do not inspect other projects in the shared account from agents.** Documented risks only:

### 8.1 Workspace roles (Railway Workspaces)

| Role | Typical capabilities (verify in current Railway docs) |
|---|---|
| **Admin** | Manage workspace/project; view/modify variables and secrets |
| **Member** | Project work including variable visibility/modification as permitted |
| **Deployer** | Can auto-deploy via GitHub integration; **must not** be able to edit secrets |

Treat **Admins and Members with variable access as having secret visibility** for projects they can open.

### 8.2 Shared-account blast radius

Project “Project Space” currently sits in a **shared Railway account/workspace with other projects**. Consequences:

- **Billing** blast radius is shared (spend spikes, payment method).
- **Admin** blast radius is shared: a workspace Admin who can access multiple projects can view those projects’ variables.
- Until isolation improves, assume every workspace Admin is a secret custodian for Project Space.

### 8.3 Recommendation (before real user data / production secrets)

1. Transfer Project Space to a **dedicated Railway workspace**.
2. Least-privilege membership; prefer Deployer for CI/CD bots where possible.
3. Enforce **2FA** on all Admin/Member accounts.
4. Keep staging and production as **separate environments** (already isolates private networks and variable scopes within a project) — still insufficient if workspace Admins are overly broad.
5. Rotate any secret that may have been visible to shared-workspace Admins before production cutover.

Staging vs production environments inside one project isolate private networking and variables **within** the project; they do **not** fix cross-project Admin visibility in a shared workspace.

---

## 9. Explicit non-goals

- No Railway service creation via CLI/API from agents  
- No credential use, no deploy, no merge/tag from this prep alone  
- No hosted Supabase DDL  
- No Resend / payments / moderation vendor / public registration activation  
- No real-user invites
