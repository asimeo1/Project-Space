# Development Progress

## Current phase

**Phase 1B-S Stage B — Controlled Supabase Infrastructure Deployment** completed on branch `phase-1bs-stage-b-integration` (hosted `tiwkuxgetostpherkpsp` bootstrapped, migrated `0000`–`0003` as `retro_migrator`, locked down, and verified over TLS; no merge into `main`; Phase 1C remains paused) → **awaiting owner Stage B sign-off**.

## Status board

| Phase | Status | Notes |
|---|---|---|
| 0 Planning | **Approved** | revision-1 accepted |
| 1A Engineering foundation | **Approved** | Closed at `32cea74` |
| 1B Database foundation | **Conditionally approved** | Revision 2 verified on `phase-1b-database-foundation` |
| 1B-S Stage A (Local Hardening — Rev 2) | **Approved for Stage B** | Baseline `914910358a283fe8ab9d7ec773f5f1e4d9d682c2` |
| 1B-S Stage B (Hosted Supabase) | **Complete — awaiting owner sign-off** | Hosted PG `17.12` (`tiwkuxgetostpherkpsp`) bootstrapped (`app`/`drizzle` + 4 `retro_*` roles), migrated (`0000`–`0003`, 26 `app` tables, 0 `public` tables, 119 constraints), locked down (0 effective privilege leaks), verified via 4-role probes + TLS/session-affinity/advisory-lock checks + isolated PG 17.12 `pg_dump`/`pg_restore` drill; see `PHASE_1BS_STAGE_B_REPORT.md` |
| 1C Authentication | **Paused** | Explicit owner ACK required after Phase 1B-S sign-off |
| 1D–1G | Queued | |
| Blogs requirements addendum | **Documentation accepted for planning** | 16 sections, 41 proposed categories, 66 `REQ-BLOG*` IDs; not implemented |
| 2–13 | Not started | |

## Session log

| Date | Summary |
|---|---|
| 2026-12-09 | Phase 0 docs + scaffold + review packages |
| 2026-12-09 | Phase 0 audit corrections revision-1 |
| 2026-12-09 | Phase 0 approved; Phase 1A authorized and implemented; stop before 1B |
| 2026-12-09 | Phase 1A final verification: dependency security review, overrides, docs, GitHub/CI |
| 2026-12-09 | Phase 1A approved; Phase 1B authorised; security remediation register; db foundation implemented |
| 2026-12-09 | Phase 1B docs completion: incorporated complete 16-section Blogs specification addendum (`BLOGS_SPECIFICATION.md`, 66 `REQ-BLOG*` IDs, 41 categories, Decision Register, roadmap) |
| 2026-12-09 | Phase 1B Revision 1: resolved all 11 external audit findings (`P1B-01`..`P1B-11`) — fail-closed DB/seed guards, safe reset/rebuild, advisory-locked migrations, forward migration `0001`, deterministic age-state model, auth/audit/outbox invariants, live PostgreSQL least-privilege roles, ESLint/dep-graph boundaries, pinned Gitleaks + expiring dependency security gate, 48 unit + 19 PG integration tests |
| 2026-12-09 | Phase 1B Revision 2 (Final Targeted Hardening): resolved all 6 residual findings (`REV1-01`..`REV1-06`) — forward migration `0002` (boolean JSONB & policy age CHECKs, `verified_assurance_record_id` composite FK, free-form event field CHECKs), dual prod+full strict dependency gate, column-level PostgreSQL worker/ops role hardening & elevated-role refusal, advisory-locked deadlock-free reset+rebuild & URL option allowlist + non-superuser CI role, 52 unit + 21 PG integration tests, complete archive with `pnpm-lock.yaml` |
| 2026-12-09 | Phase 1B-S Stage A (Local Hardening): implemented Option A dedicated PostgreSQL `app` schema via forward migration `0003_phase1bs_app_schema.sql` (preserving `0000`–`0002` untouched), hardened `db-guard.ts` against all Supabase direct/pooler/domain/project-ref/IP/override bypasses, implemented verified `node-postgres` TLS helper (`tls.ts` enforcing `sslmode=verify-full` + optional Root CA pinning), upgraded `@retro-social/config` to `zod@4.6.7` (0 critical / 0 high / 0 active exceptions), prepared Supabase-safe hosted role, migration, and logical backup/restore procedures (`docs/PHASE_1BS_STAGE_A_REPORT.md`). Zero hosted Supabase modifications executed. |
| 2026-12-09 | Phase 1B-S Stage A Revision 1 (Targeted Correction): fixed `pg@8.23.1` `connectionString` TLS override via authoritative `buildPostgresPoolConfig()` + real SSLRequest TLS handshake tests; fixed deterministic `search_path` + `schemaExists()` pre-check in `migrate.ts` verified directly under restricted `retro_migrator` (fresh `0000->0003`, upgrade `0002->0003`, post-`0003`); added 12-dimension `pg_catalog` `0002`-vs-`0003` diff; added PostgreSQL `17.12` (exact hosted match) alongside `16.6` in CI matrix; recorded live read-only MCP findings (`tiwkuxgetostpherkpsp`), corrected unexecuted Stage B.1/B.2 SQL (`PUBLIC`/`anon`/`authenticated`/`service_role`/`pg_default_acl`), and documented MCP decommissioning before sensitive data. Zero hosted modifications executed. |
| 2026-12-09 | Phase 1B-S Stage A Revision 2 (Final Pre-Deployment Corrections): resolved `P1BS-R1-01` (per-migration `syncMigrationSearchPath()` switching to `app, pg_catalog` immediately after `0003` within a single fresh `0000->0004` batch, verified by unqualified `CREATE TABLE` integration test), resolved `P1BS-R1-02` (fail-closed `resolveMigrationExecutionPolicy()` + live `strictMigratorPrivileges` verification wired into `migrate-cli.ts` and `applyMigrations()` rejecting wrong DB, port `6543`, missing TLS/CA, `postgres`, privileged roles, and runtime/ops roles before any DDL), and tightened unexecuted Stage B.1/B.2 SQL with global+schema default-ACL revocations, transactional temporary `SET` memberships, bidirectional `pg_auth_members`, and effective `has_*_privilege` verification. Zero hosted modifications executed. |
| 2026-12-09 | Phase 1B-S Stage B (Controlled Supabase Infrastructure Deployment): created `phase-1bs-stage-b-integration` from `9149103`, enforced authoritative `policy.verifyIdentity` directly inside `applyMigrations()`, completed read-only preflight on `tiwkuxgetostpherkpsp` (PG `17.12`), obtained Owner Gate 1 & Gate 2 approvals, executed Stage B.1 bootstrap (`app`/`drizzle` + 4 `retro_*` roles + global/schema default-ACL lockdown), Stage B.2 migrations (`0000`–`0003` as `retro_migrator` over `sslmode=verify-full` + Root CA: 26 `app` tables, 0 `public` tables, 119 constraints, 4 migration hashes), Stage B.3 lockdown (0 effective privilege leaks across `PUBLIC`/`anon`/`authenticated`/`service_role`, live 4-role negative probes verified), and Stage B.4 connectivity/session-affinity/advisory-lock checks + isolated local PG 17.12 `pg_dump`/`pg_restore` drill (`26|4|119`). Published `docs/PHASE_1BS_STAGE_B_REPORT.md` and `project-space-phase-1bs-stage-b-review.zip`. |
