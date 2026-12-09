# Authentication Specification (Phase 1C)

**Status:** Stage 1C.2 Implemented (Local Migration `0004`, Registration, Login, Centralised Eligibility, Persistent Sessions, HTTP Security Enforcement); Stages 1C.3–1C.5 Planned & Gated  
**Baseline:** `0890de3118e7d2952479a39af7ea63ae6593e111` (Stage 1C.1 Revision 1 on `phase-1c-authentication`; foundation `v0.1.0-foundation`)  
**Related:** `AUTHENTICATION_ARCHITECTURE.md`, `AUTHENTICATION_THREAT_MODEL.md`, `PHASE_1C_IMPLEMENTATION_PLAN.md`, `PHASE_1C1_HARDENING_REPORT.md`, `PHASE_1C2_COMPLETION_REPORT.md`, `CHILD_SAFETY.md`, `DECISION_REGISTER.md`, `API_SPECIFICATION.md`, `DATABASE_SCHEMA.md`

---

## 1. Architecture, Database Pool & Non-Goals

Project Space implements **first-party authentication** in NestJS (`apps/api`) backed by Drizzle ORM, PostgreSQL (`app` schema via least-privilege `retro_api_runtime`), Redis (`7.4`), and Next.js same-origin `/api/*` rewrites (`apps/web/next.config.ts`).

- **Explicitly excluded:** Supabase Auth, Firebase Auth, Clerk, Auth0, browser-accessible DB credentials, long-lived browser JWTs, and `localStorage`/`sessionStorage` token storage.
- **Single shared API database pool:** `AppModule` owns the sole PostgreSQL pool (`APP_DB_HANDLE`, `max: 8`, `applicationName: "project-space-api"`, `options: "-c search_path=app,pg_catalog"`, verified TLS via `buildPostgresPoolConfig()` with optional `DATABASE_SSL_CA`/`DATABASE_SSL_CA_PATH`, closed once in `AppModule.onModuleDestroy()`). `AuthModule` reuses that handle (`AUTH_DB_HANDLE === APP_DB_HANDLE`) so feature modules never create duplicate pools. Production runtime config rejects `postgres` and `retro_migrator` in `DATABASE_URL` and enforces `sslmode=verify-full`.
- **Separation of concerns:**
  1. **Authentication:** Verifies identity and opaque session proof (`SessionService` / `AuthGuard`).
  2. **Eligibility & Enforcement:** Enforces `users.account_status`, `computeEffectiveAgePermissions()`, and `session_scope` (`standard` vs `restricted_appeals`).
  3. **Authorisation & MFA:** Deferred to Phase 1D RBAC & mandatory staff MFA (`Phase1CMfaBoundaryEvaluator`). In Phase 1C, `Phase1CMfaBoundaryEvaluator` **fails closed** (`blocked_unimplemented`, `mfaSatisfied: false`) for any staff account or account with an enrolled MFA factor, and `verifyChallenge()` throws `MfaVerificationNotImplementedError` — guaranteeing no placeholder can ever satisfy MFA.
- **Public registration gate:** `PUBLIC_REGISTRATION_ENABLED` defaults to `false` and fails closed server-side (`403 REGISTRATION_DISABLED`). Both `staging` and `production` config validation reject `PUBLIC_REGISTRATION_ENABLED=true`, restricting registration testing exclusively to isolated `APP_ENV=local` environments (`PUBLIC-REGISTRATION`).
- **Live non-local runtime identity enforcement:** `AppModule.onModuleInit()` runs `verifyApiRuntimeDatabaseIdentity()` outside `APP_ENV=local`, asserting the live connected PostgreSQL role matches `retro_api_runtime` (or Supabase tenant form) with `rolsuper=false`, `rolcreaterole=false`, `rolcreatedb=false`, `rolbypassrls=false`.

---

## 2. Password Security & Node 22.14.0 Benchmark

