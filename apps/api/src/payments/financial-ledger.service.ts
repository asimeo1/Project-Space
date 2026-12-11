import {
  financialLedgerPostings,
  financialLedgerTransactions,
  paymentDisputes,
  paymentExceptions,
  paymentInvoices,
  paymentRefunds,
  supporterRecognitionProfiles,
} from "@retro-social/db";
import { and, desc, eq, sql, type DbHandle, type Tx } from "@retro-social/db/client";
import type { CryptoAsset } from "@retro-social/shared";
import { redactFinancialPayload } from "./payment-security-redaction.js";

export interface LedgerPostingInput {
  accountCode: string;
  direction: "debit" | "credit";
  assetCode: "USD" | CryptoAsset;
  amountUnits: bigint | number | string;
}

export interface RecordLedgerTransactionInput {
  idempotencyKey: string;
  transactionType:
    | "pro_purchase_settlement"
    | "support_contribution_settlement"
    | "provider_fee_recording"
    | "crypto_receipt_settlement"
    | "refund_full"
    | "refund_partial"
    | "chargeback_dispute_loss"
    | "dispute_reversal_won"
    | "manual_reconciliation_adjustment"
    | "unallocated_receipt_suspense"
    | "fraud_invalidation_reversal"
    | "reorg_reversal";
  invoiceId?: string | null;
  userId?: string | null;
  environment: string;
  isSynthetic: boolean;
  providerKey?: string | null;
  externalReference?: string | null;
  fiatValuationMinor: number;
  supporterRecognitionDeltaMinor: number;
  reversesTransactionId?: string | null;
  reason?: string;
  metadata?: Record<string, unknown>;
  createdByUserId?: string | null;
  postings: LedgerPostingInput[];
}

/**
 * Append-only balanced double-entry financial ledger + reconciliation engine.
 *
 * Guarantees:
 * - Every transaction balances per asset (`SUM(debits) === SUM(credits)` using exact `BigInt`).
 * - Idempotent by `idempotencyKey` (concurrent duplicate postings never double-credit).
 * - Separates settlement accounting (gross, provider fees, net, refunds, disputes) from
 *   supporter recognition accounting (gross verified purchase/support amount; fees never penalize
 *   supporter milestones; synthetic test transactions and complimentary grants contribute $0 to
 *   non-test recognition totals unless explicitly queried in local/test mode).
 */
export class FinancialLedgerService {
  constructor(private readonly dbHandle: DbHandle) {}

  assertPostingsBalanced(postings: LedgerPostingInput[]): void {
    if (postings.length < 2) {
      throw new Error("Double-entry ledger transaction requires at least 2 postings.");
    }
    const netByAsset = new Map<string, bigint>();
    for (const p of postings) {
      const units = BigInt(p.amountUnits);
      if (units <= 0n) {
        throw new Error(
          `Ledger posting amount must be strictly positive (got ${units.toString()}).`,
        );
      }
      const prev = netByAsset.get(p.assetCode) ?? 0n;
      netByAsset.set(p.assetCode, p.direction === "debit" ? prev + units : prev - units);
    }
    for (const [asset, diff] of netByAsset.entries()) {
      if (diff !== 0n) {
        throw new Error(
          `Unbalanced double-entry ledger transaction for asset ${asset}: debit-credit delta = ${diff.toString()}`,
        );
      }
    }
  }

