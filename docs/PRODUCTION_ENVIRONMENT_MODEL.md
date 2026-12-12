# Production Environment Model

**Phase:** 12 (Production Infrastructure) — Workstream B  
**Status:** Documentation + config guards **implemented in `@retro-social/config`**; hosting/deploy topology is **not decided** (see `DECISION_REGISTER.md`; nothing here selects a host). No deploy has occurred.  
**Enforcement point:** `loadServerConfig()` in `packages/config/src/server.ts` (tests in `server.test.ts`). `APP_ENV` is the single switch (`local` \| `staging` \| `production`; `test` is used by test harnesses and is treated like `local` by app services and DB guards).

## 1. Environment separation

| Aspect | `local` | `test` (CI / disposable) | `staging` | `production` |
|---|---|---|---|---|
| Purpose | Developer workstation | Automated tests | Production-like rehearsal; no real users/money | Real users |
| Datastores | Docker Compose bound to `127.0.0.1` (Postgres `5433`, Redis, S3Mock `9090`, Mailpit) | Disposable Postgres (`retrosocial_test`) guarded by `db-guard.ts` | Hosted Postgres / Redis / S3-compatible, **separate from production** | Hosted, isolated from staging |
| Credentials | `local_dev_only_*` allowed | Disposable/test only | Real, unique per env, never shared with production | Real, unique per env |
| Origins / cookies | `http://*.project-space.local`, `COOKIE_SECURE=false` allowed | Local | HTTPS only, `Secure` cookies | HTTPS only, `Secure` cookies |
| Sandbox origin | Separate hostname (local) | Local | Separate hostname **and** registrable domain | Separate hostname **and** registrable domain (distinct eTLD+1) |
| Email | Mailpit / in-memory | In-memory | Real provider only (`postmark` proposed, unset) | Real provider only |
| Moderation / anti-bot / age assurance | Synthetic/local adapters | Synthetic/local adapters | Fail-closed (`unconfigured`) until real providers approved | Same |
| Payments | Synthetic Stripe/PayPal/crypto + `local-simulate` settlement | Synthetic | **Fail-closed (`503`)**; no synthetic settlement | **Fail-closed** until `FINANCE-PRODUCTION-ACTIVATION-GATE` approved |
| Encryption keys (MFA/outbox/messaging/finance) | Local key rings / deterministic local key | Local | KMS provider required (pending owner approval) → fails closed today | Same |
| Public registration | `false` by default | n/a | **Must be `false`** | **Must be `false`** until age-assurance/legal approval |
| Retention purge | Optional | Optional | **Forbidden** until schedules approved | **Forbidden** until schedules approved |
| Migrations | Local/CI guards | Disposable DB only | Hosted guard: `retro_migrator`, port `5432`, `sslmode=verify-full` + CA | Same |

**Staging is production-like by design.** Since Phase 12 Workstream B, every staging/production config check applies to **both** `staging` and `production`; only the error label differs (`Unsafe staging configuration` / `Unsafe production configuration`). Staging must never hold production data or credentials.

## 2. What each environment rejects (config validation)

Errors aggregate all failures and **never echo secret values** (names only).

### 2.1 Rejected in `staging` and `production`

