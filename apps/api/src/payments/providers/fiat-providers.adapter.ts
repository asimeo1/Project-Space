import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import { AuthApiError } from "../../auth/auth.errors.js";

export interface CreateHostedCheckoutInput {
  invoiceId: string;
  invoicePublicRef: string;
  productKey: "project_space_pro" | "voluntary_support";
  productDisplayName: string;
  amountMinor: number;
  currency: "USD";
  idempotencyKey: string;
  successReturnUrl: string;
  cancelReturnUrl: string;
}

export interface HostedCheckoutResult {
  providerKey: "stripe" | "paypal";
  providerSessionId: string;
  providerCheckoutUrl: string;
  environment: string;
  isSynthetic: boolean;
}

export interface ParsedWebhookEvent {
  providerKey: "stripe" | "paypal";
  providerEventId: string;
  eventType: string;
  providerEnvironment: string;
  invoicePublicRef: string | null;
  invoiceId: string | null;
  providerPaymentId: string | null;
  providerDisputeId: string | null;
  providerRefundId: string | null;
  merchantAccountMatched: boolean;
  signatureVerified: boolean;
  currency: string;
  amountMinor: number;
  feeMinor: number;
  providerStatus: "succeeded" | "captured" | "pending" | "failed" | "refunded" | "disputed";
  isSyntheticEvent: boolean;
  staleTimestamp: boolean;
}

export interface ProviderRefundResult {
  providerRefundId: string;
  status: "submitted_to_provider" | "completed" | "failed";
  isSynthetic: boolean;
}

export interface FiatPaymentProviderAdapter {
  readonly providerKey: "stripe" | "paypal";
  readonly mode: "local_synthetic" | "unconfigured_fail_closed";
  createHostedCheckout(input: CreateHostedCheckoutInput): Promise<HostedCheckoutResult>;
  verifyAndParseWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    nowSec?: number;
  }): ParsedWebhookEvent;
  captureOrder?(params: {
    orderId: string;
    invoicePublicRef: string;
    expectedAmountMinor: number;
    expectedCurrency: string;
    idempotencyKey: string;
  }): Promise<{
    captureId: string;
    status: "captured" | "failed";
    amountMinor: number;
    feeMinor: number;
    currency: string;
    merchantAccountMatched: boolean;
    providerEnvironment: string;
    isSynthetic: boolean;
  }>;
  submitRefund(params: {
    providerPaymentId: string;
    amountMinor: number;
    currency: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<ProviderRefundResult>;
}

const MAX_WEBHOOK_TOLERANCE_SECONDS = 300; // 5-minute replay tolerance

function constantTimeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  key: string,
): string | null {
  const target = key.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    }
  }
  return null;
}

/**
 * Computes standard Stripe-Signature (`t=<ts>,v1=<hmac_sha256>`) for signed webhook verification
 * and deterministic local/CI synthetic webhook tests.
 */
export function signStripeWebhookPayload(
  rawBody: string,
  webhookSecret: string,
  timestampSec: number = Math.floor(Date.now() / 1000),
): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sig = createHmac("sha256", webhookSecret).update(signedPayload, "utf8").digest("hex");
  return `t=${timestampSec},v1=${sig}`;
}

/**
 * Computes HMAC-SHA256 PayPal webhook verification header for deterministic local/CI testing.
 */
export function signPayPalWebhookPayload(
  rawBody: string,
  webhookSecret: string,
  transmissionId: string,
  timestampIso: string = new Date().toISOString(),
): Record<string, string> {
  const msg = `${transmissionId}|${timestampIso}|${rawBody}`;
  const sig = createHmac("sha256", webhookSecret).update(msg, "utf8").digest("hex");
  return {
    "paypal-transmission-id": transmissionId,
    "paypal-transmission-time": timestampIso,
    "paypal-transmission-sig": sig,
  };
}

export class StripePaymentAdapter implements FiatPaymentProviderAdapter {
  readonly providerKey = "stripe" as const;
  readonly mode: "local_synthetic" | "unconfigured_fail_closed";
  private readonly webhookSecret: string | null;
  private readonly expectedAccountId: string;

