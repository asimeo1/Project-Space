# Phase 1B-S Stage A — Local Hardening & Infrastructure Verification Report

**Branch:** `phase-1bs-stage-a-hardening` (branched from `phase-1b-database-foundation`)  
**Scope:** Local hardening, dedicated `app` schema isolation (Option A), Supabase/pooler guard hardening, verified `node-postgres` TLS helper, Zod high-advisory remediation, read-only MCP status check, and Stage B operational procedures.  
**Hosted Supabase Status:** **ZERO hosted modifications executed.** No MCP write access, no hosted schemas/tables/roles created, no hosted migrations applied, no paid add-ons purchased, no merge into `main`, and Phase 1C remains paused.

---

## 1. Implementation Summary

All six Stage A local hardening workstreams were completed and verified locally against PostgreSQL 16.6:
1. **Option A Dedicated PostgreSQL `app` Schema:** Transitioned all 26 tables across all 13 Drizzle schema modules to `pgSchema("app")` via forward migration `0003_phase1bs_app_schema.sql` while keeping committed migrations `0000`, `0001`, and `0002` byte-for-byte untouched. Pinned `search_path = app, pg_catalog` on DB connections and managed roles.
2. **Database Guard Hardening (`db-guard.ts`):** Expanded fail-closed host, username, project-ref, IP literal, and override protection so destructive test and dev-seed scripts can never target Supabase direct hosts (`*.supabase.co`), Supavisor poolers (`*.pooler.supabase.com`), any Supabase domain (`.co`, `.com`, `.net`, `.in`), project ref `tiwkuxgetostpherkpsp`, non-loopback IPv4/IPv6 literals, or custom hosted FQDNs — even if `TEST_DB_ALLOWED_HOST` is set.
3. **Verified `node-postgres` TLS Configuration (`tls.ts`):** Added `resolvePostgresTlsConfig()` wired into `createDb()` and `applyMigrations()`, plus tightened production validation in `@retro-social/config`, enforcing `sslmode=verify-full`, `rejectUnauthorized: true`, hostname verification (`servername`), and optional custom Root CA PEM pinning (`DATABASE_SSL_CA` / `DATABASE_SSL_CA_PATH`) while unconditionally rejecting weak `sslmode` values and `rejectUnauthorized: false`.
4. **Zod High-Severity Advisory Remediation (`GHSA-mrhx-c7xc-m3w5`):** Verified actual published npm registry versions (`zod@4.6.7`), upgraded `@retro-social/config`, regenerated `pnpm-lock.yaml`, removed the baseline exception from `security/dependency-audit-baseline.json`, and proved **0 critical, 0 high, 0 active exceptions** and **0 secret leaks**.
5. **Read-Only Supabase MCP Check:** Inspected available dynamic tools (`GetDynamicTools(pattern: "supabase")`); MCP remains disconnected in this session and is reported honestly as a Stage B pre-flight blocker without attempting unauthorized access.
6. **Hosted Stage B Procedures (Prepared Only — NOT Executed):** Authored the Supabase-safe object-specific role-provisioning SQL procedure, hosted migration runbook, and current-plan logical backup/restore verification procedure (`pg_dump` / `pg_restore`) without paid add-ons.

---

## 2. Exact Changed & Added Files

### Added Files
- `packages/db/src/schema/app-schema.ts` — `appSchema = pgSchema("app")` definition
- `packages/db/migrations/0003_phase1bs_app_schema.sql` — forward migration relocating all 26 tables from `public` to `app` + `REVOKE ALL ON SCHEMA "app" FROM PUBLIC`
- `packages/db/migrations/meta/0003_snapshot.json` — Drizzle v7 snapshot synced to `app` schema (zero drift verified)
- `packages/db/src/tls.ts` — verified `node-postgres` TLS configuration helper (`resolvePostgresTlsConfig`)
- `packages/db/src/tls.test.ts` — unit tests for loopback, `verify-full`, custom CA PEM/env/file pinning, and insecure TLS rejection
- `docs/SUPABASE_INTEGRATION_PLAN.md` — updated integration plan reflecting Stage A completion
- `docs/PHASE_1BS_STAGE_A_REPORT.md` — this report

