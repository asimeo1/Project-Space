/**
 * Phase 10: Payment Infrastructure, Lifetime Pro, Cryptocurrency Payments & Supporter Ecosystem
 * Pure browser-safe shared contracts, exact integer/BigInt financial arithmetic, formal state machines,
 * watch-only key safety guards, and provisional catalogue metadata.
 */

export const PAYMENT_PRODUCT_KEYS = ["project_space_pro", "voluntary_support"] as const;
export type PaymentProductKey = (typeof PAYMENT_PRODUCT_KEYS)[number];

export const PAYMENT_PROVIDER_KEYS = [
  "stripe",
  "paypal",
  "crypto_btc",
  "crypto_ltc",
  "crypto_eth",
  "crypto_sol",
] as const;
export type PaymentProviderKey = (typeof PAYMENT_PROVIDER_KEYS)[number];

export const CRYPTO_ASSETS = ["BTC", "LTC", "ETH", "SOL"] as const;
export type CryptoAsset = (typeof CRYPTO_ASSETS)[number];

export const CRYPTO_ASSET_DECIMALS: Record<CryptoAsset, number> = {
  BTC: 8, // satoshis
  LTC: 8, // litoshis
  ETH: 18, // wei
  SOL: 9, // lamports
};

export const CRYPTO_ASSET_MIN_ATOMIC: Record<CryptoAsset, bigint> = {
  BTC: 1_000n, // 0.00001000 BTC dust floor
  LTC: 10_000n, // 0.00010000 LTC dust floor
  ETH: 100_000_000_000_000n, // 0.0001 ETH floor
  SOL: 1_000_000n, // 0.001 SOL floor
};

export const CRYPTO_PROVIDER_TO_ASSET: Record<
  "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol",
  CryptoAsset
> = {
  crypto_btc: "BTC",
  crypto_ltc: "LTC",
  crypto_eth: "ETH",
  crypto_sol: "SOL",
};

export const CRYPTO_ASSET_TO_PROVIDER: Record<
  CryptoAsset,
  "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol"
> = {
  BTC: "crypto_btc",
  LTC: "crypto_ltc",
  ETH: "crypto_eth",
  SOL: "crypto_sol",
};

export const CRYPTO_NETWORKS = {
  BTC: { mainnet: "bitcoin_mainnet", testnet: "bitcoin_testnet" },
  LTC: { mainnet: "litecoin_mainnet", testnet: "litecoin_testnet" },
  ETH: { mainnet: "ethereum_mainnet", testnet: "ethereum_sepolia" },
  SOL: { mainnet: "solana_mainnet", testnet: "solana_devnet" },
} as const;

/** Orthogonal Axis 1: Invoice Payment Lifecycle */
export const INVOICE_PAYMENT_STATUSES = [
  "created",
  "awaiting_payment",
  "payment_detected",
  "awaiting_confirmations",
  "verification_in_progress",
  "verified",
  "settled",
  "completed",
  "expired",
  "cancelled",
  "failed",
  "underpaid",
  "overpaid",
  "manual_review_required",
  "disputed",
  "refund_pending",
  "partially_refunded",
  "refunded",
  "reversed",
  "fraud_invalidated",
] as const;
export type InvoicePaymentStatus = (typeof INVOICE_PAYMENT_STATUSES)[number];

/** Orthogonal Axis 2: Deterministic Verification Outcome */
export const VERIFICATION_OUTCOMES = [
  "pending",
  "verified_exact",
  "verified_overpaid",
  "rejected_underpaid",
  "rejected_wrong_asset_or_network",
  "rejected_unconfirmed",
  "rejected_duplicate_allocation",
  "rejected_invalid_evidence",
  "held_for_review",
] as const;
export type VerificationOutcome = (typeof VERIFICATION_OUTCOMES)[number];

/** Phase 10 Extension: Normalized 6-state Verification Engine Outcome */
export const VERIFICATION_OUTCOMES_V2 = [
  "verified",
  "pending",
  "rejected",
  "ambiguous",
  "temporarily_unavailable",
  "manual_review_required",
] as const;
export type VerificationOutcomeV2 = (typeof VERIFICATION_OUTCOMES_V2)[number];

export const VERIFICATION_ALGORITHM_VERSION = "p10-ver-engine-v2" as const;

