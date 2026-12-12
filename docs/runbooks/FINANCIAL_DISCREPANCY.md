# Runbook — Financial Discrepancy

**Status:** **DRAFT — not ratified, not rehearsed. Applies only after finance activation.** `FINANCE-PRODUCTION-ACTIVATION-GATE` is **Unset (hard stop)**; all six payment methods are disabled fail-closed (`503`) outside `local`/`test`, so there is currently **no real money** to reconcile. This runbook exists so the procedure is ready — and testable against synthetic local data — *before* activation (Phase 10 External Validation Milestone gate 9: "financial recovery and incident-response testing").  
Part of PRR #35 / #23. Severity default: **SEV1** (financial integrity).

## 0. Hard rules

1. **No force-success.** There is no admin path that marks an invoice paid without verified provider/chain evidence, and none may be created during an incident.
2. **The ledger is append-only and double-entry.** `retro_api_runtime` has no `UPDATE`/`DELETE` on ledger/audit tables. Corrections are **new compensating entries**, never edits.
3. **Separation of duties.** Requester ≠ approver for refunds and config revisions; no self-reconciliation, no self-grant; consequential actions require Step-Up MFA and `finance.*` permissions (zero default moderator access).
4. **No custody.** Crypto handling is watch-only (xpub/address); private keys/seed phrases must never be requested, accepted or pasted anywhere.
5. **Do not enable anything to "fix" a discrepancy** (no activation gate changes, no switching on providers in a hurry).
6. **Block, don't improvise:** use the `financeInvoicesDisabled` maintenance lock to stop new invoice creation while investigating.

## 1. Discrepancy types

| Type | Examples | First check |
|---|---|---|
| Provider ↔ ledger mismatch | Stripe/PayPal captured but no ledger credit; ledger credit with no provider record | Webhook event dedupe table; independent provider lookup |
| Crypto under/overpay or unallocated receipt | Amount below tolerance; funds to an address with no matching invoice | Exception state on the invoice; unallocated receipt preservation |
| Reorg / RBF / double-spend | Confirmed then regressed | Confirmation tier + reorg holds; regression flag |
| Ledger imbalance | `debit != credit` | Should be impossible (DB-enforced); treat as **corruption/tampering** → SEV1 + `DATABASE_OUTAGE.md`/`BACKUP_RESTORE.md` |
| Entitlement mismatch | Supporter/Pro granted without verified payment, or not granted after verified payment | Entitlement records vs ledger entries |
| Refund/dispute mismatch | Refund recorded without provider confirmation; chargeback not reflected | Refund workflow state; provider dispute data |
| Duplicate settlement | Same event/tx applied twice | Unique `(txHash, outputIndex)` / event-id constraints; idempotency keys |

## 2. Triage (first 30 minutes)

1. Declare SEV1; assign IC + **Finance Lead** (separate from the person who initiated the affected action) + scribe.
2. **Contain new exposure:** ensure maintenance flag `financeInvoicesDisabled` is set (it is the fail-closed default in staging/production; set it explicitly so the state is persisted and audited); if a provider is misbehaving, leave providers fail-closed — do not reconfigure live credentials during the incident without the IC and owner.
3. **Freeze evidence:** export (read-only, redacted) the relevant invoice(s), ledger entries, webhook events, chain observations, audit/security logs; record IDs, not secrets.
4. Identify scope: one invoice, one provider, one chain, or systemic? Time window? Users affected?

## 3. Investigate

1. **Invoice view** in Admin → Finance (read/ops only): state history, provider references, confirmations, exceptions.
2. **Independent verification** — re-query provider/chain through the independent lookup path (distinct `upstreamOperatorId` for high-value / risk-flagged flows); never trust browser redirects, screenshots or user claims alone.
3. **Ledger reconciliation:** confirm per-transaction balance, per-account totals, and idempotency/dedupe records; confirm no UPDATE/DELETE path was used.
4. **Entitlements:** compare granted entitlements with verified payments; revocation is **non-destructive** (user content preserved).
5. **Root cause categories:** provider outage/late webhook, adapter bug, rate/feed error, chain reorg, operator error, abuse/fraud, data corruption.

## 4. Resolve (compensating actions only)

| Situation | Action |
|---|---|
| Verified payment, missing ledger/entitlement | Re-run verification through the normal pipeline (idempotent); if impossible, compensating ledger entry approved by a **second** finance approver with Step-Up MFA |
| Ledger credit without verification | Compensating reversal entry (approved ≠ requester); revoke entitlement non-destructively; document |
| Overpayment / underpayment / unallocated crypto | Follow the exception workflow; refunds are manual, approved ≠ requester, with provider/chain evidence; never auto-spend |
| Fraud/abuse | Enforcement actions via the central engine; preserve evidence; legal hold if warranted |
| Imbalance / suspected tampering | Stop writes, preserve, restore per `BACKUP_RESTORE.md` on a new instance for comparison; involve legal; possibly SEV1 security incident |

All corrections are audited; keep a signed-off reconciliation summary (who, what, evidence IDs, outcome).

> **Tooling caveat:** this runbook describes the *required controls*. Admin tooling for compensating ledger entries and refund execution may be read/ops-only today (no force-success by design). Where tooling is absent, corrections must go through an owner-approved, reviewed and audited change — never a direct database edit. Confirm the actual capabilities of `/admin/finance` before relying on a step, and record gaps as follow-ups before activation.

## 5. Communications

- Affected users: factual, minimal, no speculation; legal/finance review before sending.
- Providers/processors: use official dispute/support channels only.
- Regulators/tax: **owner/legal** decide; this runbook does not state obligations.

## 6. Verification before reopening invoice creation

- [ ] Root cause identified and fixed (or mitigated with owner approval).
- [ ] Ledger balanced; entitlements consistent with verified payments for the affected window.
- [ ] Reconciliation summary approved by someone other than the investigator.
- [ ] **Owner approval** to clear the `financeInvoicesDisabled` lock. Outside local/test the lock **cannot** be cleared through the maintenance API — clearing requires a deliberate, owner-approved configuration/DB change documented in the incident record. Finance activation itself stays governed by `FINANCE-PRODUCTION-ACTIVATION-GATE`.

## 7. Drill (required before activation)

Using **synthetic local data only** (`APP_ENV=local|test`): create an invoice, settle via `local-simulate` (underpaid, confirm_step, reorg), then rehearse a compensating reversal with two distinct staff identities and confirm the audit trail. Live-provider drills belong to the External Validation Milestone and are **not** done.
