# Secrets Inventory

**Phase:** 12 — Workstream B  
**Scope:** Classes of secrets by **name and purpose only**. This document contains **no secret values**, example keys, or real hostnames. Hosting and secret-store vendor are **undecided** (Decision Register); "store" below is a requirement, not a selection.

## 1. Rules

1. **Never** commit secrets; `.env.example` holds `local_dev_only_*` values only. Gitleaks (`pnpm security:secrets`, pinned v8.28.0, full history) runs in CI.
2. Every secret is **unique per environment** (local ≠ staging ≠ production). Staging must not reuse production values.
3. Application HMAC/encryption secrets are **mutually distinct** (config rejects reuse of `SESSION_SECRET`). One secret = one purpose.
4. Secrets are injected at runtime from the platform secret store; never baked into images, frontend bundles, `NEXT_PUBLIC_*`, logs, audit rows, or error messages.
5. **Cryptocurrency private keys, seed phrases, and wallet signing material are never stored, generated, configured, or logged by the platform.** Payments are receive-only with **watch-only** descriptors/xpubs/addresses (`FinancialSecretBox` protects descriptors at rest). A request to hold spend keys is out of scope and must be rejected.
6. Rotation never requires downtime where a key ring exists; otherwise a planned maintenance step is documented here before launch.

## 2. Inventory

