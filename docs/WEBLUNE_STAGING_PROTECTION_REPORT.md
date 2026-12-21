# Weblune private staging protection report

**Status:** Repository implementation of Access-first staging protection is on `staging/access-protection`. Hosted Cloudflare, DNS, Railway, and Vercel acceptance remain pending. **Do not expose infrastructure from this document.**  
**Date:** 2026-12-21  
**Related:** [`WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`](WEBLUNE_BRAND_INFRA_DEPLOYMENT.md)

This document records the Access-first design and the exact manual Cloudflare steps. Repository code can verify synthetic Access JWTs. Until the owner applies hosted Access, **do not** connect DNS, enable Railway public networking, or deploy Vercel to `weblune.space`.

---

## 1. Current controls (repository facts)

| Surface | Current protection | Notes |
|---|---|---|
| Public registration | Disabled; staging/production config rejects `PUBLIC_REGISTRATION_ENABLED=true` | Preserve |
| Invite-only registration | Implemented; default false | Not authorized for staging use |
| Auth cookies | Host-only `__Host-ps_session` when Secure | Fits same-origin `/api`; must stay off `weblune.me` |
| Sandbox isolation | Distinct origin, credential-free renderer, signed renders | Requires public sandbox HTTPS later |
| API CORS | Explicit allowlist; sandbox origin forbidden | Does not authenticate anonymous callers |
| Vercel | Frontend **not deployed** | No live deployment protection to audit on a Weblune host |
| Railway API / sandbox | **Reported** private networking only | Private net currently limits exposure; it also blocks Vercel rewrites and browser sockets |
| Worker / Redis | No public networking (reported) | Keep private |
| Staging noindex | Environment override is implemented in the repository (`APP_ENV=staging`). Hosted SEO rows were not written. Hosted crawl acceptance remains pending. | Do not treat local override as hosted verification |

Public registration remaining disabled is necessary and **not sufficient** for private staging.

---

## 2. Why single-layer protection is not enough

These controls do **not** authenticate staging by themselves:

- DNS records, unpublished hostnames, or “nobody knows the URL”
- `robots.txt` / `noindex`
- CORS allowlists
- Vercel frontend password or SSO
- Cloudflare orange-cloud proxy without Access
- Same-origin `/api` rewrites

Vercel Deployment Protection applies only to the **Vercel frontend**. It does **not** automatically protect:

1. Direct HTTPS to `https://api.weblune.space` (health, auth, REST).  
2. Browser Socket.IO to the API origin (`wsOrigin` from realtime tickets).  
3. Isolated sandbox `https://weblune.me`.  
4. Railway default hostnames if they remain reachable.  
5. Object-storage URLs if a bucket is ever made public or a signed URL is leaked.

A password on `weblune.space` would still leave `api.weblune.space` and `weblune.me` reachable if those origins are public.

---

## 2.1 Repository implementation status

Repository code on `staging/access-protection` and `integrate/staging-security-theme-overhaul` implements the Access-first design with synthetic JWT tests. Simulated Access is **not** hosted Access acceptance.

| ID | Repository status | Hosted status |
|---|---|---|
| SP-01 | API JWT gate, `/api` proxy, reduced `/v1/health` | Pending Access App A, DNS, Railway public HTTPS |
| SP-02 | Socket.IO `allowRequest` Access JWT check plus existing tickets | Pending hostname Access and WS acceptance |
| SP-03 | Sandbox HMAC preserved; public `api.weblune.space` origin rejected; private-origin placeholder | Pending App B, `/render/*` bypass, owner-confirmed private hostname |
| SP-04 | Staging `X-Robots-Tag`, HTML robots, `robots.txt` Disallow, sitemap 404 | Pending hosted crawl check; hosted SEO rows untouched |
| SP-05 | Documented; generated Railway domains must stay disabled | Pending owner dashboard confirmation |
| SP-06 | Manual Cloudflare steps documented; no dashboard changes | Pending owner Access setup |
| SP-07 | Preview isolation documented; CORS remains `https://weblune.space` | Pending Vercel project configuration |

## 3. Missing controls (before exposing infrastructure)

