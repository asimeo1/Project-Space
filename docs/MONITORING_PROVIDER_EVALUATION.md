# Monitoring Provider Evaluation

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Evaluation / recommendation (Proposed).** `MONITORING-STACK` is **Proposed**; nothing is Accepted, purchased, or activated. No external monitoring account exists as a result of this document.
**Related:** PRR #14, #23, #24, #25, #36 · `docs/PHASE_12_IMPLEMENTATION_PLAN.md` · `docs/runbooks/INCIDENT_RESPONSE_OVERVIEW.md` · `docs/BACKPRESSURE_AND_RATE_LIMITS.md`

> ## Honesty notes
>
> - Vendor features, free-tier limits and prices are **`Unverified`/`Unknown`** here; check live docs before any decision.
> - **No fake production metrics.** In-app admin views show what probes and stored events actually report; absent data is shown as absent, never green.
> - Local rehearsal of alerts proves wiring, not paging reliability.
> - **Ordinary database logs are not WORM.** Redacted central logs are explicitly **not tamper-proof**.

---

## 1. What exists today (baseline `ced9f33`)

| Capability | Where | Limits |
|---|---|---|
| Structured, redacted logging (pino) | `packages/logger/src/index.ts`, `apps/api/src/admin/phase12/ops-redaction.ts` (`phase12-log-redaction-v1`) | Logs go to stdout; no aggregation |
| `ops_structured_events` table + `/admin/logs` (Verdana) | `packages/db/src/schema/phase12-ops.ts`, `apps/api/src/admin/phase12/central-logs.*` | DB-resident; **not tamper-proof**; retention unset |
| Live probes `/admin/infrastructure` | `apps/api/src/admin/phase12/infrastructure.service.ts` | Reports real probe results; no history/metrics |
| Alert-rule *records* `ops_alert_rules` | `packages/db/src/schema/phase12-ops.ts` | Definitions only; **no delivery** |
| Readiness console `/admin/readiness` | `apps/api/src/admin/phase12/readiness.service.ts` | Encodes PRR items as code constants; has **no "ready" status by design** |
| Worker heartbeat emitter | `apps/worker/src/heartbeat.ts` (60 s) | Local emission; production emission unverified |
| Maintenance flags (registration, uploads, finance invoices) | `apps/api/src/admin/phase12/maintenance-gate.ts` | Fail-closed |
| Health endpoints | `apps/api/src/health.controller.ts` (`/v1/health`, ready) | |
| Load harness | `scripts/loadtest-phase12.mjs` | Smoke only; not capacity evidence |

**Missing:** external log sink, metrics, uptime monitors, error tracking, alert delivery/paging, on-call, status page, WORM/hash-chain archival, synthetic transaction checks.

## 2. Requirements

| # | Requirement |
|---|---|
| M1 | Uptime checks for web, API health, sandbox renderer, and login page (external vantage point) |
| M2 | Error tracking for web (browser + server) and API/worker with **PII scrubbing** (no DOB, emails, tokens, message content, payment data) |
| M3 | Log aggregation with retention controls, search, and access control; ingest of already-redacted logs only |
| M4 | Metrics: API latency/5xx, DB connections/latency, Redis latency/errors, worker queue lag, outbox backlog/DLQ, Argon2 saturation/queue wait, WebSocket connections |
| M5 | Alert delivery (email + chat + phone/SMS or push) with escalation and acknowledgement; tested before launch |
| M6 | Status/incident communication capability (optional early) |
| M7 | Cost predictability; hard caps/alerts on ingestion volume |
| M8 | Privacy: DPA, region, retention, sub-processors; ability to disable session replay/user-identifying features |
| M9 | No dependence on the monitored system for alert delivery (alerts must fire when the platform is down) |
| M10 | Tamper-evident archive for audit/security events (separate from M3) |

## 3. Candidate comparison

All capability notes are **Unverified general knowledge**; pricing **Unknown**.

| Candidate | Role | Fit | Concerns |
|---|---|---|---|
| **Sentry** | Error tracking (+ performance tracing, optional session replay) for Next.js, Node/Nest | Strong SDKs for Next.js and Node; scrubbing controls | **Disable session replay** and default PII collection; configure `beforeSend` scrubbing; self-hosting is an alternative (ops burden); pricing **Unknown** |
| **Better Stack** | Uptime monitoring, log management (Telemetry), on-call/incident, status pages | Single vendor for M1, M3, M5, M6; simple for a small team | Log retention/pricing **Unknown**; metrics depth vs. Grafana/Datadog **Unverified**; ingestion must receive only redacted logs |
| **Grafana Cloud** (alt) | Metrics/logs/traces, alerting | Strong metrics (Prometheus-style) | More setup; pricing **Unknown** |
| **Datadog** (alt) | Full-stack observability | Comprehensive | Typically higher cost; **Unknown** |
| **Axiom / Logtail-style log stores** (alt) | Log aggregation | Cheap log search | Fewer alerting/on-call features; **Unverified** |
| **Fly.io built-in metrics** (alt/complement) | Host-level metrics for Fly apps | No extra vendor | Capability/retention **Unverified**; not external to the platform (M9) |
| **Cloudflare health checks/analytics** (alt/complement) | Edge-level uptime/traffic | Already in the stack (Accepted `CDN-WAF`) | Activation Proposed; plan features **Unknown** |
| **Self-hosted (Prometheus + Grafana + Loki)** (alt) | Everything | Control, no per-seat cost | Ops burden; fails M9 if hosted on the same platform |
| **UptimeRobot-class** (alt) | Uptime only | Cheap | No logs/on-call |

