import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database, Tx } from "./client.js";

const PROVISIONAL_PRO_PRICE_USD_CENTS = 500;
const PROVISIONAL_SUPPORT_PRESET_CENTS = [
  1_000, 2_500, 5_000, 10_000, 20_000, 50_000, 100_000, 500_000, 1_000_000,
] as const;
const PROVISIONAL_CUSTOM_SUPPORT_MIN_CENTS = 500;
const PROVISIONAL_CUSTOM_SUPPORT_MAX_CENTS = 1_000_000;
const PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS = 100_000;
const STANDARD_COMMERCIAL_QUOTAS = {
  maxPortfolioCollections: 12,
  maxItemsPerCollection: 60,
  maxAttachmentsPerItem: 8,
  maxPersonalSubpages: 4,
  maxSavedProfileRevisions: 10,
  maxAnchoredDecorations: 12,
} as const;
const PROPOSED_PRO_COMMERCIAL_QUOTAS = {
  maxPortfolioCollections: 30,
  maxItemsPerCollection: 150,
  maxAttachmentsPerItem: 12,
  maxPersonalSubpages: 8,
  maxSavedProfileRevisions: 30,
  maxAnchoredDecorations: 24,
} as const;
const PROVISIONAL_SUPPORTER_MILESTONES = [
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
      "Eternal Legacy achievement, bespoke curated supporter recognition, and optional permanent archive tribute subject to platform standing and privacy preferences.",
    entitlementAssetCollectionSlug: "supporter-eternal-legacy-collection",
    artworkSlug: "supporter-badge-eternal-legacy",
  },
] as const;
import {
  cryptoReceivingDestinations,
  financialLedgerAccounts,
  paymentPricingVersions,
  paymentProducts,
  paymentProviderConfigs,
  supporterMilestoneConfigs,
} from "./schema/payments.js";
import { achievementArtworkAssets, achievementDefinitions } from "./schema/progression.js";

function deterministicHash(tag: string): string {
  return createHash("sha256").update(`project-space-p10:${tag}`).digest("hex");
}

