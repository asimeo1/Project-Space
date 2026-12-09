# Authentication Specification (Phase 1C)

**Status:** Stage 1C.1 Implemented (Architecture, Primitives, Contracts, Rate Limiting, Providers, Documentation); Stages 1C.2–1C.5 Planned & Gated  
**Baseline:** `v0.1.0-foundation` (`5339366b68b3ad95db30b365c443fb1818399ae7`)  
**Related:** `AUTHENTICATION_ARCHITECTURE.md`, `AUTHENTICATION_THREAT_MODEL.md`, `PHASE_1C_IMPLEMENTATION_PLAN.md`, `CHILD_SAFETY.md`, `DECISION_REGISTER.md`, `API_SPECIFICATION.md`, `DATABASE_SCHEMA.md`

---

## 1. Architecture & Non-Goals

Project Space implements **first-party authentication** in NestJS (`apps/api`) backed by Drizzle ORM, PostgreSQL (`app` schema via `retro_api_runtime`), Redis (`7.4`), and Next.js same-origin `/api/*` rewrites (`apps/web/next.config.ts`).

- **Explicitly excluded:** Supabase Auth, Firebase Auth, Clerk, Auth0, browser-accessible DB credentials, long-lived browser JWTs, and `localStorage`/`sessionStorage` token storage.
- **Separation of concerns:**
  1. **Authentication:** Verifies identity and opaque session proof (`SessionService` / `AuthGuard`).
  2. **Eligibility & Enforcement:** Enforces `users.account_status`, `computeEffectiveAgePermissions()`, and `session_scope` (`standard` vs `restricted_appeals`).
  3. **Authorisation:** Deferred to Phase 1D RBAC & mandatory staff MFA (`MfaChallengeEvaluator` integration seam). Authentication never implies staff privileges or verified adult capabilities.
- **Public registration gate:** `PUBLIC_REGISTRATION_ENABLED` defaults to `false` and fails closed server-side (`403 REGISTRATION_DISABLED`). Production config validation rejects `PUBLIC_REGISTRATION_ENABLED=true` until legal and age-assurance policies are approved (`PUBLIC-REGISTRATION`).

---

## 2. Password Security & Node 22.14.0 Benchmark

- **Algorithm:** Argon2id (`v=19`, `@node-rs/argon2@2.2.2`, zero transitive dependencies) with 16-byte CSPRNG salt and 32-byte digest (`apps/api/src/auth/password.service.ts`).
- **Policy (Proposed default — `AUTH-PASSWORD-POLICY`):**
  - Minimum length: `12` Unicode codepoints (NIST SP 800-63B aligned for password-only authentication).
  - Maximum length: `128` Unicode codepoints and `1024` UTF-8 bytes — **never silently truncated**; oversized passwords return an explicit validation error.
  - No arbitrary character-class composition requirements and no routine scheduled rotation.
- **Automatic rehashing:** `needsRehash()` inspects stored PHC parameters (`v`, `m`, `t`, `p`) and triggers transparent rehash on successful login if stored parameters fall below configured targets.
- **DoS & timing protection:**
  - Bounded `BoundedSemaphore` (`ARGON2_MAX_CONCURRENCY`, default `4`, queue cap `max(8, maxConcurrency * 8)`) rejects burst saturation cleanly (`PasswordHashOverloadError` -> `503`) rather than exhausting container memory.
  - Unknown accounts and `synthetic_disabled` (`!disabled:...`) fixtures execute `verifyDummy()` with identical Argon2id cost so response timing does not leak account existence.
  - `synthetic_disabled` credentials can **never** authenticate.
- **Breached-password boundary:** `BreachedPasswordChecker` interface (`apps/api/src/auth/providers/security-boundaries.ts`) supports `disabled_local` (default local/CI) and `hibp_k_anonymity` (sends only 5-char SHA-1 prefix).

