import type {
  CryptoAsset,
  CryptoTransferKind,
  FinancialSecurityOutcome,
  FinancialSecuritySignalFamily,
  PaymentProviderKey,
  VerificationLayerKey,
  VerificationOutcome,
  VerificationOutcomeV2,
} from "@retro-social/shared";
import {
  VERIFICATION_ADAPTER_VERSIONS,
  VERIFICATION_ALGORITHM_VERSION,
} from "@retro-social/shared";

export { VERIFICATION_ADAPTER_VERSIONS, VERIFICATION_ALGORITHM_VERSION };

export interface VerificationLayerResult {
  layer: VerificationLayerKey;
  passed: boolean;
  /** Non-null impact when this layer blocks or modifies the final verdict */
  outcomeImpact: VerificationOutcomeV2 | null;
  reasonCodes: string[];
  details: Record<string, unknown>;
}

/**
 * Independent observation captured from an external provider API, webhook, or blockchain RPC/indexer.
 * Always tracks `upstreamOperatorId` so two endpoints backed by the same upstream operator
 * NEVER falsely qualify as independent cross-check sources.
 */
export interface IndependentSourceObservation {
  sourceProviderKey: string;
  upstreamOperatorId: string;
  environment: string;
  isSynthetic: boolean;
  externalTxRef: string;
  observedStatus:
    | "succeeded"
    | "captured"
    | "confirmed"
    | "finalized"
    | "pending"
    | "failed"
    | "refunded"
    | "disputed"
    | "unavailable";
  observedRecipient: string | null;
  /** Exact integer/BigInt string: minor fiat units or atomic crypto units */
  observedAmount: string;
  observedAsset: string;
  observedNetwork: string;
  confirmations: number;
  previousConfirmations?: number;
  blockHeight?: number | null;
  blockHash?: string | null;
  slotNumber?: number | null;
  instructionIndex?: number;
  chainId?: number | null;
  commitmentLevel?: "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized";
  executionSucceeded: boolean;
  transferKind: CryptoTransferKind;
  isReorged: boolean;
  replacedByTxHash?: string | null;
  doubleSpendConflict: boolean;
  referenceKey?: string | null;
  observedAtIso: string;
  rawRedactedEvidence?: Record<string, unknown>;
}

export interface FiatAdapterInput {
  kind: "fiat";
  providerKey: "stripe" | "paypal";
  providerEnvironment: string;
  providerEventId: string;
  providerPaymentId: string;
  merchantAccountId?: string;
  merchantAccountMatched: boolean;
  signatureVerified: boolean;
  webhookTimestampSeconds?: number;
  /** Authoritative independent lookup result from Stripe/PayPal API (or local synthetic mirror in local/test) */
  independentLookupStatus:
    "matched" | "pending" | "failed" | "refunded" | "disputed" | "mismatch" | "unavailable";
  independentLookupAmountMinor?: number;
  independentLookupCurrency?: string;
  independentLookupMerchantMatched?: boolean;
  currency: string;
  amountMinor: number;
  feeMinor?: number;
  providerStatus: "succeeded" | "captured" | "pending" | "failed" | "refunded" | "disputed";
  isSyntheticEvent: boolean;
  sourceObservations?: IndependentSourceObservation[];
}

export interface CryptoOutputEvidence {
  txHash: string;
  outputIndex: number;
  instructionIndex?: number;
  recipientAddress: string;
  referenceKey?: string | null;
  amountAtomic: bigint;
  confirmations: number;
  previousConfirmations?: number;
  blockHeight?: number | null;
  blockHash?: string | null;
  slotNumber?: number | null;
  chainId?: number | null;
  commitmentLevel?: "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized";
  executionSucceeded: boolean;
  isNativeAsset: boolean;
  transferKind: CryptoTransferKind;
  isReorged: boolean;
  replacedByTxHash?: string | null;
  doubleSpendConflict: boolean;
  sourceProviderKey?: string;
  upstreamOperatorId?: string;
}

export interface CryptoAdapterInput {
  kind: "crypto";
  assetCode: CryptoAsset;
  network: string;
  environment: string;
  recipientAddress: string;
  referenceKey?: string | null;
  outputs: CryptoOutputEvidence[];
  quoteExpiredBeforeFirstDetection: boolean;
  isSyntheticObservation: boolean;
  providerUnavailable?: boolean;
  /** Optional independent secondary/tertiary RPC or indexer observations for cross-checking */
  independentObservations?: IndependentSourceObservation[];
}

export type AdapterVerificationInput = FiatAdapterInput | CryptoAdapterInput;

/**
 * Standardized evidence produced by each of the 6 specialized adapters.
 * Adapters NEVER return a bare boolean or authorize ledger/entitlement credit directly.
 */
