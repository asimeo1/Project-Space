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
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
} from "../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../rbac/rbac.guard.js";
import { AdminCreativeService } from "./admin-creative.service.js";
import { ADMIN_CREATIVE_SERVICE } from "./layouts.tokens.js";

/**
 * Phase 5 Administration Community Layouts Portal API (`/v1/admin/layouts/*`).
 * Strictly gated by live MFA staff sessions + RBAC + MFA step-up on revocations/removals.
 */
@Controller("admin/layouts")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class AdminLayoutsController {
  constructor(
    @Inject(ADMIN_CREATIVE_SERVICE) private readonly adminCreative: AdminCreativeService,
  ) {}

  @Get("overview")
  @RequirePermission("layouts.review")
  @Header("Cache-Control", "no-store")
  async overview() {
    return this.adminCreative.getLayoutsAdminOverview();
  }

  @Get()
  @RequirePermission("layouts.review")
  @Header("Cache-Control", "no-store")
  async listLayouts(
    @Query("status") status?: string,
    @Query("layoutKind") layoutKind?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.adminCreative.listAdminLayouts({
      status,
      layoutKind,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(":layoutId")
  @RequirePermission("layouts.review")
  @Header("Cache-Control", "no-store")
  async getDetail(@Param("layoutId") layoutId: string) {
    return this.adminCreative.getAdminLayoutDetail(layoutId);
  }

  @Post(":layoutId/preview")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("layouts.review")
  @Header("Cache-Control", "no-store")
  async createAdminPreview(
    @Req() req: RbacRequest,
    @Param("layoutId") layoutId: string,
    @Body() body?: { revisionId?: string },
  ) {
    return this.adminCreative.createAdminLayoutPreview(
      req.authSession!,
      layoutId,
      body?.revisionId,
    );
  }

  @Post(":layoutId/decision")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("layouts.review")
  @Header("Cache-Control", "no-store")
  async decideLayout(
    @Req() req: RbacRequest,
    @Param("layoutId") layoutId: string,
    @Body()
    body: {
      decision: "approve" | "reject" | "request_changes" | "quarantine" | "retire" | "restore";
      revisionId?: string;
      notes: string;
    },
  ) {
    return this.adminCreative.decideCommunityLayout(
      req.authSession!,
      layoutId,
      body,
      req.requestId,
      new Date(),
      req.rbacSnapshot,
    );
  }

  @Post(":layoutId/feature")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("layouts.feature")
  @Header("Cache-Control", "no-store")
  async setFeatured(
    @Req() req: RbacRequest,
    @Param("layoutId") layoutId: string,
    @Body() body: { isFeatured: boolean },
  ) {
    return this.adminCreative.setFeatured(req.authSession!, layoutId, body, req.requestId);
  }

  @Post(":layoutId/revoke")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("layouts.revoke", { requireStepUp: true })
  @Header("Cache-Control", "no-store")
  async revokeLayout(
    @Req() req: RbacRequest,
    @Param("layoutId") layoutId: string,
    @Body() body: { reason: string },
  ) {
    return this.adminCreative.revokeAdminLayout(
      req.authSession!,
      layoutId,
      body.reason ?? "",
      req.requestId,
    );
  }

  @Post("official")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("layouts.official.publish")
  @Header("Cache-Control", "no-store")
  async publishOfficialLayout(
    @Req() req: RbacRequest,
    @Body()
    body: {
      slug: string;
      title: string;
      description: string;
      categorySlug: string;
      aesthetic: string;
      tags?: string[];
      document: unknown;
      isFeatured?: boolean;
    },
  ) {
    return this.adminCreative.publishOfficialLayout(req.authSession!, body, req.requestId);
  }
}
