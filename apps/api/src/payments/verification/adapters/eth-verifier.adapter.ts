import {
  CRYPTO_NETWORKS,
  ETH_CHAIN_IDS,
  validateChainPublicAddress,
  VERIFICATION_ADAPTER_VERSIONS,
} from "@retro-social/shared";
import type {
  CryptoAdapterInput,
  IndependentSourceObservation,
  NormalizedAdapterEvidence,
} from "../verification.types.js";

/**
 * Ethereum (ETH) Native Specialized Verifier Adapter (`eth-ver-v2`).
 *
 * Chain-specific rules (explicitly documented in Decision Register):
 * - Strict `chainId` enforcement (`1` for `ethereum_mainnet`, `11155111` for `ethereum_sepolia`).
 * - Native ETH direct transfers ONLY (`transferKind === "native_direct"`, `isNativeAsset === true`).
 * - `allowInternalContractTransfers = false`: internal smart-contract ETH transfers and ERC-20
 *   token transfers are explicitly rejected (never silently credited).
 * - Exact wei (10^18) BigInt arithmetic, canonical transaction receipt (`executionSucceeded === true`),
 *   reverted transaction rejection, and `safe`/`finalized` finality depth verification.
 */
export class EthVerifierAdapter {
  readonly adapterKey = "crypto_eth" as const;
  readonly adapterVersion = VERIFICATION_ADAPTER_VERSIONS.crypto_eth;
  readonly allowInternalContractTransfers = false as const;

