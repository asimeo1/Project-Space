# Security Architecture

## Design stance

This is a **TypeScript/Node.js** application. Presentation HTML/CSS are not a substitute for security controls. All authorization, enforcement, moderation, and session logic run on the server.

## Threat model (summary)

| Threat | Mitigations |
|---|---|
| XSS via profile HTML/CSS | Allowlist parsers, no JS, sandbox origin, CSP |
| Session theft | HttpOnly Secure cookies, rotation, fixation protection |
| CSRF | SameSite + CSRF tokens for state-changing cookie auth |
| SQLi | Parameterized queries (Drizzle) |
| SSRF | Block outbound from user URLs; allowlisted link destinations |
| IDOR / broken access | Explicit authz per resource; tests |
| Privilege escalation | Server RBAC; never trust client role claims |
| Upload attacks | Type sniff, re-encode, SVG sanitise, quarantine |
| Credential stuffing | Rate limits, lockouts, breach hygiene |
| Webhook forgery | Stripe signature verification + idempotency |
| Prompt injection | UGC untrusted; AI output advisory only |
| Ban evasion | Multi-signal risk; no IP-only household bans |
| DDoS | Cloudflare WAF/CDN, origin shield, limits |
| Staff abuse | MFA, least privilege, audited access |

## Authentication

- Argon2id password hashing (PHC in `credentials` only; Phase 1C endpoints)
- Email verification / recovery: hashed single-use `account_tokens` (schema in 1B)
- Optional user TOTP; **mandatory staff MFA** (schema foundations in 1B; KMS required before enablement)
- Opaque server sessions — **no** browser refresh tokens in Phase 1; token **hashes** only in DB
- Device/session inventory + revoke
- Immediate revocation on suspend/terminate / password change (service in 1C)
- Passwords never logged, emailed, exported, or shown in admin

## Audit vs security events

- `security_events`: account/auth security stream  
- `audit_logs`: privileged administrative actions  
- Validated write interfaces (`recordAuditLog`, `recordSecurityEvent`, `enqueueOutboxEvent` in `packages/db/src/events.ts`) enforce dot-namespaced categories/event types, payload byte caps (`16 KB` audit/security, `64 KB` outbox), strict format bounds on `requestId`, `sourceContext`, `ip`, `countryApprox`, and `idempotencyKey` (mirrored by PostgreSQL CHECK constraints in `0002`), and preliminary recursive rejection of obvious secret key fragments and credential-shaped strings
- **Explicit event-contract limitations (`REV1-05`):** Generic key-fragment and regex pattern checks are a **preliminary defensive layer only** — they are **not** comprehensive secret detection. Future authentication, recovery, and MFA events (Phase 1C+) **must** use explicit allowlisted, event-specific typed schemas; privileged event writers must **never** accept arbitrary user-controlled metadata; and direct database `INSERT`s are **not** equivalent to validated application event writers
- PostgreSQL runtime role separation (`retro_api_runtime` append-only `INSERT`/`SELECT` on `audit_logs` and `security_events`, no `UPDATE`/`DELETE`, no DDL; `retro_worker_runtime` column-level least privilege with zero access to `sessions.token_hash`, `users` PII, `credentials`, `mfa_*`, or `audit_logs`; `retro_ops_readonly` non-PII operational metadata only with zero access to `audit_logs`, `security_events`, `users`, or `outbox_events.payload`; verified in `roles.integration.test.ts`)  
- Ordinary Postgres rows are **not** claimed tamper-proof; future WORM/hash-chain design remains planned  
- Dependency advisories are enforced via `scripts/check-dependency-audit.mjs` + `security/dependency-audit-baseline.json` using dual `pnpm audit --json --prod` and full `pnpm audit --json` checks (strict response/calendar/duplicate/severity/scope enforcement; fail-closed on unapproved high/critical, `high -> critical` escalations, `dev` exceptions affecting `prod`, expired exceptions, or scanner errors; tracked in `DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`)  
- Dedicated secret scanning via pinned SHA-256-verified **Gitleaks v8.28.0** (`scripts/run-gitleaks.mjs`, `--redact`, full Git history + working tree; zero regex fallback) and commit-SHA-pinned GitHub Actions in `.github/workflows/ci.yml`

## Authorization

- NestJS guards: Auth → Enforcement → Permission
- Community roles ≠ platform admin
- Entitlements (Pro Supporter) never bypass safety
- Admin routes `/v1/admin/*` extra audit + stricter authn

## Enforcement

Central account status checked on every relevant API and socket write. Redis pub/sub pushes restriction events to connected clients; server remains authoritative.

## UGC isolation

- `parse5` + `csstree` allowlists (not regex-only, not AI-only)
- Sandbox renderer origin
- Strict CSP; no privileged cookie jar
- Resource budgets against CSS DoS
- Protected chrome outside sandbox

## Logging & privacy

Log security events with trusted-proxy IPs only. Do not log passwords, raw tokens, card data, or unnecessary message bodies. Evidence access separately audited.

## Rate limiting

Distributed Redis limits by account, session, network, endpoint, action, trust score. Burst + sustained. Covers auth, social writes, reports, uploads, search, admin.

## Secrets

Environment / secret manager only. Never in frontend. Rotate-capable.

## Dependency & SDLC

- Lockfiles, Dependabot/renovate, SAST, secret scanning
- Security tests in CI (see Testing Strategy)
- Least-privilege cloud IAM

## Incident response

