# Resend Setup Runbook (Transactional Email)

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Draft, owner-executable, NOT executed.** `EMAIL-PROVIDER` is **Proposed → Resend** (supersedes Postmark as the *preferred candidate*); it is **not Accepted**. No Resend account, domain, API key, DNS record, or real send exists as a result of this document.
**Related:** PRR #8 · `docs/AUTHENTICATION_ARCHITECTURE.md` · `docs/SECRETS_INVENTORY.md` · `docs/runbooks/SECRET_EXPOSURE.md`

> ## Hard boundaries
>
> - **No DNS changes, no real sends, no purchases in Phase 13.** The adapter (if landed) must remain **inactive without secrets** and must be unreachable from local/CI paths.
> - Delivery guarantee stays **at-least-once with idempotency keys** (transactional outbox). It is **not** exactly-once and this document must never be read as promising it.
> - Everything stated about Resend's API, dashboard, DNS record shapes, webhooks, limits and pricing is **general knowledge, `Unverified` against current Resend documentation**. Pricing is **Unknown**. Verify each marked item in Resend's live docs before acting.
> - `BRAND-DOMAIN` is **Unset**: there is no sending domain to verify yet.

---

## 1. Repository facts (Phase 13 tip — update this section if code changes)

| Fact | Source |
|---|---|
| `EmailDeliveryProvider` interface + `Unconfigured` / `InMemoryCapture` / `LocalMailpit` / **`ResendEmailDeliveryProvider`** | `apps/api/src/auth/providers/email.provider.ts` |
| Worker `ResendOutboxEmailTransport` + Mailpit/unconfigured transports | `apps/worker/src/outbox-dispatcher.ts` |
| Outbox payloads sealed with AES-256-GCM (`v2`); at-least-once with idempotency keys | `packages/db/src/outbox-email.ts` |
| Six templates: `email_verification`, `password_recovery`, `email_change_verification`, `security_notice`, `enforcement_notice`, `appeal_decision` | `outbox-email.ts` |
| Config `EMAIL_PROVIDER` includes **`resend`** (staging/prod require key + real From); inactive without secrets | `packages/config/src/server.ts` |
| **`verifyResendWebhookSignature`** (Svix-style) unit-tested | `email.provider.ts` + `email.provider.test.ts` |
| **HTTP webhook route for bounce/complaint** | **Not implemented** — do not claim production-complete webhook handling |
| Notification-admin email channel remains pinned to `outbox_local_mailpit_only` | `NOTIFICATION-ADMIN-CHANNELS` |

**Honesty:** Resend **send** adapter is production-compatible and locally tested against mocks. **Webhook ingestion / DLQ operator UI for Resend events** is incomplete until a mounted authenticated route exists and EA-04 is executed.

## 2. Preconditions (owner)

- [ ] `BRAND-DOMAIN` decided; a **dedicated sending subdomain** chosen (e.g. a `mail.` or `notify.` style subdomain of the product domain) so email reputation is isolated from the web root.
- [ ] Separate Resend **teams/projects or API keys per environment** (staging vs production). No shared keys.
- [ ] Sending identity approved (From address/display name) — copy needs owner approval; **do not** use a name implying a product brand until `BRAND-NAME` is decided.
- [ ] Legal basis/privacy notice covers transactional email processing and the processor (Resend) — counsel review (draft policies only in Phase 13).
- [ ] Owner confirms recipient-region/data-processing terms (DPA, sub-processors, data location) — **Unknown / unverified**.

## 3. Account and API key (owner) — *verify in Resend dashboard*

1. Create the account/team; enable MFA for every human member.
2. Add the sending **domain** (subdomain) in the dashboard.
3. Create **separate API keys** for staging and production, restricted to **sending access scoped to that domain** if the dashboard offers it (least privilege; **Unverified** exact scope names). Do not use a full-access key in the application.
4. Store the key only in the platform secret store for the **API and worker** processes (Fly.io secrets). **Never** in Vercel/web env, `NEXT_PUBLIC_*`, Git, tickets, or chat.
5. Record key id, creation date, owner, and rotation date in the secrets inventory (`SECRETS_INVENTORY.md`). Rotation SOP: create new key → deploy → revoke old → verify delivery.