| ID | Gap | Risk |
|---|---|---|
| SP-01 | No shared staging access gate on API | Direct API use bypasses any future Vercel password |
| SP-02 | No WebSocket staging gate | Socket.IO tickets + public API origin |
| SP-03 | No sandbox staging gate compatible with `sandbox=""` iframes | Untrusted renderer origin reachable without frontend auth; iframe login cannot complete |
| SP-04 | Staging noindex not globally enforced | Draft SEO flags currently allow profile indexing/sitemap |
| SP-05 | Custom domains not connected, but Railway public HTTPS would create `*.up.railway.app` exposure if enabled without a gate | Alternate hostname leak |
| SP-06 | No documented Cloudflare Access / equivalent in front of API and sandbox | Edge gate absent |
| SP-07 | Preview deployments could be pointed at staging API | Need preview isolation |

---

## 4. Recommended architecture

**Primary gate:** Cloudflare Access (Zero Trust Free) on hostname-based self-hosted applications.  
**Frontend extra (optional):** Vercel Authentication (included).  
**Do not buy:** Vercel Password Protection ($20/project/month on Pro), paid Zero Trust seats (only if testers exceed 50), or new monitoring vendors.

Cloudflare is already the accepted DNS/CDN provider. Access Free includes ZTNA for up to 50 users at $0.

### 4.1 Surfaces

```text
Tester browser
  ├─ https://weblune.space          Cloudflare Access (user session)
  │    └─ /api/*  Next proxy        Access service token → space-api
  ├─ wss://api.weblune.space        Cloudflare Access (same app cookie) + WS ticket
  └─ https://weblune.me/render/:tok Signed capability; iframe cannot complete Access login

space-sandbox ── HMAC bundle fetch ──► http://space-api.railway.internal:<port>
Railway healthchecks ──► container localhost / private, not the public hostname
```

### 4.2 Cloudflare Access applications

Create **hostname** Access apps, not Worker-level Access. Worker-level Access currently returns 403 on WebSocket upgrades.

1. **App A — Weblune staging (multi-domain)**  
   Hosts: `weblune.space`, `api.weblune.space`.  
   Policy: Allow listed tester emails (OTP or IdP).  
   Enable Eager redirect cookie so one login covers both hosts.  
   Cookie SameSite: **None** (Socket.IO is cross-origin to `api.weblune.space`; sandbox is a different eTLD+1).  
   Do **not** set SameSite=Strict.

2. **App B — sandbox origin**  
   Host: `weblune.me`.  
   Policy: same tester emails.  
   Bypass only `weblune.me/render/*` (see SP-03). Keep `/` and other paths gated.  
   Do not share Weblune session cookies onto this host.

3. **Service Auth** for machine callers:  
   - Vercel `/api` proxy → `api.weblune.space`  
   - Optional CI probes  
   Tokens live only in Vercel/server env. Never `NEXT_PUBLIC_*`.

4. **Bypass (narrow)**  
   - `api.weblune.space/v1/health` liveness only, after the response body is reduced (see §8).  
   - `weblune.me/render/*` only.  
   Do **not** bypass `/v1/health/ready`, `/v1/*` generally, Socket.IO, or sandbox `/`.

Orange-cloud the three public hostnames. Access does not apply to DNS-only records.

### 4.3 Why `/api` rewrites need a service token

Browser REST stays same-origin on `weblune.space`. Next currently rewrites `/api/:path*` to `${API_INTERNAL_ORIGIN}/v1/:path*`. That rewrite is a **server-side** request from Vercel. It will not carry the tester’s `CF_Authorization` cookie.

`next.config.ts` rewrites cannot attach secret headers. Implementation must replace the rewrite with a server-only `/api` proxy (route handler or equivalent) that forwards method, path, body, and Weblune cookies, and adds `CF-Access-Client-Id` / `CF-Access-Client-Secret`.

Keep `API_INTERNAL_ORIGIN=https://api.weblune.space` for that proxy. Do **not** point the proxy at a Railway generated hostname.

### 4.4 Sandbox trust boundary (must preserve)

- `weblune.space` and `weblune.me` remain distinct eTLD+1 values.  
- No shared session cookies, no `Domain=.weblune.space` auth cookies, no credentialed CORS for the sandbox origin.  
- Renderer stays credential-free.  
- Profile iframes keep `sandbox=""` and `referrerPolicy=no-referrer`.  
- **Do not** require interactive Access login inside those iframes. `sandbox=""` blocks scripts and forms, so an Access challenge page cannot complete. After the tester has an Access session, `/render/:token` must load as a capability URL.

The existing HMAC-signed render token remains the sandbox authorization. Access on the rest of `weblune.me` stops casual browsing of the origin. A leaked render URL remains a time-bounded capability, as today.

