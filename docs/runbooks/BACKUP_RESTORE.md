# Runbook — Backup & Restore

**Status:** **DRAFT — not ratified; no production backups exist.** Part of PRR #3 / #4 / #5. Backup activation, retention windows and RPO/RTO are **owner decisions** (see [`../OWNER_DECISION_PACKAGE_PHASE_12.md`](../OWNER_DECISION_PACKAGE_PHASE_12.md) §5; all **Proposed**, none Accepted).  
**Companion:** [`../DATABASE_MIGRATION_RUNBOOK.md`](../DATABASE_MIGRATION_RUNBOOK.md) · [`../DATABASE_OPERATIONS.md`](../DATABASE_OPERATIONS.md) · [`DATABASE_OUTAGE.md`](DATABASE_OUTAGE.md)

## 1. What exists today vs what does not

| Capability | State |
|---|---|
| Local logical restore drill (`scripts/backup-restore-drill.mjs`) on disposable `retrosocial_test` | **Delivered** (dry-run by default) |
| Stage B hosted logical restore verification (PG 17.12, `--no-owner --no-privileges`) | Verified historically (schema/data/constraints) |
| Role-ownership / `pg_default_acl` / privilege reconstruction + 4-role negative probes after restore | **Not done** (PRR #4 **Blocker**) |
| Automated production backups, PITR, encrypted offsite copies, retention | **Not activated / not purchased** (PRR #3 **Blocker**) |
| Ratified RPO/RTO | **Unset** (PRR #5 **Blocker**) |
| Object-storage (media) backup/versioning | **Not defined** |

## 2. Local drill (safe, disposable)

```bash
pnpm infra:up                                   # local Postgres on 127.0.0.1:5433
APP_ENV=test TEST_DATABASE_URL='postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test' pnpm db:migrate
node scripts/backup-restore-drill.mjs           # DRY-RUN: validates guards, prints the plan, touches nothing
node scripts/backup-restore-drill.mjs --execute # real drill
node scripts/backup-restore-drill.mjs --execute --json   # machine-readable summary
```

What `--execute` does: counts `app` + `drizzle` tables and migration-journal rows in the source → `pg_dump -Fc --no-owner --no-privileges` to a private temp dir → creates throwaway DB `retrosocial_test_drill_<hex>` → `pg_restore` → recounts and compares → drops the throwaway DB and deletes the dump. Exit code `0` = pass, `2` = mismatch, `1` = error/refusal.

Guards: source must come from `TEST_DATABASE_URL` (never `DATABASE_URL`), loopback `:5433`, database name `retrosocial_test[_suffix]`; the admin URL used to create/drop the throwaway DB (`DRILL_ADMIN_DATABASE_URL`, default the local dev superuser) must also be loopback `:5433`. Hosted/Supabase URLs are refused. Tools: host `pg_dump`/`pg_restore`/`psql`, or `docker compose exec` into the `postgres` service (`--tool-mode=local|docker|auto`).

Expected today on this branch: **27 migrations (`0000`–`0026`), 224 `app` tables, 0 `public` tables**. Record the real output (date, PG version, durations) in the Phase 12 report when you run it.

**Limits (do not over-claim):** logical dump only; no roles/ownership/ACLs; no PITR; no encryption; local hardware timings are not RTO evidence.

## 3. Production backup design (Proposed — not implemented)

1. **PITR** from the managed provider (if the owner purchases it) for fine-grained recovery.
2. **Daily encrypted logical dump** (`pg_dump -Fc`) taken by a job with a read-only-capable credential, encrypted with a **dedicated backup key** (not the DB credential), written to a **separate account/bucket** with versioning/object-lock.
3. Retention (Proposed): 14 daily / 8 weekly / 6 monthly — **subject to** legal retention and deletion obligations (`RETENTION` Unset); deletion requests must be honoured in backup expiry windows by policy.
4. **Monitoring:** alert on failed/missed backup, size anomalies, and age of newest successful backup (alerting not built — PRR #24).
5. **Access:** backup bucket credentials separate from runtime credentials; humans restore only via break-glass with audit.
6. Backups contain **PII and ciphertext**; treat as production data. Key material is in KMS/secret store — never in the same location as the data.

## 4. Restore procedure (hosted — to be rehearsed, NOT pre-authorised)

> Do not run against a hosted environment without explicit owner approval and an incident/change record.

1. **Decide the restore point** (time/transaction) and whether to restore **into a new instance** (preferred) vs in place. Never restore over production without a verified fresh copy of the current state.
2. **Stop or restrict writes**: set maintenance flags (blocks registration/uploads/invoice creation; other writes may continue) and/or take API/worker out of rotation to avoid divergence.
3. **Provision** a new Postgres (same major version family) with TLS (`verify-full`) and the role set from `DATABASE_OPERATIONS.md`.
4. **Restore**: managed PITR to the target time, or `pg_restore` from the encrypted dump. For logical restores use `--no-owner --no-privileges`, then **re-apply ownership and grants** by running role provisioning/migrations as `retro_migrator` (`pnpm db:status` must match the journal).
5. **Verify integrity**:
   - table counts per schema (`app`, `drizzle`; 0 in `public`), migration journal rows/hashes,
   - the **four-role negative probes** (api/worker/ops/migrator cannot exceed their grants; runtime roles cannot UPDATE/DELETE append-only audit/security/ledger tables),
   - application checks: a login, a read, a non-financial write; ledger `debit == credit` invariant if finance data exists,
   - outbox and worker queues: reconcile in-flight jobs (at-least-once + idempotency keys makes replays safe).
6. **Cutover**: change the connection config (secret store) to the restored instance; restart API/worker; remove maintenance flags (registration/finance locks stay locked outside local/test — intended).
7. **Post-restore**: re-verify sessions (consider revoking all if the restore point predates a security event), rotate DB credentials if the old instance was suspect (`SECRET_EXPOSURE.md`), review data lost between restore point and incident (= achieved RPO), record achieved **RTO**.

## 5. Evidence to collect for PRR #4 / #5 closure

| Evidence | Where recorded |
|---|---|
| Date, operator, source instance, backup id/time | Incident/change record + Register note |
| Restore duration (start → verified) | Compare against proposed RTO |
| Data-loss window | Compare against proposed RPO |
| Ownership/ACL reconstruction results + 4-role probe output | Attach to Register #4 |
| Issues found and fixes | Update this runbook |

These only count once performed against real hosted infrastructure with owner sign-off; the local drill does not close either item.