- **Algorithm:** Argon2id (`v=19`, `@node-rs/argon2@2.2.2`, zero transitive dependencies) with 16-byte CSPRNG salt and 32-byte digest (`apps/api/src/auth/password.service.ts`).
- **Policy (Proposed default — `AUTH-PASSWORD-POLICY`, awaiting owner confirmation):**
  - **New credentials:** Minimum `15` Unicode codepoints (`AUTH_MIN_PASSWORD_LENGTH=15`), maximum `128` Unicode codepoints and `1024` UTF-8 bytes — **never silently truncated**.
  - **Existing credentials:** Verification (`verifyPassword`, `loginRequestSchema`, `passwordChangeRequestSchema.currentPassword`) preserves compatibility for existing legitimate credentials shorter than 15 characters while still rejecting empty or oversized inputs without truncation.
  - No mandatory symbols, numbers, or uppercase characters; no routine password rotation; full password-manager and paste compatibility.
- **Strict pre-verification PHC resource protection (`validateStoredArgon2Phc`):**
  - Before any stored hash reaches native `@node-rs/argon2` `verify()`, `PasswordService` validates: total PHC length (`<= 512`), exact algorithm (`argon2id`), exact version (`v=19`), strict positive integer `m`/`t`/`p`, explicit resource bounds (`19456 <= m <= ARGON2_MAX_VERIFY_MEMORY_KIB` [default `131072` KiB], `2 <= t <= ARGON2_MAX_VERIFY_TIME_COST` [default `6`], `1 <= p <= ARGON2_MAX_VERIFY_PARALLELISM` [default `4`], `m >= 8*p`), and canonical unpadded RFC 4648 Base64 encoding with decoded salt and digest lengths strictly in `16..64` bytes.
  - Legitimate older hashes within approved bounds (e.g. `19 MiB, t=2, p=1`) verify normally and return `needsRehash: true`.
  - Malformed, unsupported, or excessive stored hashes **never** reach native `verify()`; instead `PasswordService` emits a hash-free `PasswordSecurityDiagnostic` event and runs bounded `verifyDummy()` for timing balance.
- **Hardened concurrency, overload & dummy initialisation:**
  - `BoundedSemaphore` enforces strict `maxConcurrent`, strict `maxQueued`, and bounded `maxQueueWaitMs` (default `5000 ms`).
  - Expired queued waiters are cancelled cleanly with `PasswordHashOverloadError("queue_timeout")` without accumulating stale promises and **never** release an active hashing permit while the native operation is still running.
  - Completing operations transfer permits directly to the next live waiter and release permits deterministically on exceptions.
  - Dummy hash initialisation uses single-flight caching with failure clearing (an initial error/overload never poisons subsequent calls) plus eager startup preparation via `AuthModule.onModuleInit() -> warmUpDummyHash()`.
  - `synthetic_disabled` (`!disabled:...`) credentials can **never** authenticate.
- **Breached-password boundary:** `BreachedPasswordChecker` (`disabled_local` default for local/CI; `hibp_k_anonymity` sending only the 5-char uppercase SHA-1 prefix).

### Measured Benchmark (`scripts/benchmark-argon2.mjs`, Node.js `v22.14.0`, `darwin/arm64`, 5 iterations, concurrency=4)

| Profile | Mean Hash | p95 Hash | Single Verify | 4-Way Concurrent | Peak Approx RSS |
|---|---:|---:|---:|---:|---:|
| OWASP floor (`19 MiB`, `t=2`, `p=1`) | `29.1 ms` | `36.7 ms` | `21.2 ms` | `36.4 ms` | `182.6 MiB` |
| Mid profile (`46 MiB`, `t=2`, `p=1`) | `60.2 ms` | `82.2 ms` | `48.9 ms` | `76.8 ms` | `295.4 MiB` |
| Proposed default (`64 MiB`, `t=3`, `p=1`) | `137.2 ms` | `160.8 ms` | `120.3 ms` | `188.5 ms` | `375.7 MiB` |

*Operational sizing note:* The `64 MiB / t=3 / p=1` profile remains a **proposed local default** subject to realistic Linux deployment container benchmarks before production rollout. At `64 MiB` with `maxConcurrency=4`, worst-case active Argon2id working memory is bounded to `256 MiB`.