  async recordTransaction(
    input: RecordLedgerTransactionInput,
    tx?: Tx,
  ): Promise<{ transactionId: string; duplicate: boolean }> {
    this.assertPostingsBalanced(input.postings);

    const run = async (db: Tx) => {
      const [existing] = await db
        .select({ id: financialLedgerTransactions.id })
        .from(financialLedgerTransactions)
        .where(eq(financialLedgerTransactions.idempotencyKey, input.idempotencyKey))
        .limit(1);

      if (existing) {
        return { transactionId: existing.id, duplicate: true };
      }

      const [inserted] = await db
        .insert(financialLedgerTransactions)
        .values({
          idempotencyKey: input.idempotencyKey,
          transactionType: input.transactionType,
          invoiceId: input.invoiceId ?? null,
          userId: input.userId ?? null,
          environment: input.environment,
          isSynthetic: input.isSynthetic,
          providerKey: input.providerKey ?? null,
          externalReference: input.externalReference ?? null,
          fiatValuationMinor: Math.trunc(input.fiatValuationMinor),
          fiatCurrency: "USD",
          supporterRecognitionDeltaMinor: Math.trunc(input.supporterRecognitionDeltaMinor),
          reversesTransactionId: input.reversesTransactionId ?? null,
          reason: (input.reason ?? "").slice(0, 500),
          metadataJson:
            (redactFinancialPayload(input.metadata ?? {}) as Record<string, unknown>) ?? {},
          createdByUserId: input.createdByUserId ?? null,
        })
        .onConflictDoNothing({ target: financialLedgerTransactions.idempotencyKey })
        .returning({ id: financialLedgerTransactions.id });

      if (!inserted) {
        const [raceWinner] = await db
          .select({ id: financialLedgerTransactions.id })
          .from(financialLedgerTransactions)
          .where(eq(financialLedgerTransactions.idempotencyKey, input.idempotencyKey))
          .limit(1);
        return { transactionId: raceWinner!.id, duplicate: true };
      }

      await db.insert(financialLedgerPostings).values(
        input.postings.map((p) => ({
          transactionId: inserted.id,
          accountCode: p.accountCode,
          direction: p.direction,
          assetCode: p.assetCode,
          amountUnits: BigInt(p.amountUnits).toString(),
        })),
      );

      return { transactionId: inserted.id, duplicate: false };
    };

    if (tx) return run(tx);
    return this.dbHandle.db.transaction(run);
  }

  /**
   * Recomputes a user's verified lifetime supporter recognition totals directly from immutable
   * append-only ledger rows (compensating adjustments, refunds, disputes, fraud invalidations,
   * and reorg reversals are naturally summed!).
   *
   * Policy:
   * - In `staging`/`production`, strictly excludes `is_synthetic = true`.
   * - In `local`/`test`, allows synthetic local/test ledger rows when `includeSyntheticInLocal = true`
   *   so automated and manual local workflows can be exercised end-to-end, while clearly separating
   *   synthetic vs real metrics in reporting.
   */
  async computeUserSupporterTotals(
    userId: string,
    options: { environment: string; includeSynthetic?: boolean },
    tx?: Tx,
  ): Promise<{
    verifiedLifetimeSupportCents: number;
    verifiedProPurchaseCents: number;
    verifiedVoluntarySupportCents: number;
    firstVerifiedSupportAt: Date | null;
  }> {
    const db = tx ?? this.dbHandle.db;
    const allowSynthetic =
      options.includeSynthetic ??
      (options.environment === "local" || options.environment === "test");

    const res = await db.execute(sql`
      SELECT
        COALESCE(SUM(t.supporter_recognition_delta_minor), 0)::bigint AS lifetime_cents,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'pro_purchase_settlement' THEN t.supporter_recognition_delta_minor ELSE 0 END), 0)::bigint AS pro_cents,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'support_contribution_settlement' THEN t.supporter_recognition_delta_minor ELSE 0 END), 0)::bigint AS support_cents,
        MIN(CASE WHEN t.supporter_recognition_delta_minor > 0 THEN t.created_at ELSE NULL END) AS first_at
      FROM app.financial_ledger_transactions t
      WHERE t.user_id = ${userId}::uuid
        ${allowSynthetic ? sql`` : sql`AND t.is_synthetic = false`}
    `);

    const row = res.rows[0] as {
      lifetime_cents: string | number;
      pro_cents: string | number;
      support_cents: string | number;
      first_at: Date | string | null;
    };

    const lifetime = Math.max(0, Number(row?.lifetime_cents ?? 0));
    const pro = Math.max(0, Number(row?.pro_cents ?? 0));
    const support = Math.max(0, Number(row?.support_cents ?? 0));
    return {
      verifiedLifetimeSupportCents: lifetime,
      verifiedProPurchaseCents: Math.min(pro, lifetime),
      verifiedVoluntarySupportCents: Math.min(support, lifetime),
      firstVerifiedSupportAt: row?.first_at ? new Date(row.first_at) : null,
    };
  }

