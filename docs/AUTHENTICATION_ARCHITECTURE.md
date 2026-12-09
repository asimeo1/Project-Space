# Authentication Architecture

**Status:** Accepted design (Phase 1B implements identity/session/token **schemas**; Phase 1C implements auth **services/endpoints**).  
**Related:** `SECURITY_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `DATABASE_OPERATIONS.md`, `API_SPECIFICATION.md`, `CHILD_SAFETY.md`

## 1. Selected model

**Opaque, server-managed sessions** for the browser-based platform.

| Choice | Decision |
|---|---|
| Session style | Opaque random session **token** in HttpOnly cookie; DB stores **hash only** |
| Refresh tokens | **Not used** for browser clients in Phase 1 |
| JWT access tokens | **Not used** for browser session auth |
| Cookie scope | **Host-only** (no `Domain` attribute). Prefer `__Host-` prefix in secure contexts |
| API exposure | Prefer **same-origin** browser access via reverse proxy / Next.js rewrite to NestJS |

## 2. Request flow (preferred)

```mermaid
flowchart LR
  browser[Browser] --> cf[Cloudflare]
  cf --> web["Next.js_same_origin"]
  web -->|"/api/* rewrite or gateway"| api[NestJS]
  api --> pg[(Postgres_sessions)]
```

**Preferred production shape**

1. Browser talks only to the authenticated app origin (e.g. `https://www.example.com`).
2. NestJS is reached via same-origin `/api` (Next.js rewrite, sidecar proxy, or edge route) — **not** a sibling subdomain sharing `Cookie Domain=.example.com`.
3. Session cookie is **host-only**: `Secure`, `HttpOnly`, `Path=/`, **no Domain**, `SameSite=Lax` (Strict for admin where feasible).
4. In HTTPS production, use cookie name prefix `__Host-session` (requires Secure + Path=/ + no Domain).
5. Sandbox uses a **different registrable domain** and never receives auth cookies.
6. Cloudflare terminates TLS; NestJS trusts forwarded client IP **only** when trusted-proxy config is valid.

**Cross-origin API is not the default.** If ever selected, it requires an explicit Decision Register entry covering CORS allowlist (never `*` with credentials), CSRF, credentialed fetch, and origin restrictions.

### Local development hostnames

Different ports on `localhost` are **not** sufficient cookie isolation (cookies are not port-scoped).

Use distinct hostnames via `/etc/hosts` (documented in README):

| Host | Role |
|---|---|
| `app.project-space.local` | Authenticated Next.js + same-origin `/api` |
| `sandbox.project-space.local` | Sandbox renderer (no auth cookies) |
| `127.0.0.1` | Docker Postgres/Redis/MinIO only |

## 3. Password security

- Argon2id with reviewed parameters.
- Never store plaintext/reversible passwords.
- Never log, email, export, or display passwords or hashes in admin UI.

## 4. Session token storage (mandatory)

| Property | Spec |
|---|---|
| Token entropy | Cryptographically secure random, **≥ 256 bits** |
| Cookie value | Raw token (only transport to browser) |
| Database | Store **only** canonical 64-character lowercase hex SHA-256 `token_hash` (`^[0-9a-f]{64}$`, enforced by DB CHECK across `sessions`, `device_sessions`, `account_tokens`, `mfa_recovery_codes`, `staff_invites`). Hashing is **mandatory**, never optional |
| Expiry ordering | DB CHECK enforces `idle_expires_at > created_at`, `absolute_expires_at >= idle_expires_at`, `last_seen_at >= created_at`, and `revoked_reason` requires `revoked_at` |
| Internal ID | Separate `sessions.id` UUID — **not** the authentication credential |
| Logs/admin | Never expose raw tokens |
| Rotation | New token after authentication and privilege elevation (MFA, staff step-up) |
| Revocation | Immediate on logout, password change/reset, suspend/terminate, admin revoke |

**Password change / reset:** revoke **all** sessions for that user immediately.

## 5. CSRF

Required for cookie-authenticated state-changing requests. Synchronizer or double-submit token. Safe methods exempt. CORS never `*` with credentials.

## 6. Email verification & password reset tokens

Store canonical 64-char hex SHA-256 **hashes only**; single-use atomic consumption (`consumeAccountToken`); short TTL (`expires_at > created_at`); mutual exclusion of `consumed_at` and `revoked_at`; never log raw tokens.

**Email identity binding (P1B-06):** `email_verification` tokens require immutable `target_email_id` + `target_email_normalized` (DB CHECK enforced and matched on consumption) so a token issued for one email address can never accidentally verify a replacement address. `user_emails` enforces at most one primary email per user via partial unique index (`WHERE is_primary = true`).

## 7. MFA

Optional user TOTP; **mandatory staff MFA**; hashed recovery codes; encrypted secrets at rest; step-up for consequential admin actions.

## 8. Account enumeration & abuse (timing)

Phase **1A** prepares rate-limit / security-log **configuration and infrastructure**.  
Phase **1C** applies limits, abuse protections, and security logging **when auth endpoints are introduced** — no unprotected auth endpoints.  
Phase **1E** expands and validates (not first introduction).

## 9. Owner bootstrap

No public admin/owner registration. CLI/env bootstrap only; audited.

## 10. Restricted appeals authentication

Suspended/terminated users get restricted surface only; capabilities from effective restrictions.

## 11. Age eligibility

See `CHILD_SAFETY.md`. Distinguish self-declared DOB, calculated band, verified assurance, effective restrictions.  
Unverified adult claims do **not** automatically bypass all child-safety protections.  
**Public registration remains disabled** until age-assurance policy, legal requirements, and protective defaults are approved. Local/restricted testing may use synthetic accounts.

## 12. Legal consent

Store policy version acceptances at registration (when public registration is enabled).

## 13. Phase ownership

| Concern | Milestone |
|---|---|
| Config schemas, rate-limit keys, logging redaction, proxy foundation | **1A** |
| Identity / credentials / sessions / tokens / MFA / age / RBAC / audit / outbox schemas | **1B** |
| Register/login/sessions/CSRF/MFA implementation | **1C** (with rate limits from day one) |
| RBAC / staff | **1D** |
| Age gates expansion / validation | **1E** |
| Admin shell / audit | **1F** |
