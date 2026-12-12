import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import { AuthApiError } from "../auth/auth.errors.js";
import { AuthCsrfGuard, AuthSessionGuard, type AuthRequest } from "../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission } from "../rbac/rbac.guard.js";
import { FinanceAdminService } from "./finance-admin.service.js";
import { FINANCE_ADMIN_SERVICE } from "./payments.tokens.js";

const manualReconcileSchema = z.object({
  invoiceId: z.string().uuid(),
  evidenceRef: z.string().min(8).max(200),
  verifiedAmountMinor: z.number().int().positive(),
  reason: z.string().min(8).max(500),
});

const compProSchema = z.object({
  targetUserId: z.string().uuid(),
  reason: z.string().min(8).max(500),
});

const refundRequestSchema = z.object({
  invoiceId: z.string().uuid(),
  refundKind: z.enum(["full", "partial"]),
  amountMinor: z.number().int().positive(),
  reason: z.string().min(8).max(500),
  externalCryptoTxHash: z.string().max(128).optional(),
});

const refundApproveSchema = z.object({
  decisionNote: z.string().min(4).max(500),
  externalTreasuryTxHash: z.string().max(128).optional(),
});

const configProposeSchema = z.object({
  configDomain: z.enum([
    "receiving_destination",
    "product_pricing",
    "provider_config",
    "supporter_milestone",
  ]),
  targetKey: z.string().min(2).max(80),
  afterJson: z.record(z.string(), z.unknown()),
  reason: z.string().min(8).max(500),
});

const configApproveSchema = z.object({
  decisionNote: z.string().min(4).max(500),
  rawWatchOnlyDescriptor: z.string().max(512).optional(),
});

const diagnosticsReverifySchema = z.object({
  invoiceId: z.string().uuid(),
  reason: z.string().min(6).max(400),
});

const diagnosticsReasonSchema = z.object({
  reason: z.string().min(6).max(400),
});

