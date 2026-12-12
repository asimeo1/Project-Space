# Final Security Audit (Phase 13) — Findings Register

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Baseline:** `v0.14.0-production-infrastructure` (`1d54e57`), docs tip `ced9f33`
**Prepared:** 2026-12 (revised: SA-001/002/003 recorded Fixed (local)) · **Status:** **Working register, internally authored.** This is **not** an independent or third-party audit, **not** a penetration test, and **not** a production-readiness statement.
**Companions:** [`ALGORITHM_REGISTRY.md`](ALGORITHM_REGISTRY.md) · [`ALGORITHM_ASSURANCE_REPORT.md`](ALGORITHM_ASSURANCE_REPORT.md) · [`PHASE_12_AUTHZ_REGRESSION_INDEX.md`](PHASE_12_AUTHZ_REGRESSION_INDEX.md) · [`INFRASTRUCTURE_THREAT_MODEL.md`](INFRASTRUCTURE_THREAT_MODEL.md) · [`EDGE_TRANSPORT_SECURITY_AUDIT.md`](EDGE_TRANSPORT_SECURITY_AUDIT.md) · [`SANDBOX_THREAT_MODEL.md`](SANDBOX_THREAT_MODEL.md)

> ## Integrity rules for this document
>
> 1. **No invented vulnerabilities.** A *Finding* appears here only if it was **observed** in the repository at the baseline. Anything speculative is a **Risk / unverified assumption** (§5), not a finding.
> 2. **No invented Critical.** No Critical or High finding is recorded at the time of writing. That is a statement about *what has been observed so far*, not an assertion that none exist.
> 3. **Method is stated per entry.** "Static" = read from source; "Dynamic" = reproduced by running something. Entries marked *Static* have **not** been dynamically reproduced.
> 4. **Skipped ≠ passed.** Any scanner or check not run is listed as **Not run**.
> 5. **Residual risk is explicit** (§6). Closing a finding does not mean the surrounding area is secure.
> 6. Severity scale: **Critical** (remote compromise / mass data loss / money loss without special conditions) · **High** · **Medium** · **Low** · **Info** (hardening/doc/accuracy).

---

## 1. Scope

| Area | In scope for review | Notes |
|---|---|---|
| Web (`apps/web`) | Headers/CSP, rewrites, middleware, env exposure (`NEXT_PUBLIC_*`), UI honesty | Next.js 15 |
| API (`apps/api`) | Auth, sessions, CSRF/CORS, RBAC, input limits, error handling, admin | NestJS |
| Worker (`apps/worker`) | Privileges, outbox, retention, payments workers | Least-privilege DB role |
| Sandbox (`apps/sandbox-renderer`) | Signing, CSP, origin isolation | Separate origin in prod (`SANDBOX-DOMAIN` Unset) |
| Database (`packages/db`) | Roles/grants, append-only tables, migration guard, TLS | Local/CI only; hosted at `0000`–`0003` |
| Redis / realtime | Rate limit fail-closed, Socket.IO origin/ticket/revocation | Managed Redis not provisioned |
| Storage / media | Quarantine, sanitisation, signed URLs | R2 not provisioned |
| Moderation / age | Pipeline fail-closed, provider boundaries | Vendors Unset |
| Payments | Verification engines, ledger, custody guard | Live activation Unset (hard stop) |
| CI / supply chain | Dependency audit gate, Gitleaks, pinned actions | See §4 |

**Out of scope / cannot be assessed here:** hosted Supabase configuration, Vercel/Fly.io/Railway/Cloudflare/R2/Resend/Sentry/Better Stack account configuration, DNS, TLS at the edge, real provider behaviour, social-engineering, physical security, legal compliance.

## 2. Positive controls observed (Static)

These are observations from reading source; each is a control that *exists*, not proof it is sufficient.