Rotation targets are **proposed** (not ratified by the owner; see `PRODUCTION_READINESS_REGISTER.md` #23 incident SOPs). "On compromise" = rotate immediately plus the listed follow-up.

| Class | Variables (names only) | Purpose | Env scope | Min strength / form | Rotation (proposed) | Zero-downtime mechanism | On compromise |
|---|---|---|---|---|---|---|---|
| Session & request HMAC | `SESSION_SECRET` | Server-side session/cookie integrity support | per env | ≥ 32 chars random | 12 mo / on staff exit | Deploy-time rotation invalidates sessions (acceptable; users re-login) | Rotate + revoke all sessions |
| Rate-limit pseudonymisation | `RATE_LIMIT_KEY_SECRET` | HMAC of Redis rate-limit identifiers | per env | ≥ 32, ≠ `SESSION_SECRET` | 12 mo | Counters reset harmlessly | Rotate |
| Sandbox render signing | `SANDBOX_RENDER_SIGNING_SECRET`, `SANDBOX_RENDER_SIGNING_KEYS`, `SANDBOX_RENDER_ACTIVE_KEY_ID` | API ↔ sandbox-renderer bundle HMAC | per env | each key ≥ 32 | 6–12 mo | Versioned key ring (add new id → activate → drop old) | Rotate + invalidate bundles (step-up revocation path) |
| Messaging search HMAC | `MSG_SEARCH_HMAC_SECRET` | Blind-index HMAC for messaging search | per env | ≥ 32, ≠ `SESSION_SECRET` | On compromise only (re-index required) | Re-index job | Rotate + re-index |
| MFA secret encryption | `MFA_ENCRYPTION_PROVIDER`, `MFA_ACTIVE_KEY_VERSION`, `MFA_ENCRYPTION_KEYS` | AES-256-GCM of TOTP secrets | per env | 256-bit; **hosted: KMS provider required** (`MFA-KMS-PROVIDER` Unset → fails closed) | Per KMS policy (TBD) | Versioned key ring + AAD | Re-wrap all; force MFA re-enrol if unrecoverable |
| Outbox payload encryption | `OUTBOX_ENCRYPTION_PROVIDER`, `OUTBOX_ACTIVE_KEY_VERSION`, `OUTBOX_ENCRYPTION_KEYS` | Encrypt sensitive outbox payloads | per env | 256-bit; KMS required hosted (`OUTBOX-KMS-PROVIDER`) | Per KMS policy | Versioned ring | Re-wrap; purge in-flight |
| Messaging encryption | `MSG_KMS_PROVIDER`, `MSG_ACTIVE_KEY_VERSION`, `MSG_ENCRYPTION_KEYS` | Message body encryption at rest | per env | 256-bit; KMS required hosted | Per KMS policy | Versioned ring | Re-wrap; incident process |
| Finance envelope keys | `FINANCE_DESCRIPTOR_ENCRYPTION_KEY`, `DISCORD_TOKEN_ENCRYPTION_KEY` | Watch-only descriptor & Discord OAuth token encryption | per env | ≥ 32 chars; KMS/HSM vendor undecided (`FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX`) | Per KMS policy | Key version stored with ciphertext (`keyVersion`) | Rotate; revoke Discord tokens; re-register descriptors |
| Payment provider credentials | `STRIPE_WEBHOOK_SECRET`, `STRIPE_ACCOUNT_ID`, `PAYPAL_WEBHOOK_SECRET`, `PAYPAL_MERCHANT_ID` (+ future API keys) | Webhook verification / provider access | staging (sandbox), production | Provider-issued | Per provider (≥ annual) | Provider supports dual secrets during roll | Roll at provider; replay-check ledger. **Unused until `FINANCE-PRODUCTION-ACTIVATION-GATE`.** |
| Blockchain data providers | (future, unset) | Independent chain-observation cross-checks | staging (testnet) / production | Provider API keys | Per provider | — | Rotate; re-run reconciliation |
| Database credentials | `DATABASE_URL` (runtime roles `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly`); migrator credential (`retro_migrator`, CI release job only) | Least-privilege DB access | per env, **per role distinct** | Strong random; `sslmode=verify-full` + pinned CA (`DATABASE_SSL_CA`/`_PATH` is a CA, not a secret) | 6–12 mo, and on staff exit | Dual-credential roll per role | Rotate role password; review audit/security events |
| Redis | `REDIS_URL` credential | Rate limits / Socket.IO adapter | per env | Strong random; TLS recommended | 12 mo | Roll with restart | Rotate; flush rate-limit keys |
| Object storage | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Approved/quarantine bucket access (S3-compatible; R2 proposed) | per env, scoped to the two buckets | Least-privilege token | 6–12 mo | Create new token → deploy → revoke old | Rotate; audit object access |
| Anti-bot | `ANTIBOT_SECRET_KEY` (+ public `ANTIBOT_SITE_KEY`) | Turnstile server verification | per env | Provider-issued | 12 mo | Provider dual keys | Rotate |
| Email provider | provider API token (unset; `postmark` proposed) | Transactional email send | per env | Provider-issued, send-only scope | 6–12 mo | Create/deploy/revoke | Rotate; review sent log |
| CI/CD & registry | GitHub Actions secrets/OIDC, deploy tokens, hosting API tokens | Build/release/migrate | repo/env-scoped | Prefer short-lived OIDC; no long-lived admin tokens | ≤ 90 days if static | Re-issue | Revoke; audit workflow runs; re-pin actions |
| DNS/CDN/WAF | Cloudflare API tokens, account recovery | Edge control | org | Scoped tokens; hardware-key MFA on account | On staff exit | Re-issue | Revoke; verify DNS/WAF rules |
| Staff bootstrap | Owner CLI bootstrap credential/recovery codes | Owner creation (never via public registration) | per env | One-time, offline storage | One-time | n/a | Re-bootstrap per runbook |
| Backups | Backup encryption key / storage credential | Logical backup confidentiality | production | Separate from DB credentials | 12 mo | Re-encrypt on roll | Rotate; treat backups as exposed |

## 3. Never-store list

- Cryptocurrency **private keys, seed/mnemonic phrases, signing keys** (watch-only only).
- Raw passwords, session tokens, reset/verify tokens, MFA secrets/recovery codes in logs or audit/security events (hash-at-rest; redaction enforced in `events.ts`).
- Card/PAN data (hosted provider checkout only).
- Production secrets in `.env` files, Docker images, CI logs, issue trackers, chat, or this repository.

## 4. Open items (not decided / not implemented)

| Item | State |
|---|---|
| Secret store & KMS vendor | **Unset** (`MFA-KMS-PROVIDER`, `OUTBOX-KMS-PROVIDER`, `FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX`); hosted config fails closed meanwhile |
| Rotation cadences above | **Proposed** only; owner ratification + drill evidence required (Production Readiness #23) |
| Automated rotation / expiry alerting | Not built |
| Per-role distinct DB credentials in hosted env | Required by `DATABASE_OPERATIONS.md`; not yet provisioned (no deploy) |

Config guards that enforce the checkable parts of this inventory: [`PRODUCTION_ENVIRONMENT_MODEL.md`](PRODUCTION_ENVIRONMENT_MODEL.md) §2.