@Controller("admin/finance")
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class FinanceAdminController {
  constructor(
    @Inject(FINANCE_ADMIN_SERVICE)
    private readonly adminService: FinanceAdminService,
  ) {}

  @Get("overview")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.overview.read")
  async getOverview(@Query("environment") environment?: string) {
    return this.adminService.getOverview(environment);
  }

  @Get("transactions")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.transactions.read")
  async listTransactions(
    @Query("providerKey") providerKey?: string,
    @Query("environment") environment?: string,
    @Query("isSynthetic") isSynthetic?: string,
    @Query("transactionType") transactionType?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return {
      items: await this.adminService.listTransactions({
        providerKey,
        environment,
        isSynthetic: isSynthetic === undefined ? undefined : isSynthetic === "true",
        transactionType,
        limit: limit ? Number(limit) : 50,
        offset: offset ? Number(offset) : 0,
      }),
    };
  }

  @Get("invoices")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.invoices.read")
  async listInvoices(
    @Query("status") status?: string,
    @Query("productKey") productKey?: string,
    @Query("providerKey") providerKey?: string,
    @Query("cryptoOnly") cryptoOnly?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return {
      items: await this.adminService.listInvoices({
        status,
        productKey,
        providerKey,
        cryptoOnly: cryptoOnly === "true",
        limit: limit ? Number(limit) : 50,
        offset: offset ? Number(offset) : 0,
      }),
    };
  }

  @Get("invoices/:invoiceId")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.invoices.read")
  async inspectInvoice(@Param("invoiceId") invoiceId: string) {
    return this.adminService.inspectInvoiceDetail(invoiceId);
  }

  @Get("supporters")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.transactions.read")
  async listSupporters() {
    return this.adminService.listSupportersAndProMembers();
  }

  @Get("exceptions")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.support.manage")
  async listExceptions() {
    return this.adminService.listExceptionsAndSupportCases();
  }

  @Get("refunds-disputes")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.transactions.read")
  async listRefundsAndDisputes() {
    return this.adminService.listRefundsAndDisputes();
  }

  @Get("entitlements-discord")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.transactions.read")
  async listEntitlementsAndDiscord() {
    return this.adminService.listEntitlementsAndDiscord();
  }

  @Get("config")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.overview.read")
  async listConfigAndWallets() {
    return this.adminService.listConfigAndWallets();
  }

  @Get("audit-logs")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.audit.read")
  async listAuditLogs(@Query("limit") limit?: string) {
    return { items: await this.adminService.listAuditLogs(limit ? Number(limit) : 100) };
  }

  @Post("reconcile")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.reconcile.execute", { requireStepUp: true })
  async manualReconcile(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = manualReconcileSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_RECONCILE_INPUT",
        message: "Provide invoiceId, evidenceRef, verifiedAmountMinor, and reason.",
      });
    }
    return this.adminService.executeManualReconciliation(req.authSession!, parsed.data);
  }

  @Post("complimentary-pro")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.reconcile.execute", { requireStepUp: true })
  async grantComplimentaryPro(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = compProSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMPLIMENTARY_INPUT",
        message: "Provide targetUserId and documented reason.",
      });
    }
    return this.adminService.grantComplimentaryPro(req.authSession!, parsed.data);
  }

  @Post("refunds/request")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.refunds.request", { requireStepUp: true })
  async requestRefund(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = refundRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REFUND_REQUEST",
        message: "Invalid refund request parameters.",
      });
    }
    return this.adminService.requestRefund(req.authSession!, parsed.data);
  }

  @Post("refunds/:refundId/approve")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.refunds.approve", { requireStepUp: true })
  async approveRefund(
    @Req() req: AuthRequest,
    @Param("refundId") refundId: string,
    @Body() body: unknown,
  ) {
    const parsed = refundApproveSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REFUND_APPROVAL",
        message: "Provide decisionNote (and externalTreasuryTxHash for crypto refunds).",
      });
    }
    return this.adminService.approveAndExecuteRefund(req.authSession!, {
      refundId,
      ...parsed.data,
    });
  }

  @Post("config/propose")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.destinations.manage", { requireStepUp: true })
  async proposeConfigChange(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = configProposeSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_CONFIG_PROPOSAL",
        message: "Invalid configuration revision proposal.",
      });
    }
    return this.adminService.proposeConfigChange(req.authSession!, parsed.data);
  }

  @Post("config/:revisionId/approve")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.destinations.manage", { requireStepUp: true })
  async approveConfigChange(
    @Req() req: AuthRequest,
    @Param("revisionId") revisionId: string,
    @Body() body: unknown,
  ) {
    const parsed = configApproveSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_CONFIG_APPROVAL",
        message: "Provide decisionNote to approve configuration change.",
      });
    }
    return this.adminService.approveConfigChange(req.authSession!, {
      revisionId,
      ...parsed.data,
    });
  }

  @Get("reports/export.csv")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.reports.export", { requireStepUp: true })
  async exportCsv(
    @Req() req: AuthRequest,
    @Query("environment") environment?: string,
    @Query("providerKey") providerKey?: string,
    @Query("isSynthetic") isSynthetic?: string,
  ) {
    return this.adminService.exportTransactionsCsv(req.authSession!, {
      environment,
      providerKey,
      isSynthetic: isSynthetic === undefined ? undefined : isSynthetic === "true",
    });
  }

  @Get("diagnostics")
  @Header("Cache-Control", "no-store")
  @RequirePermission("finance.overview.read")
  async getVerificationDiagnostics() {
    return this.adminService.getVerificationDiagnostics();
  }

  @Post("diagnostics/reverify")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.reconcile.execute", { requireStepUp: true })
  async safeRerunVerification(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = diagnosticsReverifySchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REVERIFY_INPUT",
        message: "Provide valid invoiceId and documented reason.",
      });
    }
    return this.adminService.safeRerunVerification(req.authSession!, parsed.data);
  }

  @Post("diagnostics/reconcile-check")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.reconcile.execute", { requireStepUp: true })
  async runDiagnosticsReconciliation(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = diagnosticsReasonSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DIAGNOSTICS_REASON",
        message: "Provide a documented reason for running reconciliation check.",
      });
    }
    return this.adminService.runDiagnosticsReconciliation(req.authSession!, parsed.data);
  }

  @Post("diagnostics/retry-dead-letter")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @RequirePermission("finance.reconcile.execute", { requireStepUp: true })
  async retryDeadLetterDeliveries(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = diagnosticsReasonSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DIAGNOSTICS_REASON",
        message: "Provide a documented reason for retrying dead-letter deliveries.",
      });
    }
    return this.adminService.retryDeadLetterDeliveries(req.authSession!, parsed.data);
  }
}