## 4. Recommendation (Proposed, not Accepted)

**Lean stack: Sentry (errors) + Better Stack (uptime, logs, on-call)**, layered on the existing Phase 12 in-app foundations:

| Need | Tool | Notes |
|---|---|---|
| Browser/server/API/worker errors | Sentry | Separate projects/DSNs per environment; **session replay off**; PII scrubbing and allow-listed context; DSNs for browser are public by design — never put secrets in tags |
| External uptime (web, `/v1/health`, sandbox, login page) | Better Stack Uptime | Multi-region checks; alert channels outside the platform (M9) |
| Aggregated logs | Better Stack Logs | Ship **already-redacted** structured logs only; retention set to the shortest acceptable; access limited to operators |
| Paging / on-call | Better Stack on-call | Escalation: email → push/SMS → phone (**verify plan features**) |
| Status page | Better Stack (optional, later) | Only at controlled-launch stage ≥ 3 |
| Metrics | Start with probe-derived + provider-native metrics (Fly.io/Supabase/Redis dashboards); add Grafana Cloud only if measured need | Avoid overlapping paid stacks |
| In-app views | Keep `/admin/{logs,infrastructure,readiness}` as operator UI; add **hooks** (adapter interfaces) rather than copying vendor data into DB | No synthetic data |

**Why lean:** small team, minimal moving parts, two vendors, free/low tiers *may* cover early volume (**Unverified**). Re-evaluate at Growth tier when metrics/cardinality and log volume are measured.

**Not recommended now:** session replay (privacy), full APM across everything (cost/PII), shipping unredacted logs, using the platform's own DB for paging.

## 5. Integration design (local-verifiable, vendor-inactive)

| Hook | Behaviour |
|---|---|
| `LogSink` adapter (stdout default; `better_stack` optional) | Applies `redactLogValue` **before** emit; drops on sink failure with a counter (never blocks request path); inactive without token |
| `ErrorReporter` adapter (no-op default; `sentry` optional) | `beforeSend` scrubber using `isSensitiveLogKey`/`stringLooksSensitive`; request bodies and cookies never attached; user id hashed or omitted |
| Alert evaluator | Reads `ops_alert_rules`; evaluates **real** probe/event data; delivers via a `NotificationChannel` interface; local test channel writes to Mailpit/in-memory only |
| Heartbeat | Existing 60 s emitter; "missing heartbeat" alert fires from the **external** monitor (Better Stack heartbeat URL) so it works when the platform is down (**Unverified feature name**) |
| Config | Env-gated; staging/production require DSN/token shape; absent ⇒ inert, readiness shows `not_configured` |

## 6. Alert catalogue (Proposed minimum; thresholds are placeholders for the owner)

Severity: **P1** page immediately · **P2** page in business hours/notify · **P3** ticket/daily digest. Numeric thresholds are **Provisional** and must be tuned from measured baselines (none exist).

| ID | Alert | Source | Sev | Suggested trigger (placeholder) |
|---|---|---|---|---|
| AL-01 | Web down | Uptime check on `/` | P1 | 2 consecutive failures from ≥2 regions |
| AL-02 | API down / not ready | `/v1/health` + ready | P1 | 2 consecutive failures |
| AL-03 | Login path failing (synthetic) | Uptime check on login page + API auth probe (non-credential) | P1 | Sustained failure |
| AL-04 | Sandbox renderer down | Uptime on sandbox health | P2 | 3 failures |
| AL-05 | DB unreachable / connection exhaustion | infra probe, pool metrics | P1 | probe fail or pool saturation |
| AL-06 | Redis unreachable (rate limiter fail-closed ⇒ auth `503`) | infra probe | **P1** | Any sustained failure |
| AL-07 | 5xx rate spike | log/metric | P2 | Above baseline (**Unknown**) |
| AL-08 | Argon2 saturation / `PasswordHashOverloadError` | log event | P2 | Any sustained occurrences |
| AL-09 | Outbox backlog / DLQ (`dead` rows) | DB query via ops view | P1 for dead auth emails; P2 backlog | `dead` > 0 or age of oldest `pending` > N min |
| AL-10 | Worker heartbeat missing | External heartbeat monitor | P1 (moderation/retention/finance workers) | No beat for 3 intervals |
| AL-11 | Moderation queue lag / provider errors (fail-closed holds growing) | moderation job table | P2 | Lag > N min |
| AL-12 | Critical safety classification created (CSAM/imminent harm) | security event | **P1 to on-call + legal contact per SOP** | Any (SOP `LEGAL-REPORT` Unset) |
| AL-13 | Financial reconciliation discrepancy / ledger imbalance attempt | finance events | P1 once finance activated; log-only while gated | Any |
| AL-14 | Secret-scan/CI failure on `main` | CI | P3 | Any |
| AL-15 | TLS/cert expiry, domain expiry | uptime/dns monitor | P2 | < 21 days (**placeholder**) |
| AL-16 | Backup job failure / backup age | backup job heartbeat | P1 | Missed run |
| AL-17 | Storage errors / quarantine bucket growth | storage metrics | P2 | Above baseline |
| AL-18 | Unexpected admin privilege/role change, staff login anomalies | security events | P2 | Any |
| AL-19 | Budget cap nearing (80%) | provider billing alerts | P2 | 80% of owner-set cap |
| AL-20 | Hosted DB migration/journal drift | `/admin/infrastructure` | P2 | Count ≠ expected |

