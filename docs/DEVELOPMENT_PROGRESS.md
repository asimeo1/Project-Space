# Development Progress

## Current phase

**Phase 1C (Stages 1C.1–1C.5) — Complete Authentication, Email Verification, Password Recovery, Account Security, Worker Outbox Dispatcher, Retro Frontend & Security Audit** implemented on branch `phase-1c-authentication` (local development & CI only; `PUBLIC_REGISTRATION_ENABLED=false` default and forbidden outside isolated local dev; local forward migrations `0004_phase1c2_auth_sessions.sql` and `0005_phase1c3_email_change_tokens.sql` never executed against hosted Supabase; hosted Supabase untouched; provisional vendor/policy decisions remain `Proposed`/`Unset`) → **stopped at Phase 1C completion gate awaiting owner review before Phase 1D**.

## Status board

| Phase | Status | Notes |
|---|---|---|
| 0 — Architecture and planning | **Complete** | Revision-1 accepted; `docs/ORIGINAL_MASTER_SPECIFICATION.md` preserved verbatim |
| 1A — Engineering foundation | **Complete** | Monorepo, tooling, CI gates, design/security scaffolding closed at `32cea74` |
| 1B — Database foundation | **Complete** | Drizzle schema (26 tables), migrations `0000`–`0002`, Revision 1 & Revision 2 hardening verified on `phase-1b-database-foundation` (`bef2b6d`) |
| 1B-S Stage A — Infrastructure hardening | **Complete** | Dedicated `app` schema (`0003`), verified TLS (`sslmode=verify-full` + Root CA), mandatory hosted migration identity policy, PG 16.6 + 17.12 CI matrix (`9149103`) |
| 1B-S Stage B — Hosted infrastructure integration | **Complete & Approved** | Hosted Supabase PG `17.12` (`tiwkuxgetostpherkpsp`) bootstrapped, migrated (`0000`–`0003`), locked down, verified via 4-role probes + TLS + isolated PG 17.12 `pg_dump`/`pg_restore` drill; Stage B archive `e8ce222f…` approved (`406c299`, CI run `48265565947`) |
| Foundation merge and release | **Complete** | Merged into `main` (`5339366`), CI run `48276969756` green with 0 warnings, tagged `v0.1.0-foundation` |
| 1C.1 — Auth architecture & security primitives | **Complete (controlled local dev)** | Baseline `0890de3118e7d2952479a39af7ea63ae6593e111` (CI run `48288874366`) |
| 1C.2 — Functional registration, login & session management | **Complete (self-reviewed & hardened)** | Provisionally accepted (`53ba62a`, CI run `48304706269`); targeted self-review fixed phantom `ip:unknown` rate-limit bucket, moved Redis rate-limit I/O outside PG `FOR UPDATE` TX, added cookie-smuggling logging on login/logout, and enforced strict `Content-Type` on non-empty auth bodies |
| 1C.3 — Email verification, password recovery, account security & worker outbox | **Complete (local dev & CI)** | Local forward migration `0005_phase1c3_email_change_tokens.sql` (`0` runtime privilege changes); AES-256-GCM sealed outbox envelopes (`@retro-social/db/client`); `EmailVerificationService`, `PasswordRecoveryService`, `AccountSecurityService`; `apps/worker` `AuthOutboxEmailDispatcher` running strictly under `retro_worker_runtime` against Mailpit |
| 1C.4 — Classic ~2005 retro authentication frontend | **Complete (local dev & CI)** | Classic ~2005 pages (`/`, `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/account/security`), all 7 restricted account states, same-origin `/api/auth/*` HttpOnly cookies + in-memory CSRF (zero `localStorage`/`sessionStorage`), semantic landmarks & WCAG focus/reduced-motion CSS, Next.js production build verified |
| 1C.5 — End-to-end integration & security audit | **Complete — awaiting owner review** | Full API + worker + DB + web integration and security audit verified locally and on GitHub Actions PG 16.6 + 17.12 + Redis 7.4 + Mailpit matrix; Argon2id benchmark re-verified; **stopped at Phase 1C gate** |
| 1D — RBAC and staff MFA | **Pending** | Queued after Phase 1C |
| 1E — Account safety | **Pending** | Queued after Phase 1D |
| 1F — Admin portal foundation | **Pending** | Queued after Phase 1E |
| 1G — Foundation security audit | **Pending** | Queued after Phase 1F |
| Blogs requirements addendum | **Documentation accepted for planning** | `docs/BLOGS_SPECIFICATION.md` preserved verbatim (16 sections, 41 proposed categories, 66 `REQ-BLOG*` IDs; not implemented) |
| 2–13 | **Not started** | Phase 2 safety precedes public UGC/messaging/communities |