### Measured Benchmark (`scripts/benchmark-argon2.mjs`, Node.js `v22.14.0`, `darwin/arm64`, 5 iterations, concurrency=4)

| Profile | Mean Hash | p95 Hash | Single Verify | 4-Way Concurrent | Peak Approx RSS |
|---|---:|---:|---:|---:|---:|
| OWASP floor (`19 MiB`, `t=2`, `p=1`) | `29.1 ms` | `36.7 ms` | `21.2 ms` | `36.4 ms` | `182.6 MiB` |
| Mid profile (`46 MiB`, `t=2`, `p=1`) | `60.2 ms` | `82.2 ms` | `48.9 ms` | `76.8 ms` | `295.4 MiB` |
| Proposed default (`64 MiB`, `t=3`, `p=1`) | `137.2 ms` | `160.8 ms` | `120.3 ms` | `188.5 ms` | `375.7 MiB` |

*Operational sizing note:* At `64 MiB` with `maxConcurrency=4`, worst-case Argon2id working memory is bounded to `256 MiB` across simultaneous hashes (safe for 512 MiB–1 GiB API containers; tighten `ARGON2_MAX_CONCURRENCY=2` or select `46 MiB / t=2` on constrained containers).

---

## 3. Identity, Username, Email & 16+ Age Eligibility

- **Usernames (`apps/api/src/auth/identity-policy.ts`, proposed `AUTH-USERNAME-POLICY`):**
  - Strictly `3`–`32` ASCII characters (`^[a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9]$`), verified pre- and post-NFKC to eliminate Unicode homoglyph/confusable impersonation.
  - Case-insensitive uniqueness via `users.username_normalized`.
  - Protected against reserved route/system names (`RESERVED_EXACT_USERNAMES`) and staff/system impersonation segments (`admin`, `moderator`, `staff`, `support`, `security`, `official`, `system`, `owner`, `projectspace`, `retrosocial`, `trustandsafety`), alongside DB table `app.reserved_usernames`.
  - Display names (`users.display_name`) remain separate (`1`–`50` NFC chars, rejecting control and bidi-override characters).
- **Emails:** Strict syntax validation (`<= 254` chars, no whitespace/control chars/CRLF), canonical trim+lowercase normalization (`normalizeEmail()`), **no provider-specific dot or `+alias` merging**, unique via `user_emails.email_normalized`.
- **Login identifier (`AUTH-LOGIN-IDENTIFIER` — Proposed):** Supports both username and email in a single `identifier` field (unambiguous because `@` is forbidden in usernames), paired with generic `INVALID_CREDENTIALS` errors and constant-work dummy verification.
- **16+ Age eligibility:** Reuses `evaluateAgeState()` and `computeEffectiveAgePermissions()` from `@retro-social/db`. Accounts under 16 are rejected server-side (`rejected_underage`) and never activated. Declared 18+ receives `age_assurance_status = 'self_declared'` and `DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS` (`allowAdultCapabilities: false`). Vendor assurance stays decoupled behind `AgeAssuranceProvider` (`local_test_stub` forbidden in staging/production).

---

## 4. Opaque Sessions, Cookies, CSRF & Consistency Model

- **Tokens (`apps/api/src/auth/token.service.ts`):** `32` bytes (`256` bits) CSPRNG encoded `base64url`; PostgreSQL stores ONLY 64-char lowercase hex SHA-256 (`sessions.token_hash`).
- **Cookies (`apps/api/src/auth/cookie.service.ts`):**
  - Production/secure: `__Host-ps_session`, `Secure`, `HttpOnly`, `SameSite=Lax` (or `Strict`), `Path=/`, **no `Domain`**.
  - Local HTTP exception: `ps_session_dev`, `Secure=false`, strictly limited to `APP_ENV=local` + loopback/`app.project-space.local` HTTP origin; rejected fail-closed in `staging`/`production`.
  - Duplicate session cookies in the `Cookie` header fail closed (`null`) to mitigate cookie smuggling.
