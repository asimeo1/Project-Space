-- Phase 10: Complete Payment Infrastructure, Lifetime Pro Membership, Cryptocurrency Payments,
-- Supporter Ecosystem, Financial Security & Financial Administration
-- Local/CI forward migration only (hosted Supabase untouched until explicit owner authorization).

-- 1. Payment Products
CREATE TABLE IF NOT EXISTS "app"."payment_products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "product_key" text NOT NULL UNIQUE,
  "version" integer NOT NULL DEFAULT 1,
  "display_name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "product_kind" text NOT NULL,
  "is_available" boolean NOT NULL DEFAULT true,
  "terms_version" text NOT NULL DEFAULT 'provisional-v1',
  "entitlement_bundle_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_products_key_chk" CHECK ("product_key" IN ('project_space_pro', 'voluntary_support')),
  CONSTRAINT "payment_products_kind_chk" CHECK ("product_kind" IN ('one_time_membership', 'voluntary_support')),
  CONSTRAINT "payment_products_version_chk" CHECK ("version" >= 1)
);

-- 2. Payment Pricing Versions
CREATE TABLE IF NOT EXISTS "app"."payment_pricing_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "product_id" uuid NOT NULL REFERENCES "app"."payment_products"("id") ON DELETE CASCADE,
  "version" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'USD',
  "unit_amount_minor" bigint,
  "preset_amounts_minor_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "custom_min_minor" bigint,
  "custom_max_minor" bigint,
  "eligible_providers_json" jsonb NOT NULL DEFAULT '["stripe","paypal","crypto_btc","crypto_ltc","crypto_eth","crypto_sol"]'::jsonb,
  "terms_version" text NOT NULL DEFAULT 'provisional-v1',
  "effective_from" timestamptz NOT NULL DEFAULT now(),
  "effective_to" timestamptz,
  "is_active" boolean NOT NULL DEFAULT true,
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "change_reason" text NOT NULL DEFAULT 'initial_provisional_v1',
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_pricing_versions_prod_ver_uniq" UNIQUE ("product_id", "version"),
  CONSTRAINT "payment_pricing_currency_chk" CHECK ("currency" = 'USD'),
  CONSTRAINT "payment_pricing_amount_chk" CHECK ("unit_amount_minor" IS NULL OR "unit_amount_minor" > 0),
  CONSTRAINT "payment_pricing_custom_chk" CHECK (
    ("custom_min_minor" IS NULL AND "custom_max_minor" IS NULL) OR
    ("custom_min_minor" > 0 AND "custom_max_minor" >= "custom_min_minor")
  )
);

-- 3. Payment Provider Configurations (Provider Registry)
CREATE TABLE IF NOT EXISTS "app"."payment_provider_configs" (
  "provider_key" text PRIMARY KEY,
  "display_name" text NOT NULL,
  "provider_type" text NOT NULL,
  "supported_products_json" jsonb NOT NULL DEFAULT '["project_space_pro","voluntary_support"]'::jsonb,
  "supported_currencies_json" jsonb NOT NULL DEFAULT '["USD"]'::jsonb,
  "supported_networks_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "environment" text NOT NULL DEFAULT 'local',
  "is_enabled" boolean NOT NULL DEFAULT true,
  "is_maintenance" boolean NOT NULL DEFAULT false,
  "health_status" text NOT NULL DEFAULT 'healthy',
  "config_state" text NOT NULL DEFAULT 'local_synthetic',
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "supports_refunds" boolean NOT NULL DEFAULT false,
  "supports_automated_verification" boolean NOT NULL DEFAULT true,
  "confirmation_policy_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "quote_ttl_seconds" integer NOT NULL DEFAULT 900,
  "high_value_review_minor" bigint NOT NULL DEFAULT 100000,
  "last_health_check_at" timestamptz,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_provider_key_chk" CHECK ("provider_key" IN ('stripe', 'paypal', 'crypto_btc', 'crypto_ltc', 'crypto_eth', 'crypto_sol')),
  CONSTRAINT "payment_provider_type_chk" CHECK ("provider_type" IN ('fiat_hosted', 'cryptocurrency')),
  CONSTRAINT "payment_provider_env_chk" CHECK ("environment" IN ('local', 'test', 'sandbox', 'testnet', 'staging', 'production')),
  CONSTRAINT "payment_provider_health_chk" CHECK ("health_status" IN ('healthy', 'degraded', 'unavailable', 'unconfigured')),
  CONSTRAINT "payment_provider_quote_ttl_chk" CHECK ("quote_ttl_seconds" BETWEEN 60 AND 7200)
);

-- 4. Financial Configuration Revisions (Versioned + Dual-Approval Support)
CREATE TABLE IF NOT EXISTS "app"."financial_config_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "config_domain" text NOT NULL,
  "target_key" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending_second_approval',
  "before_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "after_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "reason" text NOT NULL,
  "requested_by_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "approved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "rejected_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "decision_reason" text,
  "requires_second_approval" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "decided_at" timestamptz,
  CONSTRAINT "financial_config_revisions_status_chk" CHECK ("status" IN ('pending_second_approval', 'approved', 'rejected', 'applied')),
  CONSTRAINT "financial_config_no_self_approve_chk" CHECK (
    "requires_second_approval" = false OR "approved_by_user_id" IS NULL OR "approved_by_user_id" <> "requested_by_user_id"
  )
);

