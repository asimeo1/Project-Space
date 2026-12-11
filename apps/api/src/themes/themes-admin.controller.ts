import {
  Body,
  Controller,
  Get,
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
import type { AvailabilityStatus } from "@retro-social/themes";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  type AuthRequest,
} from "../auth/auth.http.js";
import { ThemeAdminService, type ThemeAdminActor } from "./theme-admin.service.js";
import { THEME_ADMIN_SERVICE } from "./themes.tokens.js";

function toActor(req: AuthRequest): ThemeAdminActor {
  const s = req.authSession!;
  return {
    userId: s.userId,
    sessionId: s.sessionId,
    privilegeTier: s.sessionPrivilegeTier,
    mfaVerifiedAt: s.mfaVerifiedAt,
    lastStepUpAt: s.lastStepUpAt,
    requestId: req.requestId ?? "unknown",
  };
}

@Controller("admin/themes")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class ThemesAdminController {
  constructor(
    @Inject(THEME_ADMIN_SERVICE)
    private readonly themeAdmin: ThemeAdminService,
  ) {}

  @Get("overview")
  async getOverview(@Req() req: AuthRequest) {
    return this.themeAdmin.getOverview(toActor(req));
  }

  @Post(":themeKey/availability")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async setThemeAvailability(
    @Req() req: AuthRequest,
    @Param("themeKey") themeKey: string,
    @Body() body: { availabilityStatus: AvailabilityStatus; reason: string },
  ) {
    return this.themeAdmin.setThemeAvailability(toActor(req), themeKey, body);
  }

  @Post(":themeKey/versions/activate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async activateVersion(
    @Req() req: AuthRequest,
    @Param("themeKey") themeKey: string,
    @Body() body: { versionId: string; reason: string },
  ) {
    return this.themeAdmin.activateOrRollbackVersion(toActor(req), themeKey, body);
  }

  @Post("assets/:assetKey/revoke")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async revokeAsset(
    @Req() req: AuthRequest,
    @Param("assetKey") assetKey: string,
    @Body() body: { reason: string },
  ) {
    return this.themeAdmin.revokeThemeAsset(toActor(req), assetKey, body);
  }

  @Get("audit")
  async listAudit(@Req() req: AuthRequest, @Query("limit") limit?: string) {
    return this.themeAdmin.listAuditActions(toActor(req), limit ? Number.parseInt(limit, 10) : 80);
  }
}