  normalize(input: CryptoAdapterInput, expectedAppEnv: string): NormalizedAdapterEvidence {
    const isLocalOrTest = expectedAppEnv === "local" || expectedAppEnv === "test";
    const authenticityReasons: string[] = [];
    const networkReasons: string[] = [];
    const recipientReasons: string[] = [];
    const transferReasons: string[] = [];

    const available = !input.providerUnavailable;
    if (!available) {
      authenticityReasons.push("ETH_RPC_PROVIDER_UNAVAILABLE");
    }

    if (!isLocalOrTest && input.isSyntheticObservation) {
      authenticityReasons.push("ETH_SYNTHETIC_OBSERVATION_REJECTED_IN_NON_LOCAL_ENV");
    }

    const expectedChainId =
      input.network === CRYPTO_NETWORKS.ETH.mainnet
        ? ETH_CHAIN_IDS.ethereum_mainnet
        : input.network === CRYPTO_NETWORKS.ETH.testnet
          ? ETH_CHAIN_IDS.ethereum_sepolia
          : null;

    if (input.assetCode !== "ETH") networkReasons.push("ETH_ADAPTER_ASSET_MISMATCH");
    if (expectedChainId === null) networkReasons.push(`ETH_INVALID_NETWORK:${input.network}`);

    const addrCheck = validateChainPublicAddress("ETH", input.network, input.recipientAddress);
    if (!addrCheck.valid) {
      recipientReasons.push(addrCheck.reasonCode ?? "ETH_INVALID_RECIPIENT_ADDRESS");
    }

    const seenTxs = new Set<string>();
    let totalWei = 0n;
    let minConfirmations = Number.MAX_SAFE_INTEGER;
    let maxPrevConfirmations = 0;
    let anyReorg = false;
    let replacedBy: string | null = null;
    let anyDoubleSpend = false;
    let allExecutionSucceeded = true;
    let observedChainId: number | null = expectedChainId;
    let commitmentLevel: NormalizedAdapterEvidence["commitmentLevel"] = "unconfirmed";
    let canonicalBlockHeight: number | null = null;
    let canonicalBlockHash: string | null = null;
    const refs: string[] = [];

    for (const out of input.outputs) {
      const txKey = `${out.txHash.toLowerCase()}:${out.outputIndex}`;
      if (seenTxs.has(txKey)) continue;
      seenTxs.add(txKey);
      refs.push(txKey);

      if (out.chainId !== undefined && out.chainId !== null) {
        observedChainId = out.chainId;
        if (expectedChainId !== null && out.chainId !== expectedChainId) {
          networkReasons.push(
            `ETH_CHAIN_ID_MISMATCH:expected=${expectedChainId},got=${out.chainId}`,
          );
        }
      } else if (!isLocalOrTest) {
        networkReasons.push("ETH_MISSING_CHAIN_ID_EVIDENCE");
      }

      if (out.transferKind === "internal_contract") {
        transferReasons.push("ETH_INTERNAL_CONTRACT_TRANSFER_REJECTED_BY_POLICY");
      } else if (out.transferKind === "token_transfer" || !out.isNativeAsset) {
        transferReasons.push("ETH_ERC20_OR_NON_NATIVE_TOKEN_REJECTED");
      } else if (out.transferKind === "fee_or_rent_only") {
        transferReasons.push("ETH_FEE_ONLY_TX_REJECTED");
      }

      if (out.recipientAddress.toLowerCase() !== input.recipientAddress.toLowerCase()) {
        recipientReasons.push(`ETH_RECIPIENT_MISMATCH:${txKey}`);
      }

      if (!out.executionSucceeded) {
        allExecutionSucceeded = false;
        transferReasons.push(`ETH_RECEIPT_EXECUTION_REVERTED:${txKey}`);
      }

      if (out.amountAtomic <= 0n) {
        transferReasons.push(`ETH_ZERO_VALUE_TRANSFER:${txKey}`);
      }

      totalWei += out.amountAtomic;
      minConfirmations = Math.min(minConfirmations, out.confirmations);
      maxPrevConfirmations = Math.max(maxPrevConfirmations, out.previousConfirmations ?? 0);
      if (out.isReorged) anyReorg = true;
      if (out.replacedByTxHash) replacedBy = out.replacedByTxHash;
      if (out.doubleSpendConflict) anyDoubleSpend = true;
      if (out.blockHeight && canonicalBlockHeight === null) canonicalBlockHeight = out.blockHeight;
      if (out.blockHash && canonicalBlockHash === null) canonicalBlockHash = out.blockHash;
      if (out.commitmentLevel) {
        commitmentLevel = out.commitmentLevel;
      } else if (out.confirmations >= 12) {
        commitmentLevel = "finalized";
      } else if (out.confirmations >= 1) {
        commitmentLevel = "confirmed";
      }
    }

    if (input.outputs.length === 0) {
      minConfirmations = 0;
      if (available) transferReasons.push("ETH_NO_NATIVE_TRANSFER_OBSERVED");
    }

    const observedAtIso = new Date().toISOString();
    const defaultObs: IndependentSourceObservation[] =
      input.independentObservations && input.independentObservations.length > 0
        ? input.independentObservations
        : [
            {
              sourceProviderKey: input.outputs[0]?.sourceProviderKey ?? "eth_rpc_primary",
              upstreamOperatorId:
                input.outputs[0]?.upstreamOperatorId ?? "eth_primary_rpc_operator",
              environment: input.environment,
              isSynthetic: input.isSyntheticObservation,
              externalTxRef: refs.join(",") || "none",
              observedStatus: !available
                ? "unavailable"
                : commitmentLevel === "finalized" || commitmentLevel === "safe"
                  ? "finalized"
                  : minConfirmations >= 1
                    ? "confirmed"
                    : "pending",
              observedRecipient: input.recipientAddress.toLowerCase(),
              observedAmount: totalWei.toString(),
              observedAsset: "ETH",
              observedNetwork: input.network,
              chainId: observedChainId,
              confirmations: minConfirmations === Number.MAX_SAFE_INTEGER ? 0 : minConfirmations,
              previousConfirmations: maxPrevConfirmations,
              blockHeight: canonicalBlockHeight,
              blockHash: canonicalBlockHash,
              commitmentLevel,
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
      observedChainId,
      observedRecipient: input.recipientAddress.toLowerCase(),
      observedReferenceKey: null,
      observedFiatMinor: 0,
      observedCryptoAtomic: totalWei,
      observedConfirmations: minConfirmations === Number.MAX_SAFE_INTEGER ? 0 : minConfirmations,
      previousConfirmations: maxPrevConfirmations,
      commitmentLevel,
      canonicalBlockHeight,
      canonicalBlockHash,
      canonicalSlotNumber: null,
      executionSucceeded: allExecutionSucceeded && input.outputs.length > 0,
      isReorged: anyReorg,
      replacedByTxHash: replacedBy,
      doubleSpendConflict: anyDoubleSpend,
      quoteExpiredBeforeFirstDetection: input.quoteExpiredBeforeFirstDetection,
      externalTxRefs: refs,
      providerStatus: commitmentLevel,
      sourceObservations: defaultObs,
      policyNotes: [
        "Strict EIP-155 chainId validation enforced (mainnet=1, sepolia=11155111).",
        "allowInternalContractTransfers=false: internal smart-contract ETH transfers & ERC-20 tokens are explicitly rejected.",
      ],
    };
  }
}
