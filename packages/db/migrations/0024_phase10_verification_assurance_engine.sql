-- Phase 10 Extension: Advanced Payment Verification & Financial Assurance Engine
-- Additive, forward-only migration on schema `app` (0 `public` tables, hosted Supabase untouched).

-- 1. Extend append-only `app.payment_verification_records` with structured 14-layer decision fields
ALTER TABLE "app"."payment_verification_records"
  ADD COLUMN IF NOT EXISTS "algorithm_version" text NOT NULL DEFAULT 'p10-ver-engine-v2',
  ADD COLUMN IF NOT EXISTS "adapter_key" text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS "adapter_version" text NOT NULL DEFAULT 'v1',
  ADD COLUMN IF NOT EXISTS "verification_outcome_v2" text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "expected_recipient" text,
  ADD COLUMN IF NOT EXISTS "observed_recipient" text,
  ADD COLUMN IF NOT EXISTS "expected_amount" text,
  ADD COLUMN IF NOT EXISTS "observed_amount" text,
  ADD COLUMN IF NOT EXISTS "expected_asset" text,
  ADD COLUMN IF NOT EXISTS "observed_asset" text,
  ADD COLUMN IF NOT EXISTS "expected_network" text,
  ADD COLUMN IF NOT EXISTS "observed_network" text,
  ADD COLUMN IF NOT EXISTS "confirmation_evidence_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "layer_results_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "security_eval_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "evidence_refs_json" jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "app"."payment_verification_records"
  DROP CONSTRAINT IF EXISTS "payment_ver_outcome_v2_chk";
ALTER TABLE "app"."payment_verification_records"
  ADD CONSTRAINT "payment_ver_outcome_v2_chk" CHECK ("verification_outcome_v2" IN (
    'verified',
    'pending',
    'rejected',
    'ambiguous',
    'temporarily_unavailable',
    'manual_review_required'
  ));

CREATE INDEX IF NOT EXISTS "payment_ver_records_v2_outcome_idx"
  ON "app"."payment_verification_records" ("verification_outcome_v2", "created_at" DESC);

-- 2. Extend `app.crypto_blockchain_observations` with chain-specific transfer identity & conflict fields
ALTER TABLE "app"."crypto_blockchain_observations"
  ADD COLUMN IF NOT EXISTS "chain_id" integer,
  ADD COLUMN IF NOT EXISTS "slot_number" bigint,
  ADD COLUMN IF NOT EXISTS "instruction_index" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "transfer_kind" text NOT NULL DEFAULT 'native_direct',
  ADD COLUMN IF NOT EXISTS "double_spend_conflict" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "source_provider_key" text NOT NULL DEFAULT 'local_watcher_primary',
  ADD COLUMN IF NOT EXISTS "upstream_operator_id" text NOT NULL DEFAULT 'local_synthetic_operator_a',
  ADD COLUMN IF NOT EXISTS "previous_confirmations" integer NOT NULL DEFAULT 0;

ALTER TABLE "app"."crypto_blockchain_observations"
  DROP CONSTRAINT IF EXISTS "crypto_obs_transfer_kind_chk";
ALTER TABLE "app"."crypto_blockchain_observations"
  ADD CONSTRAINT "crypto_obs_transfer_kind_chk" CHECK ("transfer_kind" IN (
    'native_direct',
    'internal_contract',
    'token_transfer',
    'fee_or_rent_only'
  ));

-- 3. New Append-Only Table: Independent Multi-Source Provider & Blockchain Observations
-- Enforces distinct `upstream_operator_id` tracking and preserves disagreements without overwriting.
CREATE TABLE IF NOT EXISTS "app"."payment_provider_observations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid REFERENCES "app"."payment_invoices"("id") ON DELETE RESTRICT,
  "adapter_key" text NOT NULL,
  "adapter_version" text NOT NULL,
  "source_provider_key" text NOT NULL,
  "upstream_operator_id" text NOT NULL,
  "environment" text NOT NULL DEFAULT 'local',
  "is_synthetic" boolean NOT NULL DEFAULT false,
  "external_tx_ref" text,
  "observed_status" text NOT NULL,
  "observed_recipient" text,
  "observed_amount" text,
  "observed_asset" text,
  "observed_network" text,
  "confirmations" integer NOT NULL DEFAULT 0,
  "block_or_slot_ref" text,
  "disagreement_detected" boolean NOT NULL DEFAULT false,
  "evidence_hash_sha256" text NOT NULL,
  "normalized_evidence_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "observed_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "pay_prov_obs_adapter_chk" CHECK ("adapter_key" IN ('stripe', 'paypal', 'crypto_btc', 'crypto_ltc', 'crypto_eth', 'crypto_sol')),
  CONSTRAINT "pay_prov_obs_env_chk" CHECK ("environment" IN ('local', 'test', 'sandbox', 'testnet', 'staging', 'production'))
);

