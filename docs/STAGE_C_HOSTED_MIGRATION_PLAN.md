# Stage C — Hosted Migration Execution Plan (owner-approved only)

**Status:** Historical Stage C execution plan. **Stage C / C.1 / C.2 hosted database work is complete** on staging `tiwkuxgetostpherkpsp` (journal tip `0031_worker_heartbeat_emit_fn`, **32** migrations, **229** `app` tables). This file is retained as the original execution record; do not treat the pre-execution checklist below as current hosted state. Current evidence: `docs/WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`.  
**Decision gate:** further hosted DDL still requires explicit owner approval.  
**Merged tip (pre-reconcile merge):** `e8d5ca354b401cdaeafc6004872e32eee2edb590` (`--no-ff` of `hotfix/stage-b-final-hosted-migration-prep` @ `b3aaaf97639d348076de0cb50dd257ef87a9d427`).  
**Schema tip at Stage C authoring:** migrations `0000`–`0030` (**31** journal rows), **229** `app` tables, **0** `public` tables. C.2 later added `0031`.  
**Hosted at Stage C authoring:** `tiwkuxgetostpherkpsp`, PG 17.12, journal **`0000`–`0003` only** (26 tables). **Hosted after C.2:** tip `0031`, 32 journal rows, 229 tables.

> Agents and engineers must **not** run Stage C without explicit owner approval in the Cursor/chat change record naming this document and the commit SHA.

---

## Environment purpose (critical)

| Fact | Value |
|---|---|
| Supabase project ref | `tiwkuxgetostpherkpsp` |
| **Actual purpose** | **Staging** hosted database (staff / pre-production schema path) |
| Required migrate guard | **`APP_ENV=staging`** |
| Not | Production product cutover; do **not** set `APP_ENV=production` against this project for Stage C |

Policy code allows `APP_ENV` ∈ `{staging, production}` for any hosted target, but **this project's staging purpose means Stage C commands must use `APP_ENV=staging`**. Using `production` against `tiwkuxgetostpherkpsp` is incorrect for ops clarity and must not appear in approved runbooks for this ref.

---

## 0. Preconditions (all required)

- [ ] Stage B rehearsal evidence accepted (backup SHA, restore 26/4, migrate to tip, role probes, API/worker green on local copy).
- [ ] Hotfix merged to `main` with `--no-ff`; merge parents include `b3aaaf97639d348076de0cb50dd257ef87a9d427`; **CI 6/6** on the Stage C execution SHA.
- [ ] `HOSTED-MIGRATION-APPROVAL` recorded (still **pending** as of this document).
- [ ] Fresh pre-migration logical backup taken, checksum recorded, and **recovery path verified** (§3 + §7 + `docs/DATABASE_ROLE_RECOVERY.md`).
- [ ] `retro_migrator` password available only to the operator/release job (Session pooler, `sslmode=verify-full`, pinned CA).
- [ ] Maintenance understanding: no public users; registration/finance remain locked.
- [ ] Railway **not** redeployed until post-migration verification (§7–§9).

---

## 1. Target project and database verification

| Check | Expected |
|---|---|
| Project ref | `tiwkuxgetostpherkpsp` |
| Purpose | **Staging** (not production) |
| Region | West EU (Ireland) |
| Postgres | 17.12 |
| Connection | Supavisor **session** mode `aws-0-eu-west-1.pooler.supabase.com:5432` (not `6543`) |
| Database name | `postgres` |
| Migrator user | `retro_migrator.tiwkuxgetostpherkpsp` |
| TLS | **`sslmode=verify-full`** + pinned Supabase Root 2021 CA via `DATABASE_SSL_CA_PATH` (or `DATABASE_SSL_CA`). Reject `rejectUnauthorized=false`, missing CA, or any other `sslmode`. |
| CA artifact (local operator) | `~/.config/project-space/supabase-prod-ca.crt` — filename is historical; cert CN is **Supabase Root 2021 CA** (valid through 2031-04-26). Use this same CA for the staging project. |
| `APP_ENV` | **`staging`** (required for this project’s purpose) |
| `SUPABASE_PROJECT_REF` | `tiwkuxgetostpherkpsp` |

Smoke (read-only):

