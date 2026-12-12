import { createHash, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  computeEffectiveAgePermissions,
  type AgeAssuranceStatus,
  type AgeBand,
  type AgeEligibility,
  financialAuditEvents,
  paymentAttempts,
  paymentDisputes,
  paymentExceptions,
  paymentInvoices,
  paymentPricingVersions,
  paymentProducts,
  paymentProviderConfigs,
  paymentProviderEvents,
  paymentRefunds,
  paymentSupportCases,
  supporterMilestoneConfigs,
  userAgeState,
  userEmails,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  enqueueOutboxEvent,
  eq,
  sql,
  type DbHandle,
} from "@retro-social/db/client";
import {
  assertInvoiceTransition,
  CRYPTO_PROVIDER_TO_ASSET,
  detectForbiddenPrivateKeyMaterial,
  formatAtomicToDecimal,
  formatUsdCents,
  type CryptoAsset,
  type InvoicePaymentStatus,
  type PaymentProductKey,
  type PaymentProviderKey,
} from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { CryptoPaymentAdapterService } from "./crypto/crypto-payment.adapter.js";
import { MembershipEntitlementAndSupporterService } from "./entitlements-supporters.service.js";
import { FinancialLedgerService } from "./financial-ledger.service.js";
import { redactFinancialPayload } from "./payment-security-redaction.js";
import {
  PaymentSecurityService,
  PaymentVerificationService,
  type PaymentVerificationEvidence,
} from "./payment-verification.service.js";
import type { FiatAdaptersBundle } from "./providers/fiat-providers.adapter.js";

function generateInvoicePublicRef(): string {
  // Cryptographically secure non-sequential reference (`INV-` + 16 uppercase hex chars)
  return `INV-${randomBytes(8).toString("hex").toUpperCase()}`;
}

/**
 * Payment Orchestrator, Server-Authoritative Invoice Engine, Adult-Only Eligibility Gate,
 * Webhook/Capture/Blockchain Settlement Coordinator, Refunds, Disputes & Payment Support.
 */
