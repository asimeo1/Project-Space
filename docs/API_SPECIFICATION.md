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

## Phase 1 — Identity

- `POST /v1/auth/register`
- `POST /v1/auth/login`
- `POST /v1/auth/logout`
- `POST /v1/auth/verify-email`
- `POST /v1/auth/password/forgot`
- `POST /v1/auth/password/reset`
- `GET /v1/auth/sessions`
- `DELETE /v1/auth/sessions/:id`
- `POST /v1/auth/mfa/setup` / `verify` / recovery redeem (staff mandatory)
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
- Blogs, bulletins
- Forum categories/topics/replies
- Conversations/messages + Socket.IO events
- Communities CRUD, memberships, invitations

## Phase 9–10 — Progression & billing

- `GET /me/progression`
- `GET /leaderboards/general`
- `GET /leaderboards/supporters`
- Stripe checkout + `POST /webhooks/stripe` (raw body verify)

## Realtime events (Socket.IO)

`message:created`, `message:removed`, `notification:badge`, `account:restriction`, `session:revoked`, `typing` (optional)

Authorize join per room; never subscribe to another user’s private channel without permission.

## Media

- `POST /media/uploads` → signed URL to quarantine
- Public GET only for approved object IDs

## Expansion rule

Each phase merges OpenAPI fragments and contract tests before marking the phase complete.
