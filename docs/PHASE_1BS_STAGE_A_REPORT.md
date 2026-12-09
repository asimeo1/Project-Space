# Phase 1B-S Stage A — Revision 1 Completion Report (Targeted Correction)

**Branch:** `phase-1bs-stage-a-hardening` (supersedes initial Stage A archive `b7ac2dd`)  
**Scope:** Resolves all three confirmed Stage A defects (`node-postgres` TLS override, restricted `retro_migrator` `search_path` / `CREATE SCHEMA` execution, and incomplete Stage B role SQL), adds exact-match PostgreSQL 17.12 CI coverage alongside PostgreSQL 16.6, adds complete 12-dimension `pg_catalog` schema integrity verification (`0002` vs `0003`), records live read-only Supabase inspection facts, and documents MCP security/decommissioning.  
**Hosted Supabase Status:** **ZERO hosted modifications executed.** No MCP write calls (`plugin-supabase-supabase` never invoked), no hosted schemas/tables/roles created, no hosted migrations applied, no paid add-ons purchased, no merge into `main`, and Phase 1C remains paused.

---

## 1. Implementation Summary (Stage A + Revision 1 Corrections)

1. **Authoritative `node-postgres` TLS Configuration (`packages/db/src/tls.ts`):**
   - Eliminated the `pg@8.23.1` / `pg-connection-string` override defect where passing `{ connectionString, ssl }` caused `parse(connectionString)` to overwrite `config.ssl` with `{}` whenever `sslmode=` appeared in the URL, silently dropping pinned `ca` and `servername`.
   - Introduced `buildPostgresPoolConfig()` emitting discrete `host`, `port`, `database`, `user`, `password`, `application_name`, `options`, and `ssl` fields WITHOUT `connectionString`, wired consistently into `client.ts` (API, worker, ops, CLI), `migrate.ts` (migrator), `roles.ts`, and `reset-test-db.ts`.
   - Added real `pg.Client` `ConnectionParameters` assertions AND real PostgreSQL SSLRequest + `node:tls` handshake tests (trusted CA pass, untrusted CA reject, hostname/SAN mismatch reject, conflicting/insecure URL param reject) in `packages/db/src/tls.test.ts`.
2. **Deterministic Migration Execution & Restricted `retro_migrator` Verification (`packages/db/src/migrate.ts` & `migrator-role.integration.test.ts`):**
   - Preserved committed migrations `0000`–`0003` byte-for-byte untouched.
   - Implemented deterministic session `search_path` handling inside `applyMigrationsOnLockedClient()` (`public, app, pg_catalog` during legacy `0000 -> 0003` transition when `app.users` does not exist yet; strictly `app, pg_catalog` immediately after `0003` and for all future migrations `0004+`).
   - Replaced Drizzle's unconditional `CREATE SCHEMA IF NOT EXISTS` with `information_schema.schemata` pre-checks using Drizzle's own `readMigrationFiles()` parser/hasher so a restricted `retro_migrator` owning pre-provisioned `app` and `drizzle` schemas requires **zero** permanent database-wide `CREATE` privilege.
   - Proven live by `migrator-role.integration.test.ts` running fresh `0000 -> 0003`, upgrade `0002 -> 0003`, temporary `public` privilege revocation, idempotent re-run, and a synthetic post-`0003` `app`-schema migration directly as restricted `retro_migrator`.
3. **Comprehensive `pg_catalog` Schema Integrity Diff (`packages/db/src/schema-integrity.integration.test.ts`):**
   - Captures full `pg_catalog` snapshots under `SET search_path = ''` immediately after `0002` (`public`) vs. immediately after `0003` (`app`), normalizing ONLY intentional `public` -> `app` schema relocation, and asserts deep equality across all 12 catalogue dimensions (`26` tables, all columns/types/nullability/defaults, `119` PK/FK/UNIQUE/CHECK constraints, all indexes & partial predicates, sequences/ownership, functions/triggers, table ownership, table & column ACLs, RLS flags/policies, and `drizzle.__drizzle_migrations` 3 -> 4 progression).
