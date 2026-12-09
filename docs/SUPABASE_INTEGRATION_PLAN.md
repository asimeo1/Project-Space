# Project Space — Supabase Managed PostgreSQL Integration Plan (Phase 1B-S)

**Status:** **Stage A (Local Hardening & Infrastructure Verification) COMPLETE** on branch `phase-1bs-stage-a-hardening` — **Stage B (Hosted Supabase Setup) LOCKED / NOT EXECUTED** (zero hosted database modifications; no merge into `main`; Phase 1C remains paused)  
**Target Hosted Project:** `Project Space`  
**Supabase Project Reference:** `tiwkuxgetostpherkpsp`  
**Project URL:** `https://tiwkuxgetostpherkpsp.supabase.co`  
**Region / Compute:** West EU (Ireland) / Micro (current plan — **zero paid add-ons authorized**)  
**Repository / Branch:** `asimeo1/Project-Space` (`phase-1bs-stage-a-hardening` branched from `phase-1b-database-foundation`)

---

## Epistemic Classification Legend

Every technical statement in this document is explicitly tagged:
- **[VERIFIED FACT]** — Directly verified in the repository, migrations (`0000`–`0003`), `pnpm-lock.yaml`, local PostgreSQL 16.6 tests, or GitHub Actions CI.
- **[ASSUMPTION / PENDING LIVE READ-ONLY VERIFICATION]** — Standard Supabase managed PostgreSQL behavior that has **not yet been queried live** against `tiwkuxgetostpherkpsp` because the read-only Supabase MCP server remains disconnected in this session (`GetDynamicTools(pattern: "supabase")` returned `matches: []`).
- **[STAGE B ACTION — NOT EXECUTED]** — Hosted Supabase configuration or SQL procedure prepared for Stage B, strictly held for explicit owner authorization after Stage A review.

---

## 1. Preserved Architecture & Non-Goals

**[VERIFIED FACT]** Project Space's architecture is preserved unchanged:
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

## 2. Dedicated Application Schema (`app`) — Option A Implemented **[VERIFIED FACT]**

**[VERIFIED FACT]** Stage A implemented **Option A (Dedicated PostgreSQL `app` Schema)** via forward migration `0003_phase1bs_app_schema.sql`:
- **Committed migration history preserved untouched:** `0000_famous_mongoose.sql`, `0001_phase1b_rev1_hardening.sql`, and `0002_phase1b_rev2_hardening.sql` are byte-for-byte unchanged.
- **Forward migration `0003_phase1bs_app_schema.sql`:** Creates schema `"app"`, executes `REVOKE ALL ON SCHEMA "app" FROM PUBLIC`, and atomically relocates all 26 tables via `ALTER TABLE "public"."<table_name>" SET SCHEMA "app"` (preserving every primary key, foreign key, composite FK, unique index, partial index, CHECK constraint, and owned sequence).
- **Drizzle schema parity:** All 13 schema modules under `packages/db/src/schema/` use `appSchema = pgSchema("app")` (`appSchema.table(...)`), verified with `drizzle-kit check` and `drizzle-kit generate` reporting **zero schema drift**.
- **Secure `search_path`:** `packages/db/src/client.ts` pins `options: "-c search_path=app,pg_catalog"`, and `packages/db/src/roles.ts` sets `ALTER ROLE <role> SET search_path = app, pg_catalog` for all managed roles.
- **Eliminating transient `public` exposure during fresh Stage B hosted initialization:** Before running `0000 -> 0003` on a fresh hosted Supabase database in Stage B, the owner MUST first disable Supabase Data API (PostgREST) / remove `public` from exposed schemas and revoke `PUBLIC`/`anon`/`authenticated` privileges on `public` so that tables created transiently during `0000 -> 0002` before `0003` moves them to `app` are never exposed via PostgREST.

---

## 3. Managed PostgreSQL Compatibility Matrix

