# Database Migration Runbook

**Phase:** 12 — Workstream C · **Status:** documentation; **no hosted migration has been authorised or run.**  
**Scope:** how committed Drizzle migrations are applied for (a) a **fresh** database and (b) an **upgrade** of the existing hosted baseline `0000`–`0003`.  
**Related:** [`DATABASE_OPERATIONS.md`](DATABASE_OPERATIONS.md) (roles, guards, advisory lock) · [`runbooks/BACKUP_RESTORE.md`](runbooks/BACKUP_RESTORE.md) · [`runbooks/DATABASE_OUTAGE.md`](runbooks/DATABASE_OUTAGE.md) · `PRODUCTION_READINESS_REGISTER.md` #1 · [`SUPABASE_INTEGRATION_PLAN.md`](SUPABASE_INTEGRATION_PLAN.md)

> ## Hosted remains BLOCKED
>
> - Hosted Supabase (`tiwkuxgetostpherkpsp`) is on the approved `v0.1.0-foundation` baseline: migrations **`0000`–`0003`**, 26 `app` tables, journal of 4 rows.
> - Migrations **`0004`–`0026`** are verified **local/CI only**. Applying them to any hosted database requires **explicit owner approval** (`HOSTED-MIGRATION-APPROVAL`) recorded in the Decision Register — PRR #1 stays **Blocker** for Staging, Production and Public Registration.
> - This document is a procedure *for when approval exists*. It is not approval, and an agent/engineer must not execute the hosted steps without it.

## 1. Rules (non-negotiable)