| # | Control | Evidence (path) |
|---|---|---|
| C1 | CORS uses an explicit origin allowlist; empty list disables CORS; wildcard `*` rejected by config | `apps/api/src/bootstrap.ts` (`enableCors({ origin: list \| false, credentials: true })`), `packages/config/src/server.ts` (`corsOrigins.includes("*")` guard) |
| C2 | Socket.IO handshake validates `Origin` against the same allowlist | `apps/api/src/messaging/realtime.gateway.ts` |
| C3 | Express `x-powered-by` disabled; `trust proxy` set only from explicit hop count | `apps/api/src/bootstrap.ts` |
| C4 | Pre-parse auth body limit runs before default body parser | `apps/api/src/bootstrap.ts` (`bodyParser: false`) |
| C5 | Browser calls API same-origin via `/api/*` rewrite → cookies stay host-only | `apps/web/next.config.ts` (`rewrites`) |
| C6 | Host pages that embed untrusted content restrict `frame-src` to the sandbox origin and set `frame-ancestors 'none'` | `apps/web/next.config.ts` (`hostCspFrameLock`) — **on an allowlist of routes only; see SA-001** |
| C7 | Config refuses local providers, loopback storage and `PUBLIC_REGISTRATION_ENABLED=true` in staging/production | `packages/config/src/server.ts` + `server.test.ts` |
| C8 | Dependency-audit baseline contains **zero** exceptions | `security/dependency-audit-baseline.json` (`"exceptions": []`) |
| C9 | DB target guard knows the hosted project ref and refuses unsafe migration targets | `packages/db/src/db-guard.ts` |
| C10 | Audit tables are append-only for runtime roles (no `UPDATE`/`DELETE`) — **DB-enforced, not WORM** | PRR #14; migrations; `roles.integration.test.ts` |

## 3. Findings register

Fields: **ID · Severity · Component · Method · Description / repro · Impact · Root cause · Proposed fix · Regression test · Status · Residual risk**.

### SA-001 — Browser security headers are applied to a route allowlist, not globally

| Field | Detail |
|---|---|
| **Severity** | **Medium (hardening)** — *Static; not dynamically reproduced* (was Open at baseline; now Fixed (local), see Status) |
| **Component** | `apps/web/next.config.ts` (`headers()`); `apps/web/src/middleware.ts` (adds only an internal `x-ps-pathname` request header) |
| **Description / repro** | `headers()` returns a single rule whose `source` enumerates specific paths (auth, account, settings, MFA, admin, appeals, profile edit/studio, friends, favorites, layouts, `/u/*`, forum, messages, groups). Paths not in the list (for example `/feed`, `/notifications`, `/checkout`, `/payments`, `/pro`, `/progression`, `/achievements`, `/search`, `/blog`, `/bulletins`, `/leaderboards`) do not receive `X-Frame-Options`, `frame-ancestors`, `X-Content-Type-Options` or `Referrer-Policy` from this config. Repro: `curl -I <web>/checkout` against a locally built web app and compare with `/settings`. (Not executed for this document.) |
| **Impact** | Clickjacking and MIME-sniffing exposure on non-listed routes. Mutations remain protected by CSRF/Origin checks (`ALG-AUTH-004`), so exploitation is limited, but defence-in-depth is missing. Payments are not activated, so `/checkout` exposure is currently low-impact; it would matter at activation. |
| **Root cause** | Allowlist-style header rule rather than a global baseline. |
| **Proposed fix** | Add a global baseline rule (`/:path*`) for `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `frame-ancestors 'none'` (or `X-Frame-Options: DENY`) with route-specific overrides where framing is needed; keep `Cache-Control: no-store` for authenticated routes. Re-verify when hosted on Vercel because platform headers/CDN caching interact. |
| **Regression test** | Header-matrix test over the route inventory (Playwright or Next config unit test). |
| **Fix applied** | `apps/web/next.config.ts` `headers()` now returns a **global** `/:path*` rule applying `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, the host CSP (`frame-src <sandbox origin>; frame-ancestors 'none'; object-src 'none'; base-uri 'self'`) and a restrictive `Permissions-Policy` (`camera=(), microphone=(), geolocation=(), payment=(), usb=()`). A second rule adds `Cache-Control: no-store` to sensitive routes (login, register, invite, verify-email, forgot/reset-password, account, settings, mfa, staff-invite, checkout, admin, appeals, age-assurance). |
| **Status** | **Fixed (local)** — global headers in `security-headers.ts` / `next.config.ts`; unit matrix `apps/web/src/lib/security-headers.test.ts`. **Not** re-verified on Vercel (see EA-01). |
| **Residual risk** | Even with the global baseline, CSP for public pages (script/style sources) is not designed here; XSS defence on public pages relies on server-side sanitisation (`ALG-SBX-*`) rather than CSP. |

