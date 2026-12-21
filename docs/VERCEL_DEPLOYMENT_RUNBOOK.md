# Vercel Deployment Runbook (Next.js web only)

**Project:** Weblune (public) / Project Space (internal) · **Updated:** 2026-12-16  
**Status:** **Owner-executable. Frontend not deployed as part of the current staging rollout.** `HOST-PROVIDER` is **Accepted** (Vercel web). This runbook does **not** authorize deploy. Agents do not run these steps. Canonical record: `WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`.

> ## Hard boundaries
>
> - **Do not deploy publicly.** Nothing in this runbook authorises a public launch. `PUBLIC_REGISTRATION_ENABLED` stays `false`; `FINANCE-PRODUCTION-ACTIVATION-GATE` and `PUBLIC-REGISTRATION` remain **Unset**.
> - **Vercel hosts only `apps/web`.** The NestJS API, Socket.IO, workers and sandbox renderer are **not** deployed to Vercel (see §2).
> - **Vercel behaviours below are written from general knowledge and the repo's own config. They are `Unverified` against current Vercel documentation.** Re-check each marked item in the live dashboard/docs before acting. Prices, limits and plan features are **Unknown** here.
> - Preview deployments must never reach production data, finance, real email or real moderation vendors.

---

## 1. What is deployed where (Proposed)

```
Browser ──► Vercel (apps/web, Next.js 15)
              │  /api/*  server-only proxy     ─────►  Railway space-api  ──► Supabase Postgres
              │                                                      │     ──► space-redis (private)
              │                                                      │     ──► Cloudflare R2
Browser ──► Sandbox renderer (separate eTLD+1, Railway space-sandbox)   ◄── iframe sandbox="" from web pages
Workers (Railway space-worker) ──► Supabase, Redis, R2, Resend (inactive until activated)
```

| Component | Host (Proposed) | Reason |
|---|---|---|
| `apps/web` | Vercel | Next.js SSR/static; owner preference |
| `apps/api` (+ Socket.IO) | Railway `space-api` | Persistent connections; not suited to serverless functions |
| `apps/worker` | Railway `space-worker` | Long-running processes, FFmpeg, chain monitors |
| `apps/sandbox-renderer` | Railway `space-sandbox`, **separate registrable domain** | Origin isolation for untrusted user HTML/CSS (`SANDBOX-DOMAIN` Accepted: `https://weblune.me`; hosting records not connected) |

## 2. Repository facts that drive the configuration

| Fact | Source | Consequence |
|---|---|---|
| pnpm workspace, `packageManager: pnpm@9.15.0`, Node `>=22.14.0 <23` | root `package.json` | Pin Node 22.x and pnpm 9.15 on Vercel |
| Web is Next `^15.1.2`, React 19 | `apps/web/package.json` | Supported Next 15 build |
| `next.config.ts` has `transpilePackages` for `@retro-social/{branding,design-tokens,config,shared,themes}` and `outputFileTracingRoot` at repo root | `apps/web/next.config.ts` | Build needs the whole monorepo checkout (workspace packages), not just `apps/web` |
| Browser calls `/api/*`; the server-only App Router proxy forwards to `${API_INTERNAL_ORIGIN}/v1/*` | `apps/web/src/app/api/[...path]/route.ts` | Same-origin API from the browser; cookies remain host-only. Staging verifies the tester Access JWT, then adds a Cloudflare Access service token |
| `API_INTERNAL_ORIGIN` is read at **runtime** by the `/api` proxy. `SANDBOX_ORIGIN` / `NEXT_PUBLIC_SANDBOX_ORIGIN` remain header/CSP inputs | `apps/web/src/lib/api-proxy.ts`, `apps/web/next.config.ts` | Rebuild is still required for CSP/sandbox origin changes. Staging proxy secrets stay server-only |
| Security headers are set only for an allowlist of routes | `apps/web/next.config.ts` | See `FINAL_SECURITY_AUDIT.md` **SA-001**; add a global baseline before any hosted exposure |
| `vercel.json` exists at **repository root** | `vercel.json` | Install/build run from repo root; `outputDirectory` is `apps/web/.next`. **Root Directory must be empty / repo root**, not `apps/web`. |

## 3. Preconditions (owner)

- [ ] Canonical domains accepted: `https://weblune.space`, `https://api.weblune.space`, `https://weblune.me`. Hosting DNS records are **not** connected.
- [ ] Staging protection covers frontend **and** direct API, WebSockets, and sandbox (`WEBLUNE_STAGING_PROTECTION_REPORT.md`). Do not expose hostnames first.
- [ ] Staging API origin is reachable over HTTPS. **Do not** point any Vercel project at a production API. See `RAILWAY_DEPLOYMENT_RUNBOOK.md`.
- [ ] Staging Postgres/Redis/R2/Resend are **separate** from production; no shared credentials.
- [ ] Owner has read `FINAL_SECURITY_AUDIT.md` SA-001 and R-01/R-02.

