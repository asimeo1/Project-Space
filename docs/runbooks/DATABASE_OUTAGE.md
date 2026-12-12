# Runbook — Database (PostgreSQL) Outage

**Status:** **DRAFT — not ratified, not rehearsed.** Part of PRR #23 / #5. Severity default: **SEV2** (SEV1 if data loss/corruption is suspected).  
**Scope:** loss of connectivity to, or degradation of, the primary PostgreSQL. Hosted Supabase is the approved baseline target but **no production exists**; commands that touch hosted targets are described, not pre-authorised.

## 1. Platform behaviour during a DB outage (what to expect)

| Component | Behaviour |
|---|---|
| API `GET /v1/health` | Liveness only (process up) |
| API `GET /v1/health/ready` | **503** while DB (or Redis) is unreachable |
| Authenticated requests | Fail — sessions are PostgreSQL-backed (opaque server sessions); no cached "assume logged in" |
| Registration, uploads, invoice creation | Fail closed; the maintenance gate also returns **503 `MAINTENANCE_STATE_UNAVAILABLE`** when it cannot read state |
| Worker | Job/outbox processing stalls; lease reclamation resumes work on recovery; emails are **at-least-once** (idempotency keys prevent duplicates) |
| Admin `/admin/infrastructure` | Database component shows `unavailable`/`unknown` honestly; central logs may be empty (they live in the same DB) |
| Payments | Nothing settles; live payments are disabled anyway (`FINANCE-PRODUCTION-ACTIVATION-GATE` Unset) |

Because logs/events are stored in the affected database, **use platform/host logs and the uptime monitor** as the source of truth during the outage.

## 2. Detect

- Uptime monitor on `/v1/health/ready` (once provisioned); API/worker logs: connection errors, `ECONNREFUSED`, `57P01`, `53300`, timeouts.
- Provider status page and dashboard (connections, CPU, disk, replication).
- `/admin/infrastructure` (if reachable) — database component.

## 3. Triage (first 15 minutes)

1. Declare incident (see `INCIDENT_RESPONSE_OVERVIEW.md`), assign IC + scribe, set severity.
2. Is it **provider-side** (status page, network, maintenance), **capacity** (connection/disk/CPU), **credential/TLS** (rotation, expired CA, `verify-full` failure), or **change-induced** (recent migration/deploy)?
3. Check TLS/credentials: the app requires `sslmode=verify-full` + CA in staging/production and rejects `retro_migrator`/`postgres` as runtime roles. A recent secret rotation (see `SECRET_EXPOSURE.md`) is a common cause.
4. Check for runaway sessions/locks (read-only role): `retro_ops_readonly` has no access to sensitive tables — use provider dashboards for `pg_stat_activity` if needed.

## 4. Contain

- If the database is up but **overloaded**: set maintenance flags to block uploads/registration/invoice creation (reduces write load); scale compute/connections via the provider; investigate Argon2 saturation (login storms).
- If **corruption or data loss** is suspected: **stop writes** (take the API out of rotation), keep the instance read-only if the provider allows, snapshot/preserve, escalate to SEV1, and go to `BACKUP_RESTORE.md`.
- Do **not** run ad-hoc DDL or `DROP`/`TRUNCATE` on a production database. Destructive test helpers (`db:reset:test:destructive`) are guarded to disposable `retrosocial_test*` databases and must never be pointed at hosted targets.

## 5. Recover

| Cause | Action |
|---|---|
| Provider incident | Wait for provider; keep users informed; verify after recovery (below) |
| Connection exhaustion | Restart/scale API + worker pools; check for leaked transactions; prefer Supavisor **session** pooler (port 5432) for the app; the migrator needs a **direct session** connection (advisory lock) |
| Disk full | Increase storage per provider; purge only through approved retention tooling (retention purge is **forbidden** in staging/production until windows are approved) |
| Bad migration/deploy | Redeploy previous app image; migrations are **forward-only** (no down migrations) — author a forward corrective migration (see `docs/DATABASE_MIGRATION_RUNBOOK.md`) |
| Instance lost/corrupt | Restore per `BACKUP_RESTORE.md`; point the app at the restored instance with a controlled config change; re-run `pnpm db:status` equivalent |

## 6. Verify recovery (all must pass)

1. `GET /v1/health/ready` returns 200 for API.
2. `/admin/infrastructure`: database `ok`; migration journal matches expected count (27 migrations through `0026` on this branch — or whatever is actually applied in the target).
3. Worker logs show job claims resuming; outbox queue depth decreasing; DLQ not growing.
4. Spot-check: login, a read page, an authenticated write (non-financial) on a staff test account.
5. Remove maintenance flags that were set for the incident (note: **registration and finance locks cannot be cleared via API outside local/test** — they stay locked; that is intended).
6. Confirm no unexpected audit/security events during the window; export timeline.

## 7. After the incident

- Post-incident review (SEV1/SEV2) within 5 business days; record actual **RTO** observed vs target (`RPO-RTO-TARGETS` Proposed).
- Update this runbook; update PRR #5/#23 notes if evidence is added.

## 8. Open items (not yet available)

- External DB/connection-count/disk alerts and paging (PRR #24).
- Read replica / automated failover (HA tier, unbudgeted).
- Hosted restore drill timings (PRR #4).
