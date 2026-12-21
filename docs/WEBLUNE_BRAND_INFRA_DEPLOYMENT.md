# Weblune — Brand, Infrastructure and Deployment Source of Truth

**Updated:** 2026-12-16  
**Branch of record for this reconciliation:** `reconcile/weblune-brand-infra`  
**Repository baseline:** `main` `61151ee`  
**Related:** [`DECISION_REGISTER.md`](DECISION_REGISTER.md) · [`WEBLUNE_THEME_BRANDING_DESIGN_BRIEF.md`](WEBLUNE_THEME_BRANDING_DESIGN_BRIEF.md) · [`WEBLUNE_STAGING_PROTECTION_REPORT.md`](WEBLUNE_STAGING_PROTECTION_REPORT.md) · [`DEPLOY_TOPOLOGY.md`](DEPLOY_TOPOLOGY.md) · [`VERCEL_DEPLOYMENT_RUNBOOK.md`](VERCEL_DEPLOYMENT_RUNBOOK.md) · [`RAILWAY_DEPLOYMENT_RUNBOOK.md`](RAILWAY_DEPLOYMENT_RUNBOOK.md)

This document is the permanent reconciliation record. It distinguishes:

| Label | Meaning |
|---|---|
| **Accepted decision** | Owner-recorded identity/hosting choice. Not an activation. |
| **Reported** | Owner/dashboard statement not independently re-verified in this pass. |
| **Independently verified** | Evidence gathered by prior read-only audit or hosted execution logs. |
| **Pending verification** | Required before connecting domains, exposing HTTPS, or activating providers. |

**These decisions do not authorize** DNS changes, public networking, Vercel/Railway deploys, hosted Supabase writes, provider activation, public registration, payments, or production asset approval.

---

## 1. Canonical brand identity

| Item | Value | Class |
|---|---|---|
| Public product name | **Weblune** | Accepted decision |
| Internal project name | **Project Space** | Accepted decision |
| Repository | `asimeo1/Project-Space` | Accepted decision |
| Primary website | `https://weblune.space` | Accepted decision |
| Public API | `https://api.weblune.space` | Accepted decision |
| Isolated sandbox | `https://weblune.me` | Accepted decision |
| Logo / wordmark | Unset; no production artwork approved | Accepted: remain Unset |

Preserve: `@retro-social/*` packages, `retro_*` database roles, Railway service names (`space-api`, `space-worker`, `space-sandbox`, `space-redis`), cookie prefix `__Host-ps_session`, payment product key `project_space_pro`, migration history, repository name.

Public copy uses `@retro-social/branding`. Env overrides `BRAND_DISPLAY_NAME` / `NEXT_PUBLIC_BRAND_DISPLAY_NAME` remain supported. Empty env falls back to **Weblune**.

Hosted `app.branding_config` rows were **not** modified.

Unpublished legal documents remain drafts. Product-name substitution is not legal approval.

---

## 2. Public and internal naming

| Layer | Use |
|---|---|
| User-visible chrome, emails, MFA issuer fallback, supporter/Pro labels | Weblune |
| Code comments, schema notes, threat models, local hostnames `*.project-space.local` | Project Space (internal) |
| Theme key `classic` | Unchanged. Public display name **Weblune Classic** |
| Other eleven theme display names | Unchanged and still provisional |
| Local payment/achievement seed display names | Weblune (local seed only; hosted product rows are not rewritten here) |

---

## 3. Domain and origin architecture

`weblune.space` and `weblune.me` are distinct eTLD+1 values. Config already rejects a sandbox that shares the app registrable domain.

| Variable | Canonical hosted value | Local development |
|---|---|---|
| `PUBLIC_ORIGIN` | `https://weblune.space` | `http://app.project-space.local:3000` |
| `API_INTERNAL_ORIGIN` | `https://api.weblune.space` | `http://127.0.0.1:3001` |
| `API_PUBLIC_ORIGIN` | `https://api.weblune.space` | `http://127.0.0.1:3001` |
| `SANDBOX_ORIGIN` / `NEXT_PUBLIC_SANDBOX_ORIGIN` | `https://weblune.me` | `http://sandbox.project-space.local:3005` |
| `CORS_ORIGINS` | `https://weblune.space` | local app origin |
| `API_PUBLIC_PATH` | `/api` | `/api` |
| `BRAND_DISPLAY_NAME` | `Weblune` | `Weblune` |