```bash
APP_ENV=staging SUPABASE_PROJECT_REF=tiwkuxgetostpherkpsp \
  DATABASE_URL='postgresql://retro_migrator.tiwkuxgetostpherkpsp@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full' \
  DATABASE_SSL_CA_PATH="$HOME/.config/project-space/supabase-prod-ca.crt" \
  pnpm --filter @retro-social/db db:status
```

TLS notes:

- URL **must** include exactly one `sslmode=verify-full` query param.
- Pin CA with `DATABASE_SSL_CA_PATH` (preferred) or `DATABASE_SSL_CA` PEM; migrator policy fails closed without it.
- For `pg_dump` / `psql`, set `PGSSLMODE=verify-full` and `PGSSLROOTCERT` to the same CA file (do not rely on system trust alone).

---

## 2. Current hosted migration hash verification

Before DDL, confirm **exactly 4** rows and hashes matching the working tree:

| Tag | SHA-256 |
|---|---|
| `0000_famous_mongoose` | `0fc74099c435be0012f40dec412a8c35699969d02b8ad49a7432345dc4499245` |
| `0001_phase1b_rev1_hardening` | `a41ffccea088b774f21d4cfd566799b3201df5ab3a070a7af3be8b5c305f8b2c` |
| `0002_phase1b_rev2_hardening` | `ddb7b007ff9e59fff1fdf2fb5af9a5e6d3b9335c5aa704d2fecd2ce338501637` |
| `0003_phase1bs_app_schema` | `bcb5ddb9d6258caa68ebd71610b52a951dfac75c57215e400d0981bf573fdcd4` |

If any hash differs → **STOP**. Do not migrate.

Also confirm: `app` table count **26**, `public` base tables **0**.

---

## 3. Fresh pre-migration backup (required before any DDL)

Immediately before migrate (read-only dump of `app` + `drizzle`):

```bash
export PGSSLMODE=verify-full
export PGSSLROOTCERT="$HOME/.config/project-space/supabase-prod-ca.crt"
REF=tiwkuxgetostpherkpsp
# Credentials from secret store / local Terminal only — never Cursor chat
pg_dump --format=custom --compress=9 \
  --schema=app --schema=drizzle \
  --file="hosted-pre-mig-$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "postgresql://retro_migrator.${REF}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
shasum -a 256 hosted-pre-mig-*.dump
```

**Backup acceptance checklist (all required):**

- [ ] Timestamp UTC, dump bytes, SHA-256, and operator recorded in the change record.
- [ ] Dump stored **outside** git (e.g. `~/.config/project-space/hosted-backup-rehearsal/…`).
- [ ] Roles/passwords remain in the secret store — logical dump does **not** recreate login passwords (see `docs/DATABASE_ROLE_RECOVERY.md`).
- [ ] Recovery path understood: restore dump into a **new / disposable** PG 17 instance; recreate four app roles + GUCs; `pg_restore`; re-apply grants if needed; verify `db:status` + role probes **before** treating the dump as a valid rollback artifact.
- [ ] **Never** restore a dump over the live staging primary without a verified spare copy and explicit owner approval.

Optional companion: `pg_dumpall --roles-only` as a privileged bootstrap role (still typically **without** password hashes on managed Supabase).

---

## 4. Required migrator credentials

| Item | Value |
|---|---|
| Role | `retro_migrator` only (`strictMigratorPrivileges`) |
| Secret | Password from secret store / `stage-b` style env — **not** runtime role passwords |
| CA | Pinned Supabase Root 2021 CA path (`DATABASE_SSL_CA_PATH`) |
| `APP_ENV` | **`staging`** for `tiwkuxgetostpherkpsp` |
| Forbidden | `postgres` superuser path for migrate; transaction pooler `6543`; runtime roles as migrator; `APP_ENV=production` against this staging ref |

---

## 5. Apply migrations `0004` → `0030`

```bash
APP_ENV=staging \
SUPABASE_PROJECT_REF=tiwkuxgetostpherkpsp \
DATABASE_URL='postgresql://retro_migrator.tiwkuxgetostpherkpsp@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full' \
DATABASE_SSL_CA_PATH="$HOME/.config/project-space/supabase-prod-ca.crt" \
pnpm --filter @retro-social/db db:migrate

pnpm --filter @retro-social/db db:status   # expect 31 rows
```

### Exact final migration file (tip)

| Item | Value |
|---|---|
| Filename | `packages/db/migrations/0030_disable_foundation_rls.sql` |
| **SHA-256** | `5c96a684223c6285376042a06c3a5d6984a1317f8d02e60396b94151b99da5ce` |
| Journal | 31st entry (`0000`–`0030`) |

