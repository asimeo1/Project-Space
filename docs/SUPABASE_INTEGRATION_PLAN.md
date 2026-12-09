# Project Space — Supabase Managed PostgreSQL Integration Plan (Phase 1B-S)

**Status:** **Stage A — Revision 2 (Final Pre-Deployment Corrections) COMPLETE** on branch `phase-1bs-stage-a-hardening` — **Stage B (Hosted Supabase Setup) LOCKED / NOT EXECUTED** (zero hosted database modifications; no merge into `main`; Phase 1C remains paused)  
**Target Hosted Project:** `Project Space`  
**Supabase Project Reference:** `tiwkuxgetostpherkpsp`  
**Project URL:** `https://tiwkuxgetostpherkpsp.supabase.co`  
**Region / Compute:** West EU (Ireland) / Micro (current plan — **zero paid add-ons authorized**)  
**Repository / Branch:** `asimeo1/Project-Space` (`phase-1bs-stage-a-hardening`)

---

## Epistemic Classification Legend

Every technical statement in this document is explicitly tagged:
- **[VERIFIED FACT — REPO/CI]** — Directly verified in the repository, migrations (`0000`–`0003`), `pnpm-lock.yaml`, local PG 16.6 & PG 17.12 test runs, or GitHub Actions CI.
- **[VERIFIED FACT — LIVE READ-ONLY MCP]** — Directly verified via non-mutating `SELECT` queries over the project-scoped read-only `user-supabase` MCP connection (`supabase_read_only_user`, `default_transaction_read_only = on`) against `tiwkuxgetostpherkpsp`.
- **[MANUAL DASHBOARD VERIFICATION REQUIRED]** — Setting that cannot be verified through SQL alone and MUST be confirmed in the Supabase Dashboard before Stage B (e.g. PostgREST Data API disablement, Supabase Auth disablement, Root CA bundle download).
- **[STAGE B ACTION — NOT EXECUTED]** — Hosted Supabase configuration or SQL procedure prepared for Stage B, strictly held for explicit owner authorization after Stage A Rev 1 review.

---

## 1. Preserved Architecture & Non-Goals

**[VERIFIED FACT — REPO/CI]** Project Space's architecture is preserved unchanged:
- **Frontend:** Next.js (`apps/web`) + separate untrusted profile sandbox (`apps/sandbox-renderer`)
- **Backend & Workers:** NestJS (`apps/api`) + background workers (`apps/worker`)
- **Data Access:** Drizzle ORM (`@retro-social/db`) over dedicated PostgreSQL schema `app`
- **Auth & RBAC:** Custom opaque server-managed sessions + custom deny-by-default RBAC
- **Supporting Infrastructure:** Redis + S3-compatible object storage + moderation/safety pipeline

**Explicit non-goals (prohibited):**
- Do **not** adopt Supabase Auth, Supabase Data API (PostgREST), Supabase Edge Functions, or Supabase Realtime.
- Do **not** enable Supabase automatic GitHub deployments, database branching, or any paid add-ons (PITR, extra compute, dedicated IPv4, managed Redis).
- Do **not** execute ad hoc schema changes via MCP or the Supabase SQL Editor outside committed Drizzle migrations.

---

## 2. Live Hosted Supabase Inspection Findings (`tiwkuxgetostpherkpsp`) **[VERIFIED FACT — LIVE READ-ONLY MCP]**

Executed exclusively over read-only `user-supabase` (`session_user = supabase_read_only_user`, `is_superuser = off`, `default_transaction_read_only = on`); write-capable `plugin-supabase-supabase` was NEVER invoked:

