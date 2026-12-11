import {
  CRYPTO_NETWORKS,
  validateChainPublicAddress,
  VERIFICATION_ADAPTER_VERSIONS,
} from "@retro-social/shared";
import type {
  CryptoAdapterInput,
  IndependentSourceObservation,
  NormalizedAdapterEvidence,
} from "../verification.types.js";

/**
 * Solana (SOL) Native Specialized Verifier Adapter (`sol-ver-v2`).
 *
 * Chain-specific rules (explicitly documented in Decision Register):
 * - Strict network validation (`solana_mainnet` / `solana_devnet`).
 * - Native SOL SystemProgram transfer instruction identity `(signature, instructionIndex)`.
 * - Exact lamport (10^9) BigInt arithmetic and `executionSucceeded === true` (meta.err === null).
 * - Strict destination recipient match PLUS Solana Pay `referenceKey` attribution when assigned.
 * - Separates `confirmed` (user-facing notice) from `finalized` (mandatory settlement commitment).
 * - Explicitly rejects SPL token transfers, fee-only balance deltas, and rent-funding-only instructions.
 * - Documents Ed25519 non-hardened derivation limitation: public-only BIP32 child key derivation
 *   does not exist on Ed25519, so watch-only operation uses pre-generated public address pools
 *   and unique Solana Pay `referenceKey` values without any server-side private keys.
 */
export class SolVerifierAdapter {
  readonly adapterKey = "crypto_sol" as const;
  readonly adapterVersion = VERIFICATION_ADAPTER_VERSIONS.crypto_sol;

