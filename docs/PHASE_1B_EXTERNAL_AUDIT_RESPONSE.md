# Phase 1B External Audit Response — Revision 1

**Reviewed milestone:** Commit `e9cdd4c6ca0a79ac1ad71ea0eabcc888cf16346d` on `phase-1b-database-foundation`  
**Audit source:** External static review of `project-space-phase-1b-review.zip`  
**Revision scope:** Phase 1B Revision 1 (corrective engineering & security hardening only; Phase 1C remains paused; not merged to `main`; public registration & deployment remain disabled).  
**Blogs specification:** Preserved verbatim (`docs/BLOGS_SPECIFICATION.md`, all 16 sections, 41 proposed categories, 66 `REQ-BLOG*` requirements — zero Blogs implementation added).

---

## Executive Resolution Matrix

| ID | Finding | Priority | Verification | Final Status |
|---|---|---|---|---|
| `P1B-01` | Unsafe destructive database guard | High | Confirmed in source | **Resolved** |
| `P1B-02` | Reset & migration history inconsistency + `PUBLIC` grant | High | Confirmed in source | **Resolved** |
| `P1B-03` | Missing migration concurrency control | High | Confirmed in source | **Resolved** |
| `P1B-04` | Age-state consistency & stale test fixture | High | Confirmed in source | **Resolved** |
| `P1B-05` | Development seed safety too permissive | High | Confirmed in source | **Resolved** |
| `P1B-06` | Authentication data invariants need strengthening | Medium | Confirmed in source | **Resolved** |
| `P1B-07` | Database privilege separation not demonstrated locally | Medium | Confirmed in source | **Resolved (local/test); prod IaC deferred to deploy phase** |
| `P1B-08` | Package boundary tests too superficial | Medium | Confirmed in source | **Resolved** |
| `P1B-09` | Audit and outbox data validation | Medium | Confirmed in source | **Resolved** |
| `P1B-10` | CI security checks insufficient | High | Confirmed in source | **Resolved** |
| `P1B-11` | Integration test quality & coverage | Medium | Confirmed in source | **Resolved** |

---

## P1B-01 — Destructive Database Operation Safety

- **Original finding:** `reset-test-db.ts`, `test-utils.ts`, and `foundation.integration.test.ts` validated disposable URLs using `/(_test|retrosocial_test)\b/i.test(url)` across the entire connection string, fell back to `DATABASE_URL`, permitted `ALLOW_DESTRUCTIVE_DB_RESET=1` to bypass all checks, lacked an independent guard inside `truncateAllAppTables`, used open-ended `TRUNCATE ... CASCADE`, and granted schema privileges to `PUBLIC`.
- **Reproduction or verification:** Confirmed directly in `packages/db/src/reset-test-db.ts`, `packages/db/src/test-utils.ts`, and `packages/db/src/foundation.integration.test.ts`. A URL such as `postgres://user_test:pw@prod-host/retrosocial_prod` matched the legacy regex.
- **Confirmed root cause:** Ad-hoc regex checks duplicated per file instead of a central URL-parsed, environment-scoped, live-identity-verified guard.
- **Files changed:** `packages/db/src/db-guard.ts` (new), `packages/db/src/reset-test-db.ts`, `packages/db/src/test-utils.ts`, `packages/db/src/foundation.integration.test.ts`, `docker/postgres/init-test-db.sql` (new), `docker-compose.yml`.
- **Implementation decision:** Implemented fail-closed `assertDisposableTestDatabaseUrl` and `verifyConnectedDatabaseIdentity` in `packages/db/src/db-guard.ts`:
  - Parses URLs strictly via `new URL()` (`postgres:` / `postgresql:`), validating hostname, port, dedicated test role (`retrosocial_test`, `retrosocial_ci`, `retro_test_runner`, `retro_migrator`), and exact database name (`^retrosocial_test(?:_[a-z0-9_]{1,40})?$`).
  - Requires explicit `TEST_DATABASE_URL` (removes all `DATABASE_URL` fallback) and `APP_ENV === "test"` (`NODE_ENV !== "production"`).
  - Removes `ALLOW_DESTRUCTIVE_DB_RESET` unrestricted bypass completely.
  - Redacts credentials in all error messages via `redactPostgresUrl`.
  - Queries `SELECT current_database(), current_user, current_setting('is_superuser')` before any destructive operation to defeat connection-pooler/alias misrouting.
  - Restricts `truncateAllAppTables` to a static 26-table allowlist (`OWNED_APP_TABLES`) with `TRUNCATE TABLE ... RESTART IDENTITY` and **no** open-ended `CASCADE`, enforcing the guard independently before every truncation.