---

## 3. Identity, Username, Email & 16+ Age Eligibility

- **Usernames (`apps/api/src/auth/identity-policy.ts`, proposed `AUTH-USERNAME-POLICY`):**
  - Strictly `3`–`32` ASCII characters (`^[a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9]$`), verified pre- and post-NFKC to eliminate Unicode homoglyph/confusable impersonation.
  - Case-insensitive uniqueness via `users.username_normalized`.
  - Protected against reserved route/system names (`RESERVED_EXACT_USERNAMES`) and staff/system impersonation segments alongside DB table `app.reserved_usernames`.
  - Display names (`users.display_name`) remain separate (`1`–`50` NFC chars, Unicode supported, rejecting control and bidi-override characters).
- **Emails:** Strict syntax validation (`<= 254` chars, no whitespace/control chars/CRLF), canonical trim+lowercase normalization (`normalizeEmail()`), **no provider-specific dot or `+alias` merging**, unique via `user_emails.email_normalized`.
- **Login identifier (`AUTH-LOGIN-IDENTIFIER` — Proposed):** Supports both username and email in a single `identifier` field (unambiguous because `@` is forbidden in usernames), paired with generic `INVALID_CREDENTIALS` errors and constant-work dummy verification.
- **16+ Age eligibility:** Reuses `evaluateAgeState()` and `computeEffectiveAgePermissions()` from `@retro-social/db`. Accounts under 16 are rejected server-side (`rejected_underage`) and never activated. Declared 18+ receives `age_assurance_status = 'self_declared'` and `DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS` (`allowAdultCapabilities: false`). Vendor assurance stays decoupled behind `AgeAssuranceProvider` (`local_test_stub` forbidden in staging/production).

---

## 4. Opaque Sessions, Cookies, CSRF & Consistency Model

- **Tokens (`apps/api/src/auth/token.service.ts`):** `32` bytes (`256` bits) CSPRNG encoded `base64url`; PostgreSQL stores ONLY 64-char lowercase hex SHA-256 (`sessions.token_hash`).
- **Cookies (`apps/api/src/auth/cookie.service.ts`):**
  - Production/secure: `__Host-ps_session`, `Secure`, `HttpOnly`, `SameSite=Lax` (or `Strict`), `Path=/`, **no `Domain`**.
  - Local HTTP exception: `ps_session_dev`, `Secure=false`, strictly limited to `APP_ENV=local` + loopback/`app.project-space.local` HTTP origin; rejected fail-closed in `staging`/`production`.
  - `extractSessionCookie()` accepts single or multi-header `Cookie` inputs, bounds total header size (`16 KiB`), and fails closed (`null`) on duplicate session cookies OR simultaneous `__Host-ps_session` + `ps_session_dev` cookies.
- **CSRF & Origin validation (`apps/api/src/auth/csrf.service.ts`):**
  - **Unauthenticated state-changing auth endpoints** (`login`, `register`, `password/forgot`, `email/verify`, etc.): `verifyUnauthenticatedMutation()` enforces strict same-origin `Origin`/`Referer` validation (rejecting `Origin: "null"` and path-smuggled origins) and rejects any non-`same-origin` `Sec-Fetch-Site` header (`cross-site`, `same-site` sibling subdomain, `none`).
  - **Cookie-authenticated state-changing endpoints:** `verifyAuthenticatedMutation()` requires BOTH strict same-origin validation AND `X-CSRF-Token` verified in constant time via `HMAC-SHA256(SESSION_SECRET, "ps-csrf-v1:" + session.id)`.
