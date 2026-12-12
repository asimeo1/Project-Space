import {
  paymentInvoices,
  paymentProviderObservations,
  paymentSecuritySignals,
  paymentVerificationRecords,
} from "@retro-social/db";
import type { DbHandle, Tx } from "@retro-social/db/client";
import { VERIFICATION_ALGORITHM_VERSION, type VerificationOutcomeV2 } from "@retro-social/shared";
import { redactFinancialPayload } from "../payment-security-redaction.js";
import { BtcVerifierAdapter } from "./adapters/btc-verifier.adapter.js";
import { EthVerifierAdapter } from "./adapters/eth-verifier.adapter.js";
import { LtcVerifierAdapter } from "./adapters/ltc-verifier.adapter.js";
import { PayPalVerifierAdapter } from "./adapters/paypal-verifier.adapter.js";
import { SolVerifierAdapter } from "./adapters/sol-verifier.adapter.js";
import { StripeVerifierAdapter } from "./adapters/stripe-verifier.adapter.js";
import { ConfirmationFinalityEngine } from "./confirmation-finality.engine.js";
import { FinancialSecurityEngine } from "./financial-security.engine.js";
import { IndependentCrossCheckService } from "./independent-crosscheck.service.js";
import { PaymentAttributionEngine } from "./payment-attribution.engine.js";
import {
  mapV2OutcomeToLegacy,
  type AdapterVerificationInput,
  type NormalizedAdapterEvidence,
  type UnifiedVerificationPolicy,
  type UnifiedVerificationResult,
  type VerificationLayerResult,
} from "./verification.types.js";

const TERMINAL_UNPAYABLE_INVOICE_STATES = new Set([
  "cancelled",
  "fraud_invalidated",
  "refunded",
  "reversed",
]);

/**
 * Unified 14-Layer Payment Verification & Financial Assurance Engine (`p10-ver-engine-v2`).
 *
 * Strictly deterministic, non-AI, fail-closed, auditable:
 * - Dispatches provider/chain-specific evidence normalization to one of 6 specialized adapters
 *   (Stripe, PayPal, BTC, LTC, ETH, SOL).
 * - Executes all 14 sequential verification layers and records every layer's exact pass/fail
 *   decision, reason codes, and structured evidence.
 * - Produces one of 6 normalized outcomes:
 *   `verified`, `pending`, `rejected`, `ambiguous`, `temporarily_unavailable`, `manual_review_required`.
 * - Preserves observed legitimate receipts on unresolved outcomes (`pending`, `ambiguous`,
 *   `temporarily_unavailable`, `manual_review_required`, or underpaid) so funds are never lost.
 * - Never trusts browser return URLs, client amounts, or probabilistic/AI scoring.
 */
export class UnifiedPaymentVerificationEngine {
  private readonly stripeAdapter = new StripeVerifierAdapter();
  private readonly paypalAdapter = new PayPalVerifierAdapter();
  private readonly btcAdapter = new BtcVerifierAdapter();
  private readonly ltcAdapter = new LtcVerifierAdapter();
  private readonly ethAdapter = new EthVerifierAdapter();
  private readonly solAdapter = new SolVerifierAdapter();

  readonly confirmationEngine = new ConfirmationFinalityEngine();
  readonly crossCheckService = new IndependentCrossCheckService();
  readonly attributionEngine = new PaymentAttributionEngine();
  readonly securityEngine = new FinancialSecurityEngine();

  constructor(private readonly dbHandle?: DbHandle) {}

  normalizeAdapterInput(
    input: AdapterVerificationInput,
    expectedAppEnv: string,
  ): NormalizedAdapterEvidence {
    if (input.kind === "fiat") {
      return input.providerKey === "stripe"
        ? this.stripeAdapter.normalize(input, expectedAppEnv)
        : this.paypalAdapter.normalize(input, expectedAppEnv);
    }
    switch (input.assetCode) {
      case "BTC":
        return this.btcAdapter.normalize(input, expectedAppEnv);
      case "LTC":
        return this.ltcAdapter.normalize(input, expectedAppEnv);
      case "ETH":
        return this.ethAdapter.normalize(input, expectedAppEnv);
      case "SOL":
        return this.solAdapter.normalize(input, expectedAppEnv);
    }
  }