CREATE INDEX IF NOT EXISTS "financial_config_revisions_status_idx"
  ON "app"."financial_config_revisions" ("status", "config_domain", "created_at" DESC);

-- 5. Exchange Rate Snapshots (Immutable Exact Decimal & Micro-USD Rates)
CREATE TABLE IF NOT EXISTS "app"."exchange_rate_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "asset_code" text NOT NULL,
  "quote_currency" text NOT NULL DEFAULT 'USD',
  "rate_micros_per_unit" numeric(38, 0) NOT NULL,
  "rate_decimal_display" text NOT NULL,
  "source_name" text NOT NULL,
  "secondary_source_name" text,
  "divergence_bps" integer NOT NULL DEFAULT 0,
  "is_synthetic" boolean NOT NULL DEFAULT false,
  "environment" text NOT NULL DEFAULT 'local',
  "quoted_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "exchange_rate_asset_chk" CHECK ("asset_code" IN ('BTC', 'LTC', 'ETH', 'SOL')),
  CONSTRAINT "exchange_rate_currency_chk" CHECK ("quote_currency" = 'USD'),
  CONSTRAINT "exchange_rate_positive_chk" CHECK ("rate_micros_per_unit" > 0),
  CONSTRAINT "exchange_rate_divergence_chk" CHECK ("divergence_bps" >= 0),
  CONSTRAINT "exchange_rate_expiry_chk" CHECK ("expires_at" > "quoted_at")
);

CREATE INDEX IF NOT EXISTS "exchange_rate_snapshots_asset_quoted_idx"
  ON "app"."exchange_rate_snapshots" ("asset_code", "environment", "quoted_at" DESC);

-- 6. Crypto Receiving Destinations (STRICTLY WATCH-ONLY — NEVER PRIVATE KEYS)
CREATE TABLE IF NOT EXISTS "app"."crypto_receiving_destinations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "asset_code" text NOT NULL,
  "network" text NOT NULL,
  "environment" text NOT NULL DEFAULT 'local',
  "label" text NOT NULL,
  "derivation_mode" text NOT NULL,
  "watch_only_descriptor_encrypted" text NOT NULL,
  "descriptor_fingerprint" text NOT NULL,
  "key_version" text NOT NULL DEFAULT 'v1',
  "next_derivation_index" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "approved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crypto_dest_asset_chk" CHECK ("asset_code" IN ('BTC', 'LTC', 'ETH', 'SOL')),
  CONSTRAINT "crypto_dest_mode_chk" CHECK ("derivation_mode" IN ('hd_watch_only_xpub', 'watch_only_address_pool')),
  CONSTRAINT "crypto_dest_index_chk" CHECK ("next_derivation_index" >= 0),
  CONSTRAINT "crypto_dest_env_chk" CHECK ("environment" IN ('local', 'test', 'testnet', 'staging', 'production')),
  CONSTRAINT "crypto_dest_fingerprint_uniq" UNIQUE ("asset_code", "network", "environment", "descriptor_fingerprint")
);

