# Runbook — Secret / Credential Exposure

**Status:** **DRAFT — not ratified, not rehearsed; rotation cadences are Proposed.** Part of PRR #13 / #23. Severity default: **SEV2** while unconfirmed; **SEV1** if exposure is confirmed or abuse is observed.  
**Companion:** [`../SECRETS_INVENTORY.md`](../SECRETS_INVENTORY.md) (what exists, per-class rotation + compromise action) · [`../PRODUCTION_ENVIRONMENT_MODEL.md`](../PRODUCTION_ENVIRONMENT_MODEL.md).

## 0. Golden rules

- **Assume compromise, rotate first, investigate second** — but preserve evidence before deleting anything.
- **Never paste a secret** into chat, tickets, PRs, or logs. Refer to secrets by **name** and fingerprint only.
- **Removing a secret from git history does not make it safe.** It must be rotated.
- Rotation of a live secret must not enable anything risky: **never** set `PUBLIC_REGISTRATION_ENABLED=true`, finance activation, or retention purge as part of recovery.
- Local `local_dev_only_*` / `production_like_test` credentials are throwaway; exposure of those is a hygiene issue, not an incident — **unless** they were ever reused in a hosted environment (treat that as a SEV1 and rotate).

## 1. Triage (first 15 minutes)

1. **What** was exposed (secret *class*, from the inventory), **where** (git commit, CI log, chat, screenshot, support ticket, laptop theft, vendor breach), **when**, and **who** could have seen it.
2. **Which environment(s)** the secret belongs to (local / staging / production). Secrets must be unique per environment; if one value is shared across environments, treat all as exposed.
3. Is there **evidence of use**? Check provider dashboards, `/admin/logs`, `security_events`, `audit_logs` for unusual activity from the time of exposure.
4. Open an incident (`INCIDENT_RESPONSE_OVERVIEW.md`), assign IC + scribe; start the legal/breach assessment clock **if personal data might be reachable** (owner/legal decide notification — jurisdiction-dependent, not stated here).

If the exposure came from a committed file, run the repo scan: `pnpm security:secrets` (gitleaks) and `pnpm security:audit`.

## 2. Rotation playbook by class

(Authoritative table: `SECRETS_INVENTORY.md` §2. Summary of *effect* and *order*.)

| Class (variables, names only) | Impact of rotation | Steps / notes |
|---|---|---|
| **Session & request HMAC** (`SESSION_SECRET`) | All users re-login | Generate new ≥ 32-char random value, **distinct** from every other HMAC secret (config rejects equals); deploy; revoke all sessions |
| **Rate-limit pseudonymisation** (`RATE_LIMIT_KEY_SECRET`) | Counters reset harmlessly | Rotate; distinct from `SESSION_SECRET` |
| **Sandbox render signing** (`SANDBOX_RENDER_SIGNING_KEYS`, `…_ACTIVE_KEY_ID`) | Existing signed bundles invalid | Versioned ring: add new key id → set active → remove old after bundle TTL; use the step-up security revocation path for compromised layouts |
| **Messaging search HMAC** (`MSG_SEARCH_HMAC_SECRET`) | Search index invalid | Rotate + re-index job |
| **MFA secret encryption** (`MFA_ENCRYPTION_KEYS`, `MFA_ACTIVE_KEY_VERSION`) | Re-wrap required | Add new version → activate → re-encrypt rows → retire old; if keys unrecoverable, force staff MFA re-enrolment (admin tool `forceMfaReenrol`) |
| **Outbox encryption** (`OUTBOX_ENCRYPTION_KEYS`, `OUTBOX_ACTIVE_KEY_VERSION`) | In-flight payloads | Versioned ring; purge/re-queue in-flight events per runbook of the day |
| **Messaging encryption** (`MSG_ENCRYPTION_KEYS`, `MSG_ACTIVE_KEY_VERSION`) | Re-wrap | Treat as **SEV1**: message confidentiality at stake; involve legal |
| **Finance envelope keys** (`FINANCE_DESCRIPTOR_ENCRYPTION_KEY`, `DISCORD_TOKEN_ENCRYPTION_KEY`) | Re-register descriptors / revoke Discord tokens | Finance is not activated; still rotate and review ledger/descriptors |
| **Payment provider credentials** | n/a until activation | Roll at provider; replay-check ledger. Unused until `FINANCE-PRODUCTION-ACTIVATION-GATE` |
| **Database credentials** (`DATABASE_URL` per role: `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly`; migrator `retro_migrator`) | Brief reconnect | Create new password per **role**; update secret store; roll API/worker; revoke old; review audit/security events for the window; migrator only in CI release job |
| **Redis** (`REDIS_URL` credential) | Brief reconnect (see `REDIS_OUTAGE.md`) | Rotate; flush limiter keys is harmless |
| **Object storage** (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) | Brief upload failures | Create new scoped token → deploy → revoke old; review object access logs; quarantine suspicious objects |
| **Anti-bot** (`ANTIBOT_SECRET_KEY`) | Challenges fail until deployed | Provider dual keys |
| **Email provider token** | Email paused | Create/deploy/revoke; review sent log for abuse |
| **CI/CD & registry, DNS/CDN/WAF** | Deploys/edges | Revoke tokens; audit workflow runs and DNS/WAF rules; re-pin actions |
| **Owner bootstrap / recovery codes** | Owner access | Re-bootstrap via CLI per documented procedure (never via public registration) |
| **Backup encryption key / storage credential** | Backup confidentiality | Rotate and treat existing backups as exposed; re-encrypt |

## 3. Procedure

1. **Contain** — revoke/disable the exposed credential at the issuer if possible *before* generating its replacement (when the replacement can be deployed in minutes). For user-facing blast radius use maintenance flags (blocks registration/uploads/invoice creation only).
2. **Generate** new secrets from a CSPRNG (≥ 32 chars, or provider-issued); store only in the platform secret store.
3. **Deploy** to the affected environment only; staging and production never share values.
4. **Invalidate** dependent artifacts (sessions, signed bundles, tokens) per the table above.
5. **Verify**: app boots (config validation rejects placeholders/short/equal secrets and never prints values); `/v1/health/ready` 200; login works; provider webhooks/uploads healthy.
6. **Investigate** window of exposure: audit/security logs, provider logs, anomalous sessions; revoke suspicious sessions via admin tools.
7. **Remediate cause**: remove from source/CI logs; add scanning rule; fix process (e.g., use OIDC instead of static tokens).
8. **Notify**: owner/legal determine regulatory and user notification. Do not publish details prematurely.

## 4. Verification checklist

- [ ] Old secret no longer works (test at the issuer or via a controlled request).
- [ ] New secret is only in the secret store; not in git, CI logs, chat.
- [ ] `pnpm security:secrets` clean on `main` and the working branch.
- [ ] Sessions/bundles/tokens invalidated where required.
- [ ] Audit/security events for the exposure window reviewed and attached to the incident.
- [ ] `SECRETS_INVENTORY.md` updated if inventory changed; PRR #13 notes updated if rotation was exercised (evidence for the drill requirement).

## 5. Limitations (honest)

- No secret store, KMS or automated rotation/expiry alerting exists yet (`MFA-KMS-PROVIDER`, `OUTBOX-KMS-PROVIDER`, `FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX` Unset). Hosted config fails closed meanwhile.
- Central logs and DB audit logs are **not** tamper-proof (PRR #14); an attacker with DB write access could affect evidence — preserve external provider logs too.
- Rotation cadences are **Proposed**; none has been drilled.