4. **PostgreSQL 16.6 + PostgreSQL 17.12 Dual-Version CI Matrix (`.github/workflows/ci.yml`):**
   - Added official `postgres:17.12-alpine` (exact match to hosted Supabase `PostgreSQL 17.12`) alongside `postgres:16.6-alpine` running the complete database suite on both versions locally and in GitHub Actions CI.
5. **Hardened `db-guard.ts` & `zod@4.6.7` Remediation (retained from Stage A):**
   - Positive disposable-DB verification + unconditional blocking of all Supabase direct/pooler/domain/project-ref/IPv4/IPv6/FQDN/override attempts.
   - `zod@4.6.7` only in `pnpm-lock.yaml`; **0 critical, 0 high, 0 active exceptions** (`pnpm security:audit`) and **0 secret leaks** (`pnpm security:secrets`).
6. **Live Read-Only Supabase Inspection & Corrected Unexecuted Stage B SQL:**
   - Recorded live hosted facts from `tiwkuxgetostpherkpsp` via read-only `user-supabase`, corrected Stage B into split **Stage B.1 (Pre-Migration Bootstrap)** and **Stage B.2 (Post-Migration Lockdown & Runtime Grants)** addressing `PUBLIC`, `anon`, `authenticated`, `service_role`, `pg_default_acl`, and PG 16/17 `CREATEROLE` `SET FALSE` ownership transfer, and documented mandatory MCP decommissioning prior to sensitive data.

---

## 2. Exact Changed & Added Files (Full Stage A + Rev 1 Diff vs. `phase-1b-database-foundation`)

### Added Files
- `packages/db/src/schema/app-schema.ts`
- `packages/db/migrations/0003_phase1bs_app_schema.sql`
- `packages/db/migrations/meta/0003_snapshot.json`
- `packages/db/src/tls.ts`
- `packages/db/src/tls.test.ts`
- `packages/db/src/migrator-role.integration.test.ts`
- `packages/db/src/schema-integrity.integration.test.ts`
- `docs/SUPABASE_INTEGRATION_PLAN.md`
- `docs/PHASE_1BS_STAGE_A_REPORT.md`

### Modified Files
- `.github/workflows/ci.yml` — dual `postgres:16.6-alpine` + `postgres:17.12-alpine` database integration matrix
- `packages/db/src/schema/index.ts` and all 13 schema modules (`users.ts`, `credentials.ts`, `sessions.ts`, `tokens.ts`, `mfa.ts`, `age.ts`, `consent.ts`, `rbac.ts`, `security.ts`, `audit.ts`, `outbox.ts`, `platform.ts`, `privacy.ts`)
- `packages/db/migrations/meta/_journal.json`
- `packages/db/src/client.ts`, `migrate.ts`, `roles.ts`, `reset-test-db.ts`, `test-utils.ts`, `db-guard.ts`, `db-guard.test.ts`
- `packages/db/src/foundation.integration.test.ts`, `roles.integration.test.ts`, `reset-rebuild.integration.test.ts`, `migrate-concurrency.integration.test.ts`
- `packages/config/package.json`, `pnpm-lock.yaml`, `packages/config/src/public.ts`, `server.ts`, `server.test.ts`
- `security/dependency-audit-baseline.json`, `docs/DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`, `docs/DEVELOPMENT_PROGRESS.md`

### Preserved Untouched
- `docs/ORIGINAL_MASTER_SPECIFICATION.md`, `docs/BLOGS_SPECIFICATION.md`
- `packages/db/migrations/0000_famous_mongoose.sql`, `0001_phase1b_rev1_hardening.sql`, `0002_phase1b_rev2_hardening.sql`, `0003_phase1bs_app_schema.sql` (immutable forward chain)

---