  /**
   * Pure deterministic execution of all 14 sequential verification layers.
   * Safe for unit tests, property-based testing, randomized ordering tests, and production transactions.
   */
  evaluate(
    invoice: typeof paymentInvoices.$inferSelect,
    adapterInput: AdapterVerificationInput,
    policy: UnifiedVerificationPolicy,
  ): UnifiedVerificationResult {
    const isLocalOrTest = policy.expectedAppEnv === "local" || policy.expectedAppEnv === "test";
    const evidence = this.normalizeAdapterInput(adapterInput, policy.expectedAppEnv);
    const layers: VerificationLayerResult[] = [];

    // ── L01: Invoice Existence, Lifecycle Eligibility & Ownership ──────────────────────
    const l01Reasons: string[] = [];
    if (policy.attributionContext?.invoiceNotFound) {
      l01Reasons.push("INVOICE_NOT_FOUND");
    }
    if (policy.attributionContext?.invoiceOwnerMatches === false) {
      l01Reasons.push("INVOICE_OWNER_MISMATCH");
    }
    if (TERMINAL_UNPAYABLE_INVOICE_STATES.has(invoice.paymentStatus)) {
      l01Reasons.push(`INVOICE_TERMINAL_UNPAYABLE_STATE:${invoice.paymentStatus}`);
    }
    layers.push({
      layer: "L01_invoice_existence_and_ownership",
      passed: l01Reasons.length === 0,
      outcomeImpact: l01Reasons.length === 0 ? null : "rejected",
      reasonCodes: l01Reasons,
      details: {
        invoiceId: invoice.id,
        invoiceStatus: invoice.paymentStatus,
      },
    });

    // ── L02: Environment Isolation ───────────────────────────────────────────────────
    const l02Reasons: string[] = [];
    if (!isLocalOrTest) {
      if (evidence.isSynthetic || invoice.isSynthetic) {
        l02Reasons.push("SYNTHETIC_EVIDENCE_REJECTED_IN_NON_LOCAL_ENV");
      }
      if (evidence.observedEnvironment !== invoice.environment) {
        l02Reasons.push(
          `ENVIRONMENT_MISMATCH:expected=${invoice.environment},got=${evidence.observedEnvironment}`,
        );
      }
    } else if (
      evidence.observedEnvironment === "production" &&
      invoice.environment !== "production"
    ) {
      l02Reasons.push("PRODUCTION_EVIDENCE_CONTAMINATING_TEST_INVOICE");
    }
    layers.push({
      layer: "L02_environment_isolation",
      passed: l02Reasons.length === 0,
      outcomeImpact: l02Reasons.length === 0 ? null : "rejected",
      reasonCodes: l02Reasons,
      details: {
        expectedAppEnv: policy.expectedAppEnv,
        invoiceEnv: invoice.environment,
        observedEnv: evidence.observedEnvironment,
        isSynthetic: evidence.isSynthetic,
      },
    });

    // ── L03: Payment Method & Provider Identity ──────────────────────────────────────
    const l03Reasons: string[] = [];
    if (evidence.adapterKey !== invoice.providerKey) {
      l03Reasons.push(
        `PROVIDER_METHOD_MISMATCH:expected=${invoice.providerKey},got=${evidence.adapterKey}`,
      );
    }
    layers.push({
      layer: "L03_payment_method_and_provider_identity",
      passed: l03Reasons.length === 0,
      outcomeImpact: l03Reasons.length === 0 ? null : "rejected",
      reasonCodes: l03Reasons,
      details: {
        expectedProvider: invoice.providerKey,
        adapterKey: evidence.adapterKey,
        adapterVersion: evidence.adapterVersion,
      },
    });

    // ── L04: Authenticity & Independent Provider/Chain Evidence ──────────────────────
    const l04Reasons = [...evidence.authenticityReasonCodes];
    let l04Impact: VerificationOutcomeV2 | null = null;
    if (!evidence.available) {
      l04Impact = "temporarily_unavailable";
    } else if (!evidence.authenticityPassed) {
      l04Impact = "rejected";
    }
    layers.push({
      layer: "L04_authenticity_and_independent_evidence",
      passed: evidence.available && evidence.authenticityPassed,
      outcomeImpact: l04Impact,
      reasonCodes: l04Reasons,
      details: {
        available: evidence.available,
        authenticityPassed: evidence.authenticityPassed,
        externalTxRefs: evidence.externalTxRefs,
      },
    });

    // ── L05: Network, ChainId & Asset Identity ───────────────────────────────────────
    const l05Reasons = [...evidence.networkAndAssetReasonCodes];
    const expectedAsset =
      evidence.kind === "fiat"
        ? invoice.fiatCurrency.toUpperCase()
        : (invoice.cryptoAsset ?? "").toUpperCase();
    const expectedNetwork =
      evidence.kind === "fiat"
        ? `${invoice.providerKey}_${invoice.environment}`
        : (invoice.paymentNetwork ?? "");

    if (evidence.observedAsset.toUpperCase() !== expectedAsset) {
      l05Reasons.push(
        `ASSET_OR_CURRENCY_MISMATCH:expected=${expectedAsset},got=${evidence.observedAsset}`,
      );
    }
    if (evidence.kind === "crypto" && evidence.observedNetwork !== expectedNetwork) {
      l05Reasons.push(
        `NETWORK_MISMATCH:expected=${expectedNetwork},got=${evidence.observedNetwork}`,
      );
    }
    layers.push({
      layer: "L05_network_and_asset_identity",
      passed: l05Reasons.length === 0,
      outcomeImpact: l05Reasons.length === 0 ? null : "rejected",
      reasonCodes: l05Reasons,
      details: {
        expectedAsset,
        observedAsset: evidence.observedAsset,
        expectedNetwork,
        observedNetwork: evidence.observedNetwork,
        observedChainId: evidence.observedChainId,
      },
    });

    // ── L06: Recipient & Frozen Destination Match ────────────────────────────────────
    const l06Reasons = [...evidence.recipientReasonCodes];
    const expectedRecipient =
      evidence.kind === "fiat"
        ? `configured_${invoice.providerKey}_merchant`
        : (invoice.receivingAddress ?? null);

    if (evidence.kind === "crypto") {
      if (!invoice.receivingAddress) {
        l06Reasons.push("INVOICE_MISSING_FROZEN_RECEIVING_ADDRESS");
      } else if (
        !evidence.observedRecipient ||
        evidence.observedRecipient.toLowerCase() !== invoice.receivingAddress.toLowerCase()
      ) {
        l06Reasons.push("CRYPTO_RECIPIENT_ADDRESS_MISMATCH");
      }
      if (
        invoice.cryptoAsset === "SOL" &&
        invoice.paymentReferenceToken &&
        evidence.observedReferenceKey !== invoice.paymentReferenceToken
      ) {
        l06Reasons.push("SOLANA_REFERENCE_KEY_MISMATCH");
      }
    } else if (!evidence.recipientValid) {
      if (!l06Reasons.length) l06Reasons.push("MERCHANT_RECIPIENT_MISMATCH");
    }
    layers.push({
      layer: "L06_recipient_and_destination_match",
      passed: l06Reasons.length === 0,
      outcomeImpact: l06Reasons.length === 0 ? null : "rejected",
      reasonCodes: l06Reasons,
      details: {
        expectedRecipient,
        observedRecipient: evidence.observedRecipient,
        expectedReferenceKey: invoice.paymentReferenceToken ?? null,
        observedReferenceKey: evidence.observedReferenceKey,
      },
    });

    // ── L07: Transfer Validity & Execution Status ────────────────────────────────────
    const l07Reasons = [...evidence.transferReasonCodes];
    let l07Impact: VerificationOutcomeV2 | null = null;
    if (!evidence.transferValid) {
      if (evidence.providerStatus === "pending" || l07Reasons.some((r) => r.includes("PENDING"))) {
        l07Impact = "pending";
      } else {
        l07Impact = "rejected";
      }
    }
    layers.push({
      layer: "L07_transfer_validity_and_execution_status",
      passed: evidence.transferValid,
      outcomeImpact: l07Impact,
      reasonCodes: l07Reasons,
      details: {
        executionSucceeded: evidence.executionSucceeded,
        providerStatus: evidence.providerStatus,
        allowInternalEthContractTransfers: policy.allowInternalEthContractTransfers,
      },
    });

    // ── L08: Exact Integer/BigInt Amount & Currency Math ─────────────────────────────
    const l08Reasons: string[] = [];
    let underpaid = false;
    let overpaid = false;
    let verifiedFiatMinor = 0;
    let verifiedCryptoAtomic: bigint | null = null;
    const expectedAmountStr =
      evidence.kind === "fiat"
        ? String(invoice.expectedFiatMinor)
        : (invoice.quotedCryptoAtomic ?? "0");
    const observedAmountStr =
      evidence.kind === "fiat"
        ? String(evidence.observedFiatMinor)
        : (evidence.observedCryptoAtomic ?? 0n).toString();

    if (evidence.kind === "fiat") {
      verifiedFiatMinor = evidence.observedFiatMinor;
      if (evidence.observedFiatMinor <= 0) {
        l08Reasons.push("NON_POSITIVE_FIAT_AMOUNT");
      } else if (evidence.observedFiatMinor < invoice.expectedFiatMinor) {
        underpaid = true;
        l08Reasons.push("FIAT_UNDERPAYMENT");
      } else if (evidence.observedFiatMinor > invoice.expectedFiatMinor) {
        overpaid = true;
      }
    } else {
      const expectedAtomic = BigInt(invoice.quotedCryptoAtomic ?? "0");
      const observedAtomic = evidence.observedCryptoAtomic ?? 0n;
      verifiedCryptoAtomic = observedAtomic;
      verifiedFiatMinor = invoice.expectedFiatMinor;
      if (expectedAtomic <= 0n) {
        l08Reasons.push("INVOICE_MISSING_EXPECTED_CRYPTO_ATOMIC");
      } else if (observedAtomic <= 0n) {
        l08Reasons.push("NON_POSITIVE_CRYPTO_AMOUNT");
      } else if (observedAtomic < expectedAtomic) {
        underpaid = true;
        l08Reasons.push("CRYPTO_UNDERPAYMENT");
      } else if (observedAtomic > expectedAtomic) {
        overpaid = true;
      }
    }
    layers.push({
      layer: "L08_exact_amount_and_currency_math",
      passed: l08Reasons.length === 0,
      outcomeImpact: l08Reasons.length === 0 ? null : "rejected",
      reasonCodes: l08Reasons,
      details: {
        expectedAmount: expectedAmountStr,
        observedAmount: observedAmountStr,
        underpaid,
        overpaid,
      },
    });

    // ── L09: Confirmation & Finality Depth ───────────────────────────────────────────
    const confirmationEvidence = this.confirmationEngine.evaluate(
      evidence,
      invoice.expectedFiatMinor,
      policy.requiredConfirmationsOverride,
    );
    const l09Passed =
      confirmationEvidence.settled &&
      !confirmationEvidence.reorgOrReplacementDetected &&
      !confirmationEvidence.regressionDetected;
    layers.push({
      layer: "L09_confirmation_and_finality_depth",
      passed: l09Passed,
      outcomeImpact: l09Passed ? null : confirmationEvidence.outcomeImpact,
      reasonCodes: confirmationEvidence.reasonCodes,
      details: confirmationEvidence.evidence,
    });

    // ── L10: Reorg, Replacement (RBF) & Double-Spend Check ───────────────────────────
    const l10Reasons: string[] = [];
    if (evidence.isReorged) l10Reasons.push("BLOCKCHAIN_REORG_DETECTED");
    if (evidence.replacedByTxHash) l10Reasons.push("TX_REPLACED_BY_RBF");
    if (evidence.doubleSpendConflict) l10Reasons.push("DOUBLE_SPEND_CONFLICT");
    if (confirmationEvidence.regressionDetected) {
      l10Reasons.push("CONFIRMATION_REGRESSION_DETECTED");
    }
    layers.push({
      layer: "L10_reorg_replacement_and_double_spend_check",
      passed: l10Reasons.length === 0,
      outcomeImpact: l10Reasons.length === 0 ? null : "manual_review_required",
      reasonCodes: l10Reasons,
      details: {
        isReorged: evidence.isReorged,
        replacedByTxHash: evidence.replacedByTxHash,
        doubleSpendConflict: evidence.doubleSpendConflict,
        regressionDetected: confirmationEvidence.regressionDetected,
      },
    });

    // ── L11: Quote Expiry & Pricing Validity ─────────────────────────────────────────
    const l11Reasons: string[] = [];
    if (evidence.kind === "crypto" && evidence.quoteExpiredBeforeFirstDetection) {
      l11Reasons.push("CRYPTO_QUOTE_EXPIRED_BEFORE_FIRST_DETECTION");
    }
    layers.push({
      layer: "L11_quote_expiry_and_pricing_validity",
      passed: l11Reasons.length === 0,
      outcomeImpact: l11Reasons.length === 0 ? null : "manual_review_required",
      reasonCodes: l11Reasons,
      details: {
        quoteExpiredBeforeFirstDetection: evidence.quoteExpiredBeforeFirstDetection,
        quoteExpiresAt: invoice.expiresAt?.toISOString() ?? null,
      },
    });

    // ── L12: Payment Attribution & Single Allocation Guarantee ───────────────────────
    const attrInput = policy.attributionContext ?? {
      alreadyAllocatedToOtherInvoice: false,
      crossUserClaimDetected: false,
      duplicateTxClaimDetected: false,
      addressReuseDetected: false,
      recipientExactMatch: l06Reasons.length === 0,
      invoiceNotFound: false,
      invoiceOwnerMatches: true,
    };
    const attributionResult = this.attributionEngine.evaluatePure(attrInput);
    layers.push({
      layer: "L12_payment_attribution_and_single_allocation",
      passed: attributionResult.passed,
      outcomeImpact: attributionResult.outcomeImpact,
      reasonCodes: attributionResult.reasonCodes,
      details: attributionResult.details,
    });

    // ── L13: Independent Multi-Source Cross-Check (Distinct Upstream Operators) ──────
    const riskFlagged = Boolean(
      policy.securityContext?.webhookReplayDetected ||
      policy.securityContext?.invoiceTamperingDetected ||
      policy.securityContext?.destinationSubstitutionDetected ||
      policy.securityContext?.accountCompromiseIndicator ||
      policy.securityContext?.destinationConfigRecentlyChanged,
    );
    const crossCheck = this.crossCheckService.evaluate({
      observations: evidence.sourceObservations,
      invoiceValueMinor: invoice.expectedFiatMinor,
      crossCheckThresholdMinor: policy.crossCheckThresholdMinor,
      riskFlagged,
      isLocalOrTest,
    });
    layers.push({
      layer: "L13_independent_source_crosscheck",
      passed: crossCheck.passed,
      outcomeImpact: crossCheck.outcomeImpact,
      reasonCodes: crossCheck.reasonCodes,
      details: {
        required: crossCheck.required,
        distinctOperatorCount: crossCheck.distinctOperatorCount,
        operatorIds: crossCheck.operatorIds,
        disagreementDetected: crossCheck.disagreementDetected,
        disagreementDetails: crossCheck.disagreementDetails,
      },
    });

    // ── L14: Deterministic Financial Security Evaluation (11 Signal Families) ────────
    const secCtx = policy.securityContext;
    const security = this.securityEngine.evaluate({
      recentAttemptsCount: secCtx?.recentAttemptsCount ?? 0,
      recentInvalidEvidenceCount: secCtx?.recentInvalidEvidenceCount ?? 0,
      recentRefundCount: secCtx?.recentRefundCount ?? 0,
      webhookReplayDetected: secCtx?.webhookReplayDetected ?? false,
      duplicateAllocationConflict: attributionResult.duplicateAllocationDetected,
      invoiceTamperingDetected: secCtx?.invoiceTamperingDetected ?? false,
      destinationSubstitutionDetected:
        secCtx?.destinationSubstitutionDetected ?? l06Reasons.some((r) => r.includes("MISMATCH")),
      accountCompromiseIndicator: secCtx?.accountCompromiseIndicator ?? false,
      adminMisuseIndicator: secCtx?.adminMisuseIndicator ?? false,
      destinationConfigRecentlyChanged: secCtx?.destinationConfigRecentlyChanged ?? false,
      invoiceValueMinor: secCtx?.invoiceValueMinor ?? invoice.expectedFiatMinor,
      highValueReviewThresholdMinor: policy.highValueReviewThresholdMinor,
      isLocalOrTest,
    });
    layers.push({
      layer: "L14_deterministic_financial_security_evaluation",
      passed: !security.blocksSettlement,
      outcomeImpact: security.outcomeImpact,
      reasonCodes: security.reasonCodes,
      details: {
        outcome: security.outcome,
        totalScore: security.totalScore,
        signalFamilies: security.signals.map((s) => s.family),
      },
    });

    // ── Final Fail-Closed Verdict Resolution Across All 14 Layers ────────────────────
    // Priority order ensures safety & availability semantics never silently credit:
    // 1. `temporarily_unavailable` if external authoritative source is offline (L04 / L13)
    // 2. Hard `rejected` on invalid invoice, env contamination, wrong method/asset/network/recipient,
    //    duplicate allocation, failed execution, or underpayment
    // 3. `ambiguous` on material independent source disagreement
    // 4. `manual_review_required` on reorg/RBF/double-spend/regression, stale quote, missing 2nd operator,
    //    address reuse conflict, or high/critical security signal
    // 5. `pending` on insufficient confirmations / non-finalized commitment / pending capture
    // 6. `verified` ONLY when all 14 layers pass!
    const allReasons = new Set<string>();
    for (const l of layers) {
      for (const rc of l.reasonCodes) allReasons.add(rc);
    }

    const impacts = layers
      .map((l) => l.outcomeImpact)
      .filter((x): x is VerificationOutcomeV2 => x !== null);

    let outcomeV2: VerificationOutcomeV2 = "verified";
    if (impacts.includes("temporarily_unavailable")) {
      outcomeV2 = "temporarily_unavailable";
    } else if (impacts.includes("rejected")) {
      outcomeV2 = "rejected";
    } else if (impacts.includes("ambiguous")) {
      outcomeV2 = "ambiguous";
    } else if (impacts.includes("manual_review_required")) {
      outcomeV2 = "manual_review_required";
    } else if (impacts.includes("pending")) {
      outcomeV2 = "pending";
    }

    if (outcomeV2 === "verified" && overpaid) {
      allReasons.add(
        evidence.kind === "fiat" ? "FIAT_OVERPAYMENT_RECORDED" : "CRYPTO_OVERPAYMENT_RECORDED",
      );
    }

    const verified = outcomeV2 === "verified";
    const preserveObservedReceipt =
      !verified &&
      (outcomeV2 === "pending" ||
        outcomeV2 === "ambiguous" ||
        outcomeV2 === "temporarily_unavailable" ||
        outcomeV2 === "manual_review_required" ||
        underpaid);

    const legacyOutcome = mapV2OutcomeToLegacy(outcomeV2, {
      overpaid,
      underpaid,
      wrongAssetOrNetwork: l05Reasons.length > 0,
      unconfirmed:
        !confirmationEvidence.settled && !confirmationEvidence.reorgOrReplacementDetected,
      duplicateAllocation: attributionResult.duplicateAllocationDetected,
    });

    return {
      verified,
      outcomeV2,
      legacyOutcome,
      algorithmVersion: VERIFICATION_ALGORITHM_VERSION,
      adapterKey: evidence.adapterKey,
      adapterVersion: evidence.adapterVersion,
      reasonCodes: Array.from(allReasons),
      layers,
      verifiedFiatMinor: verified || underpaid ? verifiedFiatMinor : 0,
      verifiedCryptoAtomic,
      overpaid,
      underpaid,
      preserveObservedReceipt,
      expectedRecipient,
      observedRecipient: evidence.observedRecipient,
      expectedAmount: expectedAmountStr,
      observedAmount: observedAmountStr,
      expectedAsset,
      observedAsset: evidence.observedAsset,
      expectedNetwork,
      observedNetwork: evidence.observedNetwork,
      confirmationEvidence,
      crossCheck,
      security,
      evidenceRefs: evidence.externalTxRefs,
      sourceObservations: evidence.sourceObservations,
    };
  }

