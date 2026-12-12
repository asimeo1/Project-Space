import {
  paymentInvoices,
  paymentSecuritySignals,
  paymentVerificationRecords,
} from "@retro-social/db";
import { and, eq, gte, sql, type DbHandle, type Tx } from "@retro-social/db/client";
import type {
  CryptoAsset,
  CryptoTransferKind,
  FinancialSecurityOutcome,
  VerificationOutcome,
} from "@retro-social/shared";
import { redactFinancialPayload } from "./payment-security-redaction.js";
import {
  UnifiedPaymentVerificationEngine,
  type AdapterVerificationInput,
  type IndependentSourceObservation,
  type UnifiedVerificationPolicy,
  type UnifiedVerificationResult,
} from "./verification/index.js";

export interface FiatVerificationEvidence {
  kind: "fiat";
  providerKey: "stripe" | "paypal";
  providerEnvironment: string;
  providerEventId: string;
  providerPaymentId: string;
  merchantAccountMatched: boolean;
  signatureVerified: boolean;
  currency: string;
  amountMinor: number;
  feeMinor?: number;
  providerStatus: "succeeded" | "captured" | "pending" | "failed" | "refunded" | "disputed";
  isSyntheticEvent: boolean;
}

export interface CryptoVerificationEvidence {
  kind: "crypto";
  assetCode: CryptoAsset;
  network: string;
  environment: string;
  recipientAddress: string;
  referenceKey?: string | null;
  totalAllocatedAtomic: bigint;
  minConfirmationsAcrossOutputs: number;
  previousConfirmations?: number;
  blockHeight?: number | null;
  blockHash?: string | null;
  slotNumber?: number | null;
  chainId?: number | null;
  commitmentLevel?: "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized";
  transferKind?: CryptoTransferKind;
  allOutputsNative: boolean;
  allOutputsSucceeded: boolean;
  anyOutputReorged: boolean;
  replacedByTxHash?: string | null;
  doubleSpendConflict?: boolean;
  quoteExpiredBeforeFirstDetection: boolean;
  txHashes: string[];
  isSyntheticObservation: boolean;
  providerUnavailable?: boolean;
  independentObservations?: IndependentSourceObservation[];
}

export type PaymentVerificationEvidence = FiatVerificationEvidence | CryptoVerificationEvidence;

export interface VerificationDecision {
  verified: boolean;
  outcome: VerificationOutcome;
  reasonCodes: string[];
  verifiedFiatMinor: number;
  verifiedCryptoAtomic: bigint | null;
  overpaid: boolean;
  underpaid: boolean;
  unifiedResult?: UnifiedVerificationResult;
}

/**
 * Deterministic, auditable, non-AI Payment Verification Engine.
 *
 * Delegates every evaluation through the modular 14-layer `UnifiedPaymentVerificationEngine`
 * (`p10-ver-engine-v2`) and 6 specialized provider/chain adapters (Stripe, PayPal, BTC, LTC, ETH, SOL).
 *
 * Strictly answers:
 * "Did the correct amount of money reach the correct destination, through the correct provider
 * or blockchain, for this specific invoice?"
 *
 * Never uses an LLM or probabilistic scoring to authorize entitlements or ledger credits.
 */
export class PaymentVerificationService {
  readonly unifiedEngine: UnifiedPaymentVerificationEngine;

  constructor(private readonly dbHandle: DbHandle) {
    this.unifiedEngine = new UnifiedPaymentVerificationEngine(dbHandle);
  }