### Modified Files
- `packages/db/src/schema/index.ts` and all 13 schema modules (`users.ts`, `credentials.ts`, `sessions.ts`, `tokens.ts`, `mfa.ts`, `age.ts`, `consent.ts`, `rbac.ts`, `security.ts`, `audit.ts`, `outbox.ts`, `platform.ts`, `privacy.ts`) — migrated from `pgTable` to `appSchema.table`
- `packages/db/migrations/meta/_journal.json` — appended `0003_phase1bs_app_schema` entry (`0000`, `0001`, `0002` untouched)
- `packages/db/src/client.ts` — pinned `options: "-c search_path=app,pg_catalog"`, wired `resolvePostgresTlsConfig`, exported TLS helper
- `packages/db/src/migrate.ts` — wired `resolvePostgresTlsConfig` into `applyMigrations()`
- `packages/db/src/db-guard.ts` — hardened against Supabase direct/pooler/domain/project-ref/IP/FQDN/override bypasses
- `packages/db/src/db-guard.test.ts` — added offline negative tests covering all Supabase/pooler/IP/override bypass attempts
- `packages/db/src/roles.ts` — updated local/test role provisioning to dedicated `app` schema, `REVOKE ALL ON SCHEMA app FROM PUBLIC`, `ALTER ROLE ... SET search_path = app, pg_catalog`, and column-level grants on `"app"."<table>"`
- `packages/db/src/test-utils.ts` — updated allowlisted truncation to `"app"."<table>"`
- `packages/db/src/reset-test-db.ts` — drops `drizzle`, `app`, and `public` schemas and recreates `public` with `REVOKE ALL ON SCHEMA public FROM PUBLIC`
- `packages/db/src/foundation.integration.test.ts`, `roles.integration.test.ts`, `reset-rebuild.integration.test.ts`, `migrate-concurrency.integration.test.ts` — verified 26 tables in `app`, 0 tables in `public`, 4 applied migrations, `0000 -> 0001 -> 0002 -> 0003` upgrade, and `app` schema + column-level `42501` privilege enforcement
- `packages/config/package.json`, `pnpm-lock.yaml` — upgraded `zod` to `^4.6.7` (`zod@4.6.7` only in lockfile)
- `packages/config/src/public.ts` — updated URL validators to Zod v4 `z.url()`
- `packages/config/src/server.ts` — enforced `sslmode=verify-full` on `DATABASE_URL` in production; removed legacy `ALLOW_INSECURE_DB_URL` and `amazonaws.com` bypasses
- `packages/config/src/server.test.ts` — added TLS enforcement & Zod v4 validation tests
- `security/dependency-audit-baseline.json` — cleared `GHSA-mrhx-c7xc-m3w5` (`exceptions: []`)
- `docs/DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`, `docs/DEVELOPMENT_PROGRESS.md` — recorded Stage A progress and Zod remediation

### Explicitly Preserved Untouched
- `docs/ORIGINAL_MASTER_SPECIFICATION.md`
- `docs/BLOGS_SPECIFICATION.md`
- `packages/db/migrations/0000_famous_mongoose.sql`
- `packages/db/migrations/0001_phase1b_rev1_hardening.sql`
- `packages/db/migrations/0002_phase1b_rev2_hardening.sql`

---

## 3. Schema Migration Strategy (Option A — Forward Migration `0003`)

- **Why Option A with forward migration `0003`:** Preserves immutable migration history (`0000`, `0001`, `0002`) while isolating all 26 Project Space tables inside PostgreSQL schema `app` (away from PostgreSQL/Supabase `public` and PostgREST default schema exposure).
- **Atomicity & constraint preservation:** `ALTER TABLE "public"."<table_name>" SET SCHEMA "app"` moves each table by OID, atomically preserving all primary keys, foreign keys (including composite FK `user_age_state_verified_assurance_fk`), unique constraints, partial unique indexes, CHECK constraints, and owned sequences with zero data loss.
- **Drizzle drift verification:** `drizzle-kit check` (`Everything's fine`) and `drizzle-kit generate` (`No schema changes, nothing to migrate`) confirm exact parity between TypeScript schema definitions and `meta/0003_snapshot.json`.
- **Eliminating temporary `public` exposure on fresh hosted runs (Stage B):** Before applying `0000 -> 0003` on a fresh hosted Supabase database, PostgREST Data API must be disabled (and `public` removed from exposed schemas, with `REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated`) so tables created transiently during `0000 -> 0002` before `0003` relocates them to `app` are never accessible through PostgREST.