const PHASE10_LEDGER_ACCOUNTS = [
  {
    accountCode: "asset:stripe_receivable:USD",
    name: "Stripe Receivable (USD)",
    accountType: "asset",
    assetCode: "USD",
    description: "Verified gross Stripe fiat settlements receivable in USD cents",
  },
  {
    accountCode: "asset:paypal_receivable:USD",
    name: "PayPal Receivable (USD)",
    accountType: "asset",
    assetCode: "USD",
    description: "Verified gross PayPal fiat captures receivable in USD cents",
  },
  {
    accountCode: "asset:crypto_valuation:USD",
    name: "Cryptocurrency Fiat Valuation (USD)",
    accountType: "asset",
    assetCode: "USD",
    description: "USD valuation at payment time of verified cryptocurrency receipts",
  },
  {
    accountCode: "asset:crypto_watch:BTC",
    name: "Bitcoin Watch-Only Treasury (satoshis)",
    accountType: "asset",
    assetCode: "BTC",
    description: "Verified on-chain BTC outputs observed on watch-only addresses",
  },
  {
    accountCode: "asset:crypto_watch:LTC",
    name: "Litecoin Watch-Only Treasury (litoshis)",
    accountType: "asset",
    assetCode: "LTC",
    description: "Verified on-chain LTC outputs observed on watch-only addresses",
  },
  {
    accountCode: "asset:crypto_watch:ETH",
    name: "Ethereum Watch-Only Treasury (wei)",
    accountType: "asset",
    assetCode: "ETH",
    description: "Verified on-chain native ETH transfers observed on watch-only addresses",
  },
  {
    accountCode: "asset:crypto_watch:SOL",
    name: "Solana Watch-Only Treasury (lamports)",
    accountType: "asset",
    assetCode: "SOL",
    description: "Verified on-chain native SOL transfers observed on watch-only addresses",
  },
  {
    accountCode: "revenue:pro_membership:USD",
    name: "Lifetime Pro Membership Gross Revenue (USD)",
    accountType: "revenue",
    assetCode: "USD",
    description: "Gross verified one-time Project Space Pro membership purchases",
  },
  {
    accountCode: "revenue:voluntary_support:USD",
    name: "Voluntary Support Contributions Gross (USD)",
    accountType: "revenue",
    assetCode: "USD",
    description: "Gross verified voluntary Project Space support contributions",
  },
  {
    accountCode: "revenue:crypto_receipts:BTC",
    name: "Cryptocurrency Receipts Offset (BTC)",
    accountType: "revenue",
    assetCode: "BTC",
    description: "Offsetting credit for verified BTC atomic receipts",
  },
  {
    accountCode: "revenue:crypto_receipts:LTC",
    name: "Cryptocurrency Receipts Offset (LTC)",
    accountType: "revenue",
    assetCode: "LTC",
    description: "Offsetting credit for verified LTC atomic receipts",
  },
  {
    accountCode: "revenue:crypto_receipts:ETH",
    name: "Cryptocurrency Receipts Offset (ETH)",
    accountType: "revenue",
    assetCode: "ETH",
    description: "Offsetting credit for verified ETH atomic receipts",
  },
  {
    accountCode: "revenue:crypto_receipts:SOL",
    name: "Cryptocurrency Receipts Offset (SOL)",
    accountType: "revenue",
    assetCode: "SOL",
    description: "Offsetting credit for verified SOL atomic receipts",
  },
  {
    accountCode: "expense:provider_fees:USD",
    name: "Payment Provider Processing Fees (USD)",
    accountType: "expense",
    assetCode: "USD",
    description: "Stripe/PayPal transaction processing fees (never reduces supporter recognition)",
  },
  {
    accountCode: "contra:refunds:USD",
    name: "Refunds Contra-Revenue (USD)",
    accountType: "contra_revenue",
    assetCode: "USD",
    description: "Full and partial refunds issued against verified purchases/support",
  },
  {
    accountCode: "contra:disputes_chargebacks:USD",
    name: "Disputes & Chargebacks Reserve (USD)",
    accountType: "contra_revenue",
    assetCode: "USD",
    description: "Disputed or chargeback-reversed financial amounts",
  },
  {
    accountCode: "suspense:unallocated_receipts:USD",
    name: "Unallocated Receipts Suspense (USD)",
    accountType: "suspense",
    assetCode: "USD",
    description: "Observed financial receipts pending manual attribution or reconciliation",
  },
  {
    accountCode: "suspense:manual_adjustments:USD",
    name: "Manual Reconciliation Adjustments (USD)",
    accountType: "suspense",
    assetCode: "USD",
    description: "Audited compensating adjustments authorized via step-up MFA",
  },
] as const;

export interface Phase10SeedOptions {
  environment?: "local" | "test" | "staging" | "production";
  seedLocalTestnetDestinations?: boolean;
}

/**
 * Idempotently seeds Phase 10 provisional payment products, pricing versions, provider registry,
 * double-entry chart of accounts, 10 supporter milestones, 11 zero-XP supporter/Pro achievements,
 * provisional badge artwork catalogue, and (strictly in local/test) synthetic testnet watch-only
 * receiving destinations.
 */
