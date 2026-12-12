import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { normalizeUsername, users } from "@retro-social/db";
import { eq, type DbHandle } from "@retro-social/db/client";
import {
  PAYMENT_PRODUCT_KEYS,
  PAYMENT_PROVIDER_KEYS,
  type PaymentProductKey,
  type PaymentProviderKey,
} from "@retro-social/shared";
import { z } from "zod";
import { AuthApiError } from "../auth/auth.errors.js";
import {
  AuthCsrfGuard,
  AuthSessionGuard,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { AUTH_DB_HANDLE } from "../auth/auth.tokens.js";
import {
  MaintenanceEnforcementGuard,
  RequireMaintenanceOpen,
} from "../admin/phase12/maintenance-gate.js";
import { MembershipEntitlementAndSupporterService } from "./entitlements-supporters.service.js";
import { PaymentOrchestratorService } from "./payment-orchestrator.service.js";
import { PAYMENT_ENTITLEMENT_SERVICE, PAYMENT_ORCHESTRATOR_SERVICE } from "./payments.tokens.js";

const createInvoiceSchema = z.object({
  productKey: z.enum(PAYMENT_PRODUCT_KEYS),
  providerKey: z.enum(PAYMENT_PROVIDER_KEYS),
  customAmountMinor: z.number().int().positive().max(10_000_000).optional(),
  idempotencyKey: z.string().min(1).max(120).optional(),
});

const paypalCaptureSchema = z.object({
  orderId: z.string().min(3).max(120),
});

const recognitionPrefsSchema = z.object({
  publicRecognitionOptIn: z.boolean().optional(),
  hideContributionAmount: z.boolean().optional(),
  anonymousRecognitionMode: z.boolean().optional(),
  hideMilestoneBadges: z.boolean().optional(),
});

const supportCaseSchema = z.object({
  invoicePublicRef: z.string().min(4).max(32),
  paymentMethod: z.string().min(2).max(40),
  cryptoNetwork: z.string().max(40).optional(),
  submittedTxHash: z.string().max(128).optional(),
  submittedProviderRef: z.string().max(128).optional(),
  description: z.string().min(10).max(4000),
});

const discordCallbackSchema = z.object({
  state: z.string().min(8).max(128),
  code: z.string().min(2).max(128),
  syntheticDiscordUserId: z.string().max(64).optional(),
  syntheticDiscordUsername: z.string().max(64).optional(),
});

const localSimulateSchema = z.object({
  scenario: z.enum(["exact", "underpaid", "confirm_step", "reorg"]).optional(),
});

@Controller()
export class PaymentsController {
  constructor(
    @Inject(PAYMENT_ORCHESTRATOR_SERVICE)
    private readonly orchestrator: PaymentOrchestratorService,
    @Inject(PAYMENT_ENTITLEMENT_SERVICE)
    private readonly entitlements: MembershipEntitlementAndSupporterService,
    @Inject(AUTH_DB_HANDLE)
    private readonly dbHandle: DbHandle,
  ) {}

  /** Public catalog of products, versioned pricing, payment methods & milestones */
  @Get("payments/catalog")
  async getCatalog() {
    return this.orchestrator.getPublicCatalog();
  }

  /** Public Top Project Space Supporters leaderboard (opt-in adults only, live block/standing filtered) */
  @Get("supporters/leaderboard")
  @UseGuards(OptionalAuthSessionGuard)
  async getSupporterLeaderboard(@Req() req: AuthRequest, @Query("limit") limitRaw?: string) {
    const limit = limitRaw ? Number(limitRaw) : 50;
    return this.entitlements.getPublicSupporterLeaderboard({
      viewerUserId: req.authSession?.userId ?? null,
      limit: Number.isFinite(limit) ? limit : 50,
    });
  }

  /** Public profile official Pro & Supporter badge projection (rendered in protected host chrome) */
  @Get("users/:username/supporter-badges")
  async getUserSupporterBadges(@Param("username") username: string) {
    const normalized = normalizeUsername(username);
    const [target] = await this.dbHandle.db
      .select({ id: users.id, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.usernameNormalized, normalized))
      .limit(1);

    if (!target || target.accountStatus !== "active") {
      return {
        hasProBadge: false,
        highestMilestoneSlug: null,
        highestMilestoneName: null,
        highestMilestoneArtworkSlug: null,
        hideMilestoneBadges: true,
      };
    }

    return this.entitlements.getPublicProfileSupporterBadges(target.id);
  }

  /** Authenticated member checkout creation (server-derived pricing + adult eligibility gate) */
  @Post("payments/invoices")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("finance_invoices")
  async createInvoice(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_PAYMENT_REQUEST",
        message: "Invalid checkout invoice request.",
      });
    }
    return this.orchestrator.createCheckoutInvoice(req.authSession!, {
      productKey: parsed.data.productKey as PaymentProductKey,
      providerKey: parsed.data.providerKey as PaymentProviderKey,
      customAmountMinor: parsed.data.customAmountMinor,
      idempotencyKey: parsed.data.idempotencyKey,
    });
  }

  /** Strictly owner-scoped invoice detail + real machine-readable QR code */
  @Get("payments/invoices/:publicRef")
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard)
  async getInvoice(@Req() req: AuthRequest, @Param("publicRef") publicRef: string) {
    return this.orchestrator.getInvoiceForOwner(publicRef, req.authSession!.userId);
  }

  /** Server-authorized PayPal capture (never grants rewards from client return redirect alone) */
  @Post("payments/invoices/:publicRef/paypal-capture")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async capturePayPal(
    @Req() req: AuthRequest,
    @Param("publicRef") publicRef: string,
    @Body() body: unknown,
  ) {
    const parsed = paypalCaptureSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_PAYPAL_CAPTURE",
        message: "PayPal orderId is required.",
      });
    }
    return this.orchestrator.capturePayPalOrderForOwner(
      publicRef,
      req.authSession!.userId,
      parsed.data.orderId,
    );
  }

  /** Local/test ONLY synthetic settlement trigger exercising the exact verification & ledger pipelines */
  @Post("payments/invoices/:publicRef/local-simulate")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async simulateLocalSettlement(
    @Req() req: AuthRequest,
    @Param("publicRef") publicRef: string,
    @Body() body: unknown,
  ) {
    const parsed = localSimulateSchema.safeParse(body ?? {});
    return this.orchestrator.simulateLocalSyntheticSettlement({
      publicRef,
      userId: req.authSession!.userId,
      scenario: parsed.success ? parsed.data.scenario : "exact",
    });
  }

  /** Signed Stripe webhook ingestion (no session/CSRF; strict HMAC-SHA256 signature verification) */
  @Post("webhooks/payments/stripe")
  @HttpCode(HttpStatus.OK)
  async stripeWebhook(
    @Req() req: AuthRequest & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: unknown,
  ) {
    const rawBody = req.rawBody
      ? req.rawBody.toString("utf8")
      : typeof body === "string"
        ? body
        : JSON.stringify(body ?? {});
    return this.orchestrator.handleSignedFiatWebhook({
      providerKey: "stripe",
      rawBody,
      headers,
    });
  }

  /** Signed PayPal webhook ingestion */
  @Post("webhooks/payments/paypal")
  @HttpCode(HttpStatus.OK)
  async paypalWebhook(
    @Req() req: AuthRequest & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: unknown,
  ) {
    const rawBody = req.rawBody
      ? req.rawBody.toString("utf8")
      : typeof body === "string"
        ? body
        : JSON.stringify(body ?? {});
    return this.orchestrator.handleSignedFiatWebhook({
      providerKey: "paypal",
      rawBody,
      headers,
    });
  }

  /** Strictly owner-scoped member financial account summary (Cache-Control: no-store) */
  @Get("account/billing/summary")
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard)
  async getMemberBillingSummary(@Req() req: AuthRequest) {
    return this.orchestrator.getMemberBillingSummary(req.authSession!.userId);
  }

  /** Member supporter recognition privacy settings */
  @Patch("account/billing/recognition-preferences")
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async updateRecognitionPreferences(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = recognitionPrefsSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_RECOGNITION_PREFERENCES",
        message: "Invalid supporter recognition preference values.",
      });
    }
    return this.entitlements.updateRecognitionPreferences(req.authSession!.userId, parsed.data);
  }

  /** Member payment support case submission */
  @Post("account/billing/support-cases")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async createSupportCase(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = supportCaseSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_SUPPORT_CASE",
        message: "Provide invoice reference, payment method, and description (10..4000 chars).",
      });
    }
    return this.orchestrator.createPaymentSupportCase(req.authSession!.userId, parsed.data);
  }

  /** Discord OAuth initiation, callback, retry sync & unlink */
  @Post("account/billing/discord/oauth/start")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  startDiscordOAuth(@Req() req: AuthRequest) {
    return this.entitlements.initiateDiscordOAuth(req.authSession!.userId);
  }

  @Post("account/billing/discord/oauth/callback")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async completeDiscordOAuth(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = discordCallbackSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DISCORD_CALLBACK",
        message: "Valid OAuth state and authorization code are required.",
      });
    }
    return this.entitlements.completeDiscordOAuthCallback({
      userId: req.authSession!.userId,
      ...parsed.data,
    });
  }

  @Post("account/billing/discord/sync")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async triggerDiscordSync(@Req() req: AuthRequest) {
    await this.entitlements.enqueueDiscordSyncIfLinked(
      req.authSession!.userId,
      "user_manual_sync_retry",
    );
    return this.entitlements.processPendingDiscordSyncJobsForUser(req.authSession!.userId);
  }

  @Delete("account/billing/discord")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  async unlinkDiscord(@Req() req: AuthRequest) {
    return this.entitlements.unlinkDiscordAccount(req.authSession!.userId);
  }
}
