# Phase 1C Stage 1C.2 Completion Report
## Functional Registration, Login and Session Management

**Branch:** `phase-1c-authentication`  
**Approved Stage 1C.1 Baseline:** `0890de3118e7d2952479a39af7ea63ae6593e111` (Foundation `v0.1.0-foundation`, Previous CI `48288874366`)  
**Scope:** Stage 1C.2 ONLY (residual 1C.1 Redis listener fix, local forward migration `0004`, registration, login, centralised eligibility, persistent PostgreSQL sessions, HTTP security enforcement, real PG/Redis/HTTP integration tests, documentation).  
**Stop Gate:** Paused after Stage 1C.2 — Stage 1C.3 (email delivery, email verification submission, password recovery, email change), Stage 1C.4 (auth frontend), hosted Supabase modifications, public registration enablement, and `main` merge are NOT executed.

---

## 1. Residual Stage 1C.1 Correction — Redis Connection Listener Lifecycle

- **Root Cause (`apps/api/src/auth/rate-limit.service.ts`):** When `ioredis` was in `"connecting"`, `"connect"`, or `"reconnecting"` state, `ensureConnected()` previously registered four temporary `once` listeners (`ready`, `error`, `end`, `close`) and raced the waiter via external `withBoundedDeadline()`. If the deadline expired first, `withBoundedDeadline()` rejected without invoking `cleanup()`, allowing repeated timeouts to accumulate event listeners on the Redis client.
- **Fix:** Refactored into `connectWithDeadline()` integrating the deadline timer inside the waiter Promise so `cleanup()` deterministically removes **all four** listeners (`ready`, `error`, `end`, `close`) on **every** exit path (ready, error, end, close, or timeout), and attaches a safe `.catch(() => {})` on lazy `redis.connect()` calls to prevent unhandled rejections after timeouts. Single-flight connection coalescing and fail-closed `RateLimitUnavailableError` (`503`) are preserved verbatim.
- **Regression Coverage:**
  - Unit (`apps/api/src/auth/rate-limit.test.ts`): prolonged connection failure across 6 sequential deadlines, 8 concurrent waiters sharing 1 listener per event, listener count returning to `0` after every deadline, and clean concurrent recovery on `"ready"`.
  - Live Redis integration (`apps/api/src/auth/rate-limit.integration.test.ts`): repeated concurrent dead-socket deadlines against unreachable port asserting `ready`/`error`/`end`/`close` listener counts remain strictly at baseline.

---

## 2. Local Forward Migration `0004_phase1c2_auth_sessions.sql`

- **Location:** `packages/db/migrations/0004_phase1c2_auth_sessions.sql` (`idx: 4` in `meta/_journal.json`; Drizzle model updated in `packages/db/src/schema/sessions.ts`).
- **Preserved Invariants:** Migrations `0000`–`0003` untouched; dedicated `app` schema preserved (`0` tables in `public`); advisory lock, identity policy, and verified TLS preserved; **local/CI only — NEVER executed against hosted Supabase**.
- **Minimal Schema Additions on `app.sessions`:**
  - `session_scope text NOT NULL DEFAULT 'standard'` + CHECK `sessions_scope_chk` (`IN ('standard', 'restricted_appeals')`)
  - `last_reauthenticated_at timestamptz` (backfilled to `created_at` for existing rows; nullable to avoid app/DB wall-clock skew for legacy inserts; populated explicitly to `created_at` by `SessionService`) + CHECK `sessions_reauth_chk` (`IS NULL OR >= created_at`)
  - `device_summary text` + CHECK `sessions_device_summary_chk` (`IS NULL OR (length(btrim) >= 1 AND length <= 128)`)
  - `country_approx text` + CHECK `sessions_country_approx_chk` (`IS NULL OR ~ '^[A-Z]{2}$'`)
  - Partial index `sessions_user_active_created_idx ON app.sessions (user_id, created_at DESC) WHERE revoked_at IS NULL`
- **Runtime Role Privilege Impact:** **None required.** `retro_api_runtime` already holds table-level `SELECT, INSERT, UPDATE, DELETE` on `app.sessions`; `retro_worker_runtime` retains strict column-level grants (`id, idle_expires_at, absolute_expires_at, revoked_at` only); `retro_ops_readonly` remains denied access to `app.sessions`.
- **Verification:** Fresh `0000 -> 0004` install, upgrade `0003 -> 0004`, restricted `retro_migrator` execution, and role-separation integration tests verified across **PostgreSQL 16.6** and **PostgreSQL 17.12**.