**Local delivery test (Phase 13):** a test-only channel proves rule → evaluator → channel plumbing with synthetic events. It does **not** prove real paging, escalation, or vendor deliverability.

## 7. Immutable audit archival (PRR #14) — evaluation

Current state: `audit_logs`, `security_events`, `evidence_access_history` are **append-only by DB permissions** for runtime roles. A privileged DB user could still alter them. Neither **cryptographic hash-chaining** nor **external WORM** exists.

| Option | What it provides | Concerns |
|---|---|---|
| **A. Hash chain in DB** (each record stores `prev_hash` + `hash`; periodic checkpoint) | Tamper **evidence** (detects edits if checkpoints are kept elsewhere) | Not prevention; checkpoint must be external; migration + write-path cost |
| **B. Periodic export of batches to object-locked storage** (S3 Object Lock / R2 equivalent — **R2 support Unverified**) | WORM retention outside the DB trust boundary | Delay between event and archive; retention/legal-hold policy needed; cost **Unknown** |
| **C. Third-party log vendor as "archive"** | Off-box copy, search | Typically **not** WORM/legally immutable; data-processing concerns |
| **D. A + B** (chain, then ship checkpoints/batches to a locked bucket under separate credentials) | Evidence + external immutability | Most work; recommended **target design** |

**Recommendation (Proposed):** target **D**; interim minimum **B** for security events and moderation/financial audit once buckets exist. **Do not** describe any of A–C alone as "tamper-proof". Until implemented, the readiness console must keep PRR #14 as a blocker. Owner decisions: retention periods (`RETENTION` Unset), which tables, who holds the archive credentials, and legal-hold interaction.

## 8. Failure exercises (local, synthetic)

| Scenario | Expected behaviour (assert) |
|---|---|
| DB down | `/v1/health/ready` fails; API returns controlled errors; no secret in error |
| Redis down | Auth endpoints `503` (rate limiter fail-closed); realtime degrades safely |
| API down | Web renders error page; no stack traces |
| Worker stopped | Heartbeat gap visible; outbox accumulates (not lost) |
| Storage down | Uploads fail closed; no partial promotion |
| Moderation provider down | Content stays held/quarantined; no auto-approve |
| Email provider down | Outbox retries; DLQ on exhaustion |
| Finance synthetic failure | Invoice hold; no settlement |

Outcomes belong in `PHASE_13_ACCEPTANCE_REPORT.md`; they are **local drills**, not production incident evidence.

## 9. Cost (all `Unknown`)

Sentry, Better Stack, Grafana, Datadog and log-store prices were **not verified**. `INFRASTRUCTURE_COST_MODEL.md` carried an unverified lean range of roughly 0–30 USD/month for monitoring and 30–150 at growth; Phase 13 does **not** upgrade those to facts. See `INFRASTRUCTURE_BUDGET.md`.

## 10. Verification plan before activation (owner)

1. Create **staging** projects; set environment-scoped DSN/tokens; deploy.
2. Trigger synthetic errors; confirm scrubbing (no PII/token in events).
3. Take the platform down on purpose (staging); confirm external alerts fire **and** are received on every channel; record time-to-notify.
4. Confirm log retention and access control in the vendor console; confirm redaction upstream.
5. Tabletop incident using `runbooks/INCIDENT_RESPONSE_OVERVIEW.md`; record it (PRR #23).
6. Only then mark monitoring activation in `PRODUCTION_ACTIVATION_MATRIX.md`.

## 11. Classification

| Item | Classification |
|---|---|
| In-app logs/probes/alert-rule records/heartbeat | **Complete locally (Partial overall)** |
| Sentry/Better Stack adapters | **Inactive adapters at most**; **Externally unverified** |
| Alert delivery / paging | **Not done — Blocked on owner/vendor** |
| WORM / hash-chain archive | **Missing** (design only) |
| PRR #24 / #14 | **Blockers remain** |