export class PaymentOrchestratorService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly ledgerService: FinancialLedgerService,
    private readonly verificationService: PaymentVerificationService,
    private readonly securityService: PaymentSecurityService,
    private readonly fiatAdapters: FiatAdaptersBundle,
    private readonly cryptoAdapter: CryptoPaymentAdapterService,
    private readonly entitlementsService: MembershipEntitlementAndSupporterService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly appEnv: string,
    private readonly publicOrigin: string,
  ) {}

  /**
   * Public catalog of active products, versioned pricing, provider availability, and milestones.
   * Never exposes internal secrets, thresholds, or unverified test data.
   */
  async getPublicCatalog() {
    const [products, pricings, providers, milestones] = await Promise.all([
      this.dbHandle.db.select().from(paymentProducts),
      this.dbHandle.db
        .select()
        .from(paymentPricingVersions)
        .where(eq(paymentPricingVersions.isActive, true)),
      this.dbHandle.db.select().from(paymentProviderConfigs),
      this.dbHandle.db
        .select()
        .from(supporterMilestoneConfigs)
        .where(eq(supporterMilestoneConfigs.isEnabled, true))
        .orderBy(asc(supporterMilestoneConfigs.sortOrder)),
    ]);

    const pricingByProd = new Map(pricings.map((p) => [p.productId, p]));
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";

    return {
      environment: this.appEnv,
      syntheticTestModeOnly: isLocalOrTest,
      livePaymentsEnabled: false,
      products: products.map((p) => {
        const pr = pricingByProd.get(p.id);
        return {
          productKey: p.productKey,
          version: p.version,
          displayName: p.displayName,
          description: p.description,
          productKind: p.productKind,
          isAvailable: p.isAvailable,
          termsVersion: p.termsVersion,
          approvedForProduction: p.approvedForProduction,
          entitlementBundle: p.entitlementBundleJson,
          pricing: pr
            ? {
                pricingVersionId: pr.id,
                version: pr.version,
                currency: pr.currency,
                unitAmountMinor: pr.unitAmountMinor,
                presetAmountsMinor: pr.presetAmountsMinorJson,
                customMinMinor: pr.customMinMinor,
                customMaxMinor: pr.customMaxMinor,
                eligibleProviders: pr.eligibleProvidersJson,
                approvedForProduction: pr.approvedForProduction,
              }
            : null,
        };
      }),
      providers: providers.map((prov) => ({
        providerKey: prov.providerKey,
        displayName: prov.displayName,
        providerType: prov.providerType,
        supportedProducts: prov.supportedProductsJson,
        supportedCurrencies: prov.supportedCurrenciesJson,
        supportedNetworks: prov.supportedNetworksJson,
        environment: prov.environment,
        isEnabled: prov.isEnabled && !prov.isMaintenance,
        isMaintenance: prov.isMaintenance,
        healthStatus: prov.healthStatus,
        configState: prov.configState,
        approvedForProduction: prov.approvedForProduction,
        supportsRefunds: prov.supportsRefunds,
      })),
      milestones: milestones.map((m) => ({
        slug: m.slug,
        name: m.name,
        thresholdUsdCents: m.thresholdUsdCents,
        achievementSlug: m.achievementSlug,
        artworkSlug: m.artworkSlug,
        allowsPublicArchiveRecognition: m.allowsPublicArchiveRecognition,
        rewardSummary: (m.rewardBundleJson as Record<string, unknown>).summary ?? "",
        approvedForProduction: m.approvedForProduction,
      })),
    };
  }

  /**
   * Separate conservative Payment Eligibility Policy (Section 30):
   * - Active account with verified primary email.
   * - Clean standing (not suspended or terminated).
   * - Verified adult eligibility (`allowAdultCapabilities = true`); FAILS CLOSED for minors (`16-17`)
   *   and unknown/unverified age states!
   */
  async assertPaymentEligible(userId: string): Promise<void> {
    const [[user], [email], [age], enforcement] = await Promise.all([
      this.dbHandle.db.select().from(users).where(eq(users.id, userId)).limit(1),
      this.dbHandle.db
        .select()
        .from(userEmails)
        .where(and(eq(userEmails.userId, userId), eq(userEmails.isPrimary, true)))
        .limit(1),
      this.dbHandle.db.select().from(userAgeState).where(eq(userAgeState.userId, userId)).limit(1),
      this.enforcementService.getEffectiveRestrictions(userId),
    ]);

    if (
      !user ||
      user.accountStatus !== "active" ||
      enforcement.derivedAccountStatus === "suspended" ||
      enforcement.derivedAccountStatus === "terminated" ||
      !enforcement.canAccessStandardPlatform
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "PAYMENT_ACCOUNT_INELIGIBLE",
        message: "Your account is not currently eligible to initiate payments.",
      });
    }
    if (!email?.verifiedAt) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "PAYMENT_EMAIL_UNVERIFIED",
        message: "A verified email address is required before initiating payments.",
      });
    }
    const ageComputed = age
      ? computeEffectiveAgePermissions(
          {
            dateOfBirth: age.dateOfBirth,
            ageEligibility: age.ageEligibility as AgeEligibility,
            ageBand: age.ageBand as AgeBand,
            ageAssuranceStatus: age.ageAssuranceStatus as AgeAssuranceStatus,
            ageAssuranceConfidence:
              age.ageAssuranceConfidence === null ? null : Number(age.ageAssuranceConfidence),
            verifiedAssuranceRecordId: age.verifiedAssuranceRecordId,
            manualAgeLock: age.manualAgeLock,
            ageRestrictions: age.ageRestrictions,
          },
          new Date(),
        )
      : null;
    if (
      !ageComputed ||
      ageComputed.evaluated.ageBand !== "adult" ||
      !ageComputed.effective.allowAdultCapabilities
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "PAYMENT_ADULT_ELIGIBILITY_REQUIRED",
        message:
          "Payment eligibility currently requires verified adult age status (18+). Accounts with minor or unverified age status cannot make purchases or contributions.",
      });
    }
  }

  /**
   * Creates a server-authoritative Payment Invoice and initiates either hosted fiat checkout
   * (Stripe / PayPal) or watch-only cryptocurrency invoice allocation (BTC / LTC / ETH / SOL).
   * Never trusts client-submitted prices, tiers, recipient addresses, or entitlements.
   */
  async createCheckoutInvoice(
    session: ValidatedSessionContext,
    input: {
      productKey: PaymentProductKey;
      providerKey: PaymentProviderKey;
      customAmountMinor?: number;
      idempotencyKey?: string;
    },
  ) {
    await this.assertPaymentEligible(session.userId);

    const idempotencyKey = (
      input.idempotencyKey?.trim() || `inv_${randomBytes(12).toString("hex")}`
    ).slice(0, 120);

    // Idempotent replay check for same user + idempotencyKey
    const [existingInv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.userId, session.userId),
          eq(paymentInvoices.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (existingInv) {
      return this.formatInvoiceDetailForOwner(existingInv, session.userId);
    }

    const [[product], [provider]] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(paymentProducts)
        .where(eq(paymentProducts.productKey, input.productKey))
        .limit(1),
      this.dbHandle.db
        .select()
        .from(paymentProviderConfigs)
        .where(eq(paymentProviderConfigs.providerKey, input.providerKey))
        .limit(1),
    ]);

    if (!product || !product.isAvailable) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PAYMENT_PRODUCT_UNAVAILABLE",
        message: "Selected product is not currently available.",
      });
    }
    if (!provider || !provider.isEnabled || provider.isMaintenance) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "PAYMENT_PROVIDER_UNAVAILABLE",
        message: "Selected payment method is currently disabled or in maintenance.",
      });
    }

    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (!isLocalOrTest && (!product.approvedForProduction || !provider.approvedForProduction)) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "PAYMENT_PRODUCTION_GATE_UNAPPROVED",
        message:
          "Live payment processing is disabled fail-closed until production product & provider gates are ratified.",
      });
    }

    const [pricing] = await this.dbHandle.db
      .select()
      .from(paymentPricingVersions)
      .where(
        and(
          eq(paymentPricingVersions.productId, product.id),
          eq(paymentPricingVersions.isActive, true),
        ),
      )
      .orderBy(desc(paymentPricingVersions.version))
      .limit(1);

    if (!pricing || !pricing.eligibleProvidersJson.includes(input.providerKey)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PAYMENT_METHOD_INELIGIBLE",
        message: "Selected payment method is not eligible for this product.",
      });
    }

    // Server-authoritative price derivation — NEVER trust client price for Pro!
    let expectedFiatMinor: number;
    if (input.productKey === "project_space_pro") {
      // Prevent accidental duplicate Pro purchase if user already owns active Pro
      const eff = await this.entitlementsService.getEffectiveEntitlements(session.userId);
      if (eff.hasProMembership && !eff.hasComplimentaryProOnly) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "PRO_ALREADY_OWNED",
          message: "Your account already holds an active Project Space Pro lifetime membership.",
        });
      }
      if (!pricing.unitAmountMinor || pricing.unitAmountMinor <= 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: "PRO_PRICING_MISCONFIGURED",
          message: "Authoritative Pro pricing is not configured.",
        });
      }
      expectedFiatMinor = pricing.unitAmountMinor;
    } else {
      const requested = Math.trunc(input.customAmountMinor ?? 0);
      const min = pricing.customMinMinor ?? 500;
      const max = pricing.customMaxMinor ?? 1_000_000;
      if (!Number.isSafeInteger(requested) || requested < min || requested > max) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "SUPPORT_AMOUNT_OUT_OF_RANGE",
          message: `Support contribution must be between ${formatUsdCents(min)} and ${formatUsdCents(max)}.`,
        });
      }
      expectedFiatMinor = requested;
    }

    // Separate Financial Security Engine pre-check
    const secEval = await this.securityService.evaluateInvoiceCreationRisk(
      session.userId,
      expectedFiatMinor,
      provider.highValueReviewMinor,
    );
    if (secEval.outcome === "require_additional_verification") {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "PAYMENT_VELOCITY_LIMIT",
        message: "Too many recent checkout attempts. Please wait before creating another invoice.",
      });
    }

    const publicRef = generateInvoicePublicRef();
    const ttlSeconds = provider.quoteTtlSeconds || 900;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const isCrypto = provider.providerType === "cryptocurrency";
    const confPolicy = provider.confirmationPolicyJson as Record<string, unknown>;
    const isHighValue = expectedFiatMinor >= provider.highValueReviewMinor;
    const requiredConfirmations = isCrypto
      ? Number(
          isHighValue
            ? (confPolicy.highValueRequiredConfirmations ??
                confPolicy.standardRequiredConfirmations ??
                2)
            : (confPolicy.standardRequiredConfirmations ?? 1),
        )
      : 1;

    const createdInvoice = await this.dbHandle.db.transaction(async (tx) => {
      const [inv] = await tx
        .insert(paymentInvoices)
        .values({
          publicRef,
          userId: session.userId,
          productKey: product.productKey,
          productVersion: product.version,
          pricingVersionId: pricing.id,
          expectedFiatMinor,
          fiatCurrency: pricing.currency,
          providerKey: provider.providerKey,
          paymentMethod: isCrypto ? "cryptocurrency" : provider.providerKey,
          cryptoAsset: isCrypto
            ? CRYPTO_PROVIDER_TO_ASSET[
                provider.providerKey as "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol"
              ]
            : null,
          paymentStatus: "created",
          verificationStatus: "pending",
          rewardStatus: "not_ready",
          termsVersion: pricing.termsVersion,
          environment: this.appEnv,
          isSynthetic: isLocalOrTest,
          idempotencyKey,
          requiredConfirmations,
          expiresAt,
          metadataJson: {
            securityPreCheckOutcome: secEval.outcome,
          },
        })
        .returning();

      if (isCrypto) {
        const asset =
          CRYPTO_PROVIDER_TO_ASSET[
            provider.providerKey as "crypto_btc" | "crypto_ltc" | "crypto_eth" | "crypto_sol"
          ];
        const alloc = await this.cryptoAdapter.allocateInvoiceAddress(
          {
            invoiceId: inv!.id,
            invoicePublicRef: publicRef,
            asset,
            fiatUsdCents: expectedFiatMinor,
            quoteTtlSeconds: ttlSeconds,
          },
          tx,
        );

        assertInvoiceTransition("created", "awaiting_payment");
        const [updated] = await tx
          .update(paymentInvoices)
          .set({
            paymentNetwork: alloc.network,
            quotedCryptoAtomic: alloc.quotedCryptoAtomic.toString(),
            exchangeRateSnapshotId: alloc.quoteSnapshot.id,
            quoteSource: alloc.quoteSnapshot.sourceName,
            receivingDestinationId: alloc.destinationId,
            receivingAddress: alloc.address,
            paymentReferenceToken: alloc.referenceKey,
            paymentUri: alloc.paymentUri,
            paymentStatus: "awaiting_payment",
            updatedAt: new Date(),
          })
          .where(eq(paymentInvoices.id, inv!.id))
          .returning();

        await tx.insert(paymentAttempts).values({
          invoiceId: inv!.id,
          providerKey: provider.providerKey,
          attemptNumber: 1,
          status: "initiated",
          idempotencyKey: `${idempotencyKey}:attempt:1`,
        });

        return updated!;
      }

      // Traditional hosted fiat checkout (Stripe or PayPal)
      const adapter =
        provider.providerKey === "stripe" ? this.fiatAdapters.stripe : this.fiatAdapters.paypal;
      const checkout = await adapter.createHostedCheckout({
        invoiceId: inv!.id,
        invoicePublicRef: publicRef,
        productKey: input.productKey,
        productDisplayName: product.displayName,
        amountMinor: expectedFiatMinor,
        currency: "USD",
        idempotencyKey: `${idempotencyKey}:attempt:1`,
        successReturnUrl: `${this.publicOrigin.replace(/\/$/, "")}/checkout/${encodeURIComponent(publicRef)}?returned=1`,
        cancelReturnUrl: `${this.publicOrigin.replace(/\/$/, "")}/checkout/${encodeURIComponent(publicRef)}?cancelled=1`,
      });

      assertInvoiceTransition("created", "awaiting_payment");
      const [updated] = await tx
        .update(paymentInvoices)
        .set({
          providerSessionId: checkout.providerSessionId,
          paymentStatus: "awaiting_payment",
          updatedAt: new Date(),
        })
        .where(eq(paymentInvoices.id, inv!.id))
        .returning();

      await tx.insert(paymentAttempts).values({
        invoiceId: inv!.id,
        providerKey: provider.providerKey,
        attemptNumber: 1,
        providerSessionId: checkout.providerSessionId,
        providerCheckoutUrl: checkout.providerCheckoutUrl,
        status: "redirected",
        idempotencyKey: `${idempotencyKey}:attempt:1`,
      });

      return updated!;
    });

    return this.formatInvoiceDetailForOwner(createdInvoice, session.userId);
  }

  /**
   * Owner-scoped invoice detail view (returns real machine-readable QR for crypto invoices).
   * Strictly verifies `invoice.userId === requesterUserId` (404 on mismatch to prevent enumeration).
   */
  async getInvoiceForOwner(publicRef: string, requesterUserId: string) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(
        and(eq(paymentInvoices.publicRef, publicRef), eq(paymentInvoices.userId, requesterUserId)),
      )
      .limit(1);

    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVOICE_NOT_FOUND",
        message: "Invoice not found.",
      });
    }

    return this.formatInvoiceDetailForOwner(inv, requesterUserId);
  }

  private async formatInvoiceDetailForOwner(
    inv: typeof paymentInvoices.$inferSelect,
    _ownerUserId: string,
  ) {
    const [attempts, cryptoObs] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(paymentAttempts)
        .where(eq(paymentAttempts.invoiceId, inv.id))
        .orderBy(desc(paymentAttempts.createdAt))
        .limit(5),
      inv.cryptoAsset ? this.cryptoAdapter.listInvoiceObservations(inv.id) : Promise.resolve([]),
    ]);

    const qr =
      inv.paymentUri && inv.cryptoAsset
        ? await this.cryptoAdapter.generatePaymentQr(inv.paymentUri)
        : null;

    // Authoritative server confirmation receipt for `@retro-social/themes` celebration contract
    const authoritativeReceipt =
      inv.paymentStatus === "settled" || inv.paymentStatus === "completed"
        ? {
            kind: "payment_settlement" as const,
            settlementState: "confirmed_settled" as const,
            invoicePublicRef: inv.publicRef,
            settledAt: (inv.settledAt ?? inv.updatedAt).toISOString(),
          }
        : null;

    return {
      id: inv.id,
      publicRef: inv.publicRef,
      productKey: inv.productKey,
      productVersion: inv.productVersion,
      expectedFiatMinor: inv.expectedFiatMinor,
      expectedFiatFormatted: formatUsdCents(inv.expectedFiatMinor),
      fiatCurrency: inv.fiatCurrency,
      providerKey: inv.providerKey,
      paymentMethod: inv.paymentMethod,
      paymentNetwork: inv.paymentNetwork,
      cryptoAsset: inv.cryptoAsset,
      quotedCryptoAtomic: inv.quotedCryptoAtomic,
      quotedCryptoDecimal:
        inv.cryptoAsset && inv.quotedCryptoAtomic
          ? formatAtomicToDecimal(inv.quotedCryptoAtomic, inv.cryptoAsset as CryptoAsset)
          : null,
      receivedCryptoAtomic: inv.receivedCryptoAtomic,
      receivedFiatMinor: inv.receivedFiatMinor,
      quoteSource: inv.quoteSource,
      receivingAddress: inv.receivingAddress,
      paymentReferenceToken: inv.paymentReferenceToken,
      paymentUri: inv.paymentUri,
      qrPngDataUrl: qr?.pngDataUrl ?? null,
      paymentStatus: inv.paymentStatus,
      verificationStatus: inv.verificationStatus,
      rewardStatus: inv.rewardStatus,
      requiredConfirmations: inv.requiredConfirmations,
      observedConfirmations: inv.observedConfirmations,
      termsVersion: inv.termsVersion,
      environment: inv.environment,
      isSynthetic: inv.isSynthetic,
      checkoutUrl: attempts[0]?.providerCheckoutUrl ?? null,
      providerSessionId: inv.providerSessionId,
      providerPaymentId: inv.providerPaymentId,
      expiresAt: inv.expiresAt.toISOString(),
      detectedAt: inv.detectedAt?.toISOString() ?? null,
      verifiedAt: inv.verifiedAt?.toISOString() ?? null,
      settledAt: inv.settledAt?.toISOString() ?? null,
      completedAt: inv.completedAt?.toISOString() ?? null,
      createdAt: inv.createdAt.toISOString(),
      authoritativeConfirmationReceipt: authoritativeReceipt,
      blockchainTransactions: cryptoObs.map((o) => ({
        txHash: o.observation.txHash,
        outputIndex: o.observation.outputIndex,
        amountAtomic: o.observation.amountAtomic,
        confirmations: o.observation.confirmations,
        commitmentLevel: o.observation.commitmentLevel,
        isReorged: o.observation.isReorged,
        executionSucceeded: o.observation.executionSucceeded,
        observedAt: o.observation.observedAt.toISOString(),
      })),
    };
  }

  /**
   * Handles signed Stripe or PayPal webhooks with strict signature verification, deduplication,
   * environment isolation, replay detection, deterministic verification, and transactional settlement.
   */
  async handleSignedFiatWebhook(params: {
    providerKey: "stripe" | "paypal";
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
  }) {
    const adapter =
      params.providerKey === "stripe" ? this.fiatAdapters.stripe : this.fiatAdapters.paypal;
    const parsed = adapter.verifyAndParseWebhook({
      rawBody: params.rawBody,
      headers: params.headers,
    });

    const payloadSha256 = createHash("sha256").update(params.rawBody, "utf8").digest("hex");

    // 1. Reject invalid or stale signatures immediately & emit financial security signal
    if (!parsed.signatureVerified) {
      await this.securityService.recordSignal({
        signalType: parsed.staleTimestamp ? "stale_webhook_replay" : "invalid_webhook_signature",
        severity: "high",
        outcome: "reject_evidence",
        reasonCodes: [
          parsed.staleTimestamp ? "WEBHOOK_TIMESTAMP_EXPIRED" : "WEBHOOK_SIGNATURE_INVALID",
        ],
        evidence: {
          providerKey: params.providerKey,
          providerEventId: parsed.providerEventId,
          eventType: parsed.eventType,
        },
      });
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "WEBHOOK_SIGNATURE_INVALID",
        message: "Webhook signature verification failed.",
      });
    }

    // 2. Reject environment contamination (test events in prod or prod events in local/test)
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (
      (!isLocalOrTest && parsed.isSyntheticEvent) ||
      (isLocalOrTest && parsed.providerEnvironment === "production")
    ) {
      await this.securityService.recordSignal({
        signalType: "webhook_environment_contamination",
        severity: "critical",
        outcome: "escalate_security",
        reasonCodes: ["ENVIRONMENT_MISMATCH"],
        evidence: {
          appEnv: this.appEnv,
          providerEnvironment: parsed.providerEnvironment,
          providerEventId: parsed.providerEventId,
        },
      });
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "WEBHOOK_ENVIRONMENT_MISMATCH",
        message: "Webhook environment does not match server environment.",
      });
    }

    // 3. Deduplicate provider events by `(providerKey, environment, providerEventId)`
    const [insertedEvent] = await this.dbHandle.db
      .insert(paymentProviderEvents)
      .values({
        providerKey: params.providerKey,
        environment: parsed.providerEnvironment,
        providerEventId: parsed.providerEventId || `evt_${payloadSha256.slice(0, 24)}`,
        eventType: parsed.eventType,
        signatureValid: true,
        payloadSha256,
        redactedSummaryJson: redactFinancialPayload({
          eventType: parsed.eventType,
          invoicePublicRef: parsed.invoicePublicRef,
          amountMinor: parsed.amountMinor,
          currency: parsed.currency,
          status: parsed.providerStatus,
        }) as Record<string, unknown>,
        processingStatus: "received",
      })
      .onConflictDoNothing()
      .returning();

    if (!insertedEvent) {
      await this.securityService.recordSignal({
        signalType: "duplicate_provider_webhook",
        severity: "low",
        outcome: "allow",
        reasonCodes: ["DUPLICATE_PROVIDER_EVENT_IDEMPOTENTLY_IGNORED"],
        evidence: { providerKey: params.providerKey, providerEventId: parsed.providerEventId },
      });
      return { duplicate: true, processed: false };
    }

    // Resolve invoice
    const invoice = parsed.invoicePublicRef
      ? (
          await this.dbHandle.db
            .select()
            .from(paymentInvoices)
            .where(eq(paymentInvoices.publicRef, parsed.invoicePublicRef))
            .limit(1)
        )[0]
      : parsed.invoiceId
        ? (
            await this.dbHandle.db
              .select()
              .from(paymentInvoices)
              .where(eq(paymentInvoices.id, parsed.invoiceId))
              .limit(1)
          )[0]
        : undefined;

    if (!invoice) {
      await this.dbHandle.db
        .update(paymentProviderEvents)
        .set({
          processingStatus: "failed",
          lastError: "INVOICE_NOT_FOUND",
          processedAt: new Date(),
        })
        .where(eq(paymentProviderEvents.id, insertedEvent.id));
      return { duplicate: false, processed: false, reason: "INVOICE_NOT_FOUND" };
    }

    await this.dbHandle.db
      .update(paymentProviderEvents)
      .set({ invoiceId: invoice.id, processingStatus: "processing" })
      .where(eq(paymentProviderEvents.id, insertedEvent.id));

    if (parsed.providerStatus === "disputed") {
      await this.recordProviderDispute({
        invoiceId: invoice.id,
        providerKey: params.providerKey,
        providerDisputeId: parsed.providerDisputeId ?? `disp_${insertedEvent.id.slice(0, 12)}`,
        amountMinor: parsed.amountMinor || invoice.expectedFiatMinor,
        reasonCode: parsed.eventType,
      });
      await this.dbHandle.db
        .update(paymentProviderEvents)
        .set({ processingStatus: "processed", processedAt: new Date() })
        .where(eq(paymentProviderEvents.id, insertedEvent.id));
      return { duplicate: false, processed: true, action: "dispute_recorded" };
    }

    const result = await this.verifyAndSettleInvoice(invoice.id, {
      kind: "fiat",
      providerKey: params.providerKey,
      providerEnvironment: parsed.providerEnvironment,
      providerEventId: parsed.providerEventId,
      providerPaymentId: parsed.providerPaymentId ?? `pay_${insertedEvent.id.slice(0, 12)}`,
      merchantAccountMatched: parsed.merchantAccountMatched,
      signatureVerified: true,
      currency: parsed.currency,
      amountMinor: parsed.amountMinor,
      feeMinor: parsed.feeMinor,
      providerStatus: parsed.providerStatus,
      isSyntheticEvent: parsed.isSyntheticEvent,
    });

    await this.dbHandle.db
      .update(paymentProviderEvents)
      .set({ processingStatus: "processed", processedAt: new Date() })
      .where(eq(paymentProviderEvents.id, insertedEvent.id));

    return { duplicate: false, processed: true, verification: result };
  }

  /**
   * Server-authorized PayPal order capture (never trusts browser return redirect alone).
   */
  async capturePayPalOrderForOwner(publicRef: string, userId: string, orderId: string) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.publicRef, publicRef),
          eq(paymentInvoices.userId, userId),
          eq(paymentInvoices.providerKey, "paypal"),
        ),
      )
      .limit(1);

    if (!inv || inv.providerSessionId !== orderId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PAYPAL_ORDER_NOT_FOUND",
        message: "PayPal order does not match this invoice.",
      });
    }

    const cap = await this.fiatAdapters.paypal.captureOrder({
      orderId,
      invoicePublicRef: inv.publicRef,
      expectedAmountMinor: inv.expectedFiatMinor,
      expectedCurrency: inv.fiatCurrency,
      idempotencyKey: `pp_cap:${inv.id}:${orderId}`,
    });

    const res = await this.verifyAndSettleInvoice(inv.id, {
      kind: "fiat",
      providerKey: "paypal",
      providerEnvironment: cap.providerEnvironment,
      providerEventId: `cap_${cap.captureId}`,
      providerPaymentId: cap.captureId,
      merchantAccountMatched: cap.merchantAccountMatched,
      signatureVerified: true,
      currency: cap.currency,
      amountMinor: cap.amountMinor,
      feeMinor: cap.feeMinor,
      providerStatus: cap.status,
      isSyntheticEvent: cap.isSynthetic,
    });

    return { capture: cap, verification: res };
  }

  /**
   * Ingests a blockchain transfer observation (BTC, LTC, ETH, or SOL), runs deterministic
   * verification over ALL allocated outputs for that invoice, updates confirmation progress,
   * and settles atomically once threshold finality is satisfied.
   */
  async processCryptoObservation(
    input: Parameters<CryptoPaymentAdapterService["ingestBlockchainObservation"]>[0],
  ) {
    const ingested = await this.cryptoAdapter.ingestBlockchainObservation(input);
    if (!ingested.invoiceId) {
      return { ...ingested, verification: null };
    }

    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, ingested.invoiceId))
      .limit(1);

    if (!inv || !inv.cryptoAsset) {
      return { ...ingested, verification: null };
    }

    const allAllocs = await this.cryptoAdapter.listInvoiceObservations(inv.id);
    const activeAllocs = allAllocs.filter((a) => a.allocationStatus === "allocated");
    const anyReorged = allAllocs.some((a) => a.observation.isReorged);

    if (anyReorged) {
      await this.handleChainReorgForInvoice(inv.id, ingested.observation.txHash);
      return { ...ingested, verification: { reorgHandled: true } };
    }

    const totalAtomic = activeAllocs.reduce((sum, a) => sum + BigInt(a.allocatedAtomic), 0n);
    const minConfirmations =
      activeAllocs.length > 0
        ? Math.min(...activeAllocs.map((a) => a.observation.confirmations))
        : 0;
    const allNative = activeAllocs.every((a) => a.observation.isNativeAsset);
    const allSucceeded = activeAllocs.every((a) => a.observation.executionSucceeded);

    const firstObservedAt =
      activeAllocs.length > 0
        ? new Date(Math.min(...activeAllocs.map((a) => a.observation.observedAt.getTime())))
        : new Date();
    const quoteExpiredBeforeFirstDetection =
      !inv.detectedAt && firstObservedAt.getTime() > inv.expiresAt.getTime();

    const firstObs = activeAllocs[0]?.observation ?? ingested.observation;
    const anyDoubleSpend = activeAllocs.some((a) => a.observation.doubleSpendConflict);
    const replacedBy =
      activeAllocs.find((a) => a.observation.replacedByTxHash)?.observation.replacedByTxHash ??
      null;
    const maxPrevConfs = activeAllocs.reduce(
      (max, a) => Math.max(max, a.observation.previousConfirmations ?? 0),
      0,
    );
    const worstTransferKind =
      activeAllocs.find((a) => a.observation.transferKind !== "native_direct")?.observation
        .transferKind ?? firstObs.transferKind;

    const verification = await this.verifyAndSettleInvoice(inv.id, {
      kind: "crypto",
      assetCode: inv.cryptoAsset as CryptoAsset,
      network: inv.paymentNetwork ?? input.network,
      environment: inv.environment,
      recipientAddress: inv.receivingAddress ?? input.recipientAddress,
      referenceKey: ingested.observation.referenceKey,
      totalAllocatedAtomic: totalAtomic,
      minConfirmationsAcrossOutputs: minConfirmations,
      previousConfirmations: maxPrevConfs,
      blockHeight: firstObs.blockHeight,
      blockHash: firstObs.blockHash,
      slotNumber: firstObs.slotNumber,
      chainId: firstObs.chainId,
      commitmentLevel:
        (firstObs.commitmentLevel as
          "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized") ?? undefined,
      transferKind:
        (worstTransferKind as
          "native_direct" | "internal_contract" | "token_transfer" | "fee_or_rent_only") ??
        "native_direct",
      allOutputsNative: allNative,
      allOutputsSucceeded: allSucceeded,
      anyOutputReorged: false,
      replacedByTxHash: replacedBy,
      doubleSpendConflict: anyDoubleSpend,
      quoteExpiredBeforeFirstDetection,
      txHashes: activeAllocs.map((a) => a.observation.txHash),
      isSyntheticObservation: ingested.observation.isSynthetic,
    });

    return { ...ingested, verification };
  }

  /**
   * Safe Authoritative Re-Verification for Financial Diagnostics:
   * Re-runs the full 14-layer deterministic verification engine against persisted observations
   * or provider events for an invoice. Strictly NEVER force-succeeds or bypasses verification.
   */
  async rerunAuthoritativeVerification(invoiceId: string, actorUserId: string) {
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

    if (inv.cryptoAsset) {
      const allAllocs = await this.cryptoAdapter.listInvoiceObservations(inv.id);
      const activeAllocs = allAllocs.filter((a) => a.allocationStatus === "allocated");
      const firstObs = activeAllocs[0]?.observation;
      const totalAtomic = activeAllocs.reduce((sum, a) => sum + BigInt(a.allocatedAtomic), 0n);
      const minConfirmations =
        activeAllocs.length > 0
          ? Math.min(...activeAllocs.map((a) => a.observation.confirmations))
          : 0;
      const anyReorged = activeAllocs.some((a) => a.observation.isReorged);
      const anyDoubleSpend = activeAllocs.some((a) => a.observation.doubleSpendConflict);
      const replacedBy =
        activeAllocs.find((a) => a.observation.replacedByTxHash)?.observation.replacedByTxHash ??
        null;

      return this.verifyAndSettleInvoice(
        inv.id,
        {
          kind: "crypto",
          assetCode: inv.cryptoAsset as CryptoAsset,
          network: inv.paymentNetwork ?? "",
          environment: inv.environment,
          recipientAddress: inv.receivingAddress ?? "",
          referenceKey: firstObs?.referenceKey ?? inv.paymentReferenceToken,
          totalAllocatedAtomic: totalAtomic,
          minConfirmationsAcrossOutputs: minConfirmations,
          previousConfirmations: firstObs?.previousConfirmations ?? 0,
          blockHeight: firstObs?.blockHeight ?? null,
          blockHash: firstObs?.blockHash ?? null,
          slotNumber: firstObs?.slotNumber ?? null,
          chainId: firstObs?.chainId ?? null,
          commitmentLevel:
            (firstObs?.commitmentLevel as
              "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized") ?? "unconfirmed",
          transferKind:
            (firstObs?.transferKind as
              "native_direct" | "internal_contract" | "token_transfer" | "fee_or_rent_only") ??
            "native_direct",
          allOutputsNative: activeAllocs.every((a) => a.observation.isNativeAsset),
          allOutputsSucceeded: activeAllocs.every((a) => a.observation.executionSucceeded),
          anyOutputReorged: anyReorged,
          replacedByTxHash: replacedBy,
          doubleSpendConflict: anyDoubleSpend,
          quoteExpiredBeforeFirstDetection: false,
          txHashes: activeAllocs.map((a) => a.observation.txHash),
          isSyntheticObservation: firstObs?.isSynthetic ?? inv.isSynthetic,
        },
        { type: "staff_manual_reconciliation", userId: actorUserId },
      );
    }

    // Fiat invoice: re-evaluate against latest verified persisted provider event (never synthetic force-credit)
    const [latestEvt] = await this.dbHandle.db
      .select()
      .from(paymentProviderEvents)
      .where(eq(paymentProviderEvents.invoiceId, inv.id))
      .orderBy(desc(paymentProviderEvents.receivedAt))
      .limit(1);

    if (!latestEvt) {
      return {
        alreadySettled: false,
        invoiceStatus: inv.paymentStatus,
        verificationOutcome: "pending",
        reasonCodes: ["NO_PERSISTED_PROVIDER_EVENT_FOR_REVERIFY"],
      };
    }

    const payload = latestEvt.redactedSummaryJson as Record<string, unknown>;
    return this.verifyAndSettleInvoice(
      inv.id,
      {
        kind: "fiat",
        providerKey: inv.providerKey as "stripe" | "paypal",
        providerEnvironment: latestEvt.environment,
        providerEventId: latestEvt.providerEventId,
        providerPaymentId: String(payload.providerPaymentId ?? latestEvt.providerEventId),
        merchantAccountMatched: true,
        signatureVerified: latestEvt.signatureValid,
        currency: String(payload.currency ?? inv.fiatCurrency),
        amountMinor: Number(payload.amountMinor ?? 0),
        providerStatus:
          (payload.status as
            "succeeded" | "captured" | "pending" | "failed" | "refunded" | "disputed") ?? "pending",
        isSyntheticEvent: inv.isSynthetic,
      },
      { type: "staff_manual_reconciliation", userId: actorUserId },
    );
  }

  /**
   * Core Concurrency-Safe Verification & Settlement Transaction:
   * - Locks invoice row (`SELECT ... FOR UPDATE`).
   * - Executes deterministic `PaymentVerificationService.evaluateEvidence()`.
   * - Appends immutable `payment_verification_records`.
   * - Books balanced double-entry `financial_ledger_transactions` + `financial_ledger_postings`.
   * - Enqueues durable outbox event `payment.settled.deliver_rewards` AND delivers rewards cleanly
   *   so financial settlement is never lost even if a downstream worker fails!
   */
  async verifyAndSettleInvoice(
    invoiceId: string,
    evidence: PaymentVerificationEvidence,
    actor?: { type: "verification_engine" | "staff_manual_reconciliation"; userId?: string | null },
  ) {
    const txOutcome = await this.dbHandle.db.transaction(async (tx) => {
      // Concurrency lock on invoice row prevents race double-verification / double-credit!
      await tx.execute(
        sql`SELECT id FROM app.payment_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`,
      );

      const [inv] = await tx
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

      // Already settled/completed/refunded/reversed -> idempotent no-op!
      if (
        inv.paymentStatus === "settled" ||
        inv.paymentStatus === "completed" ||
        inv.paymentStatus === "refunded" ||
        inv.paymentStatus === "reversed"
      ) {
        return {
          alreadySettled: true,
          invoiceStatus: inv.paymentStatus as InvoicePaymentStatus,
          verificationOutcome: inv.verificationStatus,
          userId: inv.userId,
          shouldDeliverRewards: false,
        };
      }

      const [provider] = await tx
        .select()
        .from(paymentProviderConfigs)
        .where(eq(paymentProviderConfigs.providerKey, inv.providerKey))
        .limit(1);

      const decision = this.verificationService.evaluateEvidence(inv, evidence, {
        expectedAppEnv: this.appEnv,
        requiredConfirmations: inv.requiredConfirmations,
        highValueReviewThresholdMinor: provider?.highValueReviewMinor ?? 100_000,
      });

      const providerTxRef =
        evidence.kind === "fiat" ? evidence.providerPaymentId : (evidence.txHashes[0] ?? null);

      await this.verificationService.recordVerificationVerdict(
        {
          invoiceId: inv.id,
          userId: inv.userId,
          environment: inv.environment,
          decision,
          evidenceSnapshot: {
            kind: evidence.kind,
            providerTxRef,
            ...(evidence.kind === "fiat"
              ? {
                  providerKey: evidence.providerKey,
                  amountMinor: evidence.amountMinor,
                  currency: evidence.currency,
                  status: evidence.providerStatus,
                }
              : {
                  assetCode: evidence.assetCode,
                  network: evidence.network,
                  totalAllocatedAtomic: evidence.totalAllocatedAtomic.toString(),
                  minConfirmations: evidence.minConfirmationsAcrossOutputs,
                  txHashes: evidence.txHashes,
                }),
          },
          providerTxRef,
          actorType: actor?.type ?? "verification_engine",
          actorUserId: actor?.userId ?? null,
        },
        tx,
      );

      const now = new Date();

      if (!decision.verified) {
        // Update progress state cleanly for unconfirmed / underpaid / held / failed
        let nextStatus: InvoicePaymentStatus = inv.paymentStatus as InvoicePaymentStatus;
        if (decision.outcome === "rejected_unconfirmed" && evidence.kind === "crypto") {
          nextStatus =
            evidence.minConfirmationsAcrossOutputs >= 1
              ? "awaiting_confirmations"
              : "payment_detected";
          await tx
            .update(paymentInvoices)
            .set({
              paymentStatus: nextStatus,
              verificationStatus: decision.outcome,
              receivedCryptoAtomic: evidence.totalAllocatedAtomic.toString(),
              observedConfirmations: evidence.minConfirmationsAcrossOutputs,
              detectedAt: inv.detectedAt ?? now,
              updatedAt: now,
            })
            .where(eq(paymentInvoices.id, inv.id));

          await this.entitlementsService.emitFinancialNotification(
            {
              recipientUserId: inv.userId,
              eventType:
                evidence.minConfirmationsAcrossOutputs >= 1
                  ? "payment_awaiting_verification"
                  : "payment_detected",
              targetType: "payment_invoice",
              targetId: inv.id,
              groupKey: `pay_progress:${inv.id}:${nextStatus}`,
              safeSummary:
                evidence.minConfirmationsAcrossOutputs >= 1
                  ? `First confirmation observed for invoice ${inv.publicRef} (${evidence.minConfirmationsAcrossOutputs}/${inv.requiredConfirmations}).`
                  : `Payment detected on network for invoice ${inv.publicRef}; awaiting confirmations.`,
            },
            tx,
          );
        } else if (decision.outcome === "rejected_underpaid") {
          nextStatus = "underpaid";
          await tx
            .update(paymentInvoices)
            .set({
              paymentStatus: "underpaid",
              verificationStatus: decision.outcome,
              receivedFiatMinor: decision.verifiedFiatMinor,
              receivedCryptoAtomic:
                decision.verifiedCryptoAtomic?.toString() ?? inv.receivedCryptoAtomic,
              detectedAt: inv.detectedAt ?? now,
              updatedAt: now,
            })
            .where(eq(paymentInvoices.id, inv.id));

          await tx.insert(paymentExceptions).values({
            invoiceId: inv.id,
            userId: inv.userId,
            exceptionType: "underpayment",
            severity: "medium",
            status: "open",
            summary: `Invoice ${inv.publicRef} received less than the required amount.`,
            detailsJson: { reasonCodes: decision.reasonCodes },
          });

          await this.entitlementsService.emitFinancialNotification(
            {
              recipientUserId: inv.userId,
              eventType: "payment_issue",
              targetType: "payment_invoice",
              targetId: inv.id,
              groupKey: `pay_issue:${inv.id}:underpaid`,
              safeSummary: `Invoice ${inv.publicRef} received an underpayment. Visit Payment Help to resolve.`,
            },
            tx,
          );
        } else if (decision.outcome === "held_for_review") {
          nextStatus = "manual_review_required";
          await tx
            .update(paymentInvoices)
            .set({
              paymentStatus: "manual_review_required",
              verificationStatus: decision.outcome,
              receivedCryptoAtomic:
                decision.verifiedCryptoAtomic?.toString() ?? inv.receivedCryptoAtomic,
              updatedAt: now,
            })
            .where(eq(paymentInvoices.id, inv.id));

          await tx.insert(paymentExceptions).values({
            invoiceId: inv.id,
            userId: inv.userId,
            exceptionType: decision.reasonCodes.includes("LATE_PAYMENT_AFTER_QUOTE_EXPIRY")
              ? "late_payment"
              : "reconciliation_mismatch",
            severity: "high",
            status: "open",
            summary: `Invoice ${inv.publicRef} requires manual financial review (${decision.reasonCodes.join(", ")}).`,
            detailsJson: { reasonCodes: decision.reasonCodes },
          });
        } else {
          nextStatus = "failed";
          await tx
            .update(paymentInvoices)
            .set({
              paymentStatus: "failed",
              verificationStatus: decision.outcome,
              updatedAt: now,
            })
            .where(eq(paymentInvoices.id, inv.id));
        }

        return {
          alreadySettled: false,
          invoiceStatus: nextStatus,
          verificationOutcome: decision.outcome,
          userId: inv.userId,
          shouldDeliverRewards: false,
        };
      }

      // ===== VERIFIED! Record Balanced Double-Entry Ledger Settlement Atomically =====
      const revenueAccount =
        inv.productKey === "project_space_pro"
          ? "revenue:pro_membership:USD"
          : "revenue:voluntary_support:USD";
      const txType =
        inv.productKey === "project_space_pro"
          ? "pro_purchase_settlement"
          : "support_contribution_settlement";

      const postings =
        evidence.kind === "fiat"
          ? [
              {
                accountCode:
                  evidence.providerKey === "stripe"
                    ? "asset:stripe_receivable:USD"
                    : "asset:paypal_receivable:USD",
                direction: "debit" as const,
                assetCode: "USD" as const,
                amountUnits: decision.verifiedFiatMinor,
              },
              {
                accountCode: revenueAccount,
                direction: "credit" as const,
                assetCode: "USD" as const,
                amountUnits: decision.verifiedFiatMinor,
              },
            ]
          : [
              {
                accountCode: "asset:crypto_valuation:USD",
                direction: "debit" as const,
                assetCode: "USD" as const,
                amountUnits: decision.verifiedFiatMinor,
              },
              {
                accountCode: revenueAccount,
                direction: "credit" as const,
                assetCode: "USD" as const,
                amountUnits: decision.verifiedFiatMinor,
              },
              {
                accountCode: `asset:crypto_watch:${evidence.assetCode}`,
                direction: "debit" as const,
                assetCode: evidence.assetCode,
                amountUnits: decision.verifiedCryptoAtomic!,
              },
              {
                accountCode: `revenue:crypto_receipts:${evidence.assetCode}`,
                direction: "credit" as const,
                assetCode: evidence.assetCode,
                amountUnits: decision.verifiedCryptoAtomic!,
              },
            ];

      // Gross verified amount counts toward supporter recognition (provider fees NEVER penalize supporter!)
      await this.ledgerService.recordTransaction(
        {
          idempotencyKey: `settle:${inv.id}`,
          transactionType: txType,
          invoiceId: inv.id,
          userId: inv.userId,
          environment: inv.environment,
          isSynthetic: inv.isSynthetic,
          providerKey: inv.providerKey,
          externalReference: providerTxRef,
          fiatValuationMinor: decision.verifiedFiatMinor,
          supporterRecognitionDeltaMinor: decision.verifiedFiatMinor,
          reason: `Verified settlement for invoice ${inv.publicRef}`,
          metadata: {
            productKey: inv.productKey,
            overpaid: decision.overpaid,
            providerTxRef,
          },
          postings,
        },
        tx,
      );

      // Record provider processing fees as a separate accounting entry with $0 supporter penalty
      if (evidence.kind === "fiat" && evidence.feeMinor && evidence.feeMinor > 0) {
        const receivableAcct =
          evidence.providerKey === "stripe"
            ? "asset:stripe_receivable:USD"
            : "asset:paypal_receivable:USD";
        await this.ledgerService.recordTransaction(
          {
            idempotencyKey: `fee:${inv.id}`,
            transactionType: "provider_fee_recording",
            invoiceId: inv.id,
            userId: inv.userId,
            environment: inv.environment,
            isSynthetic: inv.isSynthetic,
            providerKey: inv.providerKey,
            externalReference: providerTxRef ? `${providerTxRef}:fee` : null,
            fiatValuationMinor: evidence.feeMinor,
            supporterRecognitionDeltaMinor: 0, // Provider fees never reduce supporter milestone credit!
            reason: `Provider processing fee for ${inv.publicRef}`,
            postings: [
              {
                accountCode: "expense:provider_fees:USD",
                direction: "debit",
                assetCode: "USD",
                amountUnits: evidence.feeMinor,
              },
              {
                accountCode: receivableAcct,
                direction: "credit",
                assetCode: "USD",
                amountUnits: evidence.feeMinor,
              },
            ],
          },
          tx,
        );
      }

      if (decision.overpaid) {
        await tx.insert(paymentExceptions).values({
          invoiceId: inv.id,
          userId: inv.userId,
          exceptionType: "overpayment",
          severity: "low",
          status: "open",
          summary: `Invoice ${inv.publicRef} was overpaid; settled cleanly and flagged for optional reconciliation.`,
          detailsJson: {
            expectedFiatMinor: inv.expectedFiatMinor,
            verifiedFiatMinor: decision.verifiedFiatMinor,
          },
        });
      }

      await tx
        .update(paymentInvoices)
        .set({
          paymentStatus: "settled",
          verificationStatus: decision.outcome,
          rewardStatus: "pending",
          receivedFiatMinor: decision.verifiedFiatMinor,
          receivedCryptoAtomic:
            decision.verifiedCryptoAtomic?.toString() ?? inv.receivedCryptoAtomic,
          observedConfirmations:
            evidence.kind === "crypto"
              ? evidence.minConfirmationsAcrossOutputs
              : inv.requiredConfirmations,
          providerPaymentId: providerTxRef ?? inv.providerPaymentId,
          detectedAt: inv.detectedAt ?? now,
          verifiedAt: now,
          settledAt: now,
          updatedAt: now,
        })
        .where(eq(paymentInvoices.id, inv.id));

      // Durable transactional outbox ensures reward delivery recovers even if worker crashes!
      await enqueueOutboxEvent(tx, {
        eventType: "payment.rewards.deliver",
        payload: {
          invoiceId: inv.id,
          userId: inv.userId,
          productKey: inv.productKey,
          publicRef: inv.publicRef,
        },
        idempotencyKey: `pay_reward:${inv.id}`,
      });

      await this.entitlementsService.emitFinancialNotification(
        {
          recipientUserId: inv.userId,
          eventType: "payment_verified",
          targetType: "payment_invoice",
          targetId: inv.id,
          groupKey: `pay_verified:${inv.id}`,
          safeSummary: `Payment verified for invoice ${inv.publicRef}. Your entitlements are being activated.`,
        },
        tx,
      );

      return {
        alreadySettled: false,
        invoiceStatus: "settled" as InvoicePaymentStatus,
        verificationOutcome: decision.outcome,
        userId: inv.userId,
        shouldDeliverRewards: true,
      };
    });

    // Independent, recoverable entitlement & reward delivery (failure never rolls back financial settlement!)
    if (txOutcome.shouldDeliverRewards) {
      await this.deliverRewardsForSettledInvoice(invoiceId);
    }

    return txOutcome;
  }

  /**
   * Independent idempotent reward delivery worker/executor for a settled invoice.
   * Distinguishes financially verified settlement from downstream reward delivery failures.
   */
  async deliverRewardsForSettledInvoice(invoiceId: string): Promise<{
    delivered: boolean;
    rewardStatus: string;
  }> {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, invoiceId))
      .limit(1);

    if (!inv || (inv.paymentStatus !== "settled" && inv.paymentStatus !== "completed")) {
      return { delivered: false, rewardStatus: inv?.rewardStatus ?? "not_ready" };
    }

    try {
      await this.dbHandle.db
        .update(paymentInvoices)
        .set({ rewardStatus: "processing", updatedAt: new Date() })
        .where(eq(paymentInvoices.id, inv.id));

      if (inv.productKey === "project_space_pro") {
        await this.entitlementsService.grantProMembership({
          userId: inv.userId,
          sourceType: "verified_invoice",
          sourceId: inv.id,
          productVersion: inv.productVersion,
          isComplimentary: false,
        });
        await this.entitlementsService.emitFinancialNotification({
          recipientUserId: inv.userId,
          eventType: "pro_membership_activated",
          targetType: "payment_invoice",
          targetId: inv.id,
          groupKey: `pro_active:${inv.id}`,
          safeSummary:
            "Your Project Space Pro one-time membership is now active across Profile Studio and portfolios.",
        });
      }

      await this.entitlementsService.reconcileUserSupporterMilestones(inv.userId);
      await this.entitlementsService.rebuildSupporterLeaderboardSnapshot();

      const now = new Date();
      await this.dbHandle.db
        .update(paymentInvoices)
        .set({
          paymentStatus: "completed",
          rewardStatus: "delivered",
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentInvoices.id, inv.id));

      return { delivered: true, rewardStatus: "delivered" };
    } catch {
      await this.dbHandle.db
        .update(paymentInvoices)
        .set({
          rewardStatus: "partial_failure",
          updatedAt: new Date(),
        })
        .where(eq(paymentInvoices.id, inv.id));
      return { delivered: false, rewardStatus: "partial_failure" };
    }
  }

  /**
   * Handles chain reorganization for a previously observed/settled crypto invoice:
   * posts compensating ledger reversal if already settled, revokes grants, and opens exception.
   */
  private async handleChainReorgForInvoice(invoiceId: string, txHash: string) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, invoiceId))
      .limit(1);
    if (!inv) return;

    await this.dbHandle.db.transaction(async (tx) => {
      await tx.insert(paymentExceptions).values({
        invoiceId: inv.id,
        userId: inv.userId,
        exceptionType: "chain_reorg",
        severity: "critical",
        status: "open",
        summary: `Chain reorganization affected transaction ${txHash} on invoice ${inv.publicRef}.`,
        detailsJson: { txHash, previousStatus: inv.paymentStatus },
      });

      if (inv.paymentStatus === "settled" || inv.paymentStatus === "completed") {
        await this.ledgerService.recordTransaction(
          {
            idempotencyKey: `reorg_rev:${inv.id}:${txHash}`,
            transactionType: "reorg_reversal",
            invoiceId: inv.id,
            userId: inv.userId,
            environment: inv.environment,
            isSynthetic: inv.isSynthetic,
            providerKey: inv.providerKey,
            externalReference: `${txHash}:reorg`,
            fiatValuationMinor: -inv.receivedFiatMinor,
            supporterRecognitionDeltaMinor: -inv.receivedFiatMinor,
            reason: `Chain reorganization reversal for ${inv.publicRef}`,
            postings: [
              {
                accountCode:
                  inv.productKey === "project_space_pro"
                    ? "revenue:pro_membership:USD"
                    : "revenue:voluntary_support:USD",
                direction: "debit",
                assetCode: "USD",
                amountUnits: inv.receivedFiatMinor || inv.expectedFiatMinor,
              },
              {
                accountCode: "asset:crypto_valuation:USD",
                direction: "credit",
                assetCode: "USD",
                amountUnits: inv.receivedFiatMinor || inv.expectedFiatMinor,
              },
            ],
          },
          tx,
        );

        await this.entitlementsService.revokeGrantsForInvoice(
          {
            userId: inv.userId,
            invoiceId: inv.id,
            reason: "chain_reorg_reversal",
          },
          tx,
        );
      }

      await tx
        .update(paymentInvoices)
        .set({
          paymentStatus: "manual_review_required",
          verificationStatus: "held_for_review",
          rewardStatus: "revoked",
          updatedAt: new Date(),
        })
        .where(eq(paymentInvoices.id, inv.id));
    });

    await this.entitlementsService.rebuildSupporterLeaderboardSnapshot();
  }

  /**
   * Records a provider dispute / chargeback, holds/reverses rewards per financial policy,
   * and recalculates supporter milestones.
   */
  async recordProviderDispute(params: {
    invoiceId: string;
    providerKey: "stripe" | "paypal";
    providerDisputeId: string;
    amountMinor: number;
    reasonCode: string;
  }) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, params.invoiceId))
      .limit(1);
    if (!inv) return null;

    const dispute = await this.dbHandle.db.transaction(async (tx) => {
      const ledgerRes = await this.ledgerService.recordTransaction(
        {
          idempotencyKey: `dispute_open:${params.providerKey}:${params.providerDisputeId}`,
          transactionType: "chargeback_dispute_loss",
          invoiceId: inv.id,
          userId: inv.userId,
          environment: inv.environment,
          isSynthetic: inv.isSynthetic,
          providerKey: params.providerKey,
          externalReference: params.providerDisputeId,
          fiatValuationMinor: -params.amountMinor,
          supporterRecognitionDeltaMinor: -params.amountMinor,
          reason: `Dispute opened (${params.reasonCode})`,
          postings: [
            {
              accountCode: "contra:disputes_chargebacks:USD",
              direction: "debit",
              assetCode: "USD",
              amountUnits: params.amountMinor,
            },
            {
              accountCode:
                params.providerKey === "stripe"
                  ? "asset:stripe_receivable:USD"
                  : "asset:paypal_receivable:USD",
              direction: "credit",
              assetCode: "USD",
              amountUnits: params.amountMinor,
            },
          ],
        },
        tx,
      );

      const [row] = await tx
        .insert(paymentDisputes)
        .values({
          invoiceId: inv.id,
          userId: inv.userId,
          providerKey: params.providerKey,
          providerDisputeId: params.providerDisputeId,
          amountMinor: params.amountMinor,
          currency: inv.fiatCurrency,
          reasonCode: params.reasonCode.slice(0, 120),
          status: "opened",
          ledgerTransactionId: ledgerRes.transactionId,
        })
        .onConflictDoNothing()
        .returning();

      await tx
        .update(paymentInvoices)
        .set({
          paymentStatus: "disputed",
          rewardStatus: "revoked",
          updatedAt: new Date(),
        })
        .where(eq(paymentInvoices.id, inv.id));

      await this.entitlementsService.revokeGrantsForInvoice(
        {
          userId: inv.userId,
          invoiceId: inv.id,
          reason: `dispute_opened:${params.providerDisputeId}`,
        },
        tx,
      );

      await this.entitlementsService.emitFinancialNotification(
        {
          recipientUserId: inv.userId,
          eventType: "payment_dispute_update",
          targetType: "payment_invoice",
          targetId: inv.id,
          groupKey: `dispute:${params.providerDisputeId}`,
          safeSummary: `A payment dispute was recorded for invoice ${inv.publicRef}. Related rewards have been paused pending resolution.`,
        },
        tx,
      );

      return row ?? null;
    });

    await this.entitlementsService.rebuildSupporterLeaderboardSnapshot();
    return dispute;
  }

  /**
   * Member Billing & Supporter Account Overview (strictly owner-scoped, no-store).
   */
  async getMemberBillingSummary(userId: string) {
    const [entitlements, recognition, invoices, refunds, supportCases, discordLink, milestones] =
      await Promise.all([
        this.entitlementsService.getEffectiveEntitlements(userId),
        this.entitlementsService.getUserRecognitionProfile(userId),
        this.dbHandle.db
          .select()
          .from(paymentInvoices)
          .where(eq(paymentInvoices.userId, userId))
          .orderBy(desc(paymentInvoices.createdAt))
          .limit(50),
        this.dbHandle.db
          .select()
          .from(paymentRefunds)
          .where(eq(paymentRefunds.userId, userId))
          .orderBy(desc(paymentRefunds.createdAt))
          .limit(20),
        this.dbHandle.db
          .select()
          .from(paymentSupportCases)
          .where(eq(paymentSupportCases.userId, userId))
          .orderBy(desc(paymentSupportCases.createdAt))
          .limit(20),
        this.entitlementsService.getDiscordLinkStatus(userId),
        this.dbHandle.db
          .select()
          .from(supporterMilestoneConfigs)
          .where(eq(supporterMilestoneConfigs.isEnabled, true))
          .orderBy(asc(supporterMilestoneConfigs.sortOrder)),
      ]);

    const activeStatuses = new Set([
      "created",
      "awaiting_payment",
      "payment_detected",
      "awaiting_confirmations",
      "verification_in_progress",
      "underpaid",
      "manual_review_required",
    ]);

    return {
      membership: {
        hasPro: entitlements.hasProMembership,
        proActivatedAt: entitlements.proActivatedAt,
        hasComplimentaryProOnly: entitlements.hasComplimentaryProOnly,
        quotas: entitlements.quotas,
        unlockedAssetCollectionSlugs: entitlements.unlockedAssetCollectionSlugs,
      },
      supporter: {
        verifiedLifetimeSupportCents: recognition.verifiedLifetimeSupportCents,
        verifiedProPurchaseCents: recognition.verifiedProPurchaseCents,
        verifiedVoluntarySupportCents: recognition.verifiedVoluntarySupportCents,
        highestMilestoneSlug: recognition.highestMilestoneSlug,
        privacy: {
          publicRecognitionOptIn: recognition.publicRecognitionOptIn,
          hideContributionAmount: recognition.hideContributionAmount,
          anonymousRecognitionMode: recognition.anonymousRecognitionMode,
          hideMilestoneBadges: recognition.hideMilestoneBadges,
        },
        milestones: milestones.map((m) => ({
          slug: m.slug,
          name: m.name,
          thresholdUsdCents: m.thresholdUsdCents,
          unlocked: recognition.verifiedLifetimeSupportCents >= m.thresholdUsdCents,
          rewardSummary: (m.rewardBundleJson as Record<string, unknown>).summary ?? "",
          artworkSlug: m.artworkSlug,
        })),
      },
      activeInvoices: invoices.filter((i) => activeStatuses.has(i.paymentStatus)),
      invoiceHistory: invoices,
      refunds,
      supportCases,
      discordLink,
    };
  }

  /**
   * User Payment Support Case submission (rejects private keys, seed phrases, and card PANs).
   */
  async createPaymentSupportCase(
    userId: string,
    input: {
      invoicePublicRef: string;
      paymentMethod: string;
      cryptoNetwork?: string;
      submittedTxHash?: string;
      submittedProviderRef?: string;
      description: string;
    },
  ) {
    const keyViolation = detectForbiddenPrivateKeyMaterial(input.description, {
      allowTxHash64Hex: true,
    });
    if (keyViolation) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SENSITIVE_SECRET_REJECTED",
        message:
          "Never submit private keys, seed phrases, or card numbers in payment support cases.",
      });
    }

    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.publicRef, input.invoicePublicRef.trim().toUpperCase()),
          eq(paymentInvoices.userId, userId),
        ),
      )
      .limit(1);

    const [created] = await this.dbHandle.db
      .insert(paymentSupportCases)
      .values({
        userId,
        invoiceId: inv?.id ?? null,
        invoicePublicRef: input.invoicePublicRef.trim().toUpperCase().slice(0, 32),
        paymentMethod: input.paymentMethod.trim().slice(0, 40),
        cryptoNetwork: input.cryptoNetwork?.trim().slice(0, 40) ?? null,
        submittedTxHash: input.submittedTxHash?.trim().slice(0, 128) ?? null,
        submittedProviderRef: input.submittedProviderRef?.trim().slice(0, 128) ?? null,
        description: input.description.trim().slice(0, 4000),
      })
      .returning();

    await this.dbHandle.db.insert(financialAuditEvents).values({
      actorUserId: userId,
      actorType: "user",
      actionType: "payment.support_case.created",
      targetEntityType: "payment_support_case",
      targetEntityId: created!.id,
      targetUserId: userId,
      reason: "user_reported_payment_issue",
      afterJson: {
        invoicePublicRef: created!.invoicePublicRef,
        paymentMethod: created!.paymentMethod,
      },
    });

    return created!;
  }

  /**
   * Local/test ONLY synthetic checkout helper (explicitly hard-blocked outside `APP_ENV=local`/`test`)
   * so local browser E2E and manual testing can simulate Stripe, PayPal, BTC, LTC, ETH, SOL settlement
   * through the EXACT SAME signed webhook / capture / blockchain observation verification pipelines!
   */
  async simulateLocalSyntheticSettlement(params: {
    publicRef: string;
    userId: string;
    scenario?: "exact" | "underpaid" | "confirm_step" | "reorg";
  }) {
    if (this.appEnv !== "local" && this.appEnv !== "test") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SYNTHETIC_SIMULATION_FORBIDDEN",
        message: "Synthetic payment simulation is strictly disabled outside local/test.",
      });
    }

    const [inv] = await this.dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.publicRef, params.publicRef),
          eq(paymentInvoices.userId, params.userId),
        ),
      )
      .limit(1);

    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVOICE_NOT_FOUND",
        message: "Invoice not found.",
      });
    }

    const scenario = params.scenario ?? "exact";

    if (inv.providerKey === "stripe") {
      const secret = this.fiatAdapters.stripe.getLocalWebhookSecretForTesting()!;
      const evtPayload = JSON.stringify({
        id: `evt_local_${randomBytes(8).toString("hex")}`,
        type: "payment_intent.succeeded",
        livemode: false,
        account: "acct_local_synthetic_ps",
        data: {
          object: {
            id: `pi_local_${randomBytes(8).toString("hex")}`,
            status: "succeeded",
            currency: "usd",
            amount_received:
              scenario === "underpaid"
                ? Math.max(100, inv.expectedFiatMinor - 100)
                : inv.expectedFiatMinor,
            metadata: { invoicePublicRef: inv.publicRef, invoiceId: inv.id },
          },
        },
      });
      const ts = Math.floor(Date.now() / 1000);
      const sig = createHash("sha256");
      void sig;
      const { signStripeWebhookPayload } = await import("./providers/fiat-providers.adapter.js");
      const headerSig = signStripeWebhookPayload(evtPayload, secret, ts);
      return this.handleSignedFiatWebhook({
        providerKey: "stripe",
        rawBody: evtPayload,
        headers: { "stripe-signature": headerSig },
      });
    }

    if (inv.providerKey === "paypal") {
      return this.capturePayPalOrderForOwner(
        inv.publicRef,
        inv.userId,
        inv.providerSessionId ?? "",
      );
    }

    // Cryptocurrency observation simulation (BTC, LTC, ETH, SOL)
    const asset = inv.cryptoAsset as CryptoAsset;
    const quoted = BigInt(inv.quotedCryptoAtomic ?? "0");
    const amount = scenario === "underpaid" ? quoted / 2n : quoted;
    const confirmations = scenario === "confirm_step" ? 1 : Math.max(inv.requiredConfirmations, 2);
    const txHash =
      asset === "ETH" ? `0x${randomBytes(32).toString("hex")}` : randomBytes(32).toString("hex");

    return this.processCryptoObservation({
      assetCode: asset,
      network: inv.paymentNetwork ?? this.cryptoAdapter.getDefaultNetworkForAsset(asset),
      txHash,
      outputIndex: 0,
      recipientAddress: inv.receivingAddress ?? "",
      referenceKey: inv.paymentReferenceToken,
      amountAtomic: amount,
      blockHeight: 1_000_000,
      blockHash: randomBytes(32).toString("hex"),
      confirmations,
      commitmentLevel:
        scenario === "reorg"
          ? "reorged"
          : confirmations >= inv.requiredConfirmations
            ? "finalized"
            : "confirmed",
      executionSucceeded: true,
      isNativeAsset: true,
      isReorged: scenario === "reorg",
      isSynthetic: true,
    });
  }
}