  /**
   * Append-only persistence of the full 14-layer verification record, independent provider
   * observations, and any deterministic financial security signals inside the caller's transaction.
   */
  async persistDecisionTx(
    tx: Tx,
    params: {
      invoiceId: string;
      userId: string;
      environment: string;
      result: UnifiedVerificationResult;
      verifiedByActorType?: string;
      verifiedByUserId?: string | null;
    },
  ): Promise<string> {
    const { result } = params;

    // 1. Append independent multi-source observations (INSERT-only audit table)
    for (const obs of result.sourceObservations) {
      const evidenceHash = this.crossCheckService.computeEvidenceHash(obs);
      await tx.insert(paymentProviderObservations).values({
        invoiceId: params.invoiceId,
        adapterKey: result.adapterKey,
        adapterVersion: result.adapterVersion,
        sourceProviderKey: obs.sourceProviderKey,
        upstreamOperatorId: obs.upstreamOperatorId,
        environment: obs.environment,
        isSynthetic: obs.isSynthetic,
        externalTxRef: obs.externalTxRef,
        observedStatus: obs.observedStatus,
        observedRecipient: obs.observedRecipient,
        observedAmount: obs.observedAmount,
        observedAsset: obs.observedAsset,
        observedNetwork: obs.observedNetwork,
        confirmations: obs.confirmations,
        blockOrSlotRef:
          obs.blockHash ??
          (obs.slotNumber !== undefined && obs.slotNumber !== null ? String(obs.slotNumber) : null),
        disagreementDetected: result.crossCheck.disagreementDetected,
        evidenceHashSha256: evidenceHash,
        normalizedEvidenceJson: redactFinancialPayload({
          executionSucceeded: obs.executionSucceeded,
          transferKind: obs.transferKind,
          isReorged: obs.isReorged,
          doubleSpendConflict: obs.doubleSpendConflict,
          replacedByTxHash: obs.replacedByTxHash ?? null,
          commitmentLevel: obs.commitmentLevel ?? null,
          chainId: obs.chainId ?? null,
        }) as Record<string, unknown>,
      });
    }

    // 2. Append structured 14-layer verification record (INSERT-only audit table)
    const [inserted] = await tx
      .insert(paymentVerificationRecords)
      .values({
        invoiceId: params.invoiceId,
        outcome: result.legacyOutcome,
        verificationOutcomeV2: result.outcomeV2,
        reasonCodesJson: result.reasonCodes,
        evidenceSnapshotJson: redactFinancialPayload({
          algorithmVersion: result.algorithmVersion,
          adapterKey: result.adapterKey,
          adapterVersion: result.adapterVersion,
          preserveObservedReceipt: result.preserveObservedReceipt,
          crossCheck: result.crossCheck,
        }) as Record<string, unknown>,
        policyVersion: "p10-ver-v2",
        algorithmVersion: result.algorithmVersion,
        adapterKey: result.adapterKey,
        adapterVersion: result.adapterVersion,
        expectedRecipient: result.expectedRecipient,
        observedRecipient: result.observedRecipient,
        expectedAmount: result.expectedAmount,
        observedAmount: result.observedAmount,
        expectedAsset: result.expectedAsset,
        observedAsset: result.observedAsset,
        expectedNetwork: result.expectedNetwork,
        observedNetwork: result.observedNetwork,
        confirmationEvidenceJson: result.confirmationEvidence.evidence,
        layerResultsJson: result.layers.map((l) => ({
          layer: l.layer,
          passed: l.passed,
          outcomeImpact: l.outcomeImpact,
          reasonCodes: l.reasonCodes,
          details: l.details,
        })),
        securityEvalJson: {
          outcome: result.security.outcome,
          totalScore: result.security.totalScore,
          blocksSettlement: result.security.blocksSettlement,
          signals: result.security.signals,
        },
        evidenceRefsJson: result.evidenceRefs,
        verifiedFiatMinor: result.verifiedFiatMinor,
        verifiedCryptoAtomic:
          result.verifiedCryptoAtomic !== null ? result.verifiedCryptoAtomic.toString() : null,
        providerTxRef: result.evidenceRefs[0] ?? null,
        verifiedByActorType: params.verifiedByActorType ?? "verification_engine_v2",
        verifiedByUserId: params.verifiedByUserId ?? null,
      })
      .returning({ id: paymentVerificationRecords.id });

    // 3. Emit any deterministic financial security signals triggered during evaluation
    for (const sig of result.security.signals) {
      await tx.insert(paymentSecuritySignals).values({
        invoiceId: params.invoiceId,
        userId: params.userId,
        signalType: sig.family,
        severity: sig.severity,
        outcome: result.security.outcome,
        reasonCodesJson: [sig.reasonCode],
        evidenceJson: redactFinancialPayload({
          ...sig.details,
          riskScore: sig.score,
          algorithmVersion: result.algorithmVersion,
          adapterKey: result.adapterKey,
        }) as Record<string, unknown>,
        status: result.security.outcome === "allow" ? "cleared" : "open",
      });
    }

    return inserted!.id;
  }
}