export const VERIFICATION_ADAPTER_VERSIONS = {
  stripe: "stripe-ver-v2",
  paypal: "paypal-ver-v2",
  crypto_btc: "btc-ver-v2",
  crypto_ltc: "ltc-ver-v2",
  crypto_eth: "eth-ver-v2",
  crypto_sol: "sol-ver-v2",
} as const;

/** Exact 14 mandatory sequential verification layers */
export const VERIFICATION_LAYER_KEYS = [
  "L01_invoice_existence_and_ownership",
  "L02_environment_isolation",
  "L03_payment_method_and_provider_identity",
  "L04_authenticity_and_independent_evidence",
  "L05_network_and_asset_identity",
  "L06_recipient_and_destination_match",
  "L07_transfer_validity_and_execution_status",
  "L08_exact_amount_and_currency_math",
  "L09_confirmation_and_finality_depth",
  "L10_reorg_replacement_and_double_spend_check",
  "L11_quote_expiry_and_pricing_validity",
  "L12_payment_attribution_and_single_allocation",
  "L13_independent_source_crosscheck",
  "L14_deterministic_financial_security_evaluation",
] as const;
export type VerificationLayerKey = (typeof VERIFICATION_LAYER_KEYS)[number];

export const CRYPTO_TRANSFER_KINDS = [
  "native_direct",
  "internal_contract",
  "token_transfer",
  "fee_or_rent_only",
] as const;
export type CryptoTransferKind = (typeof CRYPTO_TRANSFER_KINDS)[number];

export const ETH_CHAIN_IDS = {
  ethereum_mainnet: 1,
  ethereum_sepolia: 11155111,
} as const;

/** All 11 deterministic financial security signal families */
export const FINANCIAL_SECURITY_SIGNAL_FAMILIES = [
  "webhook_replay_or_forgery",
  "duplicate_allocation_conflict",
  "invoice_tampering_attempt",
  "destination_substitution_attempt",
  "abnormal_attempt_frequency",
  "repeated_invalid_evidence",
  "suspicious_refund_activity",
  "account_compromise_indicator",
  "admin_misuse_pattern",
  "high_value_manual_review",
  "destination_config_change",
] as const;
export type FinancialSecuritySignalFamily = (typeof FINANCIAL_SECURITY_SIGNAL_FAMILIES)[number];

/** Watch-only receiving destination lifecycle states */
export const CRYPTO_DESTINATION_ACTIVATION_STATES = [
  "draft",
  "pending_second_approval",
  "verified_inactive",
  "active",
  "rotated_retired",
  "revoked",
] as const;
export type CryptoDestinationActivationState =
  (typeof CRYPTO_DESTINATION_ACTIVATION_STATES)[number];

/** Orthogonal Axis 3: Independent Reward & Entitlement Delivery Lifecycle */
export const REWARD_DELIVERY_STATUSES = [
  "not_ready",
  "pending",
  "processing",
  "delivered",
  "partial_failure",
  "dead_letter",
  "revoked",
] as const;
export type RewardDeliveryStatus = (typeof REWARD_DELIVERY_STATUSES)[number];

