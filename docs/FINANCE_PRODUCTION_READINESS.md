# Finance Production Readiness

**Status: implementation-complete locally; NOT production-activated. `FINANCE-PRODUCTION-ACTIVATION-GATE` = Unset (Hard Stop).
Phase 12 does not activate finance and cannot activate it.** All six payment methods are disabled fail-closed (`503`) outside
`local`/`test`. Related decisions in `docs/DECISION_REGISTER.md`: `FINANCE-PRODUCTION-ACTIVATION-GATE` (Unset),
`PHASE-10-EXTERNAL-VALIDATION-MILESTONE` (Proposed), `PHASE-10-IMPLEMENTATION-ACCEPTANCE` (Accepted — implementation only),
`FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX` (Unset), `FINANCE-REFUND-AND-DISPUTE-POLICY` (Proposed),
`STRIPE-PRODUCTION-CONFIGURATION`, `PAYPAL-PRODUCTION-CONFIGURATION`, `CRYPTO-BLOCKCHAIN-WATCHERS`,
`CRYPTO-EXCHANGE-RATE-PROVIDERS`, `DISCORD-PRODUCTION-CONFIGURATION`. Register item: PRR #35
(`docs/PRODUCTION_READINESS_REGISTER.md`, Per-Method Acceptance Matrix).

Phase 10 *implementation* acceptance and passing CI/synthetic tests are **not** production readiness and do **not** satisfy
the activation gate.

## 1. The gate

| Property | Value |
|---|---|
| Decision | `FINANCE-PRODUCTION-ACTIVATION-GATE` |
| Status | **Unset (Hard Stop)** |
| Meaning | Zero live charges, live webhooks, mainnet watchers, exchange-rate feeds, or Discord bot sync until the owner completes the Phase 10 External Validation Milestone **and** issues explicit written production activation approval |
| Who can change it | Owner only, by editing the Decision Register after evidence exists. No API, admin console, maintenance flag, or config revision can change it |

## 2. The six methods

| # | Method | Verifier | Local implementation | Production state |
|---|---|---|---|---|
| 1 | Stripe (hosted checkout, fiat) | `stripe-ver-v2` | Implemented | **Disabled (Fail-Closed `503`)** |
| 2 | PayPal (server-side capture, fiat) | `paypal-ver-v2` | Implemented | **Disabled (Fail-Closed `503`)** |
| 3 | Bitcoin (BTC, watch-only) | `btc-ver-v2` | Implemented | **Disabled (Fail-Closed `503`)** |
| 4 | Litecoin (LTC, watch-only) | `ltc-ver-v2` | Implemented | **Disabled (Fail-Closed `503`)** |
| 5 | Ethereum (ETH, native direct transfers only) | `eth-ver-v2` | Implemented | **Disabled (Fail-Closed `503`)** |
| 6 | Solana (SOL, SystemProgram + Solana Pay reference) | `sol-ver-v2` | Implemented | **Disabled (Fail-Closed `503`)** |

All six run through the 14-layer `UnifiedPaymentVerificationEngine` (`p10-ver-engine-v2`). Crypto custody is watch-only:
private keys/seeds are rejected; no hot wallets exist.

## 3. External validation matrix

`Verified` = executed and passing in local/CI with synthetic fixtures. `Unverified` = **never executed** against the real
external system. Production activation requires every `Unverified` cell below to be executed and recorded by the owner.

| Method | Local unit / property / invariant / fault tests | External sandbox / testnet E2E | Live credentials, mainnet nodes & rate oracles | Independent cross-check operators | Production activation |
|---|---|---|---|---|---|
| Stripe | Verified | **Unverified** (no Stripe test-mode API call executed) | **Unverified / Unset** | n/a | **Disabled** |
| PayPal | Verified | **Unverified** (no PayPal Sandbox API call executed) | **Unverified / Unset** | n/a | **Disabled** |
| Bitcoin | Verified | **Unverified** (no Testnet3/4 broadcast executed) | **Unverified / Unset** | **Unverified** | **Disabled** |
| Litecoin | Verified | **Unverified** (no Litecoin testnet broadcast executed) | **Unverified / Unset** | **Unverified** | **Disabled** |
| Ethereum | Verified | **Unverified** (no Sepolia broadcast executed) | **Unverified / Unset** | **Unverified** | **Disabled** |
| Solana | Verified | **Unverified** (no Devnet broadcast executed) | **Unverified / Unset** | **Unverified** | **Disabled** |