| Dimension | Local / CI Baseline **[VERIFIED FACT]** | Hosted Supabase (`tiwkuxgetostpherkpsp`) | Stage A / Stage B Control |
|---|---|---|---|
| PostgreSQL version | `16.6-alpine` | **[ASSUMPTION / PENDING]** PG 15.x or 16.x | Verify `SELECT version();` via read-only MCP before Stage B. |
| Superuser access | Local/CI `retrosocial_test` is non-superuser `CREATEROLE` | **[ASSUMPTION / PENDING]** No true `SUPERUSER`; `postgres` is privileged non-superuser | Dedicated Supabase-safe SQL procedure in `PHASE_1BS_STAGE_A_REPORT.md` §9 (never runs local `roles.ts` against hosted DB). |
| Managed schemas | `app`, `drizzle`, locked-down `public` | **[ASSUMPTION / PENDING]** `public`, `auth`, `storage`, `realtime`, `extensions`, `vault`, etc. | All 26 Project Space tables isolated in `app`; Supabase-managed schemas strictly untouched. |
| Managed roles | Custom roles only | **[ASSUMPTION / PENDING]** `postgres`, `anon`, `authenticated`, `service_role`, `supabase_admin`, etc. | Strictly untouched; object-specific grants on `app` and `drizzle` only. |
| Session advisory locks | `pg_try_advisory_lock(0x52534442, 0x4d494752)` | **[ASSUMPTION / PENDING]** Supported on Direct (`5432`) and Supavisor **Session mode (`5432`)**; unsupported on Transaction mode (`6543`) | Pin `retro_migrator` strictly to Supavisor Session mode (port `5432`). |
| Verified TLS | `resolvePostgresTlsConfig()` enforced in `client.ts` & `migrate.ts` | **[VERIFIED FACT — Driver Control]** Rejects `sslmode=require`/omitted/`rejectUnauthorized: false` on non-loopback hosts | Mandatory `sslmode=verify-full` + `rejectUnauthorized: true` + `servername` + optional Supabase Root CA (`DATABASE_SSL_CA` / `DATABASE_SSL_CA_PATH`). |

---

## 4. Connection Architecture, Initial Session-Mode Pooling & Verified TLS

**[VERIFIED FACT]** Initial hosted pooling uses **Supavisor Session mode (port `5432`, IPv4-compatible, $0 add-on cost)** for all workloads until live workload telemetry justifies evaluating Transaction mode (port `6543`, which prohibits session advisory locks and named prepared statements):

| Workload | Role | Endpoint Mode (Initial) | Port | Pool Max (Micro) | TLS Requirement **[VERIFIED FACT]** |
|---|---|---|---|---|---|
| Migrations (CI/CD release job) | `retro_migrator` | Supavisor **Session mode** | `5432` | `1` (pinned client) | `sslmode=verify-full` + `rejectUnauthorized: true` + Supabase Root CA |
| NestJS API (`apps/api`) | `retro_api_runtime` | Supavisor **Session mode** | `5432` | `8` per instance | `sslmode=verify-full` + `rejectUnauthorized: true` + Supabase Root CA |
| Background Workers (`apps/worker`) | `retro_worker_runtime` | Supavisor **Session mode** | `5432` | `4` per instance | `sslmode=verify-full` + `rejectUnauthorized: true` + Supabase Root CA |
| Operational Read-Only | `retro_ops_readonly` | Supavisor **Session mode** | `5432` | `2` | `sslmode=verify-full` + `rejectUnauthorized: true` + Supabase Root CA |
| Local Development | `retrosocial_dev` | Local Docker PG 16.6 (`127.0.0.1`) | `5433` | `5` | Local loopback only |
| Automated Tests / CI | `retrosocial_test` | Local Docker (`127.0.0.1:5433`) / CI PG (`127.0.0.1:5432`) | `5433` / `5432` | `5` | Local loopback only |