---

## 4. Security Findings & Resolutions

| Finding / Gap | Resolution in Stage A | Verification |
|---|---|---|
| `db-guard.ts` only matched `supabase.co` and missed Supavisor pooler (`*.pooler.supabase.com`), `.net`/`.in`, project ref `tiwkuxgetostpherkpsp`, non-loopback IPs, and `TEST_DB_ALLOWED_HOST` FQDN bypasses | Hardened `packages/db/src/db-guard.ts` with unconditional Supabase domain, project-ref (host/user/db/query), dot-qualified pooler username, and non-loopback IPv4/IPv6 rejections; restricted `TEST_DB_ALLOWED_HOST` to single-label internal aliases only | Offline negative unit tests in `packages/db/src/db-guard.test.ts` |
| `node-postgres` (`pg`) does not guarantee strict CA + hostname validation for `sslmode=require`; `config/server.ts` had `ALLOW_INSECURE_DB_URL` and `amazonaws.com` bypasses | Implemented `resolvePostgresTlsConfig()` in `packages/db/src/tls.ts` wired into `createDb()` and `applyMigrations()`; hardened `packages/config/src/server.ts` to require `sslmode=verify-full` with zero bypasses | Unit tests in `packages/db/src/tls.test.ts` and `packages/config/src/server.test.ts` |
| Application tables resided in PostgreSQL `public` schema | Implemented dedicated `app` schema via forward migration `0003_phase1bs_app_schema.sql`, `REVOKE ALL ON SCHEMA app FROM PUBLIC`, and pinned `search_path = app, pg_catalog` | PostgreSQL 16 integration tests (`26` tables in `app`, `0` in `public`, `PUBLIC` privileges `false`) |
| `GHSA-mrhx-c7xc-m3w5` (High — production `zod@3.25.76`) active exception in baseline | Upgraded `@retro-social/config` to verified published `zod@4.6.7` and cleared `security/dependency-audit-baseline.json` (`exceptions: []`) | `pnpm security:audit` (0 critical, 0 high, 0 exceptions) |

---

## 5. Live Supabase Read-Only MCP Inspection Results / Blocker Report

- **Tool check executed:** `GetDynamicTools(pattern: "supabase")` -> returned `matches: []`.
- **Status:** **BLOCKED (Read-Only Supabase MCP server is not connected in this session).**
- **Strict compliance:** In accordance with Stage A rules, **no** alternative hosted access, credentials, API calls, or mutations were attempted against `tiwkuxgetostpherkpsp` (`https://tiwkuxgetostpherkpsp.supabase.co`).
- **Pending read-only queries to execute immediately once read-only MCP is connected (prior to Stage B):**
  ```sql
  SELECT version();
  SELECT nspname, pg_get_userbyid(nspowner) AS owner FROM pg_namespace ORDER BY nspname;
  SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit
    FROM pg_roles WHERE rolname NOT LIKE 'pg_%' ORDER BY rolname;
  SELECT r.rolname AS role, m.rolname AS member
    FROM pg_auth_members am
    JOIN pg_roles r ON r.oid = am.roleid
    JOIN pg_roles m ON m.oid = am.member
    ORDER BY r.rolname, m.rolname;
  SELECT extname, extversion, nspname AS schema
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ORDER BY extname;
  SELECT * FROM pg_default_acl;
  SHOW max_connections;
  SELECT table_schema, table_name, table_type
    FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;
  ```

---

## 6. Remaining Assumptions (Explicitly Unverified Until Live Read-Only MCP)

1. Hosted PostgreSQL major version on `tiwkuxgetostpherkpsp` (assumed PG 15 or PG 16; must verify `version()`).
2. Exact privileges/memberships of Supabase's `postgres` role and default ACLs in `pg_default_acl` (must verify before running Stage B role SQL).
3. Exact `max_connections` and Supavisor Session-mode pool limits on Micro compute.
4. Whether PostgREST Data API and Supabase Auth are currently enabled or disabled on `tiwkuxgetostpherkpsp`.
5. Whether any pre-existing objects currently exist in `public` on `tiwkuxgetostpherkpsp`.
6. Exact Supavisor regional pooler hostname for West EU (Ireland) and Root CA certificate bundle downloaded from Supabase Dashboard.