Milestone checklist (`PHASE-10-EXTERNAL-VALIDATION-MILESTONE`, all currently **not done**):

1. Independent security & source-code review — **Unverified**
2. Stripe sandbox — **Unverified**
3. PayPal sandbox — **Unverified**
4. Bitcoin & Litecoin testnet — **Unverified**
5. Ethereum Sepolia — **Unverified**
6. Solana Devnet — **Unverified**
7. Independent blockchain provider cross-checks (distinct `upstreamOperatorId`) — **Unverified**
8. Real Discord supporter-role sync — **Unverified**
9. Financial recovery & incident-response testing — **Unverified**
10. Explicit owner production activation approval — **Not issued**

## 4. Enforcement in code (fail-closed layers)

1. **Production gate** (`PaymentOrchestratorService.createInvoice`): outside `local`/`test`, an invoice requires
   `product.approvedForProduction` **and** `provider.approvedForProduction`; otherwise `503 PAYMENT_PRODUCTION_GATE_UNAPPROVED`.
   Provider rows must also be `isEnabled` and not `isMaintenance` (`503 PAYMENT_PROVIDER_UNAVAILABLE`).
2. **Adapter gates**: Stripe/PayPal production checkout, capture and refunds return disabled-fail-closed errors; crypto
   quotes return `503 CRYPTO_QUOTE_UNAVAILABLE` outside local/test; Discord OAuth is disabled outside local/test.
3. **Synthetic simulation** is rejected outside local/test.
4. **Phase 12 maintenance lock**: `financeInvoicesDisabled` defaults to `true` (fail-closed). The maintenance API can only
   **set** it in staging/production; clearing it returns `403 MAINTENANCE_ENABLE_FORBIDDEN` and is audited. Clearing it in
   local/test enables nothing by itself, because layers 1–3 are independent.
5. **Config-revision blocklist** (Phase 11 `PlatformConfigService`): keys or nested payload keys/values that could enable
   live payments, bypass the activation gate, or open public registration are rejected `403 CONFIG_KEY_BLOCKED`.
6. **Append-only ledger** and immutability triggers (destination address immutability, `INSERT`-only runtime grants).
7. **Staff RBAC**: 16 granular `finance.*` permissions; step-up MFA for consequential actions; zero moderator access.

## 5. Phase 12 does not activate finance

- The Phase 12 consoles (`/admin/logs`, `/admin/infrastructure`, `/admin/readiness`) are read-only except the restrictive
  maintenance flags. They contain no path that sets `approved_for_production`, enables a provider, loads credentials, or
  changes the Decision Register.
- Readiness item #35 is statically `fail_closed` and its evidence states "This console cannot activate finance".
  `summary.productionReady`, `stagingReady` and `publicRegistrationReady` are constant `false`.
- `apps/api/src/admin/phase12/phase12-security.regression.test.ts` pins: maintenance cannot enable finance/registration,
  smuggled enabling keys are rejected, readiness never reports ready, and the config blocklist still holds.
- No live credentials, wallets, exchange-rate feeds, or webhooks were added or configured in Phase 12.

## 6. Open items before activation (owner-gated, none started)

| Area | Requirement |
|---|---|
| Keys & secrets | Production KMS/HSM for descriptor and OAuth token encryption (`FINANCE-KEY-MANAGEMENT-AND-SECRET-BOX`); webhook-secret rotation |
| Providers | Stripe/PayPal production accounts, webhook endpoints and DPA; blockchain node/indexer operators ≥2 distinct per method; exchange-rate oracle |
| Legal | Refund/dispute policy, tax treatment, terms/privacy (`FINANCE-REFUND-AND-DISPUTE-POLICY`, `LEGAL-TOS`, `LEGAL-PRIVACY`) |
| Operations | Reconciliation runbooks, incident response for fund loss, on-call, alert delivery (no alert channel exists yet — PRR #24) |
| Environment | Separate production environment, backups/PITR and restore drill (PRR #2–#5), hosted Redis (#6) |
| Approval | Written owner activation approval recorded in the Decision Register, followed by a staged, capped, monitored rollout |

Until every row and every `Unverified` cell above is closed and recorded, finance stays disabled.