### SA-002 — `/invite` presented a placeholder with a stale phase label (now Fixed)

| Field | Detail |
|---|---|
| **Severity** | **Low** (UI honesty / functional gap) — *Static* |
| **Component** | `apps/web/src/app/invite/page.tsx` renders `FutureFeatureNotice` with `plannedPhase="Phase 9"`; nav item "Invite" is required by `REQ-NAV-001` |
| **Description** | The page states invitations are not open and cites a past phase. It is truthful that invitations are not open, but the phase label is stale and there is no controlled-invite flow. |
| **Impact** | User confusion; not a security flaw. Relevant to launch stages that need invite-only onboarding (`CONTROLLED_LAUNCH_PLAN.md`). |
| **Proposed fix** | Replace with the real controlled-invite UX when WS-P lands, or correct the label. Must not enable public registration. |
| **Fix applied** | `apps/web/src/app/invite/page.tsx` is now a **Launch Invitation** page: it states that registration is invite-only during controlled launch and that public registration stays disabled until the owner authorises it; it reads an optional `token` query parameter (32–128 chars) and links to `/register?invite=<token>`; it states invitations never bypass age assurance, email verification, anti-bot checks or Terms acceptance. Backed by hashed single-use invites (`launch-invites.service.ts`, migration `0027`, local/CI only). The page does **not** enable public registration. |
| **Status** | **Fixed (local)** — UI/flow implemented in source; end-to-end behaviour on hosted infrastructure is **unobserved** and no invite has been issued outside local/CI. |

### SA-003 — Email provider config could not express the Proposed default (`resend`) (now Fixed)

| Field | Detail |
|---|---|
| **Severity** | **Info** — *Static* |
| **Component** | `packages/config/src/server.ts` — `EMAIL_PROVIDER` enum is `unconfigured \| in_memory_test \| local_mailpit \| postmark` |
| **Description** | The Proposed preferred provider (`resend`) is not representable; staging/production can only be `unconfigured` or `postmark`. The fail-closed behaviour is correct; this is a readiness gap. |
| **Proposed fix** | Add `resend` with the same staging/production shape validation as `postmark`; remain inactive without secrets. Update `EMAIL-PROVIDER` register note (Proposed). |
| **Fix applied** | `resend` added to the `EMAIL_PROVIDER` enum in `packages/config/src/server.ts` with staging/production validation (requires a real sending domain and `RESEND_API_KEY`); `ResendEmailDeliveryProvider` added in `apps/api/src/auth/providers/email.provider.ts` (tests in `email.provider.test.ts`); Resend worker transport added in `apps/worker/src/outbox-dispatcher.ts`. Without a key the adapter refuses to send (inactive without owner-supplied credentials). |
| **Status** | **Fixed (local)** — contract-level behaviour only; no Resend account, domain, DNS or real send exists. `EMAIL-PROVIDER` remains **Proposed**, not Accepted. |

### SA-004 — Direct test gaps on three security-relevant helpers

