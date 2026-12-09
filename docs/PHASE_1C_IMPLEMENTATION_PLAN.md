# Phase 1C — Authentication Implementation Plan

**Baseline:** `v0.1.0-foundation` (`5339366b68b3ad95db30b365c443fb1818399ae7`)  
**Feature Branch:** `phase-1c-authentication`  
**Standing Gates:** `PUBLIC_REGISTRATION_ENABLED=false`, local isolated infrastructure only, zero hosted Supabase mutations without explicit owner approval, zero paid purchases.

---

## Stage Breakdown & Review Gates

### Stage 1C.1 — Architecture, Security Primitives, Contracts & Local Test Infra (**Current Stage — Revision 1 Hardened**)
- **Deliverables:**
  - `packages/config/src/server.ts`: Phase 1C auth config schema (15-char proposed min password, Argon2id verify cost caps, `RATE_LIMIT_KEY_SECRET` distinct from `SESSION_SECRET`, `TRUST_CLOUDFLARE_HEADERS`) + fail-closed staging/production validation.
  - `packages/logger/src/index.ts`: extended redaction for Argon2id PHC hashes, token URLs, session cookies, secrets, and DOB keys.
  - `apps/api/src/request-id.middleware.ts`: `SAFE_REQUEST_ID_RE` sanitization.
  - `apps/api/src/app.module.ts` & `apps/api/src/auth/`: single shared PostgreSQL pool (`APP_DB_HANDLE === AUTH_DB_HANDLE`), `AuthModule`, `PasswordService` (Argon2id v19 + strict pre-verify PHC bounds + hardened `BoundedSemaphore` with bounded queue wait + recoverable single-flight dummy init + startup warmup + `synthetic_disabled` block), `TokenService`, `CookieService` (`__Host-`, multi-header & mixed-cookie smuggling rejection), `CsrfService` (unauthenticated & authenticated mutation helpers), `identity-policy.ts`, `client-ip.ts` (short-XFF & explicit CF-header trust), `redirect.ts`, strict Zod request/response contracts, 18 allowlisted `auth.*` security event schemas, Redis Lua `AuthRateLimitService` (HMAC-SHA256 pseudonymised keys, single-flight lazy connect, bounded deadlines, strict Lua parsing, global-before-identifier ordering, single-charge `RateLimitRequestScope`, fail-closed outage), and provider boundaries (`AntiBotProvider`, `EmailDeliveryProvider` + Mailpit, `BreachedPasswordChecker`, `AgeAssuranceProvider`, fail-closed `Phase1CMfaBoundaryEvaluator`).
  - `docker-compose.yml` (`mailpit` on `127.0.0.1:1025/8025`), `scripts/benchmark-argon2.mjs`, CI Redis service, comprehensive unit + real Redis integration tests.
  - Documentation & traceability: `AUTHENTICATION_SPECIFICATION.md`, `PHASE_1C_IMPLEMENTATION_PLAN.md`, `AUTHENTICATION_THREAT_MODEL.md`, `PHASE_1C1_HARDENING_REPORT.md`, updated `REQUIREMENTS_CATALOGUE.md`, `REQUIREMENTS_TRACEABILITY.md`, `DECISION_REGISTER.md`, `API_SPECIFICATION.md`, `DATABASE_SCHEMA.md`, `DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`, `DEVELOPMENT_PROGRESS.md`.
- **Exclusions:** Zero functional registration/login/recovery endpoints, zero final frontend UI, zero DB migrations, zero hosted DB changes.
- **Stop gate:** Deliver Stage 1C.1 completion report + SHA-256 verified review archive and await owner approval.

### Stage 1C.2 — Registration, Login & Session Management (**Gated — Pending 1C.1 Approval**)
- Local-only forward migration `0004_phase1c_auth_enhancements.sql` (`sessions.session_scope`, `sessions.last_reauthenticated_at`, `sessions.country_approx`, `sessions.device_summary`; `account_tokens` `'email_change_verification'` purpose; worker expired-session cleanup boundary without `token_hash` visibility).
- Implement `/v1/auth/register`, `/v1/auth/login` (10-step pipeline), `/v1/auth/logout`, `/v1/auth/logout-all`, `/v1/auth/session`, `/v1/auth/sessions`, `DELETE /v1/auth/sessions/:sessionId`.
- Real PG 16/17 + Redis integration tests (duplicate registration races, fixation/rotation, immediate revocation, underage/suspended rejection, role boundaries).

### Stage 1C.3 — Email Verification, Password Recovery & Account Security Ops (**Gated — Pending 1C.2 Approval**)
- Implement `/v1/auth/email/verify`, `/v1/auth/email/resend`, `/v1/auth/password/forgot`, `/v1/auth/password/reset`, `/v1/auth/password/change`, `/v1/auth/email/change`, `/v1/auth/email/change/confirm`.
- Implement transactional outbox email dispatcher in `apps/worker` (idempotency keys, exponential retry, dead-letter status, Mailpit verification).
- Real PG + Redis + Mailpit integration tests (concurrent verification/reset races, immutable email binding, token-purpose confusion, all-session revocation).

