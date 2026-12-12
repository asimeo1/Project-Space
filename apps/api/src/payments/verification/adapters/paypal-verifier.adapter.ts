import { VERIFICATION_ADAPTER_VERSIONS } from "@retro-social/shared";
import type {
  FiatAdapterInput,
  IndependentSourceObservation,
  NormalizedAdapterEvidence,
} from "../verification.types.js";

/**
 * PayPal Specialized Payment Verifier Adapter (`paypal-ver-v2`).
 *
 * Security & Assurance Rules:
 * - Never trusts browser return URLs or client-side PayPal SDK completion callbacks.
 * - Requires verified PayPal webhook signature AND server-authorized Order/Capture API lookup.
 * - Verifies exact capture status (`captured`/`succeeded`), merchant account, currency, and exact minor units.
 * - Fails closed (`temporarily_unavailable`) when PayPal authoritative API lookup is unavailable.
 */
export class PayPalVerifierAdapter {
  readonly adapterKey = "paypal" as const;
  readonly adapterVersion = VERIFICATION_ADAPTER_VERSIONS.paypal;

  normalize(input: FiatAdapterInput, expectedAppEnv: string): NormalizedAdapterEvidence {
    const isLocalOrTest = expectedAppEnv === "local" || expectedAppEnv === "test";
    const authenticityReasons: string[] = [];
    const recipientReasons: string[] = [];
    const transferReasons: string[] = [];

    const available = input.independentLookupStatus !== "unavailable";
    if (!available) {
      authenticityReasons.push("PAYPAL_AUTHORITATIVE_CAPTURE_LOOKUP_UNAVAILABLE");
    }

    if (!input.signatureVerified) {
      authenticityReasons.push("PAYPAL_WEBHOOK_SIGNATURE_INVALID");
    }

    if (!isLocalOrTest && input.isSyntheticEvent) {
      authenticityReasons.push("PAYPAL_SYNTHETIC_EVENT_REJECTED_IN_NON_LOCAL_ENV");
    }

    if (input.independentLookupStatus === "mismatch") {
      authenticityReasons.push("PAYPAL_WEBHOOK_VS_CAPTURE_API_MISMATCH");
    }

    if (
      input.independentLookupAmountMinor !== undefined &&
      input.independentLookupAmountMinor !== input.amountMinor
    ) {
      authenticityReasons.push("PAYPAL_AMOUNT_MISMATCH_WITH_CAPTURE_API");
    }

    if (
      input.independentLookupCurrency !== undefined &&
      input.independentLookupCurrency.toUpperCase() !== input.currency.toUpperCase()
    ) {
      authenticityReasons.push("PAYPAL_CURRENCY_MISMATCH_WITH_CAPTURE_API");
    }

    const merchantOk =
      input.merchantAccountMatched && input.independentLookupMerchantMatched !== false;
    if (!merchantOk) {
      recipientReasons.push("PAYPAL_MERCHANT_ACCOUNT_MISMATCH");
    }

    const settled =
      (input.providerStatus === "captured" || input.providerStatus === "succeeded") &&
      (input.independentLookupStatus === "matched" ||
        (isLocalOrTest && input.isSyntheticEvent && input.independentLookupStatus !== "failed"));

    if (!settled && available) {
      if (input.providerStatus === "pending" || input.independentLookupStatus === "pending") {
        transferReasons.push("PAYPAL_CAPTURE_PENDING");
      } else if (
        input.providerStatus === "refunded" ||
        input.independentLookupStatus === "refunded"
      ) {
        transferReasons.push("PAYPAL_CAPTURE_REFUNDED");
      } else if (
        input.providerStatus === "disputed" ||
        input.independentLookupStatus === "disputed"
      ) {
        transferReasons.push("PAYPAL_CAPTURE_DISPUTED");
      } else {
        transferReasons.push(`PAYPAL_CAPTURE_NOT_COMPLETED:${input.providerStatus}`);
      }
    }

    const observedAtIso = new Date().toISOString();
    const defaultObservations: IndependentSourceObservation[] = [
      {
        sourceProviderKey: "paypal_webhook",
        upstreamOperatorId: "paypal_webhook_gateway",
        environment: input.providerEnvironment,
        isSynthetic: input.isSyntheticEvent,
        externalTxRef: input.providerPaymentId,
        observedStatus: !available
          ? "unavailable"
          : settled
            ? "captured"
            : input.providerStatus === "pending"
              ? "pending"
              : input.providerStatus === "refunded"
                ? "refunded"
                : input.providerStatus === "disputed"
                  ? "disputed"
                  : "failed",
        observedRecipient:
          input.merchantAccountId ??
          (merchantOk ? "configured_paypal_merchant" : "unknown_merchant"),
        observedAmount: String(input.amountMinor),
        observedAsset: input.currency.toUpperCase(),
        observedNetwork: `paypal_${input.providerEnvironment}`,
        confirmations: settled ? 1 : 0,
        executionSucceeded: settled,
        transferKind: "native_direct",
        isReorged: false,
        doubleSpendConflict: false,
        observedAtIso,
      },
      {
        sourceProviderKey: "paypal_orders_capture_api",
        upstreamOperatorId: "paypal_authoritative_api",
        environment: input.providerEnvironment,
        isSynthetic: input.isSyntheticEvent,
        externalTxRef: input.providerPaymentId,
        observedStatus: !available
          ? "unavailable"
          : input.independentLookupStatus === "matched"
            ? "captured"
            : input.independentLookupStatus === "pending"
              ? "pending"
              : input.independentLookupStatus === "refunded"
                ? "refunded"
                : input.independentLookupStatus === "disputed"
                  ? "disputed"
                  : "failed",
        observedRecipient:
          input.independentLookupMerchantMatched === false
            ? "mismatched_paypal_merchant"
            : (input.merchantAccountId ?? "configured_paypal_merchant"),
        observedAmount: String(input.independentLookupAmountMinor ?? input.amountMinor),
        observedAsset: (input.independentLookupCurrency ?? input.currency).toUpperCase(),
        observedNetwork: `paypal_${input.providerEnvironment}`,
        confirmations: settled ? 1 : 0,
        executionSucceeded: settled,
        transferKind: "native_direct",
        isReorged: false,
        doubleSpendConflict: false,
        observedAtIso,
      },
    ];

    return {
      adapterKey: this.adapterKey,
      adapterVersion: this.adapterVersion,
      kind: "fiat",
      available,
      authenticityPassed: authenticityReasons.length === 0,
      authenticityReasonCodes: authenticityReasons,
      networkAndAssetValid: /^[A-Z]{3}$/.test(input.currency.toUpperCase()),
      networkAndAssetReasonCodes: /^[A-Z]{3}$/.test(input.currency.toUpperCase())
        ? []
        : ["INVALID_ISO_CURRENCY_CODE"],
      recipientValid: merchantOk,
      recipientReasonCodes: recipientReasons,
      transferValid: settled,
      transferReasonCodes: transferReasons,
      observedEnvironment: input.providerEnvironment,
      isSynthetic: input.isSyntheticEvent,
      observedAsset: input.currency.toUpperCase(),
      observedNetwork: `paypal_${input.providerEnvironment}`,
      observedChainId: null,
      observedRecipient:
        input.merchantAccountId ?? (merchantOk ? "configured_paypal_merchant" : null),
      observedReferenceKey: input.providerEventId,
      observedFiatMinor: input.amountMinor,
      observedCryptoAtomic: null,
      observedConfirmations: settled ? 1 : 0,
      previousConfirmations: 0,
      commitmentLevel: settled ? "finalized" : "unconfirmed",
      canonicalBlockHeight: null,
      canonicalBlockHash: null,
      canonicalSlotNumber: null,
      executionSucceeded: settled,
      isReorged: false,
      replacedByTxHash: null,
      doubleSpendConflict: false,
      quoteExpiredBeforeFirstDetection: false,
      externalTxRefs: [input.providerPaymentId, input.providerEventId].filter(Boolean),
      providerStatus: input.providerStatus,
      sourceObservations: input.sourceObservations ?? defaultObservations,
      policyNotes: [
        "Client-side PayPal return callbacks never authorize settlement.",
        "Server-authorized PayPal Capture/Order API verification required.",
      ],
    };
  }
}