export async function seedPhase10Catalogue(
  db: Database | Tx,
  options: Phase10SeedOptions = {},
): Promise<void> {
  const env = options.environment ?? "local";
  const isLocalOrTest = env === "local" || env === "test";

  // 1. Ledger Chart of Accounts
  for (const acct of PHASE10_LEDGER_ACCOUNTS) {
    await db
      .insert(financialLedgerAccounts)
      .values({
        accountCode: acct.accountCode,
        name: acct.name,
        accountType: acct.accountType,
        assetCode: acct.assetCode,
        description: acct.description,
      })
      .onConflictDoNothing({ target: financialLedgerAccounts.accountCode });
  }

  // 2. Payment Provider Registry (all providers independently toggleable; approved_for_production = false)
  const providerRows = [
    {
      providerKey: "stripe",
      displayName: "Stripe Checkout (Cards & Wallets)",
      providerType: "fiat_hosted",
      supportedProductsJson: ["project_space_pro", "voluntary_support"],
      supportedCurrenciesJson: ["USD"],
      supportedNetworksJson: [],
      environment: isLocalOrTest ? env : "production",
      isEnabled: isLocalOrTest,
      isMaintenance: false,
      healthStatus: isLocalOrTest ? "healthy" : "unconfigured",
      configState: isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed",
      approvedForProduction: false,
      supportsRefunds: true,
      supportsAutomatedVerification: true,
      confirmationPolicyJson: { requiresPaymentIntentSucceeded: true },
      quoteTtlSeconds: 1800,
      highValueReviewMinor: PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS,
    },
    {
      providerKey: "paypal",
      displayName: "PayPal Checkout",
      providerType: "fiat_hosted",
      supportedProductsJson: ["project_space_pro", "voluntary_support"],
      supportedCurrenciesJson: ["USD"],
      supportedNetworksJson: [],
      environment: isLocalOrTest ? env : "production",
      isEnabled: isLocalOrTest,
      isMaintenance: false,
      healthStatus: isLocalOrTest ? "healthy" : "unconfigured",
      configState: isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed",
      approvedForProduction: false,
      supportsRefunds: true,
      supportsAutomatedVerification: true,
      confirmationPolicyJson: { requiresServerCaptureVerification: true },
      quoteTtlSeconds: 1800,
      highValueReviewMinor: PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS,
    },
    {
      providerKey: "crypto_btc",
      displayName: "Bitcoin (BTC)",
      providerType: "cryptocurrency",
      supportedProductsJson: ["project_space_pro", "voluntary_support"],
      supportedCurrenciesJson: ["USD"],
      supportedNetworksJson: [isLocalOrTest ? "bitcoin_testnet" : "bitcoin_mainnet"],
      environment: isLocalOrTest ? env : "production",
      isEnabled: isLocalOrTest,
      isMaintenance: false,
      healthStatus: isLocalOrTest ? "healthy" : "unconfigured",
      configState: isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed",
      approvedForProduction: false,
      supportsRefunds: false, // Never automated crypto refunds from website
      supportsAutomatedVerification: true,
      confirmationPolicyJson: {
        firstConfirmationNotice: 1,
        standardRequiredConfirmations: 2,
        highValueRequiredConfirmations: 6,
      },
      quoteTtlSeconds: 900,
      highValueReviewMinor: PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS,
    },
    {
      providerKey: "crypto_ltc",
      displayName: "Litecoin (LTC)",
      providerType: "cryptocurrency",
      supportedProductsJson: ["project_space_pro", "voluntary_support"],
      supportedCurrenciesJson: ["USD"],
      supportedNetworksJson: [isLocalOrTest ? "litecoin_testnet" : "litecoin_mainnet"],
      environment: isLocalOrTest ? env : "production",
      isEnabled: isLocalOrTest,
      isMaintenance: false,
      healthStatus: isLocalOrTest ? "healthy" : "unconfigured",
      configState: isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed",
      approvedForProduction: false,
      supportsRefunds: false,
      supportsAutomatedVerification: true,
      confirmationPolicyJson: {
        firstConfirmationNotice: 1,
        standardRequiredConfirmations: 3,
        highValueRequiredConfirmations: 12,
      },
      quoteTtlSeconds: 900,
      highValueReviewMinor: PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS,
    },
    {
      providerKey: "crypto_eth",
      displayName: "Ethereum (Native ETH)",
      providerType: "cryptocurrency",
      supportedProductsJson: ["project_space_pro", "voluntary_support"],
      supportedCurrenciesJson: ["USD"],
      supportedNetworksJson: [isLocalOrTest ? "ethereum_sepolia" : "ethereum_mainnet"],
      environment: isLocalOrTest ? env : "production",
      isEnabled: isLocalOrTest,
      isMaintenance: false,
      healthStatus: isLocalOrTest ? "healthy" : "unconfigured",
      configState: isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed",
      approvedForProduction: false,
      supportsRefunds: false,
      supportsAutomatedVerification: true,
      confirmationPolicyJson: {
        firstConfirmationNotice: 1,
        standardRequiredConfirmations: 6,
        highValueRequiredConfirmations: 32,
        requireNativeEthOnly: true,
      },
      quoteTtlSeconds: 900,
      highValueReviewMinor: PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS,
    },
    {
      providerKey: "crypto_sol",
      displayName: "Solana (Native SOL)",
      providerType: "cryptocurrency",
      supportedProductsJson: ["project_space_pro", "voluntary_support"],
      supportedCurrenciesJson: ["USD"],
      supportedNetworksJson: [isLocalOrTest ? "solana_devnet" : "solana_mainnet"],
      environment: isLocalOrTest ? env : "production",
      isEnabled: isLocalOrTest,
      isMaintenance: false,
      healthStatus: isLocalOrTest ? "healthy" : "unconfigured",
      configState: isLocalOrTest ? "local_synthetic" : "unconfigured_fail_closed",
      approvedForProduction: false,
      supportsRefunds: false,
      supportsAutomatedVerification: true,
      confirmationPolicyJson: {
        firstConfirmationNotice: 1,
        standardRequiredConfirmations: 1,
        requireCommitment: "finalized",
        requireNativeSolOnly: true,
      },
      quoteTtlSeconds: 900,
      highValueReviewMinor: PROVISIONAL_HIGH_VALUE_REVIEW_THRESHOLD_CENTS,
    },
  ];

  for (const p of providerRows) {
    await db
      .insert(paymentProviderConfigs)
      .values(p)
      .onConflictDoNothing({ target: paymentProviderConfigs.providerKey });
  }

  // 3. Payment Products & Versioned Pricing
  await db
    .insert(paymentProducts)
    .values([
      {
        productKey: "project_space_pro",
        version: 1,
        displayName: "Project Space Pro (One-Time Membership)",
        description:
          "One-time membership unlock granting the Project Space Pro badge, Founding Supporter milestone eligibility, expanded creative portfolio & profile customization allowances within platform safety limits, Pro creative asset collections, and optional Discord role synchronization. Never sells XP, trust levels, or moderation immunity.",
        productKind: "one_time_membership",
        isAvailable: true,
        termsVersion: "provisional-pro-v1",
        entitlementBundleJson: {
          proMembership: true,
          grantsDiscordRoleKey: "project_space_pro",
          assetTiers: ["pro_supporter"],
          quotas: PROPOSED_PRO_COMMERCIAL_QUOTAS,
          standardQuotasReference: STANDARD_COMMERCIAL_QUOTAS,
          countsTowardSupporterMilestones: true,
          experimentalCreativePreviewOptIn: true,
        },
        approvedForProduction: false,
      },
      {
        productKey: "voluntary_support",
        version: 1,
        displayName: "Support Project Space",
        description:
          "Voluntary support contribution helping fund continued development, hosting and infrastructure, community safety, creative tools, preservation of the classic internet experience, and future Project Space projects. Contributions do not promise physical goods, financial returns, equity, or tax deductibility.",
        productKind: "voluntary_support",
        isAvailable: true,
        termsVersion: "provisional-support-v1",
        entitlementBundleJson: {
          grantsProAutomatically: false,
          countsTowardSupporterMilestones: true,
        },
        approvedForProduction: false,
      },
    ])
    .onConflictDoNothing({ target: paymentProducts.productKey });

  const [proProduct] = await db
    .select()
    .from(paymentProducts)
    .where(eq(paymentProducts.productKey, "project_space_pro"))
    .limit(1);
  const [supportProduct] = await db
    .select()
    .from(paymentProducts)
    .where(eq(paymentProducts.productKey, "voluntary_support"))
    .limit(1);

  if (proProduct) {
    await db
      .insert(paymentPricingVersions)
      .values({
        productId: proProduct.id,
        version: 1,
        currency: "USD",
        unitAmountMinor: PROVISIONAL_PRO_PRICE_USD_CENTS,
        presetAmountsMinorJson: [PROVISIONAL_PRO_PRICE_USD_CENTS],
        customMinMinor: null,
        customMaxMinor: null,
        eligibleProvidersJson: [
          "stripe",
          "paypal",
          "crypto_btc",
          "crypto_ltc",
          "crypto_eth",
          "crypto_sol",
        ],
        termsVersion: "provisional-pro-v1",
        isActive: true,
        approvedForProduction: false,
        changeReason: "initial_provisional_5_usd_one_time",
      })
      .onConflictDoNothing();
  }

  if (supportProduct) {
    await db
      .insert(paymentPricingVersions)
      .values({
        productId: supportProduct.id,
        version: 1,
        currency: "USD",
        unitAmountMinor: null,
        presetAmountsMinorJson: [...PROVISIONAL_SUPPORT_PRESET_CENTS],
        customMinMinor: PROVISIONAL_CUSTOM_SUPPORT_MIN_CENTS,
        customMaxMinor: PROVISIONAL_CUSTOM_SUPPORT_MAX_CENTS,
        eligibleProvidersJson: [
          "stripe",
          "paypal",
          "crypto_btc",
          "crypto_ltc",
          "crypto_eth",
          "crypto_sol",
        ],
        termsVersion: "provisional-support-v1",
        isActive: true,
        approvedForProduction: false,
        changeReason: "initial_provisional_support_presets",
      })
      .onConflictDoNothing();
  }

  // 4. Provisional Supporter & Pro Badge Artwork + Zero-XP Supporter Achievements + Milestones
  await db
    .insert(achievementArtworkAssets)
    .values({
      slug: "pro-membership-badge",
      kind: "achievement",
      name: "Project Space Pro Badge (Provisional)",
      altText: "Project Space Pro verified one-time member emblem (provisional placeholder)",
      storageKey: "provisional/supporter/pro-membership-badge.png",
      sha256Hash: deterministicHash("pro-membership-badge"),
      mimeType: "image/png",
      width: 64,
      height: 64,
      licenseSpdx: "CC0-1.0",
      sourceType: "provisional_placeholder",
      availabilityStatus: "active",
    })
    .onConflictDoNothing({ target: achievementArtworkAssets.slug });

  await db
    .insert(achievementDefinitions)
    .values({
      slug: "supporter-project-space-pro",
      name: "Project Space Pro",
      description: "Activated lifetime Project Space Pro membership (provisional, 0 XP).",
      category: "supporter",
      achievementType: "one_time",
      rarityTier: "rare",
      xpBonus: 0, // NEVER sells XP!
      artworkSlug: "pro-membership-badge",
      criteriaJson: {
        financialProvenance: true,
        requiresEntitlement: "pro_membership",
        provisional: true,
      },
      stageGroup: "supporter_membership",
      stageOrder: 0,
      isHidden: false,
      isSeasonal: false,
      status: "active",
      rewardCosmeticSlug: "pro-membership-badge",
      sortOrder: 900,
    })
    .onConflictDoNothing({ target: achievementDefinitions.slug });

  for (const ms of PROVISIONAL_SUPPORTER_MILESTONES) {
    await db
      .insert(achievementArtworkAssets)
      .values({
        slug: ms.artworkSlug,
        kind: "achievement",
        name: `${ms.name} Badge (Provisional)`,
        altText: `${ms.name} supporter milestone badge (provisional placeholder artwork)`,
        storageKey: `provisional/supporter/${ms.artworkSlug}.png`,
        sha256Hash: deterministicHash(ms.artworkSlug),
        mimeType: "image/png",
        width: 64,
        height: 64,
        licenseSpdx: "CC0-1.0",
        sourceType: "provisional_placeholder",
        availabilityStatus: "active",
      })
      .onConflictDoNothing({ target: achievementArtworkAssets.slug });

    const rarityTier =
      ms.thresholdUsdCents >= 500_000
        ? "legendary"
        : ms.thresholdUsdCents >= 50_000
          ? "epic"
          : ms.thresholdUsdCents >= 5_000
            ? "rare"
            : ms.thresholdUsdCents >= 1_000
              ? "uncommon"
              : "common";

    await db
      .insert(achievementDefinitions)
      .values({
        slug: ms.achievementSlug,
        name: ms.name,
        description: `${ms.rewardSummary} (Provisional supporter milestone; awards 0 XP.)`,
        category: "supporter",
        achievementType: "multi_stage",
        rarityTier,
        xpBonus: 0, // Strictly zero XP for financial achievements!
        artworkSlug: ms.artworkSlug,
        criteriaJson: {
          financialProvenance: true,
          milestoneSlug: ms.slug,
          thresholdUsdCents: ms.thresholdUsdCents,
          provisional: true,
        },
        stageGroup: "supporter_milestones",
        stageOrder: ms.sortOrder,
        isHidden: false,
        isSeasonal: false,
        status: "active",
        rewardCosmeticSlug: ms.entitlementAssetCollectionSlug,
        sortOrder: 900 + ms.sortOrder,
      })
      .onConflictDoNothing({ target: achievementDefinitions.slug });

    await db
      .insert(supporterMilestoneConfigs)
      .values({
        slug: ms.slug,
        configVersion: 1,
        name: ms.name,
        thresholdUsdCents: ms.thresholdUsdCents,
        achievementSlug: ms.achievementSlug,
        artworkSlug: ms.artworkSlug,
        discordRoleKey: ms.grantsDiscordRoleKey,
        assetCollectionSlug: ms.entitlementAssetCollectionSlug,
        allowsPublicArchiveRecognition: ms.allowsPublicArchiveRecognition,
        grantsProAutomatically: false,
        rewardBundleJson: {
          summary: ms.rewardSummary,
          provisionalArtworkStatus: "provisional_placeholder",
          assetCollectionSlug: ms.entitlementAssetCollectionSlug,
        },
        sortOrder: ms.sortOrder,
        isEnabled: true,
        approvedForProduction: false,
      })
      .onConflictDoNothing({ target: supporterMilestoneConfigs.slug });
  }

  // 5. Local / Test Synthetic Watch-Only Testnet Receiving Destinations ONLY (NEVER production, NEVER private keys)
  if (isLocalOrTest && (options.seedLocalTestnetDestinations ?? true)) {
    const syntheticDestinations = [
      {
        assetCode: "BTC",
        network: "bitcoin_testnet",
        environment: env,
        label: "Local Synthetic BTC Testnet Watch-Only HD Account (Non-Spendable)",
        derivationMode: "hd_watch_only_xpub",
        // Watch-only synthetic descriptor marker (zero private key material!)
        watchOnlyDescriptorEncrypted:
          "watch_only_local_synthetic:tpubD6NzVbkrYhZ4XgiXtGrdW5XDAPFCL9h7we1vwb3s6M1P4testBTC",
        descriptorFingerprint: deterministicHash("local-btc-testnet-watch-only").slice(0, 16),
      },
      {
        assetCode: "LTC",
        network: "litecoin_testnet",
        environment: env,
        label: "Local Synthetic LTC Testnet Watch-Only HD Account (Non-Spendable)",
        derivationMode: "hd_watch_only_xpub",
        watchOnlyDescriptorEncrypted:
          "watch_only_local_synthetic:ttub4testLTCwatchOnlyDescriptorNonSpendablePublicKeyOnly",
        descriptorFingerprint: deterministicHash("local-ltc-testnet-watch-only").slice(0, 16),
      },
      {
        assetCode: "ETH",
        network: "ethereum_sepolia",
        environment: env,
        label: "Local Synthetic ETH Sepolia Watch-Only Deposit Derivation (Non-Spendable)",
        derivationMode: "hd_watch_only_xpub",
        watchOnlyDescriptorEncrypted:
          "watch_only_local_synthetic:xpub6testETHsepoliaWatchOnlyDepositDerivationPublicOnly",
        descriptorFingerprint: deterministicHash("local-eth-sepolia-watch-only").slice(0, 16),
      },
      {
        assetCode: "SOL",
        network: "solana_devnet",
        environment: env,
        label: "Local Synthetic SOL Devnet Watch-Only Public Address Pool (Non-Spendable)",
        derivationMode: "watch_only_address_pool",
        watchOnlyDescriptorEncrypted:
          "watch_only_local_synthetic:solDevnetWatchOnlyPublicPoolDescriptorNonSpendable",
        descriptorFingerprint: deterministicHash("local-sol-devnet-watch-only").slice(0, 16),
      },
    ];

    for (const dest of syntheticDestinations) {
      await db
        .insert(cryptoReceivingDestinations)
        .values({
          ...dest,
          keyVersion: "local-v1",
          nextDerivationIndex: 0,
          isActive: true,
          approvedForProduction: false,
        })
        .onConflictDoNothing();
    }
  }
}