## Approved hosted database architecture

- **Target:** Supabase managed PostgreSQL `17.12` (`tiwkuxgetostpherkpsp`, West EU Ireland, Micro compute, Supavisor Session pooler on port `5432`, Data API disabled, zero paid add-ons).
- **Schema isolation:** All **26** Project Space application tables (`119` constraints, `72` indexes) reside in dedicated schema `app`; migration journal (`drizzle.__drizzle_migrations`, `4` rows) resides in dedicated schema `drizzle`; `public` holds **0** Project Space tables.
- **Transport & migration safety:** `node-postgres` connections enforce `sslmode=verify-full` with Supabase Root 2021 CA pinning (`buildPostgresPoolConfig()`). `applyMigrations()` enforces the authoritative hosted identity policy (`strictMigratorPrivileges: true`, `HOSTED_MIGRATOR_ROLE_RE = /^retro_migrator$/`), rejecting `postgres`, privileged roles, runtime/ops roles, transaction pooler port `6543`, and unverified TLS before any DDL.
- **Role boundaries (all `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`, `NOINHERIT`, `search_path = app, pg_catalog`, `0` effective privilege leaks to `PUBLIC`/`anon`/`authenticated`/`service_role`):**
  - `retro_migrator`: DDL owner of `app` and `drizzle` schemas and objects; no `CREATE`/`USAGE` on `public` post-migration.
  - `retro_api_runtime`: least-privilege DML on `app` tables; cannot execute DDL or mutate/delete append-only audit/security logs.
  - `retro_worker_runtime`: column-level grants (`REV1-03`) scoped to job/outbox processing; denied credential, session token hash, and user PII columns.
  - `retro_ops_readonly`: `default_transaction_read_only = on`, `statement_timeout = '10s'`, non-PII operational read-only inspection only.
- **Committed migration history (`drizzle.__drizzle_migrations`):**
  1. `0000_famous_mongoose` — `0fc74099c435be0012f40dec412a8c35699969d02b8ad49a7432345dc4499245`
  2. `0001_phase1b_rev1_hardening` — `a41ffccea088b774f21d4cfd566799b3201df5ab3a070a7af3be8b5c305f8b2c`
  3. `0002_phase1b_rev2_hardening` — `ddb7b007ff9e59fff1fdf2fb5af9a5e6d3b9335c5aa704d2fecd2ce338501637`
  4. `0003_phase1bs_app_schema` — `bcb5ddb9d6258caa68ebd71610b52a951dfac75c57215e400d0981bf573fdcd4`

## Owner-confirmed foundation security hygiene