- **CSRF (`apps/api/src/auth/csrf.service.ts`):** Cookie-authenticated state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) require BOTH same-origin validation (`Origin`/`Referer` + non-cross-site `Sec-Fetch-Site`) AND `X-CSRF-Token` verified via constant-time `HMAC-SHA256(SESSION_SECRET, "ps-csrf-v1:" + session.id)`.
- **Consistency & revocation latency:** Every authenticated request validates the session digest directly against PostgreSQL `app.sessions` (zero stale session cache), guaranteeing immediate (`0ms` cache staleness) revocation on logout, password change/reset, suspension, or termination. Sliding `last_seen_at`/`idle_expires_at` updates are throttled (`300s` default) to limit write amplification.
- **Device info:** Minimal non-fingerprinting `summarizeUserAgent()` (`"Firefox on macOS"`), session timestamps, and optional trusted-edge `countryApprox` (`CF-IPCountry` only when `TRUSTED_PROXY_HOPS > 0`). IP addresses are never treated as proof of identity.

---

## 5. Email Verification, Password Recovery & Account Security Ops

- **Delivery abstraction (`apps/api/src/auth/providers/email.provider.ts`):** Transactional `outbox_events` paired with `EmailDeliveryProvider` (`local_mailpit` over `127.0.0.1:1025` for dev/CI, `in_memory_test` for unit tests, `unconfigured` fail-closed in production until `EMAIL-PROVIDER` is approved).
- **Anti-scanner confirmation flow:** Verification, password reset, and email-change emails link to frontend confirmation pages; token consumption occurs strictly via explicit user-triggered `POST` (never `GET`), with `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.
- **Token isolation:** Single-use atomic `consumeAccountToken()` enforces `purpose` separation (`email_verification`, `password_recovery`, `email_change_verification` in Stage 1C.2), short TTLs, and immutable `target_email_id`/`target_email_normalized` binding.
- **Password reset & change:** Reset revokes all active sessions immediately, queues a security notice, does **not** auto-authenticate the user, and preserves suspension, age, termination, and future MFA checks. Authenticated password change requires current password + recent authentication (`stepUpWindowSeconds`, proposed `900s`), revokes all other sessions, and rotates the current session.
- **Email change & compromised-email handling:** Requires password + recent authentication; verifies the new address before swapping `is_primary` and notifies the existing verified email. Accounts with compromised email access require future Phase 1F/2 verified staff/support recovery (no unverified self-service override).

---

## 6. Rate Limiting, Anti-Bot & Security Events

- **Redis rate limiting (`apps/api/src/auth/rate-limit.service.ts`):** Atomic Lua sliding-window counter across all 9 auth controls + global ceiling (`global_auth`), using SHA-256 hashed Redis keys (no raw PII in Redis key names). **Fail-closed on Redis outage:** throws `RateLimitUnavailableError` (`503 AUTH_TEMPORARILY_UNAVAILABLE`) so auth endpoints never become unlimited.
- **Trusted proxy IP resolution (`apps/api/src/auth/client-ip.ts`):** Ignores client-supplied `X-Forwarded-For` / `CF-IPCountry` whenever `TRUSTED_PROXY_HOPS === 0`; walks strictly `TRUSTED_PROXY_HOPS` hops from the right when behind trusted proxies.
- **Anti-bot (`apps/api/src/auth/providers/antibot.provider.ts`):** Provider-independent `AntiBotProvider` with fail-closed `UnconfiguredAntiBotProvider`, isolated `LocalTestAntiBotProvider` (hard-blocked outside `local`), and candidate `TurnstileAntiBotProvider` (validating hostname, action, freshness, replay).
- **Allowlisted security events (`apps/api/src/auth/security-events.ts`):** All 18 `auth.*` categories enforce `.strict()` Zod metadata schemas before calling `recordSecurityEvent()`.
