# Supabase Migration Runbook (hosted `0000`–`0003` → current)

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Draft, owner-executable, NOT executed.** Hosted Supabase project `tiwkuxgetostpherkpsp` remains on the approved `v0.1.0-foundation` baseline: migrations **`0000`–`0003`**, 26 `app` tables. Assurance tip expects journal **`0000`–`0030`** (31 rows) including `0030_disable_foundation_rls.sql`. Hosted must **not** apply `0004`–`0030` without `HOSTED-MIGRATION-APPROVAL`. Authoritative checklist: [`STAGE_C_HOSTED_MIGRATION_PLAN.md`](STAGE_C_HOSTED_MIGRATION_PLAN.md).
**Companion (authoritative procedure detail):** [`DATABASE_MIGRATION_RUNBOOK.md`](DATABASE_MIGRATION_RUNBOOK.md) (Phase 12) · [`DATABASE_OPERATIONS.md`](DATABASE_OPERATIONS.md) · [`SUPABASE_INTEGRATION_PLAN.md`](SUPABASE_INTEGRATION_PLAN.md) · [`runbooks/BACKUP_RESTORE.md`](runbooks/BACKUP_RESTORE.md)

> ## Hard boundaries
>
> - **Agents do not apply anything to hosted Supabase.** Every hosted step requires explicit owner approval recorded as `HOSTED-MIGRATION-APPROVAL`. (That ID is referenced by `DATABASE_MIGRATION_RUNBOOK.md` but **has no row in `DECISION_REGISTER.md` at the baseline**; `OWNER_DECISION_PACKAGE_PHASE_13.md` proposes registering it as **Unset**. This document does **not** Accept it.)
> - PRR #1 (hosted migrations) stays **Blocker** for Staging, Production and Public Registration until the owner executes and records this procedure.
> - This runbook **adds no new rules** to `DATABASE_MIGRATION_RUNBOOK.md`; it is the Phase 13 owner checklist and the place where Supabase-specific unknowns are listed. If the two ever disagree, the stricter rule applies and the discrepancy is a documentation bug.
> - Supabase product behaviour, limits and prices below are **Unverified** against live Supabase docs unless explicitly stated as repository facts.
> - Journal/table counts drift as forward migrations land. Authority for tip counts: `PHASE_13_ACCEPTANCE_REPORT.md` / `DEVELOPMENT_PROGRESS.md` / this assurance branch. Current assurance tip: **31** journal rows (`0000`–`0030`); hosted baseline remains **4** rows (`0000`–`0003`).

---

## 1. What stays the same (repository facts)

| Fact | Source |
|---|---|
| Supabase is used **only as managed Postgres** — no Supabase Auth, SDK, Storage, Realtime, or RLS-based authorisation; sessions are opaque and server-managed | `AUTHENTICATION_ARCHITECTURE.md`, `SUPABASE_INTEGRATION_PLAN.md` |
| Roles: `retro_migrator`, `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly` (distinct secrets per role) | `DATABASE_OPERATIONS.md`, `packages/db/src/roles.ts` (local/test only) |
| Migration runner: `pnpm db:migrate` → `applyMigrations()` with advisory lock, fail-closed `resolveMigrationExecutionPolicy()` and `strictMigratorPrivileges` | `packages/db/src/migrate.ts`, `packages/db/src/db-guard.ts` |
| TLS: `sslmode=verify-full` with pinned Root CA via `buildPostgresPoolConfig()`; `rejectUnauthorized: false` rejected | `packages/db/src/tls.ts` |
| Migrations are **forward-only**; no down migrations | `DATABASE_MIGRATION_RUNBOOK.md` §1 |
| Hosted target allow-list knows project ref `tiwkuxgetostpherkpsp` | `packages/db/src/db-guard.ts` (`KNOWN_HOSTED_PROJECT_REFS`) |

## 2. Connection modes (decision aid)

| Mode | Port | Advisory locks | Use in this project | Notes |
|---|---|---|---|---|
| Direct connection | `5432` | Yes | **Migrations** (`retro_migrator`) where reachable | May be IPv6-only on Supabase — **Unverified**; confirm from the runner's network (Fly.io/CI/laptop) |
| Supavisor **session** mode (pooler) | `5432` | Yes (session-scoped) | Migrations if direct is unreachable; **runtime** (`retro_api_runtime` 8/instance, `retro_worker_runtime` 4/instance, `retro_ops_readonly` 2) per integration plan | IPv4-compatible per repo plan |
| Supavisor **transaction** mode | `6543` | **No** (session advisory locks do not survive) | **Never** for migrations; **not** used for runtime today | Runner rejects it |