-- 7. Payment Invoices (Server-Authoritative Immutable Intent)
CREATE TABLE IF NOT EXISTS "app"."payment_invoices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "public_ref" text NOT NULL UNIQUE,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "product_key" text NOT NULL,
  "product_version" integer NOT NULL,
  "pricing_version_id" uuid NOT NULL REFERENCES "app"."payment_pricing_versions"("id") ON DELETE RESTRICT,
  "expected_fiat_minor" bigint NOT NULL,
  "fiat_currency" text NOT NULL DEFAULT 'USD',
  "provider_key" text NOT NULL REFERENCES "app"."payment_provider_configs"("provider_key") ON DELETE RESTRICT,
  "payment_method" text NOT NULL,
  "payment_network" text,
  "crypto_asset" text,
  "quoted_crypto_atomic" numeric(38, 0),
  "received_crypto_atomic" numeric(38, 0) NOT NULL DEFAULT 0,
  "received_fiat_minor" bigint NOT NULL DEFAULT 0,
  "exchange_rate_snapshot_id" uuid REFERENCES "app"."exchange_rate_snapshots"("id") ON DELETE RESTRICT,
  "quote_source" text,
  "receiving_destination_id" uuid REFERENCES "app"."crypto_receiving_destinations"("id") ON DELETE RESTRICT,
  "receiving_address" text,
  "payment_reference_token" text,
  "payment_uri" text,
  "payment_status" text NOT NULL DEFAULT 'created',
  "verification_status" text NOT NULL DEFAULT 'pending',
  "reward_status" text NOT NULL DEFAULT 'not_ready',
  "terms_version" text NOT NULL,
  "environment" text NOT NULL DEFAULT 'local',
  "is_synthetic" boolean NOT NULL DEFAULT false,
  "idempotency_key" text NOT NULL,
  "required_confirmations" integer NOT NULL DEFAULT 1,
  "observed_confirmations" integer NOT NULL DEFAULT 0,
  "provider_session_id" text,
  "provider_payment_id" text,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "expires_at" timestamptz NOT NULL,
  "detected_at" timestamptz,
  "verified_at" timestamptz,
  "settled_at" timestamptz,
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_invoices_ref_chk" CHECK ("public_ref" ~ '^INV-[A-Z0-9]{12,24}$'),
  CONSTRAINT "payment_invoices_product_chk" CHECK ("product_key" IN ('project_space_pro', 'voluntary_support')),
  CONSTRAINT "payment_invoices_fiat_positive_chk" CHECK ("expected_fiat_minor" > 0),
  CONSTRAINT "payment_invoices_currency_chk" CHECK ("fiat_currency" = 'USD'),
  CONSTRAINT "payment_invoices_crypto_asset_chk" CHECK ("crypto_asset" IS NULL OR "crypto_asset" IN ('BTC', 'LTC', 'ETH', 'SOL')),
  CONSTRAINT "payment_invoices_status_chk" CHECK ("payment_status" IN (
    'created','awaiting_payment','payment_detected','awaiting_confirmations','verification_in_progress',
    'verified','settled','completed','expired','cancelled','failed','underpaid','overpaid',
    'manual_review_required','disputed','refund_pending','partially_refunded','refunded','reversed','fraud_invalidated'
  )),
  CONSTRAINT "payment_invoices_ver_status_chk" CHECK ("verification_status" IN (
    'pending','verified_exact','verified_overpaid','rejected_underpaid','rejected_wrong_asset_or_network',
    'rejected_unconfirmed','rejected_duplicate_allocation','rejected_invalid_evidence','held_for_review'
  )),
  CONSTRAINT "payment_invoices_reward_status_chk" CHECK ("reward_status" IN (
    'not_ready','pending','processing','delivered','partial_failure','dead_letter','revoked'
  )),
  CONSTRAINT "payment_invoices_user_idemp_uniq" UNIQUE ("user_id", "idempotency_key")
);

CREATE INDEX IF NOT EXISTS "payment_invoices_user_created_idx"
  ON "app"."payment_invoices" ("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "payment_invoices_status_expires_idx"
  ON "app"."payment_invoices" ("payment_status", "expires_at");
CREATE INDEX IF NOT EXISTS "payment_invoices_provider_payment_idx"
  ON "app"."payment_invoices" ("provider_key", "provider_payment_id");
CREATE INDEX IF NOT EXISTS "payment_invoices_receiving_addr_idx"
  ON "app"."payment_invoices" ("crypto_asset", "payment_network", "receiving_address");

-- 8. Crypto Address Allocations (Concurrency-Safe Unique Invoice Deposit Addresses)
CREATE TABLE IF NOT EXISTS "app"."crypto_address_allocations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "destination_id" uuid NOT NULL REFERENCES "app"."crypto_receiving_destinations"("id") ON DELETE RESTRICT,
  "invoice_id" uuid NOT NULL UNIQUE REFERENCES "app"."payment_invoices"("id") ON DELETE CASCADE,
  "asset_code" text NOT NULL,
  "network" text NOT NULL,
  "derivation_index" integer NOT NULL,
  "address" text NOT NULL,
  "reference_key" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crypto_addr_alloc_dest_idx_uniq" UNIQUE ("destination_id", "derivation_index"),
  CONSTRAINT "crypto_addr_alloc_net_addr_uniq" UNIQUE ("asset_code", "network", "address"),
  CONSTRAINT "crypto_addr_alloc_index_chk" CHECK ("derivation_index" >= 0)
);

-- 9. Payment Attempts
CREATE TABLE IF NOT EXISTS "app"."payment_attempts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL REFERENCES "app"."payment_invoices"("id") ON DELETE CASCADE,
  "provider_key" text NOT NULL REFERENCES "app"."payment_provider_configs"("provider_key") ON DELETE RESTRICT,
  "attempt_number" integer NOT NULL DEFAULT 1,
  "provider_session_id" text,
  "provider_checkout_url" text,
  "status" text NOT NULL DEFAULT 'initiated',
  "error_code" text,
  "idempotency_key" text NOT NULL UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_attempts_status_chk" CHECK ("status" IN ('initiated', 'redirected', 'captured', 'completed', 'failed', 'expired'))
);

CREATE INDEX IF NOT EXISTS "payment_attempts_invoice_idx"
  ON "app"."payment_attempts" ("invoice_id", "created_at" DESC);

