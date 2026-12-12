import { createHash } from "node:crypto";
import type {
  CrossCheckEvaluationResult,
  IndependentSourceObservation,
} from "./verification.types.js";

/**
 * Independent Source Cross-Check Service.
 *
 * Architectural guarantee:
 * - High-value (>= configurable threshold, default $1,000) or risk-flagged transactions require
 *   independent corroboration from at least two sources with DISTINCT `upstreamOperatorId`.
 * - Two API endpoints operated by the same upstream provider/RPC operator NEVER qualify as
 *   independent verification sources.
 * - Any material disagreement (recipient, amount, asset, network, execution status, canonical
 *   block/reorg state, or conflict state) between sources forces an `ambiguous` / `manual_review_required`
 *   hold rather than silent settlement.
 */
export class IndependentCrossCheckService {
  computeEvidenceHash(obs: IndependentSourceObservation): string {
    const canonical = JSON.stringify({
      sourceProviderKey: obs.sourceProviderKey,
      upstreamOperatorId: obs.upstreamOperatorId,
      externalTxRef: obs.externalTxRef,
      observedStatus: obs.observedStatus,
      observedRecipient: obs.observedRecipient,
      observedAmount: obs.observedAmount,
      observedAsset: obs.observedAsset,
      observedNetwork: obs.observedNetwork,
      confirmations: obs.confirmations,
      blockHash: obs.blockHash ?? null,
      slotNumber: obs.slotNumber ?? null,
      executionSucceeded: obs.executionSucceeded,
      transferKind: obs.transferKind,
      isReorged: obs.isReorged,
      doubleSpendConflict: obs.doubleSpendConflict,
    });
    return createHash("sha256").update(canonical).digest("hex");
  }

  evaluate(params: {
    observations: IndependentSourceObservation[];
    invoiceValueMinor: number;
    crossCheckThresholdMinor: number;
    riskFlagged: boolean;
    isLocalOrTest: boolean;
  }): CrossCheckEvaluationResult {
    const { observations, invoiceValueMinor, crossCheckThresholdMinor, riskFlagged } = params;
    const required = invoiceValueMinor >= crossCheckThresholdMinor || riskFlagged;

    // Distinct upstream operators (deduplicating multiple endpoints run by the same operator)
    const distinctOperators = new Map<string, IndependentSourceObservation>();
    for (const obs of observations) {
      const key = obs.upstreamOperatorId.trim().toLowerCase();
      if (!key) continue;
      if (!distinctOperators.has(key)) {
        distinctOperators.set(key, obs);
      }
    }

    const operatorIds = Array.from(distinctOperators.keys());
    const distinctOperatorCount = operatorIds.length;

    // Check if any source reported temporary unavailability
    const unavailableObs = observations.filter((o) => o.observedStatus === "unavailable");
    if (unavailableObs.length > 0 && distinctOperatorCount === unavailableObs.length) {
      return {
        required,
        passed: false,
        distinctOperatorCount,
        operatorIds,
        disagreementDetected: false,
        unavailable: true,
        outcomeImpact: "temporarily_unavailable",
        reasonCodes: ["INDEPENDENT_VERIFICATION_SOURCES_UNAVAILABLE"],
        disagreementDetails: { unavailableSources: unavailableObs.map((o) => o.sourceProviderKey) },
      };
    }

    // Even when cross-check is optional, if multiple observations WERE supplied and they disagree,
    // NEVER ignore a conflict — fail closed to `ambiguous`!
    const activeObservations = observations.filter((o) => o.observedStatus !== "unavailable");
    if (activeObservations.length >= 2) {
      const disagreements = this.findMaterialDisagreements(activeObservations);
      if (disagreements.length > 0) {
        return {
          required,
          passed: false,
          distinctOperatorCount,
          operatorIds,
          disagreementDetected: true,
          unavailable: false,
          outcomeImpact: "ambiguous",
          reasonCodes: [
            "INDEPENDENT_SOURCE_DISAGREEMENT",
            ...disagreements.map((d) => `SOURCE_MISMATCH:${d}`),
          ],
          disagreementDetails: {
            fieldsInConflict: disagreements,
            operatorIds,
            sourceProviders: activeObservations.map((o) => ({
              sourceProviderKey: o.sourceProviderKey,
              upstreamOperatorId: o.upstreamOperatorId,
              observedAmount: o.observedAmount,
              observedRecipient: o.observedRecipient,
              observedAsset: o.observedAsset,
              observedNetwork: o.observedNetwork,
              observedStatus: o.observedStatus,
              executionSucceeded: o.executionSucceeded,
              isReorged: o.isReorged,
              doubleSpendConflict: o.doubleSpendConflict,
            })),
          },
        };
      }
    }

    // If independent cross-check is required (high-value or risk-flagged), verify >= 2 distinct upstream operators
    if (required && distinctOperatorCount < 2) {
      const sameOperatorOnly = observations.length >= 2 && distinctOperatorCount < 2;
      return {
        required: true,
        passed: false,
        distinctOperatorCount,
        operatorIds,
        disagreementDetected: false,
        unavailable: false,
        outcomeImpact: "manual_review_required",
        reasonCodes: sameOperatorOnly
          ? ["CROSS_CHECK_FAILED_SAME_UPSTREAM_OPERATOR_ONLY"]
          : ["INDEPENDENT_CROSS_CHECK_SECOND_OPERATOR_REQUIRED"],
        disagreementDetails: {
          requiredDistinctOperators: 2,
          observedDistinctOperators: distinctOperatorCount,
          operatorIds,
        },
      };
    }

    return {
      required,
      passed: true,
      distinctOperatorCount,
      operatorIds,
      disagreementDetected: false,
      unavailable: false,
      outcomeImpact: null,
      reasonCodes: [],
      disagreementDetails: {},
    };
  }

  private findMaterialDisagreements(observations: IndependentSourceObservation[]): string[] {
    const conflicts = new Set<string>();
    const baseline = observations[0]!;
    for (let i = 1; i < observations.length; i += 1) {
      const other = observations[i]!;
      if (baseline.observedAmount !== other.observedAmount) conflicts.add("amount");
      if (
        (baseline.observedRecipient ?? "").toLowerCase() !==
        (other.observedRecipient ?? "").toLowerCase()
      ) {
        conflicts.add("recipient");
      }
      if (baseline.observedAsset.toUpperCase() !== other.observedAsset.toUpperCase()) {
        conflicts.add("asset");
      }
      if (baseline.observedNetwork.toLowerCase() !== other.observedNetwork.toLowerCase()) {
        conflicts.add("network");
      }
      if (baseline.executionSucceeded !== other.executionSucceeded) {
        conflicts.add("execution_status");
      }
      if (baseline.transferKind !== other.transferKind) {
        conflicts.add("transfer_kind");
      }
      if (baseline.isReorged !== other.isReorged) {
        conflicts.add("reorg_state");
      }
      if (baseline.doubleSpendConflict !== other.doubleSpendConflict) {
        conflicts.add("double_spend_conflict");
      }
      if (
        baseline.blockHash &&
        other.blockHash &&
        baseline.blockHash.toLowerCase() !== other.blockHash.toLowerCase()
      ) {
        conflicts.add("canonical_block_hash");
      }
    }
    return Array.from(conflicts);
  }
}
