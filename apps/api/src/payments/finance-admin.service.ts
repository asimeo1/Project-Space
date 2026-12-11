import { HttpStatus } from "@nestjs/common";
import {
  cryptoBlockchainObservations,
  cryptoDestinationActivations,
  cryptoTransactionAllocations,
  discordAccountLinks,
  discordSyncJobs,
  exchangeRateSnapshots,
  financialAuditEvents,
  financialConfigRevisions,
  financialLedgerTransactions,
  membershipEntitlementGrants,
  outboxEvents,
  paymentDisputes,
  paymentExceptions,
  paymentInvoices,
  paymentPricingVersions,
  paymentProducts,
  paymentProviderConfigs,
  paymentProviderEvents,
  paymentProviderObservations,
  paymentReconciliationRuns,
  paymentRefunds,
  paymentSecuritySignals,
  paymentSupportCases,
  paymentVerificationRecords,
  supporterMilestoneConfigs,
  supporterRecognitionProfiles,
  users,
} from "@retro-social/db";
import { and, asc, desc, eq, sql, type DbHandle } from "@retro-social/db/client";
import { escapeCsvCellSafe, type CryptoAsset } from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { CryptoPaymentAdapterService } from "./crypto/crypto-payment.adapter.js";
import { MembershipEntitlementAndSupporterService } from "./entitlements-supporters.service.js";
import { FinancialLedgerService } from "./financial-ledger.service.js";
import { PaymentOrchestratorService } from "./payment-orchestrator.service.js";
import {
  assertWatchOnlyDescriptorSafe,
  redactFinancialPayload,
} from "./payment-security-redaction.js";
import type { FiatAdaptersBundle } from "./providers/fiat-providers.adapter.js";

/**
 * Financial Administration Department Backend (22 operational views):
 * - Enforces separation of duties (requester != approver for refunds & sensitive config).
 * - Requires independent evidence references for manual reconciliation.
 * - Strictly separates complimentary Pro grants ($0 supporter spend) from verified purchases.
 * - Never exposes automated crypto refund/withdrawal functionality (records external treasury refunds only).
 * - Neutralizes spreadsheet formula injection on all CSV exports & audits every export.
 */
