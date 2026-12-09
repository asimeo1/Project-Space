# Production Readiness Register

**Project:** Project Space  
**Baseline:** Phase 1G Final Foundation Security Audit (`v0.2.0-platform-foundation`)  
**Scope:** Consolidated pre-staging, pre-production, and pre-public-registration checklist covering all 27 foundation infrastructure, security, policy, legal, and operational prerequisites.

> **Important distinction:** Not every production prerequisite blocks local feature development. Local development of Phases 2–11 may proceed against disposable local Docker PostgreSQL (`127.0.0.1:5433`), Redis (`127.0.0.1:6379`), Mailpit (`127.0.0.1:1025`/`8025`), and S3Mock (`127.0.0.1:9090`) while `PUBLIC_REGISTRATION_ENABLED=false`, hosted Supabase remains untouched, and no external commercial services are purchased or activated.

## Classification Legend

| Gate Column | Meaning |
|---|---|
| **Local Dev** | Required to develop & test features locally (Phases 2–11) |
| **Staging** | Required before deploying an internal/staging environment |
| **Prod Deploy** | Required before deploying production infrastructure (even closed/invite-only) |
| **Public Reg** | Required before enabling `PUBLIC_REGISTRATION_ENABLED=true` for public signups |

Values: **Blocker** (hard gate), **Non-blocker** (may proceed without it at this stage), **Done (local)** / **Done (baseline)** where foundational work is verified.

---

## Consolidated Production Readiness Register (27 Items)

