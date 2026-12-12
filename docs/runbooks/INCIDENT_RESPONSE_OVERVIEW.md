# Incident Response Overview

**Status:** **DRAFT — not ratified by the owner, not rehearsed.** Supports PRR #23 (stays **Blocker** until ratified and a tabletop exercise is recorded).  
**Scope:** Phase 12 baseline. No production exists yet; every action below is written for when hosted environments exist, and is safe to read-through against the local stack today.  
**Companion runbooks:** [`DATABASE_OUTAGE.md`](DATABASE_OUTAGE.md) · [`REDIS_OUTAGE.md`](REDIS_OUTAGE.md) · [`SECRET_EXPOSURE.md`](SECRET_EXPOSURE.md) · [`BACKUP_RESTORE.md`](BACKUP_RESTORE.md) · [`FINANCIAL_DISCREPANCY.md`](FINANCIAL_DISCREPANCY.md) · [`DEPLOYMENT_REHEARSAL.md`](DEPLOYMENT_REHEARSAL.md) · [`DDOS_AND_EDGE_ABUSE.md`](DDOS_AND_EDGE_ABUSE.md)

## 1. Principles

1. **Protect users and evidence first, availability second.** When in doubt, fail closed (the platform already does for rate limits, moderation providers, KMS, payments).
2. **Never fabricate status.** Report `unknown` when a probe cannot tell. Do not claim "recovered" without a check.
3. **Least privilege during incidents.** Use existing RBAC (deny-by-default, Step-Up MFA). Do not share credentials; do not paste secrets into chat/tickets.
4. **Preserve evidence.** Prefer read-only inspection; log every manual action with who/when/why. Audit and security logs are DB-grant append-only (**not** tamper-proof/WORM — PRR #14); export relevant rows before risky remediation.
5. **No improvisation on safety/legal matters.** Child-safety and legal-reporting decisions follow `docs/CHILD_SAFETY.md` and the (still **Unset**) `LEGAL-REPORT` SOP; escalate to the owner/legal immediately.
6. **Never enable risk to recover.** Incidents are never a reason to enable public registration, finance activation, or to bypass Step-Up MFA/RBAC.

## 2. Roles (fill in before ratification)

| Role | Responsibility | Primary | Backup |
|---|---|---|---|
| Incident Commander (IC) | Owns decisions, severity, comms cadence | *TBD (owner)* | *TBD* |
| Technical Lead | Diagnosis & remediation | *TBD* | *TBD* |
| Safety/Legal Lead | Child-safety, legal reporting, breach notification | *TBD (legal)* | *TBD* |
| Comms Lead | Status page, user/staff notices | *TBD* | *TBD* |
| Scribe | Timeline & evidence log | *TBD* | *TBD* |

One person may hold several roles in a small team; the IC must not also be the only person doing hands-on remediation during SEV1.

## 3. Severity (Proposed; owner to ratify — see also `CRITICAL-INCIDENT-SEVERITY-MATRIX`, Proposed)

| Sev | Definition (examples) | Initial response | Update cadence |
|---|---|---|---|
| **SEV1** | Confirmed data breach / secret exposure with active abuse; CSAM or imminent-harm report; ledger/financial integrity failure; total outage | Immediately | Every 30 min |
| **SEV2** | Major feature down (auth, uploads, messaging); DB or Redis outage; backup failure; suspected (unconfirmed) exposure | ≤ 30 min | Every 60 min |
| **SEV3** | Degraded performance, single dependency flapping, partial feature impact, DLQ growth | ≤ 4 h | Daily |
| **SEV4** | Minor defect, no user impact | Next business day | As needed |

Exact response-time targets are **placeholders** until the owner sets them.

## 4. Lifecycle

1. **Detect** — alert, user/staff report, `/admin/infrastructure`, `/admin/logs`, `/admin/system-health`, uptime monitor (once provisioned), security events.
2. **Triage** — open an incident record (use Admin → Critical Incidents for safety/security incidents; keep a separate ops timeline for infrastructure). Assign IC, set severity, start the scribe log.
3. **Contain** — smallest reversible action first (see §5). Record every change.
4. **Eradicate & recover** — fix root cause, restore service, verify with the checks in the relevant runbook.
5. **Communicate** — staff first, users when impact is confirmed; never speculate about cause or data scope.
6. **Review** — blameless post-incident review within 5 business days for SEV1/SEV2; track actions to completion; update runbooks and the Production Readiness Register if a gate changes.

## 5. Containment toolbox (what actually exists today)

| Lever | How | Notes |
|---|---|---|
| Maintenance flags | Admin → Infrastructure → Platform Maintenance Flags (`POST /v1/admin/ops/maintenance`, permission `ops.maintenance.manage`, Step-Up MFA, audited) | Blocks **registration**, **uploads** and **payment invoice creation** (503 `MAINTENANCE_*`). Restrictive only; cannot enable registration/finance. Does **not** yet freeze other writes (posts, forums, messaging). |
| Session revocation | Admin account/enforcement tools; security revocation service; rotate `SESSION_SECRET` for global invalidation | Opaque sessions live in PostgreSQL |
| Account enforcement | Multi-punishment engine (mute/suspend/terminate) | Staff only, audited |
| Content/asset quarantine | Moderation/asset/layout revoke tools | Fail-closed fallbacks exist |
| Fail-closed vendors | Unconfigured providers return `503` | Leave unconfigured during incidents |
| Deploy rollback | Redeploy previous image artifact | Migrations are forward-only; see `docs/DATABASE_MIGRATION_RUNBOOK.md` |

## 6. Communications (templates to complete)

- **Staff notice:** what is affected, severity, IC, next update time, what *not* to do.
- **User notice (status page/email):** plain-language impact, workaround, next update. No technical speculation, no personal data.
- **Regulatory/breach notification:** **owner/legal decision.** Statutory deadlines depend on jurisdiction and facts; this runbook intentionally does not state them. Start the legal clock assessment as soon as personal-data exposure is suspected.
- **Child safety / imminent harm:** follow `CHILD_SAFETY.md`; legal authority reporting is **Unset (`LEGAL-REPORT`)** — escalate to the Safety/Legal Lead immediately; preserve evidence under legal hold; do not forward suspected CSAM through chat or general-purpose AI.

## 7. Evidence checklist

- Incident timeline (UTC) with source for each entry.
- Relevant `audit_logs`, `security_events`, `ops_structured_events` exports (redacted; use `/admin/logs` filters).
- Config diff / deploy ID / image digest at time of incident.
- Access list: who touched what, with ticket/reason.
- For safety incidents: legal-hold flag set; evidence access recorded in `evidence_access_history`.

## 8. Drills & ratification

| Item | State |
|---|---|
| Owner ratification of severities, roles, SLAs | **Pending** |
| Tabletop: database outage | **Not run** |
| Tabletop: secret exposure | **Not run** |
| Restore drill (hosted) | **Not run** (local logical drill script only) |
| Financial discrepancy tabletop (post-activation only) | **Not applicable until finance activation** |

After a tabletop is run, record date, participants, findings and actions here and in `PRODUCTION_READINESS_REGISTER.md` (#23).
