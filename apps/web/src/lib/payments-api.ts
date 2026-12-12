"use client";

import { publicApiRequest, type PublicApiResult } from "./public-api";

export interface PaymentProductCatalogItem {
  productKey: "project_space_pro" | "voluntary_support";
  version: number;
  displayName: string;
  description: string;
  productKind: string;
  isAvailable: boolean;
  termsVersion: string;
  approvedForProduction: boolean;
  entitlementBundle: Record<string, unknown>;
  pricing: {
    pricingVersionId: string;
    version: number;
    currency: string;
    unitAmountMinor: number | null;
    presetAmountsMinor: number[] | null;
    customMinMinor: number | null;
    customMaxMinor: number | null;
    eligibleProviders: string[];
    approvedForProduction: boolean;
  } | null;
}

export interface PaymentProviderCatalogItem {
  providerKey: "stripe" | "paypal" | "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol";
  displayName: string;
  providerType: "fiat" | "crypto";
  supportedProducts: string[];
  supportedCurrencies: string[];
  supportedNetworks: string[];
  environment: string;
  isEnabled: boolean;
  isMaintenance: boolean;
  healthStatus: string;
  configState: string;
  approvedForProduction: boolean;
  supportsRefunds: boolean;
}

export interface SupporterMilestoneCatalogItem {
  slug: string;
  name: string;
  thresholdUsdCents: number;
  achievementSlug: string;
  artworkSlug: string;
  allowsPublicArchiveRecognition: boolean;
  rewardSummary: string;
  approvedForProduction: boolean;
}

export interface PaymentCatalogResponse {
  environment: string;
  syntheticTestModeOnly: boolean;
  livePaymentsEnabled: boolean;
  products: PaymentProductCatalogItem[];
  providers: PaymentProviderCatalogItem[];
  milestones: SupporterMilestoneCatalogItem[];
}

export interface InvoiceDetailResponse {
  id: string;
  publicRef: string;
  productKey: "project_space_pro" | "voluntary_support";
  productVersion: number;
  expectedFiatMinor: number;
  expectedFiatFormatted: string;
  fiatCurrency: string;
  providerKey: "stripe" | "paypal" | "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol";
  paymentMethod: string;
  paymentNetwork: string | null;
  cryptoAsset: string | null;
  quotedCryptoAtomic: string | null;
  quotedCryptoDecimal: string | null;
  receivedCryptoAtomic: string;
  receivedFiatMinor: number;
  quoteSource: string | null;
  receivingAddress: string | null;
  paymentReferenceToken: string | null;
  paymentUri: string | null;
  qrPngDataUrl: string | null;
  paymentStatus: string;
  verificationStatus: string;
  rewardStatus: string;
  requiredConfirmations: number;
  observedConfirmations: number;
  termsVersion: string;
  environment: string;
  isSynthetic: boolean;
  checkoutUrl: string | null;
  providerSessionId: string | null;
  providerPaymentId: string | null;
  expiresAt: string;
  detectedAt: string | null;
  verifiedAt: string | null;
  settledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  authoritativeConfirmationReceipt: {
    kind: "payment_settlement";
    settlementState: "confirmed_settled";
    invoicePublicRef: string;
    settledAt: string;
  } | null;
  blockchainTransactions: Array<{
    txHash: string;
    outputIndex: number;
    amountAtomic: string;
    confirmations: number;
    commitmentLevel: string | null;
    isReorged: boolean;
    executionSucceeded: boolean;
    observedAt: string;
  }>;
}

export interface SupporterLeaderboardItem {
  rank: number;
  userId: string | null;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  verifiedLifetimeSupportCents: number | null;
  highestMilestoneSlug: string | null;
  highestMilestoneName: string | null;
  isAnonymous: boolean;
  amountHidden: boolean;
  hasProBadge: boolean;
}

export interface SupporterLeaderboardResponse {
  snapshotGeneratedAt: string | null;
  totalEligibleSupporters: number;
  items: SupporterLeaderboardItem[];
}

export interface UserSupporterBadgesResponse {
  hasProBadge: boolean;
  highestMilestoneSlug: string | null;
  highestMilestoneName: string | null;
  highestMilestoneArtworkSlug: string | null;
  hideMilestoneBadges: boolean;
}

export interface MemberBillingSummaryResponse {
  membership: {
    hasPro: boolean;
    proActivatedAt: string | null;
    hasComplimentaryProOnly: boolean;
    quotas: Record<string, number>;
    unlockedAssetCollectionSlugs: string[];
  };
  supporter: {
    verifiedLifetimeSupportCents: number;
    verifiedProPurchaseCents: number;
    verifiedVoluntarySupportCents: number;
    highestMilestoneSlug: string | null;
    privacy: {
      publicRecognitionOptIn: boolean;
      hideContributionAmount: boolean;
      anonymousRecognitionMode: boolean;
      hideMilestoneBadges: boolean;
    };
    milestones: Array<{
      slug: string;
      name: string;
      thresholdUsdCents: number;
      unlocked: boolean;
      rewardSummary: string;
      artworkSlug: string;
    }>;
  };
  activeInvoices: Array<{
    id: string;
    publicRef: string;
    productKey: string;
    providerKey: string;
    paymentStatus: string;
    expectedFiatMinor: number;
    isSynthetic: boolean;
    expiresAt: string;
    createdAt: string;
  }>;
  invoiceHistory: Array<{
    id: string;
    publicRef: string;
    productKey: string;
    providerKey: string;
    paymentStatus: string;
    verificationStatus: string;
    rewardStatus: string;
    expectedFiatMinor: number;
    isSynthetic: boolean;
    settledAt: string | null;
    createdAt: string;
  }>;
  refunds: Array<{
    id: string;
    invoiceId: string;
    refundKind: string;
    status: string;
    amountMinor: number;
    createdAt: string;
  }>;
  supportCases: Array<{
    id: string;
    invoicePublicRef: string;
    paymentMethod: string;
    status: string;
    submittedTxHash: string | null;
    resolutionNotes: string | null;
    createdAt: string;
  }>;
  discordLink: {
    id: string;
    discordUserId: string;
    discordUsername: string;
    oauthScope: string;
    syncStatus: string;
    assignedRolesJson: string[];
    lastSyncedAt: string | null;
    lastSyncErrorCode: string | null;
    linkedAt: string;
  } | null;
}

