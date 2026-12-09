# Phase 1B Final Targeted Hardening Report (Revision 2)

**Branch:** `phase-1b-database-foundation`  
**Prior reviewed commit:** `92ee8ba4cf3de48b9c2b7b3de2525b247d1729f5` (Revision 1 archive SHA-256: `8c08655e6cf0fdc5ca0bb5f997c589fdfa68b7be73de9c107ecef259a2a83e17`)  
**Scope:** Targeted residual corrections `REV1-01` through `REV1-06` only — no architecture rebuild, no Phase 1C authentication endpoints, no Blogs implementation, no merge into `main`.  
**Preserved specifications:** `docs/ORIGINAL_MASTER_SPECIFICATION.md`, `docs/BLOGS_SPECIFICATION.md`, `packages/db/migrations/0000_famous_mongoose.sql`, and `packages/db/migrations/0001_phase1b_rev1_hardening.sql` remain untouched.

---

## Executive Summary

All six residual findings (`REV1-01` through `REV1-06`) identified during independent static source inspection of Revision 1 have been resolved, verified with expanded unit and live PostgreSQL 16.6 integration tests, verified in remote GitHub Actions CI, and packaged into `project-space-phase-1b-revision-2-review.zip` (including `pnpm-lock.yaml`, full source, and per-file SHA-256 manifest).

| Finding | Area | Status | Primary Artifacts |
|---|---|---|---|
| `REV1-01` | Age protection invariants | **Resolved** | `packages/db/migrations/0002_phase1b_rev2_hardening.sql`, `packages/db/src/schema/age.ts`, `packages/db/src/age.ts`, `packages/db/src/age.test.ts`, `packages/db/src/foundation.integration.test.ts` |
| `REV1-02` | Strict dependency security gate | **Resolved** | `scripts/check-dependency-audit.mjs`, `scripts/check-dependency-audit.d.mts`, `packages/db/src/security-gate.test.ts` |
| `REV1-03` | Database role provisioning | **Resolved** | `packages/db/src/roles.ts`, `packages/db/src/provision-roles.ts`, `packages/db/src/roles.integration.test.ts` |
| `REV1-04` | Database operation coordination | **Resolved** | `packages/db/src/db-guard.ts`, `packages/db/src/migrate.ts`, `packages/db/src/reset-test-db.ts`, `packages/db/src/test-utils.ts`, `.github/workflows/ci.yml`, `packages/db/src/db-guard.test.ts`, `packages/db/src/migrate-concurrency.integration.test.ts`, `packages/db/src/reset-rebuild.integration.test.ts` |
| `REV1-05` | Event contract limitations & free-form field hygiene | **Resolved** | `packages/db/src/events.ts`, `packages/db/src/schema/{audit,security,outbox}.ts`, `packages/db/migrations/0002_phase1b_rev2_hardening.sql`, `packages/db/src/events.test.ts`, `docs/SECURITY_ARCHITECTURE.md` |
| `REV1-06` | Complete review archive (including `pnpm-lock.yaml`) | **Resolved** | `project-space-phase-1b-revision-2-review.zip` with `REVIEW_MANIFEST.txt` |

---

## Detailed Resolution Matrix

### REV1-01 — Age Protection Invariants

- **Prior gap / reproduction:**
  1. `user_age_state_restrictions_obj_chk` checked JSONB key existence (`?`) but did not reject non-boolean values (e.g. `"false"` or `1`) or extra unapproved keys, nor did PostgreSQL reject direct writes granting `allowAdultCapabilities: true` to minors (`minor_16_17`), underage/unresolved users, unverified adults (`self_declared`/`pending_vendor`), or accounts with `manual_age_lock = true`.
  2. `age_assurance_status IN ('failed','manual_review')` was not prevented at the DB level from pairing with `age_eligibility = 'eligible_16_plus'`.
  3. `user_age_state.age_assurance_status = 'verified'` had no relational link proving a supporting `'verified'` row in `age_assurance_records` for that exact user.
  4. `computeProtectiveAgeRestrictions` defaulted `allowUnsolicitedAdultMessages: true` for verified adults despite unapproved interaction policies in `DECISION_REGISTER.md`.
  5. `prepareControlledDobCorrection` defaulted missing confidence to `100` (`?? 100`) and conflated input validation with RBAC actor authorization; `reconcileAgeState` only checked `ageEligibility` and `ageBand` drift.
