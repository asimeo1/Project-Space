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
    code: "SEED_PHRASE_HINT",
    re: /\b(?:seed\s*phrase|recovery\s*phrase|mnemonic|private\s*key)\s*[:=]\s*\S+/i,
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
