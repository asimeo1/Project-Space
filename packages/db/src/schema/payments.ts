import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { auditLogs } from "./audit.js";
import { users } from "./users.js";

export const paymentProducts = appSchema.table("payment_products", {
  id: uuid("id").defaultRandom().primaryKey(),
  productKey: text("product_key").notNull().unique(),
  version: integer("version").notNull().default(1),
  displayName: text("display_name").notNull(),
  description: text("description").notNull().default(""),
  productKind: text("product_kind").notNull(),
  isAvailable: boolean("is_available").notNull().default(true),
  termsVersion: text("terms_version").notNull().default("provisional-v1"),
  entitlementBundleJson: jsonb("entitlement_bundle_json")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  approvedForProduction: boolean("approved_for_production").notNull().default(false),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const paymentPricingVersions = appSchema.table(
  "payment_pricing_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => paymentProducts.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    currency: text("currency").notNull().default("USD"),
    unitAmountMinor: bigint("unit_amount_minor", { mode: "number" }),
    presetAmountsMinorJson: jsonb("preset_amounts_minor_json")
      .$type<number[]>()
      .notNull()
      .default([]),
    customMinMinor: bigint("custom_min_minor", { mode: "number" }),
    customMaxMinor: bigint("custom_max_minor", { mode: "number" }),
    eligibleProvidersJson: jsonb("eligible_providers_json")
      .$type<string[]>()
      .notNull()
      .default(["stripe", "paypal", "crypto_btc", "crypto_ltc", "crypto_eth", "crypto_sol"]),
    termsVersion: text("terms_version").notNull().default("provisional-v1"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    approvedForProduction: boolean("approved_for_production").notNull().default(false),
    changeReason: text("change_reason").notNull().default("initial_provisional_v1"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("payment_pricing_versions_prod_ver_uniq").on(t.productId, t.version)],
);

export const paymentProviderConfigs = appSchema.table("payment_provider_configs", {
  providerKey: text("provider_key").primaryKey(),
  displayName: text("display_name").notNull(),
  providerType: text("provider_type").notNull(),
  supportedProductsJson: jsonb("supported_products_json")
    .$type<string[]>()
    .notNull()
    .default(["project_space_pro", "voluntary_support"]),
  supportedCurrenciesJson: jsonb("supported_currencies_json")
    .$type<string[]>()
    .notNull()
    .default(["USD"]),
  supportedNetworksJson: jsonb("supported_networks_json").$type<string[]>().notNull().default([]),
  environment: text("environment").notNull().default("local"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  isMaintenance: boolean("is_maintenance").notNull().default(false),
  healthStatus: text("health_status").notNull().default("healthy"),
  configState: text("config_state").notNull().default("local_synthetic"),
  approvedForProduction: boolean("approved_for_production").notNull().default(false),
  supportsRefunds: boolean("supports_refunds").notNull().default(false),
  supportsAutomatedVerification: boolean("supports_automated_verification").notNull().default(true),
  confirmationPolicyJson: jsonb("confirmation_policy_json")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  quoteTtlSeconds: integer("quote_ttl_seconds").notNull().default(900),
  highValueReviewMinor: bigint("high_value_review_minor", { mode: "number" })
    .notNull()
    .default(100000),
  lastHealthCheckAt: timestamp("last_health_check_at", { withTimezone: true }),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const financialConfigRevisions = appSchema.table(
  "financial_config_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    configDomain: text("config_domain").notNull(),
    targetKey: text("target_key").notNull(),
    status: text("status").notNull().default("pending_second_approval"),
    beforeJson: jsonb("before_json").$type<Record<string, unknown>>().notNull().default({}),
    afterJson: jsonb("after_json").$type<Record<string, unknown>>().notNull().default({}),
    reason: text("reason").notNull(),
    requestedByUserId: uuid("requested_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    rejectedByUserId: uuid("rejected_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decisionReason: text("decision_reason"),
    requiresSecondApproval: boolean("requires_second_approval").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("financial_config_revisions_status_idx").on(t.status, t.configDomain, t.createdAt)],
);

export const exchangeRateSnapshots = appSchema.table(
  "exchange_rate_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    assetCode: text("asset_code").notNull(),
    quoteCurrency: text("quote_currency").notNull().default("USD"),
    rateMicrosPerUnit: numeric("rate_micros_per_unit", { precision: 38, scale: 0 }).notNull(),
    rateDecimalDisplay: text("rate_decimal_display").notNull(),
    sourceName: text("source_name").notNull(),
    secondarySourceName: text("secondary_source_name"),
    divergenceBps: integer("divergence_bps").notNull().default(0),
    isSynthetic: boolean("is_synthetic").notNull().default(false),
    environment: text("environment").notNull().default("local"),
    quotedAt: timestamp("quoted_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("exchange_rate_snapshots_asset_quoted_idx").on(t.assetCode, t.environment, t.quotedAt),
  ],
);

export const cryptoReceivingDestinations = appSchema.table(
  "crypto_receiving_destinations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    assetCode: text("asset_code").notNull(),
    network: text("network").notNull(),
    environment: text("environment").notNull().default("local"),
    label: text("label").notNull(),
    derivationMode: text("derivation_mode").notNull(),
    watchOnlyDescriptorEncrypted: text("watch_only_descriptor_encrypted").notNull(),
    descriptorFingerprint: text("descriptor_fingerprint").notNull(),
    keyVersion: text("key_version").notNull().default("v1"),
    nextDerivationIndex: integer("next_derivation_index").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    approvedForProduction: boolean("approved_for_production").notNull().default(false),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("crypto_dest_fingerprint_uniq").on(
      t.assetCode,
      t.network,
      t.environment,
      t.descriptorFingerprint,
    ),
  ],
);

export const paymentInvoices = appSchema.table(
  "payment_invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicRef: text("public_ref").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    productKey: text("product_key").notNull(),
    productVersion: integer("product_version").notNull(),
    pricingVersionId: uuid("pricing_version_id")
      .notNull()
      .references(() => paymentPricingVersions.id, { onDelete: "restrict" }),
    expectedFiatMinor: bigint("expected_fiat_minor", { mode: "number" }).notNull(),
    fiatCurrency: text("fiat_currency").notNull().default("USD"),
    providerKey: text("provider_key")
      .notNull()
      .references(() => paymentProviderConfigs.providerKey, { onDelete: "restrict" }),
    paymentMethod: text("payment_method").notNull(),
    paymentNetwork: text("payment_network"),
    cryptoAsset: text("crypto_asset"),
    quotedCryptoAtomic: numeric("quoted_crypto_atomic", { precision: 38, scale: 0 }),
    receivedCryptoAtomic: numeric("received_crypto_atomic", { precision: 38, scale: 0 })
      .notNull()
      .default("0"),
    receivedFiatMinor: bigint("received_fiat_minor", { mode: "number" }).notNull().default(0),
    exchangeRateSnapshotId: uuid("exchange_rate_snapshot_id").references(
      () => exchangeRateSnapshots.id,
      { onDelete: "restrict" },
    ),
    quoteSource: text("quote_source"),
    receivingDestinationId: uuid("receiving_destination_id").references(
      () => cryptoReceivingDestinations.id,
      { onDelete: "restrict" },
    ),
    receivingAddress: text("receiving_address"),
    paymentReferenceToken: text("payment_reference_token"),
    paymentUri: text("payment_uri"),
    paymentStatus: text("payment_status").notNull().default("created"),
    verificationStatus: text("verification_status").notNull().default("pending"),
    rewardStatus: text("reward_status").notNull().default("not_ready"),
    termsVersion: text("terms_version").notNull(),
    environment: text("environment").notNull().default("local"),
    isSynthetic: boolean("is_synthetic").notNull().default(false),
    idempotencyKey: text("idempotency_key").notNull(),
    requiredConfirmations: integer("required_confirmations").notNull().default(1),
    observedConfirmations: integer("observed_confirmations").notNull().default(0),
    providerSessionId: text("provider_session_id"),
    providerPaymentId: text("provider_payment_id"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    detectedAt: timestamp("detected_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("payment_invoices_user_idemp_uniq").on(t.userId, t.idempotencyKey),
    index("payment_invoices_user_created_idx").on(t.userId, t.createdAt),
    index("payment_invoices_status_expires_idx").on(t.paymentStatus, t.expiresAt),
    index("payment_invoices_provider_payment_idx").on(t.providerKey, t.providerPaymentId),
    index("payment_invoices_receiving_addr_idx").on(
      t.cryptoAsset,
      t.paymentNetwork,
      t.receivingAddress,
    ),
  ],
);

export const cryptoAddressAllocations = appSchema.table(
  "crypto_address_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    destinationId: uuid("destination_id")
      .notNull()
      .references(() => cryptoReceivingDestinations.id, { onDelete: "restrict" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .unique()
      .references(() => paymentInvoices.id, { onDelete: "cascade" }),
    assetCode: text("asset_code").notNull(),
    network: text("network").notNull(),
    derivationIndex: integer("derivation_index").notNull(),
    address: text("address").notNull(),
    referenceKey: text("reference_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("crypto_addr_alloc_dest_idx_uniq").on(t.destinationId, t.derivationIndex),
    unique("crypto_addr_alloc_net_addr_uniq").on(t.assetCode, t.network, t.address),
  ],
);

export const paymentAttempts = appSchema.table(
  "payment_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => paymentInvoices.id, { onDelete: "cascade" }),
    providerKey: text("provider_key")
      .notNull()
      .references(() => paymentProviderConfigs.providerKey, { onDelete: "restrict" }),
    attemptNumber: integer("attempt_number").notNull().default(1),
    providerSessionId: text("provider_session_id"),
    providerCheckoutUrl: text("provider_checkout_url"),
    status: text("status").notNull().default("initiated"),
    errorCode: text("error_code"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payment_attempts_invoice_idx").on(t.invoiceId, t.createdAt)],
);

export const paymentProviderEvents = appSchema.table(
  "payment_provider_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    providerKey: text("provider_key")
      .notNull()
      .references(() => paymentProviderConfigs.providerKey, { onDelete: "restrict" }),
    environment: text("environment").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "set null" }),
    signatureValid: boolean("signature_valid").notNull().default(false),
    payloadSha256: text("payload_sha256").notNull(),
    redactedSummaryJson: jsonb("redacted_summary_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    processingStatus: text("processing_status").notNull().default("received"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    unique("payment_provider_events_dedupe_uniq").on(
      t.providerKey,
      t.environment,
      t.providerEventId,
    ),
    index("payment_provider_events_queue_idx").on(t.processingStatus, t.receivedAt),
  ],
);

export const cryptoBlockchainObservations = appSchema.table(
  "crypto_blockchain_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    assetCode: text("asset_code").notNull(),
    network: text("network").notNull(),
    environment: text("environment").notNull().default("local"),
    txHash: text("tx_hash").notNull(),
    outputIndex: integer("output_index").notNull().default(0),
    recipientAddress: text("recipient_address").notNull(),
    referenceKey: text("reference_key"),
    amountAtomic: numeric("amount_atomic", { precision: 38, scale: 0 }).notNull(),
    blockHeight: bigint("block_height", { mode: "number" }),
    blockHash: text("block_hash"),
    confirmations: integer("confirmations").notNull().default(0),
    commitmentLevel: text("commitment_level").notNull().default("unconfirmed"),
    executionSucceeded: boolean("execution_succeeded").notNull().default(true),
    isNativeAsset: boolean("is_native_asset").notNull().default(true),
    isReorged: boolean("is_reorged").notNull().default(false),
    replacedByTxHash: text("replaced_by_tx_hash"),
    isSynthetic: boolean("is_synthetic").notNull().default(false),
    chainId: integer("chain_id"),
    slotNumber: bigint("slot_number", { mode: "number" }),
    instructionIndex: integer("instruction_index").notNull().default(0),
    transferKind: text("transfer_kind").notNull().default("native_direct"),
    doubleSpendConflict: boolean("double_spend_conflict").notNull().default(false),
    sourceProviderKey: text("source_provider_key").notNull().default("local_watcher_primary"),
    upstreamOperatorId: text("upstream_operator_id")
      .notNull()
      .default("local_synthetic_operator_a"),
    previousConfirmations: integer("previous_confirmations").notNull().default(0),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("crypto_obs_tx_out_uniq").on(t.assetCode, t.network, t.txHash, t.outputIndex),
    index("crypto_obs_recipient_idx").on(t.assetCode, t.network, t.recipientAddress, t.observedAt),
  ],
);

export const cryptoTransactionAllocations = appSchema.table(
  "crypto_transaction_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    observationId: uuid("observation_id")
      .notNull()
      .unique()
      .references(() => cryptoBlockchainObservations.id, { onDelete: "restrict" }),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "restrict" }),
    allocationStatus: text("allocation_status").notNull().default("allocated"),
    allocatedAtomic: numeric("allocated_atomic", { precision: 38, scale: 0 }).notNull(),
    allocatedBy: text("allocated_by").notNull().default("system_watcher"),
    allocatedByUserId: uuid("allocated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("crypto_tx_alloc_invoice_idx").on(t.invoiceId, t.allocationStatus)],
);

export const paymentVerificationRecords = appSchema.table(
  "payment_verification_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => paymentInvoices.id, { onDelete: "restrict" }),
    outcome: text("outcome").notNull(),
    reasonCodesJson: jsonb("reason_codes_json").$type<string[]>().notNull().default([]),
    evidenceSnapshotJson: jsonb("evidence_snapshot_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    policyVersion: text("policy_version").notNull().default("p10-ver-v1"),
    algorithmVersion: text("algorithm_version").notNull().default("p10-ver-engine-v2"),
    adapterKey: text("adapter_key").notNull().default("legacy"),
    adapterVersion: text("adapter_version").notNull().default("v1"),
    verificationOutcomeV2: text("verification_outcome_v2").notNull().default("pending"),
    expectedRecipient: text("expected_recipient"),
    observedRecipient: text("observed_recipient"),
    expectedAmount: text("expected_amount"),
    observedAmount: text("observed_amount"),
    expectedAsset: text("expected_asset"),
    observedAsset: text("observed_asset"),
    expectedNetwork: text("expected_network"),
    observedNetwork: text("observed_network"),
    confirmationEvidenceJson: jsonb("confirmation_evidence_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    layerResultsJson: jsonb("layer_results_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    securityEvalJson: jsonb("security_eval_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    evidenceRefsJson: jsonb("evidence_refs_json").$type<string[]>().notNull().default([]),
    verifiedFiatMinor: bigint("verified_fiat_minor", { mode: "number" }).notNull().default(0),
    verifiedCryptoAtomic: numeric("verified_crypto_atomic", { precision: 38, scale: 0 }),
    providerTxRef: text("provider_tx_ref"),
    verifiedByActorType: text("verified_by_actor_type").notNull().default("verification_engine"),
    verifiedByUserId: uuid("verified_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payment_ver_records_invoice_idx").on(t.invoiceId, t.createdAt)],
);

export const financialLedgerAccounts = appSchema.table("financial_ledger_accounts", {
  accountCode: text("account_code").primaryKey(),
  name: text("name").notNull(),
  accountType: text("account_type").notNull(),
  assetCode: text("asset_code").notNull(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const financialLedgerTransactions = appSchema.table(
  "financial_ledger_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    transactionType: text("transaction_type").notNull(),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "restrict" }),
    environment: text("environment").notNull().default("local"),
    isSynthetic: boolean("is_synthetic").notNull().default(false),
    providerKey: text("provider_key"),
    externalReference: text("external_reference"),
    fiatValuationMinor: bigint("fiat_valuation_minor", { mode: "number" }).notNull().default(0),
    fiatCurrency: text("fiat_currency").notNull().default("USD"),
    supporterRecognitionDeltaMinor: bigint("supporter_recognition_delta_minor", { mode: "number" })
      .notNull()
      .default(0),
    reversesTransactionId: uuid("reverses_transaction_id"),
    reason: text("reason").notNull().default(""),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("fin_ledger_tx_user_created_idx").on(t.userId, t.createdAt),
    index("fin_ledger_tx_invoice_idx").on(t.invoiceId, t.createdAt),
  ],
);

export const financialLedgerPostings = appSchema.table(
  "financial_ledger_postings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financialLedgerTransactions.id, { onDelete: "restrict" }),
    accountCode: text("account_code")
      .notNull()
      .references(() => financialLedgerAccounts.accountCode, { onDelete: "restrict" }),
    direction: text("direction").notNull(),
    assetCode: text("asset_code").notNull(),
    amountUnits: numeric("amount_units", { precision: 38, scale: 0 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("fin_ledger_postings_tx_idx").on(t.transactionId),
    index("fin_ledger_postings_acct_idx").on(t.accountCode, t.createdAt),
  ],
);

export const paymentExceptions = appSchema.table(
  "payment_exceptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "set null" }),
    observationId: uuid("observation_id").references(() => cryptoBlockchainObservations.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    exceptionType: text("exception_type").notNull(),
    severity: text("severity").notNull().default("medium"),
    status: text("status").notNull().default("open"),
    summary: text("summary").notNull(),
    detailsJson: jsonb("details_json").$type<Record<string, unknown>>().notNull().default({}),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("payment_exceptions_status_idx").on(t.status, t.exceptionType, t.createdAt)],
);

export const paymentSecuritySignals = appSchema.table(
  "payment_security_signals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "set null" }),
    providerEventId: uuid("provider_event_id").references(() => paymentProviderEvents.id, {
      onDelete: "set null",
    }),
    signalType: text("signal_type").notNull(),
    severity: text("severity").notNull().default("medium"),
    outcome: text("outcome").notNull().default("allow"),
    reasonCodesJson: jsonb("reason_codes_json").$type<string[]>().notNull().default([]),
    evidenceJson: jsonb("evidence_json").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("open"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewNote: text("review_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("payment_sec_signals_status_idx").on(t.status, t.severity, t.createdAt)],
);

export const paymentRefunds = appSchema.table(
  "payment_refunds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => paymentInvoices.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    refundKind: text("refund_kind").notNull(),
    refundMethod: text("refund_method").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    cryptoAsset: text("crypto_asset"),
    cryptoAtomicAmount: numeric("crypto_atomic_amount", { precision: 38, scale: 0 }),
    status: text("status").notNull().default("requested"),
    providerRefundId: text("provider_refund_id"),
    externalTreasuryTxHash: text("external_treasury_tx_hash"),
    reason: text("reason").notNull(),
    requestedByUserId: uuid("requested_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    ledgerTransactionId: uuid("ledger_transaction_id").references(
      () => financialLedgerTransactions.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("payment_refunds_invoice_idx").on(t.invoiceId, t.createdAt)],
);

export const paymentDisputes = appSchema.table(
  "payment_disputes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => paymentInvoices.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    providerKey: text("provider_key")
      .notNull()
      .references(() => paymentProviderConfigs.providerKey, { onDelete: "restrict" }),
    providerDisputeId: text("provider_dispute_id").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    reasonCode: text("reason_code").notNull(),
    status: text("status").notNull().default("opened"),
    evidenceSummaryJson: jsonb("evidence_summary_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ledgerTransactionId: uuid("ledger_transaction_id").references(
      () => financialLedgerTransactions.id,
      { onDelete: "set null" },
    ),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("payment_disputes_provider_uniq").on(t.providerKey, t.providerDisputeId)],
);

export const membershipEntitlementGrants = appSchema.table(
  "membership_entitlement_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    entitlementKey: text("entitlement_key").notNull(),
    grantCategory: text("grant_category").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    productVersion: integer("product_version"),
    bundlePayloadJson: jsonb("bundle_payload_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    isComplimentary: boolean("is_complimentary").notNull().default(false),
    status: text("status").notNull().default("active"),
    grantedByUserId: uuid("granted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revokeReason: text("revoke_reason"),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("membership_grants_source_uniq").on(
      t.userId,
      t.entitlementKey,
      t.sourceType,
      t.sourceId,
    ),
    index("membership_grants_user_active_idx").on(t.userId, t.status, t.entitlementKey),
  ],
);

export const supporterMilestoneConfigs = appSchema.table("supporter_milestone_configs", {
  slug: text("slug").primaryKey(),
  configVersion: integer("config_version").notNull().default(1),
  name: text("name").notNull(),
  thresholdUsdCents: bigint("threshold_usd_cents", { mode: "number" }).notNull(),
  achievementSlug: text("achievement_slug").notNull(),
  artworkSlug: text("artwork_slug").notNull(),
  discordRoleKey: text("discord_role_key"),
  assetCollectionSlug: text("asset_collection_slug"),
  allowsPublicArchiveRecognition: boolean("allows_public_archive_recognition")
    .notNull()
    .default(false),
  grantsProAutomatically: boolean("grants_pro_automatically").notNull().default(false),
  rewardBundleJson: jsonb("reward_bundle_json")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  sortOrder: integer("sort_order").notNull().default(0),
  isEnabled: boolean("is_enabled").notNull().default(true),
  approvedForProduction: boolean("approved_for_production").notNull().default(false),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const supporterRecognitionProfiles = appSchema.table(
  "supporter_recognition_profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    verifiedLifetimeSupportCents: bigint("verified_lifetime_support_cents", { mode: "number" })
      .notNull()
      .default(0),
    verifiedProPurchaseCents: bigint("verified_pro_purchase_cents", { mode: "number" })
      .notNull()
      .default(0),
    verifiedVoluntarySupportCents: bigint("verified_voluntary_support_cents", { mode: "number" })
      .notNull()
      .default(0),
    firstVerifiedSupportAt: timestamp("first_verified_support_at", { withTimezone: true }),
    highestMilestoneSlug: text("highest_milestone_slug").references(
      () => supporterMilestoneConfigs.slug,
      { onDelete: "set null" },
    ),
    publicRecognitionOptIn: boolean("public_recognition_opt_in").notNull().default(false),
    hideContributionAmount: boolean("hide_contribution_amount").notNull().default(false),
    anonymousRecognitionMode: boolean("anonymous_recognition_mode").notNull().default(false),
    hideMilestoneBadges: boolean("hide_milestone_badges").notNull().default(false),
    leaderboardDisqualified: boolean("leaderboard_disqualified").notNull().default(false),
    disqualifiedReason: text("disqualified_reason"),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("supporter_recog_leaderboard_idx").on(
      t.publicRecognitionOptIn,
      t.leaderboardDisqualified,
      t.verifiedLifetimeSupportCents,
    ),
  ],
);

export const supporterLeaderboardSnapshots = appSchema.table(
  "supporter_leaderboard_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    environment: text("environment").notNull().default("local"),
    isCurrent: boolean("is_current").notNull().default(false),
    totalEligibleSupporters: integer("total_eligible_supporters").notNull().default(0),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("supporter_lb_snapshots_current_idx").on(t.environment, t.isCurrent, t.generatedAt),
  ],
);

export const supporterLeaderboardEntries = appSchema.table(
  "supporter_leaderboard_entries",
  {
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => supporterLeaderboardSnapshots.id, { onDelete: "cascade" }),
    rankPosition: integer("rank_position").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verifiedLifetimeSupportCents: bigint("verified_lifetime_support_cents", {
      mode: "number",
    }).notNull(),
    highestMilestoneSlug: text("highest_milestone_slug"),
    hideContributionAmount: boolean("hide_contribution_amount").notNull().default(false),
    anonymousRecognitionMode: boolean("anonymous_recognition_mode").notNull().default(false),
    firstReachedAt: timestamp("first_reached_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.snapshotId, t.userId] }),
    unique("supporter_lb_entry_rank_uniq").on(t.snapshotId, t.rankPosition),
  ],
);

export const discordAccountLinks = appSchema.table("discord_account_links", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  discordUserId: text("discord_user_id").notNull().unique(),
  discordUsername: text("discord_username").notNull(),
  oauthScope: text("oauth_scope").notNull().default("identify"),
  accessTokenEncrypted: text("access_token_encrypted"),
  tokenKeyVersion: text("token_key_version"),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  syncStatus: text("sync_status").notNull().default("linked"),
  assignedRolesJson: jsonb("assigned_roles_json").$type<string[]>().notNull().default([]),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastSyncErrorCode: text("last_sync_error_code"),
  linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const discordSyncJobs = appSchema.table(
  "discord_sync_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    discordUserId: text("discord_user_id").notNull(),
    desiredRoleKeysJson: jsonb("desired_role_keys_json").$type<string[]>().notNull().default([]),
    triggerReason: text("trigger_reason").notNull(),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(6),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [index("discord_sync_jobs_claim_idx").on(t.status, t.nextAttemptAt, t.leaseExpiresAt)],
);

export const paymentSupportCases = appSchema.table(
  "payment_support_cases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "set null" }),
    invoicePublicRef: text("invoice_public_ref").notNull(),
    paymentMethod: text("payment_method").notNull(),
    cryptoNetwork: text("crypto_network"),
    submittedTxHash: text("submitted_tx_hash"),
    submittedProviderRef: text("submitted_provider_ref"),
    description: text("description").notNull(),
    status: text("status").notNull().default("open"),
    assignedStaffUserId: uuid("assigned_staff_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolutionSummary: text("resolution_summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("payment_support_cases_user_idx").on(t.userId, t.createdAt),
    index("payment_support_cases_status_idx").on(t.status, t.createdAt),
  ],
);

export const financialAuditEvents = appSchema.table(
  "financial_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorType: text("actor_type").notNull().default("staff"),
    actionType: text("action_type").notNull(),
    targetEntityType: text("target_entity_type").notNull(),
    targetEntityId: text("target_entity_id"),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull().default(""),
    evidenceRefsJson: jsonb("evidence_refs_json").$type<string[]>().notNull().default([]),
    beforeJson: jsonb("before_json").$type<Record<string, unknown>>().notNull().default({}),
    afterJson: jsonb("after_json").$type<Record<string, unknown>>().notNull().default({}),
    auditLogId: uuid("audit_log_id").references(() => auditLogs.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("financial_audit_events_created_idx").on(t.createdAt),
    index("financial_audit_events_target_idx").on(
      t.targetEntityType,
      t.targetEntityId,
      t.createdAt,
    ),
  ],
);

export const paymentProviderObservations = appSchema.table(
  "payment_provider_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id").references(() => paymentInvoices.id, { onDelete: "restrict" }),
    adapterKey: text("adapter_key").notNull(),
    adapterVersion: text("adapter_version").notNull(),
    sourceProviderKey: text("source_provider_key").notNull(),
    upstreamOperatorId: text("upstream_operator_id").notNull(),
    environment: text("environment").notNull().default("local"),
    isSynthetic: boolean("is_synthetic").notNull().default(false),
    externalTxRef: text("external_tx_ref"),
    observedStatus: text("observed_status").notNull(),
    observedRecipient: text("observed_recipient"),
    observedAmount: text("observed_amount"),
    observedAsset: text("observed_asset"),
    observedNetwork: text("observed_network"),
    confirmations: integer("confirmations").notNull().default(0),
    blockOrSlotRef: text("block_or_slot_ref"),
    disagreementDetected: boolean("disagreement_detected").notNull().default(false),
    evidenceHashSha256: text("evidence_hash_sha256").notNull(),
    normalizedEvidenceJson: jsonb("normalized_evidence_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pay_prov_obs_invoice_idx").on(t.invoiceId, t.observedAt),
    index("pay_prov_obs_disagreement_idx").on(t.disagreementDetected, t.observedAt),
  ],
);

export const paymentReconciliationRuns = appSchema.table(
  "payment_reconciliation_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runType: text("run_type").notNull(),
    workerName: text("worker_name").notNull(),
    environment: text("environment").notNull().default("local"),
    status: text("status").notNull().default("running"),
    checkpointCursor: text("checkpoint_cursor"),
    itemsScanned: integer("items_scanned").notNull().default(0),
    discrepanciesFound: integer("discrepancies_found").notNull().default(0),
    discrepanciesResolved: integer("discrepancies_resolved").notNull().default(0),
    retryCount: integer("retry_count").notNull().default(0),
    discrepancySummaryJson: jsonb("discrepancy_summary_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("pay_recon_runs_started_idx").on(t.startedAt)],
);

export const cryptoDestinationActivations = appSchema.table(
  "crypto_destination_activations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    destinationId: uuid("destination_id")
      .notNull()
      .references(() => cryptoReceivingDestinations.id, { onDelete: "restrict" }),
    assetCode: text("asset_code").notNull(),
    network: text("network").notNull(),
    environment: text("environment").notNull(),
    configVersion: integer("config_version").notNull().default(1),
    activationState: text("activation_state").notNull(),
    descriptorFingerprint: text("descriptor_fingerprint").notNull(),
    chainValidationJson: jsonb("chain_validation_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    independentVerificationRef: text("independent_verification_ref"),
    proposedByUserId: uuid("proposed_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("crypto_dest_act_dest_idx").on(t.destinationId, t.createdAt)],
);