- **Consistency & revocation latency:** Every authenticated request validates the session digest directly against PostgreSQL `app.sessions` (zero stale session cache), guaranteeing immediate revocation on logout, password change/reset, suspension, or termination.
- **Device & proxy signals (`apps/api/src/auth/client-ip.ts`, `redirect.ts`):**
  - Minimal non-fingerprinting `summarizeUserAgent()` (`"Firefox on macOS"`).
  - `resolveTrustedClientIp()` ignores all forwarding headers when `TRUSTED_PROXY_HOPS === 0`, walks strictly `trustedProxyHops` from the right otherwise, and refuses to trust leftmost attacker entries when `chain.length < trustedProxyHops`.
  - `resolveTrustedCountryApprox()` trusts `CF-IPCountry` ONLY when BOTH `TRUSTED_PROXY_HOPS > 0` AND `TRUST_CLOUDFLARE_HEADERS === true`, rejecting duplicates and sentinel values (`XX`, `T1`).

---

## 5. Email Verification, Password Recovery & Account Security Ops

- **Delivery abstraction (`apps/api/src/auth/providers/email.provider.ts`):** Transactional `outbox_events` paired with `EmailDeliveryProvider` (`local_mailpit` over `127.0.0.1:1025` for dev/CI, `in_memory_test` for unit tests, `unconfigured` fail-closed in production until `EMAIL-PROVIDER` is approved).
- **Anti-scanner confirmation flow:** Verification, password reset, and email-change emails link to frontend confirmation pages; token consumption occurs strictly via explicit user-triggered `POST` (never `GET`), with `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.
- **Token isolation:** Single-use atomic `consumeAccountToken()` enforces `purpose` separation (`email_verification`, `password_recovery`, `email_change_verification` in Stage 1C.2), short TTLs, and immutable `target_email_id`/`target_email_normalized` binding.
- **Password reset & change:** Reset revokes all active sessions immediately, queues a security notice, does **not** auto-authenticate the user, and preserves suspension, age, termination, and future MFA checks. Authenticated password change requires current password + recent authentication (`stepUpWindowSeconds`, proposed `900s`), revokes all other sessions, and rotates the current session.

---

## 6. Rate Limiting, Privacy Pseudonymisation, Multi-Bucket Accounting & Security Events

- **Redis rate limiting (`apps/api/src/auth/rate-limit.service.ts`):**
  - Atomic Lua sliding-window ZSET counter covering all 9 auth controls + global ceiling (`global_auth`).
  - **Privacy-conscious pseudonymised keys (`ps:rl:v2`):** Derived with domain-separated `HMAC-SHA256(RATE_LIMIT_KEY_SECRET, "ps-rl-key-v2:" + control + ":" + dimension + ":" + normalizedSubject)`. `RATE_LIMIT_KEY_SECRET` is validated as `>= 32` chars, distinct from `SESSION_SECRET` in ALL environments, rejected if placeholder in staging/production, and redacted from logs.
    - **Legal/privacy classification:** Keyed HMAC identifiers are treated as **pseudonymised personal data, not anonymous** (they resist offline dictionary guessing of emails/usernames/IPs if Redis memory leaks while remaining personal data under privacy regulations).
    - **Secret rotation behaviour:** Rotating `RATE_LIMIT_KEY_SECRET` shifts derived Redis keys, effectively resetting active sliding-window counters; prior keys expire automatically via `PEXPIRE` within `<= 60` minutes without manual cleanup. Schedule routine rotations during low-traffic maintenance windows.
  - **Availability, single-flight connect & strict parsing:**
    - Concurrent first requests on `lazyConnect: true` share a single-flight connection promise (no connection race).
    - Both connect (`2000 ms`) and Lua `eval` (`2000 ms`) enforce bounded deadlines alongside `ioredis` `connectTimeout`/`commandTimeout`.
    - Bucket parameters (`control`, `dimension`, `subject`, `limit`, `windowSeconds`, `nowMs`) are strictly validated before touching Redis (`RateLimitConfigurationError`).
    - Malformed Lua responses (non-array, wrong arity, non-integers, out-of-range counts, inconsistent retryMs) and outages fail **closed** with `RateLimitUnavailableError` (`503 AUTH_TEMPORARILY_UNAVAILABLE`).
  - **Multi-bucket ordering & single-charge global accounting:**
    - Evaluation order is strictly `global_auth -> ip -> account/session -> identifier`. If `global_auth` or `ip` denies the request, execution stops immediately and **never allocates attacker-controlled `identifier` keys in Redis** (mitigating Redis key-space flooding).
    - Primary request-entry controls (`register`, `login`, `password_recovery_request`, `email_verification_request`, `email_verification_submit`, `password_recovery_submit`, `sensitive_account_change`) include `global_auth` once; secondary in-request controls (`failed_password`, `session_create`) omit `global_auth` by default.
    - Request handlers pass a per-request `RateLimitRequestScope` (`createRequestScope()`) to `consumeControl(...)`, guaranteeing that invoking multiple controls within one HTTP request (e.g. `login` -> `failed_password` or `login` -> `session_create`) charges `global_auth` **at most once**.
- **Anti-bot (`apps/api/src/auth/providers/antibot.provider.ts`):** Fail-closed `UnconfiguredAntiBotProvider`, isolated `LocalTestAntiBotProvider` (hard-blocked outside `local`), and hardened candidate `TurnstileAntiBotProvider` (strictly requiring `hostname`, `action`, and valid non-stale/non-future-skewed `challenge_ts`).
- **Allowlisted security events (`apps/api/src/auth/security-events.ts`):** All 18 `auth.*` categories enforce `.strict()` Zod metadata schemas (including `unsafe_stored_password_hash` on `auth.activity.suspicious`) before calling `recordSecurityEvent()`.

---

## 7. Stage 1C.2 Implemented HTTP Enforcement, Account State Transitions & Transaction Boundaries

All Stage 1C.2 security controls are wired end-to-end via `configureApiApp()` (`apps/api/src/bootstrap.ts`), `AuthController` (`apps/api/src/auth/auth.controller.ts`), and NestJS guards/filters (`apps/api/src/auth/auth.http.ts`):

| Endpoint | Guards & Security Controls | Transaction & Consistency Boundary |
|---|---|---|
| `POST /v1/auth/register` | Pre-parse `16 KiB` body cap, `AuthCsrfGuard("unauthenticated")`, `AuthRateLimitGuard("register")` (`global_auth` + IP before body/identifier), `PUBLIC_REGISTRATION_ENABLED && APP_ENV === "local"` gate, strict Zod validation, username/reserved/email/password/breach/anti-bot/16+ DOB checks, Argon2id hashing outside TX | Single atomic transaction (`withTransaction`) creates `users` (`pending_verification`), `user_emails` (`verified_at=null`), `credentials`, `user_age_state` (`DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS`), `privacy_settings`, 3 `legal_consent_records`, and `auth.registration.completed` (`verificationEmailQueued: false`). Concurrent duplicate username/email handled via PostgreSQL `23505` unique constraints (`409 REGISTRATION_CONFLICT`). No session created; never falsely claims verification email was sent. |
| `POST /v1/auth/login` | Pre-parse `16 KiB` body cap, `AuthCsrfGuard("unauthenticated")`, `AuthRateLimitGuard("login")` (`global_auth` + IP), identifier rate limit, read-only `peekFailedPassword` check (by identifier & account ID) actively enforcing prior failed-password throttling without permanent lockout, safe lookup, constant-work dummy Argon2id for unknown/`synthetic_disabled`, bounded Argon2id verify outside TX | Row-level `SELECT ... FOR UPDATE` locks `app.users` and `app.credentials` inside `withTransaction`; re-verifies credential unchanged (preventing concurrent password-replacement race), evaluates live `AccountEligibilityService` (preventing mid-login suspension/termination/MFA race), applies compare-and-swap rehash (`WHERE password_hash = $old AND password_changed_at = $oldChangedAt`), rotates/revokes any pre-existing session cookie (fixation defense), inserts `app.sessions` + `auth.session.created` + `auth.login.succeeded`. |
| `GET /v1/auth/session` | Duplicate/mixed cookie smuggling check (`auth.activity.suspicious`), authoritative PostgreSQL session + live `AccountEligibilityService` check (0ms cache staleness), atomic throttled sliding activity update | Atomic `UPDATE app.sessions SET last_seen_at = GREATEST(...), idle_expires_at = LEAST(absolute_expires_at, GREATEST(...)) WHERE id = $1 AND revoked_at IS NULL AND idle_expires_at > now AND absolute_expires_at > now AND last_seen_at <= cutoff`. Revoked/expired sessions cannot be reactivated; idle expiry cannot exceed `absolute_expires_at`. Returns session-bound `csrfToken` with `Cache-Control: no-store`. |
| `POST /v1/auth/logout` | `AuthCsrfGuard("logout")` (same-origin always; session-bound `X-CSRF-Token` required when an active unrevoked session cookie is present) | Atomically revokes active session (`revoked_reason = 'user_logout'`) + records `auth.session.revoked` in TX; ALWAYS clears cookie (`Max-Age=0`) safely even when supplied cookie is expired, revoked, or invalid. |
| `POST /v1/auth/logout-all` | `AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AuthRateLimitGuard("sensitive_account_change")` | Single transaction revokes all active sessions for `userId` (`revoked_reason = 'logout_all'`) + records `auth.session.revoked_all`; clears cookie immediately. |
| `GET /v1/auth/sessions` | `AuthSessionGuard` | Authoritative query returning strictly owned active unexpired sessions (`ActiveSessionView[]`: `id`, `isCurrent`, `scope`, `deviceSummary`, `countryApprox`, timestamps) — never token digests, raw IPs, or other users' sessions. |
| `DELETE /v1/auth/sessions/:sessionId` | `AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AuthRateLimitGuard("sensitive_account_change")`, UUID param validation | Ownership-enforced transactional revocation (`WHERE id = $target AND user_id = $authUserId AND revoked_at IS NULL`) + `auth.session.revoked`; cross-account or missing ID returns `404 SESSION_NOT_FOUND`. Clears cookie if revoking current session. |

### Centralised Account Eligibility States (`AccountEligibilityService`)

| State | Condition | Standard Session Allowed? | Behaviour |
|---|---|---|---|
| `active_eligible` | `active` + verified primary email + `eligible_16_plus` + `age_assurance_status = 'verified'` (valid supporting record & confidence >= 80) + no MFA block | **Yes** | Standard session with `effectiveAgeRestrictions` computed live |
| `age_restricted` | `active` or `restricted` + verified email + (`minor_16_17`, `self_declared` adult, or `manualAgeLock`) OR `rejected_underage` | **Yes** for 16+ verified (`allowAdultCapabilities: false`); **No** for `rejected_underage` | Fail-closed protective restrictions; self-declared 18+ never receives adult capabilities |
| `age_assurance_pending` | `pending_vendor` (16+ eligible) vs `unresolved` / `failed` / `manual_review` | **Yes** (fail-closed restrictions) for `pending_vendor` 16+; **No** (`403 AGE_ASSURANCE_PENDING`) for `unresolved`/`failed`/`manual_review` | Live re-evaluation on every request |
| `pending_verification` | `account_status = 'pending_verification'` or primary email unverified | **No** (`403 EMAIL_VERIFICATION_REQUIRED`) | Cannot activate or hold standard sessions until Stage 1C.3 email verification completes |
| `restricted` (global mute) | `account_status = 'restricted'` + verified email + 16+ eligible + no MFA block | **Yes** (`isActionRestricted: true`) | Restricts platform actions without behaving as account termination |
| `suspended` | `account_status = 'suspended'` | **No** (`403 ACCOUNT_SUSPENDED`) | Immediate active-session rejection; `futureRestrictedAppealsEligible: true` documented for future Phase 2 appeals without granting unimplemented appeal privileges |
| `terminated` | `account_status = 'terminated'` | **No** (`403 ACCOUNT_TERMINATED`) | Permanently denied ordinary platform access |
| `deleted` | `account_status = 'deleted'` or `deleted_at IS NOT NULL` | **No** (`401 INVALID_CREDENTIALS`) | Indistinguishable from unknown account on login |
| `mfa_required` | Active non-`user` staff role in `app.user_roles` OR active verified/required row in `app.mfa_factors` | **No** (Phase 1D issues short-lived MFA challenge) | Login returns `{ mfaRequired: true, challengeToken, challengePurpose }` without setting any session cookie; standard/staff session is created ONLY after `POST /v1/auth/mfa/enroll/confirm` or `POST /v1/auth/mfa/challenge/verify` |

---

## 8. Phase 1D — RBAC, Secure CLI Owner Bootstrap & Mandatory Staff MFA (Local/CI Only)

- **Centralised server-side RBAC (`apps/api/src/rbac/` + `packages/db/src/rbac-catalogue.ts`):**
  - Deny-by-default `RbacPermissionGuard` resolves active roles and permissions directly from PostgreSQL on every request (zero frontend visibility reliance, zero stale role cache).
  - Supports all 10 master-spec roles (`owner`, `super_admin`, `admin`, `trust_safety_lead`, `moderator`, `support_agent`, `business_analyst`, `content_manager`, `official_creator`, `user`) with 41 explicit granular permissions and zero wildcards.
  - Ordinary `'user'` sessions NEVER gain staff privileges after role assignment (`session_privilege_tier = 'staff'` requires fresh MFA-verified authentication; enforced both in application guards and PostgreSQL `CHECK` constraint `session_privilege_tier <> 'staff' OR mfa_verified_at IS NOT NULL`).
  - Anti-self-assignment/revocation (`SELF_ROLE_MODIFICATION_FORBIDDEN`), anti-escalation (`PRIVILEGE_ESCALATION_DENIED`), advisory-locked **Last-Owner Protection** (`409 LAST_OWNER_PROTECTED`), immediate staff session & MFA challenge revocation on role removal, and case-based time-boxed `investigation_access_grants` (enforced even for `owner`).
- **Restricted CLI Owner Bootstrap (`apps/api/src/cli/bootstrap-owner.ts` / `packages/db/src/owner-bootstrap.ts`):**
  - Local CLI only (`pnpm owner:bootstrap`); zero public HTTP endpoint, zero default passwords, zero startup auto-creation, hard rejection of `--password` CLI flags (TTY hidden prompt or `--password-stdin` only).
  - Enforces local-only DB target & live PostgreSQL role identity checks (blocks hosted Supabase), serializes concurrent execution via PostgreSQL advisory lock, blocks repeated bootstrap (`OWNER_ALREADY_EXISTS`), enforces adult DOB (`>= 18`), provisions mandatory unverified MFA (`required = true, verified_at = NULL`), and writes `audit_logs` + `security_events`.
- **Mandatory Staff MFA & Encryption (`apps/api/src/auth/mfa.service.ts`, `mfa-key-provider.ts`):**
  - RFC 6238 TOTP (6 digits, 30s period, `±1` step window, 160-bit CSPRNG secret) via `otpauth` + `qrcode`.
  - Secrets encrypted at rest via AES-256-GCM with unique 96-bit nonces, versioned key metadata (`key_version`), and AAD binding `(userId, factorId, keyVersion)`. `LocalVersionedMfaKeyProvider` is permitted ONLY when `APP_ENV=local`; `UnconfiguredKmsMfaKeyProvider` fails closed (`503`) in `staging`/`production` until `MFA-KMS-PROVIDER` is approved.
  - Monotonic `last_used_totp_step` prevents same-window TOTP replay; 10 single-use HMAC-SHA256 hashed recovery codes are consumed atomically (`WHERE used_at IS NULL`); recovery-code regeneration revokes other sessions and rotates the active session.
  - Short-lived purpose-bound `mfa_challenges` (`300s` TTL, max `5` attempts, SHA-256 `token_hash`) enforce atomic consumption and prevent MFA bypass through password recovery, email changes, session restoration, or mid-auth role changes.
- **Proposed Staff Session Durations (awaiting owner approval under `STAFF-SESSION-DURATIONS`):**
  - Staff idle TTL: `30 minutes` (`1800s`), staff absolute TTL: `8 hours` (`28800s`), staff sensitive-action step-up window: `10 minutes` (`600s`).