-- 10. Payment Provider Events (Deduplicated Signed Webhook & Callback Ingestion)
CREATE TABLE IF NOT EXISTS "app"."payment_provider_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "provider_key" text NOT NULL REFERENCES "app"."payment_provider_configs"("provider_key") ON DELETE RESTRICT,
  "environment" text NOT NULL,
  "provider_event_id" text NOT NULL,
  "event_type" text NOT NULL,
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE SET NULL,
  "signature_valid" boolean NOT NULL DEFAULT false,
  "payload_sha256" text NOT NULL,
  "redacted_summary_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "processing_status" text NOT NULL DEFAULT 'received',
  "attempt_count" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "received_at" timestamptz NOT NULL DEFAULT now(),
  "processed_at" timestamptz,
  CONSTRAINT "payment_provider_events_dedupe_uniq" UNIQUE ("provider_key", "environment", "provider_event_id"),
  CONSTRAINT "payment_provider_events_status_chk" CHECK ("processing_status" IN ('received', 'processing', 'processed', 'ignored_duplicate', 'rejected_signature', 'rejected_env_mismatch', 'failed', 'dead'))
);

CREATE INDEX IF NOT EXISTS "payment_provider_events_queue_idx"
  ON "app"."payment_provider_events" ("processing_status", "received_at");

-- 11. Crypto Blockchain Observations (Observed Transfers / UTXO Outputs / Reorgs)
CREATE TABLE IF NOT EXISTS "app"."crypto_blockchain_observations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "asset_code" text NOT NULL,
  "network" text NOT NULL,
  "environment" text NOT NULL DEFAULT 'local',
  "tx_hash" text NOT NULL,
  "output_index" integer NOT NULL DEFAULT 0,
  "recipient_address" text NOT NULL,
  "reference_key" text,
  "amount_atomic" numeric(38, 0) NOT NULL,
  "block_height" bigint,
  "block_hash" text,
  "confirmations" integer NOT NULL DEFAULT 0,
  "commitment_level" text NOT NULL DEFAULT 'unconfirmed',
  "execution_succeeded" boolean NOT NULL DEFAULT true,
  "is_native_asset" boolean NOT NULL DEFAULT true,
  "is_reorged" boolean NOT NULL DEFAULT false,
  "replaced_by_tx_hash" text,
  "is_synthetic" boolean NOT NULL DEFAULT false,
  "observed_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crypto_obs_tx_out_uniq" UNIQUE ("asset_code", "network", "tx_hash", "output_index"),
  CONSTRAINT "crypto_obs_asset_chk" CHECK ("asset_code" IN ('BTC', 'LTC', 'ETH', 'SOL')),
  CONSTRAINT "crypto_obs_amount_chk" CHECK ("amount_atomic" >= 0),
  CONSTRAINT "crypto_obs_confirmations_chk" CHECK ("confirmations" >= 0),
  CONSTRAINT "crypto_obs_commitment_chk" CHECK ("commitment_level" IN ('unconfirmed', 'processed', 'confirmed', 'safe', 'finalized', 'reorged', 'failed'))
);

CREATE INDEX IF NOT EXISTS "crypto_obs_recipient_idx"
  ON "app"."crypto_blockchain_observations" ("asset_code", "network", "recipient_address", "observed_at" DESC);

-- 12. Crypto Transaction Allocations (UNIQUE per observation prevents double-allocation!)
CREATE TABLE IF NOT EXISTS "app"."crypto_transaction_allocations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "observation_id" uuid NOT NULL UNIQUE REFERENCES "app"."crypto_blockchain_observations"("id") ON DELETE RESTRICT,
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE RESTRICT,
  "allocation_status" text NOT NULL DEFAULT 'allocated',
  "allocated_atomic" numeric(38, 0) NOT NULL,
  "allocated_by" text NOT NULL DEFAULT 'system_watcher',
  "allocated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crypto_tx_alloc_status_chk" CHECK ("allocation_status" IN ('allocated', 'unallocated_receipt', 'reversed_reorg', 'disputed')),
  CONSTRAINT "crypto_tx_alloc_amount_chk" CHECK ("allocated_atomic" >= 0)
);

CREATE INDEX IF NOT EXISTS "crypto_tx_alloc_invoice_idx"
  ON "app"."crypto_transaction_allocations" ("invoice_id", "allocation_status");

-- 13. Payment Verification Records (APPEND-ONLY Deterministic Verdicts)
CREATE TABLE IF NOT EXISTS "app"."payment_verification_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL REFERENCES "app"."payment_invoices"("id") ON DELETE RESTRICT,
  "outcome" text NOT NULL,
  "reason_codes_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "evidence_snapshot_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "policy_version" text NOT NULL DEFAULT 'p10-ver-v1',
  "verified_fiat_minor" bigint NOT NULL DEFAULT 0,
  "verified_crypto_atomic" numeric(38, 0),
  "provider_tx_ref" text,
  "verified_by_actor_type" text NOT NULL DEFAULT 'verification_engine',
  "verified_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_ver_outcome_chk" CHECK ("outcome" IN (
    'pending','verified_exact','verified_overpaid','rejected_underpaid','rejected_wrong_asset_or_network',
    'rejected_unconfirmed','rejected_duplicate_allocation','rejected_invalid_evidence','held_for_review'
  ))
);

CREATE INDEX IF NOT EXISTS "payment_ver_records_invoice_idx"
  ON "app"."payment_verification_records" ("invoice_id", "created_at" DESC);