---

## 7. Verification & Test Results

Executed locally after all Stage A changes against Node `v22.14.0` and Docker PostgreSQL `16.6-alpine`:
- `pnpm install --frozen-lockfile` — **PASS**
- `pnpm format:check` — **PASS**
- `pnpm typecheck` — **PASS**
- `pnpm lint` — **PASS** (0 warnings, 0 errors, including browser/DB boundary rules)
- `pnpm test` — **PASS** (all unit tests across all workspace packages, including hardened `db-guard.test.ts`, `tls.test.ts`, and `server.test.ts`)
- `pnpm test:db:integration` — **PASS** (4 integration suites, 21 PostgreSQL 16 tests: fresh migration, `0000 -> 0001 -> 0002 -> 0003` upgrade, reset/rebuild, 5-way migration concurrency + lock contention + failure recovery, `app` schema isolation, `PUBLIC` revocation, and table + column-level `42501` privilege boundaries)
- `pnpm build` — **PASS**
- `pnpm security:audit` — **PASS** (0 critical, 0 high, 0 active exceptions)
- `pnpm security:secrets` — **PASS** (Gitleaks v8.28.0: git history + working tree, 0 leaks)

*(Exact final commit SHA and remote GitHub Actions CI run URL are recorded in `REVIEW_MANIFEST.txt` inside `project-space-phase-1bs-stage-a-review.zip`.)*

---

## 8. Dependency Advisory & Secret Scan Results

- **Lockfile verification:** `rg "zod@" pnpm-lock.yaml` confirms ONLY `zod@4.6.7` exists in the workspace dependency graph (zero `<4.6.6` instances).
- **`pnpm security:audit`:** `total=3, approved_high_critical=0, unapproved_high_critical=0, expired_exceptions=0, moderate_or_low=3` (**0 critical, 0 high, 0 active exceptions**). Remaining 3 advisories are non-high (`GHSA-36xv-jgw5-4q75` NestJS SSE moderate — unreachable, no SSE usage; `GHSA-67mh-4wv8-2f99` / `GHSA-g7r4-m6w7-qqqr` dev-only esbuild moderate/low).
- **`pnpm security:secrets`:** Gitleaks v8.28.0 scanned full git history and working tree — **0 leaks found**.

---

## 9. Proposed Supabase-Safe Hosted Role-Provisioning SQL Procedure (Stage B — NOT EXECUTED)

**Rules:**
- **DO NOT** run `packages/db/src/roles.ts` against hosted Supabase.
- **DO NOT** touch Supabase-managed schemas (`auth`, `storage`, `realtime`, `extensions`, `vault`, `graphql*`, `pgbouncer`, `pgsodium`) or Supabase-managed roles (`postgres`, `anon`, `authenticated`, `service_role`, `supabase_admin`, `authenticator`, etc.).
- **DO NOT** provision `retro_test_runner` on hosted Supabase.
- Generate 4 distinct, high-entropy passwords (>= 32 chars) in the secrets manager and substitute `<MIGRATOR_PW>`, `<API_PW>`, `<WORKER_PW>`, `<OPS_PW>` at execution time only (never commit or paste into chat).

