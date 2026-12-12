# Infrastructure Threat Model (Phase 12)

**Scope:** Hosting, deployment, secrets, data stores, and operations. Application-layer threats live in `AUTHENTICATION_THREAT_MODEL.md`, `SANDBOX_THREAT_MODEL.md`, `MODERATION_THREAT_MODEL.md`, `MESSAGING_COMMUNITIES_THREAT_MODEL.md`, and `PROGRESSION_THREAT_MODEL.md`.  
**Status:** Concise Workstream B model. Hosting topology is **undecided** and **nothing is deployed**; "existing controls" are repository/CI/config controls only. Residual risks are open until Phase 12 execution and owner ratification (`PRODUCTION_READINESS_REGISTER.md`).

Legend — Control state: **Impl** (in repo, tested) · **Doc** (specified, not built) · **Open** (undecided).

## 1. Assets & trust boundaries

Assets: member PII and messages, credential/MFA material, session store, payment ledger, moderation/CSAM-path evidence, audit logs, backups, signing/encryption keys, DNS/domain.  
Boundaries: Internet → Cloudflare (proposed) → web/API → Postgres/Redis/object storage; sandbox on a separate untrusted registrable domain with no cookies/DB credentials; CI/CD → hosted environments.

## 2. Threats, controls, residual risk

| # | Threat | Existing controls | State | Residual risk |
|---|---|---|---|---|
| 1 | **Cloud/hosting/registrar account takeover** (provider, Supabase, Cloudflare, DNS) | Documented requirement for MFA + scoped tokens (`SECRETS_INVENTORY.md`); MCP write-tool decommission policy before sensitive data (`SUPABASE_INTEGRATION_PLAN.md` §7) | Doc | No enforced org-level MFA/SSO evidence; single-owner bus factor; registrar lock/recovery not documented. **High until verified before launch** |
| 2 | **Deploy / CI compromise** (malicious workflow, dependency, action) | Commit-SHA-pinned Actions; dual `pnpm audit` gate with empty exception baseline; Gitleaks full-history; least-privilege workflow `permissions`; migrations only via `retro_migrator` hosted guard | Impl | No signed artifacts/provenance, no protected-environment approval gates, no deploy pipeline yet; supply-chain zero-days unmitigated. **Medium–High** |
| 3 | **Secret exposure** (repo, logs, env, frontend bundle) | Per-env uniqueness rules; distinct HMAC secrets; placeholder/`local_dev_only` rejection; synthetic-finance/local-settlement rejection; error messages never echo values (tested); redaction in event writers | Impl (config) / Doc (store) | No secret store selected; no rotation automation or expiry alerting; developers' local `.env` unmanaged. **Medium** |
| 4 | **Backup theft / unauthorised restore** | Logical `pg_dump` + `verify-full` drill documented; role least-privilege limits restored schema exposure | Doc | No encrypted/offsite backup design, no PITR (no paid add-ons), RPO/RTO unratified, backups not access-audited. **High until designed** |
| 5 | **Database exposure / over-privileged access** | Runtime roles (`api`/`worker`/`ops_readonly`) non-superuser, column-level grants; sandbox has zero DB creds; hosted config requires `sslmode=verify-full` and rejects `postgres`/`retro_migrator` runtime roles (staging **and** production); loopback/dev DB rejected; DB guard blocks destructive ops on hosted targets | Impl | Per-role hosted credentials not provisioned; network allow-listing / private networking not decided; Supabase `supabase_read_only_user` broad-privilege finding tracked. **Medium** |
| 6 | **Environment confusion** (staging data/creds in prod, local adapters in prod) | `APP_ENV` fail-closed validation for staging & production; separate registrable domain for sandbox; no local adapters/Mailpit/S3Mock/synthetic finance outside local | Impl | Config cannot prove credential uniqueness across envs; human error in secret assignment. **Low–Medium** |
| 7 | **Object storage abuse / leakage** (public bucket, quarantine bypass) | Quarantine → approved pipeline; no public URLs for unapproved objects; S3 endpoint must be HTTPS non-local in hosted envs; scoped S3 credentials required by inventory | Impl (app) / Open (provider) | R2/S3 provider unselected (`STORAGE` Proposed); bucket policy/ACL and CDN tests not written; S3Mock ≠ production certification. **Medium** |
| 8 | **Edge/DDoS & origin exposure** | Cloudflare WAF/CDN planned; trusted-proxy hop config; `TRUST_CLOUDFLARE_HEADERS` explicit opt-in; rate limits | Impl (limits) / Doc (edge) | Origin lock-down (allow only CF), WAF tuning, load/DDoS validation not done. **Medium–High** |
| 9 | **Insider / staff-credential abuse** | Mandatory staff MFA, step-up, short staff sessions, audit/security events (append-only for runtime role), no public owner/admin registration | Impl | Postgres audit rows not tamper-proof (WORM/hash-chain planned); infra-level admin actions (hosting console) not covered by app audit. **Medium** |
| 10 | **Payment/finance activation by mistake** | `FINANCE-PRODUCTION-ACTIVATION-GATE` hard stop; adapters fail closed (`503`); config rejects local finance vars/settlement flags; watch-only crypto (no private keys held) | Impl | Gate is process + code, not an enforced second-person control; external validation milestone outstanding. **Low while gate holds** |
| 11 | **Cross-origin / cookie attacks from infra misconfig** | Hosted config rejects insecure cookies, `SameSite=None`, non-HTTPS/loopback origins, wildcard/null/sandbox CORS, shared registrable domain | Impl | Cookie domain scoping at the edge/DNS is not validated by config. **Low** |
| 12 | **Observability gaps / undetected breach** | Security events & audit logs; health endpoints; queue health planned | Partial | No centralised alerting, retention-compliant log shipping, or tested incident response (Production Readiness #23). **High until built** |
| 13 | **Availability: worker/outbox stall, Redis loss** | Postgres transactional outbox with pollers (DB is source of truth); Redis loss degrades rate limits/realtime, not durability | Impl | Fail-open vs fail-closed for rate limits on Redis outage must be load-tested; no HA/failover defined. **Medium** |

## 3. Phase 12 priorities (from this model)

1. Verify provider-account hygiene (MFA, recovery, scoped tokens) — closes #1, #2.
2. Select secret store/KMS; provision per-role DB credentials; rotation drills — closes #3, #5.
3. Design encrypted offsite backups; ratify RPO/RTO; run restore drill — closes #4.
4. Protected deploy environment, provenance, and migration approval gate — closes #2.
5. Origin lock-down, WAF tuning, load tests; alerting and incident runbooks — closes #8, #12, #13.

## 4. Out of scope / assumptions

No penetration test or live infrastructure review has been performed. Likelihood/impact ratings are qualitative engineering estimates, not audit findings. Do not read this document as evidence of production readiness.