- **Correction:**
  - Forward migration `0002_phase1b_rev2_hardening.sql` (with legacy row normalization) and `packages/db/src/schema/age.ts`:
    - Added `verified_assurance_record_id uuid` to `user_age_state` and composite unique constraint `age_assurance_records_id_user_status_uniq (id, user_id, status)`.
    - Added composite FK `user_age_state_verified_assurance_fk (verified_assurance_record_id, user_id, age_assurance_status) REFERENCES age_assurance_records(id, user_id, status) ON DELETE RESTRICT ON UPDATE RESTRICT` paired with `user_age_state_verified_record_chk`. Direct DB writes cannot set `'verified'` without an existing `'verified'` record belonging to the exact same `user_id`, and revoking/changing that record's status is blocked by PostgreSQL (`23503`) unless `user_age_state` is downgraded first.
    - Hardened `user_age_state_restrictions_obj_chk` using `COALESCE(jsonb_typeof(age_restrictions -> '<key>'), '') = 'boolean'` (null-safe under PostgreSQL 3-valued logic) and exact 5-key verification.
    - Added `user_age_state_assurance_consistency_chk` (`failed`/`manual_review` cannot pair with `eligible_16_plus`) and `user_age_state_restrictions_policy_chk` (using null-safe `COALESCE(age_restrictions -> '<key>', 'null'::jsonb) = 'false'::jsonb` whenever `manual_age_lock = true` OR `age_eligibility <> 'eligible_16_plus'` OR `age_band <> 'adult'` OR `age_assurance_status <> 'verified'`).
  - `packages/db/src/age.ts`:
    - Set `allowUnsolicitedAdultMessages: false` by default even for verified adults (adult-minor interaction policies remain gated in `DECISION_REGISTER.md`; no vendor selected).
    - Removed fabricated confidence (`?? 100`); added explicit `ConfidenceStatus` (`"missing" | "below_threshold" | "meets_threshold"`) so missing confidence (`null`) is preserved explicitly and never unlocks `allowAdultCapabilities`.
    - Added `computeEffectiveAgePermissions(stored, asOfDate)` computing authoritative permissions via fresh DOB evaluation intersected with validated stored flags (stored flags can only narrow, never widen).
    - Upgraded `reconcileAgeState` to detect drift across `ageEligibility`, `ageBand`, `ageAssuranceStatus`, `verifiedAssuranceRecordId`, `manualAgeLock`, all 5 `ageRestrictions` booleans, and `reconciledAt`.
    - Split pure input validation (`validateDobCorrectionInput`) from external RBAC authorization (`DobCorrectionAuthorizationProof` required by `prepareControlledDobCorrection`).
- **Tests:** 11 unit tests in `packages/db/src/age.test.ts` + direct SQL negative PostgreSQL tests in `packages/db/src/foundation.integration.test.ts` verifying exact SQLSTATEs (`23514`, `23503`) and constraint names.
- **Remaining limitations:** Final adult-minor interaction policy (`MSG-ADULT-MINOR`) and age-assurance provider selection (`AGE-ASSURANCE-PROVIDER`) remain open in `DECISION_REGISTER.md`; real RBAC actor authorization producing `DobCorrectionAuthorizationProof` will be implemented in Phase 1C/1D.

---

### REV1-02 — Strict Dependency Security Gate

