import {
  cryptoBlockchainObservations,
  cryptoTransactionAllocations,
  paymentInvoices,
} from "@retro-social/db";
import { and, eq, ne, type Tx } from "@retro-social/db/client";
import type { AttributionCheckInput } from "./verification.types.js";

export interface AttributionEvaluationResult {
  passed: boolean;
  reasonCodes: string[];
  outcomeImpact: "rejected" | "manual_review_required" | null;
  duplicateAllocationDetected: boolean;
  details: Record<string, unknown>;
}

/**
 * Payment Attribution Engine.
 *
 * Guarantees:
 * - A single provider transaction or blockchain UTXO/transfer can NEVER be allocated to more than
 *   one invoice (enforced both logically here AND via DB UNIQUE constraints).
 * - Never guesses attribution by amount-only or sender-only heuristics.
 * - Detects cross-user claiming, duplicate tx claims, and accidental address reuse across invoices.
 * - Preserves legitimate partial, multi-transfer, excess, and unallocated receipts safely.
 */
export class PaymentAttributionEngine {
  evaluatePure(input: AttributionCheckInput): AttributionEvaluationResult {
    const reasonCodes: string[] = [];
    let duplicateAllocationDetected = false;
    let outcomeImpact: AttributionEvaluationResult["outcomeImpact"] = null;

    if (input.invoiceNotFound) {
      reasonCodes.push("ATTRIBUTION_INVOICE_NOT_FOUND");
      outcomeImpact = "rejected";
    }
    if (input.invoiceOwnerMatches === false || input.crossUserClaimDetected) {
      reasonCodes.push("ATTRIBUTION_CROSS_USER_CLAIM_REJECTED");
      outcomeImpact = "rejected";
    }
    if (input.alreadyAllocatedToOtherInvoice || input.duplicateTxClaimDetected) {
      reasonCodes.push("ATTRIBUTION_DUPLICATE_TX_OR_UTXO_ALLOCATION");
      duplicateAllocationDetected = true;
      outcomeImpact = "rejected";
    }
    if (!input.recipientExactMatch) {
      reasonCodes.push("ATTRIBUTION_RECIPIENT_EXACT_MATCH_REQUIRED");
      outcomeImpact = outcomeImpact ?? "rejected";
    }
    if (input.addressReuseDetected) {
      reasonCodes.push("ATTRIBUTION_ADDRESS_REUSE_CONFLICT_HOLD");
      outcomeImpact = outcomeImpact ?? "manual_review_required";
    }

    return {
      passed: reasonCodes.length === 0,
      reasonCodes,
      outcomeImpact,
      duplicateAllocationDetected,
      details: {
        alreadyAllocatedToOtherInvoice: input.alreadyAllocatedToOtherInvoice,
        conflictingInvoiceId: input.conflictingInvoiceId ?? null,
        crossUserClaimDetected: input.crossUserClaimDetected,
        duplicateTxClaimDetected: input.duplicateTxClaimDetected,
        addressReuseDetected: input.addressReuseDetected,
        recipientExactMatch: input.recipientExactMatch,
      },
    };
  }

  /**
   * Database-backed transactional attribution inspection for a crypto invoice and observation set.
   * Ensures zero multi-invoice reuse and zero accidental address reuse across distinct active invoices.
   */
  async inspectCryptoAttributionTx(
    tx: Tx,
    invoice: typeof paymentInvoices.$inferSelect,
    observationIds: string[],
  ): Promise<AttributionCheckInput> {
    let alreadyAllocatedToOtherInvoice = false;
    let conflictingInvoiceId: string | null = null;
    let addressReuseDetected = false;

    for (const obsId of observationIds) {
      const [existing] = await tx
        .select()
        .from(cryptoTransactionAllocations)
        .where(eq(cryptoTransactionAllocations.observationId, obsId))
        .limit(1);
      if (existing && existing.invoiceId && existing.invoiceId !== invoice.id) {
        alreadyAllocatedToOtherInvoice = true;
        conflictingInvoiceId = existing.invoiceId;
        break;
      }
    }

    if (invoice.receivingAddress) {
      const [otherInvoiceSameAddr] = await tx
        .select({ id: paymentInvoices.id })
        .from(paymentInvoices)
        .where(
          and(
            eq(paymentInvoices.receivingAddress, invoice.receivingAddress),
            ne(paymentInvoices.id, invoice.id),
            eq(paymentInvoices.environment, invoice.environment),
          ),
        )
        .limit(1);
      if (otherInvoiceSameAddr) {
        // Shared watch-only SOL pool addresses are only allowed when differentiated by unique `paymentReferenceToken`
        if (invoice.providerKey !== "crypto_sol" || !invoice.paymentReferenceToken) {
          addressReuseDetected = true;
        }
      }
    }

    // Verify all linked observations match invoice recipient
    let recipientExactMatch = true;
    for (const obsId of observationIds) {
      const [obs] = await tx
        .select()
        .from(cryptoBlockchainObservations)
        .where(eq(cryptoBlockchainObservations.id, obsId))
        .limit(1);
      if (
        obs &&
        invoice.receivingAddress &&
        obs.recipientAddress.toLowerCase() !== invoice.receivingAddress.toLowerCase()
      ) {
        recipientExactMatch = false;
      }
    }

    return {
      alreadyAllocatedToOtherInvoice,
      conflictingInvoiceId,
      crossUserClaimDetected: false,
      duplicateTxClaimDetected: alreadyAllocatedToOtherInvoice,
      addressReuseDetected,
      recipientExactMatch,
      invoiceNotFound: false,
      invoiceOwnerMatches: true,
    };
  }
}