### 4.5 Sandbox server-to-server API calls

`SANDBOX_API_INTERNAL_ORIGIN` is used by the renderer to fetch `/v1/internal/sandbox/bundles/:tokenHash` with HMAC headers.

After public Access exists on `https://api.weblune.space`, that fetch **must not** use the public hostname unless the sandbox also holds an Access service token. Prefer Railway private networking:

`SANDBOX_API_INTERNAL_ORIGIN=http://<owner-confirmed-private-hostname>:<PORT>`

Use `http` on the private network. Confirm the live private hostname and listen port (`PORT` injected by Railway). Do not assume `space-api.railway.internal` or any previously observed generated private name. Keep this value off the browser. The sandbox still must not receive `DATABASE_URL`, session secrets, or S3 keys. Private location alone is not authorization; HMAC remains required.

### 4.6 Defense in depth (same later change set)

1. API verifies `Cf-Access-Jwt-Assertion` (or service-token identity) on public `/v1/*` except the reduced liveness path. Fail closed.  
2. Keep Railway generated `*.up.railway.app` domains **disabled**.  
3. Keep worker and Redis without public domains.  
4. Keep R2 buckets private. Prefer first-party `/v1` media streaming for staging HTML. Treat any remaining presigned R2 GET URL as a bearer capability that bypasses Access until expiry.  
5. Keep `PUBLIC_REGISTRATION_ENABLED=false` and invite-only false.

Application JWT checks are not a substitute for closing Railway hostnames. Direct origin IP/hostname access that skips Cloudflare must be impossible.

### 4.7 Cost, complexity, security, compatibility

| Option | Recurring cost | Complexity | Security | Compatibility | Verdict |
|---|---|---|---|---|---|
| Cloudflare Access Free on web + API + sandbox | **$0** (≤50 users) | Medium | Strong if hostnames and generated domains are closed | Needs orange-cloud; WS needs hostname apps; iframe needs `/render` bypass | **Recommended** |
| Vercel Authentication only | $0 | Low | Frontend only | Does not cover API, WS, sandbox, Railway hosts | Insufficient alone; optional extra on Vercel |
| Vercel Password Protection | **$20/project/month** on Pro | Low | Frontend only; shared password | Same gaps as above | Do not buy for this |
| App-only staging password/JWT | $0 | High | Easy to miss WS, sandbox, media, rewrites | Full app change | Defense in depth, not the only gate |
| IP allowlist | $0 | Low | Breaks mobile/travel testers | Poor | Optional extra, not primary |
| Cloudflare Tunnel + no public Railway domain | $0 | Higher | Strong origin hiding | Extra `cloudflared` service | Optional later hardening |
| Paid Zero Trust seats | $7/user/month | Low | Same as Free | Only if >50 testers | Not needed now |

**Estimated additional recurring cost for the recommended path: $0**, assuming existing Cloudflare Free DNS, Access Free, and Vercel Authentication if desired. No new subscription is required.

---

## 5. SP-01 through SP-07 implementation plan

Do this only after owner approval. Keep it off the branding reconciliation branch.

### SP-01 — API gate

**Finding:** `api.weblune.space` would accept anonymous HTTPS if made public. CORS is not authentication.

**Implement:**

1. Access App A on `api.weblune.space`.  
2. Vercel `/api` proxy with Access service token.  
3. API fail-closed JWT/service-token check.  
4. Disable Railway generated API hostname.

**Verify:** unauthenticated `GET https://api.weblune.space/v1/auth/session` never reaches Nest; authenticated tester `/api/auth/session` on `weblune.space` still works.

### SP-02 — WebSocket gate

**Finding:** IM uses `io(wsOrigin)` against `API_PUBLIC_ORIGIN` (`https://api.weblune.space`), path `/socket.io`, plus a single-use ticket. Tickets and Origin checks remain necessary and are not a staging gate.

**Implement:**

1. Same Access App A; hostname app, not Worker Access.  
2. Tester logs in once; Eager cookie covers `api.weblune.space`.  
3. Keep existing ticket + Origin allowlist (`https://weblune.space` only).  
4. Confirm upgrade requests without Access cookie fail at the edge.

**Verify:** IM connects for an Access-authenticated tester; a second browser without Access cannot open the socket even with a stolen ticket URL.

### SP-03 — sandbox gate