### Stage 1C.4 — Classic Retro Authentication Frontend & Account Security UI (**Gated — Pending 1C.3 Approval**)
- Implement classic ~2005 social network interfaces in `apps/web` per `DESIGN_SYSTEM.md` & `.cursor/rules/design.mdc`: homepage-integrated compact login + `/login`, `/register`, `/verify-email` (5 states), `/forgot-password`, `/reset-password` (5 states), `/account/security` (overview, password change, email change, sessions), and all 7 restricted account state views.
- Frontend tests: form validation, keyboard navigation, WCAG AA / `axe` accessibility, loading/error states, mobile stacking, and auth flows.

### Stage 1C.5 — Integration Testing & Authentication Security Audit (**Gated — Pending 1C.4 Approval**)
- Execute all 16 API security scenarios against real PG 16.6, PG 17.12, Redis 7.4, and Mailpit.
- Verify Argon2id concurrency & pool budgets, full CI gates, and deliver final Phase 1C completion report + review archive.

---

## Requirement Traceability Matrix (Phase 1C)

| Requirement ID | Stage | Primary Source Files | Security Controls | Automated Verification |
|---|---|---|---|---|
| `REQ-AUTH-101` | 1C.1 | `packages/config/src/server.ts`, `apps/api/src/auth/auth.module.ts` | Fail-closed `PUBLIC_REGISTRATION_ENABLED=false`, prod config checks, zero 3rd-party auth | `packages/config/src/server.test.ts`, `apps/api/src/auth/auth.primitives.test.ts` |
| `REQ-AUTH-102` | 1C.1 | `apps/api/src/auth/password.service.ts`, `scripts/benchmark-argon2.mjs` | Argon2id v19, CSPRNG salt, rehash, concurrency semaphore, `synthetic_disabled` block | `apps/api/src/auth/auth.primitives.test.ts` |
| `REQ-AUTH-103` | 1C.1 | `apps/api/src/auth/token.service.ts`, `cookie.service.ts`, `csrf.service.ts`, `client-ip.ts`, `redirect.ts` | 256-bit tokens, SHA-256 digests, `__Host-` cookies, HMAC CSRF, safe redirects, trusted proxy IP | `apps/api/src/auth/auth.primitives.test.ts` |
| `REQ-AUTH-104` | 1C.1 | `apps/api/src/auth/identity-policy.ts`, `packages/db/src/identity.ts` | Strict ASCII NFKC anti-confusable usernames, reserved/impersonation blocklist, canonical email | `apps/api/src/auth/auth.primitives.test.ts` |
| `REQ-AUTH-105` | 1C.1 | `apps/api/src/auth/rate-limit.service.ts` | Atomic Redis Lua sliding window (9 controls + global), hashed keys, fail-closed on outage | `apps/api/src/auth/rate-limit.test.ts`, `apps/api/src/auth/rate-limit.integration.test.ts` |
| `REQ-AUTH-106` | 1C.1 | `apps/api/src/auth/providers/*.ts`, `docker-compose.yml` | Provider interfaces, local-only guards, fail-closed unconfigured prod adapters, Mailpit | `apps/api/src/auth/auth.primitives.test.ts` |
| `REQ-AUTH-107` | 1C.1 | `apps/api/src/auth/security-events.ts`, `packages/logger/src/index.ts`, `docs/AUTHENTICATION_THREAT_MODEL.md` | 18 `.strict()` allowlisted event schemas, logger PHC/token/cookie/DOB redaction | `apps/api/src/auth/auth.primitives.test.ts`, `packages/logger/src/redact.test.ts` |
| `REQ-AUTH-108` | 1C.2 | `apps/api/src/auth/register.service.ts` (planned) | 16+ server gate, fail-closed minor defaults, consent recording, race safety | Planned PG 16/17 integration tests |
| `REQ-AUTH-109` | 1C.2 | `apps/api/src/auth/login.service.ts` (planned) | 10-step pipeline, timing mitigation, progressive backoff, eligibility & appeals scope | Planned API + PG + Redis tests |
| `REQ-AUTH-110` | 1C.2 | `apps/api/src/auth/session.service.ts` (planned) | Authoritative PG session lookup, rotation, immediate single/all revocation | Planned PG integration tests |
| `REQ-AUTH-111` | 1C.3 | `apps/api/src/auth/email-verification.service.ts` (planned), `apps/worker` | POST-only confirmation, immutable email binding, outbox delivery | Planned PG + Mailpit integration tests |
| `REQ-AUTH-112` | 1C.3 | `apps/api/src/auth/password-recovery.service.ts` (planned) | Generic response, single-use hashed token, all-session revoke, no auto-login | Planned PG + Mailpit integration tests |
| `REQ-AUTH-113` | 1C.3 | `apps/api/src/auth/account-security.service.ts` (planned) | Step-up password change, verified two-step email change + alert | Planned PG + Mailpit integration tests |
| `REQ-AUTH-114` | 1C.4 | `apps/web/src/app/(auth)/**` (planned) | Classic ~2005 retro UI, WCAG AA, 7 restricted states | Planned frontend + axe tests |
| `REQ-AUTH-115` | 1C.5 | `apps/api/src/auth/*.security.test.ts` (planned) | 16 security scenarios, PG 16/17 + Redis + Mailpit CI | Planned full Phase 1C audit suite |