Pooler usernames are dot-qualified (`user.projectref`); the DB guard handles/blocks these in test contexts. For hosted use, follow `SUPABASE_INTEGRATION_PLAN.md` §pooling.

## 3. Preconditions checklist (owner)

- [ ] **Owner approval** recorded: `HOSTED-MIGRATION-APPROVAL` + change record (who, when, what commit SHA).
- [ ] **Commit pinned:** the exact SHA whose `packages/db/migrations` will be applied; CI green on that SHA (not a readiness claim).
- [ ] **Backup taken and verified** (PRR #3/#4): logical dump (`pg_dump -Fc --schema=app --schema=drizzle` over `verify-full`) and/or PITR marker, with id/time; **restore tested into a disposable instance**. Until backups exist, do not proceed. (Local drill evidence is not a hosted drill.)
- [ ] **Baseline integrity:** `pnpm db:status` shows exactly 4 rows `0000`–`0003` with the hashes in `DATABASE_MIGRATION_RUNBOOK.md` §2; `app` has 26 tables. If any hash differs → **stop**.
- [ ] **Local rehearsal done** (§4) and timings recorded.
- [ ] **Roles provisioned out-of-band** on hosted with distinct per-role secrets; `retro_migrator` credential available **only** to the release job.
- [ ] **Network path** to the DB verified (IPv4/IPv6, allow-list, pooler vs direct) from the machine that will run the migration.
- [ ] **Maintenance flags** understood (`registration`, `uploads`, `finance_invoices` locks; fail-closed outside local/test).
- [ ] **No public users** exist; staff-only environment; maintenance window agreed.
- [ ] **Secrets** (DB URLs/CA) stored in the platform secret store — not in shell history, tickets or chat.

## 4. Local rehearsal (safe; disposable DB only)

Goal: prove `0004`→`0026` apply cleanly on top of a `0000`–`0003` baseline and that application tests pass on the upgraded schema. This repeats `DATABASE_MIGRATION_RUNBOOK.md` §4.1 as a checklist.

```bash
# Disposable local infra only (Docker Postgres on 127.0.0.1:5433)
pnpm infra:up

# 1) Build a baseline-shaped DB by applying ONLY 0000-0003
#    (use a scratch worktree of tag v0.1.0-foundation, or a temp folder containing 0000-0003 + meta).
# 2) Apply the full folder as the upgrade:
APP_ENV=test DATABASE_URL='postgres://…@127.0.0.1:5433/retrosocial_test_upgrade_rehearsal' pnpm db:migrate
pnpm db:status                   # expect 27 rows; first four hashes unchanged

# 3) Verify against the upgraded DB
pnpm test:db:integration
pnpm test:api:integration
```

Record in the change record: duration of `0004`→`0026`, any warnings, table count (**224**), `public` table count (**0**), and role-probe results (§6).

Rehearsal limits: it proves the SQL applies on **vanilla Postgres 16/17 in Docker**. It does **not** prove Supabase-specific behaviours (extensions available, role/ownership quirks, pooler behaviour, `supabase_*` default privileges, `anon`/`authenticated`/`service_role` default grants, storage/realtime schemas, platform limits). Those are **Unverified** until a hosted/staging run.

## 5. Hosted upgrade (owner-executed, blocked until approved)

**Order of operations**

1. Announce window; set maintenance flags (registration/uploads/invoice creation) and record state.
2. Confirm backup id and that a restore into a throwaway instance succeeded.
3. From the release job/workstation with network path to the DB:
   ```bash
   # Environment (values from the secret store, never inline in shared terminals)
   #   APP_ENV=staging|production, SUPABASE_PROJECT_REF=<approved ref>,
   #   DATABASE_URL=<retro_migrator URL, sslmode=verify-full, port 5432>,
   #   DATABASE_SSL_CA / DATABASE_SSL_CA_PATH=<pinned Supabase Root CA>
   pnpm db:status           # confirm baseline (4 rows)
   pnpm db:migrate          # applies 0004 → 0026 under advisory lock
   pnpm db:status           # confirm 27 rows; baseline hashes unchanged
   ```
   The runner verifies, before any DDL: `current_database()`, `current_user = session_user = 'retro_migrator'`, non-superuser, no elevated privileges/memberships. A refusal here is **correct** — fix the cause; do not bypass.
4. Verify (§6). Only then deploy application images from the **same SHA**.
5. Restore maintenance flags per policy (finance and registration remain locked/disabled).
6. Complete the change record with timings, SHA, operator, approver, evidence.

**Do not:** hand-edit `drizzle.__drizzle_migrations`; run on application start-up; use the transaction pooler; run as `postgres` or a runtime role; reuse a staging credential for production.

## 6. Post-migration verification

| Check | Expected | Notes |
|---|---|---|
| Journal | 30 rows (`0000`–`0029`) on launch-prep tip [or per acceptance report]; baseline hashes for `0000`–`0003` unchanged | `pnpm db:status` |
| Table counts | `app`: unchanged by `0029` (CHECK/index only); `public`: 0; `drizzle`: journal only | Confirm against tip after migrate |
| Runtime privileges | `retro_api_runtime` cannot `UPDATE`/`DELETE` `audit_logs`, `security_events`, `evidence_access_history`, financial ledger tables; `retro_worker_runtime` has no access to credentials / MFA / session-token hashes | Four-role negative probes (`roles.integration.test.ts` logic; run equivalent SQL on hosted) |
| Read-only role | `retro_ops_readonly` read-only, PII-free, `search_path = app, pg_catalog` | |
| Default privileges | No grants to `PUBLIC`, `anon`, `authenticated`, `service_role` on `app` objects | **Supabase-specific — verify explicitly**; Supabase may install default privileges on `public`/others |
| Ledger protections | Unbalanced ledger transaction rejected; update/delete denied | PRR #35 context; synthetic data only |
| Message protections | Message ciphertext columns present; runtime cannot read keys | Keys live in app env/KMS, not DB |
| Health | `GET /v1/health/ready` 200; `/admin/infrastructure` shows migration count and DB `ok` | |
| App smoke | Auth flows against **staging** only; `PUBLIC_REGISTRATION_ENABLED=false` | |

## 7. Rollback and failure handling

| Symptom | Action |
|---|---|
| `MigrationLockTimeoutError` | Another migrator or stale session; inspect `pg_stat_activity`; wait/terminate stale session; never bypass |
| Baseline hash mismatch | **Stop.** Restore the original baseline file; use a new forward corrective migration |
| Failure mid-sequence | Capture error + `pnpm db:status`; do not edit the journal; roll forward with a corrective migration **or** restore the pre-migration backup into a new instance and retry after fixing |
| App errors after migration | Roll back the app image only if old code tolerates the new schema; otherwise fix forward |
| Privilege probe fails | Treat as security incident-in-progress: keep maintenance flags locked; correct grants via a reviewed forward migration or out-of-band role fix; re-probe |

There is **no down migration**. "Rollback" means restore or roll forward.

## 8. Backup and disaster recovery posture (honest status)

| Item | Status |
|---|---|
| Logical restore verified locally (schema/data/constraints, `--no-owner --no-privileges`) | Done (local, Phase 1B-S Stage B) |
| Full ownership + `pg_default_acl` + privilege-reconstruction restore drill | **Not done** (PRR #4 Blocker) |
| Hosted PITR/backups activated | **No** (paid add-ons deferred; **price Unknown**) |
| `BACKUP-RETENTION` (14 daily / 8 weekly / 6 monthly logical + PITR) | **Proposed**, not ratified |
| `RPO-RTO-TARGETS` (RPO ≤ 15 min with PITR; RTO ≤ 4 h lean) | **Proposed**, not ratified; **never measured** on hosted |
| Backups ≠ immutable audit archival | Separate gate (PRR #14) |

## 9. Supabase-specific unknowns to resolve in a **staging** project first

1. Extensions required by migrations (`pgcrypto`/others) — enabled by default or need explicit enablement?
2. Whether `retro_migrator` can be created with the privileges the runbook expects, and whether platform-owned default privileges leak access to `anon`/`authenticated`/`service_role`.
3. Pooler username format for each role and whether session-mode limits suit `8 + 4 + 2` connections per instance × instance count.
4. IPv4/IPv6 reachability from Fly.io/CI to direct vs pooler endpoints.
5. TLS CA bundle location/rotation and how it is pinned in deployed images.
6. PITR availability/price on the chosen plan (**Unknown**) and restore-time behaviour.
7. Platform connection and statement limits vs workers' batch settings.
8. Region (EU/Ireland is the current hosted region) vs data-residency expectations.
9. Compute/size adequacy for 224 tables with Phase 9–12 workers (**no load data**; PRR #25).

Create a **separate** Supabase project for staging (no shared credentials with any future production project) and run this runbook there first.

## 10. Classification

| Item | Classification |
|---|---|
| Forward migrations `0004`–`0026` on local/CI Postgres 16/17 | **Complete locally** |
| Local upgrade rehearsal from `0000`–`0003` | **Procedure defined; execution recorded in acceptance report** (not a hosted result) |
| Hosted application of `0004`–`0026` | **Not done — Blocked on owner approval** |
| Hosted privilege/default-ACL behaviour | **Externally unverified** |
| Hosted restore drill | **Not done** |