**Finding:** `weblune.me` must be publicly framed by `weblune.space`. Iframes use `sandbox=""`. Interactive Access inside the iframe will fail. Cross-site cookies may also be blocked.

**Implement:**

1. Access App B on `weblune.me`.  
2. Bypass only `/render/*`.  
3. Keep signed-token checks, CSP, `frame-ancestors https://weblune.space`, and rate limits.  
4. Point `SANDBOX_API_INTERNAL_ORIGIN` at Railway private API DNS.  
5. Tester workflow: log in to Access on `weblune.space`; Profile Studio preview should load without a second iframe login.

**Verify:** unsigned `/render/nope` stays 400/410; `/` on `weblune.me` challenges Access; Studio and public custom profiles still render.

### SP-04 — staging noindex

See §7. Environment override, not a hosted SEO row edit.

### SP-05 — generated hostname bypass

**Finding:** Railway `*.up.railway.app` would skip Cloudflare Access.

**Implement:** after custom domains work, delete generated public domains on `space-api` and `space-sandbox`. Never add public domains to worker or Redis. Do not publish origin IPs.

**Verify:** generated hostnames do not resolve or refuse connections.

### SP-06 — edge Access documentation and rollout

**Finding:** no Access apps exist yet; hosting DNS is not connected.

**Implement:** owner creates Access apps **before** public DNS. Sequence in §9. Document team domain, AUD tags, and tester emails in the owner secret store, not git.

### SP-07 — preview isolation

**Finding:** Vercel Preview URLs could be given staging API origins.

**Implement:**

1. Staging project Production environment only for `weblune.space`.  
2. Enable Vercel Authentication on Preview if previews exist.  
3. Do **not** set staging `API_INTERNAL_ORIGIN` / secrets on Preview.  
4. Staging API CORS remains exactly `https://weblune.space`.  
5. Do not add preview hosts to Access App A unless separately approved.

---

## 6. Authorized tester workflow

Goal: authenticate once per browser session, then use the product normally.

1. Owner adds the tester email to Access Apps A and B.  
2. Tester opens `https://weblune.space`. Access OTP/IdP. Eager redirect sets cookies for `weblune.space` and `api.weblune.space`.  
3. Optional: open `https://weblune.me` once if a browser blocks third-party cookies; `/render/*` itself is bypassed so Studio iframes should not prompt.  
4. Tester uses Weblune login as usual. `__Host-ps_session` stays on `weblune.space`.  
5. `/api/*` is same-origin; the server proxy adds the Access service token. Testers do not paste tokens.  
6. IM sockets go to `api.weblune.space` with the Access cookie + WS ticket.  
7. Sandbox iframes load `https://weblune.me/render/:token` without a second login.  
8. Access session default is 24h. Re-auth only after expiry or policy change.

If iframe preview fails, first check third-party cookie blocking and the `/render` bypass, not Weblune session cookies.

---

## 7. Staging SEO override (SP-04)

Do **not** modify hosted SEO configuration or draft rows in this pass.

Later implementation: environment-level override when `APP_ENV=staging` (and any non-production public host). Database flags such as `index_public_profiles=true` or `sitemap_enabled=true` must not be able to enable indexing.

| Surface | Staging behaviour |
|---|---|
| Response header | `X-Robots-Tag: noindex, nofollow, noarchive` on web, API, and sandbox |
| HTML metadata | `robots: noindex, nofollow` in root layout; ignore DB title/index toggles for crawlers |
| `robots.txt` | Serve `User-agent: *\nDisallow: /\n` from the web app. Do not publish the DB robots body while the override is on |
| Sitemap | Empty sitemap or 404; never emit profile/blog URLs |
| Sandbox | Same `X-Robots-Tag`; `weblune.me` is never indexed |
| API JSON | Same header; APIs are not a public catalogue |

`robots.txt` currently 404s on the web app. `getPublicRobotsTxt()` exists on the API admin service and is not a public web route. Staging must not start serving the draft allow-indexing robots body.

Launch later requires a separate owner decision to turn the override off. Access control and noindex remain independent.

---

## 8. Health checks

Railway HTTP healthchecks hit the container, not the public Cloudflare hostname. They can keep using `/v1/health` and `/health` privately.

Public liveness, if left reachable:

- Return only `{ "status": "ok" }`.  
- Do **not** return `env`, `publicRegistrationEnabled`, dependency names, or timestamps on the public bypass path.  
- Keep `/v1/health/ready` behind Access. The body is already coarse (`ok`/`error`) but still reveals dependency readiness.