```sql
-- =============================================================================
-- STAGE B ONLY — DO NOT EXECUTE WITHOUT EXPLICIT OWNER AUTHORIZATION
-- Supabase-safe, object-specific role provisioning for Project Space (`app` + `drizzle`)
-- Execute as hosted `postgres` over verified TLS (sslmode=verify-full) AFTER
-- migrations 0000 -> 0003 have been applied and verified.
-- =============================================================================

-- 1. Create custom non-superuser, NOINHERIT login roles (never touching Supabase roles)
CREATE ROLE retro_migrator       LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<MIGRATOR_PW>';
CREATE ROLE retro_api_runtime    LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<API_PW>';
CREATE ROLE retro_worker_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<WORKER_PW>';
CREATE ROLE retro_ops_readonly   LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<OPS_PW>';

-- Pin secure search_path & read-only/timeout guardrails per role
ALTER ROLE retro_migrator       SET search_path = app, pg_catalog;
ALTER ROLE retro_api_runtime    SET search_path = app, pg_catalog;
ALTER ROLE retro_worker_runtime SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly   SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly   SET default_transaction_read_only = on;
ALTER ROLE retro_ops_readonly   SET statement_timeout = '10s';

-- 2. Lock down Project Space schemas (`app` and `drizzle`) ONLY from PUBLIC & Supabase API roles
REVOKE ALL ON SCHEMA app     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES    IN SCHEMA app     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA app     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL ROUTINES  IN SCHEMA app     FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app REVOKE ALL ON TABLES    FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator IN SCHEMA app REVOKE ALL ON ROUTINES  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON SCHEMA drizzle FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES    IN SCHEMA drizzle FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA drizzle FROM PUBLIC, anon, authenticated;

-- 3. retro_migrator — DDL on `app` and `drizzle` ONLY (zero access to Supabase schemas)
GRANT USAGE, CREATE ON SCHEMA app     TO retro_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES    IN SCHEMA app     TO retro_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA app     TO retro_migrator;
GRANT USAGE, CREATE ON SCHEMA drizzle TO retro_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES    IN SCHEMA drizzle TO retro_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA drizzle TO retro_migrator;

-- 4. retro_api_runtime — USAGE on `app` ONLY (NO CREATE), explicit DML, append-only audit/security logs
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

-- 5. retro_worker_runtime — exact REV1-03 table & COLUMN-level grants on `app` ONLY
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

-- 6. retro_ops_readonly — non-PII operational metadata & job status columns ONLY
GRANT USAGE ON SCHEMA app TO retro_ops_readonly;
GRANT SELECT ON
  app.platform_settings, app.branding_config, app.legal_policies,
  app.roles, app.permissions, app.role_permissions
TO retro_ops_readonly;
GRANT SELECT (id, event_id, event_type, payload_version, status, attempt_count, next_attempt_at, created_at, published_at)
  ON app.outbox_events TO retro_ops_readonly;
GRANT SELECT (id, status, legal_hold, requested_at, completed_at)
  ON app.data_deletion_requests TO retro_ops_readonly;

-- 7. Post-provisioning audit query (MUST return 0 elevated flags and 0 unexpected memberships)
SELECT r.rolname, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, r.rolinherit,
       COALESCE(ARRAY_AGG(p.rolname) FILTER (WHERE p.rolname IS NOT NULL), ARRAY[]::text[]) AS memberships
FROM pg_roles r
LEFT JOIN pg_auth_members m ON m.member = r.oid
LEFT JOIN pg_roles p ON p.oid = m.roleid
WHERE r.rolname IN ('retro_migrator','retro_api_runtime','retro_worker_runtime','retro_ops_readonly')
GROUP BY r.rolname, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, r.rolinherit
ORDER BY r.rolname;
```

---

## 10. Proposed Hosted Migration Runbook (Stage B — NOT EXECUTED)

1. **Pre-flight checks (abort if any fail):**
   - Read-only MCP inspection completed and recorded (PG version >= 15, clean `public` schema, no conflicting `app` or `drizzle` schemas).
   - Supabase Data API (PostgREST) disabled (or `public` and `app` excluded from exposed schemas) and Supabase Auth disabled in the dashboard.
   - Pre-migration `public` lockdown applied (`REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;`) so transient `0000 -> 0002` table creation is never exposed via PostgREST.
   - Supabase Root CA certificate downloaded and mounted at `DATABASE_SSL_CA_PATH` (or `DATABASE_SSL_CA`).
   - Initial logical baseline backup taken (Section 11).
2. **Execute committed Drizzle migrations (`0000 -> 0003`):**
   - Run `pnpm db:migrate` from a controlled CI/CD release runner (never ad hoc SQL, never via MCP) using Supavisor **Session mode (port `5432`, IPv4)** with `?sslmode=verify-full` and `DATABASE_SSL_CA_PATH`.
   - `applyMigrations()` automatically acquires the session advisory lock (`0x52534442`, `0x4d494752`), enforces verified TLS via `resolvePostgresTlsConfig()`, applies `0000` -> `0001` -> `0002` -> `0003`, and releases the lock cleanly.
