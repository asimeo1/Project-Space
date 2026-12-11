import {
  paymentInvoices,
  paymentSecuritySignals,
  paymentVerificationRecords,
} from "@retro-social/db";
import { and, eq, gte, sql, type DbHandle, type Tx } from "@retro-social/db/client";
import type {
  CryptoAsset,
  FinancialSecurityOutcome,
  VerificationOutcome,
} from "@retro-social/shared";
import { redactFinancialPayload } from "./payment-security-redaction.js";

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
  allOutputsNative: boolean;
  allOutputsSucceeded: boolean;
  anyOutputReorged: boolean;
  quoteExpiredBeforeFirstDetection: boolean;
  txHashes: string[];
  isSyntheticObservation: boolean;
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
}

/**
 * Deterministic, auditable, non-AI Payment Verification Engine.
 *
 * Strictly answers:
 * "Did the correct amount of money reach the correct destination, through the correct provider
 * or blockchain, for this specific invoice?"
 *
 * Never uses an LLM or probabilistic scoring to authorize entitlements or ledger credits.
 */
export class PaymentVerificationService {
  constructor(private readonly dbHandle: DbHandle) {}

  evaluateEvidence(
    invoice: typeof paymentInvoices.$inferSelect,
    evidence: PaymentVerificationEvidence,
    policy: {
      expectedAppEnv: string;
      requiredConfirmations: number;
      highValueReviewThresholdMinor: number;
    },
  ): VerificationDecision {
    const reasons: string[] = [];

    // 1. Strict environment isolation: prevent test-to-production & production-to-test contamination
    const isLocalOrTest = policy.expectedAppEnv === "local" || policy.expectedAppEnv === "test";
    if (!isLocalOrTest) {
      const evidenceSynthetic =
        evidence.kind === "fiat" ? evidence.isSyntheticEvent : evidence.isSyntheticObservation;
      if (evidenceSynthetic || invoice.isSynthetic) {
        return {
          verified: false,
          outcome: "rejected_invalid_evidence",
          reasonCodes: ["SYNTHETIC_EVENT_REJECTED_IN_NON_LOCAL_ENV"],
          verifiedFiatMinor: 0,
          verifiedCryptoAtomic: null,
          overpaid: false,
          underpaid: false,
        };
      }
      const evidenceEnv =
        evidence.kind === "fiat" ? evidence.providerEnvironment : evidence.environment;
      if (evidenceEnv !== invoice.environment) {
        return {
          verified: false,
          outcome: "rejected_invalid_evidence",
          reasonCodes: ["ENVIRONMENT_MISMATCH"],
          verifiedFiatMinor: 0,
          verifiedCryptoAtomic: null,
          overpaid: false,
          underpaid: false,
        };
      }
    }

    if (evidence.kind === "fiat") {
      if (evidence.providerKey !== invoice.providerKey) {
        reasons.push("PROVIDER_MISMATCH");
      }
      if (!evidence.signatureVerified) {
        reasons.push("INVALID_PROVIDER_SIGNATURE");
      }
      if (!evidence.merchantAccountMatched) {
        reasons.push("MERCHANT_ACCOUNT_MISMATCH");
      }
      if (evidence.currency.toUpperCase() !== invoice.fiatCurrency.toUpperCase()) {
        reasons.push("CURRENCY_MISMATCH");
      }
      if (evidence.providerStatus !== "succeeded" && evidence.providerStatus !== "captured") {
        reasons.push(`PROVIDER_STATUS_NOT_SETTLED:${evidence.providerStatus}`);
      }
      if (reasons.length > 0) {
        return {
          verified: false,
          outcome: reasons.includes("CURRENCY_MISMATCH")
            ? "rejected_wrong_asset_or_network"
            : "rejected_invalid_evidence",
          reasonCodes: reasons,
          verifiedFiatMinor: 0,
          verifiedCryptoAtomic: null,
          overpaid: false,
          underpaid: false,
        };
      }

      if (evidence.amountMinor < invoice.expectedFiatMinor) {
        return {
          verified: false,
          outcome: "rejected_underpaid",
          reasonCodes: ["FIAT_UNDERPAYMENT"],
          verifiedFiatMinor: evidence.amountMinor,
          verifiedCryptoAtomic: null,
          overpaid: false,
          underpaid: true,
        };
      }

      if (evidence.amountMinor >= policy.highValueReviewThresholdMinor && !isLocalOrTest) {
        return {
          verified: false,
          outcome: "held_for_review",
          reasonCodes: ["HIGH_VALUE_MANUAL_REVIEW_REQUIRED"],
          verifiedFiatMinor: evidence.amountMinor,
          verifiedCryptoAtomic: null,
          overpaid: evidence.amountMinor > invoice.expectedFiatMinor,
          underpaid: false,
        };
      }

      const overpaid = evidence.amountMinor > invoice.expectedFiatMinor;
      return {
        verified: true,
        outcome: overpaid ? "verified_overpaid" : "verified_exact",
        reasonCodes: overpaid ? ["FIAT_VERIFIED_OVERPAID"] : ["FIAT_VERIFIED_EXACT"],
        verifiedFiatMinor: evidence.amountMinor,
        verifiedCryptoAtomic: null,
        overpaid,
        underpaid: false,
      };
    }

    // Cryptocurrency deterministic verification
    if (!invoice.cryptoAsset || !invoice.quotedCryptoAtomic || !invoice.receivingAddress) {
      return {
        verified: false,
        outcome: "rejected_invalid_evidence",
        reasonCodes: ["INVOICE_NOT_CRYPTO_QUOTED"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: null,
        overpaid: false,
        underpaid: false,
      };
    }
    if (evidence.assetCode !== invoice.cryptoAsset || evidence.network !== invoice.paymentNetwork) {
      return {
        verified: false,
        outcome: "rejected_wrong_asset_or_network",
        reasonCodes: ["CRYPTO_ASSET_OR_NETWORK_MISMATCH"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: evidence.totalAllocatedAtomic,
        overpaid: false,
        underpaid: false,
      };
    }
    if (!evidence.allOutputsNative) {
      return {
        verified: false,
        outcome: "rejected_wrong_asset_or_network",
        reasonCodes: ["NON_NATIVE_TOKEN_TRANSFER_REJECTED"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: 0n,
        overpaid: false,
        underpaid: false,
      };
    }
    if (evidence.recipientAddress !== invoice.receivingAddress) {
      return {
        verified: false,
        outcome: "rejected_invalid_evidence",
        reasonCodes: ["RECIPIENT_ADDRESS_MISMATCH"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: 0n,
        overpaid: false,
        underpaid: false,
      };
    }
    if (
      invoice.paymentReferenceToken &&
      evidence.referenceKey &&
      evidence.referenceKey !== invoice.paymentReferenceToken
    ) {
      return {
        verified: false,
        outcome: "rejected_invalid_evidence",
        reasonCodes: ["PAYMENT_REFERENCE_MISMATCH"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: 0n,
        overpaid: false,
        underpaid: false,
      };
    }
    if (!evidence.allOutputsSucceeded) {
      return {
        verified: false,
        outcome: "rejected_invalid_evidence",
        reasonCodes: ["BLOCKCHAIN_EXECUTION_FAILED"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: 0n,
        overpaid: false,
        underpaid: false,
      };
    }
    if (evidence.anyOutputReorged) {
      return {
        verified: false,
        outcome: "held_for_review",
        reasonCodes: ["CHAIN_REORG_DETECTED"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: evidence.totalAllocatedAtomic,
        overpaid: false,
        underpaid: false,
      };
    }
    if (evidence.quoteExpiredBeforeFirstDetection) {
      return {
        verified: false,
        outcome: "held_for_review",
        reasonCodes: ["LATE_PAYMENT_AFTER_QUOTE_EXPIRY"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: evidence.totalAllocatedAtomic,
        overpaid: false,
        underpaid: false,
      };
    }

    const expectedAtomic = BigInt(invoice.quotedCryptoAtomic);
    if (evidence.totalAllocatedAtomic < expectedAtomic) {
      return {
        verified: false,
        outcome: "rejected_underpaid",
        reasonCodes: ["CRYPTO_UNDERPAYMENT"],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: evidence.totalAllocatedAtomic,
        overpaid: false,
        underpaid: true,
      };
    }

    if (evidence.minConfirmationsAcrossOutputs < policy.requiredConfirmations) {
      return {
        verified: false,
        outcome: "rejected_unconfirmed",
        reasonCodes: [
          `INSUFFICIENT_CONFIRMATIONS:${evidence.minConfirmationsAcrossOutputs}/${policy.requiredConfirmations}`,
        ],
        verifiedFiatMinor: 0,
        verifiedCryptoAtomic: evidence.totalAllocatedAtomic,
        overpaid: evidence.totalAllocatedAtomic > expectedAtomic,
        underpaid: false,
      };
    }

    const overpaid = evidence.totalAllocatedAtomic > expectedAtomic;
    return {
      verified: true,
      outcome: overpaid ? "verified_overpaid" : "verified_exact",
      reasonCodes: overpaid ? ["CRYPTO_VERIFIED_OVERPAID"] : ["CRYPTO_VERIFIED_EXACT"],
      verifiedFiatMinor: invoice.expectedFiatMinor,
      verifiedCryptoAtomic: evidence.totalAllocatedAtomic,
      overpaid,
      underpaid: false,
    };
  }

  async recordVerificationVerdict(
    params: {
      invoiceId: string;
      decision: VerificationDecision;
      evidenceSnapshot: Record<string, unknown>;
      providerTxRef?: string | null;
      actorType?: "verification_engine" | "staff_manual_reconciliation";
      actorUserId?: string | null;
    },
    tx?: Tx,
  ): Promise<string> {
    const db = tx ?? this.dbHandle.db;
    const [row] = await db
      .insert(paymentVerificationRecords)
      .values({
        invoiceId: params.invoiceId,
        outcome: params.decision.outcome,
        reasonCodesJson: params.decision.reasonCodes,
        evidenceSnapshotJson: redactFinancialPayload(params.evidenceSnapshot) as Record<
          string,
          unknown
        >,
        policyVersion: "p10-ver-v1",
        verifiedFiatMinor: params.decision.verifiedFiatMinor,
        verifiedCryptoAtomic:
          params.decision.verifiedCryptoAtomic !== null
            ? params.decision.verifiedCryptoAtomic.toString()
            : null,
        providerTxRef: params.providerTxRef ?? null,
        verifiedByActorType: params.actorType ?? "verification_engine",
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
