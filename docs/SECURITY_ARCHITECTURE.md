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
- Validated write interfaces (`recordAuditLog`, `recordSecurityEvent`, `enqueueOutboxEvent` in `packages/db/src/events.ts`) enforce dot-namespaced categories/event types, payload byte caps (`16 KB` audit/security, `64 KB` outbox), and recursive rejection of secret keys (`password`, `rawToken`, `mfaSecret`, `recoveryCode`, `cookie`, `authorization`, `dateOfBirth`) and secret-shaped values (JWTs, PEM blocks, Argon2id strings, credentialed URLs)  
- PostgreSQL runtime role separation (`retro_api_runtime` append-only `INSERT`/`SELECT` on `audit_logs` and `security_events`, no `UPDATE`/`DELETE`, no DDL; `retro_worker_runtime` zero access to `credentials`/`mfa_*`/`audit_logs`; verified in `roles.integration.test.ts`)  
- Ordinary Postgres rows are **not** claimed tamper-proof; future WORM/hash-chain design remains planned  
- Dependency advisories are enforced via `scripts/check-dependency-audit.mjs` + `security/dependency-audit-baseline.json` (fail-closed on unapproved high/critical or expired exceptions; tracked in `DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`)  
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

See Profile Customisation sandbox trust boundary. Prefer separate registrable domain; no auth cookies; iframe sandbox + CSP; credential-free content delivery.

## Local vs production config (P0-03)

`docker-compose.yml` binds datastores to `127.0.0.1` with local-only credentials.  
Production config validation **must reject** `local_dev_only_*` secrets and public DB/Redis exposure.