| # | Item | Current Foundation State | Local Dev | Staging | Prod Deploy | Public Reg | Linked Decisions / Notes |
|---|---|---|---|---|---|---|---|
| 1 | **Hosted migrations (`0004`–`0008`+)** | Hosted Supabase remains on approved `v0.1.0-foundation` (`0000`–`0003`, 26 `app` tables); local/CI verified fresh (`0000`–`0008`) and upgrade (`0000`–`0003` -> `0008`, 35 `app` tables) under restricted `retro_migrator`. Hosted Supabase intentionally untouched. | Non-blocker | **Blocker** | **Blocker** | **Blocker** | Execute under `retro_migrator` over `sslmode=verify-full` + Root CA only after explicit owner approval. |
| 2 | **Separate production environment** | Single hosted Supabase project (`tiwkuxgetostpherkpsp`) used for Phase 1B-S baseline only; no separate production vs staging accounts/VPCs provisioned yet. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `HOST-PROVIDER`, `INFRA-BUDGET`; never share credentials/DB between staging and production. |
| 3 | **Backup retention** | Managed PITR / scheduled logical encrypted backups with defined retention periods not yet activated or purchased. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Paid add-ons deliberately deferred; configure automated encrypted backups before prod launch. |
| 4 | **Restore verification (incl. ownership & privileges)** | Stage B verified schema/data/constraints logical restore (`--no-owner --no-privileges`) on PG 17.12; full role ownership, `pg_default_acl`, and privilege-reconstruction restore drill still required. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Run full ownership + 4-role negative-probe restore drill prior to production go-live. |
| 5 | **Recovery objectives (RPO / RTO)** | Formal RPO/RTO targets and failover runbooks not yet ratified by owner. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Document formal RPO/RTO and test against actual backup restore timings in Phase 12. |
| 6 | **Hosted Redis** | Local Docker Redis 7.4 verified; TLS-authenticated hosted Redis with persistence/HA not yet provisioned (rate limiter fails closed with `503` if unavailable). | Non-blocker | **Blocker** | **Blocker** | **Blocker** | Must support Lua atomic scripts, TLS, AUTH, and dedicated `RATE_LIMIT_KEY_SECRET`. |
| 7 | **Object storage (S3-compatible)** | Local S3Mock configured (`STORAGE-ABSTRACTION`); Cloudflare R2 (proposed) or approved S3-compatible bucket with private quarantine & signed URLs not yet provisioned. | Non-blocker | **Blocker** (from Phase 2/3) | **Blocker** | **Blocker** | `STORAGE` (Proposed: Cloudflare R2); S3Mock is strictly local-only. |
| 8 | **Transactional email provider** | `local_mailpit` hard-blocked outside `APP_ENV=local`; production provider (`EMAIL_PROVIDER`) unconfigured (`Postmark` proposed). Delivery guarantee is **at-least-once** via transactional outbox with idempotency keys (not exactly-once). | Non-blocker | **Blocker** | **Blocker** | **Blocker** | `EMAIL-PROVIDER`; configure SPF/DKIM/DMARC, bounce/complaint handling, and provider API keys. |
| 9 | **Anti-bot protection** | `local_test_stub` hard-blocked outside `APP_ENV=local`; provider-independent `AntiBotProvider` interface + Cloudflare Turnstile adapter ready; vendor not yet activated. | Non-blocker | **Blocker** | **Blocker** | **Blocker** | `ANTIBOT-PROVIDER` (Unset; Cloudflare Turnstile recommended candidate). |
| 10 | **Breached-password checking** | `BreachedPasswordChecker` interface wired into registration/password-change/recovery; external k-anonymity provider (e.g., HIBP) not yet configured/enabled. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Configure privacy-preserving k-anonymity check without transmitting raw passwords. |
| 11 | **Age assurance** | Server-side 16+ DOB gate, `user_age_state` consistency constraints, fail-closed adult restriction defaults (`allowAdultCapabilities: false`), and `age_assurance_records` composite FK implemented; `local_test_stub` blocked outside local; production vendor unconfigured. | Non-blocker | Non-blocker | **Blocker** (for adult features) | **Blocker** | `AGE-ASSURANCE-PROVIDER` (Unset). |
| 12 | **MFA KMS / HSM** | `LocalVersionedMfaKeyProvider` hard-blocked outside `APP_ENV=local`; `UnconfiguredKmsMfaKeyProvider` fails closed (`503`) in staging/production. | Non-blocker | **Blocker** | **Blocker** | **Blocker** | `MFA-KMS-PROVIDER` (Unset); provision cloud KMS/HSM envelope encryption before staging/prod staff MFA. |
| 13 | **Encryption key rotation (MFA & Outbox)** | Both MFA secrets (`mfa_factors.key_version`) and outbox email payloads (`v2` AES-256-GCM envelopes with `OUTBOX_ENCRYPTION_KEYS` + `OUTBOX_ACTIVE_KEY_VERSION`) support multi-version decryption and key separation; automated KMS rotation schedule and re-encryption runbook not yet established. | Non-blocker | **Blocker** (outbox + MFA KMS keys) | **Blocker** | **Blocker** | Separate `OUTBOX_ENCRYPTION_KEYS` from `SESSION_SECRET` and `MFA_ENCRYPTION_KEYS`; establish periodic rotation SOP. |
| 14 | **Immutable audit archival** | Currently **database-enforced append-only** (`retro_api_runtime` and `retro_worker_runtime` have `INSERT` only on `audit_logs`/`security_events`/`evidence_access_history`, zero `UPDATE`/`DELETE`). Neither **cryptographic hash-chaining** nor **external WORM/Object-Lock archival** is active yet. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Never claim current DB logs are tamper-proof; deploy external immutable WORM log sink before prod launch. |
| 15 | **Evidence & abuse-signal retention** | Local bounded `RetentionPurgeWorker` implemented with legal-hold preservation (`legal_hold = true` never deleted), bounded batching, audited deletion, and `RETENTION_PURGE_ENABLED` hard-blocked in staging/production; final legal retention windows unset. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `RETENTION`, `SAFETY-EVIDENCE-RETENTION`, `ABUSE-SIGNAL-RETENTION`, `AUTH-TELEMETRY-RETENTION` (all Unset). |
| 16 | **Legal reporting procedures (CSAM / imminent harm)** | Critical safety classifications and legal preservation holds exist in schema/service; formal authority reporting SOP (e.g., NCMEC / local law enforcement workflow) not yet written/approved. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `LEGAL-REPORT` (Unset). |
| 17 | **Final adult–minor interaction policies** | Fail-closed minor defaults and staff age-eligibility guard exist in foundation; final adult↔minor messaging/profile/showcase rules remain proposed/unset. | Non-blocker (until Phase 3/8) | Non-blocker (until Phase 8) | **Blocker** | **Blocker** | `MSG-ADULT-MINOR`, `CHILD-DEFAULTS-PROPOSED`, `SHOWCASE-ELIG`. |
| 18 | **Final staff permission matrix** | 10 roles and 41 granular permissions implemented with deny-by-default enforcement and case-based investigation grants; exact default bundles marked Proposed pending owner sign-off. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `STAFF-MATRIX`, `RBAC-DEFAULT-PERMISSION-MATRIX`. |
| 19 | **Punishment duration & escalation policies** | Central multi-punishment precedence engine implemented with configurable durations/thresholds; ordinary profanity does not auto-punish; critical severity does not force identical durations; final numbers remain Unset. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `PUNISH-DURATIONS`, `PUNISH-ESCALATION`. |
| 20 | **Privacy policy** | `legal_policies` & `legal_consent_records` tables operational; legally reviewed Privacy Policy disclosing server-side moderation and retention not yet published. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `LEGAL-PRIVACY`. |
| 21 | **Terms of service** | Consent recording table operational; legally reviewed Terms of Service not yet published. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `LEGAL-TOS`. |
| 22 | **Community standards** | Policy taxonomy hooks operational; public Community Standards document not yet approved/published. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `LEGAL-STANDARDS`. |
| 23 | **Incident response runbooks** | Security event/audit logging operational; formal security/safety incident response, key-compromise revocation, and breach notification SOPs not yet ratified. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Complete in Phase 12 hardening before launch. |
| 24 | **Monitoring & alerting** | Structured redacted pino logging and `/v1/admin/system-health` live probes operational; centralized log aggregation, metrics, uptime monitors, DLQ alerts, and Redis/DB paging alerts not yet deployed. | Non-blocker | **Blocker** (basic health/error logs) | **Blocker** | **Blocker** | Configure outbox DLQ alerting, 5xx spikes, Argon2 saturation, and Redis outage alerts. |
| 25 | **Production load testing** | Bounded local workstation benchmarks executed (`scripts/benchmark-foundation.mjs`); realistic Linux staging/production load testing (Argon2id sizing, PG connection pooling, Redis rate-limit throughput, worker queue lag) still required. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | Local benchmarks are **not** production capacity estimates; run production-equivalent load tests in Phase 12. |
| 26 | **Branding & domain decisions** | `@retro-social/branding` centralises all brand strings; public product name, production domain, separate sandbox eTLD+1 domain, and final visual identity remain Unset. | Non-blocker | Non-blocker | **Blocker** | **Blocker** | `BRAND-NAME`, `BRAND-DOMAIN`, `BRAND-LOGO`, `SANDBOX-DOMAIN`. |
| 27 | **Public registration approval** | `PUBLIC_REGISTRATION_ENABLED=false` enforced globally by default and hard-rejected if `true` in `staging` or `production` (`packages/config/src/server.ts`). | Non-blocker | Non-blocker | Non-blocker (invite/internal only) | **Blocker** | `PUBLIC-REGISTRATION` — requires explicit owner sign-off after all items #1–#26 are satisfied. |

---

## Summary of Gate Blockers

- **Blocking Local Feature Development (Phases 2–11):** **0 items** (foundation is complete and verified for controlled local development).
- **Blocking Staging Deployment:** Items #1, #6, #7 (Phase 2+), #8, #9, #12, #13, #24.
- **Blocking Production Deployment:** Items #1–#26.
- **Blocking Public Registration:** All 27 items (#1–#27), including explicit owner approval to lift the `PUBLIC_REGISTRATION_ENABLED` production config safeguard.