- **Security implications:** Prevents accidental destruction of production or ordinary local development databases (`retrosocial_dev`) even under misleading URLs, misconfigured env vars, or proxy aliases, and eliminates credential leakage in error output.
- **Tests added:** `packages/db/src/db-guard.test.ts` (8 unit tests covering misleading URLs in user/pass/host/query, missing/production/local env, bypass env rejection, non-dedicated roles, password redaction, and live identity mismatch); independent guard assertion inside `packages/db/src/reset-rebuild.integration.test.ts`; live verification confirming `retrosocial_dev` rows are unaffected by `resetTestDatabase` on `retrosocial_test`.
- **Exact test results:** `db-guard.test.ts` 8/8 passed; `reset-rebuild.integration.test.ts` passed; live `retrosocial_dev` isolation check passed (`count=1` before and after test reset).
- **Remaining limitations:** Local development Compose mounts `docker/postgres/init-test-db.sql` for fresh volumes; existing volumes require provisioning `retrosocial_test` once (documented in `DATABASE_OPERATIONS.md`).
- **Final status:** **Resolved.**

---

## P1B-02 — Reset and Migration History Consistency

- **Original finding:** `reset-test-db.ts` dropped `public` without resetting Drizzle's `drizzle.__drizzle_migrations` schema and executed `GRANT ALL ON SCHEMA public TO public`.
- **Reproduction or verification:** Confirmed in `packages/db/src/reset-test-db.ts` and verified against Drizzle ORM `0.45.4` (`drizzle-orm/node-postgres/migrator`), which stores migration history in schema `drizzle`, table `__drizzle_migrations`.
- **Confirmed root cause:** Reset only dropped `public`, leaving `drizzle.__drizzle_migrations` populated so subsequent `applyMigrations()` skipped recreating dropped tables, while granting broad `PUBLIC` permissions on `public`.
- **Files changed:** `packages/db/src/reset-test-db.ts`, `packages/db/src/reset-rebuild.integration.test.ts` (new).
- **Implementation decision:** Inside an atomic transaction after live identity verification, `resetTestDatabase()` drops both `drizzle` and `public` (`DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS public CASCADE`), recreates `public` owned by `CURRENT_USER`, executes `REVOKE ALL ON SCHEMA public FROM PUBLIC`, grants `USAGE, CREATE` strictly to the verified test role, and then runs `applyMigrations()`.
- **Security implications:** Removes broad `PUBLIC` schema grants (aligned with PostgreSQL 15+ hardening) and ensures disposable test rebuilds produce an exact, trustworthy schema matching committed migrations.
- **Tests added:** `packages/db/src/reset-rebuild.integration.test.ts` (2 integration tests: full migrate -> insert synthetic data -> reset -> verify 26 tables, 2 migration rows in `drizzle.__drizzle_migrations`, constraints/indexes present, synthetic data removed, `PUBLIC` `CREATE` revoked, idempotent re-migration; plus genuine `0000` -> `0001` upgrade test with legacy rows).
- **Exact test results:** `reset-rebuild.integration.test.ts` 2/2 passed against PostgreSQL 16.6.
- **Remaining limitations:** None for disposable test databases.
- **Final status:** **Resolved.**

---

## P1B-03 — Migration Concurrency Control

