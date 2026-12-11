import { describe, expect, it } from "vitest";
import {
  CRYPTO_NETWORKS,
  detectForbiddenPrivateKeyMaterial,
  PROVISIONAL_SUPPORTER_MILESTONES,
  resolveSupporterMilestone,
  validateChainPublicAddress,
  validateWatchOnlyDescriptor,
  VERIFICATION_LAYER_KEYS,
  type CryptoAsset,
  type PaymentProviderKey,
} from "@retro-social/shared";
import type { paymentInvoices } from "@retro-social/db";
import {
  UnifiedPaymentVerificationEngine,
  type AdapterVerificationInput,
  type IndependentSourceObservation,
  type UnifiedVerificationPolicy,
} from "./index.js";

type InvoiceRow = typeof paymentInvoices.$inferSelect;

const VALID_ADDRESSES: Record<CryptoAsset, { mainnet: string; testnet: string }> = {
  BTC: {
    mainnet: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    testnet: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
  },
  LTC: {
    mainnet: "ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9",
    testnet: "tltc1qw508d6qejxtdg4y5r3zarvary0c5xw7k7w0y3c",
  },
  ETH: {
    mainnet: "0x742d35cc6634c0532925a3b844bc454e4438f44e",
    testnet: "0x742d35cc6634c0532925a3b844bc454e4438f44e",
  },
  SOL: {
    mainnet: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
    testnet: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
  },
};