## 4. Project setup (owner, in the Vercel dashboard or CLI) — *verify each against current Vercel docs*

1. Create **two Vercel projects** from the same Git repository: `…-staging` and `…-production`. (Separate projects keep env scopes, domains and protection independent.) Do **not** create the production project until Stage gates require it.
2. **Root Directory:** leave empty (repository root). Committed `vercel.json` runs `pnpm install --frozen-lockfile` and `pnpm --filter @retro-social/web build` from the monorepo root. Do **not** set Root Directory to `apps/web`.
3. **Framework preset:** Next.js.
4. **Install command:** `pnpm install --frozen-lockfile` (run from repo root context).
5. **Build command:** `pnpm --filter @retro-social/web build` (confirm the workspace package name in `apps/web/package.json`) or `next build` from `apps/web`.
6. **Node.js version:** 22.x. **Package manager:** pnpm 9.15 (Corepack).
7. **Output:** default Next.js output (do **not** use the Docker `standalone` flow on Vercel).
8. **Telemetry:** keep Next telemetry disabled (`NEXT_TELEMETRY_DISABLED=1`).

## 5. Environment variables

Principle: **the web app needs almost no environment.** At baseline the web source reads only `API_INTERNAL_ORIGIN`, `SANDBOX_ORIGIN`, `NEXT_PUBLIC_SANDBOX_ORIGIN` directly; `@retro-social/config` public config also reads `APP_ENV`, `BRAND_DISPLAY_NAME`, `BRAND_SLOGAN`, `PUBLIC_ORIGIN`, `API_PUBLIC_PATH`.

| Variable | Scope | Value guidance | Secret? |
|---|---|---|---|
| `APP_ENV` | per project | `staging` on staging project; `production` only on the production project | No |
| `API_INTERNAL_ORIGIN` | **runtime** (proxy) | `https://api.weblune.space` | No |
| `STAGING_ACCESS_TEAM_DOMAIN` / `STAGING_ACCESS_AUD` / `STAGING_ACCESS_ALLOWED_EMAILS` | staging runtime | Access team domain, App A AUD, tester allowlist | No |
| `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` | staging runtime | Vercel proxy service token; never `NEXT_PUBLIC_` | **Yes** |
| `SANDBOX_ORIGIN` / `NEXT_PUBLIC_SANDBOX_ORIGIN` | build | `https://weblune.me` | No |
| `PUBLIC_ORIGIN` | per project | `https://weblune.space` | No |
| `API_PUBLIC_PATH` | per project | `/api` (default) | No |
| `BRAND_DISPLAY_NAME` / `NEXT_PUBLIC_BRAND_DISPLAY_NAME` | per project | `Weblune` | No |
| `BRAND_SLOGAN` | per project | Optional override | No |
| `NEXT_TELEMETRY_DISABLED` | all | `1` | No |

**Never set on Vercel:** `DATABASE_URL*`, `SESSION_SECRET`, `RATE_LIMIT_KEY_SECRET`, `MSG_ENCRYPTION_KEYS`, `MSG_SEARCH_HMAC_SECRET`, `MFA_ENCRYPTION_KEYS`, `OUTBOX_ENCRYPTION_KEYS`, `SANDBOX_RENDER_SIGNING_KEYS`, storage keys, Resend/Stripe/PayPal/Discord/moderation/age-vendor secrets. Those belong to API/worker only. **Rule: no secret may carry a `NEXT_PUBLIC_` prefix** — everything with that prefix is inlined into browser bundles.

### Audit step (run before every deploy)

```bash
# From repo root — list env reads in web and any NEXT_PUBLIC_ names
rg -n "process\.env\.[A-Z0-9_]+" apps/web/src apps/web/next.config.ts packages/config/src/public.ts
rg -n "NEXT_PUBLIC_" apps packages --glob '!**/node_modules/**'
```
Expected: only the origin/brand/env names above. Any new name must be reviewed for secrecy.

## 6. Preview-deployment isolation

| Rule | Why |
|---|---|
| Preview builds use the **staging** API origin only (or no API) — never production | Previews are reachable by anyone with the URL unless protected |
| Do **not** add preview hostnames to the API `CORS_ORIGINS`; rely on the same-origin `/api` proxy | Credentialed CORS allowlist must stay explicit and wildcard-free (`FINAL_SECURITY_AUDIT.md` C1/R-02) |
| Enable deployment protection (password/SSO) on previews and staging *(verify plan availability)* | Prevent public discovery of unfinished builds |
| No production env vars in the Preview scope | Prevents accidental production data access |
| Preview builds must not run against the production database, finance, or real email | Phase 13 non-negotiable |
| Sandbox origin for previews points at a **staging** sandbox | Avoid mixing untrusted-content origins |