- **Original finding:** `packages/db/src/migrate.ts` executed Drizzle `migrate()` directly with no PostgreSQL advisory lock or concurrent-runner coordination.
- **Reproduction or verification:** Confirmed in `packages/db/src/migrate.ts:12-23`.
- **Confirmed root cause:** Relied solely on operational guidance rather than database-enforced mutual exclusion.
- **Files changed:** `packages/db/src/migrate.ts`, `packages/db/src/migrate-concurrency.integration.test.ts` (new).
- **Implementation decision:** Acquire a single dedicated `pg.PoolClient` via `pool.connect()` and hold it across the entire migration lifecycle. Acquire a stable 64-bit session advisory lock (`pg_try_advisory_lock(0x52534442, 0x4d494752)`) with bounded polling timeout (`lockTimeoutMs`, default 30s), throwing `MigrationLockTimeoutError` on contention timeout. Run Drizzle `migrate(drizzle(client, { schema }))` on that **same pinned client** so lock acquisition, DDL, and `pg_advisory_unlock` in `finally` always execute on the same PostgreSQL backend session (and abrupt termination auto-releases session locks on disconnect). Preserved `0000_famous_mongoose.sql` untouched and used forward corrective migration `0001_phase1b_rev1_hardening.sql`.
- **Security implications:** Eliminates DDL race conditions and partial/corrupted migration state under parallel CI jobs or deployment orchestration.
- **Tests added:** `packages/db/src/migrate-concurrency.integration.test.ts` (3 PostgreSQL integration tests: 5 concurrent runners racing against a clean DB; external lock holder causing deterministic `MigrationLockTimeoutError`; broken migration failing cleanly and releasing the lock so subsequent migration succeeds immediately).
- **Exact test results:** `migrate-concurrency.integration.test.ts` 3/3 passed against PostgreSQL 16.6.
- **Remaining limitations:** Advisory locks require direct session-mode PostgreSQL connections (not transaction-pooled PgBouncer) — documented in `DATABASE_OPERATIONS.md`.
- **Final status:** **Resolved.**

---

## P1B-04 — Age Eligibility and Assurance Consistency

- **Original finding:** `user_age_state` lacked `underage`/`unknown` age bands and cross-field consistency checks, defaulted `age_restrictions` to `{}`, lacked confidence bounds, and used a stale `2008-06-01` minor test fixture.
- **Reproduction or verification:** Confirmed in `packages/db/src/schema/age.ts` and `packages/db/src/foundation.integration.test.ts:270`. Inserting `age_eligibility='rejected_underage'` with `age_band='adult'` succeeded prior to Revision 1.
- **Confirmed root cause:** Individual column enum checks without cross-column state invariants, fail-open `{}` JSON default, and no deterministic age-evaluation module.
- **Files changed:** `packages/db/src/schema/age.ts`, `packages/db/src/age.ts` (new), `packages/db/migrations/0001_phase1b_rev1_hardening.sql`, `packages/db/src/age.test.ts` (new), `packages/db/src/foundation.integration.test.ts`, `docs/CHILD_SAFETY.md`.
- **Implementation decision:**
  - Forward migration `0001` expands `age_band` (`underage`, `minor_16_17`, `adult`, `unknown`) and `age_eligibility` (`eligible_16_plus`, `rejected_underage`, `unresolved`), adds cross-field `user_age_state_consistency_chk`, confidence bounds (`0..100`), non-time-dependent DOB floor (`>= DATE '1900-01-01'`), `age_assurance_records.status` & confidence CHECKs, and replaces `{}` default with explicit fail-closed `DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS` enforced by `user_age_state_restrictions_obj_chk`.
  - Implemented pure deterministic `packages/db/src/age.ts` using explicit `asOfDate` evaluation dates (no time-dependent SQL CHECKs), conservative Feb 29 leap-year handling (Mar 1 anniversary in non-leap years), fail-closed restrictions for underage/minor/missing/pending/failed/manual_review/manualAgeLock/unverified-adult claims, `reconcileAgeState` for birthday transitions, and `prepareControlledDobCorrection`.
  - Did not select an age-assurance vendor, collect identity documents, or invent final adult-minor interaction policies.
