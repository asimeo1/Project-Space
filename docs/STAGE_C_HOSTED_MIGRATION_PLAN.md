# Stage C — Hosted Migration Execution Plan (owner-approved only)

**Status:** Prepared for owner approval. **NOT executed.**  
**Decision gate:** `HOSTED-MIGRATION-APPROVAL` (Decision Register) must be Accepted and a change record filed before any hosted DDL.  
**Target tip (this branch):** migrations `0000`–`0030` (**31** journal rows), **229** `app` tables, **0** `public` tables.  
**Hosted today:** `tiwkuxgetostpherkpsp`, PG 17.12, journal **`0000`–`0003` only** (26 tables).

> Agents and engineers must **not** run Stage C without explicit owner approval in the Cursor/chat change record naming this document and the commit SHA.

---

## 0. Preconditions (all required)

- [ ] Stage B rehearsal evidence accepted (backup SHA, restore 26/4, migrate to tip, role probes, API/worker green on local copy).
- [ ] This branch merged to `main` (or owner pins an exact SHA) with CI **6/6**.
- [ ] `HOSTED-MIGRATION-APPROVAL` recorded.
- [ ] Fresh pre-migration logical backup taken and checksum recorded (§3).
- [ ] `retro_migrator` password available only to the operator/release job (Session pooler, `sslmode=verify-full`, pinned CA).
- [ ] Maintenance understanding: no public users; registration/finance remain locked.
- [ ] Railway **not** redeployed until post-migration verification (§7–§8).

---

## 1. Target project and database verification

| Check | Expected |
|---|---|
| Project ref | `tiwkuxgetostpherkpsp` |
| Region | West EU (Ireland) |
| Postgres | 17.12 |
| Connection | Supavisor **session** mode `aws-0-eu-west-1.pooler.supabase.com:5432` (not `6543`) |
| Database name | `postgres` |
| Migrator user | `retro_migrator.tiwkuxgetostpherkpsp` |
| TLS | `sslmode=verify-full` + `DATABASE_SSL_CA_PATH` (Supabase Root 2021 CA) |
| `APP_ENV` | `staging` or `production` (policy requires one of these for hosted) |
| `SUPABASE_PROJECT_REF` | `tiwkuxgetostpherkpsp` |

Smoke (read-only):

```bash
APP_ENV=production SUPABASE_PROJECT_REF=tiwkuxgetostpherkpsp \
  DATABASE_URL='postgresql://retro_migrator.<ref>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full' \
  DATABASE_SSL_CA_PATH="$HOME/.config/project-space/supabase-prod-ca.crt" \
  pnpm --filter @retro-social/db db:status
```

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

## 3. Fresh pre-migration backup

Immediately before migrate (read-only dump):

```bash
# Credentials from secret store / local Terminal only — never Cursor chat
pg_dump --format=custom --compress=9 \
  --schema=app --schema=drizzle \
  --file="hosted-pre-mig-$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "postgresql://retro_migrator.${REF}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
# Use PGSSLMODE=verify-full and PGSSLROOTCERT=… (or URL sslmode)
shasum -a 256 hosted-pre-mig-*.dump
```

Record: timestamp UTC, dump bytes, SHA-256, operator. Store dump **outside** git (`~/.config/project-space/…`).

---

## 4. Required migrator credentials

| Item | Value |
|---|---|
| Role | `retro_migrator` only (`strictMigratorPrivileges`) |
| Secret | Password from secret store / `stage-b` style env — **not** runtime role passwords |
| CA | Pinned Supabase Root CA path |
| Forbidden | `postgres` superuser path for migrate; transaction pooler `6543`; runtime roles as migrator |

---

## 5. Apply migrations `0004` → `0030`

```bash
APP_ENV=production \
SUPABASE_PROJECT_REF=tiwkuxgetostpherkpsp \
DATABASE_URL='postgresql://retro_migrator.<ref>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full' \
DATABASE_SSL_CA_PATH="$HOME/.config/project-space/supabase-prod-ca.crt" \
pnpm --filter @retro-social/db db:migrate

pnpm --filter @retro-social/db db:status   # expect 31 rows
```

**Includes `0030_disable_foundation_rls`:** disables RLS on the 26 foundation tables that restore with RLS-on/zero-policy (incompatible with GRANT-based runtime access). Local rehearsal proved SELECT-hiding + INSERT denial before `0030`.

### Transaction / partial-failure behaviour

- Each migration file runs under the migrator’s transactional semantics (Drizzle migrate); advisory lock held for the job.
- Mid-sequence failure: **STOP**. Capture error + `db:status`. Do **not** hand-edit `drizzle.__drizzle_migrations`.
- Recovery: restore pre-mig dump into a **new** instance, or roll forward with a reviewed corrective migration after root-cause fix.
- There are **no** down migrations.

---

## 6. Post-migration verification

| Check | Expected |
|---|---|
| Journal | **31** rows (`0000`–`0030`); baseline four hashes unchanged |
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
| Failure mid-sequence | Do not continue blindly; restore from §3 dump to new instance **or** corrective forward migration |
| App incompatibility after success | Roll app image only if old code tolerates new schema; else fix forward |
| Full abort | Provision new DB from §3 dump; point apps only after verification — **never** restore over a live primary without a verified spare copy |

---

## 8. Expected downtime and duration

| Phase | Local rehearsal evidence | Hosted expectation |
|---|---|---|
| Logical backup | ~37 s (empty-ish foundation) | Similar order; record actual |
| Migrate `0004`–`0030` | ~8.5 s locally on restored dump | Budget **15–30 min** window including verify (first hosted apply may be slower) |
| Verification probes | minutes | Include in window |

Staff-only environment today → user-facing downtime should be **near zero**, but treat as a maintenance window for ops clarity.

---

## 9. Secure Railway runtime credentials (after verification — separate step)

**Not part of migrate.** After hosted schema is verified:

1. Configure Railway `DATABASE_URL` per service with **runtime** roles only (`retro_api_runtime` / `retro_worker_runtime`) — never `retro_migrator` / `postgres`.
2. Set `sslmode=verify-full` + CA in the service environment.
3. Keep `PUBLIC_REGISTRATION_ENABLED=false`; no provider activation.
4. Deploy only from the **same SHA** as the migrated schema.

This plan does **not** authorize Railway deploy; that remains a separate owner action.

---

## 10. Explicit non-goals

- No password resets during migrate
- No public registration enablement
- No finance / email / age-assurance provider activation
- No PITR purchase required for this step (logical backup is the rollback artifact)