-- 14. Financial Ledger Accounts (Chart of Accounts)
CREATE TABLE IF NOT EXISTS "app"."financial_ledger_accounts" (
  "account_code" text PRIMARY KEY,
  "name" text NOT NULL,
  "account_type" text NOT NULL,
  "asset_code" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "fin_ledger_acct_type_chk" CHECK ("account_type" IN ('asset', 'liability', 'revenue', 'contra_revenue', 'expense', 'suspense', 'memo_recognition')),
  CONSTRAINT "fin_ledger_acct_asset_chk" CHECK ("asset_code" IN ('USD', 'BTC', 'LTC', 'ETH', 'SOL'))
);

-- 15. Financial Ledger Transactions (APPEND-ONLY Double-Entry Journal Header)
CREATE TABLE IF NOT EXISTS "app"."financial_ledger_transactions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "idempotency_key" text NOT NULL UNIQUE,
  "transaction_type" text NOT NULL,
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE RESTRICT,
  "user_id" uuid REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "environment" text NOT NULL DEFAULT 'local',
  "is_synthetic" boolean NOT NULL DEFAULT false,
  "provider_key" text,
  "external_reference" text,
  "fiat_valuation_minor" bigint NOT NULL DEFAULT 0,
  "fiat_currency" text NOT NULL DEFAULT 'USD',
  "supporter_recognition_delta_minor" bigint NOT NULL DEFAULT 0,
  "reverses_transaction_id" uuid REFERENCES "app"."financial_ledger_transactions"("id") ON DELETE RESTRICT,
  "reason" text NOT NULL DEFAULT '',
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "fin_ledger_tx_type_chk" CHECK ("transaction_type" IN (
    'pro_purchase_settlement','support_contribution_settlement','provider_fee_recording',
    'crypto_receipt_settlement','refund_full','refund_partial','chargeback_dispute_loss',
    'dispute_reversal_won','manual_reconciliation_adjustment','unallocated_receipt_suspense',
    'fraud_invalidation_reversal','reorg_reversal'
  )),
  CONSTRAINT "fin_ledger_tx_env_chk" CHECK ("environment" IN ('local', 'test', 'sandbox', 'testnet', 'staging', 'production'))
);

CREATE INDEX IF NOT EXISTS "fin_ledger_tx_user_created_idx"
  ON "app"."financial_ledger_transactions" ("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "fin_ledger_tx_invoice_idx"
  ON "app"."financial_ledger_transactions" ("invoice_id", "created_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "fin_ledger_tx_provider_ext_uidx"
  ON "app"."financial_ledger_transactions" ("provider_key", "environment", "external_reference", "transaction_type")
  WHERE "external_reference" IS NOT NULL;

-- 16. Financial Ledger Postings (APPEND-ONLY Balanced Double-Entry Lines)
CREATE TABLE IF NOT EXISTS "app"."financial_ledger_postings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "transaction_id" uuid NOT NULL REFERENCES "app"."financial_ledger_transactions"("id") ON DELETE RESTRICT,
  "account_code" text NOT NULL REFERENCES "app"."financial_ledger_accounts"("account_code") ON DELETE RESTRICT,
  "direction" text NOT NULL,
  "asset_code" text NOT NULL,
  "amount_units" numeric(38, 0) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "fin_ledger_posting_dir_chk" CHECK ("direction" IN ('debit', 'credit')),
  CONSTRAINT "fin_ledger_posting_asset_chk" CHECK ("asset_code" IN ('USD', 'BTC', 'LTC', 'ETH', 'SOL')),
  CONSTRAINT "fin_ledger_posting_amount_chk" CHECK ("amount_units" > 0)
);

CREATE INDEX IF NOT EXISTS "fin_ledger_postings_tx_idx"
  ON "app"."financial_ledger_postings" ("transaction_id");
CREATE INDEX IF NOT EXISTS "fin_ledger_postings_acct_idx"
  ON "app"."financial_ledger_postings" ("account_code", "created_at" DESC);

-- 17. Payment Exceptions (Underpaid, Overpaid, Late, Wrong Asset/Network, Unallocated, Reorg)
CREATE TABLE IF NOT EXISTS "app"."payment_exceptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE SET NULL,
  "observation_id" uuid REFERENCES "app"."crypto_blockchain_observations"("id") ON DELETE SET NULL,
  "user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "exception_type" text NOT NULL,
  "severity" text NOT NULL DEFAULT 'medium',
  "status" text NOT NULL DEFAULT 'open',
  "summary" text NOT NULL,
  "details_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "resolved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "resolution_note" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz,
  CONSTRAINT "payment_exc_type_chk" CHECK ("exception_type" IN (
    'underpayment','overpayment','late_payment','wrong_network','wrong_asset','unsupported_token',
    'missing_reference','duplicate_tx_claim','failed_tx','replaced_tx','chain_reorg',
    'unallocated_receipt','provider_outage','reconciliation_mismatch'
  )),
  CONSTRAINT "payment_exc_status_chk" CHECK ("status" IN ('open', 'under_review', 'resolved', 'dismissed'))
);