- **Security implications:** Eliminates contradictory age records, prevents `{}` from being interpreted as unrestricted capabilities, ensures unverified adult claims cannot bypass protective defaults, and prevents stale minor classifications from persisting unchecked.
- **Tests added:** `packages/db/src/age.test.ts` (9 unit tests covering under-16, exact 16, 16-17, exact 18, Feb 29 leap year, future/impossible DOBs, failed/manual_review/locked assurance, invalid confidence, stale cached band reconciliation, DOB correction audit validation) + PostgreSQL `23514` constraint assertions in `foundation.integration.test.ts`.
- **Exact test results:** `age.test.ts` 9/9 passed; PostgreSQL age consistency/restrictions/confidence/assurance-record constraint tests passed.
- **Remaining limitations:** Final adult-minor messaging policy (`MSG-ADULT-MINOR`), public registration gate (`PUBLIC-REGISTRATION`), and age-assurance provider (`AGE-ASSURANCE-PROVIDER`) remain intentionally `Unset` pending owner approval in `DECISION_REGISTER.md`.
- **Final status:** **Resolved.**

---

## P1B-05 — Development Seed Safety

- **Original finding:** `packages/db/src/seed/dev.ts` refused execution only when `APP_ENV === "production"`, allowed missing/unknown `APP_ENV`, mutated permissions of existing roles, and inserted an Argon2id-shaped synthetic credential hash.
- **Reproduction or verification:** Confirmed in `packages/db/src/seed/dev.ts:60-140`.
- **Confirmed root cause:** Denylist (`!== "production"`) instead of fail-closed allowlist, unverified DB target, unconditional `rolePermissions` writes, and Argon2id-prefixed synthetic fixture hash.
- **Files changed:** `packages/db/src/seed/dev.ts`, `packages/db/src/db-guard.ts`, `packages/db/src/schema/credentials.ts`, `packages/db/migrations/0001_phase1b_rev1_hardening.sql`, `packages/db/src/db-guard.test.ts`, `packages/db/src/foundation.integration.test.ts`.
- **Implementation decision:**
  - Enforced fail-closed `assertSeedTargetDatabaseUrl`: permits ONLY `APP_ENV === "local"` (`retrosocial_dev*` on loopback) or `APP_ENV === "test"` (verified disposable `retrosocial_test*`), rejecting missing, staging, production, or unknown values, plus live `verifyConnectedDatabaseIdentity`.
  - Replaced synthetic Argon2id hash with `passwordAlgo: "synthetic_disabled"`, `passwordHash: "!disabled:synthetic_dev_fixture_not_for_auth"` (and migrated any legacy Phase 1B v0 synthetic dev row in `0001`).
  - Skips modifying permissions for pre-existing roles (`if (existing[0]) continue;`) and never mutates existing user records; keeps protective `privacySettings` defaults (`false`).
- **Security implications:** Prevents accidental seeding against production or staging databases, prevents silent privilege mutation of existing roles, and guarantees synthetic dev fixtures can never authenticate.
- **Tests added:** Seed guard unit tests in `db-guard.test.ts` + live seed idempotency, env rejection, existing-role preservation, and disabled-credential tests in `foundation.integration.test.ts`.
- **Exact test results:** All seed unit and PostgreSQL integration assertions passed; live `APP_ENV=local pnpm db:seed:dev` succeeded on `retrosocial_dev`.
- **Remaining limitations:** None within Phase 1B.
- **Final status:** **Resolved.**

---

## P1B-06 — Authentication Data Invariants

