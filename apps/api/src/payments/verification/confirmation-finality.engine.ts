import type { CryptoAsset } from "@retro-social/shared";
import type {
  ConfirmationFinalityResult,
  NormalizedAdapterEvidence,
} from "./verification.types.js";

export interface PerChainConfirmationPolicy {
  standardConfirmations: number;
  highValueConfirmations: number;
  veryHighValueConfirmations: number;
  requiredCommitment: "confirmed" | "safe" | "finalized";
}

/**
 * Independent, configurable per-chain confirmation and finality thresholds.
 * Higher-value transactions automatically require deeper confirmations before final settlement.
 * First-confirmation visibility is strictly separated from final settlement eligibility.
 */
export const DEFAULT_CHAIN_CONFIRMATION_POLICIES: Record<CryptoAsset, PerChainConfirmationPolicy> =
  {
    BTC: {
      standardConfirmations: 2,
      highValueConfirmations: 4,
      veryHighValueConfirmations: 6,
      requiredCommitment: "finalized",
    },
    LTC: {
      standardConfirmations: 6,
      highValueConfirmations: 10,
      veryHighValueConfirmations: 12,
      requiredCommitment: "finalized",
    },
    ETH: {
      standardConfirmations: 12,
      highValueConfirmations: 24,
      veryHighValueConfirmations: 32,
      requiredCommitment: "finalized",
    },
    SOL: {
      standardConfirmations: 1,
      highValueConfirmations: 1,
      veryHighValueConfirmations: 1,
      requiredCommitment: "finalized",
    },
  };

export const HIGH_VALUE_TIER_MINOR = 50_000; // $500.00
export const VERY_HIGH_VALUE_TIER_MINOR = 250_000; // $2,500.00

export class ConfirmationFinalityEngine {
  computeRequiredConfirmations(
    asset: CryptoAsset,
    invoiceFiatMinor: number,
    explicitMinimumOverride?: number,
  ): { requiredConfirmations: number; requiredCommitment: "confirmed" | "safe" | "finalized" } {
    const policy = DEFAULT_CHAIN_CONFIRMATION_POLICIES[asset];
    let required = policy.standardConfirmations;
    if (invoiceFiatMinor >= VERY_HIGH_VALUE_TIER_MINOR) {
      required = policy.veryHighValueConfirmations;
    } else if (invoiceFiatMinor >= HIGH_VALUE_TIER_MINOR) {
      required = policy.highValueConfirmations;
    }
    if (explicitMinimumOverride !== undefined && explicitMinimumOverride > required) {
      required = explicitMinimumOverride;
    }
    return {
      requiredConfirmations: required,
      requiredCommitment: policy.requiredCommitment,
    };
  }

