# Stage C.2 — Worker baseline + heartbeat remediation (APPROVAL GATE)

**Status:** Hosted Stage C.2 database execution **COMPLETE** on staging `tiwkuxgetostpherkpsp` (2026-12-15T23:46:12Z; commit `61151ee`). Evidence: `~/.config/project-space/stage-c2-execution/`. Owner later reported manual Railway deploys of API, worker, and sandbox (deployment IDs recorded in `docs/WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`); those deploys are **reported**, not independently SHA-verified. Full infrastructure acceptance remains pending. Cursor agents do **not** deploy.  
**Merged from:** `hotfix/worker-staging-baseline-heartbeat`  
**Target:** Supabase staging `tiwkuxgetostpherkpsp`

## Problem summary

1. Worker called `seedPhase9Progression` but has **SELECT-only** grants on progression catalogues → `42501` every 2s.  
2. Heartbeat inserted into `ops_structured_events` with **zero** worker grants → `42501`.  
3. `worker_ready` meant Redis-only, masking dependency failures.

## Code remediation (this branch)

- Removed configuration seeding from `ProgressionEventWorker`.
- Added `assessPhase9Baseline` / `initializePhase9Baseline` + `pnpm db:init:phase9-baseline`.
- Missing baseline: defer without claiming; deduplicated `worker_phase9_baseline_deferred`; bounded backoff; recovery log.
- Migration `0031_worker_heartbeat_emit_fn`: SECURITY DEFINER publisher hard-coding `service=worker`, `category=worker.heartbeat`.
- Canonical matrix: `GRANT EXECUTE` on that function only — **no** table DML/SELECT for worker on `ops_structured_events`.
- Readiness: process / Redis / database / baseline / heartbeat / `processorsEnabled` / `fullyReady`.

## SECURITY DEFINER audit (0031)

| Check | Result |
|---|---|
| `search_path` pinned | `SET search_path = pg_catalog, app` on the function |
| Object references | Schema-qualified `"app"."ops_structured_events"` only; no dynamic SQL |
| Ownership | Created/replaced by migrator apply path; worker is not owner and cannot `CREATE OR REPLACE` / `ALTER` |
| `PUBLIC` EXECUTE | `REVOKE ALL … FROM PUBLIC` |
| Unauthorized roles | Conditional `REVOKE ALL` from Supabase platform roles + `retro_api_runtime` / `retro_ops_readonly` / `retro_test_runner` when present |
| Intended EXECUTE | Only `retro_worker_runtime` via canonical `roles.ts` + `STAGE_C2_HOSTED_FORWARD.sql` |
| Spoofing | `service`, `category`, `severity` hard-coded; environment allow-listed; message/metadata length-bounded |
| Disclosure | `RETURNS void`; no `RETURNING`; worker has no table SELECT on ops events |
| Table access | Worker retains **no** INSERT/SELECT/UPDATE/DELETE on `ops_structured_events` |
| Forward/rollback consistency | Forward = single `GRANT EXECUTE`; rollback = exact inverse `REVOKE EXECUTE`; neither drops the function or mutates data |

Residual note: caller-supplied `p_metadata` / `p_message` are written into the heartbeat row after validation. They cannot change service/category/severity, but a compromised worker process could still place non-sensitive operational fields in metadata (pid/uptime today). That is accepted for heartbeat diagnostics.

## Hosted execution order (when separately authorized)

### A. Schema (migration)

Apply `packages/db/migrations/0031_worker_heartbeat_emit_fn.sql` via the Stage C migrator path (`APP_ENV=staging`, `retro_migrator`, verify-full TLS). Expected journal tip tag: `0031_worker_heartbeat_emit_fn` (**32** journal rows, idx 0–31).

### B. Grant

Apply [`STAGE_C2_HOSTED_FORWARD.sql`](STAGE_C2_HOSTED_FORWARD.sql) (SHA below).

### C. Baseline data

As `retro_api_runtime` (not worker):

```bash
APP_ENV=staging DATABASE_URL=… DATABASE_SSL_CA_PATH=… pnpm db:init:phase9-baseline
```

See [`PHASE9_BASELINE_INITIALIZATION.md`](PHASE9_BASELINE_INITIALIZATION.md).

### D. Railway worker redeploy + acceptance

1. Redeploy worker image containing this hotfix.  
2. Expect logs: `worker_process_started`, `worker_redis_ok`, `worker_database_ok`, `worker_phase9_baseline_ok` (or deferred until step C), `worker_processors_enabled`, heartbeat without `worker_heartbeat_unavailable`.  
3. No repeating `worker_phase9_events_error`.  
4. `fullyReady` true only when baseline + heartbeat ok.

## Artifacts & SHA-256

| Artifact | Path | SHA-256 |
|---|---|---|
| Forward grant SQL | `docs/STAGE_C2_HOSTED_FORWARD.sql` | `d9e251eaa4d08d0c9b7720b7b56a6ec2aaab3a26909d54eeaf4bd4dc8c65c4ac` |
| Rollback SQL | `docs/STAGE_C2_HOSTED_ROLLBACK.sql` | `ad8f8865555212db5cc8f41210a3d324c8df70a5b5ffc5383e16dc585db51ac5` |
| Migration | `packages/db/migrations/0031_worker_heartbeat_emit_fn.sql` | `2ef60bfef96d0fb680c7203df7f0c6a0956123a9b8d848eb2581ff2393a17e59` |

## Preflight privilege differences (expected)

| Check | Before C.2 | After C.2 |
|---|---|---|
| Worker EXECUTE `emit_worker_heartbeat` | false (or function missing) | **true** |
| Worker SELECT/INSERT `ops_structured_events` | false | **false** |
| Worker INSERT `xp_rule_versions` | false | **false** |
| API INSERT progression catalogues | true | true |
| `xp_rule_versions` row count (after init) | 0 | ≥1 active v1 |

## Post-execution security verification

- Worker forbidden: credentials, MFA, `sessions.token_hash`, `message_bodies` still `42501`.  
- Worker cannot `SELECT`/`UPDATE`/`DELETE` `ops_structured_events`.  
- Append-only API grants on audit/ops tables unchanged.  
- No platform-role app grants.

## Rollback boundary (layered — do not conflate)

| Layer | Action | Effect | Not in scope |
|---|---|---|---|
| **A. Grant rollback** | Apply [`STAGE_C2_HOSTED_ROLLBACK.sql`](STAGE_C2_HOSTED_ROLLBACK.sql) | Revokes worker `EXECUTE` only; heartbeat inserts fail closed again | Does **not** drop the function; does **not** touch journal; does **not** delete ops rows |
| **B. Application rollback** | Redeploy prior worker image / revert hotfix deploy | Restores old worker behavior in app code | Does **not** revoke DB EXECUTE by itself; pair with A if grant was applied |
| **C. Migration journal** | **Leave `0031` applied** | Function remains owned by migrator; journal tip stays `0031_worker_heartbeat_emit_fn` | Do **not** delete journal rows or invent reverse DDL as routine rollback |
| **D. Baseline / user data** | **Preserve** | Provisional catalogues and user progression data stay | Do **not** DELETE legitimate progression configuration or user XP/achievement data as routine rollback |

Routine hosted rollback of C.2 = **A + B**. Schema function retention (C) is intentional. Data deletion (D) requires a separate, explicit disaster-recovery authorization.

## Non-goals

No Railway secret changes beyond redeploy of an approved image, no password resets, no provider activation, no public registration, no hosted execution from this document alone.