- **Original finding:** Token digests stored as unrestricted text, weak password algo/hash invariants, missing session/token timestamp ordering, missing single-primary-email uniqueness, negative failed-login counters allowed, and `email_verification` tokens not bound to a specific email identity.
- **Reproduction or verification:** Confirmed across `users.ts`, `credentials.ts`, `sessions.ts`, `tokens.ts`, `mfa.ts`, and `rbac.ts`.
- **Confirmed root cause:** Initial 1B schema deferred invariant enforcement to future Phase 1C services.
- **Files changed:** `packages/db/src/crypto-format.ts` (new), `packages/db/src/tokens.ts`, `packages/db/src/schema/{users,credentials,sessions,tokens,mfa,rbac}.ts`, `packages/db/migrations/0001_phase1b_rev1_hardening.sql`, `packages/db/src/events.test.ts`, `packages/db/src/foundation.integration.test.ts`.
- **Implementation decision:**
  - Standardized canonical token digest as **64-character lowercase hex SHA-256** (`^[0-9a-f]{64}$`) across `sessions`, `device_sessions`, `account_tokens`, `mfa_recovery_codes`, and `staff_invites` (DB CHECK + `assertCanonicalTokenDigest`).
  - Added partial unique index `user_emails_one_primary_per_user_uidx` (`WHERE is_primary = true`), normalized username/email checks, and user lifecycle timestamp ordering CHECKs.
  - Added `credentials` non-negative `failed_login_count`, `password_algo` allowlist (`argon2id`, `synthetic_disabled`), and structural PHC/disabled shape CHECK (explicitly documented as structural guard, not cryptographic proof).
  - Added `sessions` expiry/activity/revocation ordering CHECKs (`idle_expires_at > created_at`, `absolute_expires_at >= idle_expires_at`, `last_seen_at >= created_at`, `revoked_reason` requires `revoked_at`).
  - Added immutable `target_email_id` + `target_email_normalized` binding to `account_tokens` (enforced by DB CHECK `account_tokens_email_binding_chk` and verified inside atomic `consumeAccountToken`), plus mutual exclusion of `consumed_at` and `revoked_at`.
  - Added `staff_invites.revoked_at` / `revoked_by_user_id` and lifecycle CHECKs, plus `mfa_factors` ciphertext/key_version pairing CHECK.
- **Security implications:** Prevents cross-email verification hijacking, raw/malformed token storage, inverted expiry windows, double primary emails, and contradictory account/token states at the database layer.
- **Tests added:** Unit tests in `events.test.ts` + full PostgreSQL SQLSTATE/constraint suite in `foundation.integration.test.ts` (expired, revoked, wrong purpose, malformed digest, wrong email binding, 8-way concurrent race, rollback after consumption, duplicate primary email, negative counter, invalid session/token/invite/MFA states).
- **Exact test results:** All unit and PostgreSQL integration tests passed with exact `23505`/`23503`/`23514` constraint verification.
- **Remaining limitations:** Actual Argon2id hashing parameters, password verification, and KMS-backed MFA encryption remain Phase 1C/1D deliverables (auth endpoints intentionally not implemented).
- **Final status:** **Resolved.**

---

## P1B-07 — Database Privilege Separation