### Verified `node-postgres` TLS Driver Behavior **[VERIFIED FACT]**
- `node-postgres` (`pg`) does not guarantee strict CA + hostname verification when relying solely on `sslmode=require` in a URL string.
- Stage A introduced `resolvePostgresTlsConfig()` in `packages/db/src/tls.ts`, wired into both `createDb()` (`packages/db/src/client.ts`) and `applyMigrations()` (`packages/db/src/migrate.ts`), plus strict production validation in `packages/config/src/server.ts`:
  - Requires `sslmode=verify-full` on all non-loopback connections (rejects omitted `sslmode`, `disable`, `allow`, `prefer`, `require`, `verify-ca`).
  - Unconditionally rejects `rejectUnauthorized: false` and removes the legacy `ALLOW_INSECURE_DB_URL` / `amazonaws.com` bypasses.
  - Passes explicit `tls.ConnectionOptions` (`{ rejectUnauthorized: true, servername: target.host, ca? }`) with optional PEM Root CA pinning via `DATABASE_SSL_CA` or `DATABASE_SSL_CA_PATH`.

---

## 5. Database Guard Hardening **[VERIFIED FACT]**

`packages/db/src/db-guard.ts` now unconditionally blocks destructive test operations and local development seeding against:
- Direct Supabase hosts (`*.supabase.co`), Supavisor pooler hosts (`*.pooler.supabase.com`), and all Supabase domains (`supabase.com`, `supabase.net`, `supabase.in`).
- Known hosted project ref `tiwkuxgetostpherkpsp` (and optional `SUPABASE_PROJECT_REF` env) appearing in hostname, username (`<role>.tiwkuxgetostpherkpsp`), database name, or query options — even over loopback tunnels.
- Dot-qualified Supavisor pooler usernames (`<role>.<project_ref>`).
- Non-loopback IPv4/IPv6 literals (including IPv4-mapped IPv6) and custom hosted FQDNs — never overridable via `TEST_DB_ALLOWED_HOST` (which now permits single-label internal container aliases only).
- Verified by offline negative unit tests in `packages/db/src/db-guard.test.ts` (zero live commands ever executed against Supabase).

---

## 6. Dependency Security — Zod High-Advisory Remediated **[VERIFIED FACT]**

- Upgraded `@retro-social/config` from `zod@^3.24.1` to verified published `zod@^4.6.7`, regenerated `pnpm-lock.yaml`, adapted `packages/config/src/public.ts` (`z.url()`), and cleared `GHSA-mrhx-c7xc-m3w5` from `security/dependency-audit-baseline.json` (`exceptions: []`).
- `pnpm security:audit` passes with **0 critical, 0 high, and 0 active exceptions**; `pnpm security:secrets` passes with **0 leaks**.

---

## 7. Current-Plan Backup & Recovery Reality (Zero Paid Add-Ons)

- **No paid add-ons are assumed or authorized:** Do **not** assume daily automated backups or Point-in-Time Recovery (PITR) exist on the current plan, and do **not** purchase PITR, extra compute, dedicated IPv4, branching, or managed Redis.
- **Stage A deliverable:** A repeatable logical backup & restore verification procedure (`pg_dump -Fc` -> `pg_restore` into disposable local PostgreSQL 16.6 with schema, table-count, constraint, and index verification) is documented in `docs/PHASE_1BS_STAGE_A_REPORT.md` §11.
- **Pre-public-launch gate (later phase):** Revisit managed automated backup retention / PITR before any real user data or public registration is enabled.

---

## 8. Stage B Gate & Remaining Blockers

See `docs/PHASE_1BS_STAGE_A_REPORT.md` §§5, 9–13 for:
- Read-only Supabase MCP blocker details (MCP disconnected in this session).
- Prepared (unexecuted) Supabase-safe hosted role-provisioning SQL procedure.
- Prepared (unexecuted) Stage B hosted migration runbook (`0000 -> 0003` with pre-flight `public` lockdown).
- Required owner actions before authorizing Stage B.
