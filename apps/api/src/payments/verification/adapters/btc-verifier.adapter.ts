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
 * Bitcoin (BTC) UTXO Specialized Verifier Adapter (`btc-ver-v2`).
 *
 * Chain-specific rules:
 * - Strict `(txHash, outputIndex)` UTXO identity tracking (supports legitimate multi-output aggregation).
 * - Strict Bech32/Base58 network-bound address validation (`bc1`/`1`/`3` on mainnet, `tb1`/`m`/`n`/`2` on testnet).
 * - Exact satoshi (10^8) integer arithmetic (never floating point).
 * - Explicit RBF replacement (`replacedByTxHash`), double-spend conflict, canonical block hash/height,
 *   and reorg detection.
 */
export class BtcVerifierAdapter {
  readonly adapterKey = "crypto_btc" as const;
  readonly adapterVersion = VERIFICATION_ADAPTER_VERSIONS.crypto_btc;

  normalize(input: CryptoAdapterInput, expectedAppEnv: string): NormalizedAdapterEvidence {
    const isLocalOrTest = expectedAppEnv === "local" || expectedAppEnv === "test";
    const authenticityReasons: string[] = [];
    const networkReasons: string[] = [];
    const recipientReasons: string[] = [];
    const transferReasons: string[] = [];

    const available = !input.providerUnavailable;
    if (!available) {
      authenticityReasons.push("BTC_NODE_OR_INDEXER_UNAVAILABLE");
    }

    if (!isLocalOrTest && input.isSyntheticObservation) {
      authenticityReasons.push("BTC_SYNTHETIC_OBSERVATION_REJECTED_IN_NON_LOCAL_ENV");
    }

    const validNetwork =
      input.network === CRYPTO_NETWORKS.BTC.mainnet ||
      input.network === CRYPTO_NETWORKS.BTC.testnet;
    if (input.assetCode !== "BTC") networkReasons.push("BTC_ADAPTER_ASSET_MISMATCH");
    if (!validNetwork) networkReasons.push(`BTC_INVALID_NETWORK:${input.network}`);

    const addrCheck = validateChainPublicAddress("BTC", input.network, input.recipientAddress);
    if (!addrCheck.valid) {
      recipientReasons.push(addrCheck.reasonCode ?? "BTC_INVALID_RECIPIENT_ADDRESS");
    }

    // Deduplicate UTXOs strictly by `(txHash, outputIndex)` so duplicate reports never double-count satoshis
    const seenUtxos = new Set<string>();
    let totalSatoshis = 0n;
    let minConfirmations = Number.MAX_SAFE_INTEGER;
    let maxPrevConfirmations = 0;
    let anyReorg = false;
    let replacedBy: string | null = null;
    let anyDoubleSpend = false;
    let allExecutionSucceeded = true;
    let canonicalBlockHeight: number | null = null;
    let canonicalBlockHash: string | null = null;
    const refs: string[] = [];

    for (const out of input.outputs) {
      const utxoKey = `${out.txHash.toLowerCase()}:${out.outputIndex}`;
      if (seenUtxos.has(utxoKey)) continue;
      seenUtxos.add(utxoKey);
      refs.push(utxoKey);

      if (!out.isNativeAsset || out.transferKind !== "native_direct") {
        transferReasons.push(`BTC_NON_NATIVE_OUTPUT_REJECTED:${out.transferKind}`);
      }
      if (out.recipientAddress.toLowerCase() !== input.recipientAddress.toLowerCase()) {
        recipientReasons.push(`BTC_OUTPUT_RECIPIENT_MISMATCH:${utxoKey}`);
      }
      if (!out.executionSucceeded) {
        allExecutionSucceeded = false;
        transferReasons.push(`BTC_TX_INVALID_OR_FAILED:${utxoKey}`);
      }
      if (out.amountAtomic <= 0n) {
        transferReasons.push(`BTC_ZERO_OR_NEGATIVE_OUTPUT:${utxoKey}`);
      }
      totalSatoshis += out.amountAtomic;
      minConfirmations = Math.min(minConfirmations, out.confirmations);
      maxPrevConfirmations = Math.max(maxPrevConfirmations, out.previousConfirmations ?? 0);
      if (out.isReorged) anyReorg = true;
      if (out.replacedByTxHash) replacedBy = out.replacedByTxHash;
      if (out.doubleSpendConflict) anyDoubleSpend = true;
      if (out.blockHeight && canonicalBlockHeight === null) canonicalBlockHeight = out.blockHeight;
      if (out.blockHash && canonicalBlockHash === null) canonicalBlockHash = out.blockHash;
    }

    if (input.outputs.length === 0) {
      minConfirmations = 0;
      if (available) transferReasons.push("BTC_NO_MATCHING_UTXO_OBSERVED");
    }

    const observedAtIso = new Date().toISOString();
    const defaultObs: IndependentSourceObservation[] =
      input.independentObservations && input.independentObservations.length > 0
        ? input.independentObservations
        : [
            {
              sourceProviderKey: input.outputs[0]?.sourceProviderKey ?? "btc_watcher_primary",
              upstreamOperatorId:
                input.outputs[0]?.upstreamOperatorId ?? "btc_primary_node_operator",
              environment: input.environment,
              isSynthetic: input.isSyntheticObservation,
              externalTxRef: refs.join(",") || "none",
              observedStatus: !available
                ? "unavailable"
                : minConfirmations >= 2
                  ? "finalized"
                  : minConfirmations >= 1
                    ? "confirmed"
                    : "pending",
              observedRecipient: input.recipientAddress,
              observedAmount: totalSatoshis.toString(),
              observedAsset: "BTC",
              observedNetwork: input.network,
              confirmations: minConfirmations,
              previousConfirmations: maxPrevConfirmations,
              blockHeight: canonicalBlockHeight,
              blockHash: canonicalBlockHash,
              executionSucceeded: allExecutionSucceeded && input.outputs.length > 0,
              transferKind: input.outputs[0]?.transferKind ?? "native_direct",
              isReorged: anyReorg,
              replacedByTxHash: replacedBy,
              doubleSpendConflict: anyDoubleSpend,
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
      observedReferenceKey: null,
      observedFiatMinor: 0,
      observedCryptoAtomic: totalSatoshis,
      observedConfirmations: minConfirmations === Number.MAX_SAFE_INTEGER ? 0 : minConfirmations,
      previousConfirmations: maxPrevConfirmations,
      commitmentLevel:
        minConfirmations >= 2 ? "finalized" : minConfirmations >= 1 ? "confirmed" : "unconfirmed",
      canonicalBlockHeight,
      canonicalBlockHash,
      canonicalSlotNumber: null,
      executionSucceeded: allExecutionSucceeded && input.outputs.length > 0,
      isReorged: anyReorg,
      replacedByTxHash: replacedBy,
      doubleSpendConflict: anyDoubleSpend,
      quoteExpiredBeforeFirstDetection: input.quoteExpiredBeforeFirstDetection,
      externalTxRefs: refs,
      providerStatus: minConfirmations >= 2 ? "finalized" : "pending",
      sourceObservations: defaultObs,
      policyNotes: [
        "UTXO outputs deduplicated strictly by (txHash, outputIndex).",
        "0-confirmation mempool transactions never authorize settlement.",
      ],
    };
  }
}