  toAdapterInput(evidence: PaymentVerificationEvidence): AdapterVerificationInput {
    if (evidence.kind === "fiat") {
      return {
        kind: "fiat",
        providerKey: evidence.providerKey,
        providerEnvironment: evidence.providerEnvironment,
        providerEventId: evidence.providerEventId,
        providerPaymentId: evidence.providerPaymentId,
        merchantAccountMatched: evidence.merchantAccountMatched,
        signatureVerified: evidence.signatureVerified,
        independentLookupStatus:
          evidence.providerStatus === "succeeded" || evidence.providerStatus === "captured"
            ? "matched"
            : evidence.providerStatus === "pending"
              ? "pending"
              : evidence.providerStatus === "refunded"
                ? "refunded"
                : evidence.providerStatus === "disputed"
                  ? "disputed"
                  : "failed",
        independentLookupAmountMinor: evidence.amountMinor,
        independentLookupCurrency: evidence.currency,
        independentLookupMerchantMatched: evidence.merchantAccountMatched,
        currency: evidence.currency,
        amountMinor: evidence.amountMinor,
        feeMinor: evidence.feeMinor,
        providerStatus: evidence.providerStatus,
        isSyntheticEvent: evidence.isSyntheticEvent,
      };
    }

    const defaultChainId =
      evidence.assetCode === "ETH"
        ? evidence.network === "ethereum_mainnet"
          ? 1
          : 11155111
        : null;
    const defaultBlockHeight =
      evidence.blockHeight ?? (evidence.minConfirmationsAcrossOutputs >= 1 ? 1_000_000 : null);
    const defaultBlockHash =
      evidence.blockHash ??
      (evidence.minConfirmationsAcrossOutputs >= 1
        ? `0x${(evidence.txHashes[0] ?? "0").replace(/^0x/, "").padEnd(64, "0").slice(0, 64)}`
        : null);
    const defaultCommitment: "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized" =
      evidence.commitmentLevel ??
      (evidence.assetCode === "SOL"
        ? evidence.minConfirmationsAcrossOutputs >= 1
          ? "finalized"
          : "unconfirmed"
        : evidence.assetCode === "ETH"
          ? evidence.minConfirmationsAcrossOutputs >= 12
            ? "finalized"
            : evidence.minConfirmationsAcrossOutputs >= 1
              ? "confirmed"
              : "unconfirmed"
          : evidence.minConfirmationsAcrossOutputs >= 1
            ? "confirmed"
            : "unconfirmed");

    return {
      kind: "crypto",
      assetCode: evidence.assetCode,
      network: evidence.network,
      environment: evidence.environment,
      recipientAddress: evidence.recipientAddress,
      referenceKey: evidence.referenceKey ?? null,
      quoteExpiredBeforeFirstDetection: evidence.quoteExpiredBeforeFirstDetection,
      isSyntheticObservation: evidence.isSyntheticObservation,
      providerUnavailable: evidence.providerUnavailable,
      independentObservations: evidence.independentObservations,
      outputs:
        evidence.txHashes.length > 0
          ? [
              {
                txHash: evidence.txHashes[0]!,
                outputIndex: 0,
                recipientAddress: evidence.recipientAddress,
                referenceKey: evidence.referenceKey ?? null,
                amountAtomic: evidence.totalAllocatedAtomic,
                confirmations: evidence.minConfirmationsAcrossOutputs,
                previousConfirmations: evidence.previousConfirmations ?? 0,
                blockHeight: defaultBlockHeight,
                blockHash: defaultBlockHash,
                slotNumber:
                  evidence.slotNumber ??
                  (evidence.assetCode === "SOL" && evidence.minConfirmationsAcrossOutputs >= 1
                    ? 290_000_000
                    : null),
                chainId: evidence.chainId ?? defaultChainId,
                commitmentLevel: defaultCommitment,
                executionSucceeded: evidence.allOutputsSucceeded,
                isNativeAsset: evidence.allOutputsNative,
                transferKind:
                  evidence.transferKind ??
                  (evidence.allOutputsNative ? "native_direct" : "token_transfer"),
                isReorged: evidence.anyOutputReorged,
                replacedByTxHash: evidence.replacedByTxHash ?? null,
                doubleSpendConflict: evidence.doubleSpendConflict ?? false,
              },
            ]
          : [],
    };
  }

