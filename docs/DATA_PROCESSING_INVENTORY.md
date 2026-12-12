# Data Processing Inventory

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Engineering inventory, internally authored. Not a legal Record of Processing Activities (RoPA), not a DPIA, and not reviewed by counsel.** It exists to give counsel and the owner an accurate starting point (PRR #15, #20; Workstream O).
**Related:** [`legal/DRAFT_POLICY_PACK.md`](legal/DRAFT_POLICY_PACK.md) · [`SECRETS_INVENTORY.md`](SECRETS_INVENTORY.md) · [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md) · [`DECISION_REGISTER.md`](DECISION_REGISTER.md) · [`INFRASTRUCTURE_THREAT_MODEL.md`](INFRASTRUCTURE_THREAT_MODEL.md)

> ## Integrity rules
>
> 1. **Describes the code and proposals, not hosted reality.** Nothing is hosted beyond a baseline Supabase project at migrations `0000`–`0003` with no application running. No real user data exists. "Processor" columns name **Proposed** vendors, none of which is contracted, configured, or has a DPA.
> 2. **Retention is Unset.** Where the Decision Register carries a *Proposed* default it is quoted as proposed; **no retention period is approved.** `RETENTION` is **Unset**.
> 3. **Legal bases, transfers, controller/processor roles and DPIA conclusions are left to counsel** (marked `[COUNSEL]`). This document does not assert any.
> 4. **Entries are derived from schema/docs reading (Static), not from a data-flow trace of a running system.** Gaps found later must be added, not hidden.
> 5. Table names are the `app`-schema domains in `packages/db/src/schema/*`; exact columns are in `DATABASE_SCHEMA.md`.

---

## 1. Proposed processors and infrastructure (none contracted)

| Vendor / system | Proposed role | Register ID | Data it would touch | Status |
|---|---|---|---|---|
| Vercel | Hosts `apps/web` (Next.js); proxies `/api/*` to API | `HOST-PROVIDER` | Request metadata (IP, UA, URL), cookies transit, rendered HTML | Proposed; **Unset** account |
| Fly.io | Hosts API, worker, sandbox renderer | `HOST-PROVIDER` | All application data in memory/transit; env secrets | Proposed |
| Supabase | Managed Postgres only (no Supabase Auth/Storage SDK) | `HOST-PROVIDER` | **All persisted data** (§2) | Hosted project exists at baseline `0000`–`0003`; no user data |
| Managed Redis | Rate-limit counters, Socket.IO adapter | `HOST-PROVIDER` | Pseudonymised (HMAC) rate-limit keys, socket presence/routing | Not provisioned |
| Cloudflare R2 | Object storage (quarantine/approved/public/evidence/backups) | `STORAGE` | User uploads, moderation evidence, encrypted backups | Proposed; not provisioned |
| Cloudflare (WAF/CDN/Turnstile) | Edge protection, anti-bot | `CDN-WAF`, `CDN-WAF-ACTIVATION`, `ANTIBOT-PROVIDER` | IP, request metadata, challenge tokens | Accepted CDN-WAF decision; activation/anti-bot **not activated** |
| Resend | Transactional email | `EMAIL-PROVIDER` | Recipient address, subject, rendered body (verification/recovery links) | Proposed; no account |
| Sentry | Error tracking | `MONITORING-STACK` | Scrubbed error events/stack traces; **must not** receive PII | Proposed |
| Better Stack | Uptime/heartbeat/log paging | `MONITORING-STACK` | Heartbeats; redacted logs if used | Proposed |
| Age-assurance vendor | Age verification | `AGE-ASSURANCE-PROVIDER` | Potentially ID/biometric artefacts **at the vendor** | **Unset** (shortlist only) |
| Moderation vendor(s) | Text/image AI, OCR, malware, CSAM hash matching | `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE` | Content submitted for scanning | **Unset** |
| Stripe / PayPal / crypto observation providers / Discord | Payments, role sync | `FINANCE-PRODUCTION-ACTIVATION-GATE` | Payment metadata, wallet addresses (watch-only), Discord tokens | **Unset — hard stop; disabled** |
| Breached-password k-anonymity service | Password screening | PRR #10 | SHA-1 prefix only (k-anonymity) | Not configured |

## 2. Inventory by data category

Columns: **Category · Data elements · Subjects · Purpose · Where stored · Proposed processors · Retention (status) · Protections observed in code · Notes / counsel items**.

### 2.1 Account and identity

| Field | Detail |
|---|---|
| Data | Username, normalised email, email-verified flag, role/status, account state, locale/theme preferences |
| Subjects | Members (16+), staff |
| Purpose | Account operation, authentication, communication |
| Stored | Postgres `app` (users, profiles, rbac) |
| Processors | Supabase |
| Retention | **Unset** (`RETENTION`) |
| Protections | Least-privilege DB roles; deny-by-default RBAC; username/email normalisation |
| Notes | Account deletion/erasure semantics and what is retained for safety/legal reasons `[COUNSEL]` |

### 2.2 Credentials and authentication

| Field | Detail |
|---|---|
| Data | Argon2id password hashes; recovery/verification tokens (hashed); MFA factor secrets (AES-256-GCM encrypted) and recovery codes; breached-password check queries (prefix only, when enabled) |
| Purpose | Authentication and account recovery |
| Stored | Postgres (credentials, mfa, tokens) |
| Retention | Tokens expire by TTL; others **Unset** |
| Protections | Argon2id; opaque tokens stored hashed; MFA key ring versioned; **hosted MFA KMS required, `MFA-KMS-PROVIDER` Unset → fails closed** |
| Notes | Plaintext passwords are never stored or logged |

### 2.3 Sessions and device/network telemetry

| Field | Detail |
|---|---|
| Data | Opaque session identifier (hashed), issue/expiry/revocation times, minimal `device_summary`, IP-derived data used for rate limiting and abuse signals, security events (login, MFA, password change, step-up) |
| Purpose | Session management, anti-abuse, security audit |
| Stored | Postgres (`sessions`, `security_events`); Redis (HMAC-pseudonymised rate-limit keys) |
| Retention | Proposed (`AUTH-TELEMETRY-RETENTION`, **Unset**): `security_events` 365 days; expired/revoked sessions 30 days; no device fingerprinting |
| Protections | `__Host-` host-only cookies; rate-limit identifiers HMAC'd with `RATE_LIMIT_KEY_SECRET` |
| Notes | IP address treated as personal data in many regimes `[COUNSEL]`; client-IP trust behind Vercel→API proxy is **unverified** (`FINAL_SECURITY_AUDIT.md` R-01) |

### 2.4 Age and date of birth

| Field | Detail |
|---|---|
| Data | Date of birth, computed age state (`self_declared` / `minor_16_17` / adult / `verified` per policy), age-assurance records, Phase 13 verification session metadata (provider-neutral) |
| Purpose | 16+ enforcement; fail-closed adult/minor gating; payment eligibility |
| Stored | Postgres (age tables, `user_age_state`, `age_assurance_records`) |
| Processors | Age vendor (**Unset**) |
| Retention | **Unset** |
| Protections | Server-side calculation; consistency constraints; DOB alone never yields `verified`; peer DOB is never shown |
| Notes | Vendor artefacts (ID images, selfies, estimates) must remain at the vendor where possible; platform stores outcome/assurance level only — **design requirement, not verified in any vendor flow**. Special-category/biometric questions `[COUNSEL]` |

### 2.5 Profile and creative content

| Field | Detail |
|---|---|
| Data | Profile text, layouts (HTML/CSS in a sanitised/canonical form), themes, portfolios and media references, guestbook entries, decorations, imported layout diagnostics |
| Purpose | Core product |
| Stored | Postgres; media in object storage (R2, proposed) |
| Retention | Content: until deleted/removed `[COUNSEL]`; import diagnostics: 30 days proposed (`STUDIO-IMPORT-RETENTION`, Proposed) |
| Protections | Server-side sanitisation; canonical CSS compiler; sandbox renderer on a separate origin; moderation pipeline fail-closed |
| Notes | Public-by-default visibility choices and minors' defaults `[OWNER]` |

### 2.6 Social content: feed, blogs, bulletins, forum, groups

| Field | Detail |
|---|---|
| Data | Posts, comments, reactions, blog posts (sanitised HTML), bulletins, forum threads/posts, community membership, favourites, friend graph, blocks, reports |
| Stored | Postgres |
| Retention | **Unset**; reading-completion aggregates only in coarse buckets (`BLOG-READING-SIGNALS-RETENTION`, Proposed) |
| Protections | Block filtering; minor discovery protections; moderation holds |

### 2.7 Private messaging

| Field | Detail |
|---|---|
| Data | Direct/group message bodies (encrypted at rest with versioned key ring), participants, read state, search blind-index HMACs |
| Purpose | Messaging |
| Stored | Postgres; Redis for realtime fan-out (no bodies expected — verify) |
| Retention | Provisional operational caps in `app.messaging_config` (`MSG-LIMITS-AND-RETENTION`, Proposed); final retention **Unset** |
| Protections | AES-256-GCM message encryption; hosted KMS required (`MSG_KMS_PROVIDER`, fails closed); Socket.IO origin + ticket + revocation checks |
| Notes | **Server-side encryption is not end-to-end**; platform can read messages. Privacy Policy must say so accurately. Scanning/reporting scope `[COUNSEL]` |

### 2.8 Moderation, safety and enforcement

| Field | Detail |
|---|---|
| Data | Moderation decisions, provider outcomes, reports, cases, evidence (including copies of reported content/media), evidence access history, enforcement actions, appeals, abuse signals, legal holds |
| Purpose | Safety, enforcement, legal preservation |
| Stored | Postgres; evidence media in a dedicated R2 bucket (proposed) |
| Retention | Proposed bounded defaults `1..90` days (default 30) for evidence/abuse signals; permanent retention by default prohibited; `legal_hold` preserved; **final windows Unset** (`SAFETY-EVIDENCE-RETENTION`, `ABUSE-SIGNAL-RETENTION`, `MEDIA-RETENTION-WINDOWS`). `RETENTION_PURGE_ENABLED` is hard-blocked outside `APP_ENV=local` |
| Protections | Case-based access grants; append-only evidence access history (DB-permission enforced, **not WORM**) |
| Processors | Moderation vendors (**Unset**) — content sent for scanning must be minimised; vendor retention/training terms **unknown** |
| Notes | CSAM/imminent-harm reporting SOP not written (`LEGAL-REPORT` Unset) |

### 2.9 Uploaded media

| Field | Detail |
|---|---|
| Data | Images (launch scope proposed), later audio/video; derivatives; EXIF is expected to be stripped by the media pipeline (**verify at activation**) |
| Stored | R2 buckets: quarantine → approved → public assets (proposed); object keys in Postgres |
| Retention | Rejected/quarantined media local default 30 days; **final windows Unset** |
| Protections | Quarantine with no public route; signed URLs; malware scan **fail-closed** (no scanner ⇒ no publication); audio/video publication refused (`503 MEDIA_AV_PIPELINE_UNCONFIGURED`) |

### 2.10 Notifications and transactional email

| Field | Detail |
|---|---|
| Data | In-platform notification records (safe summary only, no content bodies), outbox email records (recipient, template, payload sealed with AES-256-GCM `v2`), idempotency keys, delivery results |
| Purpose | Notifications; verification/recovery/security/enforcement/appeal emails |
| Stored | Postgres outbox; sent via Resend (proposed) |
| Retention | `NOTIF-CHANNELS-RETENTION` Proposed; final **Unset** |
| Protections | Sealed outbox payloads; recipient masked in logs; at-least-once with idempotency keys (not exactly-once) |
| Notes | Resend will see recipient, subject and body incl. one-time links. Disable open/click tracking decision pending (`RESEND_SETUP_RUNBOOK.md`) |

### 2.11 Launch invitations (Phase 13)

| Field | Detail |
|---|---|
| Data | `launch_invites`: SHA-256 token hash (never raw token), optional normalised target email, label, max/used counts, expiry, revocation, creator/revoker user ids, notes; `launch_invite_redemptions` (redemption records linking invite to redeeming user) |
| Purpose | Invite-only controlled launch without enabling public registration |
| Stored | Postgres (migration `0027`, local/CI only until the owner applies hosted migration) |
| Retention | **Unset** |
| Protections | Token stored hashed, single/limited use, expiry, revocation, caps; invite never bypasses age/email/ToS/anti-bot |
| Notes | Raw invite tokens appear in invite links the owner distributes (treat as secrets; avoid sharing in public channels) |

### 2.12 Consent and legal acceptance

| Field | Detail |
|---|---|
| Data | `legal_policies` (versions), `legal_consent_records` (user, policy version, timestamp, context) |
| Stored | Postgres; currently **no approved policy text exists** |
| Retention | **Unset**; consent evidence normally outlives the account `[COUNSEL]` |

### 2.13 Progression, achievements, leaderboards

| Field | Detail |
|---|---|
| Data | Append-only XP ledger, levels/ranks, achievements, leaderboard snapshots (opt-in adult-only boards), fraud signals |
| Retention | Ledger append-only by design; interaction with erasure `[COUNSEL]`; **Unset** |
| Notes | Leaderboard privacy/opt-in controls exist; minors excluded from adult boards |

### 2.14 Payments, supporters and Discord (**disabled**)

| Field | Detail |
|---|---|
| Data (when active) | Invoices, payment provider references, ledger entries, entitlements, tax/legal records, watch-only wallet descriptors (encrypted), observed chain transactions, Discord OAuth tokens (encrypted), supporter recognition preferences |
| Status | **Disabled and externally unverified**; no real addresses or keys; `FINANCE-PRODUCTION-ACTIVATION-GATE` **Unset** |
| Protections | Receive-only crypto custody guard; encrypted descriptors/tokens; adult/verified-email eligibility fail-closed |
| Notes | Card data is never stored by the platform design (provider-hosted); verify at activation. Tax-record retention is statutory `[COUNSEL]` |

### 2.15 Operational logs, audit, monitoring, analytics

| Field | Detail |
|---|---|
| Data | Structured redacted application logs; `audit_logs`; Phase 12 admin ops events; business analytics aggregates (cohort suppression `n<5`); Sentry error events and Better Stack heartbeats (when enabled) |
| Retention | `ANALYTICS-RETENTION-AND-EXPORT` Unset; log retention **Unset** |
| Protections | Redaction (`redactLogValue`); audit tables append-only for runtime roles; session replay **off**; PII scrubbing required before any vendor activation |
| Notes | Logs/audit are **not tamper-proof or WORM** (SA-005); do not describe as immutable |

### 2.16 Backups

| Field | Detail |
|---|---|
| Data | Full copies of everything in §2.1–2.15 |
| Stored | Provider PITR and/or encrypted logical dumps to a separate account/bucket |
| Retention | Proposed 14 daily / 8 weekly / 6 monthly (`BACKUP-RETENTION`, Proposed); **not activated** |
| Protections | Backup key distinct from DB credentials (required, not yet provisioned) |
| Notes | **Erasure requests vs. backup retention** is a counsel/owner question; restored backups must re-apply deletions |

## 3. Cross-cutting questions for counsel

1. Lawful basis per category; controller/processor roles for each vendor; DPAs and sub-processor lists.
2. Cross-border transfer mechanisms (Vercel, Fly.io, Supabase region, Cloudflare, Resend, Sentry, Better Stack, any age/moderation vendor).
3. DPIA necessity (children/age data, automated moderation, private-message scanning).
4. Statutory retention minimums (tax, safety reporting) vs. minimisation.
5. Erasure design: append-only ledgers, audit tables, backups, legal holds.
6. Whether biometric/ID processing by the age vendor changes notices or consent.

## 4. Known gaps in this inventory

| Gap | Note |
|---|---|
| No runtime data-flow trace | Static reading only |
| Subject-rights tooling (export/erase) completeness | Not assessed here; classify in `PHASE_13_REQUIREMENTS_TRACEABILITY.md` |
| Vendor payload minimisation | Not designed until vendors are chosen |
| Region/data-location | **Unknown** for every vendor |
| Staff access to personal data | Governed by RBAC/case grants; review not repeated here |

## 5. Classification

| Item | Classification |
|---|---|
| Inventory | **Draft, complete to the extent of static review** |
| Retention windows | **Unset** |
| Processor contracts/DPAs | **None** |
| Legal review | **Not started** |