- Supabase `postgres` administrator password rotated (owner-confirmed); `STAGE_B_BOOTSTRAP_DATABASE_URL` removed from local `~/.config/project-space/stage-b.env`.
- Cursor Supabase OAuth authorisation revoked in Supabase Account Settings (owner-confirmed).
- Supabase MCP connections disabled (`"supabase"` removed from `~/.cursor/mcp.json`, `plugin-supabase-supabase` disabled by owner).
- GitHub Actions CI run `48265565947` manually verified by owner prior to merge; Node.js 20 GitHub Actions deprecation warnings resolved via SHA-pinned Node 24 action releases (`actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1, `actions/setup-node` v7.2.0) while preserving application runtime Node.js `22.14.0` and all security gates.

## Remaining infrastructure limitations (pre-production requirements)

The following items are tracked as future pre-production requirements and are **not** blockers for local Phase 1C authentication development:

1. Production-grade backup retention and recovery objectives (RPO/RTO).
2. Restore verification including role ownership and privilege reconstruction (Stage B drill verified schema/data/constraints with `--no-owner --no-privileges`).
3. Separate production and staging infrastructure before public launch.
4. Hosted Redis and object storage.
5. Email delivery provider.
6. Age-assurance provider.
7. MFA encryption and key management.
8. Remaining moderate and low dependency advisories (0 critical, 0 high).

## Session log

| Date | Summary |
|---|---|
| 2026-12-09 | Phase 0 docs + scaffold + review packages |
| 2026-12-09 | Phase 0 audit corrections revision-1 |
| 2026-12-09 | Phase 0 approved; Phase 1A authorized and implemented; stop before 1B |
| 2026-12-09 | Phase 1A final verification: dependency security review, overrides, docs, GitHub/CI |
| 2026-12-09 | Phase 1A approved; Phase 1B authorised; security remediation register; db foundation implemented |
| 2026-12-09 | Phase 1B docs completion: incorporated complete 16-section Blogs specification addendum (`BLOGS_SPECIFICATION.md`, 66 `REQ-BLOG*` IDs, 41 categories, Decision Register, roadmap) |
| 2026-12-09 | Phase 1B Revision 1: resolved all 11 external audit findings (`P1B-01`..`P1B-11`) — fail-closed DB/seed guards, safe reset/rebuild, advisory-locked migrations, forward migration `0001`, deterministic age-state model, auth/audit/outbox invariants, live PostgreSQL least-privilege roles, ESLint/dep-graph boundaries, pinned Gitleaks + expiring dependency security gate, 48 unit + 19 PG integration tests |
| 2026-12-09 | Phase 1B Revision 2 (Final Targeted Hardening): resolved all 6 residual findings (`REV1-01`..`REV1-06`) — forward migration `0002` (boolean JSONB & policy age CHECKs, `verified_assurance_record_id` composite FK, free-form event field CHECKs), dual prod+full strict dependency gate, column-level PostgreSQL worker/ops role hardening & elevated-role refusal, advisory-locked deadlock-free reset+rebuild & URL option allowlist + non-superuser CI role, 52 unit + 21 PG integration tests, complete archive with `pnpm-lock.yaml` |
| 2026-12-09 | Phase 1B-S Stage A (Local Hardening): implemented Option A dedicated PostgreSQL `app` schema via forward migration `0003_phase1bs_app_schema.sql` (preserving `0000`–`0002` untouched), hardened `db-guard.ts` against all Supabase direct/pooler/domain/project-ref/IP/override bypasses, implemented verified `node-postgres` TLS helper (`tls.ts` enforcing `sslmode=verify-full` + optional Root CA pinning), upgraded `@retro-social/config` to `zod@4.6.7` (0 critical / 0 high / 0 active exceptions), prepared Supabase-safe hosted role, migration, and logical backup/restore procedures (`docs/PHASE_1BS_STAGE_A_REPORT.md`). Zero hosted Supabase modifications executed. |
| 2026-12-09 | Phase 1B-S Stage A Revision 1 (Targeted Correction): fixed `pg@8.23.1` `connectionString` TLS override via authoritative `buildPostgresPoolConfig()` + real SSLRequest TLS handshake tests; fixed deterministic `search_path` + `schemaExists()` pre-check in `migrate.ts` verified directly under restricted `retro_migrator` (fresh `0000->0003`, upgrade `0002->0003`, post-`0003`); added 12-dimension `pg_catalog` `0002`-vs-`0003` diff; added PostgreSQL `17.12` (exact hosted match) alongside `16.6` in CI matrix; recorded live read-only MCP findings (`tiwkuxgetostpherkpsp`), corrected unexecuted Stage B.1/B.2 SQL (`PUBLIC`/`anon`/`authenticated`/`service_role`/`pg_default_acl`), and documented MCP decommissioning before sensitive data. Zero hosted modifications executed. |
| 2026-12-09 | Phase 1B-S Stage A Revision 2 (Final Pre-Deployment Corrections): resolved `P1BS-R1-01` (per-migration `syncMigrationSearchPath()` switching to `app, pg_catalog` immediately after `0003` within a single fresh `0000->0004` batch, verified by unqualified `CREATE TABLE` integration test), resolved `P1BS-R1-02` (fail-closed `resolveMigrationExecutionPolicy()` + live `strictMigratorPrivileges` verification wired into `migrate-cli.ts` and `applyMigrations()` rejecting wrong DB, port `6543`, missing TLS/CA, `postgres`, privileged roles, and runtime/ops roles before any DDL), and tightened unexecuted Stage B.1/B.2 SQL with global+schema default-ACL revocations, transactional temporary `SET` memberships, bidirectional `pg_auth_members`, and effective `has_*_privilege` verification. Zero hosted modifications executed. |
| 2026-12-09 | Phase 1B-S Stage B (Controlled Supabase Infrastructure Deployment): created `phase-1bs-stage-b-integration` from `9149103`, enforced authoritative `policy.verifyIdentity` directly inside `applyMigrations()`, completed read-only preflight on `tiwkuxgetostpherkpsp` (PG `17.12`), obtained Owner Gate 1 & Gate 2 approvals, executed Stage B.1 bootstrap (`app`/`drizzle` + 4 `retro_*` roles + global/schema default-ACL lockdown), Stage B.2 migrations (`0000`–`0003` as `retro_migrator` over `sslmode=verify-full` + Root CA: 26 `app` tables, 0 `public` tables, 119 constraints, 4 migration hashes), Stage B.3 lockdown (0 effective privilege leaks across `PUBLIC`/`anon`/`authenticated`/`service_role`, live 4-role negative probes verified), and Stage B.4 connectivity/session-affinity/advisory-lock checks + isolated local PG 17.12 `pg_dump`/`pg_restore` drill (`26|4|119`). Published `docs/PHASE_1BS_STAGE_B_REPORT.md` and `project-space-phase-1bs-stage-b-review.zip`. |
| 2026-12-09 | Foundation Closure & `main` Integration (`v0.1.0-foundation`): recorded owner-confirmed security hygiene (rotated `postgres` admin password, revoked Cursor Supabase OAuth, disabled Supabase MCP, manually verified CI run `48265565947`), updated GitHub Actions (`actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1, `actions/setup-node` v7.2.0, SHA-pinned on Node 24) without changing application runtime Node `22.14.0`, documented remaining pre-production infrastructure limitations, ran full verification suite, merged `phase-1bs-stage-b-integration` into `main` via `--no-ff`, verified remote CI on `main`, and tagged `v0.1.0-foundation`. Stopped before Phase 1C. |
| 2026-12-09 | Phase 1C Stage 1C.1 (Authentication Architecture & Security Primitives): branched `phase-1c-authentication` from `v0.1.0-foundation`, added `@node-rs/argon2@2.2.2` + `ioredis` + `zod` + `@retro-social/db` to `apps/api` (0 critical/high advisories), implemented `AuthModule`, `PasswordService` (Argon2id v19 + bounded concurrency semaphore + Node 22.14.0 benchmark), `TokenService` (256-bit CSPRNG / SHA-256), `CookieService` (`__Host-`), `CsrfService`, anti-confusable username/email policy, strict DTO contracts, 18 allowlisted `auth.*` security event schemas, fail-closed Redis Lua `AuthRateLimitService`, provider interfaces (`AntiBot`, `Email` + local Mailpit, `BreachedPassword`, `AgeAssurance`, `MFA` hook), hardened logger redaction & `RequestIdMiddleware`, authored `AUTHENTICATION_SPECIFICATION.md`, `PHASE_1C_IMPLEMENTATION_PLAN.md`, and `AUTHENTICATION_THREAT_MODEL.md`, updated `REQUIREMENTS_CATALOGUE.md` (`REQ-AUTH-101`..`115`) & `DECISION_REGISTER.md`, added Redis integration job in CI, and stopped before Stage 1C.2 for owner review. |
| 2026-12-09 | Phase 1C Stage 1C.1 Revision 1 (Targeted Security Hardening, `0890de3`, CI run `48288874366`): resolved all 9 review items, accepted for controlled local development. |
| 2026-12-09 | Phase 1C Stage 1C.2 (Functional Registration, Login & Session Management): fixed residual Stage 1C.1 Redis connection listener leak in `rate-limit.service.ts` with regression tests; added local-only forward migration `0004_phase1c2_auth_sessions.sql` (`0` runtime privilege changes; PG 16/17 verified); implemented `AccountEligibilityService`, `SessionService`, `RegistrationService`, `LoginService`, `AuthController` (all 7 Stage 1C.2 endpoints), `16 KiB` pre-parse body cap & NestJS guards/exception filter, live non-local API DB runtime identity guard, comprehensive real PG 16/17 + Redis 7.4 + HTTP integration test suite, updated all 8 specification/traceability/schema/register docs, authored `docs/PHASE_1C2_COMPLETION_REPORT.md`, packaged `project-space-phase-1c2-review.zip`, and paused at Stage 1C.2 mandatory stop gate before Stage 1C.3. |
| 2026-12-09 | Phase 1C Completion (Stage 1C.2 Self-Review + Stages 1C.3–1C.5): resolved 4 Stage 1C.2 self-review defects (phantom `ip:unknown` rate-limit bucket, Redis I/O inside PG `FOR UPDATE` TX, cookie-smuggling logging on login/logout, strict `Content-Type` on non-empty bodies); added local-only forward migration `0005_phase1c3_email_change_tokens.sql` (`0` runtime privilege changes) and AES-256-GCM sealed outbox envelopes; implemented email verification, password recovery, account security operations, and `apps/worker` outbox dispatcher under least-privilege `retro_worker_runtime` + Mailpit; implemented classic ~2005 retro auth & security frontend in `apps/web` covering all 7 restricted states; expanded CI to PG 16.6/17.12 + Redis 7.4 + Mailpit running DB, worker, and API integration suites; updated requirements traceability (`REQ-AUTH-111`..`115` → `D`); stopped at Phase 1C completion gate without modifying hosted Supabase or generating a review ZIP. |
