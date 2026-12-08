# Phase 1 Implementation Plan

**Status:** Prepared — **PAUSED** until owner approval after revision-1 review.  
**Do not start coding Phase 1 until explicit ACK.**

Internal codename: Project Space. Public brand unset.

## Goals

Runnable foundation: identity, sessions, RBAC, age eligibility, security logging, rate limits, CI, basic admin shell.  
**No** public UGC, Profile Studio, messaging, or full moderation engine.

## Milestones (independently testable)

### 1A — Engineering foundation
- Wire NestJS `apps/api`, Next.js `apps/web`, worker bootstrap
- Commit `pnpm-lock.yaml`; reproducible `pnpm install --frozen-lockfile`
- ESLint, Prettier, Vitest, TypeScript project refs
- Config validation module (reject `local_dev_only_*` when `APP_ENV=production`)
- CI workflow: install, typecheck, lint, unit, build, secret scan, dependency audit
- **Gate:** CI green on empty/smoke tests; lockfile committed

### 1B — Database foundation
- Drizzle schema v1: users, emails, credentials, sessions, tokens, mfa, roles/permissions, security_events, branding_config, legal_consent, age_assurance, privacy_settings stub, audit_logs
- FKs, uniques, checks; migrations
- Transaction helpers
- **Gate:** Migration applies on empty Postgres in CI; rollback/forward tested

### 1C — Authentication
- Opaque server sessions per `AUTHENTICATION_ARCHITECTURE.md`
- Register/login/logout; CSRF; Argon2id
- Email verification + password reset (hashed single-use tokens)
- Session list/revoke; invalidate all on password change
- Enumeration-resistant responses; login lockout basics
- **Gate:** Auth e2e + token reuse tests + CSRF tests pass

### 1D — Permissions & staff security
- Deny-by-default permission keys; role bundles
- Owner bootstrap CLI (no public admin register)
- Staff invites; prevent self-promotion / over-delegation
- Mandatory staff MFA + recovery codes
- Step-up auth hooks for sensitive actions (stub OK if enforced on admin routes)
- **Gate:** Unauthorized role assignment fails; staff without MFA blocked; bootstrap audited

### 1E — Account safety
- Server 16+ rejection; age_band + age_assurance_status
- Minor protective defaults on create (privacy/indexing/showcase flags)
- Security event logging with trusted-proxy IP handling
- Rate limits: register/login/reset/verify/admin
- **Gate:** Under-16 rejected; minor defaults asserted; rate limit 429s; IP spoofing via headers ignored without trusted proxy

### 1F — Administrator foundation
- Protected `/admin` shell (real zero metrics OK)
- Basic user lookup permission-scoped
- Audit log for admin actions (tamper-evident approach documented)
- Restricted appeals auth surface stub for suspended users
- **Gate:** Permission matrix tests; audit rows written; no fabricated metrics

### 1G — Foundation audit
- Integration suite for Phase 1 acceptance criteria
- Log redaction tests (no passwords/tokens/MFA secrets)
- Docs/progress/traceability update
- Package notes for external re-review if requested
- **Gate:** All Phase 1 acceptance criteria checked; owner ACK before Phase 2

## Phase 1 acceptance criteria (aggregate)

From audit + auth architecture:

1. Register/login/logout/verify/reset work  
2. Argon2id only; secrets redacted from logs/admin  
3. Opaque sessions; idle+absolute expiry; revoke works  
4. Password change/reset revokes all sessions  
5. Token reuse rejected (verify + reset)  
6. CSRF enforced on cookie-authenticated writes  
7. Account enumeration resistance on login/reset  
8. Under-16 rejected server-side  
9. Minor protective defaults applied  
10. Staff MFA mandatory for admin  
11. Owner bootstrap secure; no public admin signup  
12. Deny-by-default RBAC; no self-promotion  
13. Rate limits on auth endpoints  
14. Trusted proxy IP handling correct  
15. CI: lockfile, typecheck, lint, unit, integration, migrations, authz, vuln/secret scan, build  
16. Branding via central config  
17. No fake moderation/analytics  

## Explicitly out of Phase 1

Profile Studio, sandbox hardening implementation, feed, forums, messaging, Stripe, XP economy, full moderation/AI providers, production WAF tuning.

## Security timing (P0-11)

Phase 1 includes foundational rate limits + secure config + security logging.  
Phase 2 expands social rate limits and moderation queues.  
Each later phase secures new endpoints as built.  
Phase 12 = production hardening/validation, not first security.