  normalize(input: CryptoAdapterInput, expectedAppEnv: string): NormalizedAdapterEvidence {
    const isLocalOrTest = expectedAppEnv === "local" || expectedAppEnv === "test";
    const authenticityReasons: string[] = [];
    const networkReasons: string[] = [];
    const recipientReasons: string[] = [];
    const transferReasons: string[] = [];

    const available = !input.providerUnavailable;
    if (!available) {
      authenticityReasons.push("SOL_RPC_CLUSTER_UNAVAILABLE");
    }

    if (!isLocalOrTest && input.isSyntheticObservation) {
      authenticityReasons.push("SOL_SYNTHETIC_OBSERVATION_REJECTED_IN_NON_LOCAL_ENV");
    }

    const validNetwork =
      input.network === CRYPTO_NETWORKS.SOL.mainnet ||
      input.network === CRYPTO_NETWORKS.SOL.testnet;
    if (input.assetCode !== "SOL") networkReasons.push("SOL_ADAPTER_ASSET_MISMATCH");
    if (!validNetwork) networkReasons.push(`SOL_INVALID_NETWORK:${input.network}`);

    const addrCheck = validateChainPublicAddress("SOL", input.network, input.recipientAddress);
    if (!addrCheck.valid) {
      recipientReasons.push(addrCheck.reasonCode ?? "SOL_INVALID_RECIPIENT_PUBKEY");
    }

    const seenInstructions = new Set<string>();
    let totalLamports = 0n;
    let minConfirmations = Number.MAX_SAFE_INTEGER;
    let maxPrevConfirmations = 0;
    let anyReorg = false;
    let replacedBy: string | null = null;
    let anyDoubleSpend = false;
    let allExecutionSucceeded = true;
    let commitmentLevel: NormalizedAdapterEvidence["commitmentLevel"] = "unconfirmed";
    let canonicalSlotNumber: number | null = null;
    let observedRefKey: string | null = input.referenceKey ?? null;
    const refs: string[] = [];

    for (const out of input.outputs) {
      const instrIdx = out.instructionIndex ?? out.outputIndex;
      const instrKey = `${out.txHash}:${instrIdx}`;
      if (seenInstructions.has(instrKey)) continue;
      seenInstructions.add(instrKey);
      refs.push(instrKey);

      if (out.transferKind === "token_transfer" || !out.isNativeAsset) {
        transferReasons.push("SOL_SPL_TOKEN_TRANSFER_REJECTED");
      } else if (out.transferKind === "fee_or_rent_only") {
        transferReasons.push("SOL_FEE_OR_RENT_ONLY_DELTA_REJECTED");
      } else if (out.transferKind === "internal_contract") {
        transferReasons.push("SOL_UNSUPPORTED_PROGRAM_CPI_REJECTED");
      }

      if (out.recipientAddress !== input.recipientAddress) {
        recipientReasons.push(`SOL_RECIPIENT_PUBKEY_MISMATCH:${instrKey}`);
      }

      if (input.referenceKey && out.referenceKey && out.referenceKey !== input.referenceKey) {
        recipientReasons.push(`SOL_REFERENCE_KEY_MISMATCH:${instrKey}`);
      }
      if (out.referenceKey) {
        observedRefKey = out.referenceKey;
      }

      if (!out.executionSucceeded) {
        allExecutionSucceeded = false;
        transferReasons.push(`SOL_TRANSACTION_EXECUTION_FAILED:${instrKey}`);
      }

      if (out.amountAtomic <= 0n) {
        transferReasons.push(`SOL_ZERO_LAMPORTS_TRANSFER:${instrKey}`);
      }

      totalLamports += out.amountAtomic;
      minConfirmations = Math.min(minConfirmations, out.confirmations);
      maxPrevConfirmations = Math.max(maxPrevConfirmations, out.previousConfirmations ?? 0);
      if (out.isReorged) anyReorg = true;
      if (out.replacedByTxHash) replacedBy = out.replacedByTxHash;
      if (out.doubleSpendConflict) anyDoubleSpend = true;
      if (out.slotNumber && canonicalSlotNumber === null) canonicalSlotNumber = out.slotNumber;
      if (out.commitmentLevel) {
        commitmentLevel = out.commitmentLevel;
      } else if (out.confirmations >= 1) {
        commitmentLevel = "finalized";
      }
    }

    if (input.outputs.length === 0) {
      minConfirmations = 0;
      if (available) transferReasons.push("SOL_NO_SYSTEM_PROGRAM_TRANSFER_OBSERVED");
    }

    const observedAtIso = new Date().toISOString();
    const defaultObs: IndependentSourceObservation[] =
      input.independentObservations && input.independentObservations.length > 0
        ? input.independentObservations
        : [
            {
              sourceProviderKey: input.outputs[0]?.sourceProviderKey ?? "sol_rpc_primary",
              upstreamOperatorId:
                input.outputs[0]?.upstreamOperatorId ?? "sol_primary_rpc_operator",
              environment: input.environment,
              isSynthetic: input.isSyntheticObservation,
              externalTxRef: refs.join(",") || "none",
              observedStatus: !available
                ? "unavailable"
                : commitmentLevel === "finalized"
                  ? "finalized"
                  : commitmentLevel === "confirmed"
                    ? "confirmed"
                    : "pending",
              observedRecipient: input.recipientAddress,
              observedAmount: totalLamports.toString(),
              observedAsset: "SOL",
              observedNetwork: input.network,
              confirmations: minConfirmations === Number.MAX_SAFE_INTEGER ? 0 : minConfirmations,
              previousConfirmations: maxPrevConfirmations,
              slotNumber: canonicalSlotNumber,
              instructionIndex: input.outputs[0]?.instructionIndex ?? 0,
              commitmentLevel,
              executionSucceeded: allExecutionSucceeded && input.outputs.length > 0,
              transferKind: input.outputs[0]?.transferKind ?? "native_direct",
              isReorged: anyReorg,
              replacedByTxHash: replacedBy,
              doubleSpendConflict: anyDoubleSpend,
              referenceKey: observedRefKey,
              observedAtIso,
            },
          ];

    return {
      adapterKey: this.adapterKey,
      adapterVersion: this.adapterVersion,
      kind: "crypto",
      available,
      authenticityPassed: authenticityReasons.length === 0,
      authenticityReasonCodes: authenticityReasons,
      networkAndAssetValid: networkReasons.length === 0,
      networkAndAssetReasonCodes: networkReasons,
      recipientValid: recipientReasons.length === 0,
      recipientReasonCodes: recipientReasons,
      transferValid: transferReasons.length === 0 && input.outputs.length > 0,
      transferReasonCodes: transferReasons,
      observedEnvironment: input.environment,
      isSynthetic: input.isSyntheticObservation,
      observedAsset: input.assetCode,
      observedNetwork: input.network,
      observedChainId: null,
      observedRecipient: input.recipientAddress,
      observedReferenceKey: observedRefKey,
      observedFiatMinor: 0,
      observedCryptoAtomic: totalLamports,
      observedConfirmations: minConfirmations === Number.MAX_SAFE_INTEGER ? 0 : minConfirmations,
      previousConfirmations: maxPrevConfirmations,
      commitmentLevel,
      canonicalBlockHeight: null,
      canonicalBlockHash: null,
      canonicalSlotNumber,
      executionSucceeded: allExecutionSucceeded && input.outputs.length > 0,
      isReorged: anyReorg,
      replacedByTxHash: replacedBy,
      doubleSpendConflict: anyDoubleSpend,
      quoteExpiredBeforeFirstDetection: input.quoteExpiredBeforeFirstDetection,
      externalTxRefs: refs,
      providerStatus: commitmentLevel,
      sourceObservations: defaultObs,
      policyNotes: [
        "Native SOL SystemProgram transfer instruction (signature, instructionIndex) required; SPL tokens & fee/rent-only deltas rejected.",
        "Ed25519 does not support non-hardened public-key child derivation; watch-only address pools + unique Solana Pay referenceKeys are used.",
      ],
    };
  }
}
