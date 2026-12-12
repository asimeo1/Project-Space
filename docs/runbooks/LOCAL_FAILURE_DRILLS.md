# Local Failure Drills (Phase 13)

**Status:** Local/synthetic rehearsal only. Not production incident evidence.  
**When to run:** before marking monitoring/ops workstream complete on a branch; after material changes to health, rate-limit, outbox, or storage paths.

Prerequisites: Docker Compose stack up (`postgres`, `redis`, `mailpit`, API, worker, web as applicable). Record outcomes in `PHASE_13_ACCEPTANCE_REPORT.md` §Verification.

## Drill matrix

| ID | Scenario | How (local) | Expected |
|---|---|---|---|
| FD-01 | DB down | Stop Postgres container; hit `/v1/health/ready` and a session-backed route | Ready fails; controlled error; no connection string / secret in body |
| FD-02 | Redis down | Stop Redis; attempt login / registration | Auth rate-limiter returns **503** (fail-closed); no unlimited auth |
| FD-03 | API down | Stop API; load web page that needs `/api` | Web error surface; no stack traces to client |
| FD-04 | Worker stopped | Stop worker; enqueue outbox event (e.g. verification email) | Outbox row stays `pending`; no loss; heartbeat gap if ops table queried |
| FD-05 | Storage unavailable | Point S3 endpoint at closed port (local only) | Upload fails closed; no partial public promotion |
| FD-06 | Moderation provider down | Use unconfigured/failing provider in local/test | Content remains held/quarantined; **no** auto-approve |
| FD-07 | Email provider down | Configure Resend without reachable network / invalid key in local-only test harness | Outbox retries then DLQ; redacted logs |
| FD-08 | Finance synthetic failure | Trigger synthetic payment failure path | Invoice/hold path; **no** settlement; rankings exclude synthetic |

## Safety rules

- Never point these drills at hosted Supabase, production Redis, or live Resend.
- Do not disable rate limits, moderation holds, or finance gates to “make the drill pass.”
- Capture only redacted evidence (timestamps, HTTP status, row states).

## Classification

Passing local drills ⇒ **Complete locally**. Production paging, multi-region failover, and vendor outages remain **Externally unverified / Blocked** until staging activation under `PRODUCTION_ACTIVATION_MATRIX.md`.