| Inspection Dimension | Live Verified Result on `tiwkuxgetostpherkpsp` | Architectural / Stage B Impact |
|---|---|---|
| **PostgreSQL Version** | `PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit` | Exact-version `postgres:17.12-alpine` added to CI matrix alongside `postgres:16.6-alpine`. |
| **Database & Owner** | Database `postgres`, owner `postgres` (`datacl`: `postgres=CTc/postgres`, `has_database_privilege('postgres', 'postgres', 'CREATE') = true`) | `postgres` is non-superuser `CREATEROLE` + DB owner; Stage B.1 uses `GRANT retro_migrator TO CURRENT_USER WITH SET TRUE` temporarily to assign `app`/`drizzle` ownership without permanent DB-wide `CREATE` for `retro_migrator`. |
| **Connection Limit** | `max_connections = 60` | Strict per-service pool caps required (Session-mode initial pooling, total runtime pools well under 60). |
| **Existing Schemas** | `auth` (`supabase_admin`), `extensions` (`postgres`), `graphql` (`supabase_admin`), `graphql_public` (`supabase_admin`), `information_schema`, `pg_catalog`, `pg_toast`, `pgbouncer` (`pgbouncer`), `public` (`pg_database_owner`), `realtime` (`supabase_admin`), `storage` (`supabase_admin`), `vault` (`supabase_admin`) | Neither `app` nor `drizzle` exists yet; Supabase-managed schemas remain strictly untouched. |
| **Existing Tables in `public`** | `0` tables (`list_tables(schemas: ["public"])` returned `[]`) | Clean target database ready for controlled Stage B initialization. |
| **Installed Extensions** | `pg_stat_statements 1.11` (`extensions`), `pgcrypto 1.3` (`extensions`), `plpgsql 1.0` (`pg_catalog`), `supabase_vault 0.3.2` (`vault`), `uuid-ossp 1.1` (`extensions`) | Migrations `0000`–`0003` rely solely on built-in `gen_random_uuid()`; zero additional extensions required. |
| **Non-System Roles** | `anon`, `authenticated`, `authenticator`, `dashboard_user`, `postgres` (`CREATEROLE`, `CREATEDB`, `REPLICATION`, `BYPASSRLS`, `rolsuper = false`), `service_role` (`BYPASSRLS`), `supabase_admin` (`SUPERUSER`), `supabase_auth_admin`, `supabase_etl_admin`, `supabase_privileged_role`, `supabase_read_only_user` (`BYPASSRLS`, member of `pg_read_all_data` & `pg_monitor`), `supabase_realtime_admin`, `supabase_replication_admin`, `supabase_storage_admin` | Strictly untouched. Note critical security property of `supabase_read_only_user` (see §7). |
| **Critical `pg_default_acl` Finding** | Objects created by `postgres` or `supabase_admin` in `public` **automatically grant full DML (`arwdDxtm`) on tables, `rwU` on sequences, and `X` on functions to `anon`, `authenticated`, and `service_role`** | **CRITICAL:** Migrations `0000 -> 0003` MUST NEVER be run as `postgres`. Running strictly as `retro_migrator` with explicit `ALTER DEFAULT PRIVILEGES FOR ROLE retro_migrator` revocations prevents `anon`/`authenticated`/`service_role` from ever receiving privileges on Project Space tables even transiently during `0000 -> 0002`. |
| **PostgREST Data API & Auth Status** | **[MANUAL DASHBOARD VERIFICATION REQUIRED]** Not determinable via SQL alone | Owner MUST verify PostgREST Data API is disabled (or `public` and `app` excluded from exposed schemas) and Supabase Auth is disabled in the Dashboard prior to Stage B. |

---

## 3. Dedicated Application Schema (`app`) & Deterministic Migration Execution **[VERIFIED FACT — REPO/CI]**