Runbooks for account compromise, UGC escape, data breach, CSAM, DDoS. Backup restore tested before launch.

## Authentication model pointer (P0-02)

Canonical session design: **opaque server-managed sessions** — see [`AUTHENTICATION_ARCHITECTURE.md`](AUTHENTICATION_ARCHITECTURE.md).  
Browser clients do not use JWT access/refresh pairs in Phase 1.

## Sandbox pointer (P0-06)

See Profile Customisation sandbox trust boundary (`SANDBOX_THREAT_MODEL.md`) and Community Layouts revocation & impersonation controls (`COMMUNITY_LAYOUTS_SPECIFICATION.md`). Prefer separate registrable domain; no auth cookies; iframe `sandbox=""` + fail-closed CSP; versioned HMAC key ring (`v1:<keyId>:<ts>:GET:<hash>`); credential-free content delivery; Step-Up MFA atomic revocation (`SecurityRevocationService`) invalidating sandbox bundles and enforcing automatic Standard Profile fallback.

## Local vs production config (P0-03)

`docker-compose.yml` binds datastores to `127.0.0.1` with local-only credentials.  
Production config validation **must reject** `local_dev_only_*` secrets and public DB/Redis exposure.

## Phase 12 infrastructure hardening pointers

- **Staging is production-like:** `loadServerConfig()` applies the same fail-closed checks to `staging` and `production` — dev credentials, loopback/S3Mock/Mailpit endpoints, synthetic finance markers and local-settlement flags, `PUBLIC_REGISTRATION_ENABLED=true`, insecure cookies/origins/CORS, non-`verify-full` DB TLS, and privileged DB roles are rejected without echoing secret values. See [`PRODUCTION_ENVIRONMENT_MODEL.md`](PRODUCTION_ENVIRONMENT_MODEL.md).
- **Secrets:** class inventory, rotation targets (proposed), and the rule that crypto private keys/seed phrases are never stored — [`SECRETS_INVENTORY.md`](SECRETS_INVENTORY.md).
- **Infra threats:** account takeover, deploy/CI compromise, backup theft, environment confusion, with existing controls and residual risks — [`INFRASTRUCTURE_THREAT_MODEL.md`](INFRASTRUCTURE_THREAT_MODEL.md). Hosting, KMS/secret-store vendor, and backup design remain undecided; nothing here implies production readiness.

## Phase 6 Social Content, Blog Sanitization & Visibility Boundaries

- **Rich-Text HTML Sanitization (`sanitizeBlogHtml`):** Uses `parse5` allowlist (`BLOG-EDITOR-HTML-POLICY`) stripping `<script>`, `<iframe>`, `<svg>`, `<form>`, `<style>`, `on*`, and inline `style=`; every `<a href>` passes `evaluateLinkPolicy()`; every `<img src>` is restricted to author-owned approved first-party `/v1/media/:id/file` URLs. TipTap v3 exposes zero raw HTML editing mode.
- **Centralized Fail-Closed Visibility (`ContentVisibilityPolicyService`):** Shared across Feed, Posts, Comments, Blogs, Bulletins, Hashtags, Search, Saved, Notifications, and parent-inherited Media (`createUnifiedMediaAccessEvaluator`). Uniform `404` on unauthorized direct URLs prevents existence leakage.
- **Minor Protection (`MINOR-CONTENT-VISIBILITY`):** Minors (`minor_16_17`) and unknown-age accounts default to `friends_only`, are excluded from public discovery/search/hashtags, and cannot receive unsolicited comments or subscriptions from non-friend adult accounts.
- **Enforcement Bypass Prevention:** `ScheduledPublicationWorker` and `ModerationJobProcessor` re-check `AccountEnforcementService` and `users.account_status` inside transactions before publishing scheduled or queued items (`schedule_blocked_enforcement`).
- **Notification & Reading Privacy:** `app.notifications.safe_summary` never stores content body text and revalidates live visibility/blocks on read; `app.blog_reading_aggregates` stores coarse completion buckets only with zero per-user reading history.
- **Worker Least-Privilege Boundary:** `retro_worker_runtime` has zero SQL privileges on private `app.post_drafts` and `app.blog_drafts`.

## Phase 9 Progression, Anti-Farming & Host-Controlled Anti-Forgery Boundaries

- **Server-Authoritative Append-Only Ledger:** Zero client XP award endpoints exist. `retro_api_runtime` has `INSERT, SELECT` ONLY on `app.xp_ledger` and `app.progression_admin_actions`.
- **Private Messaging & Safety Isolation:** `FORBIDDEN_PROGRESSION_SOURCES` excludes private messages and moderation reports from XP/achievements; `retro_worker_runtime` retains explicit `REVOKE ALL` on `app.message_bodies` and `app.message_drafts`.
- **Profile Sandbox Anti-Forgery:** `/u/[username]` renders the member's rank emblem, level, XP bar, and featured achievement showcase in the host Next.js shell strictly outside `public-custom-layout-iframe` (`sandbox=""`).
- **Minor & Block Safety on Leaderboards:** Minors and unverified accounts are blocked from leaderboard opt-in (`403`); both snapshot generation and live query-time reads enforce `age_band = 'adult'`, `leaderboard_opt_in = true`, `progression_visibility = 'public'`, and bidirectional `user_blocks` exclusion. See [`PROGRESSION_THREAT_MODEL.md`](PROGRESSION_THREAT_MODEL.md).