- **Original finding:** Production DB roles were documented in `DATABASE_OPERATIONS.md`, but local/test databases used a single role with no local provisioning or permission-denial integration tests.
- **Reproduction or verification:** Confirmed in `docker-compose.yml` and `packages/db/src/`.
- **Confirmed root cause:** Role provisioning and restricted-role integration tests were omitted from initial 1B.
- **Files changed:** `packages/db/src/roles.ts` (new), `packages/db/src/provision-roles.ts` (new), `packages/db/src/roles.integration.test.ts` (new), `package.json`, `packages/db/package.json`, `docs/DATABASE_OPERATIONS.md`.
- **Implementation decision:** Implemented idempotent local/test least-privilege role provisioning (`retro_migrator`, `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly`, `retro_test_runner`) with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`, revoking all `PUBLIC` privileges on database/schema/tables/sequences, restricting `retro_api_runtime` to explicit DML and append-only `INSERT`/`SELECT` on `audit_logs`/`security_events`/`role_assignment_history`, restricting `retro_worker_runtime` to minimal tables with zero access to `credentials`/`mfa_*`/`audit_logs`, and restricting `retro_ops_readonly` to non-secret read-only metadata. Confirmed `apps/sandbox-renderer` receives zero DB credentials.
- **Security implications:** Demonstrates PostgreSQL-enforced blast-radius containment independent of application-level RBAC.
- **Tests added:** `packages/db/src/roles.integration.test.ts` (5 PostgreSQL suites connecting directly as `retro_api_runtime`, `retro_worker_runtime`, and `retro_ops_readonly` and asserting SQLSTATE `42501` on prohibited DDL, audit UPDATE/DELETE, worker credential/MFA/audit reads, and ops writes/secret reads).
- **Exact test results:** `roles.integration.test.ts` 5/5 passed against PostgreSQL 16.6.
- **Remaining limitations:** Cloud/production IAM, secret manager rotation, and VPC/managed-PostgreSQL Terraform/IaC provisioning remain deferred to the production infrastructure deployment milestone (documented in `DATABASE_OPERATIONS.md`); final staff RBAC matrix remains `Proposed` (`STAFF-MATRIX`).
- **Final status:** **Resolved for Phase 1B local/test verification (production IaC deferred to deployment phase).**

---

## P1B-08 — Enforceable Package Boundaries

- **Original finding:** `packages/db/src/boundary.test.ts` only inspected `package.json` strings and `index.ts` text, `eslint.config.js` lacked `no-restricted-imports` rules, and root `packages/db/src/index.ts` exported `consumeAccountToken` and `withTransaction`.
- **Reproduction or verification:** Confirmed in `eslint.config.js`, `packages/db/src/index.ts`, and `packages/db/src/boundary.test.ts`.
- **Confirmed root cause:** Lack of static ESLint import restrictions and transitive dependency-graph validation.
- **Files changed:** `eslint.config.js`, `packages/db/src/index.ts`, `packages/db/src/client.ts`, `packages/db/package.json`, `packages/db/src/boundary.test.ts`, `docs/PACKAGE_BOUNDARIES.md`.
- **Implementation decision:**
  - Narrowed root `@retro-social/db` to pure schema definitions, types, normalization, age-evaluation, and validation helpers; moved `withTransaction`, `consumeAccountToken`, `recordAuditLog`, `recordSecurityEvent`, and `enqueueOutboxEvent` exclusively to `@retro-social/db/client`; isolated `/migrate`, `/roles`, `/seed`, and `/test-utils`.
  - Added workspace-scoped ESLint `no-restricted-imports` rules in `eslint.config.js` forbidding `@retro-social/db*`, `pg`, `drizzle-orm`, and relative `packages/db` paths across `apps/web`, `apps/sandbox-renderer`, and browser-shared packages, and forbidding `@retro-social/db/test-utils`, `/seed`, `/roles`, and `reset-test-db` in `apps/api/src` and `apps/worker/src` production code.
  - Upgraded `boundary.test.ts` to verify root export surface, traverse the transitive workspace dependency graph, scan all source files, and run `ESLint` programmatically against 7 controlled negative violating fixtures.
- **Security implications:** Prevents accidental bundling of server-only DB clients, credentials, or destructive test/seed tools into browser, sandbox, or production API/worker code.
- **Tests added:** 4 comprehensive suites in `packages/db/src/boundary.test.ts` (including 7 negative ESLint fixture assertions).
- **Exact test results:** `boundary.test.ts` 4/4 passed; `pnpm lint` passed across all 11 workspace packages.
- **Remaining limitations:** Next.js bundler tree-shaking verification for future client components will continue in Phase 1C/3 when web auth/profile UI is built.
- **Final status:** **Resolved.**

---

## P1B-09 — Audit and Outbox Data Validation

- **Original finding:** `audit_logs`, `security_events`, and `outbox_events` accepted arbitrary unrestricted `jsonb`, lacked payload size bounds, negative retry protection, positive payload version checks, lifecycle timestamp checks, and validated write interfaces.
- **Reproduction or verification:** Confirmed in `packages/db/src/schema/{audit,security,outbox}.ts`.
- **Confirmed root cause:** Comments prohibited secrets without programmatic validation or PostgreSQL CHECK enforcement.
- **Files changed:** `packages/db/src/schema/{audit,security,outbox}.ts`, `packages/db/src/events.ts` (new), `packages/db/migrations/0001_phase1b_rev1_hardening.sql`, `packages/db/src/events.test.ts` (new), `packages/db/src/foundation.integration.test.ts`.
- **Implementation decision:**
  - Added DB CHECK constraints enforcing dot-namespaced `category`/`event_type`, allowed `outcome` values, JSON object type, byte size caps (`16 KB` for audit/security `meta`, `64 KB` for outbox `payload`), `payload_version >= 1`, `attempt_count >= 0`, lifecycle timestamp ordering (`published` requires `published_at >= created_at`, `next_attempt_at >= created_at`), and bounded `last_error` (`<= 2000` chars).
  - Implemented validated write helpers (`recordAuditLog`, `recordSecurityEvent`, `enqueueOutboxEvent`) and `validateSafeJsonObject` / `formatSafeOutboxError` rejecting sensitive keys (including nested `password`, `rawToken`, `mfaSecret`, `recoveryCode`, `cookie`, `authorization`, `dateOfBirth`), secret-shaped values (JWTs, PEM blocks, Argon2id strings, AWS keys, credentialed DB URLs), excessive depth, and oversized payloads.
  - Preserved audit deletion restrictions (append-only `retro_api_runtime` grants + `onDelete: set null` actor/target FKs so audit history survives account deletion).
- **Security implications:** Blocks accidental secret/PII exfiltration into audit logs and outbox events and enforces durable, valid event lifecycles.
- **Tests added:** `packages/db/src/events.test.ts` + negative metadata, DB constraint, and atomic user+outbox transaction rollback tests in `foundation.integration.test.ts`.
- **Exact test results:** All unit and PostgreSQL integration tests passed.
- **Remaining limitations:** Full event delivery worker processors and tamper-evident WORM/hash-chain audit storage remain deferred to their assigned phases.
- **Final status:** **Resolved.**

---

## P1B-10 — CI Security Enforcement

- **Original finding:** `.github/workflows/ci.yml` used `continue-on-error: true` on `pnpm audit`, fell back to a small `rg` regex when Gitleaks was absent, referenced GitHub Actions via mutable `@v4` tags, and limited branch triggers to `phase-1b-*`.
- **Reproduction or verification:** Confirmed in `.github/workflows/ci.yml:36-96`.
- **Confirmed root cause:** Placeholder CI security steps without pinned binaries, commit-SHA action pinning, or an enforceable advisory baseline.
- **Files changed:** `.github/workflows/ci.yml`, `scripts/check-dependency-audit.mjs` (new), `scripts/check-dependency-audit.d.mts` (new), `scripts/run-gitleaks.mjs` (new), `.gitleaks.toml` (new), `security/dependency-audit-baseline.json` (new), `packages/db/src/security-gate.test.ts` (new), `package.json`, workspace `package.json` files (`vitest@^4.1.12`, `vite@^6.4.4`, `postcss>=8.5.23`, `tinypool>=2.1.2`), `docs/DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`.
- **Implementation decision:**
  - **Dependency remediation:** Upgraded `vitest` to `^4.1.12`, added `vite@^6.4.4`, and added `postcss>=8.5.23` and `tinypool>=2.1.2` overrides. This eliminated **all 3 critical advisories** (Vitest UI + Tinypool ×2), **all 4 PostCSS advisories** (2 high + 2 moderate), and **all 8 Vite advisories** (1 high + 6 moderate + 1 low), reducing total advisories from **22 down to 4** (0 critical, 1 high [`zod`], 2 moderate [`@nestjs/core`, `esbuild`], 1 low [`esbuild`]).
  - **Dependency security gate:** Removed `continue-on-error: true` and replaced with `pnpm security:audit` (`scripts/check-dependency-audit.mjs`), checking `pnpm audit --json` against `security/dependency-audit-baseline.json`. Fails CI on any unapproved `high`/`critical`, any expired exception, or any scanner/malformed JSON failure. Only `GHSA-mrhx-c7xc-m3w5` (`zod`) remains as a tracked expiring exception (`expiresAt: 2027-01-31`, gated prior to Phase 1C auth approval).
  - **Dedicated secret scanning:** Removed regex fallback and implemented `pnpm security:secrets` (`scripts/run-gitleaks.mjs`), downloading pinned **Gitleaks v8.28.0** verified via hardcoded official SHA-256 checksums, running with `--redact` across full Git history (`fetch-depth: 0`) and working tree, failing closed on any execution error or leak.
  - **Action pinning & triggers:** Pinned `actions/checkout`, `pnpm/action-setup`, and `actions/setup-node` to verified 40-char commit SHAs, kept `permissions: contents: read`, avoided `pull_request_target`, and broadened triggers to `[main, "phase-*"]` + `pull_request`.
- **Security implications:** Prevents silent introduction of secrets, vulnerable dependencies, or compromised action tags across all future phase branches.
- **Tests added:** 6 unit tests in `packages/db/src/security-gate.test.ts` + live negative CLI tests proving both Gitleaks (with `--redact` verification) and `check-dependency-audit.mjs` (expired exception) fail closed.
- **Exact test results:** `security-gate.test.ts` 6/6 passed; `pnpm security:audit` passed (`0` unapproved high/critical, `0` expired); `pnpm security:secrets` passed (`0` leaks across git history + working tree); both controlled failing fixtures failed closed as expected.
- **Remaining limitations:** `zod@3.25.x` (`GHSA-mrhx-c7xc-m3w5`, high) remains gated prior to Phase 1C authentication approval; `@nestjs/core@10.4.x` SSE moderate remains gated before enabling SSE.
- **Final status:** **Resolved.**

---

## P1B-11 — Integration Test Quality and Coverage

- **Original finding:** Existing 13 integration tests relied on generic `.rejects.toThrow()`, hash-prefix checks, and narrow assertions rather than proving concrete constraints, concurrency, role separation, and failure modes.
- **Reproduction or verification:** Confirmed in `packages/db/src/foundation.integration.test.ts`.
- **Confirmed root cause:** Initial test suite checked happy paths and generic exceptions instead of SQLSTATE codes, specific constraint names, concurrency, and negative security boundaries.
- **Files changed:** `packages/db/src/foundation.integration.test.ts`, `packages/db/src/reset-rebuild.integration.test.ts`, `packages/db/src/migrate-concurrency.integration.test.ts`, `packages/db/src/roles.integration.test.ts`, `packages/db/src/boundary.test.ts`, `packages/db/src/db-guard.test.ts`, `packages/db/src/age.test.ts`, `packages/db/src/events.test.ts`, `packages/db/src/security-gate.test.ts`, `packages/db/vitest.integration.config.ts`.
- **Implementation decision:** Replaced generic `.rejects.toThrow()` checks with `expectPgError(promise, expectedCode, expectedConstraint)` asserting exact PostgreSQL SQLSTATE codes (`23505`, `23503`, `23514`, `42501`) and exact constraint/index names, and added dedicated real-PostgreSQL suites covering P1B-01 through P1B-10.
- **Security implications:** Guarantees security regressions fail deterministically for the exact intended database constraint or privilege boundary rather than accidental unrelated errors.
- **Tests added:** Expanded monorepo unit suite to **48 unit tests** (35 in `@retro-social/db` + 13 Phase 1A tests) and PostgreSQL integration suite to **19 high-signal integration test cases across 4 suites**.
- **Exact test results:** 48/48 unit tests passed; 19/19 PostgreSQL integration tests passed locally and verified in remote CI.
- **Remaining limitations:** End-to-end HTTP authentication and rate-limit tests belong to Phase 1C once endpoints exist.
- **Final status:** **Resolved.**