CREATE INDEX IF NOT EXISTS "payment_exceptions_status_idx"
  ON "app"."payment_exceptions" ("status", "exception_type", "created_at" DESC);

-- 18. Payment Security Signals (Separate Fraud & Risk Engine)
CREATE TABLE IF NOT EXISTS "app"."payment_security_signals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE SET NULL,
  "provider_event_id" uuid REFERENCES "app"."payment_provider_events"("id") ON DELETE SET NULL,
  "signal_type" text NOT NULL,
  "severity" text NOT NULL DEFAULT 'medium',
  "outcome" text NOT NULL DEFAULT 'allow',
  "reason_codes_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "evidence_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" text NOT NULL DEFAULT 'open',
  "reviewed_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "review_note" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz,
  CONSTRAINT "payment_sec_severity_chk" CHECK ("severity" IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT "payment_sec_outcome_chk" CHECK ("outcome" IN (
    'allow','require_additional_verification','hold_rewards','manual_review','reject_evidence','escalate_security'
  )),
  CONSTRAINT "payment_sec_status_chk" CHECK ("status" IN ('open', 'reviewing', 'cleared', 'confirmed_fraud', 'escalated'))
);

CREATE INDEX IF NOT EXISTS "payment_sec_signals_status_idx"
  ON "app"."payment_security_signals" ("status", "severity", "created_at" DESC);

-- 19. Payment Refunds
CREATE TABLE IF NOT EXISTS "app"."payment_refunds" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL REFERENCES "app"."payment_invoices"("id") ON DELETE RESTRICT,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "refund_kind" text NOT NULL,
  "refund_method" text NOT NULL,
  "amount_minor" bigint NOT NULL,
  "currency" text NOT NULL DEFAULT 'USD',
  "crypto_asset" text,
  "crypto_atomic_amount" numeric(38, 0),
  "status" text NOT NULL DEFAULT 'requested',
  "provider_refund_id" text,
  "external_treasury_tx_hash" text,
  "reason" text NOT NULL,
  "requested_by_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "approved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "ledger_transaction_id" uuid REFERENCES "app"."financial_ledger_transactions"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "payment_refunds_kind_chk" CHECK ("refund_kind" IN ('full', 'partial')),
  CONSTRAINT "payment_refunds_method_chk" CHECK ("refund_method" IN ('stripe_api', 'paypal_api', 'external_crypto_treasury_record')),
  CONSTRAINT "payment_refunds_amount_chk" CHECK ("amount_minor" > 0),
  CONSTRAINT "payment_refunds_status_chk" CHECK ("status" IN (
    'requested','pending_approval','approved','submitted_to_provider','external_treasury_pending','completed','rejected','failed'
  )),
  CONSTRAINT "payment_refunds_no_self_approve_chk" CHECK (
    "approved_by_user_id" IS NULL OR "approved_by_user_id" <> "requested_by_user_id"
  )
);

CREATE INDEX IF NOT EXISTS "payment_refunds_invoice_idx"
  ON "app"."payment_refunds" ("invoice_id", "created_at" DESC);

-- 20. Payment Disputes & Chargebacks
CREATE TABLE IF NOT EXISTS "app"."payment_disputes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL REFERENCES "app"."payment_invoices"("id") ON DELETE RESTRICT,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "provider_key" text NOT NULL REFERENCES "app"."payment_provider_configs"("provider_key") ON DELETE RESTRICT,
  "provider_dispute_id" text NOT NULL,
  "amount_minor" bigint NOT NULL,
  "currency" text NOT NULL DEFAULT 'USD',
  "reason_code" text NOT NULL,
  "status" text NOT NULL DEFAULT 'opened',
  "evidence_summary_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "ledger_transaction_id" uuid REFERENCES "app"."financial_ledger_transactions"("id") ON DELETE SET NULL,
  "opened_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_disputes_provider_uniq" UNIQUE ("provider_key", "provider_dispute_id"),
  CONSTRAINT "payment_disputes_status_chk" CHECK ("status" IN ('opened', 'under_review', 'evidence_submitted', 'won', 'lost', 'reversed')),
  CONSTRAINT "payment_disputes_amount_chk" CHECK ("amount_minor" > 0)
);

-- 21. Membership & Reward Entitlement Grants (Multi-Source Provenance Tracking)
CREATE TABLE IF NOT EXISTS "app"."membership_entitlement_grants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "entitlement_key" text NOT NULL,
  "grant_category" text NOT NULL,
  "source_type" text NOT NULL,
  "source_id" text NOT NULL,
  "product_version" integer,
  "bundle_payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "is_complimentary" boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT 'active',
  "granted_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "revoked_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "revoke_reason" text,
  "granted_at" timestamptz NOT NULL DEFAULT now(),
  "revoked_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "membership_grants_source_uniq" UNIQUE ("user_id", "entitlement_key", "source_type", "source_id"),
  CONSTRAINT "membership_grants_cat_chk" CHECK ("grant_category" IN (
    'pro_membership','quota_bundle','asset_collection','supporter_milestone','profile_badge','discord_role','experimental_access'
  )),
  CONSTRAINT "membership_grants_source_chk" CHECK ("source_type" IN ('verified_invoice', 'supporter_milestone', 'admin_complimentary')),
  CONSTRAINT "membership_grants_status_chk" CHECK ("status" IN ('active', 'held', 'revoked'))
);

