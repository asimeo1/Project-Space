# Phase 1B-S Stage B — Controlled Supabase Infrastructure Deployment Report

**Branch:** `phase-1bs-stage-b-integration` (branched from approved Stage A Revision 2 baseline `914910358a283fe8ab9d7ec773f5f1e4d9d682c2`)  
**Target Hosted Project:** `Project Space` (`tiwkuxgetostpherkpsp`, West EU Ireland, PostgreSQL `17.12`, Micro compute)  
**Status:** **Stage B COMPLETE** — Hosted database infrastructure provisioned, migrated (`0000`–`0003`), locked down, and verified over TLS. **No merge into `main`, no public registration, no Phase 1C implementation, no paid add-ons.**

---

## 1. Hosted Changes Actually Executed

1. **Preparation (`b37b45d`):**
   - Hardened `applyMigrations()` in `packages/db/src/migrate.ts` to enforce the authoritative resolved hosted identity policy (`effectiveVerifyIdentity = policy.verifyIdentity`) directly and reject any caller-supplied `allowedRolePattern` differing from `/^retro_migrator$/`.
   - Added negative regression test in `packages/db/src/db-guard.test.ts`; verified full local suite + remote GitHub Actions CI ([Run #48259834307](https://github.com/asimeo1/Project-Space/actions/runs/48259834307)) green across `verify`, `PostgreSQL 16.6`, and `PostgreSQL 17.12`.
2. **Stage B.1 — Hosted Bootstrap (executed as `postgres` over `sslmode=verify-full` + Supabase Root 2021 CA):**
   - Created 4 restricted non-superuser login roles (`NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`, distinct 48-hex-char passwords, `search_path = app, pg_catalog`, `CONNECT` only on `postgres`, zero test roles): `retro_migrator`, `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly` (with `default_transaction_read_only = on` and `statement_timeout = '10s'`).
   - Atomically (`BEGIN; ... COMMIT;`) pre-provisioned `app` and `drizzle` schemas owned by `retro_migrator` via temporary `SET` membership with immediate cleanup.
   - Revoked `PUBLIC`, `anon`, `authenticated`, and `service_role` on `app` and `drizzle` schemas and locked down BOTH global (`defaclnamespace = 0`) and schema-specific (`public`, `app`, `drizzle`) `ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator` across `TABLES`, `SEQUENCES`, `ROUTINES`, and `TYPES`.
   - Granted temporary `USAGE, CREATE ON SCHEMA public TO retro_migrator` strictly for Stage B.2 `0000`–`0003`.
3. **Stage B.2 — Hosted Migrations (`0000`–`0003`):**
   - Executed committed Drizzle migrations `0000`–`0003` strictly as `retro_migrator` via `pnpm db:migrate` (`packages/db/src/migrate-cli.ts`) with `APP_ENV=production`, `SUPABASE_PROJECT_REF=tiwkuxgetostpherkpsp`, Supavisor Session-mode `port 5432`, `sslmode=verify-full`, and `DATABASE_SSL_CA_PATH` (`Supabase Root 2021 CA`, SHA-256 `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`).
   - Zero ad hoc MCP schema changes; zero administrator-role migration execution.
4. **Stage B.3 — Post-Migration Lockdown & Grants:**
   - Immediately revoked `CREATE, USAGE ON SCHEMA public FROM retro_migrator`.
   - Atomically (`BEGIN; ... COMMIT;`) revoked `PUBLIC`, `anon`, `authenticated`, and `service_role` on all schemas, tables, sequences, and routines in `app` and `drizzle`; applied exact least-privilege `app` grants to `retro_api_runtime`, `REV1-03` column-level grants to `retro_worker_runtime`, and non-PII read-only grants to `retro_ops_readonly`; removed temporary `retro_migrator` membership from `postgres`.
   - Zero Supabase-managed schemas (`auth`, `storage`, `realtime`, `extensions`, `vault`, `graphql*`, `pgbouncer`) or roles were modified.

---

## 2. Owner Approval Checkpoints

- **Owner Gate 1 (Pre-Bootstrap):** Owner verified Dashboard settings (screenshots confirmed **Data API disabled**, **GitHub integration unconnected / 0 preview branches / 0 Vercel project connections**, **Daily scheduled PHYSICAL backups** observed at `09 Dec 2026 06:33:49 (+0000)` with zero paid add-ons), downloaded official Supabase Root 2021 CA certificate (relocated outside repo to `~/.config/project-space/supabase-prod-ca.crt`, `chmod 600`), prepared local untracked `~/.config/project-space/stage-b.env` (`chmod 600`), and explicitly approved Stage B.1.
- **Owner Gate 2 (Pre-Migrations):** After Stage B.1 bootstrap verification, owner explicitly approved executing Stage B.2 hosted migrations (`0000`–`0003`) followed immediately by Stage B.3 lockdown and Stage B.4 verification.

---

## 3. Migration History & Hashes (`drizzle.__drizzle_migrations`)

| ID | Migration Tag | `created_at` | SHA-256 Hash |
|---|---|---|---|
| `1` | `0000_famous_mongoose` | `1796763980790` | `0fc74099c435be0012f40dec412a8c35699969d02b8ad49a7432345dc4499245` |
| `2` | `0001_phase1b_rev1_hardening` | `1796792699673` | `a41ffccea088b774f21d4cfd566799b3201df5ab3a070a7af3be8b5c305f8b2c` |
| `3` | `0002_phase1b_rev2_hardening` | `1796796867521` | `ddb7b007ff9e59fff1fdf2fb5af9a5e6d3b9335c5aa704d2fecd2ce338501637` |
| `4` | `0003_phase1bs_app_schema` | `1796800000000` | `bcb5ddb9d6258caa68ebd71610b52a951dfac75c57215e400d0981bf573fdcd4` |

---

## 4. Hosted Schema Inventory

- **`app` schema:** **26** Project Space application tables, **119** constraints (PK/FK/UNIQUE/CHECK including composite FK `user_age_state_verified_assurance_fk`), **72** indexes, all owned strictly by `retro_migrator`.
- **`drizzle` schema:** `drizzle.__drizzle_migrations` (`4` rows), owned strictly by `retro_migrator`.
- **`public` schema:** **0** Project Space tables (`count = 0`).
- **Unexpected data:** **0** synthetic users inserted; `auth.users = 0`, `storage.buckets = 0`, `storage.objects = 0`, `vault.secrets = 0`.

---

## 5. Role & Effective-Privilege Verification

- **Role attributes (`pg_roles`):** All 4 custom roles (`retro_migrator`, `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly`) verified with `rolsuper = false`, `rolcreatedb = false`, `rolcreaterole = false`, `rolreplication = false`, `rolbypassrls = false`, `rolinherit = false`, `db_create = false`, `pub_create = false`, and `memberships = {}`.
- **Memberships on `retro_*` (`pg_auth_members`):** Every role has only the PG-bootstrap `admin_option = true, inherit_option = false, set_option = false` row for `postgres` (zero lingering `set_option = true` or `inherit_option = true` rows).
- **Effective privilege leaks (`has_schema_privilege`, `has_table_privilege`, `has_sequence_privilege` across `PUBLIC`, `anon`, `authenticated`, `service_role` on `app` and `drizzle`):**
  - `EFF_SCHEMA_LEAKS = 0`
  - `EFF_TABLE_LEAKS = 0`
  - `EFF_SEQ_LEAKS = 0`
- **Live 4-role authenticated identity & non-destructive / rollback-only negative probes:**
  - `retro_migrator`: `current_user = session_user = retro_migrator`, `search_path = app, pg_catalog`.
  - `retro_api_runtime`: `SELECT count(*) FROM app.users` OK; `CREATE TABLE app._denied_probe` denied (`42501`); `DELETE FROM app.audit_logs` denied (`42501`); `UPDATE app.security_events` denied (`42501`).
  - `retro_worker_runtime`: `SELECT id, status FROM app.outbox_events` OK; `SELECT token_hash FROM app.sessions` denied (`42501`); `SELECT * FROM app.credentials` denied (`42501`); `SELECT username FROM app.users` denied (`42501`).
  - `retro_ops_readonly`: `default_transaction_read_only = on`; `SELECT count(*) FROM app.roles` OK; `SELECT * FROM app.users` denied (`42501`); `SELECT * FROM app.audit_logs` denied (`42501`); `DELETE FROM app.platform_settings` denied (`25006`).

---

## 6. TLS, Connectivity, Session Affinity & Advisory Lock Results

Verified live via `@retro-social/db/client` (`createDb()` -> `buildPostgresPoolConfig()`) and `@retro-social/db/migrate` against `aws-0-eu-west-1.pooler.supabase.com:5432` (`sslmode=verify-full` + `Supabase Root 2021 CA`):

- `retro_api_runtime` (`max = 8`): TLS verified, `search_path = app,pg_catalog`, `session_affine = true`, clean `close()`.
- `retro_worker_runtime` (`max = 4`): TLS verified, `search_path = app,pg_catalog`, `session_affine = true`, clean `close()`.
- `retro_ops_readonly` (`max = 2`): TLS verified, `search_path = app,pg_catalog`, `session_affine = true`, clean `close()`.
- `retro_migrator` (`max = 1`): TLS verified, `search_path = app,pg_catalog`, `session_affine = true`, `acquireMigrationAdvisoryLock()` + `releaseMigrationAdvisoryLock()` verified OK, clean `close()`.
- Total configured runtime pool budget (`8 + 4 + 2 + 1 = 15`) remains well under hosted `max_connections = 60` (`46` available at preflight).

---

## 7. Backup & Recovery Drill Results ($0 Paid Add-Ons)

- **Current-plan managed backups:** Dashboard confirmed daily scheduled **PHYSICAL** backups (`09 Dec 2026 06:33:49 (+0000) PHYSICAL`); no paid PITR add-on purchased.
- **Logical backup & isolated local PG 17.12 restore drill:**
  - Executed `pg_dump --format=custom --compress=9 --no-owner --no-privileges --schema=app --schema=drizzle` using official `postgres:17.12-alpine` over `PGSSLMODE=verify-full` + `PGSSLROOTCERT` (`Supabase Root 2021 CA`) as `retro_migrator`.
  - Dump size: `80,799` bytes; SHA-256: `ecd10e0b2ecd466b402eefd1263105905c8781eb8e127ec692859c7eb73f5223`.
  - Restored cleanly via `pg_restore` into an isolated ephemeral local `postgres:17.12-alpine` container (`restore_drill`): verified **`26` `app` tables, `4` `drizzle.__drizzle_migrations` rows, and `119` constraints**.
  - Temporary dump file and ephemeral container were immediately deleted; hosted Supabase was never reset, truncated, or seeded.

---

## 8. MCP Security Status & Owner-Confirmed Hygiene Actions

- **Write-enabled `plugin-supabase-supabase`:** Never invoked during Stage A or Stage B; disabled by owner in Cursor Settings → Tools & MCP.
- **Read-only `user-supabase` (`supabase_read_only_user`):** Removed `"supabase"` from `~/.cursor/mcp.json` (`[]`), and Cursor's Supabase OAuth authorization was revoked in Supabase Account Settings → Authorized Apps (owner-confirmed). Ongoing operational/schema inspection uses `retro_ops_readonly` over verified TLS.
- **Admin password hygiene:** Supabase `postgres` administrator password rotated in Supabase Dashboard (owner-confirmed); `STAGE_B_BOOTSTRAP_DATABASE_URL` removed from local `~/.config/project-space/stage-b.env`. Post-rotation connection checks confirmed all four `retro_*` roles remain healthy and unaffected.

---

## 9. Actual Infrastructure Costs & Remaining Pre-Production Limitations

- **Actual infrastructure costs:** **$0** in new paid add-ons (existing Micro compute; zero PITR, zero dedicated IPv4, zero branching, zero managed Redis purchased).
- **Remaining pre-production limitations (tracked in `docs/DEVELOPMENT_PROGRESS.md`, not blockers for local Phase 1C authentication development):**
  - Production-grade backup retention and recovery objectives (RPO/RTO).
  - Restore verification including role ownership and privilege reconstruction (Stage B drill verified schema, migration rows, and constraints with `--no-owner --no-privileges`).
  - Separate production and staging infrastructure before public launch.
  - Hosted Redis and object storage.
  - Email delivery provider.
  - Age-assurance provider.
  - MFA encryption and key management.
  - Remaining moderate and low dependency advisories (`0` critical, `0` high).

## 10. Foundation Closure Approval

- **Stage B review archive:** `project-space-phase-1bs-stage-b-review.zip` (`191` entries, SHA-256 `e8ce222f6d35f5965806fd212ed72c46be0e7d5dc95dddfb501582ac3670d497`, commit `406c29969fba235f4e19969b33e780cfb6a62156`, CI run `48265565947` owner-verified).
- **Status:** Approved for foundation closure and `main` branch integration (`v0.1.0-foundation`). Public registration, website deployment, and Phase 1C implementation remain locked until the dedicated Phase 1C specification is issued.