Verify before migrate:

```bash
shasum -a 256 packages/db/migrations/0030_disable_foundation_rls.sql
# expect: 5c96a684223c6285376042a06c3a5d6984a1317f8d02e60396b94151b99da5ce
```

**Includes `0030_disable_foundation_rls`:** disables RLS on the 26 foundation tables that restore with RLS-on/zero-policy (incompatible with GRANT-based runtime access). Local rehearsal proved SELECT-hiding + INSERT denial before `0030`.

### Transaction / partial-failure behaviour

- Each migration file runs under the migrator’s transactional semantics (Drizzle migrate); advisory lock held for the job.
- Mid-sequence failure: **STOP**. Capture error + `db:status`. Do **not** hand-edit `drizzle.__drizzle_migrations`.
- Recovery: restore pre-mig dump into a **new** instance (with role recovery per `docs/DATABASE_ROLE_RECOVERY.md`), or roll forward with a reviewed corrective migration after root-cause fix.
- There are **no** down migrations.

---

## 6. Post-migration verification

| Check | Expected |
|---|---|
| Journal | **31** rows (`0000`–`0030`); baseline four hashes unchanged; tip includes `0030` SHA above |
| `app` tables | **229** |
| `public` tables | **0** |
| RLS on foundation tables | **off** (`relrowsecurity = false` for the 26) |
| Runtime probes | `retro_api_runtime` can SELECT/INSERT allowed tables; cannot DDL; cannot UPDATE/DELETE append-only audit/security |
| Worker | No `sessions.token_hash` / credentials / MFA access |
| Ops | SELECT metadata only; writes denied (`42501` and/or `25006` with read-only GUC) |
| Default privs | No `PUBLIC`/`anon`/`authenticated`/`service_role` grants on `app` objects |

---

## 7. Recovery and rollback

| Scenario | Action |
|---|---|
| Failure before any new migration commits | Fix cause; retry |
| Failure mid-sequence | Do not continue blindly; restore §3 dump to a **new** PG 17 instance using `docs/DATABASE_ROLE_RECOVERY.md`, verify, then decide spare cutover vs corrective forward migration |
| App incompatibility after success | Roll app image only if old code tolerates new schema; else fix forward |
| Full abort | Provision new DB from §3 dump; point apps only after verification — **never** restore over a live primary without a verified spare copy |

Logical backup limits (must accept before Stage C):

- Dump covers `app`/`drizzle` objects + data + ownership/ACLs when dumped with privileges.
- Dump does **not** recreate login passwords, role GUCs, or Supabase platform roles.
- Rollback readiness = dump checksum **plus** rehearsed role recreation + restore + probe path.

---

## 8. Expected downtime and duration

| Phase | Local rehearsal evidence | Hosted expectation |
|---|---|---|
| Logical backup | ~37 s (empty-ish foundation) | Similar order; record actual |
| Migrate `0004`–`0030` | ~8.5 s locally on restored dump | Budget **15–30 min** window including verify (first hosted apply may be slower) |
| Verification probes | minutes | Include in window |

Staff-only staging environment today → user-facing downtime should be **near zero**, but treat as a maintenance window for ops clarity.

---

## 9. Secure Railway runtime credentials (after verification — separate step)

**Not part of migrate.** After hosted schema is verified:

1. Configure Railway `DATABASE_URL` per service with **runtime** roles only (`retro_api_runtime` / `retro_worker_runtime`) — never `retro_migrator` / `postgres`.
2. Set `sslmode=verify-full` + CA in the service environment; `APP_ENV=staging` for this project.
3. Keep `PUBLIC_REGISTRATION_ENABLED=false`; no provider activation.
4. Deploy only from the **same SHA** as the migrated schema.

This plan does **not** authorize Railway deploy; that remains a separate owner action.

---

## 10. Explicit non-goals

- No Stage C execution without `HOSTED-MIGRATION-APPROVAL`
- No password resets during migrate
- No public registration enablement
- No finance / email / age-assurance provider activation
- No Railway service deploy / env mutation as part of this plan
- No PITR purchase required for this step (logical backup + role recovery is the rollback artifact)
- No treating `tiwkuxgetostpherkpsp` as production (`APP_ENV=production` is wrong for this ref)