- **Prior gap / reproduction:**
  1. `typeof parsed.advisories !== "object"` accepted `null` and arrays `[]`; malformed advisory entries without ID/module/severity were silently coerced.
  2. `expiresAt` regex `/^\d{4}-\d{2}-\d{2}$/` accepted impossible calendar dates (e.g. `2026-02-30`).
  3. Duplicate exception IDs silently overwrote earlier entries in `Map`.
  4. Exception `severity` and `scope` (`prod` vs `dev`) were not enforced during matching — a `high` exception could silently approve a `critical` escalation, and a `dev`-only exception could silently cover a production dependency.
  5. Scanner signals and unexpected exit codes outside `{0, 1}` were not rejected explicitly.
- **Correction:**
  - `scripts/check-dependency-audit.mjs` & `scripts/check-dependency-audit.d.mts`:
    - Strict `isPlainObject` validation for root payload and `advisories`; rejects `null`, arrays, registry `{ error: ... }` payloads, and any advisory entry missing non-empty identifier, `module_name`, or recognized severity (`info|low|moderate|high|critical`).
    - Added `assertValidCalendarIsoDate` (UTC calendar round-trip rejecting `2026-02-30`, `2026-02-29`, etc.).
    - Duplicate exception detection by `advisoryId` and `(advisoryId, package)`.
    - Enforces exact severity match against `high|critical` baseline exceptions (any `high -> critical` escalation fails closed with `severity_mismatch`).
    - Executes BOTH `pnpm audit --json --prod` and `pnpm audit --json` (full workspace) to establish authoritative `prod` vs `dev` scope; fails closed with `scope_mismatch` whenever a `dev`-only exception affects production (or if `prodAuditJson` proof is omitted).
    - Added `validateAuditProcessResult` failing closed on `res.error`, non-null `res.signal`, or exit status outside `{0, 1}`.
    - Retained the single expiring `zod` (`GHSA-mrhx-c7xc-m3w5`, `prod`, `high`, `expiresAt: 2027-01-31`) gate before Phase 1C authentication approval without suppressing any advisories.
- **Tests:** 7 unit test cases in `packages/db/src/security-gate.test.ts` covering all malformed payloads, invalid calendar dates, duplicates, `high -> critical` escalations, `dev -> prod` scope violations, and scanner error/exit-code failures; verified live via `pnpm security:audit`.
- **Remaining limitations:** `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`, high/prod) remains open under its expiring baseline exception and MUST be resolved or formally gated before Phase 1C authentication approval.

---

### REV1-03 — Database Role Provisioning

- **Prior gap / reproduction:**
  1. `provisionDatabaseRoles` did not call `verifyConnectedDatabaseIdentity` before DDL, did not inspect existing role privileges/memberships prior to altering, and did not explicitly enforce/post-verify all five non-privileged role flags (`rolsuper`, `rolcreatedb`, `rolcreaterole`, `rolreplication`, `rolbypassrls`) and zero inherited memberships.
  2. Stale `DATABASE`, `ROUTINE`, and `drizzle` schema grants were not revoked before re-granting.
  3. `retro_worker_runtime` had broad `SELECT *` on `sessions` (exposing `token_hash`, `ip`, `user_agent`), `SELECT *` on `users` (exposing identity PII), and unrestricted `UPDATE` on `user_age_state` (including `date_of_birth` and `manual_age_lock`).
  4. `retro_ops_readonly` had broad `SELECT *` on `audit_logs`, `security_events`, `users`, and `outbox_events` (including `payload`).
  5. Only a single shared `rolePassword` option was supported.