export function fetchPaymentCatalog(): Promise<PublicApiResult<PaymentCatalogResponse>> {
  return publicApiRequest<PaymentCatalogResponse>("/payments/catalog");
}

export function fetchSupporterLeaderboard(
  limit = 50,
): Promise<PublicApiResult<SupporterLeaderboardResponse>> {
  return publicApiRequest<SupporterLeaderboardResponse>(
    `/supporters/leaderboard?limit=${encodeURIComponent(String(limit))}`,
  );
}

export function fetchUserSupporterBadges(
  username: string,
): Promise<PublicApiResult<UserSupporterBadgesResponse>> {
  return publicApiRequest<UserSupporterBadgesResponse>(
    `/users/${encodeURIComponent(username)}/supporter-badges`,
  );
}

export function createCheckoutInvoice(
  input: {
    productKey: "project_space_pro" | "voluntary_support";
    providerKey: "stripe" | "paypal" | "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol";
    customAmountMinor?: number;
    idempotencyKey?: string;
  },
  csrfToken: string,
): Promise<PublicApiResult<InvoiceDetailResponse>> {
  return publicApiRequest<InvoiceDetailResponse>("/payments/invoices", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function fetchInvoiceDetail(
  publicRef: string,
): Promise<PublicApiResult<InvoiceDetailResponse>> {
  return publicApiRequest<InvoiceDetailResponse>(
    `/payments/invoices/${encodeURIComponent(publicRef)}`,
  );
}

export function capturePayPalOrder(
  publicRef: string,
  orderId: string,
  csrfToken: string,
): Promise<PublicApiResult<unknown>> {
  return publicApiRequest(`/payments/invoices/${encodeURIComponent(publicRef)}/paypal-capture`, {
    method: "POST",
    body: { orderId },
    csrfToken,
  });
}

export function simulateLocalPayment(
  publicRef: string,
  scenario: "exact" | "underpaid" | "confirm_step" | "reorg",
  csrfToken: string,
): Promise<PublicApiResult<unknown>> {
  return publicApiRequest(`/payments/invoices/${encodeURIComponent(publicRef)}/local-simulate`, {
    method: "POST",
    body: { scenario },
    csrfToken,
  });
}

export function fetchMemberBillingSummary(): Promise<
  PublicApiResult<MemberBillingSummaryResponse>
> {
  return publicApiRequest<MemberBillingSummaryResponse>("/account/billing/summary");
}

export function updateRecognitionPreferences(
  prefs: {
    publicRecognitionOptIn?: boolean;
    hideContributionAmount?: boolean;
    anonymousRecognitionMode?: boolean;
    hideMilestoneBadges?: boolean;
  },
  csrfToken: string,
): Promise<PublicApiResult<unknown>> {
  return publicApiRequest("/account/billing/recognition-preferences", {
    method: "PATCH",
    body: prefs,
    csrfToken,
  });
}

export function createPaymentSupportCase(
  input: {
    invoicePublicRef: string;
    paymentMethod: string;
    cryptoNetwork?: string;
    submittedTxHash?: string;
    submittedProviderRef?: string;
    description: string;
  },
  csrfToken: string,
): Promise<PublicApiResult<unknown>> {
  return publicApiRequest("/account/billing/support-cases", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function startDiscordOAuth(
  csrfToken: string,
): Promise<PublicApiResult<{ state: string; authorizationUrl: string; mode: string }>> {
  return publicApiRequest("/account/billing/discord/oauth/start", {
    method: "POST",
    body: {},
    csrfToken,
  });
}

export function completeDiscordOAuth(
  input: {
    state: string;
    code: string;
    syntheticDiscordUserId?: string;
    syntheticDiscordUsername?: string;
  },
  csrfToken: string,
): Promise<PublicApiResult<unknown>> {
  return publicApiRequest("/account/billing/discord/oauth/callback", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function retryDiscordSync(csrfToken: string): Promise<PublicApiResult<unknown>> {
  return publicApiRequest("/account/billing/discord/sync", {
    method: "POST",
    body: {},
    csrfToken,
  });
}

export function unlinkDiscordAccount(csrfToken: string): Promise<PublicApiResult<unknown>> {
  return publicApiRequest("/account/billing/discord", {
    method: "DELETE",
    csrfToken,
  });
}

export function formatUsdMinor(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, "0");
  return `${neg ? "-" : ""}$${dollars.toLocaleString("en-US")}.${rem}`;
}

/** Finance Admin API helpers (all strictly staff-tier RBAC + MFA + no-store). */
export async function financeAdminRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH";
    body?: unknown;
    csrfToken?: string;
  } = {},
): Promise<PublicApiResult<T>> {
  return publicApiRequest<T>(`/admin/finance${path}`, {
    method: options.method ?? "GET",
    body: options.body,
    csrfToken: options.csrfToken,
  });
}
