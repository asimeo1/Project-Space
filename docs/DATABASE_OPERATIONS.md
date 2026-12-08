# Database Operations

**Phase:** 1B  
**Package:** `@retro-social/db`

## Roles (intended production model)

| Role | Purpose | Privileges |
|---|---|---|
| Migration | Apply schema changes | DDL on app schemas; not a login used by apps |
| Application runtime (`api`) | Online requests | DML on app tables; **no** DDL; **no** superuser |
| Worker runtime | Background jobs | DML as needed; no DDL; no superuser |
| Restricted ops | Break-glass / support | Audited; time-boxed |
| Test | Disposable CI/local test DBs | Full on test DB only |

Production app connections **must not** use a PostgreSQL superuser. Sandbox renderer has **no** database access.

Local Compose currently uses a single `retrosocial_dev` role for convenience — production provisioning must separate migration vs runtime roles.

## Commands

| Command | Purpose |
|---|---|
| `pnpm db:generate` | Generate SQL migration from Drizzle schema |
| `pnpm db:migrate` | Apply committed migrations (`DATABASE_URL`) |
| `pnpm db:status` | List applied Drizzle migrations |
| `pnpm db:seed:dev` | Idempotent **synthetic** development seed |
| `pnpm test:db:integration` | Integration tests against disposable DB |
| `pnpm db:reset:test:destructive` | **DESTRUCTIVE** drop/recreate test schema |

Review generated SQL under `packages/db/migrations/` before commit.

## Rules

- Migrations are version-controlled and deterministic.
- Do **not** rewrite applied migration files; add forward corrective migrations.
- Production migrations are **not** tied to ordinary application startup.
- Concurrent migration runners should be avoided (single operator / CI job).
- Failures are observable via CLI exit codes and CI logs.
- Recovery: fix forward migration, re-run `pnpm db:migrate`; for disposable test DBs use `db:reset:test:destructive`.
- Do not auto-reset development/production databases.

## Package boundaries

| Import | Allowed in |
|---|---|
| `@retro-social/db` (schema + pure helpers) | api, worker, tests, docs tooling |
| `@retro-social/db/client` | api, worker, migrate/seed/test only |
| `@retro-social/db/migrate` | CLI / CI |
| `@retro-social/db/seed` | local/dev tooling only |

**Forbidden:** `apps/web`, `apps/sandbox-renderer`, browser bundles.

## Test databases

- Preferred local URL: `postgres://…@127.0.0.1:5433/retrosocial_test`
- Integration tests refuse non-test URLs unless `ALLOW_DESTRUCTIVE_DB_RESET=1`
- CI uses an isolated Postgres service database `retrosocial_test`

## MFA / encryption note

`mfa_factors.secret_encrypted` + `key_version` are schema foundations only. Do not enroll MFA until KMS/key management exists. No insecure placeholder crypto.