- **Correction:**
  - `packages/db/src/roles.ts` & `packages/db/src/provision-roles.ts`:
    - Verifies live connected database identity via `verifyConnectedDatabaseIdentity` on the pinned client inside `try/finally` before any DDL.
    - Queries `pg_roles` + `pg_auth_members` before altering and fails closed if any managed role holds unexpected elevated attributes (`SUPERUSER`, `CREATEDB`, `CREATEROLE`, `REPLICATION`, `BYPASSRLS`) or inherited memberships; never modifies unrelated roles.
    - Explicitly enforces least-privilege attributes (`LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` on superuser connections; `LOGIN NOINHERIT NOCREATEROLE` on PG 16 non-superuser `CREATEROLE` connections where PG 16 forbids non-`CREATEDB` callers from passing `NOCREATEDB` on `ALTER ROLE`), followed by mandatory post-verification of all five attributes and zero memberships.
    - Revokes stale `DATABASE`, `SCHEMA public`, `ALL TABLES/SEQUENCES/ROUTINES IN SCHEMA public`, and `drizzle` schema grants before re-granting.
    - Enforces PostgreSQL **column-level grants** for `retro_worker_runtime`: zero access to `sessions.token_hash`/`ip`/`user_agent`, zero access to `users.username`/`display_name`/`public_account_id`, no `UPDATE` on `user_age_state.date_of_birth`/`manual_age_lock`/`age_assurance_status`, and insert-only on `security_events`.
    - Restricts `retro_ops_readonly` to non-PII operational metadata tables and non-payload status columns on `outbox_events` and `data_deletion_requests` (zero access to `audit_logs`, `security_events`, `users`, `outbox_events.payload`, `credentials`, `sessions`, or DOB).
    - Supports distinct per-role credentials (`rolePasswords` / `DB_ROLE_*_PASSWORD`), keeping shared passwords strictly limited to isolated local/test convenience.
- **Tests:** 6 live PostgreSQL 16.6 integration tests in `packages/db/src/roles.integration.test.ts` verifying all 5 flags + zero memberships, column-level `42501` denials for worker & ops roles, stale-grant revocation, and elevated-role refusal.
- **Remaining limitations:** Production role provisioning remains out-of-band (IaC/DBA tooling with distinct secrets-manager-managed credentials and automated rotation); privileged audit-log read access for human security investigators belongs to future application RBAC / dedicated audited security-read roles in Phase 1D/1F.

---

### REV1-04 — Database Operation Coordination

- **Prior gap / reproduction:**
  1. `parsePostgresUrl` did not reject query parameters (e.g. `?host=`, `?dbname=`, `?user=`, `?options=`) or multi-host connection strings that could override validated URL parameters.
  2. `verifyConnectedDatabaseIdentity` returned `isSuperuser` without rejecting superuser connections by default.
  3. `createMigratedTestDb` ran `applyMigrations` before verifying live connected identity; `truncateAllAppTables` ran verification and `TRUNCATE` on the pool rather than one pinned client.
  4. `resetTestDatabase` dropped schemas outside the migration advisory lock and then re-entered `applyMigrations` on a second pool (race window / deadlock risk if naively locked).
  5. `pool.connect()` sat outside `try/finally` in `migrate.ts`, `reset-test-db.ts`, and `roles.ts`, leaking pools on connection acquisition failure.
  6. CI ran tests directly as bootstrap superuser `retrosocial_ci`.
- **Correction:**
  - `packages/db/src/db-guard.ts`: strict query-parameter allowlist (`sslmode`, `application_name`, `connect_timeout`), multi-host rejection, and `verifyConnectedDatabaseIdentity(..., { allowSuperuser: false })` default superuser refusal.
  - `packages/db/src/migrate.ts`: extracted `acquireMigrationAdvisoryLock`, `releaseMigrationAdvisoryLock`, and `applyMigrationsOnLockedClient`; added optional `verifyIdentity` executed on the pinned client BEFORE DDL; wrapped `pool.connect()` inside `try/finally`.
  - `packages/db/src/reset-test-db.ts`: pins ONE `PoolClient` inside `try/finally` across non-superuser live identity verification, advisory lock acquisition, transactional `DROP/CREATE SCHEMA`, and `applyMigrationsOnLockedClient` — zero race window, zero second connection, zero deadlock.
  - `packages/db/src/test-utils.ts`: verifies live non-superuser identity BEFORE applying test migrations in `createMigratedTestDb`, and pins one `PoolClient` across identity verification + `TRUNCATE TABLE` in `truncateAllAppTables`.
  - `.github/workflows/ci.yml`: bootstraps dedicated non-superuser `retrosocial_test` role owning `retrosocial_test` so CI executes migrations, resets, truncates, role provisioning, and integration tests strictly as a non-superuser role (`allowSuperuser: false`).