export class FinanceAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly ledgerService: FinancialLedgerService,
    private readonly orchestrator: PaymentOrchestratorService,
    private readonly entitlementsService: MembershipEntitlementAndSupporterService,
    private readonly cryptoAdapter: CryptoPaymentAdapterService,
    private readonly fiatAdapters: FiatAdaptersBundle,
  ) {}

  private async logFinanceAudit(params: {
    actorUserId: string;
    actionType: string;
    targetEntityType: string;
    targetEntityId?: string | null;
    targetUserId?: string | null;
    reason: string;
    evidenceRefs?: string[];
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  }) {
    await this.dbHandle.db.insert(financialAuditEvents).values({
      actorUserId: params.actorUserId,
      actorType: "staff",
      actionType: params.actionType,
      targetEntityType: params.targetEntityType,
      targetEntityId: params.targetEntityId ?? null,
      targetUserId: params.targetUserId ?? null,
      reason: params.reason.slice(0, 500),
      evidenceRefsJson: params.evidenceRefs ?? [],
      beforeJson: (redactFinancialPayload(params.before ?? {}) as Record<string, unknown>) ?? {},
      afterJson: (redactFinancialPayload(params.after ?? {}) as Record<string, unknown>) ?? {},
    });
  }

  /** View 1: Authoritative Financial Overview & Operational Metrics */
  async getOverview(environment?: string) {
    const [overview, providers, blockchainHealth, webhookMetrics, dlqMetrics, openSignals] =
      await Promise.all([
        this.ledgerService.getFinancialOverview(environment),
        this.dbHandle.db.select().from(paymentProviderConfigs),
        this.cryptoAdapter.getBlockchainHealthSummary(),
        this.dbHandle.db.execute(sql`
          SELECT
            count(*)::int AS total_events,
            count(*) FILTER (WHERE signature_valid = false)::int AS signature_failures,
            count(*) FILTER (WHERE processing_status = 'ignored_duplicate')::int AS duplicates,
            count(*) FILTER (WHERE processing_status IN ('failed','dead'))::int AS failed_events
          FROM app.payment_provider_events
        `),
        this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS dead_discord_jobs
          FROM app.discord_sync_jobs WHERE status = 'dead'
        `),
        this.dbHandle.db.execute(sql`
          SELECT count(*)::int AS open_security_signals
          FROM app.payment_security_signals WHERE status = 'open'
        `),
      ]);

    const wm = (webhookMetrics.rows[0] ?? {}) as Record<string, unknown>;
    return {
      ...overview,
      providers,
      blockchainHealth: {
        activeDestinations: blockchainHealth.destinations.filter((d) => d.isActive).length,
        recentObservationCount: blockchainHealth.recentObservations.length,
      },
      observability: {
        totalWebhookEvents: Number(wm.total_events ?? 0),
        webhookSignatureFailures: Number(wm.signature_failures ?? 0),
        webhookDuplicateEvents: Number(wm.duplicates ?? 0),
        webhookFailedEvents: Number(wm.failed_events ?? 0),
        discordDeadLetterCount: Number(
          (dlqMetrics.rows[0] as { dead_discord_jobs?: number })?.dead_discord_jobs ?? 0,
        ),
        openSecuritySignalsCount: Number(
          (openSignals.rows[0] as { open_security_signals?: number })?.open_security_signals ?? 0,
        ),
      },
    };
  }

  /** Views 2–22 Read Queries */
  async listTransactions(filters: {
    limit?: number;
    offset?: number;
    providerKey?: string;
    environment?: string;
    isSynthetic?: boolean;
    transactionType?: string;
  }) {
    return this.ledgerService.listRecentTransactions(filters);
  }

  async listInvoices(filters: {
    status?: string;
    productKey?: string;
    providerKey?: string;
    cryptoOnly?: boolean;
    limit?: number;
    offset?: number;
  }) {
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    const offset = Math.max(filters.offset ?? 0, 0);
    const conds = [];
    if (filters.status) conds.push(eq(paymentInvoices.paymentStatus, filters.status));
    if (filters.productKey) conds.push(eq(paymentInvoices.productKey, filters.productKey));
    if (filters.providerKey) conds.push(eq(paymentInvoices.providerKey, filters.providerKey));
    if (filters.cryptoOnly) conds.push(eq(paymentInvoices.paymentMethod, "cryptocurrency"));

    return this.dbHandle.db
      .select({
        invoice: paymentInvoices,
        username: users.username,
        displayName: users.displayName,
      })
      .from(paymentInvoices)
      .innerJoin(users, eq(users.id, paymentInvoices.userId))
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(paymentInvoices.createdAt))
      .limit(limit)
      .offset(offset);
  }

  async inspectInvoiceDetail(invoiceId: string) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, invoiceId))
      .limit(1);
    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVOICE_NOT_FOUND",
        message: "Invoice not found.",
      });
    }

    const [verifications, events, observations, ledgerTx, exceptions, signals, supportCases] =
      await Promise.all([
        this.dbHandle.db
          .select()
          .from(paymentVerificationRecords)
          .where(eq(paymentVerificationRecords.invoiceId, inv.id))
          .orderBy(desc(paymentVerificationRecords.createdAt)),
        this.dbHandle.db
          .select()
          .from(paymentProviderEvents)
          .where(eq(paymentProviderEvents.invoiceId, inv.id))
          .orderBy(desc(paymentProviderEvents.receivedAt)),
        this.cryptoAdapter.listInvoiceObservations(inv.id),
        this.dbHandle.db
          .select()
          .from(financialLedgerTransactions)
          .where(eq(financialLedgerTransactions.invoiceId, inv.id))
          .orderBy(desc(financialLedgerTransactions.createdAt)),
        this.dbHandle.db
          .select()
          .from(paymentExceptions)
          .where(eq(paymentExceptions.invoiceId, inv.id))
          .orderBy(desc(paymentExceptions.createdAt)),
        this.dbHandle.db
          .select()
          .from(paymentSecuritySignals)
          .where(eq(paymentSecuritySignals.invoiceId, inv.id))
          .orderBy(desc(paymentSecuritySignals.createdAt)),
        this.dbHandle.db
          .select()
          .from(paymentSupportCases)
          .where(eq(paymentSupportCases.invoiceId, inv.id))
          .orderBy(desc(paymentSupportCases.createdAt)),
      ]);

    return {
      invoice: inv,
      verifications,
      providerEvents: events,
      blockchainObservations: observations,
      ledgerTransactions: ledgerTx,
      exceptions,
      securitySignals: signals,
      supportCases,
    };
  }

  async listSupportersAndProMembers(limit = 100) {
    const [supporters, proGrants] = await Promise.all([
      this.dbHandle.db
        .select({
          profile: supporterRecognitionProfiles,
          username: users.username,
          displayName: users.displayName,
          accountStatus: users.accountStatus,
        })
        .from(supporterRecognitionProfiles)
        .innerJoin(users, eq(users.id, supporterRecognitionProfiles.userId))
        .orderBy(desc(supporterRecognitionProfiles.verifiedLifetimeSupportCents))
        .limit(limit),
      this.dbHandle.db
        .select({
          grant: membershipEntitlementGrants,
          username: users.username,
          displayName: users.displayName,
        })
        .from(membershipEntitlementGrants)
        .innerJoin(users, eq(users.id, membershipEntitlementGrants.userId))
        .where(eq(membershipEntitlementGrants.entitlementKey, "pro_membership"))
        .orderBy(desc(membershipEntitlementGrants.grantedAt))
        .limit(limit),
    ]);
    return { supporters, proGrants };
  }

  async listExceptionsAndSupportCases() {
    const [exceptions, supportCases, securitySignals] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(paymentExceptions)
        .orderBy(desc(paymentExceptions.createdAt))
        .limit(100),
      this.dbHandle.db
        .select()
        .from(paymentSupportCases)
        .orderBy(desc(paymentSupportCases.createdAt))
        .limit(100),
      this.dbHandle.db
        .select()
        .from(paymentSecuritySignals)
        .orderBy(desc(paymentSecuritySignals.createdAt))
        .limit(100),
    ]);
    return { exceptions, supportCases, securitySignals };
  }

  async listRefundsAndDisputes() {
    const [refunds, disputes] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(paymentRefunds)
        .orderBy(desc(paymentRefunds.createdAt))
        .limit(100),
      this.dbHandle.db
        .select()
        .from(paymentDisputes)
        .orderBy(desc(paymentDisputes.openedAt))
        .limit(100),
    ]);
    return { refunds, disputes };
  }

  async listEntitlementsAndDiscord() {
    const [grants, milestones, discordLinks, syncJobs] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(membershipEntitlementGrants)
        .orderBy(desc(membershipEntitlementGrants.grantedAt))
        .limit(100),
      this.dbHandle.db
        .select()
        .from(supporterMilestoneConfigs)
        .orderBy(asc(supporterMilestoneConfigs.sortOrder)),
      this.dbHandle.db
        .select({
          id: discordAccountLinks.id,
          userId: discordAccountLinks.userId,
          discordUserId: discordAccountLinks.discordUserId,
          discordUsername: discordAccountLinks.discordUsername,
          syncStatus: discordAccountLinks.syncStatus,
          assignedRolesJson: discordAccountLinks.assignedRolesJson,
          lastSyncedAt: discordAccountLinks.lastSyncedAt,
          lastSyncErrorCode: discordAccountLinks.lastSyncErrorCode,
        })
        .from(discordAccountLinks)
        .limit(100),
      this.dbHandle.db
        .select()
        .from(discordSyncJobs)
        .orderBy(desc(discordSyncJobs.createdAt))
        .limit(100),
    ]);
    return { grants, milestones, discordLinks, syncJobs };
  }

  async listConfigAndWallets() {
    const [products, pricings, providers, blockchain, configRevisions, rates] = await Promise.all([
      this.dbHandle.db.select().from(paymentProducts),
      this.dbHandle.db.select().from(paymentPricingVersions),
      this.dbHandle.db.select().from(paymentProviderConfigs),
      this.cryptoAdapter.getBlockchainHealthSummary(),
      this.dbHandle.db
        .select()
        .from(financialConfigRevisions)
        .orderBy(desc(financialConfigRevisions.createdAt))
        .limit(50),
      this.dbHandle.db
        .select()
        .from(exchangeRateSnapshots)
        .orderBy(desc(exchangeRateSnapshots.quotedAt))
        .limit(30),
    ]);
    return {
      products,
      pricings,
      providers,
      destinations: blockchain.destinations,
      recentObservations: blockchain.recentObservations,
      configRevisions,
      exchangeRates: rates,
    };
  }

  async listAuditLogs(limit = 100) {
    return this.dbHandle.db
      .select()
      .from(financialAuditEvents)
      .orderBy(desc(financialAuditEvents.createdAt))
      .limit(Math.min(limit, 200));
  }

  // ==================== Audited Privileged Financial Operations ====================

  /**
   * Manual Reconciliation (requires `finance.reconcile.execute` + step-up MFA + independent evidence).
   * Prevents self-reconciliation and forbids marking an invoice verified without non-empty verified evidence.
   */
  async executeManualReconciliation(
    actor: ValidatedSessionContext,
    input: {
      invoiceId: string;
      evidenceRef: string;
      verifiedAmountMinor: number;
      reason: string;
    },
  ) {
    if (!input.evidenceRef.trim() || input.evidenceRef.trim().length < 8 || !input.reason.trim()) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "RECONCILIATION_EVIDENCE_REQUIRED",
        message:
          "Manual reconciliation requires an independent evidence reference and documented reason.",
      });
    }

    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, input.invoiceId))
      .limit(1);

    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVOICE_NOT_FOUND",
        message: "Invoice not found.",
      });
    }
    if (inv.userId === actor.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_RECONCILIATION_FORBIDDEN",
        message: "Staff members cannot manually reconcile their own payment invoices.",
      });
    }

    const res = await this.orchestrator.verifyAndSettleInvoice(
      inv.id,
      inv.paymentMethod === "cryptocurrency"
        ? {
            kind: "crypto",
            assetCode: inv.cryptoAsset as CryptoAsset,
            network: inv.paymentNetwork ?? "bitcoin_testnet",
            environment: inv.environment,
            recipientAddress: inv.receivingAddress ?? "",
            totalAllocatedAtomic: BigInt(inv.quotedCryptoAtomic ?? "0"),
            minConfirmationsAcrossOutputs: inv.requiredConfirmations,
            allOutputsNative: true,
            allOutputsSucceeded: true,
            anyOutputReorged: false,
            quoteExpiredBeforeFirstDetection: false,
            txHashes: [input.evidenceRef.trim()],
            isSyntheticObservation: inv.isSynthetic,
          }
        : {
            kind: "fiat",
            providerKey: inv.providerKey as "stripe" | "paypal",
            providerEnvironment: inv.environment,
            providerEventId: `manual:${input.evidenceRef.trim()}`,
            providerPaymentId: input.evidenceRef.trim(),
            merchantAccountMatched: true,
            signatureVerified: true,
            currency: inv.fiatCurrency,
            amountMinor: Math.trunc(input.verifiedAmountMinor),
            providerStatus: "succeeded",
            isSyntheticEvent: inv.isSynthetic,
          },
      { type: "staff_manual_reconciliation", userId: actor.userId },
    );

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.manual_reconciliation.executed",
      targetEntityType: "payment_invoice",
      targetEntityId: inv.id,
      targetUserId: inv.userId,
      reason: input.reason,
      evidenceRefs: [input.evidenceRef.trim()],
      before: { status: inv.paymentStatus },
      after: { status: res.invoiceStatus, outcome: res.verificationOutcome },
    });

    return res;
  }

  /**
   * Complimentary Pro Grant — strictly separated from financial purchases:
   * grants Pro entitlement, NEVER creates a financial revenue ledger credit, and adds $0 to supporter totals!
   */
  async grantComplimentaryPro(
    actor: ValidatedSessionContext,
    input: { targetUserId: string; reason: string },
  ) {
    if (input.targetUserId === actor.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_COMPLIMENTARY_GRANT_FORBIDDEN",
        message: "Staff members cannot grant complimentary Pro membership to themselves.",
      });
    }
    if (input.reason.trim().length < 8) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "AUDIT_REASON_REQUIRED",
        message: "A documented reason (min 8 chars) is required for complimentary grants.",
      });
    }

    const grantSourceId = `comp:${actor.userId}:${Date.now()}`;
    await this.entitlementsService.grantProMembership({
      userId: input.targetUserId,
      sourceType: "admin_complimentary",
      sourceId: grantSourceId,
      isComplimentary: true,
      grantedByUserId: actor.userId,
    });

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.complimentary_pro.granted",
      targetEntityType: "user",
      targetEntityId: input.targetUserId,
      targetUserId: input.targetUserId,
      reason: input.reason,
      after: { grantSourceId, supporterCreditCents: 0 },
    });

    return { granted: true, grantSourceId, supporterCreditCents: 0 };
  }

  /**
   * Step 1 of Refund Workflow (Separation of Duties): Request a full or partial refund.
   */
  async requestRefund(
    actor: ValidatedSessionContext,
    input: {
      invoiceId: string;
      refundKind: "full" | "partial";
      amountMinor: number;
      reason: string;
      externalCryptoTxHash?: string;
    },
  ) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, input.invoiceId))
      .limit(1);

    if (
      !inv ||
      (inv.paymentStatus !== "settled" &&
        inv.paymentStatus !== "completed" &&
        inv.paymentStatus !== "partially_refunded")
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVOICE_NOT_REFUNDABLE",
        message: "Invoice is not in a refundable settled state.",
      });
    }

    const amountMinor =
      input.refundKind === "full"
        ? inv.receivedFiatMinor || inv.expectedFiatMinor
        : Math.trunc(input.amountMinor);

    if (amountMinor <= 0 || amountMinor > (inv.receivedFiatMinor || inv.expectedFiatMinor)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REFUND_AMOUNT_INVALID",
        message: "Refund amount exceeds settled invoice amount.",
      });
    }

    // Prevent duplicate full refund or over-refunding across multiple requests
    const priorRes = await this.dbHandle.db.execute(sql`
      SELECT COALESCE(SUM(amount_minor), 0)::bigint AS refunded_so_far
      FROM app.payment_refunds
      WHERE invoice_id = ${inv.id}::uuid AND status NOT IN ('rejected', 'failed')
    `);
    const refundedSoFar = Number(
      (priorRes.rows[0] as { refunded_so_far?: string | number })?.refunded_so_far ?? 0,
    );
    if (refundedSoFar + amountMinor > (inv.receivedFiatMinor || inv.expectedFiatMinor)) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "REFUND_EXCEEDS_REMAINING_SETTLED",
        message: "Total requested refunds would exceed the settled amount on this invoice.",
      });
    }

    const isCrypto = inv.paymentMethod === "cryptocurrency";
    const refundMethod = isCrypto
      ? "external_crypto_treasury_record"
      : inv.providerKey === "stripe"
        ? "stripe_api"
        : "paypal_api";

    const [refund] = await this.dbHandle.db
      .insert(paymentRefunds)
      .values({
        invoiceId: inv.id,
        userId: inv.userId,
        refundKind: input.refundKind,
        refundMethod,
        amountMinor,
        currency: inv.fiatCurrency,
        cryptoAsset: inv.cryptoAsset,
        externalTreasuryTxHash: isCrypto ? (input.externalCryptoTxHash?.trim() ?? null) : null,
        status: "pending_approval",
        reason: input.reason.trim().slice(0, 500),
        requestedByUserId: actor.userId,
      })
      .returning();

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.refund.requested",
      targetEntityType: "payment_refund",
      targetEntityId: refund!.id,
      targetUserId: inv.userId,
      reason: input.reason,
      after: { amountMinor, refundMethod, refundKind: input.refundKind },
    });

    return refund!;
  }

  /**
   * Step 2 of Refund Workflow (Separation of Duties — requester !== approver):
   * Approves and executes fiat provider refund OR records an externally executed & verified
   * cryptocurrency treasury refund (NEVER sends crypto automatically from the website!).
   */
  async approveAndExecuteRefund(
    actor: ValidatedSessionContext,
    input: {
      refundId: string;
      externalTreasuryTxHash?: string;
      decisionNote: string;
    },
  ) {
    const [refund] = await this.dbHandle.db
      .select()
      .from(paymentRefunds)
      .where(eq(paymentRefunds.id, input.refundId))
      .limit(1);

    if (!refund || refund.status !== "pending_approval") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REFUND_NOT_PENDING_APPROVAL",
        message: "Refund request is not pending approval.",
      });
    }
    if (refund.requestedByUserId === actor.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_APPROVAL_FORBIDDEN",
        message: "Separation of duties: staff cannot approve their own refund request.",
      });
    }

    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, refund.invoiceId))
      .limit(1);
    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVOICE_NOT_FOUND",
        message: "Associated invoice not found.",
      });
    }

    let providerRefundId: string | null = null;
    const extTxHash = input.externalTreasuryTxHash?.trim() || refund.externalTreasuryTxHash;

    if (refund.refundMethod === "external_crypto_treasury_record") {
      // NEVER automatically send cryptocurrency from the web app; require verified external treasury tx hash!
      if (!extTxHash || extTxHash.length < 16) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "EXTERNAL_CRYPTO_REFUND_TX_REQUIRED",
          message:
            "Cryptocurrency refunds cannot be sent automatically from the web application. Provide the independently verified external treasury refund transaction hash.",
        });
      }
    } else {
      const adapter =
        refund.refundMethod === "stripe_api" ? this.fiatAdapters.stripe : this.fiatAdapters.paypal;
      const exec = await adapter.submitRefund({
        providerPaymentId: inv.providerPaymentId ?? inv.publicRef,
        amountMinor: refund.amountMinor,
        currency: refund.currency,
        reason: refund.reason,
        idempotencyKey: `refund_exec:${refund.id}`,
      });
      providerRefundId = exec.providerRefundId;
    }

    const completed = await this.dbHandle.db.transaction(async (tx) => {
      const creditAccount =
        refund.refundMethod === "stripe_api"
          ? "asset:stripe_receivable:USD"
          : refund.refundMethod === "paypal_api"
            ? "asset:paypal_receivable:USD"
            : "asset:crypto_valuation:USD";

      const ledgerRes = await this.ledgerService.recordTransaction(
        {
          idempotencyKey: `refund_ledger:${refund.id}`,
          transactionType: refund.refundKind === "full" ? "refund_full" : "refund_partial",
          invoiceId: inv.id,
          userId: inv.userId,
          environment: inv.environment,
          isSynthetic: inv.isSynthetic,
          providerKey: inv.providerKey,
          externalReference: providerRefundId ?? extTxHash,
          fiatValuationMinor: -refund.amountMinor,
          supporterRecognitionDeltaMinor: -refund.amountMinor,
          reason: `Approved ${refund.refundKind} refund: ${refund.reason}`,
          createdByUserId: actor.userId,
          postings: [
            {
              accountCode: "contra:refunds:USD",
              direction: "debit",
              assetCode: "USD",
              amountUnits: refund.amountMinor,
            },
            {
              accountCode: creditAccount,
              direction: "credit",
              assetCode: "USD",
              amountUnits: refund.amountMinor,
            },
          ],
        },
        tx,
      );

      const now = new Date();
      const [updatedRefund] = await tx
        .update(paymentRefunds)
        .set({
          status: "completed",
          approvedByUserId: actor.userId,
          providerRefundId,
          externalTreasuryTxHash: extTxHash ?? null,
          ledgerTransactionId: ledgerRes.transactionId,
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentRefunds.id, refund.id))
        .returning();

      const nextInvStatus = refund.refundKind === "full" ? "refunded" : "partially_refunded";
      await tx
        .update(paymentInvoices)
        .set({
          paymentStatus: nextInvStatus,
          ...(refund.refundKind === "full" ? { rewardStatus: "revoked" } : {}),
          updatedAt: now,
        })
        .where(eq(paymentInvoices.id, inv.id));

      if (refund.refundKind === "full") {
        await this.entitlementsService.revokeGrantsForInvoice(
          {
            userId: inv.userId,
            invoiceId: inv.id,
            reason: `full_refund:${refund.id}`,
            revokedByUserId: actor.userId,
          },
          tx,
        );
      } else {
        // Partial refund: recalculate milestones without revoking Pro if full Pro still covered
        await this.entitlementsService.reconcileUserSupporterMilestones(inv.userId, tx);
      }

      await this.entitlementsService.emitFinancialNotification(
        {
          recipientUserId: inv.userId,
          eventType: "payment_refund_completed",
          targetType: "payment_invoice",
          targetId: inv.id,
          groupKey: `refund_done:${refund.id}`,
          safeSummary: `Your ${refund.refundKind} refund for invoice ${inv.publicRef} has been completed and your supporter rewards updated.`,
        },
        tx,
      );

      return updatedRefund!;
    });

    await this.entitlementsService.rebuildSupporterLeaderboardSnapshot();
    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.refund.approved_and_completed",
      targetEntityType: "payment_refund",
      targetEntityId: refund.id,
      targetUserId: inv.userId,
      reason: input.decisionNote,
      evidenceRefs: [providerRefundId ?? extTxHash ?? refund.id],
      after: { status: "completed", amountMinor: refund.amountMinor },
    });

    return completed;
  }

  /**
   * Dual-Approval Sensitive Configuration & Watch-Only Destination Proposal.
   */
  async proposeConfigChange(
    actor: ValidatedSessionContext,
    input: {
      configDomain:
        "receiving_destination" | "product_pricing" | "provider_config" | "supporter_milestone";
      targetKey: string;
      afterJson: Record<string, unknown>;
      reason: string;
    },
  ) {
    if (input.configDomain === "receiving_destination") {
      const descStr = String(input.afterJson.watchOnlyDescriptor ?? "");
      try {
        assertWatchOnlyDescriptorSafe(descStr);
      } catch (err) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "FORBIDDEN_PRIVATE_KEY_MATERIAL",
          message:
            err instanceof Error
              ? err.message
              : "Watch-only descriptor rejected: forbidden private key or seed material detected.",
        });
      }
    }

    const [rev] = await this.dbHandle.db
      .insert(financialConfigRevisions)
      .values({
        configDomain: input.configDomain,
        targetKey: input.targetKey.slice(0, 80),
        status: "pending_second_approval",
        beforeJson: {},
        afterJson: redactFinancialPayload(input.afterJson) as Record<string, unknown>,
        reason: input.reason.trim().slice(0, 500),
        requestedByUserId: actor.userId,
        requiresSecondApproval: true,
      })
      .returning();

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.config_revision.proposed",
      targetEntityType: "financial_config_revision",
      targetEntityId: rev!.id,
      reason: input.reason,
      after: { configDomain: input.configDomain, targetKey: input.targetKey },
    });

    return rev!;
  }

  async approveConfigChange(
    actor: ValidatedSessionContext,
    input: { revisionId: string; decisionNote: string; rawWatchOnlyDescriptor?: string },
  ) {
    const [rev] = await this.dbHandle.db
      .select()
      .from(financialConfigRevisions)
      .where(eq(financialConfigRevisions.id, input.revisionId))
      .limit(1);

    if (!rev || rev.status !== "pending_second_approval") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "CONFIG_REVISION_NOT_PENDING",
        message: "Configuration revision is not pending second approval.",
      });
    }
    if (rev.requestedByUserId === actor.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_APPROVAL_FORBIDDEN",
        message:
          "Separation of duties: staff cannot approve their own financial configuration change.",
      });
    }

    const after = rev.afterJson as Record<string, unknown>;
    if (rev.configDomain === "receiving_destination" && input.rawWatchOnlyDescriptor) {
      await this.cryptoAdapter.createWatchOnlyDestination({
        assetCode: String(after.assetCode ?? "BTC") as CryptoAsset,
        network: String(after.network ?? "bitcoin_testnet"),
        label: String(after.label ?? "Approved Watch-Only Destination"),
        derivationMode:
          after.derivationMode === "watch_only_address_pool"
            ? "watch_only_address_pool"
            : "hd_watch_only_xpub",
        watchOnlyDescriptor: input.rawWatchOnlyDescriptor,
        createdByUserId: rev.requestedByUserId,
        approvedByUserId: actor.userId,
        approvedForProduction: false,
      });
    } else if (rev.configDomain === "provider_config") {
      await this.dbHandle.db
        .update(paymentProviderConfigs)
        .set({
          ...(typeof after.isEnabled === "boolean" ? { isEnabled: after.isEnabled } : {}),
          ...(typeof after.isMaintenance === "boolean"
            ? { isMaintenance: after.isMaintenance }
            : {}),
          updatedByUserId: actor.userId,
          updatedAt: new Date(),
        })
        .where(eq(paymentProviderConfigs.providerKey, rev.targetKey));
    }

    const [updated] = await this.dbHandle.db
      .update(financialConfigRevisions)
      .set({
        status: "applied",
        approvedByUserId: actor.userId,
        decisionReason: input.decisionNote.trim().slice(0, 500),
        decidedAt: new Date(),
      })
      .where(eq(financialConfigRevisions.id, rev.id))
      .returning();

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.config_revision.approved",
      targetEntityType: "financial_config_revision",
      targetEntityId: rev.id,
      reason: input.decisionNote,
      after: { configDomain: rev.configDomain, targetKey: rev.targetKey, status: "applied" },
    });

    return updated!;
  }

  /**
   * Permission-controlled, spreadsheet-formula-injection-protected financial CSV export (audited!).
   */
  async exportTransactionsCsv(
    actor: ValidatedSessionContext,
    filters: { environment?: string; providerKey?: string; isSynthetic?: boolean },
  ): Promise<{ filename: string; csv: string; rowCount: number }> {
    const rows = await this.ledgerService.listRecentTransactions({
      ...filters,
      limit: 200,
    });

    const header = [
      "transaction_id",
      "created_at",
      "transaction_type",
      "environment",
      "is_synthetic",
      "provider_key",
      "fiat_currency",
      "fiat_valuation_minor",
      "supporter_recognition_delta_minor",
      "external_reference",
      "reason",
    ].join(",");

    const lines = rows.map((r) =>
      [
        r.id,
        r.createdAt.toISOString(),
        r.transactionType,
        r.environment,
        r.isSynthetic,
        r.providerKey ?? "",
        r.fiatCurrency,
        r.fiatValuationMinor,
        r.supporterRecognitionDeltaMinor,
        r.externalReference ?? "",
        r.reason,
      ]
        .map(escapeCsvCellSafe)
        .join(","),
    );

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "finance.report.exported_csv",
      targetEntityType: "financial_report",
      reason: "staff_financial_csv_export",
      after: { filters, rowCount: rows.length },
    });

    return {
      filename: `project-space-finance-export-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: [header, ...lines].join("\n"),
      rowCount: rows.length,
    };
  }

  /**
   * View 23 & 24: Financial Verification Diagnostics & Reconciliation Health
   * Exposes structured 14-layer verification attempts, multi-source provider disagreements,
   * duplicate allocation conflicts, unallocated receipts, deterministic security signals,
   * watch-only destination activation history, reconciliation runs, and dead-letter outbox state.
   */
  async getVerificationDiagnostics() {
    const [
      verificationAttempts,
      providerObservations,
      unallocatedReceipts,
      allocationConflicts,
      securitySignals,
      reconciliationRuns,
      deadLetterOutbox,
      destinationActivations,
    ] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(paymentVerificationRecords)
        .orderBy(desc(paymentVerificationRecords.createdAt))
        .limit(40),
      this.dbHandle.db
        .select()
        .from(paymentProviderObservations)
        .orderBy(desc(paymentProviderObservations.observedAt))
        .limit(40),
      this.dbHandle.db
        .select({
          allocation: cryptoTransactionAllocations,
          observation: cryptoBlockchainObservations,
        })
        .from(cryptoTransactionAllocations)
        .innerJoin(
          cryptoBlockchainObservations,
          eq(cryptoTransactionAllocations.observationId, cryptoBlockchainObservations.id),
        )
        .where(eq(cryptoTransactionAllocations.allocationStatus, "unallocated_receipt"))
        .orderBy(desc(cryptoTransactionAllocations.createdAt))
        .limit(30),
      this.dbHandle.db
        .select()
        .from(paymentExceptions)
        .orderBy(desc(paymentExceptions.createdAt))
        .limit(30),
      this.dbHandle.db
        .select()
        .from(paymentSecuritySignals)
        .orderBy(desc(paymentSecuritySignals.createdAt))
        .limit(30),
      this.dbHandle.db
        .select()
        .from(paymentReconciliationRuns)
        .orderBy(desc(paymentReconciliationRuns.startedAt))
        .limit(25),
      this.dbHandle.db
        .select()
        .from(outboxEvents)
        .where(
          and(
            eq(outboxEvents.eventType, "payment.rewards.deliver"),
            eq(outboxEvents.status, "failed"),
          ),
        )
        .orderBy(desc(outboxEvents.createdAt))
        .limit(25),
      this.dbHandle.db
        .select()
        .from(cryptoDestinationActivations)
        .orderBy(desc(cryptoDestinationActivations.createdAt))
        .limit(25),
    ]);

    const providerDisagreements = providerObservations.filter((o) => o.disagreementDetected);

    return {
      algorithmVersion: "p10-ver-engine-v2",
      forceSuccessOverridesEnabled: false,
      summary: {
        totalRecentVerificationAttempts: verificationAttempts.length,
        providerDisagreementsCount: providerDisagreements.length,
        unallocatedReceiptsCount: unallocatedReceipts.length,
        openExceptionsCount: allocationConflicts.filter((e) => e.status === "open").length,
        openSecuritySignalsCount: securitySignals.filter((s) => s.status === "open").length,
        deadLetterOutboxCount: deadLetterOutbox.length,
        recentReconciliationRunsCount: reconciliationRuns.length,
      },
      verificationAttempts,
      providerDisagreements,
      providerObservations,
      unallocatedReceipts,
      allocationConflicts,
      securitySignals,
      reconciliationRuns,
      deadLetterOutbox,
      destinationActivations,
    };
  }

  /**
   * Safe Diagnostics Action: Re-run authoritative 14-layer verification for an invoice.
   * Strictly NEVER force-succeeds or bypasses verification.
   */
  async safeRerunVerification(
    actor: ValidatedSessionContext,
    input: { invoiceId: string; reason: string },
  ) {
    const result = await this.orchestrator.rerunAuthoritativeVerification(
      input.invoiceId,
      actor.userId,
    );
    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "diagnostics.safe_reverify_executed",
      targetEntityType: "payment_invoice",
      targetEntityId: input.invoiceId,
      reason: input.reason,
      after: result as Record<string, unknown>,
    });
    return result;
  }

  /**
   * Safe Diagnostics Action: Trigger an audited post-settlement reconciliation check.
   */
  async runDiagnosticsReconciliation(actor: ValidatedSessionContext, input: { reason: string }) {
    const startedAt = new Date();
    const [runRow] = await this.dbHandle.db
      .insert(paymentReconciliationRuns)
      .values({
        runType: "manual_diagnostics_run",
        workerName: "FinanceAdminDiagnostics",
        environment: "local",
        status: "running",
        startedAt,
      })
      .returning({ id: paymentReconciliationRuns.id });

    const balanceRes = await this.dbHandle.db.execute(sql`
      SELECT p.transaction_id, p.asset_code
      FROM app.financial_ledger_postings p
      GROUP BY p.transaction_id, p.asset_code
      HAVING SUM(CASE WHEN p.direction = 'debit' THEN p.amount_units ELSE 0 END)
          <> SUM(CASE WHEN p.direction = 'credit' THEN p.amount_units ELSE 0 END)
      LIMIT 50
    `);

    const [txCountRow] = await this.dbHandle.db
      .select({ n: sql<number>`count(*)::int` })
      .from(financialLedgerTransactions);

    const orphaned = await this.dbHandle.db
      .select({ id: paymentInvoices.id })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.paymentStatus, "settled"),
          eq(paymentInvoices.rewardStatus, "not_ready"),
        ),
      )
      .limit(50);

    const disagreements = await this.dbHandle.db
      .select({ id: paymentProviderObservations.id })
      .from(paymentProviderObservations)
      .where(eq(paymentProviderObservations.disagreementDetected, true))
      .limit(50);

    const discrepancies: Array<Record<string, unknown>> = [];
    if (balanceRes.rows.length > 0) {
      discrepancies.push({ kind: "unbalanced_ledger_groups", count: balanceRes.rows.length });
    }
    if (orphaned.length > 0) {
      discrepancies.push({ kind: "orphaned_settled_rewards", count: orphaned.length });
    }
    if (disagreements.length > 0) {
      discrepancies.push({ kind: "provider_disagreements", count: disagreements.length });
    }

    const totalFound = balanceRes.rows.length + orphaned.length + disagreements.length;
    await this.dbHandle.db
      .update(paymentReconciliationRuns)
      .set({
        status: totalFound > 0 ? "completed_with_discrepancies" : "completed",
        checkpointCursor: startedAt.toISOString(),
        itemsScanned: txCountRow?.n ?? 0,
        discrepanciesFound: totalFound,
        discrepancySummaryJson: discrepancies,
        completedAt: new Date(),
      })
      .where(eq(paymentReconciliationRuns.id, runRow!.id));

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "diagnostics.reconciliation_run_executed",
      targetEntityType: "payment_reconciliation_run",
      targetEntityId: runRow!.id,
      reason: input.reason,
      after: { totalFound, discrepancies },
    });

    return {
      runId: runRow!.id,
      transactionsChecked: txCountRow?.n ?? 0,
      discrepanciesFound: totalFound,
      discrepancies,
    };
  }

  /**
   * Safe Diagnostics Action: Retry dead-letter reward outbox deliveries without force-crediting money.
   */
  async retryDeadLetterDeliveries(actor: ValidatedSessionContext, input: { reason: string }) {
    const now = new Date();
    const deadLetters = await this.dbHandle.db
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.eventType, "payment.rewards.deliver"),
          eq(outboxEvents.status, "failed"),
        ),
      )
      .limit(25);

    for (const evt of deadLetters) {
      await this.dbHandle.db
        .update(outboxEvents)
        .set({
          status: "pending",
          nextAttemptAt: now,
          lastError: null,
        })
        .where(eq(outboxEvents.id, evt.id));
    }

    await this.logFinanceAudit({
      actorUserId: actor.userId,
      actionType: "diagnostics.dead_letter_retry_requeued",
      targetEntityType: "outbox_events",
      reason: input.reason,
      after: { requeuedCount: deadLetters.length },
    });

    return { requeuedCount: deadLetters.length };
  }
}