Browser API calls stay same-origin: the App Router `/api/[...path]` proxy forwards to `${API_INTERNAL_ORIGIN}/v1/:path*`. Staging verifies the tester Access JWT, then attaches a server-only service token. Local development uses the same handler without Access.  
Socket.IO tickets return `wsOrigin` from `ServerConfig.apiPublicOrigin`. Staging/production **fail closed** if `API_PUBLIC_ORIGIN` is missing, non-HTTPS, or loopback. Loopback fallback is local-only.

Registrar: **Vercel**. Authoritative DNS: **Cloudflare**.  
**Reported:** domains purchased; Cloudflare NS in use; DNSSEC initiated, final validation pending.  
**Independently verified (prior audit):** no A/AAAA/CNAME hosting records; public HTTPS resolve failed.  
**Pending:** DNSSEC AD-flag validation; hosting records after acceptance, not before.

---

## 4. Hosting providers and staging topology

| Process | Provider | Public hostname (when authorized) |
|---|---|---|
| Next.js `apps/web` | Vercel | `weblune.space` |
| NestJS API + Socket.IO | Railway `space-api` | `api.weblune.space` |
| Worker | Railway `space-worker` | none |
| Sandbox renderer | Railway `space-sandbox` | `weblune.me` |
| Redis | Railway `space-redis` | never public TCP |
| Postgres | Supabase | private |
| Object storage | Cloudflare R2 EU | no public buckets |

```text
Users → Vercel (web)  /api proxy → space-api
Users → space-sandbox (weblune.me only)
space-api / space-worker → Supabase + space-redis
space-api ── signed render ──► space-sandbox
```

Vercel frontend **has not** been deployed as part of this staging rollout (**reported**).  
Frontend protection does **not** protect direct API, WebSocket, or sandbox access. See the staging protection report.

---

## 5. Railway service configurations and reported deployment IDs

**Reported** by owner (not independently SHA-verified):

| Field | Value |
|---|---|
| Railway project | Project Space |
| Project ID | `983e1f7a-c2a2-4b03-94b4-f719379f50c2` |
| Staging environment ID | `d4c83694-3040-4a3e-8407-164484bcfe99` |
| Region | EU West, Amsterdam |
| Auto-deploy | Disabled on API, worker, sandbox |
| Expected commit | `61151ee415c028cdd8a7ee6a3f38c11d8ef755cf` |

| Service | Reported config | Reported latest deployment | Networking |
|---|---|---|---|
| `space-api` | Dockerfile `apps/api/Dockerfile`; 1 replica; 2 vCPU / 2 GB max; health `/v1/health`; ready `/v1/health/ready`; startup healthcheck passed | `f63dfd72` | Private only |
| `space-worker` | Dockerfile `apps/worker/Dockerfile`; 1 replica; 1 vCPU / 1 GB max; C.2 hotfix deployed; Redis/DB/baseline/heartbeat checks passed; `fullyReady=true` observed | `485004ae` | No public networking |
| `space-sandbox` | Dockerfile `apps/sandbox-renderer/Dockerfile`; 1 replica; 1 vCPU / 1 GB max; health `/health`; startup healthcheck passed | `45c5808c` | Private only |
| `space-redis` | Private Redis; persistent volume; 1 replica; 1 vCPU / 1 GB max | n/a | Private only |

**Pending verification:** deployed git SHA on each service; `/v1/health/ready`; live `publicRegistrationEnabled`; R2 probes; sandbox `/health` over a reachable origin; public HTTPS (currently private).

Private Railway networking is **insufficient** for Vercel rewrites, browser WebSockets, and sandbox iframes. Enabling public HTTPS is a separate owner action and is **blocked** until staging protection is implemented.

Exact Railway variable changes needed (do **not** apply from this reconciliation):