| Area | Rejected configuration |
|---|---|
| Local adapters | `ANTIBOT_PROVIDER=local_test`; `AGE_ASSURANCE_PROVIDER=local_test_stub`; `MODERATION_PROVIDER_MODE` / `BLOG_QUALITY_PROVIDER_MODE=synthetic_local_adapter`; `COMMUNITY_CREATION_ELIGIBILITY_MODE=local_trust_only` |
| Key custody | `MFA_ENCRYPTION_PROVIDER`, `OUTBOX_ENCRYPTION_PROVIDER`, `MSG_KMS_PROVIDER` = `local_key_ring` |
| Email / Mailpit | `EMAIL_PROVIDER=local_mailpit` or `in_memory_test`; any explicit `LOCAL_SMTP_HOST`, `LOCAL_SMTP_PORT`, `LOCAL_MAILPIT_API_URL`; `postmark` with a `.local`/loopback `EMAIL_FROM_ADDRESS` domain |
| Synthetic finance | Any `STRIPE_/PAYPAL_/FINANCE_/CRYPTO_/PAYMENT(S)_/DISCORD_` variable named `*_LOCAL_*` (e.g. `STRIPE_LOCAL_WEBHOOK_SECRET`); finance variables whose values contain `synthetic`, `local_dev_only`, `whsec_local`, `ppwh_local`, `acct_local`; `FINANCE_DESCRIPTOR_ENCRYPTION_KEY` / `DISCORD_TOKEN_ENCRYPTION_KEY` if set but placeholder or `< 32` chars |
| Local settlement | Truthy `*LOCAL_SETTLEMENT*`, `*LOCAL_SIMULAT*`, `SYNTHETIC_(PAYMENT\|FINANCE\|SETTLEMENT)*`, `PAYMENT(S)_SIMULAT*` flags (explicit `false`/`0` is accepted). Code defence in depth: `simulateLocalSyntheticSettlement` throws `SYNTHETIC_SIMULATION_FORBIDDEN` outside `local`/`test`; Stripe/PayPal adapters resolve to `unconfigured_fail_closed` |
| `local_dev_only` / dev credentials | Dev markers in `DATABASE_URL`, `REDIS_URL`, S3 key/secret; placeholder/short `SESSION_SECRET`, `RATE_LIMIT_KEY_SECRET`, `SANDBOX_RENDER_SIGNING_SECRET`/`_KEYS`, `MSG_SEARCH_HMAC_SECRET`; any HMAC secret equal to `SESSION_SECRET` |
| Local datastores | `S3_ENDPOINT` loopback/`.local`/`s3mock` or non-HTTPS; `DATABASE_URL` / `REDIS_URL` host loopback or `.local`; `ALLOW_INSECURE_DB_URL` set |
| Database | Non-`postgres(ql)://`; `sslmode` ≠ `verify-full`; runtime role `postgres` or `retro_migrator` |
| Cookies | `COOKIE_SECURE=false`; `COOKIE_SAMESITE=none` |
| Origins | `PUBLIC_ORIGIN` / `SANDBOX_ORIGIN` not `https://` or loopback/`.local`; sandbox on same hostname or same registrable domain as app; `CORS_ORIGINS` empty, `*`, `null`, non-HTTPS, loopback/`.local`, or equal to the sandbox origin |
| Registration | `PUBLIC_REGISTRATION_ENABLED=true` |
| Retention | `RETENTION_PURGE_ENABLED=true`; `MSG_BODY_PURGE_ENABLED=true` |
| Anti-bot | `turnstile` without secret key / expected hostname |

### 2.2 Permitted only in `local` (and `test` where noted)

Mailpit, S3Mock, `local_dev_only_*` credentials, synthetic moderation/anti-bot/age-assurance, local key rings, synthetic finance and `local-simulate` settlement (`local`/`test`), `http://` loopback origins, `COOKIE_SECURE=false`, `local_trust_only` community creation.

### 2.3 Not enforced by config (residual / out of scope)

- `REDIS_URL` TLS (`rediss://`) is not mandated (provider topology undecided).
- Config cannot prove a secret is *unique* per environment or *rotated*; see [`SECRETS_INVENTORY.md`](SECRETS_INVENTORY.md).
- Env-variable scanning only covers names/prefixes listed above; new finance variables must follow the `STRIPE_/PAYPAL_/FINANCE_/CRYPTO_/PAYMENT_/DISCORD_` prefix convention or be added to the guard.
- DB-layer guards (`packages/db/src/db-guard.ts`, `migrate.ts`) independently reject destructive/seed/test operations against hosted targets.

## 3. Operating rules

1. One config per environment; promote **artifacts**, not environment files. No production secret ever lives in staging, CI logs, or developer machines.
2. `.env.example` is local-only; hosted environments inject secrets from the platform secret store (design in `SECRETS_INVENTORY.md`).
3. Staging must pass the same validation as production before any production change is promoted.
4. Enabling any currently forbidden item (payments, public registration, retention purge, real providers) requires the relevant Decision Register entry to move out of `Unset`/`Proposed` — config guards are updated **in the same change**, with tests.

## 4. Related documents

[`ARCHITECTURE.md`](ARCHITECTURE.md) · [`SECURITY_ARCHITECTURE.md`](SECURITY_ARCHITECTURE.md) · [`SECRETS_INVENTORY.md`](SECRETS_INVENTORY.md) · [`INFRASTRUCTURE_THREAT_MODEL.md`](INFRASTRUCTURE_THREAT_MODEL.md) · [`DATABASE_OPERATIONS.md`](DATABASE_OPERATIONS.md) · [`SUPABASE_INTEGRATION_PLAN.md`](SUPABASE_INTEGRATION_PLAN.md) · [`PRODUCTION_READINESS_REGISTER.md`](PRODUCTION_READINESS_REGISTER.md)