## 4. DNS records (owner; **no DNS change is made by Phase 13**)

Resend will display the exact records to add when the domain is created. Typical categories (**Unverified**; copy values from the dashboard, never from this document):

| Purpose | Record type (typical) | Notes |
|---|---|---|
| **SPF** | `TXT` on the return-path/bounce subdomain (and/or sending domain) | Authorises Resend's sending infrastructure. Keep a single SPF record per name; do not exceed the 10-lookup limit |
| **DKIM** | `TXT` (or `CNAME`) selector record(s) | Cryptographic signing of outgoing mail |
| **MX** (bounce handling) | `MX` on a return-path subdomain | Only if the dashboard requires it |
| **DMARC** | `TXT` at `_dmarc.<domain>` | **Not auto-created.** Start with `p=none` and an aggregate (`rua`) mailbox; move to `quarantine` then `reject` only after reports show alignment. DMARC alignment requires SPF or DKIM to align with the From domain |
| **Tracking/click domain** | optional `CNAME` | **Disable open/click tracking** for security emails if offered (verification/recovery links should not be rewritten through a tracker) — decision for owner |

Validation: wait for the dashboard to show **Verified** for each record; test with a mailbox-testing service **after** activation approval, not before.

## 5. Application configuration (when the adapter exists)

| Variable | Process | Value | Secret? |
|---|---|---|---|
| `EMAIL_PROVIDER` | API, worker | `resend` (staging/production) | No |
| Resend API key (name defined by the adapter; e.g. `RESEND_API_KEY`) | API, worker | From secret store | **Yes** |
| `EMAIL_FROM_ADDRESS` | API, worker | Verified sending identity | No |
| Webhook signing secret (name defined by the adapter) | API | From Resend webhook settings | **Yes** |
| `OUTBOX_ENCRYPTION_KEYS`, `OUTBOX_ACTIVE_KEY_VERSION` | API, worker | Existing outbox key ring; **distinct** from `SESSION_SECRET` and `MFA_ENCRYPTION_KEYS` | **Yes** |

Config guard expectations: `local_mailpit` and `in_memory_test` rejected in staging/production (already true); `resend` in staging/production requires non-placeholder key shape and a valid From; missing key ⇒ `unconfigured` behaviour (fail closed, outbox retries, no silent drop).

## 6. Adapter behaviour requirements (acceptance criteria for WS-I)

| Requirement | Detail |
|---|---|
| Idempotency | Pass the outbox `idempotencyKey` to Resend using its idempotency-key mechanism (**verify header name and retention window in docs**); same key ⇒ no duplicate send; key stable across retries |
| Timeouts / retries | Bounded request timeout; retry only on network/5xx/429 with backoff; **no retry** on 4xx validation errors (move to failed/DLQ) |
| Outbox semantics | `pending → processing → published/failed → dead`; dead-letter surfaced in `/admin` and alerts; no silent discard |
| Redaction | Never log API key, full recipient, subject bodies containing tokens, or links with tokens; reuse `maskEmailAddress` and `phase12-log-redaction-v1` |
| Payload | Plain-text always; HTML optional and reviewed; links contain single-use tokens — treat the email body as sensitive |
| Headers | CRLF stripped from header-bound strings (as the existing SMTP transports do) |
| Rate limits | Respect provider limits (**Unknown**); queue, do not drop |
| Config | `resend` selectable only in staging/production shape; hard-blocked secrets in local |
| Tests | Contract tests against a local mock HTTP server: success, 4xx, 429, 5xx, timeout, malformed response, duplicate idempotency key; **no live calls** |

## 7. Webhooks: bounces and complaints (design; stub only in Phase 13)