| Service | Add / set |
|---|---|
| `space-api` | `PUBLIC_ORIGIN=https://weblune.space`, `API_PUBLIC_ORIGIN=https://api.weblune.space`, `SANDBOX_ORIGIN=https://weblune.me`, `CORS_ORIGINS=https://weblune.space`, `API_PUBLIC_PATH=/api`, `BRAND_DISPLAY_NAME=Weblune`. `API_INTERNAL_ORIGIN` is unused by Nest. |
| `space-worker` | Same origin/brand vars required by shared `loadServerConfig` fail-closed checks: `PUBLIC_ORIGIN`, `SANDBOX_ORIGIN`, `API_PUBLIC_ORIGIN`, `CORS_ORIGINS`, `BRAND_DISPLAY_NAME` |
| `space-sandbox` | `PUBLIC_ORIGIN=https://weblune.space`, `SANDBOX_ORIGIN=https://weblune.me`. For `SANDBOX_API_INTERNAL_ORIGIN`, see §10. |

After this branch is deployed, staging/production API and worker **will refuse to boot** without a valid non-loopback `API_PUBLIC_ORIGIN`. Currently deployed `main` (`61151ee`) boots without that variable. Set `API_PUBLIC_ORIGIN` on API and worker **before** deploying this reconciliation image. Extra vars on current `main` are ignored. Do not apply variables from this document.

---

## 6. Supabase Stage C / C.1 / C.2 evidence

| Check | Result | Class |
|---|---|---|
| Project | `tiwkuxgetostpherkpsp`, PG 17.12, eu-west-1, ACTIVE_HEALTHY | Independently verified (prior audit) |
| Purpose | Staging | Accepted ops fact |
| Journal | 32 rows, tip `0031_worker_heartbeat_emit_fn`, hash `2ef60bfe…7e59` | Independently verified |
| Tables | 229 `app` tables | Independently verified |
| Heartbeat function | Present; worker EXECUTE true; worker INSERT on ops false | Independently verified |
| Baseline | 114 active achievements, 1 retired, 125 artwork, `approved_for_production=0` | Independently verified |
| Residual catalogue | 11 achievements + 11 artwork preserved | Independently verified; **do not delete** |
| Worker heartbeat | ~60s cadence; last observed 2026-12-16 11:55:29Z during audit | Independently verified |
| Users | 0 at audit time | Independently verified |
| `branding_config` | empty at audit | Independently verified; not written |
| SEO row | `seo-v1-draft`; `index_public_profiles=true`; `sitemap_enabled=true` | Independently verified; staging noindex incomplete |

C.2 backup: `hosted-pre-c2-2026-12-15T23-41-42-512Z.dump` (1 321 565 B, SHA `4046b361…2922`). Evidence dir: `~/.config/project-space/stage-c2-execution/`.

---

## 7. Database backup and migration status

| Item | Status |
|---|---|
| Stage C hosted migrate | Complete on staging (historical plan retained) |
| Stage C.1 grants | Complete (hosted execution reports) |
| Stage C.2 `0031` + EXECUTE + Phase 9 baseline | Complete on staging |
| Production database | Not provisioned as a separate environment |
| PITR / paid backup add-ons | Not activated (G05 Not activated) |
| Further hosted writes | Forbidden without new owner authorization |

---

## 8. Cloudflare DNS and R2

**DNS:** Cloudflare authoritative. Hosting records not connected.

**R2 (Accepted provider; G06 Not activated):** EU jurisdiction. **Reported** staging buckets:

- `weblune-staging-quarantine`
- `weblune-staging-approved`
- `weblune-staging-assets`
- `weblune-staging-evidence`
- `weblune-staging-backups`

**Reported:** staging API has scoped read/write for quarantine and approved only.  
**Pending:** connectivity, permission probes, confirmation of no public bucket URLs.

---

## 9. Vercel deployment requirements

Committed `vercel.json` is authoritative:

- Install/build run from **repository root**
- `installCommand`: `pnpm install --frozen-lockfile`
- `buildCommand`: `pnpm --filter @retro-social/web build`
- `outputDirectory`: `apps/web/.next`

**Root Directory must be empty / repository root.** Setting Root Directory to `apps/web` conflicts with the committed install/build commands and workspace packages.

Exact staging project setup (owner; do not execute from this branch):