CREATE INDEX IF NOT EXISTS "membership_grants_user_active_idx"
  ON "app"."membership_entitlement_grants" ("user_id", "status", "entitlement_key");

-- 22. Supporter Milestone Definitions (Versioned & Configurable)
CREATE TABLE IF NOT EXISTS "app"."supporter_milestone_configs" (
  "slug" text PRIMARY KEY,
  "config_version" integer NOT NULL DEFAULT 1,
  "name" text NOT NULL,
  "threshold_usd_cents" bigint NOT NULL,
  "achievement_slug" text NOT NULL,
  "artwork_slug" text NOT NULL,
  "discord_role_key" text,
  "asset_collection_slug" text,
  "allows_public_archive_recognition" boolean NOT NULL DEFAULT false,
  "grants_pro_automatically" boolean NOT NULL DEFAULT false,
  "reward_bundle_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "approved_for_production" boolean NOT NULL DEFAULT false,
  "updated_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "supporter_milestone_threshold_chk" CHECK ("threshold_usd_cents" > 0)
);

-- 23. Supporter Recognition & Privacy Profiles (Reconciled Projection from Immutable Ledger)
CREATE TABLE IF NOT EXISTS "app"."supporter_recognition_profiles" (
  "user_id" uuid PRIMARY KEY REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "verified_lifetime_support_cents" bigint NOT NULL DEFAULT 0,
  "verified_pro_purchase_cents" bigint NOT NULL DEFAULT 0,
  "verified_voluntary_support_cents" bigint NOT NULL DEFAULT 0,
  "first_verified_support_at" timestamptz,
  "highest_milestone_slug" text REFERENCES "app"."supporter_milestone_configs"("slug") ON DELETE SET NULL,
  "public_recognition_opt_in" boolean NOT NULL DEFAULT false,
  "hide_contribution_amount" boolean NOT NULL DEFAULT false,
  "anonymous_recognition_mode" boolean NOT NULL DEFAULT false,
  "hide_milestone_badges" boolean NOT NULL DEFAULT false,
  "leaderboard_disqualified" boolean NOT NULL DEFAULT false,
  "disqualified_reason" text,
  "reconciled_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "supporter_recog_nonneg_chk" CHECK (
    "verified_lifetime_support_cents" >= 0 AND
    "verified_pro_purchase_cents" >= 0 AND
    "verified_voluntary_support_cents" >= 0
  )
);

CREATE INDEX IF NOT EXISTS "supporter_recog_leaderboard_idx"
  ON "app"."supporter_recognition_profiles" ("public_recognition_opt_in", "leaderboard_disqualified", "verified_lifetime_support_cents" DESC);

-- 24. Supporter Leaderboard Snapshots
CREATE TABLE IF NOT EXISTS "app"."supporter_leaderboard_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "environment" text NOT NULL DEFAULT 'local',
  "is_current" boolean NOT NULL DEFAULT false,
  "total_eligible_supporters" integer NOT NULL DEFAULT 0,
  "generated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "supporter_lb_snapshots_current_idx"
  ON "app"."supporter_leaderboard_snapshots" ("environment", "is_current", "generated_at" DESC);

-- 25. Supporter Leaderboard Entries (Strictly Separate from XP Leaderboards)
CREATE TABLE IF NOT EXISTS "app"."supporter_leaderboard_entries" (
  "snapshot_id" uuid NOT NULL REFERENCES "app"."supporter_leaderboard_snapshots"("id") ON DELETE CASCADE,
  "rank_position" integer NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "verified_lifetime_support_cents" bigint NOT NULL,
  "highest_milestone_slug" text,
  "hide_contribution_amount" boolean NOT NULL DEFAULT false,
  "anonymous_recognition_mode" boolean NOT NULL DEFAULT false,
  "first_reached_at" timestamptz NOT NULL,
  PRIMARY KEY ("snapshot_id", "user_id"),
  CONSTRAINT "supporter_lb_entry_rank_uniq" UNIQUE ("snapshot_id", "rank_position"),
  CONSTRAINT "supporter_lb_entry_rank_pos_chk" CHECK ("rank_position" >= 1),
  CONSTRAINT "supporter_lb_entry_cents_chk" CHECK ("verified_lifetime_support_cents" > 0)
);

-- 26. Discord Account Links (Encrypted Tokens, Unique Association)
CREATE TABLE IF NOT EXISTS "app"."discord_account_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL UNIQUE REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "discord_user_id" text NOT NULL UNIQUE,
  "discord_username" text NOT NULL,
  "oauth_scope" text NOT NULL DEFAULT 'identify',
  "access_token_encrypted" text,
  "token_key_version" text,
  "token_expires_at" timestamptz,
  "sync_status" text NOT NULL DEFAULT 'linked',
  "assigned_roles_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "last_synced_at" timestamptz,
  "last_sync_error_code" text,
  "linked_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "discord_link_status_chk" CHECK ("sync_status" IN (
    'linked','synced','not_in_guild','permission_error','rate_limited','outage_retry','unlinked','failed'
  ))
);

