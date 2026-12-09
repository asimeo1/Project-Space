# API Specification (Outline)

Base path: `/v1`. JSON. OpenAPI generated from NestJS decorators; this doc tracks intent and expands per phase.

## Cross-cutting

| Concern | Behaviour |
|---|---|
| Auth | Opaque server session cookie (+ CSRF for cookie writes). See `AUTHENTICATION_ARCHITECTURE.md`. No browser refresh-token endpoints in Phase 1. |
| Errors | Problem+JSON style `{ code, message, details? }` |
| Idempotency | `Idempotency-Key` on critical writes |
| Rate limits | `429` + `Retry-After` (Phase 1: auth endpoints mandatory) |
| Enforcement | Effective restrictions → structured deny codes |
| Pagination | Cursor or page/limit; never unbounded lists |
| Admin | `/v1/admin/*` + granular permission keys + audit; no public admin register |

## Phase 1 — Identity (Stage 1C.2 Implemented; Stage 1C.3 Gated)

All `/v1/auth/*` endpoints enforce: pre-parse `16 KiB` JSON body size cap (`413 PAYLOAD_TOO_LARGE`), strict `.strict()` Zod request validation, `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, Problem+JSON errors `{ code, message, requestId, retryAfterSeconds?, details? }` (zero stack traces), Redis rate limiting (`429` + `Retry-After`; fail-closed `503` on outage), Argon2id overload protection (`503`), and same-origin + session-bound HMAC CSRF verification on cookie-authenticated writes.

### Implemented in Stage 1C.2

- `POST /v1/auth/register` — `201 Created` (`{ registered, accountStatus: "pending_verification", emailVerificationRequired: true, verificationEmailSent: false, message, account }`). Gated fail-closed (`403 REGISTRATION_DISABLED`) unless isolated `APP_ENV=local` + `PUBLIC_REGISTRATION_ENABLED=true`. No session cookie issued; never grants adult capabilities from DOB alone.
- `POST /v1/auth/login` — `200 OK` (`AuthSessionResponse & { redirectTo }`) + `Set-Cookie` host-only opaque session. Supports canonical username or email identifier; generic `401 INVALID_CREDENTIALS`; enforces `failed_password` limits (identifier & account); `FOR UPDATE` race protection; CAS password rehash; session fixation rotation; fail-closed MFA/staff block (`403 MFA_REQUIRED_UNAVAILABLE`).
- `GET /v1/auth/session` — `200 OK` (`{ authenticated, publicRegistrationEnabled, csrfToken, sessionScope, account }`). Authoritative PostgreSQL + live eligibility check (0ms staleness); clears stale/smuggled cookie; secure mechanism to obtain session-bound `X-CSRF-Token`.
- `POST /v1/auth/logout` — `200 OK` (`{ loggedOut: true }`) + `Set-Cookie` clear. Requires same-origin always plus valid `X-CSRF-Token` when an active unrevoked session cookie is present; safely clears cookie even when supplied session is expired or invalid.
- `POST /v1/auth/logout-all` — `200 OK` (`{ revokedCount }`) + `Set-Cookie` clear. Authenticated + same-origin + session-bound `X-CSRF-Token`; atomically revokes all active sessions for the account.
- `GET /v1/auth/sessions` — `200 OK` (`{ sessions: ActiveSessionView[] }`). Authenticated; returns ONLY owned active unexpired sessions (`id`, `isCurrent`, `scope`, `deviceSummary`, `countryApprox`, `createdAt`, `lastSeenAt`, `idleExpiresAt`) — never digests, raw IPs, or other users' sessions.
- `DELETE /v1/auth/sessions/:sessionId` — `200 OK` (`{ revoked: true, sessionId }`). Authenticated + same-origin + session-bound `X-CSRF-Token` + UUID param check; enforces ownership (`404 SESSION_NOT_FOUND` on cross-account or missing session); clears cookie if revoking current session.

### Planned for Stage 1C.3 & Phase 1D (Currently `404` — Not Implemented)

- `POST /v1/auth/email/verify` (Stage 1C.3 — POST-only confirmation defeating link scanners)
- `POST /v1/auth/email/resend` (Stage 1C.3 — rate-limited generic resend)
- `POST /v1/auth/password/forgot` (Stage 1C.3 — rate-limited generic recovery request)
- `POST /v1/auth/password/reset` (Stage 1C.3 — POST-only atomic consume, password replace, all-session revoke, no auto-login)
- `POST /v1/auth/password/change` (Stage 1C.3 — step-up recent auth + current password, rotate current & revoke other sessions)
- `POST /v1/auth/email/change` (Stage 1C.3 — step-up + current password, create pending non-primary email, notify both addresses)
- `POST /v1/auth/email/change/confirm` (Stage 1C.3 — POST-only atomic consume, swap primary verified email)
- `POST /v1/auth/mfa/setup` / `verify` / recovery redeem (Phase 1D — staff mandatory)
- Owner bootstrap: **CLI only** — not an HTTP public endpoint

## Phase 2 — Safety

- `POST /reports`
- `GET /me/punishments`
- `POST /appeals`
- Admin: reports queue, punishments, filters CRUD/import/test, cases

## Phase 3 — Profiles & friends

- `GET /users/:username`
- `PATCH /me/profile`
- `GET|PATCH /me/privacy`
- `POST /friends/requests` / accept / reject / cancel
- `DELETE /friends/:userId`
- `POST /blocks` / `DELETE /blocks/:userId`
- `POST /favorites`

## Phase 4 — Profile studio

- `GET|PUT /me/profile-document`
- `POST /me/profile-document/publish`
- `GET /me/profile-document/versions`
- `POST /me/profile-document/restore`

## Phase 5 — Layouts & assets

- `GET /assets` / favorite / apply metadata
- `GET /layouts` / `POST /layouts` / submit / apply / report
- Admin layout review endpoints

## Phase 6–8 — Social / forums / messaging / communities

- Feed CRUD, comments, reactions, hashtags, search
- **Blogs (Phase 6 — planned, not implemented in 1B; see `BLOGS_SPECIFICATION.md`):**
  - Discovery: `GET /v1/blogs/top?timeframe=today|week|month|all`, `GET /v1/blogs/recent`, `GET /v1/blogs/for-you`, `GET /v1/blogs/rising`, `GET /v1/blogs/subscriptions`, `GET /v1/blogs/friends`, `GET /v1/blogs/saved`, `GET /v1/blogs/official`, `GET /v1/blogs/categories`
  - Authoring & drafts: `GET|POST /v1/blogs/drafts`, `PATCH|DELETE /v1/blogs/drafts/:id`, `POST /v1/blogs/:id/publish`, `GET /v1/blogs/:id/revisions`, `GET /v1/me/blogs`
  - Entry & interactions: `GET|PATCH|DELETE /v1/blogs/:id`, `POST|DELETE /v1/blogs/:id/kudos`, `GET|POST /v1/blogs/:id/comments`, `POST|DELETE /v1/blogs/authors/:userId/subscribe`, `POST|DELETE /v1/blogs/:id/save`, `POST /v1/blogs/:id/report`, `PATCH /v1/me/blog-preferences` (recommendation controls)
- Bulletins
- Forum categories/topics/replies
- Conversations/messages + Socket.IO events
- Communities CRUD, memberships, invitations

## Phase 9–10 — Progression & billing

- `GET /me/progression` (includes eligible blog XP & achievements in Phase 9)
- `GET /leaderboards/general`
- `GET /leaderboards/supporters`
- Stripe checkout + `POST /webhooks/stripe` (raw body verify)

## Phase 11 — Admin expansion (Blogs department outline)

- `/v1/admin/blogs/overview`, `/v1/admin/blogs`, `/v1/admin/blogs/pending`, `/v1/admin/blogs/quality-review`, `/v1/admin/blogs/spam`, `/v1/admin/blogs/reports`, `/v1/admin/blogs/categories`, `/v1/admin/blogs/ranking-config`, `/v1/admin/blogs/ai-quality-config`, `/v1/admin/blogs/engagement-fraud`, `/v1/admin/blogs/featured`, `/v1/admin/blogs/analytics`, `/v1/admin/blogs/audit-logs` (all gated by granular `blogs.*` RBAC and audited)

## Realtime events (Socket.IO)

`message:created`, `message:removed`, `notification:badge`, `account:restriction`, `session:revoked`, `typing` (optional)

Authorize join per room; never subscribe to another user’s private channel without permission.

## Media

- `POST /media/uploads` → signed URL to quarantine
- Public GET only for approved object IDs

## Expansion rule

Each phase merges OpenAPI fragments and contract tests before marking the phase complete.
