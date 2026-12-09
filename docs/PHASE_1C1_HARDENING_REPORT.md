# Phase 1C Stage 1C.1 — Targeted Security Hardening Report (Revision 1)

**Branch:** `phase-1c-authentication`  
**Baseline Tag:** `v0.1.0-foundation` (`5339366b68b3ad95db30b365c443fb1818399ae7`)  
**Hardening Implementation Commit SHA:** `7813be701d680462a99a3b82c8afd3f76d552e41`  
**Verified Remote CI Run:** [Run #48288350837](https://github.com/asimeo1/Project-Space/actions/runs/48288350837) (`4/4` jobs green, `0` annotations)  
**Stop Gate Status:** **PAUSED before Stage 1C.2** — zero functional registration/login/recovery endpoints, zero database migrations, zero hosted Supabase mutations, `PUBLIC_REGISTRATION_ENABLED=false`, not merged into `main`.

---

## 1. Findings & Resolutions

| # | Review Finding | Root Cause / Risk Addressed | Resolution Implemented | Primary Files |
|---|---|---|---|---|
| **1** | **Argon2id verification resource protection** | `PasswordService.verifyPassword()` previously passed any string matching `ARGON2ID_PHC_RE` directly to native `@node-rs/argon2` `verify()`, allowing corrupted or extreme stored PHC parameters (`m`, `t`, `p`) or malformed salt/digest encodings to trigger uncontrolled memory/CPU consumption. | Added `validateStoredArgon2Phc()` enforcing upfront PHC length (`<= 512`), exact `argon2id` + `v=19`, strict positive integer `m`/`t`/`p`, explicit bounds (`19456 <= m <= ARGON2_MAX_VERIFY_MEMORY_KIB` [default `131072` KiB], `2 <= t <= ARGON2_MAX_VERIFY_TIME_COST` [default `6`], `1 <= p <= ARGON2_MAX_VERIFY_PARALLELISM` [default `4`], `m >= 8*p`), and canonical unpadded RFC 4648 Base64 decoding with `16..64` byte salt & digest bounds. Legitimate older hashes within approved limits (e.g., `19 MiB / t=2 / p=1`) remain verifiable and return `needsRehash: true`. Rejected hashes NEVER reach native `verify()`; bounded `verifyDummy()` runs for timing balance and emits hash-free `PasswordSecurityDiagnostic` telemetry (`unsafe_stored_password_hash` added to `auth.activity.suspicious`). | `apps/api/src/auth/password.service.ts`, `apps/api/src/auth/security-events.ts`, `packages/config/src/server.ts` |
| **2** | **Password hashing concurrency & overload (`BoundedSemaphore`)** | Initial `BoundedSemaphore` had no queue wait timeout, could accumulate waiting promises under sustained saturation, and incremented `active` after waiter wake-up rather than transferring permits directly. | Exported & hardened `BoundedSemaphore(maxConcurrent, maxQueued, maxQueueWaitMs)` (default `5000 ms`). Expired queued waiters are cancelled cleanly, removed from the queue, and rejected with `PasswordHashOverloadError("queue_timeout")` without leaking promises. Active permits are **never** released early on timeout while a native operation is still running. Completing operations transfer permits directly to the next live waiter without oversubscription and release deterministically on exceptions. | `apps/api/src/auth/password.service.ts`, `packages/config/src/server.ts` |
| **3** | **Dummy hash initialisation lifecycle** | Cached `dummyHashPromise` was never cleared on rejection; a transient error or overload during first initialisation would permanently poison all subsequent unknown-account timing-equalisation calls. | Replaced with single-flight `dummyHash` + `dummyHashInitPromise` that clears `dummyHashInitPromise = null` in `.catch()` so subsequent calls retry cleanly, emits safe diagnostic telemetry (`dummy_hash_init_failed`), and added `warmUpDummyHash()` invoked during `AuthModule.onModuleInit()`. | `apps/api/src/auth/password.service.ts`, `apps/api/src/auth/auth.module.ts` |
| **4** | **15-character password policy** | Minimum password length defaulted to `12` characters. | Updated proposed minimum password length to `15` Unicode codepoints across `packages/config` (`AUTH_MIN_PASSWORD_LENGTH=15`, schema floor `min(15)`), new-password DTOs (`registerRequestSchema`, `passwordResetRequestSchema`, `passwordChangeRequestSchema`), `.env.example`, `AUTHENTICATION_SPECIFICATION.md`, `DECISION_REGISTER.md`, and tests. Preserved `max 128` codepoints, `max 1024` UTF-8 bytes, no silent truncation, no arbitrary composition rules, no routine rotation, password-manager compatibility, and existing-credential verification compatibility (`loginRequestSchema`, `currentPassword`, `verifyPassword()` continue verifying existing legitimate shorter hashes). Argon2id `64 MiB / t=3 / p=1` remains the proposed local default subject to Linux deployment benchmarks. | `packages/config/src/server.ts`, `apps/api/src/auth/contracts/auth.contracts.ts`, `apps/api/src/auth/password.service.ts`, `.env.example`, docs |
| **5** | **Privacy-conscious Redis rate-limit identifiers** | Unkeyed SHA-256 of predictable emails/usernames/IPs is vulnerable to offline dictionary reversal if Redis memory leaks. | Replaced unkeyed SHA-256 with domain-separated `HMAC-SHA256(RATE_LIMIT_KEY_SECRET, "ps-rl-key-v2:" + control + ":" + dimension + ":" + normalizedSubject)` (`ps:rl:v2` key prefix). Validated `RATE_LIMIT_KEY_SECRET` (`>= 32` chars, strictly distinct from `SESSION_SECRET` in ALL environments, placeholder rejected in staging/production without leaking secret value, redacted in logger). Preserved canonical trim+lowercase normalization. Documented keys as **pseudonymised, not anonymous** and documented secret rotation effects (in-flight counters reset; prior keys expire via `PEXPIRE` within `<= 60m`). | `apps/api/src/auth/rate-limit.service.ts`, `packages/config/src/server.ts`, `packages/logger/src/redact.test.ts`, `.env.example`, `.github/workflows/ci.yml` |
| **6** | **Redis availability, bounded deadlines, malformed responses & global accounting** | Concurrent first requests could race `redis.connect()`; `eval()` lacked an explicit application-level deadline; Lua array validation used loose `Number(...)` coercions; bucket parameters were unvalidated; multi-control flows (`login` + `failed_password` / `session_create`) double-charged `global_auth`. | Implemented single-flight `ensureConnected()` with bounded connect deadline (`2000 ms`) + bounded command deadline (`2000 ms`, plus `ioredis` `connectTimeout`/`commandTimeout`). Added strict `validateRateLimitBucket()` (`RateLimitConfigurationError`) and strict integer/range validation of all 3 Lua return elements (malformed output fails closed with `RateLimitUnavailableError`). Enforced `global_auth -> ip -> account/session -> identifier` ordering so denied global/IP limits never allocate attacker-controlled `identifier` keys in Redis. Added `RateLimitRequestScope` (`createRequestScope()`) + `consumeControl()` and omitted `global_auth` by default on secondary in-request controls (`failed_password`, `session_create`) so one HTTP request consumes `global_auth` at most once. | `apps/api/src/auth/rate-limit.service.ts`, `apps/api/src/auth/auth.module.ts` |
| **7** | **Trusted proxy, CSRF, cookies & provider boundaries (incl. fail-closed MFA)** | Short `X-Forwarded-For` chains (`chain.length < trustedProxyHops`) fell back to index `0`; `CF-IPCountry` was trusted whenever `trustedProxyHops > 0`; `Origin: "null"` / `Sec-Fetch-Site: none` / multi-header cookie smuggling / simultaneous prod+dev cookies / missing Turnstile fields needed tightening; `Phase1CNoopMfaEvaluator` always returned `required: false` regardless of account MFA/staff status. | Hardened `resolveTrustedClientIp()` (falls back to `socket.remoteAddress` when `chain.length < trustedProxyHops`, case-insensitive headers & `::ffff:`), gated `resolveTrustedCountryApprox()` on explicit `TRUST_CLOUDFLARE_HEADERS=true` AND `trustedProxyHops > 0` (rejecting duplicates), hardened `CsrfService` (rejects `Origin: "null"`, path-smuggled origins, any `Sec-Fetch-Site !== "same-origin"`, added `verifyUnauthenticatedMutation` & `verifyAuthenticatedMutation`), hardened `CookieService` (`string \| string[]`, `16 KiB` cap, rejects duplicate or simultaneous `__Host-ps_session` + `ps_session_dev`), required `hostname`/`action`/`challenge_ts` in `TurnstileAntiBotProvider`, and replaced `Phase1CNoopMfaEvaluator` with fail-closed `Phase1CMfaBoundaryEvaluator` (`blocked_unimplemented`, `mfaSatisfied: false` whenever `isStaffAccount` or `hasEnrolledMfaFactor` is true; `verifyChallenge()` throws `MfaVerificationNotImplementedError`). | `apps/api/src/auth/client-ip.ts`, `apps/api/src/auth/csrf.service.ts`, `apps/api/src/auth/cookie.service.ts`, `apps/api/src/auth/providers/antibot.provider.ts`, `apps/api/src/auth/providers/security-boundaries.ts` |
| **8** | **Database connection regression check** | `AuthModule` previously constructed its own `createDb()` pool directly, risking duplicate API PostgreSQL pools as future feature modules are added; runtime config did not explicitly reject `postgres`/`retro_migrator` roles in production. | Moved single shared `createDb()` pool ownership (`APP_DB_HANDLE`) into `AppModule` (`max: 8`, `applicationName: "project-space-api"`, `search_path=app,pg_catalog`, Phase 1B-S `buildPostgresPoolConfig` verified TLS + optional `DATABASE_SSL_CA`/`DATABASE_SSL_CA_PATH`, single `onModuleDestroy` shutdown) and passed it to `AuthModule.forRoot(config, dbHandle)` (`AUTH_DB_HANDLE === APP_DB_HANDLE`). Added production runtime guard rejecting `postgres` and `retro_migrator` in `DATABASE_URL`. Zero connections made to hosted Supabase. | `apps/api/src/tokens.ts`, `apps/api/src/app.module.ts`, `apps/api/src/auth/auth.module.ts`, `packages/config/src/server.ts` |
| **9** | **Decision Register hygiene** | `AUTH-PASSWORD-POLICY` listed 12 chars; ensure all proposed decisions remain unapproved until owner confirmation. | Updated `AUTH-PASSWORD-POLICY` proposed default to `15` chars (Argon2id `64 MiB / t=3 / p=1` subject to Linux benchmarks), clarified configurable starting rate limits, and kept all product, vendor (`EMAIL-PROVIDER`, `ANTIBOT-PROVIDER`, `AGE-ASSURANCE-PROVIDER`), and provisional retention (`AUTH-TELEMETRY-RETENTION`) decisions strictly `Proposed`/`Unset`. | `docs/DECISION_REGISTER.md` |

---

## 2. Changed Files (`27` code/config/doc files in `7813be7` + report/progress update)

- **Configuration & CI:** `.env.example`, `.github/workflows/ci.yml`, `packages/config/src/server.ts`, `packages/config/src/server.test.ts`, `packages/logger/src/redact.test.ts`, `apps/worker/src/bootstrap.test.ts`, `apps/api/src/health.test.ts`
- **API & Auth Primitives:** `apps/api/src/tokens.ts`, `apps/api/src/app.module.ts`, `apps/api/src/auth/auth.module.ts`, `apps/api/src/auth/password.service.ts`, `apps/api/src/auth/rate-limit.service.ts`, `apps/api/src/auth/contracts/auth.contracts.ts`, `apps/api/src/auth/client-ip.ts`, `apps/api/src/auth/csrf.service.ts`, `apps/api/src/auth/cookie.service.ts`, `apps/api/src/auth/providers/antibot.provider.ts`, `apps/api/src/auth/providers/security-boundaries.ts`, `apps/api/src/auth/security-events.ts`
- **Tests:** `apps/api/src/auth/auth.primitives.test.ts`, `apps/api/src/auth/rate-limit.test.ts`, `apps/api/src/auth/rate-limit.integration.test.ts`
- **Documentation:** `docs/AUTHENTICATION_SPECIFICATION.md`, `docs/AUTHENTICATION_THREAT_MODEL.md`, `docs/DECISION_REGISTER.md`, `docs/PHASE_1C_IMPLEMENTATION_PLAN.md`, `docs/REQUIREMENTS_CATALOGUE.md`, `docs/DEVELOPMENT_PROGRESS.md`, `docs/PHASE_1C1_HARDENING_REPORT.md`

---

## 3. New Regression Tests & Verification Results

### New Targeted Regression Tests Added
- **Password & Argon2id (`apps/api/src/auth/auth.primitives.test.ts` — `16` tests):**
  - 11 hostile/excessive/malformed PHC test vectors (`m=4194304`, `m=1024`, `t=999`, `p=64`, `argon2i`, `v=16`, overflowing ints, padded base64, short salt, short digest, `>512` chars) proven via spy never to reach native `verify()` while recording hash-free diagnostics.
  - Hardened `BoundedSemaphore` concurrency cap, `queue_full`, `queue_timeout` without releasing active permits, direct permit transfer, exception permit release, and full recovery.
  - Dummy hash init failure recovery, single-flight concurrent deduplication, and `warmUpDummyHash()` reuse.
  - 15-char new-password policy vs. legacy 12-char existing-credential verification compatibility across `PasswordService` and Zod DTOs.
  - Short `X-Forwarded-For` chain fallback, `TRUST_CLOUDFLARE_HEADERS` opt-in & duplicate rejection, strict `Origin: "null"` / path-smuggling / `Sec-Fetch-Site: same-site|none`, multi-header & mixed prod/dev cookie smuggling, strict Turnstile required fields, fail-closed `Phase1CMfaBoundaryEvaluator`, and single shared API DB pool + verified Phase 1B-S TLS pool config.
- **Rate Limiting Unit (`apps/api/src/auth/rate-limit.test.ts` — `5` tests):**
  - Domain-separated HMAC-SHA256 keying, secret separation & rotation, strict bucket & ordering validation, 11 malformed Lua response payloads, bounded command timeout, and single-charge `RateLimitRequestScope`.
- **Rate Limiting Real Redis Integration (`apps/api/src/auth/rate-limit.integration.test.ts` — `6` tests):**
  - 10 concurrent first requests on a cold `lazyConnect: true` Redis client (no connection race).
  - Concurrent normalization & exact limits.
  - Global ceiling halting BEFORE attacker-controlled `identifier` key allocation (`redis.exists(floodedKey) === 0`) + single-charge `global_auth` (`ZCARD === 1` across `login` + `failed_password` + `session_create`).
  - Sliding-window expiry, malformed Lua rejection, bounded timeout, and outage fail-closed + recovery.
- **Config & Logger (`packages/config/src/server.test.ts` — `10` tests; `packages/logger/src/redact.test.ts` — `4` tests):**
  - `RATE_LIMIT_KEY_SECRET` separation from `SESSION_SECRET`, staging/prod placeholder rejection without secret leakage, `AUTH_MIN_PASSWORD_LENGTH=15` floor, Argon2id verify cap ordering, production `postgres`/`retro_migrator` runtime DB role rejection, and logger redaction of `rateLimitKeySecret`/`RATE_LIMIT_KEY_SECRET`.

### Automated Verification Summary
- `pnpm format:check`: **PASS**
- `pnpm typecheck`: **PASS** (`17/17`)
- `pnpm lint`: **PASS** (`0` warnings)
- `pnpm test`: **PASS** (`89` unit tests: `db` 49, `api` 22, `config` 10, `logger` 4, `branding` 1, `sandbox-renderer` 1, `worker` 1, `web` 1)
- `pnpm test:api:integration` (local Redis 7.4): **PASS** (`6/6`)
- `pnpm test:db:integration` (local disposable PostgreSQL via `retrosocial_test`): **PASS** (`26/26` across 6 suites)
- `pnpm build`: **PASS** (`11/11` packages)
- `pnpm security:audit`: **PASS** (`total=3, approved_high_critical=0, unapproved_high_critical=0, expired_exceptions=0, moderate_or_low=3`)
- `pnpm security:secrets`: **PASS** (`Gitleaks v8.28.0`, git history + working tree, `0` leaks)
- **Remote GitHub Actions CI ([Run #48288350837](https://github.com/asimeo1/Project-Space/actions/runs/48288350837)):**
  - `verify`: **SUCCESS** (`0` annotations)
  - `Database Integration (PostgreSQL 16.6)`: **SUCCESS** (`0` annotations)
  - `Database Integration (PostgreSQL 17.12)`: **SUCCESS** (`0` annotations)
  - `API Auth Rate-Limit Integration (Redis 7.4)`: **SUCCESS** (`0` annotations)

---

## 4. Remaining Limitations

1. **Primitive-only stage (expected by Stop Gate):** HTTP auth controllers, NestJS `AuthGuard`/`CsrfGuard`/`RateLimitGuard`, `16 KiB` body parser enforcement, and response security headers (`Cache-Control: no-store`, `Referrer-Policy: no-referrer`) are documented in `docs/AUTHENTICATION_SPECIFICATION.md` §7 and deferred to Stages 1C.2–1C.3.
2. **Linux Argon2id tuning:** Current Argon2id benchmarks (`64 MiB / t=3 / p=1` = `137.2 ms` mean) were measured on `darwin/arm64` Node 22.14.0; production sizing remains subject to realistic Linux deployment container benchmarks.
3. **Unresolved external vendors & legal retention:** `EMAIL-PROVIDER`, `ANTIBOT-PROVIDER`, `AGE-ASSURANCE-PROVIDER`, and `AUTH-TELEMETRY-RETENTION` remain `Proposed`/`Unset` pending owner & privacy/legal confirmation.
4. **Moderate/low transitive advisories:** `3` moderate/low advisories remain (`0` critical, `0` high, `0` expired exceptions).

---

## 5. Proposed Decisions Requiring Owner Approval (`docs/DECISION_REGISTER.md`)

All remain `Proposed` or `Unset` — none have been marked `Accepted`:
- `AUTH-PASSWORD-POLICY` (`Proposed`): 15-char min (new passwords), 128-char / 1024-byte max, no mandatory composition, Argon2id `64 MiB / t=3 / p=1` (subject to Linux benchmarks).
- `AUTH-USERNAME-POLICY` (`Proposed`): 3–32 ASCII `[a-zA-Z0-9_]`; Unicode display names.
- `AUTH-LOGIN-IDENTIFIER` (`Proposed`): Username or email.
- `AUTH-SESSION-DURATIONS` (`Proposed`): 7d idle / 30d absolute (restricted appeals 2h / 24h).
- `AUTH-REMEMBER-ME` (`Proposed`): No separate toggle initially.
- `AUTH-EMAIL-VERIFICATION-POLICY` (`Proposed`): Mandatory before normal activation.
- `ANTIBOT-PROVIDER` (`Unset`): Cloudflare Turnstile recommended candidate.
- `EMAIL-PROVIDER` (`Proposed`): Postmark recommended candidate.
- `AGE-ASSURANCE-PROVIDER` (`Unset`): DOB + server calc minimum; vendor TBD.
- `AUTH-ACCOUNT-ELIGIBILITY` (`Proposed`): Suspended -> restricted appeal access only when implemented; Terminated -> no ordinary platform access.
- `AUTH-STEP-UP-WINDOW` (`Proposed`): 15 minutes.
- `AUTH-TELEMETRY-RETENTION` (`Unset`): Provisional `365d` security events / `30d` expired sessions pending privacy/legal review.
- `AUTH-RATE-LIMITS` (`Proposed`): Configurable starting thresholds across all 9 controls + `600/min` global ceiling.
- `AUTH-UI-FINAL-DESIGN` (`Proposed`): 80% classic / 20% modern refinement.
