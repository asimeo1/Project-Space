import { VERIFICATION_ADAPTER_VERSIONS } from "@retro-social/shared";
import type {
  FiatAdapterInput,
  IndependentSourceObservation,
  NormalizedAdapterEvidence,
} from "../verification.types.js";

/**
 * Stripe Specialized Payment Verifier Adapter (`stripe-ver-v2`).
 *
 * Security & Assurance Rules:
 * - Never trusts browser redirect success/cancel URLs or client-submitted amounts.
 * - Requires cryptographically verified official Stripe HMAC webhook signature.
 * - Requires independent authoritative PaymentIntent / Checkout Session lookup matching
 *   merchant account, currency, exact integer amount, and settled status.
 * - Fails closed (`available = false` -> `temporarily_unavailable`) when authoritative
 *   provider lookup is unavailable or live credentials are absent outside local/test.
 */
export class StripeVerifierAdapter {
  readonly adapterKey = "stripe" as const;
  readonly adapterVersion = VERIFICATION_ADAPTER_VERSIONS.stripe;

  normalize(input: FiatAdapterInput, expectedAppEnv: string): NormalizedAdapterEvidence {
    const isLocalOrTest = expectedAppEnv === "local" || expectedAppEnv === "test";
    const authenticityReasons: string[] = [];
    const recipientReasons: string[] = [];
    const transferReasons: string[] = [];

    const available = input.independentLookupStatus !== "unavailable";
    if (!available) {
      authenticityReasons.push("STRIPE_INDEPENDENT_LOOKUP_UNAVAILABLE");
    }

    if (!input.signatureVerified) {
      authenticityReasons.push("STRIPE_WEBHOOK_SIGNATURE_INVALID");
    }

    if (!isLocalOrTest && input.isSyntheticEvent) {
      authenticityReasons.push("STRIPE_SYNTHETIC_EVENT_REJECTED_IN_NON_LOCAL_ENV");
    }

    if (input.independentLookupStatus === "mismatch") {
      authenticityReasons.push("STRIPE_WEBHOOK_VS_API_LOOKUP_MISMATCH");
    }

    if (
      input.independentLookupAmountMinor !== undefined &&
      input.independentLookupAmountMinor !== input.amountMinor
    ) {
      authenticityReasons.push("STRIPE_AMOUNT_MISMATCH_WITH_AUTHORITATIVE_LOOKUP");
    }

    if (
      input.independentLookupCurrency !== undefined &&
      input.independentLookupCurrency.toUpperCase() !== input.currency.toUpperCase()
    ) {
      authenticityReasons.push("STRIPE_CURRENCY_MISMATCH_WITH_AUTHORITATIVE_LOOKUP");
    }

    const merchantOk =
      input.merchantAccountMatched && input.independentLookupMerchantMatched !== false;
    if (!merchantOk) {
      recipientReasons.push("STRIPE_MERCHANT_ACCOUNT_MISMATCH");
    }

    const settled =
      input.providerStatus === "succeeded" &&
      (input.independentLookupStatus === "matched" ||
        (isLocalOrTest && input.isSyntheticEvent && input.independentLookupStatus !== "failed"));

    if (!settled && available) {
      if (input.providerStatus === "pending" || input.independentLookupStatus === "pending") {
        transferReasons.push("STRIPE_PAYMENT_INTENT_PENDING");
      } else if (
        input.providerStatus === "refunded" ||
        input.independentLookupStatus === "refunded"
      ) {
        transferReasons.push("STRIPE_PAYMENT_ALREADY_REFUNDED");
      } else if (
        input.providerStatus === "disputed" ||
        input.independentLookupStatus === "disputed"
      ) {
        transferReasons.push("STRIPE_PAYMENT_DISPUTED");
      } else {
        transferReasons.push(`STRIPE_PAYMENT_STATUS_NOT_SETTLED:${input.providerStatus}`);
      }
    }

    const observedAtIso = new Date().toISOString();
    const defaultObservations: IndependentSourceObservation[] = [
      {
        sourceProviderKey: "stripe_webhook",
        upstreamOperatorId: "stripe_webhook_gateway",
        environment: input.providerEnvironment,
        isSynthetic: input.isSyntheticEvent,
        externalTxRef: input.providerPaymentId,
        observedStatus: !available
          ? "unavailable"
          : input.providerStatus === "succeeded"
            ? "succeeded"
            : input.providerStatus === "pending"
              ? "pending"
              : input.providerStatus === "refunded"
                ? "refunded"
                : input.providerStatus === "disputed"
                  ? "disputed"
                  : "failed",
        observedRecipient:
          input.merchantAccountId ??
          (merchantOk ? "configured_stripe_merchant" : "unknown_merchant"),
        observedAmount: String(input.amountMinor),
        observedAsset: input.currency.toUpperCase(),
        observedNetwork: `stripe_${input.providerEnvironment}`,
        confirmations: settled ? 1 : 0,
        executionSucceeded: settled,
        transferKind: "native_direct",
        isReorged: false,
        doubleSpendConflict: false,
        observedAtIso,
      },
      {
        sourceProviderKey: "stripe_payment_intent_api",
        upstreamOperatorId: "stripe_authoritative_api",
        environment: input.providerEnvironment,
        isSynthetic: input.isSyntheticEvent,
        externalTxRef: input.providerPaymentId,
        observedStatus: !available
          ? "unavailable"
          : input.independentLookupStatus === "matched"
            ? "succeeded"
            : input.independentLookupStatus === "pending"
              ? "pending"
              : input.independentLookupStatus === "refunded"
                ? "refunded"
                : input.independentLookupStatus === "disputed"
                  ? "disputed"
                  : "failed",
        observedRecipient:
          input.independentLookupMerchantMatched === false
            ? "mismatched_stripe_merchant"
            : (input.merchantAccountId ?? "configured_stripe_merchant"),
        observedAmount: String(input.independentLookupAmountMinor ?? input.amountMinor),
        observedAsset: (input.independentLookupCurrency ?? input.currency).toUpperCase(),
        observedNetwork: `stripe_${input.providerEnvironment}`,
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
      observedNetwork: `stripe_${input.providerEnvironment}`,
      observedChainId: null,
      observedRecipient:
        input.merchantAccountId ?? (merchantOk ? "configured_stripe_merchant" : null),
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
        "Browser return redirects never authorize Stripe payment settlement.",
        "Authoritative PaymentIntent/Session API lookup required alongside signed webhook.",
      ],
    };
  }
}
