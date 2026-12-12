# Phase 12 — Production Infrastructure & Hardening Implementation Plan

**Status:** **Released** on `main` as `v0.14.0-production-infrastructure` (merge/release **`1d54e57`**, CI `48955351709` **6/6**; feature tip **`6e15ee8`**). Hosted Supabase untouched; no deploy; activation blockers preserved.  
**Branch:** `phase-12-production-infrastructure`  
**Baseline:** `main` at release commit **`c9fdf57`**, tag **`v0.13.0-admin-expansion`** (Phase 11 merged via `906baf8`; CI `48938385098` 6/6).  
**Immutable source:** `docs/ORIGINAL_MASTER_SPECIFICATION.md`; `docs/IMPLEMENTATION_ROADMAP.md` (Phase 12 — Hardening); `docs/PRODUCTION_READINESS_REGISTER.md` (PRR #1–#36).  
**Date prepared:** 2026-12-12

> This plan is durable: update it (and `docs/DEVELOPMENT_PROGRESS.md`) as workstreams change. It never records an owner decision as final — unresolved items live only in `docs/DECISION_REGISTER.md`; recommended options are collected, as **Proposed**, in [`OWNER_DECISION_PACKAGE_PHASE_12.md`](OWNER_DECISION_PACKAGE_PHASE_12.md).

---

## 1. Objective

Turn the locally verified platform into something an owner can **safely evaluate for staging/production** — repository-side containerization, fail-closed environment guards, operational visibility, runbooks, restore and load harnesses, and an honest readiness view — **without** buying infrastructure, deploying, migrating hosted Supabase, enabling public registration, or activating finance.

**Done when (roadmap):** a written go/no-go checklist is signed by the owner. Phase 12 delivers the *evidence and tooling* for that checklist; it cannot sign it. External/owner-dependent items stay **Blocker** (see §5).

## 2. Non-negotiables (carry forward)

1. **Do not commit, merge, tag, or deploy** from this branch without explicit owner instruction.
2. **Hosted Supabase stays untouched.** Migrations `0004`–`0026` are local/CI only; hosted remains on the approved `0000`–`0003` baseline (`HOSTED-MIGRATION-APPROVAL` is an owner decision).
3. **`PUBLIC_REGISTRATION_ENABLED` stays `false`**; staging/production config rejects `true`. No Phase 12 surface (including the maintenance API) can enable it.
4. **`FINANCE-PRODUCTION-ACTIVATION-GATE` stays Unset (hard stop).** All six live payment methods remain fail-closed (`503`) outside `local`/`test`. No live credentials, wallets or processors.
5. **No invented finals.** Providers, budgets, retention windows, RPO/RTO and domains stay `Unset`/`Proposed` until the owner moves them in the Decision Register. Nothing in this phase marks a decision **Accepted**.
6. **No fake operations.** Monitoring/health/readiness show `unknown`/`not_configured` honestly; no fabricated metrics; central logs are **not** tamper-proof or WORM; DB-grant append-only ≠ immutable archival (PRR #14).
7. **Safety order preserved:** opaque sessions, deny-by-default RBAC, Step-Up MFA for consequential admin writes, least-privilege DB roles, separate untrusted sandbox origin.
8. **Maintenance flags are restrictive locks only.** They may block registration, uploads and finance-invoice creation (fail closed) but can never enable them.
9. **Local credentials stay local.** `local_dev_only_*` and `production_like_test` markers are rejected in staging/production; never reuse them.
10. **Synthetic ≠ verified.** Local benchmarks, the production-like rehearsal and the logical restore drill are *not* production evidence (PRR #4, #25).

## 3. Stop gate

Phase 12 work **stops** at the end of branch implementation + verification + documentation. The agent/engineer does **not**:

- commit, push, open/merge a PR, or tag;
- run any hosted migration, create cloud accounts, purchase services, or change DNS;
- start Phase 13 (controlled launch);
- ratify any Decision Register entry.

Resumption requires the owner to (a) review this branch, (b) answer or defer the items in [`OWNER_DECISION_PACKAGE_PHASE_12.md`](OWNER_DECISION_PACKAGE_PHASE_12.md), and (c) explicitly authorise the next step (commit/merge, hosted migration, staging build-out).

## 4. Workstreams A–I

| ID | Workstream | PRR items | Deliverables (repo-side) | State on branch |
|---|---|---|---|---|
| **A** | **Containerization & production-like rehearsal** | #2, #6, #7 (partial) | `apps/{api,web,worker,sandbox-renderer}/Dockerfile`, `.dockerignore`, `docker-compose.production-like.yml`, `docker/postgres/init-production-like.sql`, `scripts/production-like-up.mjs`, `docs/runbooks/DEPLOYMENT_REHEARSAL.md`; non-root images, loopback-only ports, no secrets baked in | Implemented; image builds **not** executed in the authoring environment (record outcome when run with network access) |
| **B** | **Environment model, config guards & secrets** | #2, #12, #13, #26, #27, #30 | `docs/PRODUCTION_ENVIRONMENT_MODEL.md`, `docs/SECRETS_INVENTORY.md`, `docs/INFRASTRUCTURE_THREAT_MODEL.md`; `packages/config` staging==production-like fail-closed validation + tests | Implemented (config + docs); secret store/KMS vendor **Unset** |
| **C** | **Database operations: migrations, backup & restore** | #1, #3, #4, #5 | `docs/DATABASE_MIGRATION_RUNBOOK.md`, `docs/runbooks/BACKUP_RESTORE.md`, `scripts/backup-restore-drill.mjs`, forward migration `0026_phase12_ops_hardening.sql` | Docs + dry-run-safe local drill delivered; ownership/privilege restore, PITR, offsite encrypted backups **External** |
| **D** | **Operational visibility & maintenance controls** | #24, #36 | `/v1/admin/{logs,infrastructure,readiness,ops/maintenance}` + Verdana `/admin/{logs,infrastructure,readiness}`; `ops_structured_events`, `ops_alert_rules`, `platform_maintenance_state`; redaction; **request-path maintenance enforcement** (registration, uploads, invoice creation — fail closed) | Implemented locally; **Partial**: no external log sink, no alert delivery/paging, no worker heartbeat emitter, no metrics stack; `readOnlyMode` only gates the three enforced capabilities |
| **E** | **Incident response & operational runbooks** | #23, #13, #14, #16 (partial) | `docs/runbooks/{INCIDENT_RESPONSE_OVERVIEW,DATABASE_OUTAGE,REDIS_OUTAGE,SECRET_EXPOSURE,BACKUP_RESTORE,FINANCIAL_DISCREPANCY,DDOS_AND_EDGE_ABUSE,DEPLOYMENT_REHEARSAL}.md` | **Drafted, not ratified, not rehearsed** — legal reporting SOP (`LEGAL-REPORT`) and breach notification stay owner/legal items |
| **F** | **Load & capacity testing** | #25 | `scripts/loadtest-phase12.mjs` (k6-free, loopback-only default, hard caps), `docs/PHASE_12_LOADTEST_REPORT.md` (stub/summary with hardware disclaimer) | Harness delivered; **no production-equivalent run** (Argon2id sizing, PG pooling, Redis rate-limit throughput, worker queue lag still External) |
| **G** | **Security hardening review** | #9, #10, #28–#30, #34, #35 | Dependency audit (`pnpm security:audit`), secret scan (`pnpm security:secrets`), infra threat model residual-risk list, sandbox origin checks, fail-closed vendor adapters verified | Local checks only; independent security review and vendor activation **External/OwnerDecision** |
| **H** | **Owner decision package & cost model** | #2, #3, #5, #7–#9, #26, #28, #30, #34 | `docs/OWNER_DECISION_PACKAGE_PHASE_12.md` (Proposed recommendations, nothing Accepted), `docs/INFRASTRUCTURE_COST_MODEL.md` (dated 2026-12, Unknown where unverified) | Delivered for owner review |
| **I** | **Verification, documentation & go/no-go closure** | all | This plan, `PRODUCTION_READINESS_REGISTER.md` notes (#23–#25), `IMPLEMENTATION_ROADMAP.md`, `DEVELOPMENT_PROGRESS.md`, DB/API/web test runs, signed go/no-go checklist (**owner**) | Docs updated; go/no-go checklist **unsigned** |

### 4.1 Request-path maintenance enforcement (workstream D detail)

`platform_maintenance_state` is a singleton row of restrictive flags (`maintenanceMode`, `registrationDisabled`, `uploadsDisabled`, `financeInvoicesDisabled`, `readOnlyMode`). Enforcement is implemented in `apps/api/src/admin/phase12/maintenance-gate.ts`:

| Capability | Where enforced | Blocked when | Error (HTTP 503) |
|---|---|---|---|
| Account registration | `RegistrationService.register` (after the config gate) | `maintenanceMode`, `readOnlyMode` or `registrationDisabled` | `MAINTENANCE_MODE_ACTIVE` / `MAINTENANCE_READ_ONLY` / `MAINTENANCE_REGISTRATION_DISABLED` |
| Uploads | `MaintenanceEnforcementGuard` on `/media/uploads/*`, profile avatar/banner initiate+complete, studio media upload initiate+complete | `maintenanceMode`, `readOnlyMode` or `uploadsDisabled` | `MAINTENANCE_MODE_ACTIVE` / `MAINTENANCE_READ_ONLY` / `MAINTENANCE_UPLOADS_DISABLED` |
| Payment invoice creation | `MaintenanceEnforcementGuard` on `POST /payments/invoices` | `maintenanceMode`, `readOnlyMode` or `financeInvoicesDisabled` | `MAINTENANCE_MODE_ACTIVE` / `MAINTENANCE_READ_ONLY` / `MAINTENANCE_FINANCE_INVOICES_DISABLED` |

Rules: the gate can only **block** — `PUBLIC_REGISTRATION_ENABLED` and the finance activation gate remain independent and authoritative; with no persisted row the gate adds no extra restriction in `local`/`test` but applies the fail-closed defaults (registration + finance invoices locked) in staging/production; if the state cannot be read the capability **fails closed** (`MAINTENANCE_STATE_UNAVAILABLE`, 503). Registration/finance locks cannot be cleared via the API outside `local`/`test`, and the maintenance endpoint rejects any body key that looks like a registration/finance/payment enabling switch (`MAINTENANCE_FORBIDDEN_FLAG`). Other write paths (posts, forums, messaging, etc.) are **not** gated by `readOnlyMode` yet — this is stated in the API response and the admin UI.

## 5. Production Readiness dependency matrix (PRR #1–#36)

**Column key**

- **Origin:** phase/closure where the register item was raised.
- **Status** (primary, one of four):  
  `LocallyVerifiable` — Phase 12 can produce repo-side/local evidence (still not production proof).  
  `OwnerDecision` — waits on an owner/legal decision or approval; nothing the repo can supply.  
  `External` — needs a vendor, hosted infrastructure, or third-party validation.  
  `FailClosed` — code already refuses to operate outside `local`/`test` until configured/approved; Phase 12 only keeps it fail-closed and observable.
- **Blocking:** gates from `PRODUCTION_READINESS_REGISTER.md` — **S**taging, **P**rod deploy, **R**egistration (public). Local development is never blocked.
- **Phase12Deliverable:** what this branch contributes (an item **stays a Blocker** unless the register itself is updated with owner-recorded external evidence).

| ID | Title | Origin | Status | Blocking | Phase12Deliverable |
|---|---|---|---|---|---|
| 1 | Hosted migrations (`0004`–`0026`) | Phase 1G | OwnerDecision | S, P, R | `DATABASE_MIGRATION_RUNBOOK.md` (fresh vs upgrade, forward-only); hosted stays blocked pending `HOSTED-MIGRATION-APPROVAL` |
| 2 | Separate production environment | Phase 1G | OwnerDecision | P, R | Environment model + config guards; host/budget proposals in owner package (`HOST-PROVIDER`, `INFRA-BUDGET`) |
| 3 | Backup retention | Phase 1G | External | P, R | `BACKUP_RESTORE.md` + proposed retention in owner package; no backups activated |
| 4 | Restore verification (ownership & privileges) | Phase 1G | LocallyVerifiable | P, R | `scripts/backup-restore-drill.mjs` (logical, disposable local DB); ownership/privilege + 4-role probe restore still required externally |
| 5 | Recovery objectives (RPO / RTO) | Phase 1G | OwnerDecision | P, R | Proposed targets in owner package; drill timings feed ratification |
| 6 | Hosted Redis | Phase 1G | External | S, P, R | `REDIS_OUTAGE.md`; rate limiter fail-closed behaviour documented; nothing provisioned |
| 7 | Object storage (S3-compatible) | Phase 1G | External | S, P, R | `STORAGE` proposal (R2) + cost row; S3Mock stays local-only |
| 8 | Transactional email provider | Phase 1G | External | S, P, R | `EMAIL-PROVIDER` proposal (Postmark, SPF/DKIM/DMARC checklist); local adapters rejected outside local |
| 9 | Anti-bot protection | Phase 1G | External | S, P, R | `ANTIBOT-PROVIDER` stays Unset; fail-closed verified; readiness console observes selection |
| 10 | Breached-password checking | Phase 1G | External | P, R | Unchanged; k-anonymity provider not enabled |
| 11 | Age assurance | Phase 1G | FailClosed | P, R | Unchanged; production vendor `AGE-ASSURANCE-PROVIDER` Unset |
| 12 | MFA KMS / HSM | Phase 1G | FailClosed | S, P, R | Secret inventory + config guards; KMS vendor Unset (`MFA-KMS-PROVIDER`) |
| 13 | Encryption key rotation (MFA & outbox) | Phase 1G | OwnerDecision | S, P, R | Rotation procedure in `SECRET_EXPOSURE.md` + `SECRETS_INVENTORY.md`; cadence **Proposed** only, never drilled |
| 14 | Immutable audit archival | Phase 1G | External | P, R | Honesty maintained (DB grants ≠ WORM); `SECRET_EXPOSURE.md`/IR runbooks reference it; WORM sink not built |
| 15 | Evidence & abuse-signal retention | Phase 1G | OwnerDecision | P, R | No change; retention purge still forbidden in staging/production |
| 16 | Legal reporting procedures (CSAM / imminent harm) | Phase 1G | OwnerDecision | P, R | IR overview defines escalation hooks only; **no** authority-reporting SOP invented (`LEGAL-REPORT`) |
| 17 | Final adult–minor interaction policies | Phase 1G | OwnerDecision | P, R | None (policy decision) |
| 18 | Final staff permission matrix | Phase 1G | OwnerDecision | P, R | Phase 12 adds `ops.*` permissions (Proposed bundles); matrix still unratified |
| 19 | Punishment duration & escalation policies | Phase 1G | OwnerDecision | P, R | None |
| 20 | Privacy policy | Phase 1G | OwnerDecision | P, R | None (legal) |
| 21 | Terms of service | Phase 1G | OwnerDecision | P, R | None (legal) |
| 22 | Community standards | Phase 1G | OwnerDecision | P, R | None (legal) |
| 23 | Incident response runbooks | Phase 1G | LocallyVerifiable | P, R | Six runbooks drafted (`docs/runbooks/`); remains **Blocker** until owner ratifies and a tabletop is run |
| 24 | Monitoring & alerting | Phase 1G | LocallyVerifiable | S, P, R | Monitoring **foundations**: central logs, infrastructure health, alert-rule records, readiness console; no external sink/metrics/paging — **Blocker** until owner activates tooling |
| 25 | Production load testing | Phase 1G | LocallyVerifiable | P, R | `loadtest-phase12.mjs` + report stub with hardware disclaimer; **Blocker** until a production-equivalent run |
| 26 | Branding & domain decisions | Phase 1G | OwnerDecision | P, R | Sandbox-domain proposal in owner package; names/domains Unset |
| 27 | Public registration approval | Phase 1G | FailClosed | R | Config rejects `true` in staging/production; maintenance API cannot enable it |
| 28 | Production moderation providers & dictionaries | Phase 2 | FailClosed | S, P, R | Vendor shortlist (Proposed) in owner package; adapters stay `unconfigured_fail_closed` |
| 29 | Public showcases, media CDN & profile defaults | Phase 3 / 10 | External | S, P, R | Storage/CDN proposal; hosted lifecycle not provisioned |
| 30 | Separate untrusted sandbox domain & signing-secret rotation | Phase 4 | OwnerDecision | S, P, R | Config guards (distinct eTLD+1) + sandbox container; domain proposal in owner package (`SANDBOX-DOMAIN` Unset) |
| 31 | Licensed stock backgrounds, WOFF2 webfonts & asset CDN | Phase 5 | OwnerDecision | S, P, R | None (licensing); CDN via storage proposal |
| 32 | Blog Quality AI provider, social limits & minor-content policy | Phase 6 | FailClosed | S, P, R | Unchanged; external provider fails closed outside local |
| 33 | Production progression rule & unlock approval | Phase 9 | OwnerDecision | S, P, R | None; `approved_for_production=false` rules fail closed |
| 34 | Global themes, modular profiles & portfolio AV pipeline | Phase 9.5 | FailClosed | S, P, R | AV pipeline decision in owner package; `MEDIA_AV_PIPELINE_UNCONFIGURED` stays |
| 35 | Live payment providers, crypto watchers, Discord bot & finance activation | Phase 10 | FailClosed | S, P, R | Finance activation stays **Unset**; invoice-creation maintenance lock; `FINANCIAL_DISCREPANCY.md` for post-activation use; external validation milestone untouched |
| 36 | Phase 11 administrative expansion (+ Phase 12 ops console) | Phase 11 | LocallyVerifiable | S, P, R | Ops console (logs/infrastructure/readiness/maintenance) — **Partial** (see D); remains Blocker via #1, #6, #8, #12, #35 |

**Reading the matrix:** `OwnerDecision` and `External` rows will not move because of repository work. Only rows 4, 23, 24, 25 and 36 gain *local* evidence in Phase 12, and all five stay **Blocker** for production until the owner activates/ratifies and external validation is recorded.

## 6. Verification plan (local only)

| Check | Command (repo root unless noted) | Notes |
|---|---|---|
| Typecheck / lint | `pnpm typecheck`, `pnpm lint` | |
| Unit tests | `pnpm test` | includes config guard tests and `maintenance-gate.test.ts` |
| DB + API integration | `pnpm test:db:integration`, `pnpm test:api:integration` | needs `pnpm infra:up` and `APP_ENV=test` + `TEST_DATABASE_URL` (loopback `:5433`); expect 27 migrations (`0000`–`0026`), **224** `app` tables |
| Browser E2E | `pnpm test:e2e:browser` | includes `phase12-ops.spec.ts` |
| Dependency audit / secret scan | `pnpm security:audit`, `pnpm security:secrets` | |
| Restore drill (dry-run → execute) | `node scripts/backup-restore-drill.mjs` then `--execute` | disposable local DB only |
| Load smoke | `node scripts/loadtest-phase12.mjs --dry-run`, then run against local dev servers | loopback only; not capacity evidence |
| Container rehearsal | `node scripts/production-like-up.mjs --migrate` | needs Docker + network; record outcome in `DEPLOYMENT_REHEARSAL.md` |

## 7. Risks and open items

- Image builds, the full restore drill and load runs depend on local Docker/pg tools and were not executed in every authoring environment — record actual outcomes before claiming them.
- `readOnlyMode` is intentionally narrow today (three enforced capabilities); broadening it to all writes needs a design pass and tests per write path.
- Runbooks are **Draft**: contact lists, severity SLAs, vendor consoles, notification obligations and legal reporting are blank until owner/legal fill them in.
- Cost figures are planning ranges only (see [`INFRASTRUCTURE_COST_MODEL.md`](INFRASTRUCTURE_COST_MODEL.md)); no vendor was quoted.

## 8. Related documents

[`PRODUCTION_READINESS_REGISTER.md`](PRODUCTION_READINESS_REGISTER.md) · [`DECISION_REGISTER.md`](DECISION_REGISTER.md) · [`OWNER_DECISION_PACKAGE_PHASE_12.md`](OWNER_DECISION_PACKAGE_PHASE_12.md) · [`INFRASTRUCTURE_COST_MODEL.md`](INFRASTRUCTURE_COST_MODEL.md) · [`PRODUCTION_ENVIRONMENT_MODEL.md`](PRODUCTION_ENVIRONMENT_MODEL.md) · [`INFRASTRUCTURE_THREAT_MODEL.md`](INFRASTRUCTURE_THREAT_MODEL.md) · [`SECRETS_INVENTORY.md`](SECRETS_INVENTORY.md) · [`DATABASE_MIGRATION_RUNBOOK.md`](DATABASE_MIGRATION_RUNBOOK.md) · [`DATABASE_OPERATIONS.md`](DATABASE_OPERATIONS.md) · [`runbooks/`](runbooks/) · [`PHASE_12_LOADTEST_REPORT.md`](PHASE_12_LOADTEST_REPORT.md) · [`PHASE_12_ACCEPTANCE_REPORT.md`](PHASE_12_ACCEPTANCE_REPORT.md) · [`PHASE_11_ACCEPTANCE_REPORT.md`](PHASE_11_ACCEPTANCE_REPORT.md)