  evaluate(
    evidence: NormalizedAdapterEvidence,
    invoiceFiatMinor: number,
    explicitMinimumOverride?: number,
  ): ConfirmationFinalityResult {
    // Fiat providers settle via authoritative provider capture/succeeded status, not block depth.
    if (evidence.kind === "fiat") {
      const settled =
        evidence.providerStatus === "succeeded" || evidence.providerStatus === "captured";
      return {
        settled,
        firstConfirmationObserved: settled || evidence.providerStatus === "pending",
        requiredConfirmations: 1,
        observedConfirmations: settled ? 1 : 0,
        requiredCommitment: "finalized",
        observedCommitment: settled ? "finalized" : "unconfirmed",
        regressionDetected: false,
        reorgOrReplacementDetected: false,
        outcomeImpact: settled
          ? null
          : evidence.providerStatus === "pending"
            ? "pending"
            : "rejected",
        reasonCodes: settled
          ? []
          : evidence.providerStatus === "pending"
            ? ["FIAT_PROVIDER_SETTLEMENT_PENDING"]
            : [`FIAT_PROVIDER_STATUS_NOT_SETTLED:${evidence.providerStatus}`],
        evidence: {
          providerStatus: evidence.providerStatus,
        },
      };
    }

    const asset = evidence.observedAsset as CryptoAsset;
    const { requiredConfirmations, requiredCommitment } = this.computeRequiredConfirmations(
      asset,
      invoiceFiatMinor,
      explicitMinimumOverride,
    );

    const reasonCodes: string[] = [];
    const regressionDetected =
      evidence.previousConfirmations > 0 &&
      evidence.observedConfirmations < evidence.previousConfirmations;
    const reorgOrReplacementDetected =
      evidence.isReorged || Boolean(evidence.replacedByTxHash) || evidence.doubleSpendConflict;

    if (evidence.isReorged) reasonCodes.push("BLOCKCHAIN_REORG_DETECTED");
    if (evidence.replacedByTxHash) reasonCodes.push("TX_REPLACED_BY_RBF_OR_CONFLICT");
    if (evidence.doubleSpendConflict) reasonCodes.push("DOUBLE_SPEND_CONFLICT_DETECTED");
    if (regressionDetected) reasonCodes.push("CONFIRMATION_DEPTH_REGRESSION_DETECTED");

    if (reorgOrReplacementDetected || regressionDetected) {
      return {
        settled: false,
        firstConfirmationObserved: evidence.observedConfirmations >= 1,
        requiredConfirmations,
        observedConfirmations: evidence.observedConfirmations,
        requiredCommitment,
        observedCommitment: evidence.commitmentLevel,
        regressionDetected,
        reorgOrReplacementDetected,
        outcomeImpact: "manual_review_required",
        reasonCodes,
        evidence: {
          blockHeight: evidence.canonicalBlockHeight,
          blockHash: evidence.canonicalBlockHash,
          slotNumber: evidence.canonicalSlotNumber,
          previousConfirmations: evidence.previousConfirmations,
          observedConfirmations: evidence.observedConfirmations,
          replacedByTxHash: evidence.replacedByTxHash,
        },
      };
    }

    // Solana separates `confirmed` (optimistic UI notice) from `finalized` (settlement requirement).
    // Ethereum checks `safe` / `finalized` commitment OR sufficient canonical confirmation depth.
    if (asset === "SOL") {
      const finalized = evidence.commitmentLevel === "finalized";
      const firstConf =
        evidence.commitmentLevel === "confirmed" || evidence.commitmentLevel === "finalized";
      if (!finalized) {
        reasonCodes.push(
          firstConf ? "SOL_CONFIRMED_AWAITING_FINALIZED_COMMITMENT" : "SOL_NOT_YET_FINALIZED",
        );
      }
      return {
        settled: finalized,
        firstConfirmationObserved: firstConf,
        requiredConfirmations,
        observedConfirmations: evidence.observedConfirmations,
        requiredCommitment,
        observedCommitment: evidence.commitmentLevel,
        regressionDetected: false,
        reorgOrReplacementDetected: false,
        outcomeImpact: finalized ? null : "pending",
        reasonCodes,
        evidence: {
          slotNumber: evidence.canonicalSlotNumber,
          commitmentLevel: evidence.commitmentLevel,
        },
      };
    }

    if (asset === "ETH") {
      const finalityMet =
        evidence.observedConfirmations >= requiredConfirmations &&
        (evidence.commitmentLevel === "finalized" || evidence.commitmentLevel === "safe");
      if (!finalityMet) {
        if (evidence.observedConfirmations < requiredConfirmations) {
          reasonCodes.push(
            `INSUFFICIENT_CONFIRMATIONS:${evidence.observedConfirmations}/${requiredConfirmations}`,
          );
        }
        if (evidence.commitmentLevel !== "finalized" && evidence.commitmentLevel !== "safe") {
          reasonCodes.push(`ETH_COMMITMENT_NOT_FINAL:${evidence.commitmentLevel}`);
        }
      }
      return {
        settled: finalityMet,
        firstConfirmationObserved: evidence.observedConfirmations >= 1,
        requiredConfirmations,
        observedConfirmations: evidence.observedConfirmations,
        requiredCommitment,
        observedCommitment: evidence.commitmentLevel,
        regressionDetected: false,
        reorgOrReplacementDetected: false,
        outcomeImpact: finalityMet ? null : "pending",
        reasonCodes,
        evidence: {
          chainId: evidence.observedChainId,
          blockHeight: evidence.canonicalBlockHeight,
          blockHash: evidence.canonicalBlockHash,
          commitmentLevel: evidence.commitmentLevel,
          observedConfirmations: evidence.observedConfirmations,
          requiredConfirmations,
        },
      };
    }

    // BTC & LTC canonical UTXO depth
    const hasCanonicalBlock = Boolean(evidence.canonicalBlockHash && evidence.canonicalBlockHeight);
    const depthMet = evidence.observedConfirmations >= requiredConfirmations && hasCanonicalBlock;
    if (!hasCanonicalBlock && evidence.observedConfirmations > 0) {
      reasonCodes.push("MISSING_CANONICAL_BLOCK_HASH_OR_HEIGHT");
    }
    if (evidence.observedConfirmations < requiredConfirmations) {
      reasonCodes.push(
        `INSUFFICIENT_CONFIRMATIONS:${evidence.observedConfirmations}/${requiredConfirmations}`,
      );
    }

    return {
      settled: depthMet,
      firstConfirmationObserved: evidence.observedConfirmations >= 1,
      requiredConfirmations,
      observedConfirmations: evidence.observedConfirmations,
      requiredCommitment,
      observedCommitment: evidence.commitmentLevel,
      regressionDetected: false,
      reorgOrReplacementDetected: false,
      outcomeImpact: depthMet ? null : "pending",
      reasonCodes,
      evidence: {
        blockHeight: evidence.canonicalBlockHeight,
        blockHash: evidence.canonicalBlockHash,
        observedConfirmations: evidence.observedConfirmations,
        requiredConfirmations,
      },
    };
  }
}