  constructor(
    private readonly appEnv: string,
    private readonly publicOrigin: string,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    const isLocalOrTest = appEnv === "local" || appEnv === "test";
    // Production/staging Stripe MUST remain fail-closed until STRIPE-PRODUCTION-CONFIGURATION is explicitly approved
    this.mode = isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed";
    this.webhookSecret = isLocalOrTest
      ? (env.STRIPE_LOCAL_WEBHOOK_SECRET ?? "whsec_local_synthetic_project_space_stripe_v1")
      : (env.STRIPE_WEBHOOK_SECRET ?? null);
    this.expectedAccountId = isLocalOrTest
      ? "acct_local_synthetic_ps"
      : (env.STRIPE_ACCOUNT_ID ?? "");
  }

  getLocalWebhookSecretForTesting(): string | null {
    return this.mode === "local_synthetic" ? this.webhookSecret : null;
  }

  async createHostedCheckout(input: CreateHostedCheckoutInput): Promise<HostedCheckoutResult> {
    if (this.mode !== "local_synthetic") {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "STRIPE_PRODUCTION_UNCONFIGURED",
        message:
          "Stripe production checkout is disabled fail-closed pending STRIPE-PRODUCTION-CONFIGURATION ratification.",
      });
    }
    const sessionId = `cs_test_local_${randomBytes(12).toString("hex")}`;
    const checkoutUrl = `${this.publicOrigin.replace(/\/$/, "")}/checkout/${encodeURIComponent(input.invoicePublicRef)}?provider=stripe&session=${encodeURIComponent(sessionId)}&mode=synthetic`;
    return {
      providerKey: "stripe",
      providerSessionId: sessionId,
      providerCheckoutUrl: checkoutUrl,
      environment: this.appEnv,
      isSynthetic: true,
    };
  }

  verifyAndParseWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    nowSec?: number;
  }): ParsedWebhookEvent {
    if (!this.webhookSecret) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "STRIPE_WEBHOOK_UNCONFIGURED",
        message: "Stripe webhook secret is not configured.",
      });
    }
    const sigHeader = getHeader(params.headers, "stripe-signature") ?? "";
    const parts = Object.fromEntries(
      sigHeader
        .split(",")
        .map((kv) => kv.trim().split("="))
        .filter((pair) => pair.length === 2),
    ) as Record<string, string>;

    const ts = Number(parts.t ?? 0);
    const v1 = parts.v1 ?? "";
    const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
    const staleTimestamp =
      !Number.isFinite(ts) || Math.abs(nowSec - ts) > MAX_WEBHOOK_TOLERANCE_SECONDS;

    const expectedSig = createHmac("sha256", this.webhookSecret)
      .update(`${ts}.${params.rawBody}`, "utf8")
      .digest("hex");
    const signatureVerified =
      Boolean(v1) && !staleTimestamp && constantTimeHexEqual(v1, expectedSig);

    const parsed = JSON.parse(params.rawBody) as Record<string, unknown>;
    const dataObj = ((parsed.data as Record<string, unknown> | undefined)?.object ?? {}) as Record<
      string,
      unknown
    >;
    const meta = (dataObj.metadata ?? {}) as Record<string, unknown>;
    const livemode = Boolean(parsed.livemode);
    const providerEnvironment = livemode ? "production" : this.appEnv === "test" ? "test" : "local";
    const eventType = String(parsed.type ?? "unknown");
    const accountId = typeof parsed.account === "string" ? parsed.account : this.expectedAccountId;

    let providerStatus: ParsedWebhookEvent["providerStatus"] = "pending";
    if (eventType === "payment_intent.succeeded" || eventType === "checkout.session.completed") {
      providerStatus =
        dataObj.payment_status === "paid" || dataObj.status === "succeeded"
          ? "succeeded"
          : "pending";
    } else if (eventType === "payment_intent.payment_failed") {
      providerStatus = "failed";
    } else if (eventType === "charge.refunded") {
      providerStatus = "refunded";
    } else if (eventType === "charge.dispute.created" || eventType === "charge.dispute.closed") {
      providerStatus = "disputed";
    }

    const amountMinor = Number(
      dataObj.amount_received ?? dataObj.amount_total ?? dataObj.amount ?? 0,
    );
    const feeMinor = Number(dataObj.application_fee_amount ?? Math.round(amountMinor * 0.029) + 30);

    return {
      providerKey: "stripe",
      providerEventId: String(parsed.id ?? ""),
      eventType,
      providerEnvironment,
      invoicePublicRef: typeof meta.invoicePublicRef === "string" ? meta.invoicePublicRef : null,
      invoiceId: typeof meta.invoiceId === "string" ? meta.invoiceId : null,
      providerPaymentId:
        typeof dataObj.payment_intent === "string"
          ? dataObj.payment_intent
          : typeof dataObj.id === "string"
            ? dataObj.id
            : null,
      providerDisputeId:
        eventType.includes("dispute") && typeof dataObj.id === "string" ? dataObj.id : null,
      providerRefundId:
        eventType.includes("refund") && typeof dataObj.id === "string" ? dataObj.id : null,
      merchantAccountMatched: accountId === this.expectedAccountId,
      signatureVerified,
      currency: String(dataObj.currency ?? "usd").toUpperCase(),
      amountMinor: Number.isFinite(amountMinor) ? Math.trunc(amountMinor) : 0,
      feeMinor: Number.isFinite(feeMinor) ? Math.max(0, Math.trunc(feeMinor)) : 0,
      providerStatus,
      isSyntheticEvent: !livemode,
      staleTimestamp,
    };
  }

  async submitRefund(_params: {
    providerPaymentId: string;
    amountMinor: number;
    currency: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<ProviderRefundResult> {
    if (this.mode !== "local_synthetic") {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "STRIPE_PRODUCTION_UNCONFIGURED",
        message: "Stripe production refunds are disabled fail-closed until configured.",
      });
    }
    return {
      providerRefundId: `re_local_${randomBytes(10).toString("hex")}`,
      status: "completed",
      isSynthetic: true,
    };
  }
}

