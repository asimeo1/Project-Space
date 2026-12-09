# Database Operations

**Phase:** 1B (Revision 1)  
**Package:** `@retro-social/db`

## PostgreSQL Role Architecture (Provisioned & Verified Locally in P1B-07)

PostgreSQL access control is strictly distinct from application-level RBAC. All runtime roles are non-superusers (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`), broad `PUBLIC` grants on `SCHEMA public` and tables are explicitly revoked (`REVOKE ALL ... FROM PUBLIC`), and `apps/sandbox-renderer` receives **zero** database credentials.

| Role | Purpose | Privileges |
|---|---|---|
| `retro_migrator` | Apply committed migrations | Schema/DDL privileges on `public` and `drizzle`; never used by online app services |
| `retro_api_runtime` | API online requests | `USAGE` on `public` (**no** `CREATE`/DDL); explicit DML on runtime tables; **append-only** (`SELECT, INSERT` only — no `UPDATE`/`DELETE`) on `audit_logs`, `security_events`, `role_assignment_history` |
| `retro_worker_runtime` | Background jobs | `USAGE` on `public` (**no** DDL); minimal table grants (`outbox_events` `SELECT/UPDATE`, `user_age_state` `SELECT/UPDATE`, `security_events` `INSERT`, `users`/`sessions`/`data_deletion_requests` `SELECT`); **zero** access to `credentials`, `mfa_factors`, `mfa_recovery_codes`, `account_tokens`, `audit_logs` |
| `retro_ops_readonly` | Restricted operational inspection | `USAGE` on `public`; `SELECT` only on non-secret metadata and audit tables; **zero** writes and **zero** access to `credentials`, `sessions`, `mfa_*`, `user_age_state` (DOB) |
| `retro_test_runner` | Disposable test DBs only | Full privileges inside isolated disposable test DBs only; never provisioned in production |

Local/test provisioning script: `pnpm db:provision:roles` (`packages/db/src/roles.ts`). Verified against live PostgreSQL 16.6 via `packages/db/src/roles.integration.test.ts` (asserting SQLSTATE `42501 insufficient_privilege` on prohibited operations).

**Remaining production provisioning requirements (deferred to infrastructure deployment):**
- Dedicated secret-manager-backed per-service credentials with automated rotation.
- Managed PostgreSQL / VPC private networking, TLS `verify-full`, and connection pooling (note: migration runner requires a direct session-mode connection for PostgreSQL session advisory locks).
- Final staff investigation permission matrix (`STAFF-MATRIX` in `DECISION_REGISTER.md`) belongs to application RBAC in Phase 1D/1F, not PostgreSQL roles.

## Commands

| Command | Purpose |
|---|---|
| `pnpm db:generate` | Generate forward SQL migration from Drizzle schema |
| `pnpm db:migrate` | Apply committed migrations under PostgreSQL advisory lock (`DATABASE_URL`) |
| `pnpm db:status` | List applied migrations in `drizzle.__drizzle_migrations` |
| `pnpm db:seed:dev` | Fail-closed idempotent **synthetic** development seed (`APP_ENV=local` or `test` required) |
| `pnpm db:provision:roles` | Provision local/test least-privilege PostgreSQL roles |
| `pnpm test:db:integration` | Integration, concurrency, reset-rebuild, and role tests (`APP_ENV=test` + explicit `TEST_DATABASE_URL` required) |
| `pnpm db:reset:test:destructive` | **DESTRUCTIVE** fail-closed disposable test DB reset (drops `drizzle` + `public`, revokes `PUBLIC` grants, reapplies migrations) |

Review generated SQL under `packages/db/migrations/` before commit.

## Migration & Concurrency Rules (P1B-03)

- Migrations are version-controlled, deterministic, and **append-only** (never rewrite applied migrations; author forward corrective migrations such as `0001_phase1b_rev1_hardening.sql`).
- `applyMigrations()` enforces concurrency control using a PostgreSQL session advisory lock (`pg_try_advisory_lock(0x52534442, 0x4d494752)`) held on a single pinned `pg.PoolClient` across lock acquisition, Drizzle `migrate()`, and `pg_advisory_unlock()` in `finally`.
- Contention fails deterministically with `MigrationLockTimeoutError` when `lockTimeoutMs` expires; abrupt process crash automatically releases session advisory locks upon backend disconnect.
- Production migrations are **not** tied to ordinary application startup; run via dedicated migration job/CLI with `retro_migrator` over a direct (non-transaction-pooled) connection.

## Destructive Test Database Guard & Isolation (P1B-01, P1B-02)

- Central fail-closed guard: `packages/db/src/db-guard.ts`.
- Destructive operations (`resetTestDatabase`, `truncateAllAppTables`, integration suites) require:
  - Explicit `TEST_DATABASE_URL` (**no** `DATABASE_URL` fallback).
  - Explicit `APP_ENV=test` (`NODE_ENV !== "production"`).
  - Strictly parsed PostgreSQL URL whose **exact database name** matches `^retrosocial_test(?:_[a-z0-9_]{1,40})?$` (URL substring checks are forbidden), loopback/allowlisted host, and dedicated test role (`retrosocial_test`, `retrosocial_ci`, `retro_test_runner`, `retro_migrator`).
  - Live PostgreSQL metadata check (`SELECT current_database(), current_user, current_setting('is_superuser')`) before dropping or truncating anything.
  - **No** unrestricted bypass environment variable (legacy `ALLOW_DESTRUCTIVE_DB_RESET` removed).
- Local Docker Compose initializes a dedicated `retrosocial_test` role & database via `docker/postgres/init-test-db.sql`, completely separate from `retrosocial_dev`:
  - Dev URL: `postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev`
  - Test URL: `postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test`
- `resetTestDatabase()` drops both `drizzle` and `public` schemas, recreates `public` owned by the test role with `REVOKE ALL ON SCHEMA public FROM PUBLIC`, and cleanly reapplies all migrations.
- `truncateAllAppTables()` truncates only the explicit 26-table `OWNED_APP_TABLES` allowlist without open-ended `CASCADE`.

## Development Seed Safety (P1B-05)

- `seedDevelopment()` refuses missing, `production`, `staging`, or unknown `APP_ENV`; permits only `APP_ENV=local` (`retrosocial_dev*` on loopback) or `APP_ENV=test` (verified disposable `retrosocial_test*`).
- Inserts synthetic credentials using `password_algo = 'synthetic_disabled'` and `!disabled:synthetic_dev_fixture_not_for_auth` so seed rows can never authenticate.
- Never mutates permissions on pre-existing roles or modifies real user records.

## Package Boundaries (P1B-08)

| Import | Allowed in |
|---|---|
| `@retro-social/db` (pure schema types, normalization, age evaluation, validators) | api, worker, tests, docs tooling |
| `@retro-social/db/client` (pool, transactions, token consumption, audit/outbox writers) | api, worker, migrate/seed/tests only |
| `@retro-social/db/migrate` | CLI / CI |
| `@retro-social/db/roles` | local/test provisioning scripts & tests only |
| `@retro-social/db/seed` | local/test seed tooling only |
| `@retro-social/db/test-utils` | test suites only |

**Forbidden (enforced by ESLint `no-restricted-imports` + transitive dependency-graph tests):** `apps/web`, `apps/sandbox-renderer`, browser-shared packages (`shared`, `branding`, `design-tokens`, `logger`), and production API/worker imports of `/test-utils`, `/seed`, or `/roles`.

## MFA / Encryption Note

`mfa_factors.secret_encrypted` + `key_version` are schema foundations only (with DB pairing CHECK). Do not enroll MFA until KMS/key management exists. No insecure placeholder crypto.