- Resend webhooks are, to the best of our knowledge, signed (Svix-style `svix-id`, `svix-timestamp`, `svix-signature` headers) — **Unverified; confirm**. The endpoint must verify the signature and timestamp tolerance **before** parsing, be idempotent on event id, and return quickly.
- Events of interest: delivered, bounced (permanent vs transient), complained, delayed/failed. Map: **hard bounce / complaint ⇒ suppress the address for that purpose** (record on the account's email state; do not send marketing; keep security-critical sends governed by policy) and raise a security/abuse signal only through existing allow-listed event schemas.
- Do **not** auto-ban users on bounces; do not expose bounce details to other users.
- Until the owner activates Resend, the webhook handler (if landed) is a **verified-signature stub** with local fixtures only.

## 8. Template coverage audit (honest status)

| Category | Template today | Notes / gap |
|---|---|---|
| Email verification | `email_verification` ✔ | Single-use, hashed token; POST-confirm anti-scanner flow |
| Password recovery | `password_recovery` ✔ | Generic request response; all-session revoke |
| Email change | `email_change_verification` ✔ | Plus old-address alert via `security_notice` |
| Security notice | `security_notice` ✔ | New-device/password change/MFA events as implemented |
| Enforcement notice | `enforcement_notice` ✔ | Content requires legal/policy review |
| Appeal decision | `appeal_decision` ✔ | Content requires legal/policy review |
| Account deletion / data export confirmation | **Missing** | Depends on privacy policy decisions |
| Payment receipts / refund / dispute notices | **Missing** | Finance is not activated; add only with `FINANCE-PRODUCTION-ACTIVATION-GATE` work |
| Invite emails | **Missing / TBD** | Invite-only registration (WS-P) — decide whether invites are emailed or shared out-of-band |
| Age-assurance outcome notices | **Missing / TBD** | Only if the owner approves emailing results |
| Moderation notices beyond enforcement/appeal | **Missing / TBD** | Avoid revealing reporter identity |
| Localisation (EN/BG/JA) | **Not implemented** | Templates are single-language text |

## 9. Activation procedure (owner, **only after** activation approval — not part of Phase 13)

1. Complete §2–§4 in **staging**; wait for domain **Verified**.
2. Set staging secrets; deploy API/worker with `EMAIL_PROVIDER=resend`.
3. Send a test verification email to an owner-controlled mailbox; check headers: SPF/DKIM pass, DMARC alignment, correct From, no tracking rewrite.
4. Exercise bounce/complaint paths with the provider's test addresses (**verify what Resend offers**).
5. Verify DLQ alert path and idempotency (kill worker mid-send; confirm no duplicate email or a single, explainable duplicate under at-least-once).
6. Record evidence in `PRODUCTION_ACTIVATION_MATRIX.md`. Production repeats with production keys/domain after separate approval.

## 10. Rollback and incident handling

| Event | Action |
|---|---|
| Key exposed | `runbooks/SECRET_EXPOSURE.md`: revoke key in Resend, issue new, redeploy, review sent log |
| Provider outage | Outbox retries; do not fall back to an unverified secondary silently; operator decision to switch provider via config (fail-closed default) |
| Deliverability drop / spam complaints | Pause non-essential templates; check DMARC reports; review recent enforcement/notice volume |
| Wrong recipient suspected | Stop dispatcher (maintenance/config), review outbox, notify per incident runbook |

## 11. Cost (all `Unknown`)

| Item | Estimate |
|---|---|
| Resend plan price / included volume | **Unknown** — not verified from live pricing |
| Dedicated IP / add-ons | **Unknown** |
| Volume model | Verification + recovery + security notices only; see `INFRASTRUCTURE_BUDGET.md` for scenario formula |

## 12. Classification

| Item | Classification |
|---|---|
| Outbox, sealing, idempotency keys, Mailpit local delivery | **Complete locally** |
| Resend adapter and contract tests | **Partial / per acceptance report** (mock-only) |
| Resend account/domain/DNS/send | **Not done — Blocked on owner, domain, activation approval** |
| Bounce/complaint processing | **Stub at most**; **Externally unverified** |
| PRR #8 | **Blocker remains** |
