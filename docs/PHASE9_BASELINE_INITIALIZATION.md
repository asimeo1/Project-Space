# Phase 9 progression baseline — deployment prerequisite

**Status:** Required before staging/production workers can process progression events.  
**Not** a worker responsibility. Workers retain **SELECT-only** access to progression configuration catalogues.

## What is initialized

Idempotent provisional v1 catalogue (never sets `approved_for_production=true`):

| Catalogue | Expected minimum |
|---|---:|
| Active `xp_rule_versions` (v1) | 1 |
| `xp_event_rules` | 24 |
| Active `progression_level_configs` | 50 |
| Active `progression_rank_configs` | 10 |
| Active `achievement_definitions` | 103 (plus 1 retired historical seed row) |
| Enabled `feature_unlock_rules` | 5 |
| Enabled `leaderboard_definitions` | 7 |
| Active `achievement_artwork_assets` | 114 |

Implementation: `packages/db/src/phase9-baseline.ts` → `initializePhase9Baseline()` (wraps `seedPhase9Progression` with assessment + no-overwrite guarantees).

## Authorized executors

| Role | Allowed? |
|---|---|
| `retro_api_runtime` | Yes (preferred on hosted after Stage C.1) |
| Local `retrosocial_dev` / disposable test admin | Yes (local/CI only) |
| `retro_migrator` | Yes for operator-controlled init if grants permit inserts (prefer API role) |
| `retro_worker_runtime` | **No** — refused by CLI; grants deny INSERT |

## Command

```bash
APP_ENV=staging \
DATABASE_URL='postgresql://retro_api_runtime.<ref>@…:5432/postgres?sslmode=verify-full' \
DATABASE_SSL_CA_PATH="$HOME/.config/project-space/supabase-prod-ca.crt" \
pnpm db:init:phase9-baseline
```

Local/test:

```bash
APP_ENV=test TEST_DATABASE_URL=… DATABASE_URL=… pnpm db:init:phase9-baseline
```

Exit codes: `0` complete; `2` still incomplete; `1` hard failure.

## Safety properties

- Inserts use `ON CONFLICT DO NOTHING` — existing customized / approved rows are not overwritten.
- Re-running on a complete baseline returns `already_complete`.
- Provisional seeds keep `approved_for_production=false`.
- Production requires explicit `INIT_PHASE9_BASELINE_CONFIRM=I_UNDERSTAND_PRODUCTION_BASELINE_INIT`.

## Worker behavior without baseline

`ProgressionEventWorker` **does not seed**. It assesses via SELECT, skips claiming events, emits deduplicated `worker_phase9_baseline_deferred`, and applies bounded backoff. Pending `progression_events` remain queued until baseline is complete.