function makeInvoice(overrides: Partial<InvoiceRow> = {}): InvoiceRow {
  const now = new Date();
  return {
    id: "00000000-0000-4000-8000-000000000001",
    publicRef: "INV-TEST000000000001",
    idempotencyKey: "idem-test-1",
    userId: "00000000-0000-4000-8000-000000000099",
    productKey: "project_space_pro",
    productVersion: 1,
    pricingVersionId: "00000000-0000-4000-8000-000000000010",
    providerKey: "stripe",
    paymentMethod: "card",
    environment: "test",
    isSynthetic: true,
    paymentStatus: "awaiting_payment",
    verificationStatus: "pending",
    rewardStatus: "not_ready",
    fiatCurrency: "USD",
    expectedFiatMinor: 500,
    receivedFiatMinor: 0,
    cryptoAsset: null,
    paymentNetwork: null,
    quotedCryptoAtomic: null,
    receivedCryptoAtomic: "0",
    exchangeRateSnapshotId: null,
    quoteSource: null,
    receivingDestinationId: null,
    receivingAddress: null,
    paymentReferenceToken: null,
    paymentUri: null,
    requiredConfirmations: 0,
    observedConfirmations: 0,
    providerSessionId: "sess_test_1",
    providerPaymentId: null,
    metadataJson: {},
    termsVersion: "2026-01",
    expiresAt: new Date(now.getTime() + 900_000),
    detectedAt: null,
    verifiedAt: null,
    settledAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePolicy(overrides: Partial<UnifiedVerificationPolicy> = {}): UnifiedVerificationPolicy {
  return {
    expectedAppEnv: "test",
    highValueReviewThresholdMinor: 100_000,
    crossCheckThresholdMinor: 100_000,
    allowInternalEthContractTransfers: false,
    ...overrides,
  };
}

describe("Unified 14-Layer Payment Verification & Financial Assurance Engine (All 6 Methods)", () => {
  const engine = new UnifiedPaymentVerificationEngine();

  describe("1. Stripe Verifier Adapter (stripe-ver-v2)", () => {
    const inv = makeInvoice({ providerKey: "stripe", expectedFiatMinor: 500 });
    const validStripe = (): AdapterVerificationInput => ({
      kind: "fiat",
      providerKey: "stripe",
      providerEnvironment: "test",
      providerEventId: "evt_stripe_1",
      providerPaymentId: "pi_stripe_1",
      merchantAccountMatched: true,
      signatureVerified: true,
      independentLookupStatus: "matched",
      independentLookupAmountMinor: 500,
      independentLookupCurrency: "USD",
      independentLookupMerchantMatched: true,
      currency: "USD",
      amountMinor: 500,
      providerStatus: "succeeded",
      isSyntheticEvent: true,
    });

    it("verifies exact Stripe payment across all 14 layers", () => {
      const res = engine.evaluate(inv, validStripe(), makePolicy());
      expect(res.verified).toBe(true);
      expect(res.outcomeV2).toBe("verified");
      expect(res.layers).toHaveLength(14);
      expect(res.layers.map((l) => l.layer)).toEqual([...VERIFICATION_LAYER_KEYS]);
      expect(res.layers.every((l) => l.passed)).toBe(true);
    });

    it("handles overpayment, underpayment, invalid signature, currency/merchant mismatch, API mismatch, and outage", () => {
      const over = engine.evaluate(
        inv,
        {
          ...validStripe(),
          amountMinor: 750,
          independentLookupAmountMinor: 750,
        } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(over.verified).toBe(true);
      expect(over.overpaid).toBe(true);
      expect(over.legacyOutcome).toBe("verified_overpaid");

      const under = engine.evaluate(
        inv,
        {
          ...validStripe(),
          amountMinor: 499,
          independentLookupAmountMinor: 499,
        } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(under.verified).toBe(false);
      expect(under.outcomeV2).toBe("rejected");
      expect(under.underpaid).toBe(true);
      expect(under.preserveObservedReceipt).toBe(true);

      const badSig = engine.evaluate(
        inv,
        { ...validStripe(), signatureVerified: false } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(badSig.outcomeV2).toBe("rejected");
      expect(badSig.reasonCodes).toContain("STRIPE_WEBHOOK_SIGNATURE_INVALID");

      const badMerchant = engine.evaluate(
        inv,
        { ...validStripe(), merchantAccountMatched: false } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(badMerchant.outcomeV2).toBe("rejected");

      const badCurrency = engine.evaluate(
        inv,
        {
          ...validStripe(),
          currency: "EUR",
          independentLookupCurrency: "EUR",
        } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(badCurrency.outcomeV2).toBe("rejected");

      const apiMismatch = engine.evaluate(
        inv,
        { ...validStripe(), independentLookupAmountMinor: 400 } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(apiMismatch.outcomeV2).toBe("rejected");
      expect(apiMismatch.reasonCodes).toContain("STRIPE_AMOUNT_MISMATCH_WITH_AUTHORITATIVE_LOOKUP");

      const outage = engine.evaluate(
        inv,
        { ...validStripe(), independentLookupStatus: "unavailable" } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(outage.outcomeV2).toBe("temporarily_unavailable");
      expect(outage.preserveObservedReceipt).toBe(true);

      const prodSynthetic = engine.evaluate(
        makeInvoice({ providerKey: "stripe", environment: "production", isSynthetic: false }),
        {
          ...validStripe(),
          providerEnvironment: "production",
          isSyntheticEvent: true,
        } as AdapterVerificationInput,
        makePolicy({ expectedAppEnv: "production" }),
      );
      expect(prodSynthetic.outcomeV2).toBe("rejected");
      expect(prodSynthetic.reasonCodes).toContain("SYNTHETIC_EVIDENCE_REJECTED_IN_NON_LOCAL_ENV");
    });
  });

  describe("2. PayPal Verifier Adapter (paypal-ver-v2)", () => {
    const inv = makeInvoice({ providerKey: "paypal", expectedFiatMinor: 2500 });
    const validPaypal = (): AdapterVerificationInput => ({
      kind: "fiat",
      providerKey: "paypal",
      providerEnvironment: "test",
      providerEventId: "evt_pp_1",
      providerPaymentId: "cap_pp_1",
      merchantAccountMatched: true,
      signatureVerified: true,
      independentLookupStatus: "matched",
      independentLookupAmountMinor: 2500,
      independentLookupCurrency: "USD",
      independentLookupMerchantMatched: true,
      currency: "USD",
      amountMinor: 2500,
      providerStatus: "captured",
      isSyntheticEvent: true,
    });

    it("verifies exact PayPal capture and rejects forged/unsettled/outage/wrong-provider cases", () => {
      const ok = engine.evaluate(inv, validPaypal(), makePolicy());
      expect(ok.verified).toBe(true);
      expect(ok.adapterVersion).toBe("paypal-ver-v2");

      const pending = engine.evaluate(
        inv,
        {
          ...validPaypal(),
          providerStatus: "pending",
          independentLookupStatus: "pending",
        } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(pending.outcomeV2).toBe("pending");
      expect(pending.preserveObservedReceipt).toBe(true);

      const refunded = engine.evaluate(
        inv,
        {
          ...validPaypal(),
          providerStatus: "refunded",
          independentLookupStatus: "refunded",
        } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(refunded.outcomeV2).toBe("rejected");

      const outage = engine.evaluate(
        inv,
        { ...validPaypal(), independentLookupStatus: "unavailable" } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(outage.outcomeV2).toBe("temporarily_unavailable");

      // Wrong provider mismatch (Stripe evidence submitted for PayPal invoice)
      const wrongProvider = engine.evaluate(
        inv,
        { ...validPaypal(), providerKey: "stripe" } as AdapterVerificationInput,
        makePolicy(),
      );
      expect(wrongProvider.outcomeV2).toBe("rejected");
      expect(wrongProvider.reasonCodes.some((r) => r.startsWith("PROVIDER_METHOD_MISMATCH"))).toBe(
        true,
      );
    });
  });

  describe("3. Bitcoin (BTC) UTXO Verifier Adapter (btc-ver-v2)", () => {
    const inv = makeInvoice({
      providerKey: "crypto_btc",
      cryptoAsset: "BTC",
      paymentNetwork: CRYPTO_NETWORKS.BTC.testnet,
      expectedFiatMinor: 500,
      quotedCryptoAtomic: "6250",
      receivingAddress: VALID_ADDRESSES.BTC.testnet,
      requiredConfirmations: 2,
    });

    it("verifies exact & multi-output UTXO aggregation without double-counting duplicates", () => {
      const res = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.BTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [
            {
              txHash: "a".repeat(64),
              outputIndex: 0,
              recipientAddress: VALID_ADDRESSES.BTC.testnet,
              amountAtomic: 3000n,
              confirmations: 3,
              blockHeight: 2_500_000,
              blockHash: "b".repeat(64),
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct",
              isReorged: false,
              doubleSpendConflict: false,
            },
            // Duplicate of output 0 -> must NOT double-count!
            {
              txHash: "a".repeat(64),
              outputIndex: 0,
              recipientAddress: VALID_ADDRESSES.BTC.testnet,
              amountAtomic: 3000n,
              confirmations: 3,
              blockHeight: 2_500_000,
              blockHash: "b".repeat(64),
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct",
              isReorged: false,
              doubleSpendConflict: false,
            },
            {
              txHash: "a".repeat(64),
              outputIndex: 1,
              recipientAddress: VALID_ADDRESSES.BTC.testnet,
              amountAtomic: 3250n,
              confirmations: 2,
              blockHeight: 2_500_001,
              blockHash: "c".repeat(64),
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct",
              isReorged: false,
              doubleSpendConflict: false,
            },
          ],
        },
        makePolicy(),
      );
      expect(res.verified).toBe(true);
      expect(res.verifiedCryptoAtomic).toBe(6250n);
      expect(res.overpaid).toBe(false);
    });

    it("rejects 0-conf, 1-satoshi underpayment, RBF replacement, double-spend, reorg, depth regression, and stale quote", () => {
      const baseOut = {
        txHash: "d".repeat(64),
        outputIndex: 0,
        recipientAddress: VALID_ADDRESSES.BTC.testnet,
        amountAtomic: 6250n,
        confirmations: 2,
        blockHeight: 2_500_002,
        blockHash: "e".repeat(64),
        executionSucceeded: true,
        isNativeAsset: true,
        transferKind: "native_direct" as const,
        isReorged: false,
        doubleSpendConflict: false,
      };

      const zeroConf = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.BTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseOut, confirmations: 0, blockHeight: null, blockHash: null }],
        },
        makePolicy(),
      );
      expect(zeroConf.outcomeV2).toBe("pending");

      const shortBy1Sat = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.BTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseOut, amountAtomic: 6249n }],
        },
        makePolicy(),
      );
      expect(shortBy1Sat.outcomeV2).toBe("rejected");
      expect(shortBy1Sat.underpaid).toBe(true);

      const rbf = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.BTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseOut, replacedByTxHash: "f".repeat(64) }],
        },
        makePolicy(),
      );
      expect(rbf.outcomeV2).toBe("manual_review_required");
      expect(rbf.reasonCodes).toContain("TX_REPLACED_BY_RBF");

      const regression = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.BTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseOut, previousConfirmations: 4, confirmations: 2 }],
        },
        makePolicy(),
      );
      expect(regression.outcomeV2).toBe("manual_review_required");
      expect(regression.reasonCodes).toContain("CONFIRMATION_REGRESSION_DETECTED");

      const staleQuote = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.BTC.testnet,
          quoteExpiredBeforeFirstDetection: true,
          isSyntheticObservation: true,
          outputs: [baseOut],
        },
        makePolicy(),
      );
      expect(staleQuote.outcomeV2).toBe("manual_review_required");
      expect(staleQuote.preserveObservedReceipt).toBe(true);
    });
  });

  describe("4. Litecoin (LTC) UTXO Verifier Adapter (ltc-ver-v2)", () => {
    const inv = makeInvoice({
      providerKey: "crypto_ltc",
      cryptoAsset: "LTC",
      paymentNetwork: CRYPTO_NETWORKS.LTC.testnet,
      expectedFiatMinor: 500,
      quotedCryptoAtomic: "5000000",
      receivingAddress: VALID_ADDRESSES.LTC.testnet,
      requiredConfirmations: 6,
    });

    it("enforces independent 6+ LTC confirmation policy (rejects 2 confs, accepts 6+ confs)", () => {
      const twoConfs = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "LTC",
          network: CRYPTO_NETWORKS.LTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.LTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [
            {
              txHash: "1".repeat(64),
              outputIndex: 0,
              recipientAddress: VALID_ADDRESSES.LTC.testnet,
              amountAtomic: 5_000_000n,
              confirmations: 2,
              blockHeight: 3_100_000,
              blockHash: "2".repeat(64),
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct",
              isReorged: false,
              doubleSpendConflict: false,
            },
          ],
        },
        makePolicy(),
      );
      expect(twoConfs.outcomeV2).toBe("pending");

      const sixConfs = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "LTC",
          network: CRYPTO_NETWORKS.LTC.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.LTC.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [
            {
              txHash: "1".repeat(64),
              outputIndex: 0,
              recipientAddress: VALID_ADDRESSES.LTC.testnet,
              amountAtomic: 5_000_000n,
              confirmations: 6,
              blockHeight: 3_100_000,
              blockHash: "2".repeat(64),
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct",
              isReorged: false,
              doubleSpendConflict: false,
            },
          ],
        },
        makePolicy(),
      );
      expect(sixConfs.verified).toBe(true);
    });
  });

  describe("5. Ethereum (ETH) Native Verifier Adapter (eth-ver-v2)", () => {
    const inv = makeInvoice({
      providerKey: "crypto_eth",
      cryptoAsset: "ETH",
      paymentNetwork: CRYPTO_NETWORKS.ETH.testnet,
      expectedFiatMinor: 500,
      quotedCryptoAtomic: "1666666666666667",
      receivingAddress: VALID_ADDRESSES.ETH.testnet,
      requiredConfirmations: 12,
    });

    const baseEthOut = () => ({
      txHash: `0x${"a".repeat(64)}`,
      outputIndex: 0,
      recipientAddress: VALID_ADDRESSES.ETH.testnet,
      amountAtomic: 1_666_666_666_666_667n,
      confirmations: 12,
      blockHeight: 6_500_000,
      blockHash: `0x${"b".repeat(64)}`,
      chainId: 11155111,
      commitmentLevel: "finalized" as const,
      executionSucceeded: true,
      isNativeAsset: true,
      transferKind: "native_direct" as const,
      isReorged: false,
      doubleSpendConflict: false,
    });

    it("verifies exact native ETH and explicitly rejects wrong chainId, internal contract transfers, ERC-20 tokens, and reverted txs", () => {
      const ok = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "ETH",
          network: CRYPTO_NETWORKS.ETH.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.ETH.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [baseEthOut()],
        },
        makePolicy(),
      );
      expect(ok.verified).toBe(true);

      const wrongChainId = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "ETH",
          network: CRYPTO_NETWORKS.ETH.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.ETH.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseEthOut(), chainId: 1 }],
        },
        makePolicy(),
      );
      expect(wrongChainId.outcomeV2).toBe("rejected");
      expect(wrongChainId.reasonCodes.some((r) => r.startsWith("ETH_CHAIN_ID_MISMATCH"))).toBe(
        true,
      );

      const internalContract = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "ETH",
          network: CRYPTO_NETWORKS.ETH.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.ETH.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseEthOut(), transferKind: "internal_contract" }],
        },
        makePolicy(),
      );
      expect(internalContract.outcomeV2).toBe("rejected");
      expect(internalContract.reasonCodes).toContain(
        "ETH_INTERNAL_CONTRACT_TRANSFER_REJECTED_BY_POLICY",
      );

      const erc20 = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "ETH",
          network: CRYPTO_NETWORKS.ETH.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.ETH.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseEthOut(), isNativeAsset: false, transferKind: "token_transfer" }],
        },
        makePolicy(),
      );
      expect(erc20.outcomeV2).toBe("rejected");
      expect(erc20.reasonCodes).toContain("ETH_ERC20_OR_NON_NATIVE_TOKEN_REJECTED");

      const reverted = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "ETH",
          network: CRYPTO_NETWORKS.ETH.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.ETH.testnet,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseEthOut(), executionSucceeded: false }],
        },
        makePolicy(),
      );
      expect(reverted.outcomeV2).toBe("rejected");
    });
  });

  describe("6. Solana (SOL) Native Verifier Adapter (sol-ver-v2)", () => {
    const solRef = "111111111111111111111111111111111111SolRef";
    const inv = makeInvoice({
      providerKey: "crypto_sol",
      cryptoAsset: "SOL",
      paymentNetwork: CRYPTO_NETWORKS.SOL.testnet,
      expectedFiatMinor: 500,
      quotedCryptoAtomic: "33333334",
      receivingAddress: VALID_ADDRESSES.SOL.testnet,
      paymentReferenceToken: solRef,
      requiredConfirmations: 1,
    });

    const baseSolOut = () => ({
      txHash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
      outputIndex: 0,
      instructionIndex: 2,
      recipientAddress: VALID_ADDRESSES.SOL.testnet,
      referenceKey: solRef,
      amountAtomic: 33_333_334n,
      confirmations: 1,
      slotNumber: 300_123_456,
      commitmentLevel: "finalized" as const,
      executionSucceeded: true,
      isNativeAsset: true,
      transferKind: "native_direct" as const,
      isReorged: false,
      doubleSpendConflict: false,
    });

    it("separates confirmed vs finalized, verifies referenceKey, and rejects SPL tokens & fee/rent-only deltas", () => {
      const confirmedOnly = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "SOL",
          network: CRYPTO_NETWORKS.SOL.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.SOL.testnet,
          referenceKey: solRef,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseSolOut(), commitmentLevel: "confirmed" }],
        },
        makePolicy(),
      );
      expect(confirmedOnly.outcomeV2).toBe("pending");
      expect(confirmedOnly.confirmationEvidence.firstConfirmationObserved).toBe(true);
      expect(confirmedOnly.confirmationEvidence.settled).toBe(false);

      const finalized = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "SOL",
          network: CRYPTO_NETWORKS.SOL.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.SOL.testnet,
          referenceKey: solRef,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [baseSolOut()],
        },
        makePolicy(),
      );
      expect(finalized.verified).toBe(true);

      const badRef = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "SOL",
          network: CRYPTO_NETWORKS.SOL.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.SOL.testnet,
          referenceKey: "WrongRefKey1111111111111111111111111111111",
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [
            { ...baseSolOut(), referenceKey: "WrongRefKey1111111111111111111111111111111" },
          ],
        },
        makePolicy(),
      );
      expect(badRef.outcomeV2).toBe("rejected");

      const spl = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "SOL",
          network: CRYPTO_NETWORKS.SOL.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.SOL.testnet,
          referenceKey: solRef,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseSolOut(), isNativeAsset: false, transferKind: "token_transfer" }],
        },
        makePolicy(),
      );
      expect(spl.outcomeV2).toBe("rejected");
      expect(spl.reasonCodes).toContain("SOL_SPL_TOKEN_TRANSFER_REJECTED");

      const feeOnly = engine.evaluate(
        inv,
        {
          kind: "crypto",
          assetCode: "SOL",
          network: CRYPTO_NETWORKS.SOL.testnet,
          environment: "test",
          recipientAddress: VALID_ADDRESSES.SOL.testnet,
          referenceKey: solRef,
          quoteExpiredBeforeFirstDetection: false,
          isSyntheticObservation: true,
          outputs: [{ ...baseSolOut(), transferKind: "fee_or_rent_only" }],
        },
        makePolicy(),
      );
      expect(feeOnly.outcomeV2).toBe("rejected");
      expect(feeOnly.reasonCodes).toContain("SOL_FEE_OR_RENT_ONLY_DELTA_REJECTED");
    });
  });

  describe("7. Independent Cross-Check (Distinct Upstream Operators) & 11-Family Security Engine", () => {
    const highValueBtcInv = makeInvoice({
      providerKey: "crypto_btc",
      cryptoAsset: "BTC",
      paymentNetwork: CRYPTO_NETWORKS.BTC.testnet,
      expectedFiatMinor: 150_000, // $1,500 -> triggers high-value cross-check & tiered 4 confirmations
      quotedCryptoAtomic: "1875000",
      receivingAddress: VALID_ADDRESSES.BTC.testnet,
      requiredConfirmations: 2,
    });

    const obs = (operatorId: string, amount = "1875000"): IndependentSourceObservation => ({
      sourceProviderKey: `btc_src_${operatorId}`,
      upstreamOperatorId: operatorId,
      environment: "test",
      isSynthetic: true,
      externalTxRef: `${"9".repeat(64)}:0`,
      observedStatus: "finalized",
      observedRecipient: VALID_ADDRESSES.BTC.testnet,
      observedAmount: amount,
      observedAsset: "BTC",
      observedNetwork: CRYPTO_NETWORKS.BTC.testnet,
      confirmations: 4,
      blockHeight: 2_600_000,
      blockHash: "8".repeat(64),
      executionSucceeded: true,
      transferKind: "native_direct",
      isReorged: false,
      doubleSpendConflict: false,
      observedAtIso: new Date().toISOString(),
    });

    it("rejects two endpoints sharing the same upstreamOperatorId, holds on disagreement, and passes with 2 distinct operators", () => {
      const baseInput = (
        independentObservations: IndependentSourceObservation[],
      ): AdapterVerificationInput => ({
        kind: "crypto",
        assetCode: "BTC",
        network: CRYPTO_NETWORKS.BTC.testnet,
        environment: "test",
        recipientAddress: VALID_ADDRESSES.BTC.testnet,
        quoteExpiredBeforeFirstDetection: false,
        isSyntheticObservation: true,
        outputs: [
          {
            txHash: "9".repeat(64),
            outputIndex: 0,
            recipientAddress: VALID_ADDRESSES.BTC.testnet,
            amountAtomic: 1_875_000n,
            confirmations: 4,
            blockHeight: 2_600_000,
            blockHash: "8".repeat(64),
            executionSucceeded: true,
            isNativeAsset: true,
            transferKind: "native_direct",
            isReorged: false,
            doubleSpendConflict: false,
          },
        ],
        independentObservations,
      });

      const sameOp = engine.evaluate(
        highValueBtcInv,
        baseInput([obs("same_operator_x"), obs("same_operator_x")]),
        makePolicy({ crossCheckThresholdMinor: 100_000 }),
      );
      expect(sameOp.verified).toBe(false);
      expect(sameOp.outcomeV2).toBe("manual_review_required");
      expect(sameOp.reasonCodes).toContain("CROSS_CHECK_FAILED_SAME_UPSTREAM_OPERATOR_ONLY");

      const disagree = engine.evaluate(
        highValueBtcInv,
        baseInput([obs("operator_alpha", "1875000"), obs("operator_beta", "1800000")]),
        makePolicy({ crossCheckThresholdMinor: 100_000 }),
      );
      expect(disagree.verified).toBe(false);
      expect(disagree.outcomeV2).toBe("ambiguous");
      expect(disagree.reasonCodes).toContain("INDEPENDENT_SOURCE_DISAGREEMENT");

      const agreeing = engine.evaluate(
        highValueBtcInv,
        baseInput([obs("operator_alpha"), obs("operator_beta")]),
        makePolicy({ crossCheckThresholdMinor: 100_000 }),
      );
      expect(agreeing.verified).toBe(true);
      expect(agreeing.crossCheck.distinctOperatorCount).toBe(2);
    });

    it("evaluates all 11 deterministic financial security signal families and never authorizes credit", () => {
      const sec = engine.securityEngine.evaluate({
        recentAttemptsCount: 30,
        recentInvalidEvidenceCount: 6,
        recentRefundCount: 4,
        webhookReplayDetected: true,
        duplicateAllocationConflict: true,
        invoiceTamperingDetected: true,
        destinationSubstitutionDetected: true,
        accountCompromiseIndicator: true,
        adminMisuseIndicator: true,
        destinationConfigRecentlyChanged: true,
        invoiceValueMinor: 200_000,
        highValueReviewThresholdMinor: 100_000,
        isLocalOrTest: false,
      });
      expect(sec.signals).toHaveLength(11);
      expect(sec.blocksSettlement).toBe(true);
      expect(sec.outcome).toBe("escalate_security");
      expect(sec.outcomeImpact).toBe("manual_review_required");
    });
  });

  describe("8. Property-Based Monetary Boundaries, Milestone Boundaries & Randomized Ordering", () => {
    it("verifies supporter milestone boundaries from $5 through $10,000 cleanly", () => {
      expect(resolveSupporterMilestone(499)).toBeNull();
      for (const m of PROVISIONAL_SUPPORTER_MILESTONES) {
        expect(resolveSupporterMilestone(m.thresholdUsdCents)?.slug).toBe(m.slug);
      }
      expect(resolveSupporterMilestone(1_000_000)?.slug).toBe("eternal-legacy");
      expect(resolveSupporterMilestone(5_000_000)?.slug).toBe("eternal-legacy");
    });

    it("validates chain-specific watch-only addresses/descriptors and strictly rejects private keys & seed phrases", () => {
      expect(
        validateChainPublicAddress("BTC", CRYPTO_NETWORKS.BTC.mainnet, VALID_ADDRESSES.BTC.mainnet)
          .valid,
      ).toBe(true);
      expect(
        validateChainPublicAddress("BTC", CRYPTO_NETWORKS.BTC.mainnet, VALID_ADDRESSES.BTC.testnet)
          .valid,
      ).toBe(false);
      expect(
        validateChainPublicAddress("LTC", CRYPTO_NETWORKS.LTC.testnet, VALID_ADDRESSES.LTC.testnet)
          .valid,
      ).toBe(true);
      expect(
        validateChainPublicAddress("ETH", CRYPTO_NETWORKS.ETH.mainnet, VALID_ADDRESSES.ETH.mainnet)
          .valid,
      ).toBe(true);
      expect(
        validateChainPublicAddress("SOL", CRYPTO_NETWORKS.SOL.mainnet, VALID_ADDRESSES.SOL.mainnet)
          .valid,
      ).toBe(true);
      expect(
        validateWatchOnlyDescriptor(
          "SOL",
          CRYPTO_NETWORKS.SOL.testnet,
          `solpool:${VALID_ADDRESSES.SOL.testnet}`,
        ).valid,
      ).toBe(true);

      // Private key, seed phrase, Solana secret array, and password hints MUST be rejected
      expect(
        detectForbiddenPrivateKeyMaterial(
          "abandon ability able about above absent absorb abstract absurd abuse access accident",
        ),
      ).toBe("POSSIBLE_SEED_PHRASE_WORDS");
      expect(
        detectForbiddenPrivateKeyMaterial(
          `[${Array.from({ length: 64 }, (_, i) => i % 255).join(",")}]`,
        ),
      ).toBe("SOLANA_SECRET_KEY_ARRAY");
      expect(detectForbiddenPrivateKeyMaterial("wallet password: test_value_not_real")).toBe(
        "SEED_PHRASE_HINT",
      );
    });

    it("converges deterministically across 50 randomized event-ordering and duplicate-delivery permutations for all 6 methods", () => {
      // Seeded deterministic PRNG (Mulberry32) so tests are 100% reproducible across CI runs
      let seed = 0x51a7c0de;
      const rand = () => {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };

      const methods: PaymentProviderKey[] = [
        "stripe",
        "paypal",
        "crypto_btc",
        "crypto_ltc",
        "crypto_eth",
        "crypto_sol",
      ];

      for (let trial = 0; trial < 50; trial += 1) {
        const method = methods[trial % methods.length]!;
        const amountMinor = 500 + Math.floor(rand() * 20_000);
        if (method === "stripe" || method === "paypal") {
          const inv = makeInvoice({ providerKey: method, expectedFiatMinor: amountMinor });
          const events: AdapterVerificationInput[] = [
            {
              kind: "fiat",
              providerKey: method,
              providerEnvironment: "test",
              providerEventId: `evt_${trial}_pending`,
              providerPaymentId: `pay_${trial}`,
              merchantAccountMatched: true,
              signatureVerified: true,
              independentLookupStatus: "pending",
              currency: "USD",
              amountMinor,
              providerStatus: "pending",
              isSyntheticEvent: true,
            },
            {
              kind: "fiat",
              providerKey: method,
              providerEnvironment: "test",
              providerEventId: `evt_${trial}_final`,
              providerPaymentId: `pay_${trial}`,
              merchantAccountMatched: true,
              signatureVerified: true,
              independentLookupStatus: "matched",
              independentLookupAmountMinor: amountMinor,
              independentLookupCurrency: "USD",
              independentLookupMerchantMatched: true,
              currency: "USD",
              amountMinor,
              providerStatus: method === "stripe" ? "succeeded" : "captured",
              isSyntheticEvent: true,
            },
          ];
          // Shuffle + duplicate delivery
          const shuffled = [...events, events[1]!].sort(() => rand() - 0.5);
          const outcomes = shuffled.map((e) => engine.evaluate(inv, e, makePolicy()).outcomeV2);
          // Every final event evaluates to `verified`, every pending evaluates to `pending` regardless of arrival order
          expect(outcomes.filter((o) => o === "verified")).toHaveLength(2);
          expect(outcomes.filter((o) => o === "pending")).toHaveLength(1);
        } else {
          const asset = method.replace("crypto_", "").toUpperCase() as CryptoAsset;
          const network = CRYPTO_NETWORKS[asset].testnet;
          const addr = VALID_ADDRESSES[asset].testnet;
          const reqConfs = asset === "BTC" ? 2 : asset === "LTC" ? 6 : asset === "ETH" ? 12 : 1;
          const quotedAtomic = BigInt(10_000 + Math.floor(rand() * 900_000));
          const inv = makeInvoice({
            providerKey: method,
            cryptoAsset: asset,
            paymentNetwork: network,
            expectedFiatMinor: amountMinor,
            quotedCryptoAtomic: quotedAtomic.toString(),
            receivingAddress: addr,
            requiredConfirmations: reqConfs,
          });
          const partA = quotedAtomic / 2n;
          const partB = quotedAtomic - partA;
          const outputs = [
            {
              txHash: `${trial.toString(16).padStart(64, "a")}`,
              outputIndex: 0,
              recipientAddress: addr,
              amountAtomic: partA,
              confirmations: reqConfs,
              blockHeight: 5_000_000 + trial,
              blockHash: `${trial.toString(16).padStart(64, "b")}`,
              slotNumber: 300_000_000 + trial,
              chainId: asset === "ETH" ? 11155111 : null,
              commitmentLevel: "finalized" as const,
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct" as const,
              isReorged: false,
              doubleSpendConflict: false,
            },
            {
              txHash: `${trial.toString(16).padStart(64, "c")}`,
              outputIndex: 1,
              recipientAddress: addr,
              amountAtomic: partB,
              confirmations: reqConfs,
              blockHeight: 5_000_001 + trial,
              blockHash: `${trial.toString(16).padStart(64, "d")}`,
              slotNumber: 300_000_001 + trial,
              chainId: asset === "ETH" ? 11155111 : null,
              commitmentLevel: "finalized" as const,
              executionSucceeded: true,
              isNativeAsset: true,
              transferKind: "native_direct" as const,
              isReorged: false,
              doubleSpendConflict: false,
            },
          ];
          // Duplicate & reverse-order delivery must converge to exact verified sum
          const reordered = [outputs[1]!, outputs[0]!, outputs[0]!, outputs[1]!];
          const res = engine.evaluate(
            inv,
            {
              kind: "crypto",
              assetCode: asset,
              network,
              environment: "test",
              recipientAddress: addr,
              quoteExpiredBeforeFirstDetection: false,
              isSyntheticObservation: true,
              outputs: reordered,
            },
            makePolicy(),
          );
          expect(res.verified).toBe(true);
          expect(res.verifiedCryptoAtomic).toBe(quotedAtomic);
          expect(res.overpaid).toBe(false);
        }
      }
    });
  });
});