1. **Forward-only. There are no down migrations.** Never edit or reorder an applied migration — Drizzle hashes each file and the journal must match. Fix mistakes with a **new forward corrective migration** (precedent: `0001`, `0002`, `0008`, `0012`, `0014`, `0016`, `0019`).
2. **Rollback = restore or roll forward**, not "undo": either restore from backup into a new instance (`BACKUP_RESTORE.md`) or ship a corrective migration. Redeploying the previous *application image* is safe only if the previous code tolerates the already-applied schema (additive migrations are designed for this).
3. **Migrations are a separate job**, never run on application startup. Use `pnpm db:migrate` (`applyMigrations()`), which holds a PostgreSQL **session advisory lock** (`pg_try_advisory_lock(0x52534442, 0x4d494752)`) on one pinned connection; contention fails with `MigrationLockTimeoutError`.
4. **Direct session-mode connection** (hosted: port `5432` Supavisor session or direct). **Never** the transaction pooler (`6543`) — advisory locks do not survive it, and the runner rejects it.
5. **Identity:** hosted runs use **`retro_migrator`** with `strictMigratorPrivileges`; `postgres`, runtime roles, `retro_ops_readonly` and superusers are rejected. Runtime services never use the migrator credential, and the config rejects `retro_migrator`/`postgres` as the runtime role in staging/production.
6. **TLS:** `sslmode=verify-full` with the pinned Root CA (`buildPostgresPoolConfig()`); no `ALLOW_INSECURE_DB_URL` outside disposable local use.
7. **Destructive helpers are test-only.** `db:reset:test:destructive`, `truncateAllAppTables`, seeds and the restore-drill script are guarded to disposable `retrosocial_test*` databases on loopback — never point them anywhere else.
8. **Take and verify a backup before any hosted migration** (and record its id). Until backups exist (PRR #3), hosted migration should not proceed.

## 2. Migration inventory (this branch)

| Range | Content | Hosted? |
|---|---|---|
| `0000`–`0003` | Foundation (`0000_famous_mongoose`, `0001`/`0002` hardening, `0003_phase1bs_app_schema` moves tables to the `app` schema) | **Applied** (baseline) |
| `0004`–`0025` | Phases 1C–11 (auth sessions, RBAC/MFA, safety, moderation, profiles, studio, assets, social, forums, messaging, progression, themes, portfolios, payments, verification engine, admin expansion) | **Not applied** |
| `0026_phase12_ops_hardening` | Phase 12: `ops_structured_events`, `ops_alert_rules`, `platform_maintenance_state`; RBAC `ops.*` permissions; least-privilege grants | **Not applied** (branch, uncommitted) |

Expected end state on this hotfix tip: **32 journal rows (`0000`–`0031`)**, **229** `app` tables (`0031` adds SECURITY DEFINER `emit_worker_heartbeat` only — no new tables), **0 `public` tables.** Hosted staging schema through `0030` is separate from this branch’s unapplied `0031` until Stage C.2 execution is authorized (see `STAGE_C2_WORKER_BASELINE_HEARTBEAT_APPROVAL.md`).

Baseline journal hashes (must match byte-for-byte; verified identical to the working tree on this branch):

| Migration | SHA-256 (prefix) |
|---|---|
| `0000_famous_mongoose` | `0fc74099c435be00…` |
| `0001_phase1b_rev1_hardening` | `a41ffccea088b774…` |
| `0002_phase1b_rev2_hardening` | `ddb7b007ff9e59ff…` |
| `0003_phase1bs_app_schema` | `bcb5ddb9d6258caa…` |

Full hashes are recorded in `docs/DEVELOPMENT_PROGRESS.md` ("Committed migration history"). Verify locally with `shasum -a 256 packages/db/migrations/000N_*.sql`. If any baseline file differs, **stop** — do not migrate.

## 3. Path A — Fresh database (disposable local/CI, or a brand-new future environment)

1. Provision the database, roles and TLS per `DATABASE_OPERATIONS.md` (hosted: roles out-of-band with distinct per-role secrets; local/test: `pnpm db:provision:roles`, allowed only for `APP_ENV=local|test`).
2. Local/CI disposable:
   ```bash
   pnpm infra:up
   APP_ENV=test TEST_DATABASE_URL='postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test' pnpm db:reset:test:destructive   # DESTRUCTIVE, disposable only
   # or, for a non-destructive apply to a fresh DB:
   DATABASE_URL='postgres://…@127.0.0.1:5433/retrosocial_dev' pnpm db:migrate
   pnpm db:status
   ```
3. Hosted fresh environment (future; **requires owner approval**): run `pnpm db:migrate` as `retro_migrator` from the dedicated release job, then `pnpm db:status`.
4. **Verify:** 30 rows in `drizzle.__drizzle_migrations` on launch-prep tip (`0000`–`0029`); app table count unchanged by `0029`; 0 `public` tables; run the role negative probes (runtime roles cannot DDL; cannot UPDATE/DELETE append-only tables).
5. Seed only through approved bootstrap: **owner bootstrap via CLI** (`pnpm owner:bootstrap`); dev seed (`db:seed:dev`) is local/test only and creates non-authenticating synthetic rows.

## 4. Path B — Upgrade an existing `0000`–`0003` database (the hosted baseline)

**Preconditions (all required):**

- [ ] Owner approval recorded for `HOSTED-MIGRATION-APPROVAL` (Decision Register) and a change record.
- [ ] A **fresh, verified backup** (logical dump and/or PITR marker) with id/time noted; restore drill evidence exists (PRR #3/#4).
- [ ] Baseline integrity: `pnpm db:status` shows exactly 4 rows with the hashes in §2; `app` has 26 tables.
- [ ] Maintenance window communicated; traffic quiesced (no public users exist today; staff only).
- [ ] Rehearsed on a **disposable copy** first (§4.1).
- [ ] `retro_migrator` credential available only to the release job; direct/session connection, `verify-full`.

### 4.1 Rehearsal on a disposable copy (do this first, locally)

```bash
# 1. Create a baseline-shaped DB: apply only 0000-0003 (checkout the v0.1.0-foundation tag's migrations folder
#    into a scratch worktree, or temporarily point drizzle at a folder containing only 0000-0003 + meta).
# 2. Run the upgrade with the full folder:
DATABASE_URL='postgres://…/retrosocial_test_upgrade_rehearsal' APP_ENV=test pnpm db:migrate
pnpm db:status      # expect 30 rows on launch-prep tip; first four hashes unchanged
```

Confirm: no errors, `0004`–`0029` apply in order, row counts/constraints intact, and application integration tests pass against the upgraded database (`pnpm test:api:integration`). Record duration (informs the maintenance window).

### 4.2 Hosted upgrade (blocked until approved)

1. Set maintenance flags (blocks registration/uploads/invoice creation; staff-only environment anyway) and note the change in the record.
2. Run: `pnpm db:migrate` as `retro_migrator` from the release job (direct session connection, `sslmode=verify-full`, CA pinned). The runner takes the advisory lock, applies `0004`→`0029` in order, releases the lock.
3. **Verify** (§5). If any step fails, **stop**: do not retry blindly — migrations are transactional per file where possible, but partial application across files is possible. Diagnose with `pnpm db:status` and the provider's logs.
4. Deploy application images built from the matching commit (schema is additive; deploy **after** migration). Run `GET /v1/health/ready` and the smoke checks in `runbooks/DEPLOYMENT_REHEARSAL.md`.
5. Verify role grants (migration-embedded grants plus out-of-band role provisioning for hosted; `packages/db/src/roles.ts` is local/test only) by running the four-role negative probes.

### 4.3 If it goes wrong

| Symptom | Action |
|---|---|
| Lock timeout (`MigrationLockTimeoutError`) | Another migrator is running or a stale session holds the lock; check `pg_stat_activity` (provider dashboard); wait or terminate the stale session; never force-bypass the lock |
| Hash mismatch on baseline | **Stop.** A baseline migration was edited. Restore the original file from `v0.1.0-foundation`; author a forward corrective migration instead |
| Failure mid-sequence | Capture error + `pnpm db:status`; do **not** hand-edit the journal. Roll forward with a corrective migration, or restore from the pre-migration backup into a new instance and retry after fixing |
| App errors after migration | Roll back the **app image** only if the old code tolerates the new schema; otherwise fix forward |

## 5. Post-migration verification checklist

- [ ] `pnpm db:status`: expected count (30 with `0029` on launch-prep tip) and unchanged baseline hashes.
- [ ] `app` table count unchanged by `0029` (Phase 13 tip after `0028` was 229); 0 tables in `public`; `drizzle` schema holds only the journal.
- [ ] Role probes: `retro_api_runtime` cannot `UPDATE`/`DELETE` `audit_logs`, `security_events`, ledger tables; `retro_worker_runtime` has no access to credentials/MFA/session token hashes; `retro_ops_readonly` is read-only (`default_transaction_read_only = on`) and PII-free; `search_path = app, pg_catalog`; no privileges for `PUBLIC`/`anon`/`authenticated`/`service_role`.
- [ ] `GET /v1/health/ready` 200; `/admin/infrastructure` shows applied migration count and database `ok`.
- [ ] Maintenance flags restored (registration/finance locks stay locked outside local/test; **public registration and finance activation remain disabled**).
- [ ] Change record updated with timings, hashes, operator and approver.

## 6. Adding a new migration (developer workflow)

1. Change the Drizzle schema; `pnpm db:generate`; **review the generated SQL** (add grants/RLS-equivalent hardening by hand where needed, in a *new* file number).
2. Never modify applied files; run `pnpm test:db:integration` (schema integrity, reset/rebuild, concurrency, role tests) and `pnpm test:api:integration`.
3. Update table-count assertions, `roles.ts` grant lists and docs; note the migration in `DEVELOPMENT_PROGRESS.md`.