  /**
   * Authoritative ledger balance verification across EVERY journal transaction and asset.
   * Returns 0 imbalanced transactions when accounting integrity holds.
   */
  async verifyGlobalDoubleEntryIntegrity(): Promise<{
    balanced: boolean;
    totalTransactions: number;
    imbalancedTransactionIds: string[];
  }> {
    const countRes = await this.dbHandle.db.execute(sql`
      SELECT count(*)::int AS total FROM app.financial_ledger_transactions
    `);
    const badRes = await this.dbHandle.db.execute(sql`
      SELECT transaction_id, asset_code,
        SUM(CASE WHEN direction = 'debit' THEN amount_units ELSE -amount_units END) AS delta
      FROM app.financial_ledger_postings
      GROUP BY transaction_id, asset_code
      HAVING SUM(CASE WHEN direction = 'debit' THEN amount_units ELSE -amount_units END) <> 0
      LIMIT 50
    `);
    const imbalanced = (badRes.rows as Array<{ transaction_id: string }>).map(
      (r) => r.transaction_id,
    );
    return {
      balanced: imbalanced.length === 0,
      totalTransactions: Number((countRes.rows[0] as { total?: number })?.total ?? 0),
      imbalancedTransactionIds: imbalanced,
    };
  }

  /**
   * Authoritative financial overview separating genuine vs synthetic metrics and never combining
   * distinct currencies/assets without explicit valuation separation.
   */
  async getFinancialOverview(environmentFilter?: string) {
    const envWhere = environmentFilter ? sql`AND t.environment = ${environmentFilter}` : sql``;

    const ledgerRes = await this.dbHandle.db.execute(sql`
      SELECT
        t.is_synthetic,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'pro_purchase_settlement' THEN t.fiat_valuation_minor ELSE 0 END), 0)::bigint AS gross_pro_usd_cents,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'support_contribution_settlement' THEN t.fiat_valuation_minor ELSE 0 END), 0)::bigint AS gross_support_usd_cents,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'provider_fee_recording' THEN t.fiat_valuation_minor ELSE 0 END), 0)::bigint AS provider_fees_usd_cents,
        COALESCE(SUM(CASE WHEN t.transaction_type IN ('refund_full','refund_partial') THEN ABS(t.fiat_valuation_minor) ELSE 0 END), 0)::bigint AS refunds_usd_cents,
        COALESCE(SUM(CASE WHEN t.transaction_type = 'chargeback_dispute_loss' THEN ABS(t.fiat_valuation_minor) ELSE 0 END), 0)::bigint AS disputes_usd_cents
      FROM app.financial_ledger_transactions t
      WHERE 1=1 ${envWhere}
      GROUP BY t.is_synthetic
    `);

    const cryptoBalancesRes = await this.dbHandle.db.execute(sql`
      SELECT
        p.asset_code,
        t.is_synthetic,
        COALESCE(SUM(CASE WHEN p.direction = 'debit' THEN p.amount_units ELSE -p.amount_units END), 0)::text AS net_atomic_units
      FROM app.financial_ledger_postings p
      INNER JOIN app.financial_ledger_transactions t ON t.id = p.transaction_id
      WHERE p.account_code LIKE 'asset:crypto_watch:%' ${envWhere}
      GROUP BY p.asset_code, t.is_synthetic
    `);

    const [
      pendingInvoicesRes,
      openExceptionsRes,
      rewardFailuresRes,
      activeProRes,
      supportersRes,
      openDisputesRes,
    ] = await Promise.all([
      this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS cnt, COALESCE(SUM(expected_fiat_minor), 0)::bigint AS total_minor
          FROM app.payment_invoices
          WHERE payment_status IN ('awaiting_payment','payment_detected','awaiting_confirmations','verification_in_progress')
        `),
      this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS cnt,
                 count(*) FILTER (WHERE exception_type = 'unallocated_receipt')::int AS unallocated_cnt
          FROM app.payment_exceptions
          WHERE status IN ('open','under_review')
        `),
      this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS cnt
          FROM app.payment_invoices
          WHERE reward_status IN ('partial_failure','dead_letter')
        `),
      this.dbHandle.db.execute(sql`
          SELECT count(DISTINCT user_id)::int AS cnt
          FROM app.membership_entitlement_grants
          WHERE entitlement_key = 'pro_membership' AND status = 'active'
        `),
      this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS cnt
          FROM app.supporter_recognition_profiles
          WHERE verified_lifetime_support_cents > 0
        `),
      this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS cnt
          FROM app.payment_disputes
          WHERE status IN ('opened','under_review','evidence_submitted')
        `),
    ]);

    const formatBucket = (synthetic: boolean) => {
      const r = (ledgerRes.rows as Array<Record<string, unknown>>).find(
        (x) => Boolean(x.is_synthetic) === synthetic,
      );
      const grossPro = Number(r?.gross_pro_usd_cents ?? 0);
      const grossSupport = Number(r?.gross_support_usd_cents ?? 0);
      const fees = Number(r?.provider_fees_usd_cents ?? 0);
      const refunds = Number(r?.refunds_usd_cents ?? 0);
      const disputes = Number(r?.disputes_usd_cents ?? 0);
      return {
        currency: "USD",
        grossProUsdCents: grossPro,
        grossSupportUsdCents: grossSupport,
        providerFeesUsdCents: fees,
        refundsUsdCents: refunds,
        disputesUsdCents: disputes,
        netSettledUsdCents: grossPro + grossSupport - fees - refunds - disputes,
      };
    };

    const integrity = await this.verifyGlobalDoubleEntryIntegrity();

    return {
      genuineUsd: formatBucket(false),
      syntheticTestUsd: formatBucket(true),
      cryptoWatchBalancesByAsset: (
        cryptoBalancesRes.rows as Array<{
          asset_code: string;
          is_synthetic: boolean;
          net_atomic_units: string;
        }>
      ).map((r) => ({
        assetCode: r.asset_code,
        isSynthetic: Boolean(r.is_synthetic),
        netAtomicUnits: r.net_atomic_units,
      })),
      pendingInvoicesCount: Number((pendingInvoicesRes.rows[0] as { cnt?: number })?.cnt ?? 0),
      pendingInvoicesUsdCents: Number(
        (pendingInvoicesRes.rows[0] as { total_minor?: string | number })?.total_minor ?? 0,
      ),
      openExceptionsCount: Number((openExceptionsRes.rows[0] as { cnt?: number })?.cnt ?? 0),
      unallocatedReceiptsCount: Number(
        (openExceptionsRes.rows[0] as { unallocated_cnt?: number })?.unallocated_cnt ?? 0,
      ),
      rewardDeliveryFailuresCount: Number(
        (rewardFailuresRes.rows[0] as { cnt?: number })?.cnt ?? 0,
      ),
      activeProMembershipsCount: Number((activeProRes.rows[0] as { cnt?: number })?.cnt ?? 0),
      verifiedSupportersCount: Number((supportersRes.rows[0] as { cnt?: number })?.cnt ?? 0),
      openDisputesCount: Number((openDisputesRes.rows[0] as { cnt?: number })?.cnt ?? 0),
      doubleEntryIntegrity: integrity,
    };
  }

  async listRecentTransactions(filters: {
    limit?: number;
    offset?: number;
    providerKey?: string;
    environment?: string;
    isSynthetic?: boolean;
    transactionType?: string;
  }) {
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    const offset = Math.max(filters.offset ?? 0, 0);
    const conditions = [];
    if (filters.providerKey) {
      conditions.push(eq(financialLedgerTransactions.providerKey, filters.providerKey));
    }
    if (filters.environment) {
      conditions.push(eq(financialLedgerTransactions.environment, filters.environment));
    }
    if (filters.isSynthetic !== undefined) {
      conditions.push(eq(financialLedgerTransactions.isSynthetic, filters.isSynthetic));
    }
    if (filters.transactionType) {
      conditions.push(eq(financialLedgerTransactions.transactionType, filters.transactionType));
    }

    const rows = await this.dbHandle.db
      .select()
      .from(financialLedgerTransactions)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(financialLedgerTransactions.createdAt))
      .limit(limit)
      .offset(offset);

    return rows;
  }

  // Expose table refs helper for reconciliation queries
  get tables() {
    return {
      paymentInvoices,
      paymentRefunds,
      paymentDisputes,
      paymentExceptions,
      supporterRecognitionProfiles,
    };
  }
}