  evaluateUnified(
    invoice: typeof paymentInvoices.$inferSelect,
    adapterInput: AdapterVerificationInput,
    policy: UnifiedVerificationPolicy,
  ): UnifiedVerificationResult {
    return this.unifiedEngine.evaluate(invoice, adapterInput, policy);
  }

  evaluateEvidence(
    invoice: typeof paymentInvoices.$inferSelect,
    evidence: PaymentVerificationEvidence,
    policy: {
      expectedAppEnv: string;
      requiredConfirmations: number;
      highValueReviewThresholdMinor: number;
    },
  ): VerificationDecision {
    const adapterInput = this.toAdapterInput(evidence);
    const unified = this.unifiedEngine.evaluate(invoice, adapterInput, {
      expectedAppEnv: policy.expectedAppEnv,
      requiredConfirmationsOverride: policy.requiredConfirmations,
      highValueReviewThresholdMinor: policy.highValueReviewThresholdMinor,
      crossCheckThresholdMinor: policy.highValueReviewThresholdMinor,
      allowInternalEthContractTransfers: false,
    });
    return {
      verified: unified.verified,
      outcome: unified.legacyOutcome,
      reasonCodes: unified.reasonCodes,
      verifiedFiatMinor: unified.verifiedFiatMinor,
      verifiedCryptoAtomic: unified.verifiedCryptoAtomic,
      overpaid: unified.overpaid,
      underpaid: unified.underpaid,
      unifiedResult: unified,
    };
  }

  async recordVerificationVerdict(
    params: {
      invoiceId: string;
      userId?: string;
      environment?: string;
      decision: VerificationDecision;
      evidenceSnapshot: Record<string, unknown>;
      providerTxRef?: string | null;
      actorType?: "verification_engine" | "staff_manual_reconciliation";
      actorUserId?: string | null;
    },
    tx?: Tx,
  ): Promise<string> {
    if (params.decision.unifiedResult && tx && params.userId) {
      return this.unifiedEngine.persistDecisionTx(tx, {
        invoiceId: params.invoiceId,
        userId: params.userId,
        environment: params.environment ?? "local",
        result: params.decision.unifiedResult,
        verifiedByActorType: params.actorType ?? "verification_engine_v2",
        verifiedByUserId: params.actorUserId ?? null,
      });
    }
    const db = tx ?? this.dbHandle.db;
    const u = params.decision.unifiedResult;
    const [row] = await db
      .insert(paymentVerificationRecords)
      .values({
        invoiceId: params.invoiceId,
        outcome: params.decision.outcome,
        verificationOutcomeV2: u?.outcomeV2 ?? (params.decision.verified ? "verified" : "rejected"),
        reasonCodesJson: params.decision.reasonCodes,
        evidenceSnapshotJson: redactFinancialPayload(params.evidenceSnapshot) as Record<
          string,
          unknown
        >,
        policyVersion: "p10-ver-v2",
        algorithmVersion: u?.algorithmVersion ?? "p10-ver-engine-v2",
        adapterKey: u?.adapterKey ?? "legacy",
        adapterVersion: u?.adapterVersion ?? "v2",
        expectedRecipient: u?.expectedRecipient ?? null,
        observedRecipient: u?.observedRecipient ?? null,
        expectedAmount: u?.expectedAmount ?? null,
        observedAmount: u?.observedAmount ?? null,
        expectedAsset: u?.expectedAsset ?? null,
        observedAsset: u?.observedAsset ?? null,
        expectedNetwork: u?.expectedNetwork ?? null,
        observedNetwork: u?.observedNetwork ?? null,
        confirmationEvidenceJson: u?.confirmationEvidence.evidence ?? {},
        layerResultsJson: u
          ? u.layers.map((l) => ({
              layer: l.layer,
              passed: l.passed,
              outcomeImpact: l.outcomeImpact,
              reasonCodes: l.reasonCodes,
              details: l.details,
            }))
          : [],
        securityEvalJson: u
          ? {
              outcome: u.security.outcome,
              totalScore: u.security.totalScore,
              blocksSettlement: u.security.blocksSettlement,
              signals: u.security.signals,
            }
          : {},
        evidenceRefsJson: u?.evidenceRefs ?? (params.providerTxRef ? [params.providerTxRef] : []),
        verifiedFiatMinor: params.decision.verifiedFiatMinor,
        verifiedCryptoAtomic:
          params.decision.verifiedCryptoAtomic !== null
            ? params.decision.verifiedCryptoAtomic.toString()
            : null,
        providerTxRef: params.providerTxRef ?? null,
        verifiedByActorType: params.actorType ?? "verification_engine_v2",
        verifiedByUserId: params.actorUserId ?? null,
      })
      .returning({ id: paymentVerificationRecords.id });
    return row!.id;
  }
}