- **Committed migrations `0000`–`0003` preserved byte-for-byte untouched.**
- **Deterministic `search_path`, mandatory hosted identity verification, & zero DB-wide `CREATE` (`packages/db/src/migrate.ts`, `migrate-cli.ts`, `db-guard.ts`):**
  - `applyMigrationsOnLockedClient()` uses Drizzle's `readMigrationFiles()` parser/hasher and checks `information_schema.schemata` before issuing `CREATE SCHEMA IF NOT EXISTS`, allowing restricted `retro_migrator` owning pre-provisioned `app` and `drizzle` schemas to execute all migrations with **zero** permanent database-wide `CREATE` privilege.
  - `syncMigrationSearchPath()` runs before and after **every** pending migration inside the transaction: `public, app, pg_catalog` while `app.users` does not exist (`0000`–`0003`), switching **immediately** to `app, pg_catalog` right after `0003` — before executing any `0004+` migration in the same fresh batch (`P1BS-R1-01`).
  - `migrate-cli.ts` (`runMigrateCli()`) and `applyMigrations()` enforce fail-closed `resolveMigrationExecutionPolicy()` + `strictMigratorPrivileges: true` for hosted migrations (`APP_ENV=staging|production`, approved host/`SUPABASE_PROJECT_REF`, port `5432` rejecting `6543`, `sslmode=verify-full` + Root CA, and live verification of `current_database()`, `current_user = session_user = 'retro_migrator'`, non-superuser, zero elevated privileges/memberships BEFORE any DDL) (`P1BS-R1-02`).
- **Comprehensive `pg_catalog` integrity verification (`packages/db/src/schema-integrity.integration.test.ts`):** Proves 100% equality across all 12 PostgreSQL catalogue dimensions (tables, columns, types, nullability, defaults, PKs, FKs including composite FK, unique/CHECK constraints, indexes & partial predicates, sequences, triggers/functions, ownership, table/column ACLs, RLS settings/policies, and migration history) between `0002` (`public`) and `0003` (`app`) on BOTH PostgreSQL 16.6 and PostgreSQL 17.12.

---

## 4. Connection Architecture, Initial Session-Mode Pooling & Authoritative TLS

**[VERIFIED FACT — REPO/CI]** Initial hosted pooling uses **Supavisor Session mode (port `5432`, IPv4-compatible, $0 add-on cost)** for all workloads until live telemetry justifies evaluating Transaction mode:

| Workload | Role | Endpoint Mode (Initial) | Port | Pool Max (Micro) | Authoritative TLS Mechanism **[VERIFIED FACT — REPO/CI]** |
|---|---|---|---|---|---|
| Migrations (CI/CD release job) | `retro_migrator` | Supavisor **Session mode** | `5432` | `1` (pinned client) | `buildPostgresPoolConfig()` (`sslmode=verify-full`, `rejectUnauthorized: true`, `servername`, `tls.checkServerIdentity`, pinned Supabase Root CA) |
| NestJS API (`apps/api`) | `retro_api_runtime` | Supavisor **Session mode** | `5432` | `8` per instance | `buildPostgresPoolConfig()` via `createDb()` |
| Background Workers (`apps/worker`) | `retro_worker_runtime` | Supavisor **Session mode** | `5432` | `4` per instance | `buildPostgresPoolConfig()` via `createDb()` |
| Operational Read-Only | `retro_ops_readonly` | Supavisor **Session mode** | `5432` | `2` | `buildPostgresPoolConfig()` via `createDb()` |
| Local Development | `retrosocial_dev` | Local Docker PG (`127.0.0.1`) | `5433` | `5` | Local loopback only |
| Automated Tests / CI | `retrosocial_test` | Local Docker / CI PG 16.6 & PG 17.12 | `5433` / `5432` | `5` | Local loopback only |

### Authoritative `node-postgres` TLS Driver Behavior **[VERIFIED FACT — REPO/CI]**
- **Defect corrected in Rev 1:** `pg@8.23.1` (`lib/connection-parameters.js`) merges `pg-connection-string`'s `parse(config.connectionString)` *over* `config`, replacing `config.ssl` with `{}` whenever `sslmode=` appears in `connectionString` and silently dropping `ca` and `servername`.
- **Single authoritative mechanism (`buildPostgresPoolConfig` in `packages/db/src/tls.ts`):**
  - Strictly validates URL syntax, allowlisted query params, and rejects conflicting/insecure parameters (`ssl`, `sslcert`, `sslkey`, `sslrootcert`, `uselibpqcompat`, `sslnegotiation`, duplicate `sslmode`, non-`verify-full` `sslmode` on non-loopback hosts, and `rejectUnauthorized: false`).
  - Emits discrete `host`, `port`, `database`, `user`, `password`, `application_name`, `options`, and `ssl` fields WITHOUT passing `connectionString` to `pg.Pool`/`pg.Client`, so `pg-connection-string` can never override `ssl`.
  - Wired consistently into `client.ts`, `migrate.ts`, `roles.ts`, and `reset-test-db.ts`, and verified with real `pg.Client` `ConnectionParameters` inspection + real PostgreSQL SSLRequest TLS handshakes (trusted CA pass, untrusted CA reject, hostname/SAN mismatch reject) in `packages/db/src/tls.test.ts`.