| Field | Detail |
|---|---|
| **Severity** | **Info** — *Static (symbol search)* |
| **Component** | `packages/moderation/src/blogs/blog-html-sanitizer.ts` (`computeSimhash64`), `packages/moderation/src/blogs/quality-engine.ts` (`computeWeightedBlogQualityScore`), `apps/api/src/admin/phase12/ops-redaction.ts` (`redactLogValue`) |
| **Description** | No test file references these symbols directly. They may be covered indirectly. Not a vulnerability. |
| **Proposed fix** | Add direct unit tests (see `ALGORITHM_ASSURANCE_REPORT.md` G3). |
| **Status** | **Fixed (local)** — direct unit tests added: `blog-quality.test.ts` (`computeSimhash64`, `computeWeightedBlogQualityScore`), `ops-redaction.test.ts` (`redactLogValue`). |

### SA-005 — No external log sink, tamper-evident archive, metrics or paging (known, documented)

| Field | Detail |
|---|---|
| **Severity** | **Info** (previously recorded as PRR #14, #24, #36 blockers) |
| **Description** | Phase 12 central logs are redacted but **explicitly not tamper-proof**; audit tables are append-only at the DB-permission level only. There is no hash chain or WORM archive. A DB superuser or compromised migrator could alter history. |
| **Status** | **Known / Blocked on owner decision and vendor** — not newly discovered. Never describe current logs as immutable. |

### Findings summary

Counts are by **severity**; the **Status** column reflects the remediation state at this revision. "Fixed (local)" means fixed in source and not re-verified on hosted infrastructure.

| Severity | Count | IDs | Open | Fixed (local) |
|---|---|---|---|---|
| Critical | **0 observed** | — | 0 | 0 |
| High | **0 observed** | — | 0 | 0 |
| Medium | 1 | SA-001 | 0 | 1 (SA-001) |
| Low | 1 | SA-002 | 0 | 1 (SA-002) |
| Info | 3 | SA-003, SA-004, SA-005 | 1 (SA-005 Known/Blocked) | 2 (SA-003, SA-004) |
| **Total** | **5** | | **1** (SA-005 Known/Blocked) | **4** |

**Residual risks remain** and are not closed by these fixes: hosted Supabase migrations (`0004`–`0027`) are **not applied**; KMS-backed keys are **not provisioned**; audit/log archival is **not WORM** (SA-005); and all external vendors (Vercel, Fly.io, Supabase hosted config, Cloudflare/R2, Redis, Resend, Sentry, Better Stack, moderation and age vendors) are **unobserved and not configured**. See §5 and §6.

"0 observed" reflects the review performed to date and the Static method. It is **not** a claim that Critical/High issues do not exist. The three Fixed (local) entries above were changed only because a corresponding source change exists in the working tree; they have not been retested dynamically and must be re-confirmed by the full suite and `PHASE_13_ACCEPTANCE_REPORT.md`. This table must not be edited to improve appearances.

## 4. Scanners and checks — status

| Check | Where it runs | Status for this document |
|---|---|---|
| Dependency advisory gate (fail on unapproved high/critical, expired exceptions, scanner failure) | CI (`scripts/check-dependency-audit.mjs`, baseline `security/dependency-audit-baseline.json`) | **Not run for this document.** CI result recorded in `PHASE_13_ACCEPTANCE_REPORT.md`. Baseline lists 0 exceptions. |
| Secret scan (pinned Gitleaks, redacted output) | CI (`scripts/run-gitleaks.mjs`) | **Not run for this document.** |
| Container scan | `scripts/container-security-scan.mjs` | **Not run for this document.** Image scanning vs. a real registry is **X**. |
| SBOM generation | Planned (WS-B) | **Not yet produced.** Do not claim an SBOM exists until it is. |
| Static analysis beyond lint/typecheck (e.g. CodeQL/Semgrep) | — | **Not configured.** |
| Dynamic scanning / pen test (DAST) | — | **Not performed.** Recommended before public launch. |
| Independent code review (incl. payments/ledger/wallet/admin finance) | — | **Pending** (Phase 10 external validation gate #1). |

## 5. Risks and unverified assumptions (not findings)

| ID | Area | Assumption / risk | Why it is unverified | Mitigation / next step |
|---|---|---|---|---|
| R-01 | Vercel↔API topology | Same-origin `/api` rewrite keeps `__Host-` cookies host-only and CSRF valid when web is on Vercel and API on Fly.io | Not deployed; a Vercel→API rewrite is a proxy hop, so which client-IP/forwarded headers the API receives (and whether they can be spoofed) is **unknown until tested** | Define trusted-proxy semantics (`trustedProxyHops`, forwarded-header handling) before any hosted rehearsal; re-verify `ALG-AUTH-006` and rate-limit keying |
| R-02 | Preview deployments | Preview URLs are dynamic; adding them to `CORS` would weaken the allowlist | Policy only | Previews must use same-origin rewrite to a **non-production** API; never wildcard credentialed CORS |
| R-03 | Socket.IO on multiple Fly instances | WebSocket traffic requires sticky sessions or WebSocket-only transport and Redis adapter | Not exercised | Multi-instance regression (WS-J) |
| R-04 | Managed Redis | Lua scripting, TLS and AUTH behave like local Redis 7.4 | Provider unselected | Provider evaluation + contract test run against the chosen service in staging |
| R-05 | Egress IP trust | Fly/Vercel/Cloudflare header semantics differ | Hosting undecided | Document per-host header trust; fail closed if untrusted header present |
| R-06 | Supabase connection modes | Session pooler vs direct 5432 for `retro_migrator` | Hosted not touched | `SUPABASE_MIGRATION_RUNBOOK.md` |
| R-07 | Provider data handling | Moderation/age/email vendors' retention and sub-processors | No DPA reviewed | Owner/legal review; minimise payloads |
| R-08 | Payment adapters | Correct behaviour against real Stripe/PayPal/chain nodes | Zero live runs | External validation milestone; gate stays Unset |
| R-09 | Key management | MFA/outbox/message keys in env without KMS | KMS Unset | `MFA-KMS-PROVIDER`; rotation SOP |
| R-10 | Argon2id sizing | Parameters vs production CPU | No production load run | PRR #25 |
| R-11 | Supply chain | Transitive packages, build-time scripts, Vercel/Fly build environments | Not assessed | Lockfile frozen installs (CI does this); SBOM; pinned base images |
| R-12 | Admin surface exposure | `/admin/*` reachable on the public web host | Policy | Staff MFA, step-up, optional IP/Access allowlist at Cloudflare; owner decision |

## 6. Residual risk statement

Even if every Open item above is fixed:

- The platform has **not** been externally penetration tested or independently code-reviewed.
- Hosted behaviour (Supabase, Vercel, Fly.io, R2, Redis, Resend, Cloudflare) is **unobserved**.
- Immutable audit archival, KMS-backed keys, live moderation/age/anti-bot providers and legal reporting SOPs are **not in place** (PRR #12–#16).
- Payments remain **Externally unverified** and **disabled fail-closed**.
- Local CI passing proves regression stability on disposable infrastructure only.

## 7. Authorisation-regression coverage

`docs/PHASE_12_AUTHZ_REGRESSION_INDEX.md` is the index of authz regression tests. Phase 13 extends it for any new surfaces (invite issuance/redemption, age-assurance callbacks, Resend webhooks, any new admin views). Until those exist and are listed, they are **not covered**.

## 8. Retest and closure procedure

1. For each Open finding: implement fix → add regression test → record commit → set Status `Fixed (local)`. Never `Closed` without a test.
2. Re-run dependency gate, secret scan, container scan, full suite; record results in `PHASE_13_ACCEPTANCE_REPORT.md`.
3. Add newly observed issues with real reproduction; do not backfill severity to match a narrative.
4. Provide this register to the independent reviewer when one is engaged (Phase 10 gate #1 and any pre-public review).