3. **Apply Stage B Role Provisioning SQL (§9)** and verify post-provisioning audit query returns all `false` flags and empty `memberships`.
4. **Post-migration acceptance verification (read-only + negative privilege checks):**
   - `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'app' AND table_type = 'BASE TABLE';` -> MUST equal `26`.
   - `SELECT count(*) FROM drizzle.__drizzle_migrations;` -> MUST equal `4`.
   - `SELECT has_schema_privilege('public', 'app', 'USAGE'), has_schema_privilege('anon', 'app', 'USAGE'), has_schema_privilege('authenticated', 'app', 'USAGE');` -> MUST all be `false`.
   - Confirm `retro_api_runtime` cannot `UPDATE`/`DELETE` `app.audit_logs` or run DDL (`42501`), `retro_worker_runtime` cannot `SELECT token_hash FROM app.sessions` or `SELECT * FROM app.credentials` (`42501`), and `retro_ops_readonly` cannot `SELECT * FROM app.users` or `app.audit_logs` (`42501`).
5. **Rollback / Abort criteria:** If any migration fails mid-run, Drizzle rolls back the failing migration transaction, the advisory lock is released in `finally`, and the database is restored from the pre-migration logical dump (Section 11) before retrying.

---

## 11. Current-Plan Logical Backup & Restore Verification Procedure (Zero Paid Add-Ons)

Because no paid backup add-ons (PITR or upgraded tiers) are assumed or authorized on the current plan, logical backups and periodic restore drills MUST be performed using standard `pg_dump` / `pg_restore` over verified TLS:

### Logical Backup (`pg_dump` — Application & Migration Schemas Only)
```bash
# Run from a trusted backup runner with PGSSLMODE=verify-full and PGSSLROOTCERT set
# Never commit backup files into Git or store unencrypted dumps on shared disks.
PGSSLMODE=verify-full \
PGSSLROOTCERT=/path/to/supabase-root-ca.crt \
pg_dump \
  --format=custom \
  --compress=9 \
  --no-owner \
  --no-privileges \
  --schema=app \
  --schema=drizzle \
  --file="project-space-$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "postgresql://retro_migrator.tiwkuxgetostpherkpsp@<SUPAVISOR_SESSION_HOST>:5432/postgres"
```
- Compute and store a SHA-256 checksum (`shasum -a 256 *.dump`) alongside encrypted off-host archival storage.

### Restore Verification Drill (Into Disposable Local PostgreSQL 16.6)
```bash
# 1. Start clean disposable local Postgres 16.6 container (never against hosted Supabase)
# 2. Verify SHA-256 checksum of dump file
# 3. Restore into a fresh disposable database:
pg_restore \
  --clean --if-exists \
  --no-owner --no-privileges \
  --dbname="postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test" \
  project-space-<timestamp>.dump

# 4. Verify integrity:
#    - 26 tables in schema `app`
#    - 4 entries in `drizzle.__drizzle_migrations`
#    - All key CHECK constraints & composite FK `user_age_state_verified_assurance_fk` present
#    - Row counts match source snapshot
```

---

## 12. Remaining Blockers Before Stage B

1. **Read-Only Supabase MCP Disconnected:** Must be connected in read-only mode scoped to `tiwkuxgetostpherkpsp` so the live PG version, schemas, roles, memberships, extensions, `pg_default_acl`, and `max_connections` can be verified before executing Stage B.
2. **Owner Review of Stage A Deliverables:** Explicit owner approval of `phase-1bs-stage-a-hardening` (dedicated `app` schema, `db-guard.ts`, `tls.ts`, `zod@4.6.7`, and Stage B procedures).

---

## 13. Required Owner Actions Before Authorizing Stage B

1. Review `project-space-phase-1bs-stage-a-review.zip` and remote CI run for `phase-1bs-stage-a-hardening`.
2. Connect the **read-only** Supabase MCP server for `tiwkuxgetostpherkpsp` so live read-only inspection queries (§5) can be executed and recorded.
3. In the Supabase Dashboard for `tiwkuxgetostpherkpsp`, **disable Data API (PostgREST)** (or remove `public` and `app` from exposed schemas) and **disable Supabase Auth**, and download the official **Supabase Root CA certificate** for `DATABASE_SSL_CA_PATH`.
4. Provision 4 distinct per-role secrets in the deployment secrets manager (`MIGRATOR_DATABASE_URL`, `API_DATABASE_URL`, `WORKER_DATABASE_URL`, `OPS_DATABASE_URL`).
5. Explicitly authorize **Stage B** (hosted migration + role provisioning) and separately authorize when to merge into `main`.