/** Orthogonal Axis 4: Refund Lifecycle */
export const REFUND_STATUSES = [
  "requested",
  "pending_approval",
  "approved",
  "submitted_to_provider",
  "external_treasury_pending",
  "completed",
  "rejected",
  "failed",
] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** Orthogonal Axis 5: Dispute / Chargeback Lifecycle */
export const DISPUTE_STATUSES = [
  "opened",
  "under_review",
  "evidence_submitted",
  "won",
  "lost",
  "reversed",
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** Financial Security Engine Outcomes (never auto-confiscates or auto-bans) */
export const FINANCIAL_SECURITY_OUTCOMES = [
  "allow",
  "require_additional_verification",
  "hold_rewards",
  "manual_review",
  "reject_evidence",
  "escalate_security",
] as const;
export type FinancialSecurityOutcome = (typeof FINANCIAL_SECURITY_OUTCOMES)[number];

/** Strict formal state machine transitions for Invoice Payment Lifecycle. */
export const PERMITTED_INVOICE_TRANSITIONS: Readonly<
  Record<InvoicePaymentStatus, readonly InvoicePaymentStatus[]>
> = {
  created: ["awaiting_payment", "cancelled", "failed", "expired"],
  awaiting_payment: [
    "payment_detected",
    "awaiting_confirmations",
    "verification_in_progress",
    "expired",
    "cancelled",
    "failed",
    "underpaid",
    "overpaid",
    "manual_review_required",
    "fraud_invalidated",
  ],
  payment_detected: [
    "awaiting_confirmations",
    "verification_in_progress",
    "underpaid",
    "overpaid",
    "manual_review_required",
    "failed",
    "expired",
    "fraud_invalidated",
  ],
  awaiting_confirmations: [
    "awaiting_confirmations",
    "verification_in_progress",
    "verified",
    "underpaid",
    "overpaid",
    "manual_review_required",
    "failed",
    "fraud_invalidated",
  ],
  verification_in_progress: [
    "verified",
    "underpaid",
    "overpaid",
    "manual_review_required",
    "failed",
    "fraud_invalidated",
  ],
  verified: [
    "settled",
    "completed",
    "manual_review_required",
    "disputed",
    "refund_pending",
    "reversed",
    "fraud_invalidated",
  ],
  settled: [
    "completed",
    "disputed",
    "refund_pending",
    "partially_refunded",
    "refunded",
    "reversed",
    "fraud_invalidated",
  ],
  completed: [
    "disputed",
    "refund_pending",
    "partially_refunded",
    "refunded",
    "reversed",
    "fraud_invalidated",
  ],
  expired: ["payment_detected", "manual_review_required"],
  cancelled: [],
  failed: ["manual_review_required"],
  underpaid: [
    "payment_detected",
    "awaiting_confirmations",
    "manual_review_required",
    "expired",
    "refund_pending",
  ],
  overpaid: ["verified", "settled", "completed", "manual_review_required", "refund_pending"],
  manual_review_required: [
    "verified",
    "settled",
    "completed",
    "failed",
    "refund_pending",
    "fraud_invalidated",
    "cancelled",
  ],
  disputed: ["completed", "reversed", "refunded", "fraud_invalidated"],
  refund_pending: ["partially_refunded", "refunded", "completed", "failed"],
  partially_refunded: ["refund_pending", "refunded", "disputed", "reversed"],
  refunded: [],
  reversed: [],
  fraud_invalidated: [],
};

export function canTransitionInvoiceStatus(
  from: InvoicePaymentStatus,
  to: InvoicePaymentStatus,
): boolean {
  if (from === to) return false;
  return PERMITTED_INVOICE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertInvoiceTransition(
  from: InvoicePaymentStatus,
  to: InvoicePaymentStatus,
): void {
  if (!canTransitionInvoiceStatus(from, to)) {
    throw new Error(`Invalid invoice lifecycle transition: ${from} -> ${to}`);
  }
}

export const PROVISIONAL_PRO_PRICE_USD_CENTS = 500; // $5.00 USD provisional one-time
export const PROVISIONAL_SUPPORT_PRESET_CENTS = [
  1_000, // $10
  2_500, // $25
  5_000, // $50
  10_000, // $100
  20_000, // $200
  50_000, // $500
  100_000, // $1,000
  500_000, // $5,000
  1_000_000, // $10,000
] as const;

export const PROVISIONAL_CUSTOM_SUPPORT_MIN_CENTS = 500; // $5.00 provisional min
export const PROVISIONAL_CUSTOM_SUPPORT_MAX_CENTS = 1_000_000; // $10,000.00 provisional max
export const PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS = 100_000; // $1,000+ provisional manual review / extra finality

export interface CommercialQuotaBundle {
  maxPortfolioCollections: number;
  maxItemsPerCollection: number;
  maxAttachmentsPerItem: number;
  maxPersonalSubpages: number;
  maxSavedProfileRevisions: number;
  maxAnchoredDecorations: number;
}

/**
 * Commercial quotas remain strictly bounded by absolute platform security & parser limits:
 * - Never overrides CSS parser byte/rule caps, file upload size limits, moderation requirements,
 *   CPU budgets, or fail-closed production AV pipeline gates.
 */
export const STANDARD_COMMERCIAL_QUOTAS: Readonly<CommercialQuotaBundle> = {
  maxPortfolioCollections: 12,
  maxItemsPerCollection: 60,
  maxAttachmentsPerItem: 8,
  maxPersonalSubpages: 4,
  maxSavedProfileRevisions: 10,
  maxAnchoredDecorations: 12,
};

export const PROPOSED_PRO_COMMERCIAL_QUOTAS: Readonly<CommercialQuotaBundle> = {
  maxPortfolioCollections: 30,
  maxItemsPerCollection: 150,
  maxAttachmentsPerItem: 12,
  maxPersonalSubpages: 8, // Strictly <= compiler security ceiling of 8 pages
  maxSavedProfileRevisions: 30,
  maxAnchoredDecorations: 24, // Strictly <= compiler security ceiling of 24 decorations
};

export interface ProvisionalSupporterMilestoneSpec {
  slug: string;
  achievementSlug: string;
  name: string;
  thresholdUsdCents: number;
  sortOrder: number;
  grantsDiscordRoleKey: string | null;
  allowsPublicArchiveRecognition: boolean;
  rewardSummary: string;
  entitlementAssetCollectionSlug: string | null;
  artworkSlug: string;
}

export const PROVISIONAL_SUPPORTER_MILESTONES: readonly ProvisionalSupporterMilestoneSpec[] = [
  {
    slug: "founding-supporter",
    achievementSlug: "supporter-founding-supporter",
    name: "Founding Supporter",
    thresholdUsdCents: 500,
    sortOrder: 1,
    grantsDiscordRoleKey: "supporter_founding",
    allowsPublicArchiveRecognition: false,
    rewardSummary:
      "Founding Supporter achievement, Founding Supporter badge, optional supporter profile indicator, and designated Discord supporter role.",
    entitlementAssetCollectionSlug: "supporter-founding-collection",
    artworkSlug: "supporter-badge-founding",
  },
  {
    slug: "digital-friend",
    achievementSlug: "supporter-digital-friend",
    name: "Digital Friend",
    thresholdUsdCents: 1_000,
    sortOrder: 2,
    grantsDiscordRoleKey: "supporter_digital_friend",
    allowsPublicArchiveRecognition: false,
    rewardSummary:
      "Unique Digital Friend milestone achievement, additional supporter web badges, and exclusive decorative asset collection.",
    entitlementAssetCollectionSlug: "supporter-digital-friend-collection",
    artworkSlug: "supporter-badge-digital-friend",
  },
  {
    slug: "community-patron",
    achievementSlug: "supporter-community-patron",
    name: "Community Patron",
    thresholdUsdCents: 2_500,
    sortOrder: 3,
    grantsDiscordRoleKey: "supporter_community_patron",
    allowsPublicArchiveRecognition: false,
    rewardSummary:
      "Community Patron achievement, supporter identity style, and exclusive profile stickers and ornaments.",
    entitlementAssetCollectionSlug: "supporter-community-patron-collection",
    artworkSlug: "supporter-badge-community-patron",
  },
  {
    slug: "retro-enthusiast",
    achievementSlug: "supporter-retro-enthusiast",
    name: "Retro Enthusiast",
    thresholdUsdCents: 5_000,
    sortOrder: 4,
    grantsDiscordRoleKey: "supporter_retro_enthusiast",
    allowsPublicArchiveRecognition: false,
    rewardSummary:
      "Retro Enthusiast achievement, exclusive animated decoration collection, and retro-inspired supporter profile frames.",
    entitlementAssetCollectionSlug: "supporter-retro-enthusiast-collection",
    artworkSlug: "supporter-badge-retro-enthusiast",
  },
  {
    slug: "internet-guardian",
    achievementSlug: "supporter-internet-guardian",
    name: "Internet Guardian",
    thresholdUsdCents: 10_000,
    sortOrder: 5,
    grantsDiscordRoleKey: "supporter_internet_guardian",
    allowsPublicArchiveRecognition: false,
    rewardSummary:
      "Internet Guardian achievement, premium supporter visual collection, and additional achievement showcase presentation.",
    entitlementAssetCollectionSlug: "supporter-internet-guardian-collection",
    artworkSlug: "supporter-badge-internet-guardian",
  },
  {
    slug: "space-pioneer",
    achievementSlug: "supporter-space-pioneer",
    name: "Space Pioneer",
    thresholdUsdCents: 20_000,
    sortOrder: 6,
    grantsDiscordRoleKey: "supporter_space_pioneer",
    allowsPublicArchiveRecognition: true,
    rewardSummary:
      "Space Pioneer achievement, distinctive profile decorations, and optional recognition on the approved supporter recognition page.",
    entitlementAssetCollectionSlug: "supporter-space-pioneer-collection",
    artworkSlug: "supporter-badge-space-pioneer",
  },
  {
    slug: "golden-patron",
    achievementSlug: "supporter-golden-patron",
    name: "Golden Patron",
    thresholdUsdCents: 50_000,
    sortOrder: 7,
    grantsDiscordRoleKey: "supporter_golden_patron",
    allowsPublicArchiveRecognition: true,
    rewardSummary:
      "Golden Patron achievement, golden supporter artwork, exclusive metallic decorative collection, and optional premium supporter identity presentation.",
    entitlementAssetCollectionSlug: "supporter-golden-patron-collection",
    artworkSlug: "supporter-badge-golden-patron",
  },
  {
    slug: "digital-architect",
    achievementSlug: "supporter-digital-architect",
    name: "Digital Architect",
    thresholdUsdCents: 100_000,
    sortOrder: 8,
    grantsDiscordRoleKey: "supporter_digital_architect",
    allowsPublicArchiveRecognition: true,
    rewardSummary:
      "Digital Architect achievement, exclusive creative asset collection, optional access to designated development previews, and distinctive supporter showcase presentation.",
    entitlementAssetCollectionSlug: "supporter-digital-architect-collection",
    artworkSlug: "supporter-badge-digital-architect",
  },
  {
    slug: "legacy-builder",
    achievementSlug: "supporter-legacy-builder",
    name: "Legacy Builder",
    thresholdUsdCents: 500_000,
    sortOrder: 9,
    grantsDiscordRoleKey: "supporter_legacy_builder",
    allowsPublicArchiveRecognition: true,
    rewardSummary:
      "Legacy Builder achievement, exclusive legacy supporter collection, and optional permanent recognition on the dedicated supporter page subject to privacy and standing.",
    entitlementAssetCollectionSlug: "supporter-legacy-builder-collection",
    artworkSlug: "supporter-badge-legacy-builder",
  },
  {
    slug: "eternal-legacy",
    achievementSlug: "supporter-eternal-legacy",
    name: "Eternal Legacy",
    thresholdUsdCents: 1_000_000,
    sortOrder: 10,
    grantsDiscordRoleKey: "supporter_eternal_legacy",
    allowsPublicArchiveRecognition: true,
    rewardSummary:
      "Eternal Legacy achievement, highest proposed supporter recognition, exclusive legacy artwork, and optional recognition in the dedicated Project Space supporter archive.",
    entitlementAssetCollectionSlug: "supporter-eternal-legacy-collection",
    artworkSlug: "supporter-badge-eternal-legacy",
  },
] as const;

export function resolveSupporterMilestone(
  verifiedUsdCents: number,
): ProvisionalSupporterMilestoneSpec | null {
  if (!Number.isFinite(verifiedUsdCents) || verifiedUsdCents < 500) return null;
  let highest: ProvisionalSupporterMilestoneSpec | null = null;
  for (const m of PROVISIONAL_SUPPORTER_MILESTONES) {
    if (verifiedUsdCents >= m.thresholdUsdCents) {
      highest = m;
    }
  }
  return highest;
}

/**
 * Exact integer/BigInt financial arithmetic — ZERO IEEE-754 floating point!
 *
 * `usdPerWholeCoinMicros`: exact price of 1 whole coin in micro-USD (1 USD = 1_000_000 micro-USD).
 * E.g. $80,000.00 / BTC => 80_000_000_000n micro-USD.
 *
 * Computes ceiling-rounded atomic units so merchant is never systematically underpaid by rounding dust:
 *   atomic = ceil( (fiatUsdCents * 10_000 * 10^decimals) / usdPerWholeCoinMicros )
 */
export function quoteUsdCentsToCryptoAtomic(
  fiatUsdCents: number,
  asset: CryptoAsset,
  usdPerWholeCoinMicros: bigint,
): bigint {
  if (!Number.isSafeInteger(fiatUsdCents) || fiatUsdCents <= 0) {
    throw new Error("fiatUsdCents must be a positive safe integer");
  }
  if (usdPerWholeCoinMicros <= 0n) {
    throw new Error("usdPerWholeCoinMicros must be positive");
  }
  const decimals = BigInt(CRYPTO_ASSET_DECIMALS[asset]);
  const scale = 10n ** decimals;
  // 1 cent = 10_000 micro-USD
  const fiatMicros = BigInt(fiatUsdCents) * 10_000n;
  const numerator = fiatMicros * scale;
  // Ceiling division: (numerator + denom - 1) / denom
  const atomic = (numerator + usdPerWholeCoinMicros - 1n) / usdPerWholeCoinMicros;
  const minFloor = CRYPTO_ASSET_MIN_ATOMIC[asset];
  if (atomic < minFloor) {
    throw new Error(`Quoted ${asset} amount falls below minimum safe dust threshold`);
  }
  return atomic;
}

/**
 * Inverse exact conversion: atomic crypto units -> floor-rounded USD cents using recorded rate snapshot.
 */
export function cryptoAtomicToUsdCents(
  atomicAmount: bigint,
  asset: CryptoAsset,
  usdPerWholeCoinMicros: bigint,
): number {
  if (atomicAmount < 0n || usdPerWholeCoinMicros <= 0n) {
    throw new Error("Invalid atomicAmount or exchange rate");
  }
  const scale = 10n ** BigInt(CRYPTO_ASSET_DECIMALS[asset]);
  const fiatMicros = (atomicAmount * usdPerWholeCoinMicros) / scale;
  const cents = fiatMicros / 10_000n;
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Converted USD cents exceeds safe integer range");
  }
  return Number(cents);
}

/** Format atomic BigInt into an exact fixed/trimmed decimal string (no floating point). */
export function formatAtomicToDecimal(
  atomic: bigint | string,
  asset: CryptoAsset,
  maxTrimmedFractionalDigits?: number,
): string {
  const val = typeof atomic === "bigint" ? atomic : BigInt(atomic);
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const decimals = CRYPTO_ASSET_DECIMALS[asset];
  const str = abs.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  let frac = str.slice(str.length - decimals);
  if (maxTrimmedFractionalDigits !== undefined && maxTrimmedFractionalDigits < decimals) {
    frac = frac.slice(0, maxTrimmedFractionalDigits);
  }
  frac = frac.replace(/0+$/, "");
  if (frac.length === 0) {
    return `${negative ? "-" : ""}${whole}`;
  }
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

/** Parse a clean decimal string into exact BigInt atomic units (rejects scientific notation / excess precision). */
export function parseDecimalToAtomic(decimalStr: string, asset: CryptoAsset): bigint {
  const trimmed = decimalStr.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid decimal crypto amount: "${decimalStr}"`);
  }
  const decimals = CRYPTO_ASSET_DECIMALS[asset];
  const [whole, fracRaw = ""] = trimmed.split(".");
  if (fracRaw.length > decimals) {
    throw new Error(`Amount exceeds maximum precision (${decimals} decimals) for ${asset}`);
  }
  const fracPadded = fracRaw.padEnd(decimals, "0");
  return BigInt(whole + fracPadded);
}

export function formatUsdCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${negative ? "-" : ""}$${dollars.toLocaleString("en-US")}.${rem.toString().padStart(2, "0")}`;
}

/**
 * Strictly rejects any cryptocurrency private key, extended private key, WIF, or BIP39 seed phrase
 * from ever entering Project Space configuration, APIs, support tickets, or database records.
 */
const PRIVATE_KEY_PATTERNS: ReadonlyArray<{ code: string; re: RegExp }> = [
  {
    code: "EXTENDED_PRIVATE_KEY",
    re: /\b(?:xprv|yprv|zprv|tprv|uprv|vprv|Ltpv|Mtpv)[1-9A-HJ-NP-Za-km-z]{60,}\b/,
  },
  { code: "RAW_HEX_PRIVATE_KEY", re: /\b(?:0x)?[0-9a-fA-F]{64}\b/ },
  { code: "WIF_PRIVATE_KEY", re: /\b[5KL9c][1-9A-HJ-NP-Za-km-z]{50,51}\b/ },
  {
    code: "SOLANA_SECRET_KEY_ARRAY",
    re: /\[\s*(?:\d{1,3}\s*,\s*){31,63}\d{1,3}\s*\]/,
  },
  {
    code: "SEED_PHRASE_HINT",
    re: /\b(?:seed\s*phrase|recovery\s*phrase|mnemonic|private\s*key|spending\s*key|wallet\s*password|passphrase)\s*[:=]\s*\S+/i,
  },
];

export function detectForbiddenPrivateKeyMaterial(
  input: string,
  options?: { allowTxHash64Hex?: boolean },
): string | null {
  for (const p of PRIVATE_KEY_PATTERNS) {
    if (options?.allowTxHash64Hex && p.code === "RAW_HEX_PRIVATE_KEY") continue;
    if (p.re.test(input)) return p.code;
  }
  // Detect likely 12/15/18/24 lowercase-word BIP39 mnemonic strings submitted verbatim
  const words = input.trim().split(/\s+/);
  if (
    (words.length === 12 || words.length === 15 || words.length === 18 || words.length === 24) &&
    words.every((w) => /^[a-z]{3,10}$/.test(w))
  ) {
    return "POSSIBLE_SEED_PHRASE_WORDS";
  }
  return null;
}

export interface ChainValidationResult {
  valid: boolean;
  reasonCode: string | null;
  normalizedValue: string;
  addressKind?: string;
}

/**
 * Chain-specific public receiving address validator for BTC, LTC, ETH, and SOL.
 * Strictly validates network prefix / format and rejects any private key or spending credential.
 */
export function validateChainPublicAddress(
  asset: CryptoAsset,
  network: string,
  address: string,
): ChainValidationResult {
  const trimmed = address.trim();
  const forbidden = detectForbiddenPrivateKeyMaterial(trimmed);
  if (forbidden) {
    return {
      valid: false,
      reasonCode: `FORBIDDEN_SECRET_MATERIAL:${forbidden}`,
      normalizedValue: "",
    };
  }
  if (!trimmed) {
    return { valid: false, reasonCode: "EMPTY_ADDRESS", normalizedValue: "" };
  }

  if (asset === "BTC") {
    const isMainnet = network === CRYPTO_NETWORKS.BTC.mainnet;
    const isTestnet = network === CRYPTO_NETWORKS.BTC.testnet;
    if (!isMainnet && !isTestnet) {
      return { valid: false, reasonCode: "INVALID_BTC_NETWORK", normalizedValue: "" };
    }
    const lower = trimmed.toLowerCase();
    const expectedHrp = isMainnet ? "bc1" : "tb1";
    if (lower.startsWith(expectedHrp) && /^[a-z0-9]{26,90}$/.test(lower)) {
      return { valid: true, reasonCode: null, normalizedValue: lower, addressKind: "bech32" };
    }
    if (isMainnet && /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "base58" };
    }
    if (isTestnet && /^[mn2][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "base58" };
    }
    return { valid: false, reasonCode: "INVALID_BTC_ADDRESS_FOR_NETWORK", normalizedValue: "" };
  }

  if (asset === "LTC") {
    const isMainnet = network === CRYPTO_NETWORKS.LTC.mainnet;
    const isTestnet = network === CRYPTO_NETWORKS.LTC.testnet;
    if (!isMainnet && !isTestnet) {
      return { valid: false, reasonCode: "INVALID_LTC_NETWORK", normalizedValue: "" };
    }
    const lower = trimmed.toLowerCase();
    const expectedHrp = isMainnet ? "ltc1" : "tltc1";
    if (lower.startsWith(expectedHrp) && /^[a-z0-9]{28,90}$/.test(lower)) {
      return { valid: true, reasonCode: null, normalizedValue: lower, addressKind: "bech32" };
    }
    if (isMainnet && /^[LM3][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "base58" };
    }
    if (isTestnet && /^[mnQ2][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "base58" };
    }
    return { valid: false, reasonCode: "INVALID_LTC_ADDRESS_FOR_NETWORK", normalizedValue: "" };
  }

  if (asset === "ETH") {
    if (network !== CRYPTO_NETWORKS.ETH.mainnet && network !== CRYPTO_NETWORKS.ETH.testnet) {
      return { valid: false, reasonCode: "INVALID_ETH_NETWORK", normalizedValue: "" };
    }
    if (/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
      return {
        valid: true,
        reasonCode: null,
        normalizedValue: trimmed.toLowerCase(),
        addressKind: "evm_hex_20b",
      };
    }
    return { valid: false, reasonCode: "INVALID_ETH_ADDRESS_FORMAT", normalizedValue: "" };
  }

  // SOL: Base58 Ed25519 public key (32 bytes -> 32..44 base58 chars; never a 64-byte secret key)
  if (network !== CRYPTO_NETWORKS.SOL.mainnet && network !== CRYPTO_NETWORKS.SOL.testnet) {
    return { valid: false, reasonCode: "INVALID_SOL_NETWORK", normalizedValue: "" };
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
    return {
      valid: true,
      reasonCode: null,
      normalizedValue: trimmed,
      addressKind: "ed25519_base58_pubkey",
    };
  }
  return { valid: false, reasonCode: "INVALID_SOL_PUBKEY_FORMAT", normalizedValue: "" };
}

/**
 * Validates a watch-only public descriptor (extended public key, public address pool, or single watch-only address).
 * Rejects private keys, seed phrases, and mismatched network descriptors.
 */
export function validateWatchOnlyDescriptor(
  asset: CryptoAsset,
  network: string,
  descriptor: string,
): ChainValidationResult {
  const trimmed = descriptor.trim();
  const forbidden = detectForbiddenPrivateKeyMaterial(trimmed);
  if (forbidden) {
    return {
      valid: false,
      reasonCode: `FORBIDDEN_SECRET_MATERIAL:${forbidden}`,
      normalizedValue: "",
    };
  }
  if (!trimmed || trimmed.length > 512) {
    return { valid: false, reasonCode: "INVALID_DESCRIPTOR_LENGTH", normalizedValue: "" };
  }

  // Allow synthetic local watch-only markers explicitly prefixed with `watchonly:` or `xpub`/`zpub`/`tpub`/`Ltub`
  if (trimmed.startsWith("watchonly:")) {
    if (trimmed.length < 16) {
      return { valid: false, reasonCode: "WATCHONLY_DESCRIPTOR_TOO_SHORT", normalizedValue: "" };
    }
    return {
      valid: true,
      reasonCode: null,
      normalizedValue: trimmed,
      addressKind: "watchonly_descriptor",
    };
  }

  if (asset === "BTC") {
    const isMainnet = network === CRYPTO_NETWORKS.BTC.mainnet;
    const allowedPrefixes = isMainnet ? /^(?:xpub|ypub|zpub)/ : /^(?:tpub|upub|vpub)/;
    if (allowedPrefixes.test(trimmed) && /^[1-9A-HJ-NP-Za-km-z]{80,120}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "bip32_xpub" };
    }
    return validateChainPublicAddress(asset, network, trimmed);
  }

  if (asset === "LTC") {
    const isMainnet = network === CRYPTO_NETWORKS.LTC.mainnet;
    const allowedPrefixes = isMainnet ? /^(?:Ltub|Mtub|xpub|zpub)/ : /^(?:ttub|tpub|vpub)/;
    if (allowedPrefixes.test(trimmed) && /^[1-9A-HJ-NP-Za-km-z]{80,120}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "ltc_xpub" };
    }
    return validateChainPublicAddress(asset, network, trimmed);
  }

  if (asset === "ETH") {
    if (/^(?:xpub|tpub)[1-9A-HJ-NP-Za-km-z]{80,120}$/.test(trimmed)) {
      return { valid: true, reasonCode: null, normalizedValue: trimmed, addressKind: "evm_xpub" };
    }
    return validateChainPublicAddress(asset, network, trimmed);
  }

  // SOL: Ed25519 does not support non-hardened BIP32 public-key child derivation; require single watch-only
  // public key or explicit `solpool:<pubkey1>,<pubkey2>,...` watch-only address pool.
  if (trimmed.startsWith("solpool:")) {
    const parts = trimmed
      .slice("solpool:".length)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      return { valid: false, reasonCode: "EMPTY_SOL_ADDRESS_POOL", normalizedValue: "" };
    }
    for (const p of parts) {
      const check = validateChainPublicAddress("SOL", network, p);
      if (!check.valid) return check;
    }
    return {
      valid: true,
      reasonCode: null,
      normalizedValue: trimmed,
      addressKind: "sol_watchonly_pool",
    };
  }
  return validateChainPublicAddress("SOL", network, trimmed);
}

/**
 * Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) in CSV financial exports.
 */
export function escapeCsvCellSafe(raw: unknown): string {
  const s = raw === null || raw === undefined ? "" : String(raw);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}