- **Tests:** Expanded `db-guard.test.ts` (override options, multi-host, superuser rejection), `migrate-concurrency.integration.test.ts` (5-way concurrent `resetTestDatabase` + `applyMigrations` racing without deadlocks + lock contention timeout on `resetTestDatabase`), and `reset-rebuild.integration.test.ts` (`0000 -> 0001 -> 0002` upgrade + constraint verification).
- **Remaining limitations:** Local Docker Compose dev container's default bootstrap user (`retrosocial_dev`) remains a local-only superuser for `APP_ENV=local` seeding/dev convenience; production migrations must run as non-superuser `retro_migrator` over a direct session-mode connection.

---

### REV1-05 — Event Contract Limitations & Free-Form Field Hygiene

- **Prior gap / reproduction:**
  - `requestId`, `sourceContext`, `ip`, `countryApprox`, and `idempotencyKey` lacked strict format/length checks in `events.ts` and DB CHECK constraints, allowing accidental logging of HTTP headers, credentialed URLs, or arbitrary text; docs needed explicit non-overclaiming language around the generic metadata validator.
- **Correction:**
  - Added strict validators in `packages/db/src/events.ts` (`validateOptionalRequestId`, `validateOptionalSourceContext`, `validateOptionalIpAddress` via `net.isIP`, `validateOptionalCountryApprox`, `validateOptionalIdempotencyKey`) and matching DB CHECK constraints in `0002_phase1b_rev2_hardening.sql` (`audit_logs_request_id_chk`, `audit_logs_source_context_chk`, `security_events_request_id_chk`, `security_events_ip_chk`, `security_events_country_approx_chk`, `outbox_events_idempotency_key_chk`).
  - Documented explicitly in `events.ts`, `docs/SECURITY_ARCHITECTURE.md`, and `docs/DATABASE_SCHEMA.md` that:
    1. Generic key-fragment and regex checks are a **preliminary defensive layer only**, not comprehensive secret detection.
    2. Future authentication, recovery, and MFA events (Phase 1C+) MUST use explicit allowlisted event-specific schemas.
    3. Privileged event writers must never accept arbitrary user-controlled metadata.
    4. Direct database access bypasses validated application event writers and is not equivalent to them.
- **Tests:** Added unit tests in `packages/db/src/events.test.ts` and PostgreSQL `23514` constraint assertions in `packages/db/src/foundation.integration.test.ts`.
- **Remaining limitations:** Full event-specific allowlisted schemas for auth/recovery/MFA and outbox delivery workers belong to Phase 1C+ and are intentionally not built prematurely in Phase 1B.

---

### REV1-06 — Complete Review Archive

- **Prior gap:** `project-space-phase-1b-revision-1-review.zip` omitted `pnpm-lock.yaml` and application `src/` trees, limiting independent dependency and boundary verification.
- **Correction:** Generated `project-space-phase-1b-revision-2-review.zip` containing `pnpm-lock.yaml`, all workspace manifests, all application and package source (`apps/*/src/**`, `packages/*/src/**`), TypeScript/ESLint/Prettier/boundary configs, all committed migrations and snapshots (`0000`, `0001`, `0002`), security scripts, dependency baseline, `.gitleaks.toml`, CI workflow, role provisioning, tests, documentation, and `REVIEW_MANIFEST.txt` with commit SHA, remote CI URL, and per-file SHA-256 hashes — excluding `.env*`, secrets, `node_modules/`, build outputs, DB volumes, and previous `.zip` archives.
