# Authentication Architecture

**Status:** Accepted for Phase 1 design (opaque server-managed sessions).  
**Related:** `SECURITY_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `CHILD_SAFETY.md`

## 1. Selected model

**Opaque, server-managed sessions** for the browser-based platform.

| Choice | Decision |
|---|---|
| Session style | Opaque random session ID in HttpOnly cookie; server stores session row |
| Refresh tokens | **Not used** for browser clients in Phase 1 |
| JWT access tokens | **Not used** for browser session auth |
| Why | Simpler revocation, clearer CSRF model, matches recommended audit approach |

If a future native/mobile client needs token auth, document a separate client credential flow — do not overload the browser cookie session model without a Decision Register entry.

## 2. Trust boundary

```mermaid
flowchart LR
  browser[Browser] --> cf[Cloudflare]
  cf --> web[Next.js_web]
  cf --> api[NestJS_api]
  web -->|"same-site cookie on API host or BFF"| api
  api --> pg[(Postgres_sessions)]
```

**Phase 1 approach**

- Authentication cookies are issued by the **API origin** (NestJS) on login/register/verify.
- Next.js calls the API with `credentials: include` (same-site or configured cross-subdomain).
- Prefer `app.example.com` (web) + `api.example.com` with shared parent `Cookie Domain=.example.com` **only** when TLS and SameSite policies are correct.
- Local: `localhost` API on a dedicated port; document CORS allowlist.
- Cloudflare terminates TLS; NestJS trusts `X-Forwarded-For` / `CF-Connecting-IP` **only** when `TRUSTED_PROXY` is configured.
- Sandbox origin **never** receives auth cookies (different registrable domain in production).

## 3. Password security

- Argon2id with parameters documented in config (memory/time/parallelism reviewed before prod).
- Unique per-password salt (library default).
- Never store plaintext/reversible passwords.
- Never log, email, export, or display passwords or password hashes in admin UI.
- Admin may see `password_changed_at` only.

## 4. Session lifecycle

| Property | Spec |
|---|---|
| Session ID | Cryptographically secure random (≥256 bits entropy), only hash stored at rest optional absolute ID in cookie |
| Storage | `sessions` table: `id`, `user_id`, `token_hash`, `created_at`, `expires_at`, `last_seen_at`, `revoked_at`, `ip`, `user_agent`, `absolute_expires_at` |
| Cookie | `HttpOnly`; `Secure` in staging/prod; `SameSite=Lax` (Strict for admin if feasible) |
| Absolute TTL | Configurable (proposed default 14 days) — Decision Register if changed |
| Idle TTL | Configurable (proposed default 7 days inactivity) |
| Rotation | Rotate session ID on login and on privilege elevation (MFA complete, staff step-up) |
| Revocation | Explicit logout; password change/reset; suspend/terminate; admin revoke; per-device revoke |
| Fixation | New session ID after authentication; bind to user after login only |

**Password change / reset:** revoke **all** sessions for that user immediately.

**Account restriction:** suspend/terminate → revoke all sessions + emit realtime `session:revoked`.

## 5. CSRF

- Cookie session ⇒ CSRF protection required for state-changing requests.
- Double-submit or synchronizer token pattern via `X-CSRF-Token` for `POST/PUT/PATCH/DELETE`.
- Safe methods exempt; CORS never `*` with credentials.

## 6. Email verification & password reset tokens

| Token | Storage | Rules |
|---|---|---|
| Email verification | `email_verification_tokens` — store **hash only** | Single-use; short TTL (e.g. 24h); invalidate prior unused |
| Password reset | `password_reset_tokens` — store **hash only** | Single-use; short TTL (e.g. 1h); invalidate prior unused; revoke sessions on success |

Raw tokens appear only in email links — never in logs/admin.

## 7. MFA

| Audience | Requirement |
|---|---|
| Regular users | Optional TOTP |
| All staff roles | **Mandatory** TOTP before admin routes |
| Recovery | Hashed single-use recovery codes (`mfa_recovery_codes`); regenerate invalidates old |

MFA secrets encrypted at rest. Never exposed via API/admin.

**Step-up auth:** re-verify MFA (or recent auth window) for consequential admin actions (terminate, evidence export, role assign, filter activate, billing).

## 8. Account enumeration protection

- Login, register, and reset endpoints return generic messages where feasible.
- Constant-time password compare.
- Identical response timing budgets as practical.
- Do not reveal whether email/username exists on reset.

## 9. Login abuse protection (Phase 1)

- Per-IP and per-account rate limits on register/login/reset/verify.
- Progressive delays / temporary lockout after repeated failures (`credentials.failed_login_count`, `locked_until`).
- Security events logged with trusted-proxy IP.

## 10. Owner bootstrap

- **No public admin/owner registration endpoint.**
- Bootstrap via one-time CLI/env bootstrap script in controlled environment, or invite created by existing Owner.
- First owner created offline; subsequent staff via `staff_invites` only.
- Bootstrap secret single-use and audited.

## 11. Restricted appeals authentication

- Suspended/terminated users authenticate to a **restricted** surface only (punishment notice + appeals).
- Same session system with capability flags derived from effective restrictions (see punishment architecture).
- Cannot access normal social APIs.

## 12. Age eligibility (identity)

At registration:

1. Persist self-declared `date_of_birth`.
2. Server calculates age; reject under 16.
3. Persist `age_band` and `age_assurance_status` (`self_declared` initially).
4. Apply minor protective defaults when band is `minor_16_17`.

See `CHILD_SAFETY.md` for transitions and misrepresentation.

## 13. Legal consent

- Store `legal_consent_records`: user, policy type, version, accepted_at, IP/session ref.
- Registration requires current Terms, Community Standards, Privacy versions.

## 14. Phase 1 API surface (auth)

Aligned with opaque sessions (no refresh endpoints):

- `POST /v1/auth/register`
- `POST /v1/auth/login`
- `POST /v1/auth/logout`
- `POST /v1/auth/verify-email`
- `POST /v1/auth/password/forgot`
- `POST /v1/auth/password/reset`
- `GET /v1/auth/sessions`
- `DELETE /v1/auth/sessions/:id`
- `POST /v1/auth/mfa/setup` / `verify` / `recovery/redeem`
- Bootstrap: CLI only — not HTTP public

## 15. Acceptance criteria (auth)

See `PHASE_1_IMPLEMENTATION_PLAN.md` milestones 1C–1E and `TESTING_STRATEGY.md` additions for token reuse, CSRF, enumeration, under-16 rejection, staff MFA, owner bootstrap.