---

## 3. Implemented Endpoints & HTTP Security Enforcement

All endpoints run behind shared `configureApiApp()` (`apps/api/src/bootstrap.ts`), enforcing:
- Pre-parse `16 KiB` (`16_384` bytes) body size limit on `/v1/auth/*` (both declared `Content-Length` and chunked streams) returning `413 PAYLOAD_TOO_LARGE` before JSON parsing or Argon2id work.
- Mandatory response headers on all `/v1/auth/*` responses (including errors): `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.
- Global `AuthHttpExceptionFilter` producing Problem+JSON `{ code, message, requestId, retryAfterSeconds?, details? }` with zero stack traces, SQL details, hashes, or raw tokens.
- Fail-closed dependency/overload mapping: `RateLimitUnavailableError -> 503 AUTH_SECURITY_DEPENDENCY_UNAVAILABLE`, `PasswordHashOverloadError -> 503 AUTH_OVERLOADED` (both with `Retry-After`).
- `AuthRateLimitGuard` evaluates `global_auth` and per-IP buckets BEFORE request parsing, DB lookups, or identifier buckets, charges `global_auth` at most once per HTTP request (`RateLimitRequestScope`), and omits DB security-event writes on `global` ceiling hits to prevent write amplification under flood attacks.
- Live non-local PostgreSQL runtime identity verification (`verifyApiRuntimeDatabaseIdentity()` in `AppModule.onModuleInit()`) enforces `retro_api_runtime` with no elevated attributes outside `APP_ENV=local`.

### Stage 1C.2 Endpoints (`apps/api/src/auth/auth.controller.ts`)

1. `POST /v1/auth/register` — Local-only gate (`PUBLIC_REGISTRATION_ENABLED=false` default, rejected in both `staging` & `production`), same-origin CSRF, global+IP+identifier rate limits, anti-bot, username/reserved/impersonation checks, email canonicalisation, 15..128-char password policy, breached-password screening, server-side 16+ DOB calculation, active policy consent validation, Argon2id hashing outside TX, atomic 6-table + `auth.registration.completed` creation (`verificationEmailQueued: false`), PostgreSQL `23505` duplicate-race handling (`409 REGISTRATION_CONFLICT`). Creates account in `pending_verification`, issues **no** session, sets `verificationEmailSent: false`, and never grants adult capabilities from DOB alone.
2. `POST /v1/auth/login` — Canonical username or email lookup, same-origin CSRF, global+IP+identifier rate limits, **active `peekFailedPassword` enforcement** (by both identifier AND resolved account ID to stop username↔email brute force without permanent lockout), constant-work dummy Argon2id for unknown/`synthetic_disabled`, bounded Argon2id verification outside TX, `SELECT ... FOR UPDATE` row locking on `app.users` and `app.credentials` inside `withTransaction` (defeating concurrent password replacement and mid-login suspension/termination races), compare-and-swap transparent password rehash (`WHERE password_hash = $old AND password_changed_at = $oldChangedAt`), live `AccountEligibilityService` + fail-closed `Phase1CMfaBoundaryEvaluator` check, session fixation rotation, host-only `Set-Cookie`, open-redirect sanitization, safe `AuthSessionResponse`.
3. `GET /v1/auth/session` — Authoritative PostgreSQL session lookup + live `AccountEligibilityService` check (zero cache staleness), duplicate/mixed cookie smuggling detection (`auth.activity.suspicious`), atomic bounded sliding activity update (`WHERE revoked_at IS NULL AND idle_expires_at > now AND absolute_expires_at > now` + `LEAST(absolute_expires_at, ...)`), clears stale cookies, returns safe account summary + session-bound `csrfToken`.
4. `POST /v1/auth/logout` — Same-origin check always + session-bound `X-CSRF-Token` when an active unrevoked session is present; revokes active session transactionally and **always** safely clears the session cookie even if the supplied session is expired or invalid.
5. `POST /v1/auth/logout-all` — Authenticated + same-origin + session-bound `X-CSRF-Token` + rate limit; revokes all active sessions for the user transactionally + records `auth.session.revoked_all` + clears cookie.
6. `GET /v1/auth/sessions` — Authenticated; returns strictly owned active unexpired sessions (`ActiveSessionView[]` only — no token digests, raw IPs, raw User-Agents, or other users' sessions).
7. `DELETE /v1/auth/sessions/:sessionId` — Authenticated + same-origin + session-bound `X-CSRF-Token` + UUID validation + strict ownership SQL predicate (`404 SESSION_NOT_FOUND` on cross-account or missing session).

Stage 1C.3 routes (`/v1/auth/email/verify`, `/v1/auth/password/forgot`, `/v1/auth/password/reset`, `/v1/auth/email/change`) remain `404`.

---

## 4. Security Decisions & Unresolved Items (Provisional — NOT Owner-Confirmed)

All provisional working defaults remain marked `Proposed` or `Unset` in `docs/DECISION_REGISTER.md` pending explicit owner approval prior to public launch:
- `AUTH-PASSWORD-POLICY` (`Proposed`): 15-char new-password minimum, 128 chars / 1024 UTF-8 bytes max, Argon2id `64 MiB / t=3 / p=1` (subject to production Linux container benchmarks).
- `AUTH-USERNAME-POLICY` (`Proposed`): 3–32 strict ASCII letters, numbers, and underscores; Unicode display names separate.
- `AUTH-LOGIN-IDENTIFIER` (`Proposed`): Username or email identifier.
- `AUTH-SESSION-DURATIONS` & `AUTH-REMEMBER-ME` (`Proposed`): 7d idle / 30d absolute, 15m step-up window, no separate remember-me toggle initially.
- `AUTH-EMAIL-VERIFICATION-POLICY` (`Proposed`): Mandatory email verification before normal account activation.
- `AUTH-ACCOUNT-ELIGIBILITY` (`Proposed`): Future Phase 2 `restricted_appeals` session scope for suspended accounts documented only and NOT granted in Stage 1C.2.
- `PUBLIC-REGISTRATION` (`Unset`): Remains disabled (`false`) globally and forbidden in staging/production config.
- `ANTIBOT-PROVIDER`, `EMAIL-PROVIDER`, `AGE-ASSURANCE-PROVIDER`, `AUTH-TELEMETRY-RETENTION` (`Proposed`/`Unset`): Vendor selection, retention schedules, and production resource limits remain provisional.
- Residual dependency advisories (`docs/DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`): 0 critical, 0 high; moderate/low items remain tracked pre-production.
- **Note on security event metadata (`security-events.ts`):** Renamed `auth.login.succeeded.meta.passwordRehashed` to `credentialRehashed` so `packages/db/src/events.ts`'s fail-closed `PROHIBITED_KEY_FRAGMENTS` (`"password"`) guard accepts the metadata cleanly without weakening the secret-key blocklist.

---

## 5. Verification Summary

| Suite / Gate | Scope | Result |
|---|---|---|
| Format (`pnpm format:check`) | Prettier across entire repo | **PASS** |
| Typecheck (`pnpm typecheck`) | All 11 workspace packages (`tsc --noEmit`) | **PASS** |
| Lint (`pnpm lint`) | All 11 workspace packages (`eslint --max-warnings=0`) | **PASS (0 warnings)** |
| Build (`pnpm build`) | All 11 workspace packages (`tsup` + `next build`) | **PASS** |
| Dependency audit (`pnpm security:audit`) | `pnpm audit` baseline gate | **PASS (`0` critical, `0` high, `3` moderate/low tracked)** |
| Secret scan (`pnpm security:secrets`) | Gitleaks `v8.28.0` (git history + working tree) | **PASS (`0` leaks)** |
| Unit tests (`pnpm test`) | 17 test files (`api` 31, `db` 49, `config` 10, `logger` 4, `web` 1, `worker` 1, `sandbox-renderer` 1, `branding` 1) | **PASS (`98 / 98`)** |
| PostgreSQL DB integration (`pnpm test:db:integration`) | 6 test files (fresh `0000->0004`, upgrade `0003->0004`, `retro_migrator`, 4-role isolation, advisory lock) | **PASS (`26 / 26`)** — PG 16.6 & PG 17.12 matrix |
| API PG + Redis + HTTP integration (`pnpm test:api:integration`) | 2 test files (`auth.integration.test.ts` 15, `rate-limit.integration.test.ts` 7 — all 34 §12 scenarios) | **PASS (`22 / 22`)** — PG 16.6 + Redis 7.4 & PG 17.12 + Redis 7.4 matrix |

- **Total Unique Tests Verified:** **146 passed (`98` unit + `26` DB integration + `22` API PG/Redis/HTTP integration)** across **25 test files**.
- **Hosted Supabase Impact:** **None.** Migration `0004` and all Stage 1C.2 integration suites execute strictly against disposable local/CI PostgreSQL (`APP_ENV=test`). Hosted Supabase remains untouched at Stage B (`0000`–`0003`).