| Setting | Value |
|---|---|
| Repo | `asimeo1/Project-Space` |
| Root Directory | repository root (empty) |
| Framework | Next.js |
| Node / pnpm | 22.x / 9.15 |
| `APP_ENV` | `staging` |
| `PUBLIC_ORIGIN` | `https://weblune.space` |
| `API_INTERNAL_ORIGIN` | `https://api.weblune.space` (runtime `/api` proxy) |
| `STAGING_ACCESS_*` / `CF_ACCESS_CLIENT_*` | See staging protection report; service-token secret is Vercel-only |
| `SANDBOX_ORIGIN` | `https://weblune.me` |
| `NEXT_PUBLIC_SANDBOX_ORIGIN` | `https://weblune.me` |
| `API_PUBLIC_PATH` | `/api` |
| `BRAND_DISPLAY_NAME` | `Weblune` |
| `NEXT_PUBLIC_BRAND_DISPLAY_NAME` | `Weblune` |
| `NEXT_TELEMETRY_DISABLED` | `1` |
| Never set | database, session, storage, payment, email, or other API secrets; no `NEXT_PUBLIC_` secrets |

Do not deploy Vercel until Cloudflare Access apps and policies cover `weblune.space`, `api.weblune.space`, and `weblune.me`, the sandbox already uses the owner-confirmed private API origin, and those protected API and sandbox origins are reachable. HTTPS reachability without Access is not sufficient. Canonical sequence: `WEBLUNE_STAGING_PROTECTION_REPORT.md` §9.

---

## 10. Environment-variable matrix

| Variable | Vercel web | `space-api` | `space-worker` | `space-sandbox` |
|---|---|---|---|---|
| `APP_ENV` | staging | staging | staging | staging |
| `PUBLIC_ORIGIN` | `https://weblune.space` | yes | yes | yes |
| `API_INTERNAL_ORIGIN` | `https://api.weblune.space` | unused by Nest (Vercel `/api` proxy var) | no | no |
| `STAGING_ACCESS_TEAM_DOMAIN` / `STAGING_ACCESS_AUD` / `STAGING_ACCESS_ALLOWED_EMAILS` / `STAGING_ACCESS_SERVICE_TOKEN_IDS` | yes | yes | yes (shared config) | no |
| `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` | **Vercel server-only** | no | no | no |
| `API_PUBLIC_ORIGIN` | no | **required** after this branch | **required** after this branch (shared config) | no |
| `SANDBOX_ORIGIN` | yes | yes | yes | yes |
| `NEXT_PUBLIC_SANDBOX_ORIGIN` | yes | no | no | no |
| `CORS_ORIGINS` | no | `https://weblune.space` | yes (shared config) | no |
| `API_PUBLIC_PATH` | `/api` | `/api` | no | no |
| `BRAND_DISPLAY_NAME` | Weblune | Weblune | Weblune | no |
| `NEXT_PUBLIC_BRAND_DISPLAY_NAME` | Weblune | no | no | no |
| `SANDBOX_API_INTERNAL_ORIGIN` | no | no | no | see below |
| `DATABASE_URL` / Redis / session secrets | **forbidden** | yes | yes | **forbidden** |
| `SANDBOX_RENDER_SIGNING_*` | **forbidden** | as designed | usually no | yes |
| `PUBLIC_REGISTRATION_ENABLED` | n/a | `false` | `false` | n/a |

`SANDBOX_API_INTERNAL_ORIGIN` is a server-to-server fetch origin, not a browser origin.

| Staging state | Recommended value |
|---|---|
| Current private-only API | `http://<owner-confirmed-private-hostname>:<PORT>` |
| Public API origin `https://api.weblune.space` | Rejected by the Access-aware sandbox image. Use the owner-confirmed private hostname even before Access is enabled. |
| Public API with Cloudflare Access | **Must** use the owner-confirmed private hostname. The public hostname would challenge the sandbox unless a service token is added |

`deploy/railway/space-sandbox.env.sample` uses the placeholder `http://<owner-confirmed-private-hostname>:<PORT>`. Confirm the live hostname and Railway-injected `PORT`; do not guess. Use `http` on the private network. HMAC remains required.

### Variable classification for the currently reported staging services

Do **not** apply these from this reconciliation.