export interface NormalizedAdapterEvidence {
  adapterKey: PaymentProviderKey;
  adapterVersion: string;
  kind: "fiat" | "crypto";
  available: boolean;
  authenticityPassed: boolean;
  authenticityReasonCodes: string[];
  networkAndAssetValid: boolean;
  networkAndAssetReasonCodes: string[];
  recipientValid: boolean;
  recipientReasonCodes: string[];
  transferValid: boolean;
  transferReasonCodes: string[];
  observedEnvironment: string;
  isSynthetic: boolean;
  observedAsset: string;
  observedNetwork: string;
  observedChainId: number | null;
  observedRecipient: string | null;
  observedReferenceKey: string | null;
  observedFiatMinor: number;
  observedCryptoAtomic: bigint | null;
  observedConfirmations: number;
  previousConfirmations: number;
  commitmentLevel: "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized";
  canonicalBlockHeight: number | null;
  canonicalBlockHash: string | null;
  canonicalSlotNumber: number | null;
  executionSucceeded: boolean;
  isReorged: boolean;
  replacedByTxHash: string | null;
  doubleSpendConflict: boolean;
  quoteExpiredBeforeFirstDetection: boolean;
  externalTxRefs: string[];
  providerStatus: string;
  sourceObservations: IndependentSourceObservation[];
  policyNotes: string[];
}

export interface ConfirmationFinalityResult {
  settled: boolean;
  firstConfirmationObserved: boolean;
  requiredConfirmations: number;
  observedConfirmations: number;
  requiredCommitment: "confirmed" | "safe" | "finalized";
  observedCommitment: string;
  regressionDetected: boolean;
  reorgOrReplacementDetected: boolean;
  outcomeImpact: VerificationOutcomeV2 | null;
  reasonCodes: string[];
  evidence: Record<string, unknown>;
}

export interface CrossCheckEvaluationResult {
  required: boolean;
  passed: boolean;
  distinctOperatorCount: number;
  operatorIds: string[];
  disagreementDetected: boolean;
  unavailable: boolean;
  outcomeImpact: VerificationOutcomeV2 | null;
  reasonCodes: string[];
  disagreementDetails: Record<string, unknown>;
}

export interface SecuritySignalEmission {
  family: FinancialSecuritySignalFamily;
  severity: "low" | "medium" | "high" | "critical";
  score: number;
  reasonCode: string;
  details: Record<string, unknown>;
}

export interface FinancialSecurityEvaluationResult {
  outcome: FinancialSecurityOutcome;
  totalScore: number;
  signals: SecuritySignalEmission[];
  blocksSettlement: boolean;
  outcomeImpact: VerificationOutcomeV2 | null;
  reasonCodes: string[];
}

export interface AttributionCheckInput {
  alreadyAllocatedToOtherInvoice: boolean;
  conflictingInvoiceId?: string | null;
  crossUserClaimDetected: boolean;
  duplicateTxClaimDetected: boolean;
  addressReuseDetected: boolean;
  recipientExactMatch: boolean;
  invoiceNotFound?: boolean;
  invoiceOwnerMatches?: boolean;
}

export interface UnifiedVerificationPolicy {
  expectedAppEnv: string;
  requiredConfirmationsOverride?: number;
  highValueReviewThresholdMinor: number;
  crossCheckThresholdMinor: number;
  allowInternalEthContractTransfers: false; // Explicitly false by architectural decision
  attributionContext?: AttributionCheckInput;
  securityContext?: {
    recentAttemptsCount: number;
    recentInvalidEvidenceCount: number;
    recentRefundCount: number;
    webhookReplayDetected: boolean;
    invoiceTamperingDetected: boolean;
    destinationSubstitutionDetected: boolean;
    accountCompromiseIndicator: boolean;
    adminMisuseIndicator: boolean;
    destinationConfigRecentlyChanged: boolean;
    invoiceValueMinor: number;
  };
}

export interface UnifiedVerificationResult {
  verified: boolean;
  outcomeV2: VerificationOutcomeV2;
  legacyOutcome: VerificationOutcome;
  algorithmVersion: string;
  adapterKey: PaymentProviderKey;
  adapterVersion: string;
  reasonCodes: string[];
  layers: VerificationLayerResult[];
  verifiedFiatMinor: number;
  verifiedCryptoAtomic: bigint | null;
  overpaid: boolean;
  underpaid: boolean;
  preserveObservedReceipt: boolean;
  expectedRecipient: string | null;
  observedRecipient: string | null;
  expectedAmount: string;
  observedAmount: string;
  expectedAsset: string;
  observedAsset: string;
  expectedNetwork: string;
  observedNetwork: string;
  confirmationEvidence: ConfirmationFinalityResult;
  crossCheck: CrossCheckEvaluationResult;
  security: FinancialSecurityEvaluationResult;
  evidenceRefs: string[];
  sourceObservations: IndependentSourceObservation[];
}

export function mapV2OutcomeToLegacy(
  outcomeV2: VerificationOutcomeV2,
  flags: {
    overpaid: boolean;
    underpaid: boolean;
    wrongAssetOrNetwork: boolean;
    unconfirmed: boolean;
    duplicateAllocation: boolean;
  },
): VerificationOutcome {
  if (outcomeV2 === "verified") {
    return flags.overpaid ? "verified_overpaid" : "verified_exact";
  }
  if (outcomeV2 === "pending" || outcomeV2 === "temporarily_unavailable") {
    return flags.unconfirmed ? "rejected_unconfirmed" : "pending";
  }
  if (outcomeV2 === "ambiguous" || outcomeV2 === "manual_review_required") {
    return "held_for_review";
  }
  if (flags.duplicateAllocation) return "rejected_duplicate_allocation";
  if (flags.wrongAssetOrNetwork) return "rejected_wrong_asset_or_network";
  if (flags.underpaid) return "rejected_underpaid";
  if (flags.unconfirmed) return "rejected_unconfirmed";
  return "rejected_invalid_evidence";
}
