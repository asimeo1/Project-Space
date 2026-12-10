import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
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
 * Phase 5 Administration Asset Library Portal API (`/v1/admin/assets/*`).
 * Strictly gated by live MFA staff sessions + RBAC + MFA step-up on destructive security revocations.
 */
@Controller("admin/assets")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class AdminAssetsController {
  constructor(
    @Inject(ADMIN_CREATIVE_SERVICE) private readonly adminCreative: AdminCreativeService,
  ) {}

  @Get("overview")
  @RequirePermission("assets.manage")
  @Header("Cache-Control", "no-store")
  async overview() {
    return this.adminCreative.getAssetLibraryOverview();
  }

  @Get()
  @RequirePermission("assets.manage")
  @Header("Cache-Control", "no-store")
  async listAssets(
    @Query("assetType") assetType?: string,
    @Query("availabilityStatus") availabilityStatus?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.adminCreative.listAdminAssets({
      assetType,
      availabilityStatus,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Patch(":assetId")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("assets.manage")
  @Header("Cache-Control", "no-store")
  async updateAsset(
    @Req() req: RbacRequest,
    @Param("assetId") assetId: string,
    @Body()
    body: {
      name?: string;
      category?: string;
      aesthetic?: string;
      availabilityStatus?: "active" | "retired";
      tags?: string[];
    },
  ) {
    return this.adminCreative.updateAdminAsset(req.authSession!, assetId, body, req.requestId);
  }

  @Post(":assetId/revoke")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("assets.revoke", { requireStepUp: true })
  @Header("Cache-Control", "no-store")
  async revokeAsset(
    @Req() req: RbacRequest,
    @Param("assetId") assetId: string,
    @Body() body: { reason: string },
  ) {
    return this.adminCreative.revokeAdminAsset(
      req.authSession!,
      assetId,
      body.reason ?? "",
      req.requestId,
    );
  }
}