| Service | Addition | Replacement / canonicalization | Unnecessary duplicate |
|---|---|---|---|
| `space-api` | `API_PUBLIC_ORIGIN` (required after this branch) | `PUBLIC_ORIGIN`, `SANDBOX_ORIGIN`, `CORS_ORIGINS`, `BRAND_DISPLAY_NAME=Weblune` | `API_INTERNAL_ORIGIN` (Nest does not read it) |
| `space-worker` | `API_PUBLIC_ORIGIN` (shared fail-closed config) | origin/CORS/`BRAND_DISPLAY_NAME` values required by shared config | none of the brand/origin vars are unused; worker does not emit Socket.IO tickets |
| `space-sandbox` | none beyond canonical origins | `PUBLIC_ORIGIN`, `SANDBOX_ORIGIN` | public `SANDBOX_API_INTERNAL_ORIGIN` once private DNS is used |
| Vercel web | `NEXT_PUBLIC_BRAND_DISPLAY_NAME` if unset | origins and `BRAND_DISPLAY_NAME` | none; set both brand vars so SSR and client match |

Railway samples still show `DATABASE_URL=${{Postgres.DATABASE_URL}}`. Staging Postgres is Supabase, not a Railway Postgres plugin. That reference is a pre-existing sample mismatch; live `DATABASE_URL` must stay the existing Supabase URL. `REDIS_URL=${{space-redis.REDIS_URL}}` is the intended private Redis reference.

Set API and worker variables, confirm the owner-confirmed sandbox private API origin, confirm private health, then deploy this branch. Sandbox origin/brand vars do not use `loadServerConfig`, but `SANDBOX_API_INTERNAL_ORIGIN` must be set before the Access-aware sandbox image is deployed. Canonical sequence: `WEBLUNE_STAGING_PROTECTION_REPORT.md` §9.

---

## 11. Twelve global themes

All remain `isFree: true`, `provisionalName: true`, `approvedForProduction: false`. Theme IDs and persisted preferences are unchanged.

| Key | Public display name | Polarity |
|---|---|---|
| `classic` | Weblune Classic | light |
| `cyberwave` | Cyberwave 2000 | dark |
| `aero-paradise` | Aero Paradise | light |
| `metro-pulse` | Metro Pulse | dark |
| `soft-club-99` | Soft Club 99 | light |
| `sugar-exe` | Sugar.exe | light |
| `midnight-scene` | Midnight Scene | dark |
| `liquid-chrome` | Liquid Chrome | dark |
| `virtual-sunset` | Virtual Sunset | light |
| `terminal-86` | Terminal 86 | dark |
| `tokyo-pocket` | Tokyo Pocket | light |
| `jelly-hardware` | Jelly Hardware | light |

Profile routes continue to suspend platform theme chrome. User-created profile customization and immersive viewing are preserved.

---

## 12. Theme-aware branding architecture

Implemented in `@retro-social/branding`:

- Shared canonical Weblune identity
- Typed roles: wordmark, compact mark, header desktop/compact, decorative, 88×31 badge
- Light/dark/auto contrast and desktop/compact viewport
- Deterministic resolution with shared fallback, then accessible **text fallback**
- Registry currently contains **no** production assets (`src: null` / empty)
- Unapproved assets fail closed to text

Required final artwork is listed in the design brief. No provisional logo is approved for production.

---

## 13. Outstanding acceptance checks

1. API `/v1/health` and `/v1/health/ready` on a reachable origin  
2. Live `publicRegistrationEnabled=false`  
3. Worker logs / heartbeat after any future image change  
4. R2 put/get with scoped keys; no public bucket URLs  
5. Sandbox `/health` and signed-render accept/reject  
6. `/register` refuses public signup  
7. Deployed git SHA for API, worker, sandbox equals the approved commit  
8. Socket.IO ticket `wsOrigin` equals `https://api.weblune.space` after vars + public HTTPS  
9. Staging access protection on web, API, WebSockets, sandbox  
10. Staging noindex (`robots`, SEO draft flags)  
11. DNSSEC validation  
12. Vercel first staging build using repo-root `vercel.json`

---

## 14. Security, privacy, moderation and activation boundaries

Remain inactive / unauthorized:

- Public registration and invite-only staging use  
- Payments, crypto verification, Discord role sync  
- Resend, Turnstile, external age-assurance vendor  
- Production KMS  
- Monitoring vendors  
- Media moderation vendors  
- Public DNS / public networking  
- Production logo approval  

Age policy remains 16+ self-declared DOB; self-declaration never unlocks verified-adult capabilities.  
Legal, privacy, and community-standards documents remain unpublished drafts.  
Phase 2 safety gates remain in force before public UGC.

**STOP.** Await owner review. Do not merge or deploy from this reconciliation.