Current `/v1/health` returns `env` and `publicRegistrationEnabled`. That is acceptable on private staging today and should be reduced before any public bypass.

---

## 9. Deployment sequence (after owner approval)

Do not run this from the branding branch. Compatibility note: currently deployed `main` (`61151ee`) does **not** require `API_PUBLIC_ORIGIN`. The reconciliation image **will refuse to boot** API and worker without a valid staging/production `API_PUBLIC_ORIGIN`. The Access-aware sandbox image **will refuse to boot** without `SANDBOX_API_INTERNAL_ORIGIN`, and it rejects the public hostname `api.weblune.space`.

Prepare Access before any public DNS or public service exposure. Establish the sandbox private API origin **before** deploying the new sandbox image and **before** protecting or exposing the public API origin. The HMAC bundle path `/v1/internal/sandbox/bundles/:tokenHash` skips Access because the renderer cannot complete Access login; the private origin is therefore required once `https://api.weblune.space` is challenged.

1. Keep Railway public networking **off**. Do not attach public DNS.  
2. Create Cloudflare Access App A, App B, tester and service-token policies, and `/render/*` plus reduced liveness bypasses. Do not expose public hostnames yet.  
3. Confirm the owner-confirmed Railway private API hostname and listen `PORT`. Set `SANDBOX_API_INTERNAL_ORIGIN=http://<owner-confirmed-private-hostname>:<PORT>` **before** deploying the new sandbox image.  
4. Apply remaining Railway variables, including API/worker `API_PUBLIC_ORIGIN` and `STAGING_ACCESS_*`, **before** deploying images that fail closed without them.  
5. Deploy API, then worker, then sandbox from the approved commit. Confirm private health. The sandbox must already fetch HMAC bundles from the private API origin.  
6. Only after Access apps and policies exist, attach custom domains, orange-cloud DNS, and enable public HTTPS. Confirm Access challenges on `weblune.space`, `api.weblune.space`, and `weblune.me`.  
7. Delete generated Railway public domains. Generated hostnames skip Cloudflare Access.  
8. Confirm the staging SEO override is active **before** any crawlable host is public.  
9. Configure Vercel staging env, Access service token, and repo-root `vercel.json`, then deploy the frontend. Do not deploy Vercel before Access covers the frontend and the protected API and sandbox origins are reachable.  
10. Run the tester workflow in §6.  
11. Only then consider DNS/public exposure complete.

Rollback: disable public DNS / Railway public domains first; Access can remain.

---

## 10. Manual Cloudflare setup (owner; agents do not apply)

Zero Trust Free, one-time PIN, tester email allowlist. Do not buy Password Protection.

1. Confirm the three public hostnames will be orange-clouded. Access does not apply to DNS-only records.  
2. Create App A as a **hostname / self-hosted** Access application covering `weblune.space` and `api.weblune.space`. Do **not** use Worker destinations; Worker-level Access returns 403 on WebSocket upgrades.  
3. Enable Eager redirect. Set Access cookie SameSite to `None`.  
4. Add an Allow policy for tester emails (OTP) and a Service Auth policy for the Vercel proxy token.  
5. Create App B for `weblune.me` with the same tester emails. Add a public path override only for `/render/*`. Do not share Weblune session cookies onto this host.  
6. Add a public path override on App A for `api.weblune.space/v1/health` only after the liveness body is `{ "status": "ok" }`. Keep `/v1/health/ready` protected.  
7. Copy the team domain (`<team>.cloudflareaccess.com`), App A AUD tag, tester emails, and service-token client ID into Railway/Vercel placeholders. Store the service-token secret only in Vercel.  
8. Enable Vercel Authentication on `*.vercel.app` if desired. Generated Railway/Vercel hostnames must not remain as Access bypasses.  
9. Application JWT verification remains mandatory even after Access is enabled at the edge.

## 11. Owner decisions still required

1. Tester email list (must stay ≤50 for Access Free).  
2. Whether Vercel Authentication is enabled as an extra frontend layer.  
3. Confirm the Railway private API hostname and listen port.  
4. Confirm generated Railway domains will be deleted after custom domains work.  
5. Separate approval before any DNS, Railway public networking, Vercel deploy, or Cloudflare dashboard change.

**STOP.** Hosted Access, DNS, Railway, and Vercel acceptance remain pending. Do not merge or expose infrastructure from this branch.