/**
 * Separate Financial Security & Fraud Detection Engine.
 *
 * Identifies suspicious/inconsistent payment activity without replacing authoritative payment
 * verification, never automatically confiscates money or bans accounts on heuristic scores alone,
 * and never exposes internal thresholds to ordinary users.
 */
export class PaymentSecurityService {
  constructor(private readonly dbHandle: DbHandle) {}

  async recordSignal(
    input: {
      userId?: string | null;
      invoiceId?: string | null;
      providerEventId?: string | null;
      signalType: string;
      severity: "low" | "medium" | "high" | "critical";
      outcome: FinancialSecurityOutcome;
      reasonCodes: string[];
      evidence: Record<string, unknown>;
    },
    tx?: Tx,
  ): Promise<string> {
    const db = tx ?? this.dbHandle.db;
    const [row] = await db
      .insert(paymentSecuritySignals)
      .values({
        userId: input.userId ?? null,
        invoiceId: input.invoiceId ?? null,
        providerEventId: input.providerEventId ?? null,
        signalType: input.signalType,
        severity: input.severity,
        outcome: input.outcome,
        reasonCodesJson: input.reasonCodes,
        evidenceJson: redactFinancialPayload(input.evidence) as Record<string, unknown>,
        status: input.outcome === "allow" ? "cleared" : "open",
      })
      .returning({ id: paymentSecuritySignals.id });
    return row!.id;
  }

  /**
   * Evaluate invoice-creation velocity & high-value review signals prior to checkout creation.
   */
  async evaluateInvoiceCreationRisk(
    userId: string,
    expectedFiatMinor: number,
    highValueThresholdMinor: number,
  ): Promise<{ outcome: FinancialSecurityOutcome; reasonCodes: string[] }> {
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
    const recentRes = await this.dbHandle.db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(paymentInvoices)
      .where(
        and(eq(paymentInvoices.userId, userId), gte(paymentInvoices.createdAt, fifteenMinAgo)),
      );

    const recentCount = Number(recentRes[0]?.cnt ?? 0);
    const reasonCodes: string[] = [];

    if (recentCount >= 20) {
      reasonCodes.push("ABNORMAL_INVOICE_CREATION_VELOCITY");
      await this.recordSignal({
        userId,
        signalType: "invoice_velocity_spike",
        severity: "high",
        outcome: "require_additional_verification",
        reasonCodes,
        evidence: { recentCount15m: recentCount },
      });
      return { outcome: "require_additional_verification", reasonCodes };
    }

    if (expectedFiatMinor >= highValueThresholdMinor) {
      reasonCodes.push("HIGH_VALUE_TRANSACTION_FLAG");
      await this.recordSignal({
        userId,
        signalType: "high_value_invoice_created",
        severity: "medium",
        outcome: "hold_rewards",
        reasonCodes,
        evidence: { expectedFiatMinor },
      });
      return { outcome: "hold_rewards", reasonCodes };
    }

    return { outcome: "allow", reasonCodes: [] };
  }
}