-- 27. Discord Role Synchronization Jobs (Durable Retry & Reconciliation)
CREATE TABLE IF NOT EXISTS "app"."discord_sync_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE CASCADE,
  "discord_user_id" text NOT NULL,
  "desired_role_keys_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "trigger_reason" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "attempt_count" integer NOT NULL DEFAULT 0,
  "max_attempts" integer NOT NULL DEFAULT 6,
  "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
  "lease_expires_at" timestamptz,
  "last_error" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "processed_at" timestamptz,
  CONSTRAINT "discord_sync_jobs_status_chk" CHECK ("status" IN ('pending', 'processing', 'completed', 'failed', 'dead'))
);

CREATE INDEX IF NOT EXISTS "discord_sync_jobs_claim_idx"
  ON "app"."discord_sync_jobs" ("status", "next_attempt_at", "lease_expires_at");

-- 28. Payment Support Cases
CREATE TABLE IF NOT EXISTS "app"."payment_support_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE SET NULL,
  "invoice_public_ref" text NOT NULL,
  "payment_method" text NOT NULL,
  "crypto_network" text,
  "submitted_tx_hash" text,
  "submitted_provider_ref" text,
  "description" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "assigned_staff_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "resolution_summary" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz,
  CONSTRAINT "payment_support_desc_len_chk" CHECK (char_length("description") BETWEEN 10 AND 4000),
  CONSTRAINT "payment_support_status_chk" CHECK ("status" IN ('open', 'investigating', 'awaiting_user', 'reconciled', 'rejected', 'closed'))
);

CREATE INDEX IF NOT EXISTS "payment_support_cases_user_idx"
  ON "app"."payment_support_cases" ("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "payment_support_cases_status_idx"
  ON "app"."payment_support_cases" ("status", "created_at" DESC);

-- 29. Financial Audit Events (APPEND-ONLY Immutable Administrative & Financial Trail)
CREATE TABLE IF NOT EXISTS "app"."financial_audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actor_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "actor_type" text NOT NULL DEFAULT 'staff',
  "action_type" text NOT NULL,
  "target_entity_type" text NOT NULL,
  "target_entity_id" text,
  "target_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "reason" text NOT NULL DEFAULT '',
  "evidence_refs_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "before_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "after_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "audit_log_id" uuid REFERENCES "app"."audit_logs"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "financial_audit_actor_type_chk" CHECK ("actor_type" IN ('staff', 'system', 'worker', 'user'))
);

CREATE INDEX IF NOT EXISTS "financial_audit_events_created_idx"
  ON "app"."financial_audit_events" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "financial_audit_events_target_idx"
  ON "app"."financial_audit_events" ("target_entity_type", "target_entity_id", "created_at" DESC);

-- Extend notifications CHECK constraints for Phase 10 financial & supporter lifecycle events
ALTER TABLE "app"."notifications"
  DROP CONSTRAINT IF EXISTS "notifications_event_type_chk";
ALTER TABLE "app"."notifications"
  ADD CONSTRAINT "notifications_event_type_chk" CHECK (
    "event_type" IN (
      'post_comment',
      'comment_reply',
      'post_reaction',
      'blog_comment',
      'blog_kudos',
      'blog_subscription',
      'bulletin_reply',
      'mention',
      'moderation_outcome',
      'scheduled_publish_outcome',
      'forum_reply',
      'forum_quote',
      'forum_subscription',
      'forum_mention',
      'private_mail_received',
      'instant_message_received',
      'group_chat_invite',
      'community_announcement',
      'community_invite',
      'community_join_outcome',
      'progression_level_up',
      'progression_rank_up',
      'progression_achievement_unlocked',
      'payment_detected',
      'payment_awaiting_verification',
      'payment_verified',
      'pro_membership_activated',
      'supporter_milestone_unlocked',
      'supporter_reward_available',
      'payment_issue',
      'invoice_expired',
      'payment_refund_completed',
      'payment_dispute_update',
      'discord_role_synced',
      'discord_sync_action_required'
    )
  );

ALTER TABLE "app"."notifications"
  DROP CONSTRAINT IF EXISTS "notifications_target_type_chk";
ALTER TABLE "app"."notifications"
  ADD CONSTRAINT "notifications_target_type_chk" CHECK (
    "target_type" IN (
      'post',
      'comment',
      'blog_entry',
      'bulletin',
      'user',
      'moderation_item',
      'forum_topic',
      'forum_reply',
      'forum_signature',
      'message',
      'conversation',
      'community',
      'community_announcement',
      'progression_level',
      'progression_rank',
      'achievement',
      'payment_invoice',
      'supporter_milestone',
      'discord_link'
    )
  );