## 7. Domains and headers

1. Attach domains only after `BRAND-DOMAIN` is decided. Do not change DNS in Phase 13.
2. Terminate TLS at Vercel; HSTS policy is an owner decision (start without `preload`; `includeSubDomains` only if all subdomains are HTTPS-ready).
3. Apply a **global** baseline for `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors (see SA-001). Confirm Vercel platform headers/caching do not override `Cache-Control: no-store` on authenticated routes — **verify**.
4. If Cloudflare is placed in front (`CDN-WAF-ACTIVATION` Proposed), decide **either** Vercel-managed edge **or** Cloudflare proxy for the web hostname; do not stack without reading both vendors' guidance (cache/TLS/IP-forwarding interactions) — **Unverified**.

## 8. Rewrite and client-IP trust (security-critical)

The API's rate limiter and abuse signals depend on `resolveTrustedClientIp` and `trustedProxyHops` (`apps/api/src/auth/client-ip.ts`, `apps/api/src/bootstrap.ts`). When the browser's request is proxied Vercel → Fly.io:

- [ ] Determine, in **staging**, exactly which forwarded headers reach the API and in what order.
- [ ] Set `trustedProxyHops` to the verified hop count; never trust client-supplied `X-Forwarded-For` beyond that.
- [ ] Verify that two different clients are rate-limited **separately** (not as one shared egress IP).
- [ ] If the `/api` proxy cannot preserve client identity safely, stop and do not expose staging.

Until this is proven, **do not enable registration** on any hosted environment.

## 9. Deployment procedure (staging only, owner-run)

Follow `WEBLUNE_STAGING_PROTECTION_REPORT.md` §9. Do not deploy the frontend before Access apps/policies exist, and do not treat an unprotected API or sandbox origin as ready.

1. Confirm the commit SHA to deploy and that CI is green on it. CI green is **not** a readiness claim.
2. Confirm Cloudflare Access App A and App B, tester and service-token policies, and the `/render/*` plus liveness bypasses are prepared **before** public DNS or public service exposure.
3. Confirm Railway `space-api` and `space-sandbox` private health. Confirm `SANDBOX_API_INTERNAL_ORIGIN` is already the owner-confirmed private API origin.
4. If custom domains are already attached, confirm Access challenges on `weblune.space`, `api.weblune.space`, and `weblune.me`, and that generated Railway/Vercel hostnames are not Access bypasses.
5. Confirm the staging SEO override is active before any crawlable host is public.
6. Trigger a **staging** Vercel deployment (Git integration or CLI). Record deployment URL, SHA, time.
7. Smoke checks (manual): home renders behind Access; `/api/health` via the server-only proxy returns reduced API health; login page loads; sandbox iframe loads from the separate origin; response headers (§7); no `NEXT_PUBLIC_` secret in the built client bundle (`rg` the `.next/static` output for known secret prefixes).
8. Verify `PUBLIC_REGISTRATION_ENABLED` is `false` on the API and that `/register` does not accept public signups.
9. Record results in the activation matrix; do **not** promote to production.

## 10. Rollback

| Situation | Action |
|---|---|
| Bad web build | Promote/instant-roll-back to the previous deployment in the Vercel dashboard *(verify mechanism)* |
| Bad API origin | Revert `API_INTERNAL_ORIGIN` and rebuild (build-time baked) |
| Suspected secret exposure | Follow `docs/runbooks/SECRET_EXPOSURE.md`; rotate at the source; redeploy |
| Anything unexpected on a hosted env | Set maintenance flags (registration/uploads/finance_invoices) via `/admin/readiness` or API; keep the system fail-closed |

## 11. Verification checklist (to be completed by the owner; empty at authoring)

| Check | Result | Date | By |
|---|---|---|---|
| Build succeeds on Vercel with Node 22.x / pnpm 9.15 | | | |
| Rewrite reaches staging API | | | |
| Cookie `__Host-` attributes preserved through the `/api` proxy | | | |
| CSRF/Origin checks pass for login/logout | | | |
| Client IP semantics verified (§8) | | | |
| Security headers on every route class | | | |
| No secrets in client bundle | | | |
| Sandbox iframe on separate origin works; frame-src matches | | | |
| Preview deployments cannot reach production | | | |

## 12. Classification

| Item | Classification |
|---|---|
| Web builds and runs in Docker/local | **Complete locally** |
| Vercel configuration | **Draft / not rehearsed** (**Externally unverified**) |
| Vercel↔Fly.io cookie/CSRF/IP behaviour | **Unverified** (risk R-01) |
| Production deployment | **Blocked** (owner gates; PRR #1–#27) |