---

## 5. Database Guard Hardening & Dependency Security **[VERIFIED FACT — REPO/CI]**

- `packages/db/src/db-guard.ts` enforces positive disposable-DB identification + live `verifyConnectedDatabaseIdentity()` AND unconditionally blocks all Supabase direct/pooler/domain hosts (`*.supabase.co`, `*.pooler.supabase.com`, `supabase.com`, `supabase.net`, `supabase.in`), hosted project ref `tiwkuxgetostpherkpsp` anywhere in host/user/DB/query, dot-qualified pooler usernames, non-loopback IPv4/IPv6 literals, and custom hosted FQDNs (non-overridable via `TEST_DB_ALLOWED_HOST`).
- `@retro-social/config` upgraded to verified published `zod@4.6.7`, `security/dependency-audit-baseline.json` cleared (`exceptions: []`), `pnpm security:audit` passes with **0 critical, 0 high, 0 active exceptions**, and `pnpm security:secrets` passes with **0 leaks**.

---

## 6. Current-Plan Backup & Recovery Reality (Zero Paid Add-Ons)

- **No paid add-ons assumed or authorized:** Do not assume daily backups or PITR exist on the current plan; do not purchase PITR, extra compute, dedicated IPv4, branching, or managed Redis.
- Logical backup (`pg_dump -Fc --schema=app --schema=drizzle` over `PGSSLMODE=verify-full` + `PGSSLROOTCERT`) and disposable local PG 16.6 / PG 17.12 `pg_restore` verification drill are documented in `docs/PHASE_1BS_STAGE_A_REPORT.md` §11.

---

## 7. MCP Security Policy & Mandatory Decommissioning Before Sensitive Data

- **Immediate control:** Disable `plugin-supabase-supabase` (which exposes write/project-mutation tools) in Cursor settings; use ONLY project-scoped read-only `user-supabase` during pre-data infrastructure inspection.
- **Broad privilege warning **[VERIFIED FACT — LIVE READ-ONLY MCP]**:** `supabase_read_only_user` holds `BYPASSRLS = true` and membership in `pg_read_all_data`. Once real user data or credentials exist in `app`, `user-supabase` could read `app.credentials`, `app.sessions`, `app.user_age_state` (DOB), and user PII regardless of prompt-level restrictions.
- **Mandatory decommissioning before storing any sensitive data:**
  1. Remove `"supabase"` from `~/.cursor/mcp.json` (and verify no project `.cursor/mcp.json` exists).
  2. Disable `plugin-supabase-supabase` in Cursor Settings -> Tools & MCP / Extensions.
  3. Revoke Cursor's Supabase MCP OAuth grant under Supabase Account Settings -> Authorized Apps.
- **Restricted schema-inspection alternative (post-data):** Use `retro_ops_readonly` (or a dedicated `retro_schema_inspector` role with `NOINHERIT`, `NOBYPASSRLS`, zero `pg_read_all_data`, zero `SELECT` on user/auth/PII tables, and `USAGE` only on `app` + `SELECT` on `drizzle.__drizzle_migrations`) executed via controlled read-only CLI scripts over `sslmode=verify-full`.

---

## 8. Stage B Gate

See `docs/PHASE_1BS_STAGE_A_REPORT.md` §§9–13 for the corrected, unexecuted **Stage B.1 (Pre-Migration Bootstrap)** and **Stage B.2 (Post-Migration Lockdown & Runtime Grants)** SQL procedures, hosted migration runbook, logical backup/restore procedure, and required owner actions.