CREATE INDEX IF NOT EXISTS "pay_prov_obs_invoice_idx"
  ON "app"."payment_provider_observations" ("invoice_id", "observed_at" DESC);
CREATE INDEX IF NOT EXISTS "pay_prov_obs_disagreement_idx"
  ON "app"."payment_provider_observations" ("disagreement_detected", "observed_at" DESC);

-- 4. New Table: Durable Financial Reconciliation Checkpoints & Worker Health History
CREATE TABLE IF NOT EXISTS "app"."payment_reconciliation_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "run_type" text NOT NULL,
  "worker_name" text NOT NULL,
  "environment" text NOT NULL DEFAULT 'local',
  "status" text NOT NULL DEFAULT 'running',
  "checkpoint_cursor" text,
  "items_scanned" integer NOT NULL DEFAULT 0,
  "discrepancies_found" integer NOT NULL DEFAULT 0,
  "discrepancies_resolved" integer NOT NULL DEFAULT 0,
  "retry_count" integer NOT NULL DEFAULT 0,
  "discrepancy_summary_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "error_message" text,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "pay_recon_runs_status_chk" CHECK ("status" IN ('running', 'completed', 'completed_with_discrepancies', 'failed')),
  CONSTRAINT "pay_recon_runs_type_chk" CHECK ("run_type" IN ('continuous_post_settlement', 'manual_diagnostics_run', 'outbox_recovery', 'provider_recheck'))
);

CREATE INDEX IF NOT EXISTS "pay_recon_runs_started_idx"
  ON "app"."payment_reconciliation_runs" ("started_at" DESC);

-- 5. New Table: Immutable Watch-Only Receiving Destination Activation & Verification History
CREATE TABLE IF NOT EXISTS "app"."crypto_destination_activations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "destination_id" uuid NOT NULL REFERENCES "app"."crypto_receiving_destinations"("id") ON DELETE RESTRICT,
  "asset_code" text NOT NULL,
  "network" text NOT NULL,
  "environment" text NOT NULL,
  "config_version" integer NOT NULL DEFAULT 1,
  "activation_state" text NOT NULL,
  "descriptor_fingerprint" text NOT NULL,
  "chain_validation_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "independent_verification_ref" text,
  "proposed_by_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "approved_by_user_id" uuid REFERENCES "app"."users"("id") ON DELETE SET NULL,
  "reason" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "crypto_dest_act_state_chk" CHECK ("activation_state" IN (
    'draft',
    'pending_second_approval',
    'verified_inactive',
    'active',
    'rotated_retired',
    'revoked'
  )),
  CONSTRAINT "crypto_dest_act_asset_chk" CHECK ("asset_code" IN ('BTC', 'LTC', 'ETH', 'SOL')),
  CONSTRAINT "crypto_dest_act_no_self_approve_chk" CHECK (
    "approved_by_user_id" IS NULL OR "approved_by_user_id" <> "proposed_by_user_id"
  )
);

CREATE INDEX IF NOT EXISTS "crypto_dest_act_dest_idx"
  ON "app"."crypto_destination_activations" ("destination_id", "created_at" DESC);

-- 6. Database-Enforced Immutability Guard:
-- Existing invoices MUST retain their original receiving_address & receiving_destination_id
-- even after approved wallet configuration rotations. Prevents accidental or malicious substitution.
CREATE OR REPLACE FUNCTION "app"."enforce_invoice_destination_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."receiving_address" IS NOT NULL
     AND NEW."receiving_address" IS DISTINCT FROM OLD."receiving_address" THEN
    RAISE EXCEPTION 'INVOICE_RECEIVING_ADDRESS_IMMUTABLE: cannot substitute receiving_address on invoice %', OLD."id";
  END IF;
  IF OLD."receiving_destination_id" IS NOT NULL
     AND NEW."receiving_destination_id" IS DISTINCT FROM OLD."receiving_destination_id" THEN
    RAISE EXCEPTION 'INVOICE_RECEIVING_DESTINATION_IMMUTABLE: cannot substitute receiving_destination_id on invoice %', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "payment_invoices_dest_immutability_trg" ON "app"."payment_invoices";
CREATE TRIGGER "payment_invoices_dest_immutability_trg"
  BEFORE UPDATE ON "app"."payment_invoices"
  FOR EACH ROW
  EXECUTE FUNCTION "app"."enforce_invoice_destination_immutability"();