export class PayPalPaymentAdapter implements FiatPaymentProviderAdapter {
  readonly providerKey = "paypal" as const;
  readonly mode: "local_synthetic" | "unconfigured_fail_closed";
  private readonly webhookSecret: string | null;
  private readonly expectedMerchantId: string;

  constructor(
    private readonly appEnv: string,
    private readonly publicOrigin: string,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    const isLocalOrTest = appEnv === "local" || appEnv === "test";
    this.mode = isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed";
    this.webhookSecret = isLocalOrTest
      ? (env.PAYPAL_LOCAL_WEBHOOK_SECRET ?? "ppwh_local_synthetic_project_space_paypal_v1")
      : (env.PAYPAL_WEBHOOK_SECRET ?? null);
    this.expectedMerchantId = isLocalOrTest
      ? "MERCHANT_LOCAL_SYNTHETIC_PS"
      : (env.PAYPAL_MERCHANT_ID ?? "");
  }

  getLocalWebhookSecretForTesting(): string | null {
    return this.mode === "local_synthetic" ? this.webhookSecret : null;
  }

  async createHostedCheckout(input: CreateHostedCheckoutInput): Promise<HostedCheckoutResult> {
    if (this.mode !== "local_synthetic") {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "PAYPAL_PRODUCTION_UNCONFIGURED",
        message:
          "PayPal production checkout is disabled fail-closed pending PAYPAL-PRODUCTION-CONFIGURATION ratification.",
      });
    }
    const orderId = `PPORD_LOCAL_${randomBytes(10).toString("hex").toUpperCase()}`;
    const checkoutUrl = `${this.publicOrigin.replace(/\/$/, "")}/checkout/${encodeURIComponent(input.invoicePublicRef)}?provider=paypal&order=${encodeURIComponent(orderId)}&mode=synthetic`;
    return {
      providerKey: "paypal",
      providerSessionId: orderId,
      providerCheckoutUrl: checkoutUrl,
      environment: this.appEnv,
      isSynthetic: true,
    };
  }

  async captureOrder(params: {
    orderId: string;
    invoicePublicRef: string;
    expectedAmountMinor: number;
    expectedCurrency: string;
    idempotencyKey: string;
  }) {
    if (this.mode !== "local_synthetic") {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "PAYPAL_PRODUCTION_UNCONFIGURED",
        message: "PayPal capture is disabled fail-closed until configured.",
      });
    }
    const feeMinor = Math.round(params.expectedAmountMinor * 0.0349) + 49;
    return {
      captureId: `PPCAP_LOCAL_${randomBytes(10).toString("hex").toUpperCase()}`,
      status: "captured" as const,
      amountMinor: params.expectedAmountMinor,
      feeMinor,
      currency: params.expectedCurrency,
      merchantAccountMatched: true,
      providerEnvironment: this.appEnv,
      isSynthetic: true,
    };
  }

  verifyAndParseWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    nowSec?: number;
  }): ParsedWebhookEvent {
    if (!this.webhookSecret) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "PAYPAL_WEBHOOK_UNCONFIGURED",
        message: "PayPal webhook secret is not configured.",
      });
    }
    const txId = getHeader(params.headers, "paypal-transmission-id") ?? "";
    const txTime = getHeader(params.headers, "paypal-transmission-time") ?? "";
    const txSig = getHeader(params.headers, "paypal-transmission-sig") ?? "";

    const parsedTimeMs = Date.parse(txTime);
    const nowMs = (params.nowSec ?? Math.floor(Date.now() / 1000)) * 1000;
    const staleTimestamp =
      !Number.isFinite(parsedTimeMs) ||
      Math.abs(nowMs - parsedTimeMs) > MAX_WEBHOOK_TOLERANCE_SECONDS * 1000;

    const expectedSig = createHmac("sha256", this.webhookSecret)
      .update(`${txId}|${txTime}|${params.rawBody}`, "utf8")
      .digest("hex");
    const signatureVerified =
      Boolean(txId && txSig) && !staleTimestamp && constantTimeHexEqual(txSig, expectedSig);

    const parsed = JSON.parse(params.rawBody) as Record<string, unknown>;
    const resource = (parsed.resource ?? {}) as Record<string, unknown>;
    const amountObj = (resource.amount ?? {}) as Record<string, unknown>;
    const eventType = String(parsed.event_type ?? "unknown");
    const envName =
      typeof parsed.environment === "string"
        ? parsed.environment
        : this.appEnv === "test"
          ? "test"
          : "local";
    const merchantId =
      typeof resource.merchant_id === "string" ? resource.merchant_id : this.expectedMerchantId;

    let providerStatus: ParsedWebhookEvent["providerStatus"] = "pending";
    if (eventType === "PAYMENT.CAPTURE.COMPLETED") {
      providerStatus = "captured";
    } else if (eventType === "PAYMENT.CAPTURE.DENIED" || eventType === "PAYMENT.CAPTURE.FAILED") {
      providerStatus = "failed";
    } else if (eventType === "PAYMENT.CAPTURE.REFUNDED") {
      providerStatus = "refunded";
    } else if (eventType.includes("DISPUTE")) {
      providerStatus = "disputed";
    }

    const amountMinor = Number(
      amountObj.value_minor ?? Math.round(Number(amountObj.value ?? 0) * 100),
    );
    const feeMinor = Number(resource.fee_minor ?? Math.round(amountMinor * 0.0349) + 49);

    return {
      providerKey: "paypal",
      providerEventId: String(parsed.id ?? txId),
      eventType,
      providerEnvironment: envName,
      invoicePublicRef:
        typeof resource.invoice_id === "string"
          ? resource.invoice_id
          : typeof resource.custom_id === "string"
            ? resource.custom_id
            : null,
      invoiceId: null,
      providerPaymentId: typeof resource.id === "string" ? resource.id : null,
      providerDisputeId:
        eventType.includes("DISPUTE") && typeof resource.dispute_id === "string"
          ? resource.dispute_id
          : null,
      providerRefundId:
        eventType.includes("REFUND") && typeof resource.id === "string" ? resource.id : null,
      merchantAccountMatched: merchantId === this.expectedMerchantId,
      signatureVerified,
      currency: String(amountObj.currency_code ?? "USD").toUpperCase(),
      amountMinor: Number.isFinite(amountMinor) ? Math.trunc(amountMinor) : 0,
      feeMinor: Number.isFinite(feeMinor) ? Math.max(0, Math.trunc(feeMinor)) : 0,
      providerStatus,
      isSyntheticEvent: envName !== "production",
      staleTimestamp,
    };
  }

  async submitRefund(_params: {
    providerPaymentId: string;
    amountMinor: number;
    currency: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<ProviderRefundResult> {
    if (this.mode !== "local_synthetic") {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "PAYPAL_PRODUCTION_UNCONFIGURED",
        message: "PayPal production refunds are disabled fail-closed until configured.",
      });
    }
    return {
      providerRefundId: `PPREF_LOCAL_${randomBytes(10).toString("hex").toUpperCase()}`,
      status: "completed",
      isSynthetic: true,
    };
  }
}

export interface FiatAdaptersBundle {
  stripe: StripePaymentAdapter;
  paypal: PayPalPaymentAdapter;
}