## 3. Schema Migration Strategy & Integrity Proof (Option A — Forward Migration `0003`)

- `0000`–`0002` remain untouched; `0003_phase1bs_app_schema.sql` creates `"app"`, revokes `PUBLIC` on `"app"`, and atomically relocates all 26 tables via `ALTER TABLE "public"."<t>" SET SCHEMA "app"`.
- `schema-integrity.integration.test.ts` proves exact normalized deep equality across all 12 `pg_catalog` dimensions on BOTH PostgreSQL 16.6 and PostgreSQL 17.12 (not relying on table counts or Drizzle's zero-drift check alone).
- Transient `public` exposure during Stage B `0000 -> 0002` is prevented by three layered controls: (a) owner disables PostgREST Data API in Dashboard before Stage B, (b) migrations execute strictly as `retro_migrator` (NEVER `postgres`, whose live `pg_default_acl` grants `anon`/`authenticated`/`service_role` full DML in `public`), and (c) `ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA public` explicitly revokes `PUBLIC, anon, authenticated, service_role` before `0000` runs.

---

## 4. Security Findings & Resolutions

| Defect / Finding | Root Cause | Resolution & Proof |
|---|---|---|
| `node-postgres` TLS CA override | `pg@8.23.1` merges `parse(connectionString)` over `config`, replacing `config.ssl` with `{}` whenever `sslmode=` is in URL | `buildPostgresPoolConfig()` passes discrete fields without `connectionString`; proven via `pg.Client` `connectionParameters` inspection + real SSLRequest TLS handshakes (trusted CA, untrusted CA, SAN mismatch) |
| Restricted `retro_migrator` `search_path` + `CREATE SCHEMA` failure | Role default `search_path = app, pg_catalog` broke unqualified `0000`–`0002` DDL, and Drizzle's unconditional `CREATE SCHEMA IF NOT EXISTS` required DB-wide `CREATE` | Deterministic `search_path` switching + `schemaExists()` pre-check in `migrate.ts`; proven by running fresh `0000 -> 0003`, upgrade `0002 -> 0003`, and post-`0003` migration directly as restricted `retro_migrator` |
| PG 16/17 non-superuser `CREATEROLE` `SET FALSE` on schema ownership | `CREATE SCHEMA ... AUTHORIZATION retro_migrator` fails unless caller temporarily grants `SET` membership | Stage B.1 SQL uses `GRANT retro_migrator TO CURRENT_USER WITH SET TRUE` -> `CREATE SCHEMA ... AUTHORIZATION` -> immediate `REVOKE retro_migrator FROM CURRENT_USER`; proven on PG 16.6 & PG 17.12 |
| Incomplete Stage B SQL (`service_role`, `pg_default_acl`, temporary `public` privileges) | Live `pg_default_acl` on `tiwkuxgetostpherkpsp` auto-grants `anon`/`authenticated`/`service_role` full DML for `postgres`-created objects in `public` | Split Stage B.1 / B.2 procedure explicitly revokes `PUBLIC`, `anon`, `authenticated`, `service_role` and sets `ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator` |
| `db-guard.ts` Supabase/pooler/IP/override hardening | Original regex missed `supabase.com` / `pooler.supabase.com` / project ref / IP literals | Positive disposable-DB guard + unconditional hosted/Supabase/IP/FQDN blocking; verified offline in `db-guard.test.ts` |
| `GHSA-mrhx-c7xc-m3w5` (`zod@3.25.76` production high) | Unpatched Zod v3 in `@retro-social/config` | Upgraded to `zod@4.6.7`, cleared baseline (`exceptions: []`), verified 0 critical / 0 high / 0 active exceptions |

---

## 5. Live Supabase Read-Only MCP Inspection Results (`tiwkuxgetostpherkpsp`)

Executed strictly over read-only `user-supabase` (`supabase_read_only_user`, `is_superuser = off`, `default_transaction_read_only = on`):
- **PostgreSQL version:** `PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit`
- **Database:** `postgres`, owner `postgres` (`has_database_privilege('postgres', 'postgres', 'CREATE') = true`)
- **`max_connections`:** `60`
- **Schemas (12):** `auth`, `extensions`, `graphql`, `graphql_public`, `information_schema`, `pg_catalog`, `pg_toast`, `pgbouncer`, `public`, `realtime`, `storage`, `vault` (`app` and `drizzle` do not exist yet)
- **Public tables:** `0` (`[]`)
- **Extensions (5):** `pg_stat_statements 1.11`, `pgcrypto 1.3`, `plpgsql 1.0`, `supabase_vault 0.3.2`, `uuid-ossp 1.1`
- **Roles & memberships verified:** `postgres` (`rolsuper = false`, `CREATEROLE`, `CREATEDB`, `REPLICATION`, `BYPASSRLS`), `anon`, `authenticated`, `service_role` (`BYPASSRLS`), `supabase_admin` (`SUPERUSER`), `supabase_read_only_user` (`BYPASSRLS`, member of `pg_read_all_data` & `pg_monitor`), plus standard Supabase internal roles.
- **Live `pg_default_acl`:** `postgres` and `supabase_admin` default ACLs in `public` grant `arwdDxtm` (tables), `rwU` (sequences), and `X` (functions) to `anon`, `authenticated`, and `service_role`.
- **MCP security warning:** `supabase_read_only_user` possesses `BYPASSRLS` and `pg_read_all_data`, making it unsuitable once any sensitive application data is stored. `plugin-supabase-supabase` MUST be disabled in Cursor settings immediately, and `user-supabase` MUST be decommissioned (removed from `~/.cursor/mcp.json` + OAuth revoked in Supabase Account -> Authorized Apps) before storing any sensitive data (see `docs/SUPABASE_INTEGRATION_PLAN.md` §7 for the restricted metadata-only alternative).

---

## 6. Remaining Manual Verification Items Before Stage B

1. **PostgREST Data API & Supabase Auth status:** Cannot be verified through SQL alone; owner MUST confirm in the Supabase Dashboard that Data API is disabled (or `public` and `app` are removed from exposed schemas) and Supabase Auth is disabled.
2. **Supavisor Session-mode regional hostname & Root CA certificate:** Download official Supabase Root CA PEM bundle from the Dashboard for `DATABASE_SSL_CA_PATH` and confirm West EU (Ireland) Supavisor Session-mode (`port 5432`) endpoint.
3. **Disable `plugin-supabase-supabase`:** Confirm the write-enabled plugin MCP is disabled in Cursor settings.

---

## 7. Verification & Test Results (PostgreSQL 16.6 + PostgreSQL 17.12)

- `pnpm install --frozen-lockfile` — **PASS**
- `pnpm format:check` — **PASS**
- `pnpm typecheck` — **PASS** (11 packages)
- `pnpm lint` — **PASS** (0 warnings, 0 errors)
- `pnpm test` — **PASS** (all unit/boundary/config/TLS handshake tests, including 8/8 real `node-postgres` TLS tests)
- `pnpm test:db:integration` on **PostgreSQL 16.6 (`postgres:16.6-alpine`)** — **PASS** (6 integration suites, 24 tests: foundation, concurrency, reset/rebuild, roles, restricted `retro_migrator`, and 12-dimension `pg_catalog` `0002` vs `0003` diff)
- `pnpm test:db:integration` on **PostgreSQL 17.12 (`postgres:17.12-alpine`)** — **PASS** (6 integration suites, 24 tests — exact parity with live hosted Supabase `PostgreSQL 17.12`)
- `pnpm build` — **PASS**
- `pnpm security:audit` — **PASS** (0 critical, 0 high, 0 active exceptions)
- `pnpm security:secrets` — **PASS** (Gitleaks v8.28.0: git history + working tree, 0 leaks)

*(Final commit SHA and remote GitHub Actions CI run URL covering both `PostgreSQL 16.6` and `PostgreSQL 17.12` jobs are recorded in `REVIEW_MANIFEST.txt` inside `project-space-phase-1bs-stage-a-revision-1-review.zip`.)*

---

## 8. Dependency Advisory & Secret Scan Results

- `pnpm-lock.yaml` contains ONLY `zod@4.6.7` (zero `<4.6.6` instances).
- `pnpm security:audit`: `total=3, approved_high_critical=0, unapproved_high_critical=0, expired_exceptions=0, moderate_or_low=3` (**0 critical, 0 high, 0 active exceptions**).
- `pnpm security:secrets`: Gitleaks v8.28.0 scanned full git history and working tree — **0 leaks found**.

---

## 9. Corrected Supabase-Safe Hosted Role-Provisioning SQL Procedure (Stage B — NOT EXECUTED)

**Rules:**
- **DO NOT** run `packages/db/src/roles.ts` against hosted Supabase.
- **DO NOT** run migrations as `postgres` (whose live `pg_default_acl` grants `anon`/`authenticated`/`service_role` full DML in `public`).
- **DO NOT** modify any Supabase-managed schema (`auth`, `storage`, `realtime`, `extensions`, `vault`, `graphql*`, `pgbouncer`) or role (`postgres`, `anon`, `authenticated`, `service_role`, `supabase_*`, `authenticator`, `dashboard_user`).
- **DO NOT** provision `retro_test_runner` on hosted Supabase.
- Substitute 4 distinct secrets-manager-generated passwords (>= 32 chars) for `<MIGRATOR_PW>`, `<API_PW>`, `<WORKER_PW>`, `<OPS_PW>` at execution time only.

### Stage B.1 — Pre-Migration Bootstrap (Execute as `postgres` over `sslmode=verify-full` BEFORE running `0000 -> 0003`)

```sql
-- =============================================================================
-- STAGE B.1 ONLY — DO NOT EXECUTE WITHOUT EXPLICIT OWNER AUTHORIZATION
-- Creates restricted `retro_migrator`, pre-provisions owned `app` and `drizzle`
-- schemas (zero permanent DB-wide CREATE), locks down default privileges for
-- `retro_migrator` against PUBLIC/anon/authenticated/service_role, and grants
-- temporary `public` CREATE strictly for the controlled `0000 -> 0003` window.
-- =============================================================================

-- 1. Create restricted non-superuser migrator role
CREATE ROLE retro_migrator
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD '<MIGRATOR_PW>';

ALTER ROLE retro_migrator SET search_path = app, pg_catalog;

-- Ensure zero permanent database-wide CREATE privilege; CONNECT only
REVOKE ALL ON DATABASE postgres FROM retro_migrator;
GRANT CONNECT ON DATABASE postgres TO retro_migrator;

-- 2. Pre-provision `app` and `drizzle` owned by `retro_migrator` (PG 16/17 CREATEROLE-safe)
GRANT retro_migrator TO CURRENT_USER WITH SET TRUE;
CREATE SCHEMA IF NOT EXISTS app     AUTHORIZATION retro_migrator;
CREATE SCHEMA IF NOT EXISTS drizzle AUTHORIZATION retro_migrator;
REVOKE retro_migrator FROM CURRENT_USER;

-- Lock down `app` and `drizzle` from PUBLIC and all Supabase API roles
REVOKE ALL ON SCHEMA app     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SCHEMA drizzle FROM PUBLIC, anon, authenticated, service_role;

-- 3. Prevent ANY default privileges on objects created by `retro_migrator` (including transient 0000..0002 in public)
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA public
  REVOKE ALL ON TABLES    FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA public
  REVOKE ALL ON ROUTINES  FROM PUBLIC, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app
  REVOKE ALL ON TABLES    FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app
  REVOKE ALL ON ROUTINES  FROM PUBLIC, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA drizzle
  REVOKE ALL ON TABLES    FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA drizzle
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

-- 4. Temporary `public` privilege strictly for legacy `0000 -> 0003` migration window (REVOKED in Stage B.2)
GRANT USAGE, CREATE ON SCHEMA public TO retro_migrator;
```

### Stage B.2 — Post-Migration Lockdown & Runtime Role Provisioning (Execute IMMEDIATELY AFTER `retro_migrator` completes `0000 -> 0003`)

```sql
-- =============================================================================
-- STAGE B.2 ONLY — DO NOT EXECUTE WITHOUT EXPLICIT OWNER AUTHORIZATION
-- Immediately revokes temporary `public` privileges from `retro_migrator`,
-- explicitly locks down all `app` & `drizzle` objects from PUBLIC/anon/
-- authenticated/service_role, and provisions least-privilege runtime roles.
-- =============================================================================

-- 1. Immediately revoke temporary `public` privileges from `retro_migrator`
REVOKE CREATE, USAGE ON SCHEMA public FROM retro_migrator;

-- 2. Create runtime & operational non-superuser login roles
CREATE ROLE retro_api_runtime    LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<API_PW>';
CREATE ROLE retro_worker_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<WORKER_PW>';
CREATE ROLE retro_ops_readonly   LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<OPS_PW>';

ALTER ROLE retro_api_runtime    SET search_path = app, pg_catalog;
ALTER ROLE retro_worker_runtime SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly   SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly   SET default_transaction_read_only = on;
ALTER ROLE retro_ops_readonly   SET statement_timeout = '10s';

REVOKE ALL ON DATABASE postgres FROM retro_api_runtime, retro_worker_runtime, retro_ops_readonly;
GRANT CONNECT ON DATABASE postgres TO retro_api_runtime, retro_worker_runtime, retro_ops_readonly;

-- 3. Execute object-level revocations & grants on `app` and `drizzle` as their owner (`retro_migrator`)
GRANT retro_migrator TO CURRENT_USER WITH SET TRUE;
SET LOCAL ROLE retro_migrator;

-- Explicit defense-in-depth revocation on all Project Space objects
REVOKE ALL ON SCHEMA app     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES    IN SCHEMA app     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA app     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL ROUTINES  IN SCHEMA app     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SCHEMA drizzle FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES    IN SCHEMA drizzle FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA drizzle FROM PUBLIC, anon, authenticated, service_role;

-- retro_api_runtime: USAGE on `app` ONLY (NO CREATE), explicit DML, append-only audit/security logs
GRANT USAGE ON SCHEMA app TO retro_api_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  app.users, app.reserved_usernames, app.user_emails, app.credentials,
  app.sessions, app.device_sessions, app.account_tokens,
  app.mfa_factors, app.mfa_recovery_codes,
  app.user_age_state, app.age_assurance_records,
  app.legal_policies, app.legal_consent_records,
  app.permissions, app.roles, app.role_permissions, app.user_roles, app.staff_invites,
  app.outbox_events, app.branding_config, app.platform_settings,
  app.data_deletion_requests, app.privacy_settings
TO retro_api_runtime;
GRANT SELECT, INSERT ON
  app.audit_logs, app.security_events, app.role_assignment_history
TO retro_api_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO retro_api_runtime;

-- retro_worker_runtime: exact REV1-03 table & COLUMN-level grants on `app` ONLY
GRANT USAGE ON SCHEMA app TO retro_worker_runtime;
GRANT SELECT (id, event_id, event_type, payload_version, payload, status, attempt_count, next_attempt_at, last_error, idempotency_key, created_at, published_at),
      UPDATE (status, attempt_count, next_attempt_at, last_error, published_at)
  ON app.outbox_events TO retro_worker_runtime;
GRANT SELECT (user_id, date_of_birth, age_eligibility, age_band, age_assurance_status, age_assurance_confidence, verified_assurance_record_id, age_restrictions, manual_age_lock, reconciled_at),
      UPDATE (age_eligibility, age_band, age_restrictions, reconciled_at, updated_at)
  ON app.user_age_state TO retro_worker_runtime;
GRANT SELECT (id, idle_expires_at, absolute_expires_at, revoked_at)
  ON app.sessions TO retro_worker_runtime;
GRANT SELECT (id, account_status, deleted_at, scheduled_purge_at)
  ON app.users TO retro_worker_runtime;
GRANT SELECT (id, user_id, status, legal_hold, requested_at, completed_at),
      UPDATE (status, completed_at)
  ON app.data_deletion_requests TO retro_worker_runtime;
GRANT INSERT (category, user_id, request_id, outcome, meta)
  ON app.security_events TO retro_worker_runtime;

-- retro_ops_readonly: non-PII operational metadata & job status columns ONLY
GRANT USAGE ON SCHEMA app TO retro_ops_readonly;
GRANT SELECT ON
  app.platform_settings, app.branding_config, app.legal_policies,
  app.roles, app.permissions, app.role_permissions
TO retro_ops_readonly;
GRANT SELECT (id, event_id, event_type, payload_version, status, attempt_count, next_attempt_at, created_at, published_at)
  ON app.outbox_events TO retro_ops_readonly;
GRANT SELECT (id, status, legal_hold, requested_at, completed_at)
  ON app.data_deletion_requests TO retro_ops_readonly;

RESET ROLE;
REVOKE retro_migrator FROM CURRENT_USER;

-- 4. Mandatory Post-Provisioning Verification Queries (audit attributes, memberships, ownership, privileges)
SELECT r.rolname, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, r.rolinherit,
       has_database_privilege(r.rolname, current_database(), 'CREATE') AS db_create,
       has_schema_privilege(r.rolname, 'public', 'CREATE') AS pub_create,
       COALESCE(ARRAY_AGG(p.rolname) FILTER (WHERE p.rolname IS NOT NULL), ARRAY[]::text[]) AS memberships
FROM pg_roles r
LEFT JOIN pg_auth_members m ON m.member = r.oid
LEFT JOIN pg_roles p ON p.oid = m.roleid
WHERE r.rolname IN ('retro_migrator','retro_api_runtime','retro_worker_runtime','retro_ops_readonly')
GROUP BY r.rolname, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, r.rolinherit
ORDER BY r.rolname;

SELECT DISTINCT schemaname, tableowner FROM pg_tables WHERE schemaname IN ('app','drizzle') ORDER BY 1, 2;

SELECT grantee, has_schema_privilege(grantee, 'app', 'USAGE') AS app_usage, has_schema_privilege(grantee, 'drizzle', 'USAGE') AS drizzle_usage
FROM unnest(ARRAY['public','anon','authenticated','service_role']) AS grantee;

SELECT table_schema, table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema IN ('app','drizzle')
  AND grantee IN ('PUBLIC','anon','authenticated','service_role')
ORDER BY 1, 2, 3, 4; -- MUST return 0 rows

SELECT table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'app'
  AND grantee IN ('retro_worker_runtime','retro_ops_readonly')
ORDER BY grantee, table_name, column_name, privilege_type;
```

---

## 10. Proposed Hosted Migration Runbook (Stage B — NOT EXECUTED)

1. **Pre-flight (abort if any check fails):**
   - Confirm PostgREST Data API and Supabase Auth are disabled in the Dashboard for `tiwkuxgetostpherkpsp`.
   - Confirm `plugin-supabase-supabase` is disabled in Cursor.
   - Download official Supabase Root CA PEM bundle -> `DATABASE_SSL_CA_PATH`.
   - Confirm `public` still has `0` tables and neither `app` nor `drizzle` exists.
2. **Execute Stage B.1 SQL (§9)** as `postgres` over `sslmode=verify-full` + Root CA.
3. **Run committed Drizzle migrations (`0000 -> 0003`) strictly as `retro_migrator`** from a controlled CI/CD runner using Supavisor **Session mode (port `5432`)** + `sslmode=verify-full` + `DATABASE_SSL_CA_PATH` (`pnpm db:migrate`). `applyMigrations()` acquires the session advisory lock, switches `search_path = public, app, pg_catalog` for `0000 -> 0003`, skips redundant `CREATE SCHEMA IF NOT EXISTS` for pre-owned `drizzle`/`app`, atomically relocates all 26 tables to `app`, and pins `search_path = app, pg_catalog`.
4. **Immediately execute Stage B.2 SQL (§9)** to revoke `public` privileges from `retro_migrator`, lock down `PUBLIC`/`anon`/`authenticated`/`service_role`, and provision `retro_api_runtime`, `retro_worker_runtime`, and `retro_ops_readonly`.
5. **Run all Stage B.2 verification queries + negative `42501` privilege checks** (verify `26` tables in `app`, `0` in `public`, `4` rows in `drizzle.__drizzle_migrations`, `0` rows for `PUBLIC`/`anon`/`authenticated`/`service_role` in `table_privileges`, and `42501` denials for API DDL/audit mutation, worker `sessions.token_hash`/`credentials`, and ops `users`/`audit_logs`).
6. **Rollback / Abort:** If any migration fails mid-transaction, PostgreSQL rolls back the failing migration atomically, the advisory lock releases in `finally`, and `app`/`drizzle` can be dropped cleanly before retrying since no production data exists yet.

---

## 11. Current-Plan Logical Backup & Restore Verification Procedure (Zero Paid Add-Ons)

```bash
# Backup `app` and `drizzle` schemas over verified TLS (never commit dumps to Git)
PGSSLMODE=verify-full \
PGSSLROOTCERT=/path/to/supabase-root-ca.crt \
pg_dump \
  --format=custom --compress=9 --no-owner --no-privileges \
  --schema=app --schema=drizzle \
  --file="project-space-$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "postgresql://retro_migrator.tiwkuxgetostpherkpsp@<SUPAVISOR_SESSION_HOST>:5432/postgres"

shasum -a 256 project-space-*.dump

# Restore drill into clean disposable local PostgreSQL 17.12 (never against hosted Supabase)
pg_restore \
  --clean --if-exists --no-owner --no-privileges \
  --dbname="postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5434/retrosocial_test" \
  project-space-<timestamp>.dump
```
Verify restored DB has `26` tables in `app`, `4` rows in `drizzle.__drizzle_migrations`, `119` constraints, and matching row counts.

---

## 12. Remaining Blockers Before Stage B

1. **Owner Review of Revision 1 Deliverables:** Explicit owner approval of `project-space-phase-1bs-stage-a-revision-1-review.zip` and dual-PG CI run.
2. **Manual Supabase Dashboard Hardening:** Disable Data API (PostgREST) & Supabase Auth, download official Supabase Root CA PEM bundle, and disable `plugin-supabase-supabase` in Cursor.

---

## 13. Required Owner Actions Before Authorizing Stage B

1. Review `project-space-phase-1bs-stage-a-revision-1-review.zip` and remote CI run (`verify` + `PostgreSQL 16.6` + `PostgreSQL 17.12`).
2. Disable `plugin-supabase-supabase` in Cursor Settings -> Tools & MCP / Extensions.
3. In the Supabase Dashboard for `tiwkuxgetostpherkpsp`, disable **Data API (PostgREST)** and **Supabase Auth**, and download the official **Supabase Root CA certificate**.
4. Generate and store 4 distinct secrets-manager credentials (`MIGRATOR_DATABASE_URL`, `API_DATABASE_URL`, `WORKER_DATABASE_URL`, `OPS_DATABASE_URL`).
5. Explicitly authorize **Stage B** (hosted execution), and plan to decommission `user-supabase` MCP before any real/sensitive user data is stored.
