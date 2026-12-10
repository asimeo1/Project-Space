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
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  type AuthRequest,
} from "../auth/auth.http.js";
import { PROGRESSION_ADMIN_SERVICE } from "./progression.tokens.js";
import {
  ProgressionAdminService,
  type ProgressionAdminActor,
} from "./progression-admin.service.js";

function toActor(req: AuthRequest): ProgressionAdminActor {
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

@Controller("admin/progression")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class ProgressionAdminController {
  constructor(
    @Inject(PROGRESSION_ADMIN_SERVICE)
    private readonly adminService: ProgressionAdminService,
  ) {}

  @Get("overview")
  async getOverview(@Req() req: AuthRequest) {
    return this.adminService.getOverview(toActor(req));
  }

  @Get("users")
  async listUsers(@Req() req: AuthRequest, @Query("q") q?: string, @Query("limit") limit?: string) {
    return this.adminService.listUsers(toActor(req), {
      q,
      limit: limit ? Number.parseInt(limit, 10) : undefined,
    });
  }

  @Get("ledger")
  async listLedger(
    @Req() req: AuthRequest,
    @Query("userId") userId?: string,
    @Query("entryType") entryType?: string,
    @Query("limit") limit?: string,
  ) {
    return this.adminService.listLedger(toActor(req), {
      userId,
      entryType,
      limit: limit ? Number.parseInt(limit, 10) : undefined,
    });
  }

  @Get("holds")
  async listPendingHolds(@Req() req: AuthRequest) {
    return this.adminService.listPendingHolds(toActor(req));
  }

  @Get("rules")
  async listRules(@Req() req: AuthRequest) {
    return this.adminService.listRules(toActor(req));
  }

  @Post("rules/versions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async publishRuleVersion(
    @Req() req: AuthRequest,
    @Body()
    body: {
      dailyRepeatableCap: number;
      approvedForProduction?: boolean;
      ruleOverrides?: Array<{
        ruleKey: string;
        xpAmount?: number;
        isEnabled?: boolean;
        cooldownSeconds?: number;
        dailyCap?: number | null;
        holdSeconds?: number;
      }>;
      reason: string;
    },
  ) {
    return this.adminService.publishRuleVersion(toActor(req), body);
  }

  @Get("levels")
  async listLevels(@Req() req: AuthRequest) {
    return this.adminService.listLevelCurve(toActor(req));
  }

  @Post("levels/versions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async publishLevelCurve(
    @Req() req: AuthRequest,
    @Body()
    body: {
      levels: Array<{ level: number; cumulativeXp: number; xpToNext: number }>;
      reason: string;
    },
  ) {
    return this.adminService.publishLevelCurveVersion(toActor(req), body);
  }

  @Get("ranks")
  async listRanks(@Req() req: AuthRequest) {
    return this.adminService.listRanks(toActor(req));
  }

  @Post("ranks/:rankId")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateRank(
    @Req() req: AuthRequest,
    @Param("rankId") rankId: string,
    @Body()
    body: { name?: string; unlockSummary?: string; featuredBadgeSlots?: number; reason: string },
  ) {
    return this.adminService.updateRank(toActor(req), rankId, body);
  }

  @Get("unlocks")
  async listUnlocks(@Req() req: AuthRequest) {
    return this.adminService.listUnlocks(toActor(req));
  }

  @Post("unlocks/:unlockKey")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateUnlock(
    @Req() req: AuthRequest,
    @Param("unlockKey") unlockKey: string,
    @Body()
    body: {
      minLevel?: number;
      minAccountAgeDays?: number;
      isEnabled?: boolean;
      approvedForProduction?: boolean;
      reason: string;
    },
  ) {
    return this.adminService.updateUnlockRule(toActor(req), unlockKey, body);
  }

  @Get("achievements")
  async listAchievements(@Req() req: AuthRequest) {
    return this.adminService.listAchievementsAdmin(toActor(req));
  }

  @Post("achievements/grant")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async grantAchievement(
    @Req() req: AuthRequest,
    @Body() body: { targetUserId: string; achievementSlug: string; reason: string },
  ) {
    return this.adminService.grantAchievement(toActor(req), body);
  }

  @Post("achievements/revoke")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async revokeAchievement(
    @Req() req: AuthRequest,
    @Body() body: { targetUserId: string; achievementSlug: string; reason: string },
  ) {
    return this.adminService.revokeAchievement(toActor(req), body);
  }

  @Post("achievements/:achievementId")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateAchievement(
    @Req() req: AuthRequest,
    @Param("achievementId") achievementId: string,
    @Body() body: { status?: "active" | "disabled" | "retired"; xpBonus?: number; reason: string },
  ) {
    return this.adminService.updateAchievementStatus(toActor(req), achievementId, body);
  }

  @Get("artwork")
  async listArtwork(@Req() req: AuthRequest) {
    return this.adminService.listArtworkAssets(toActor(req));
  }

  @Get("leaderboards")
  async listLeaderboards(@Req() req: AuthRequest) {
    return this.adminService.listLeaderboardsAdmin(toActor(req));
  }

  @Post("leaderboards/:boardKey/refresh")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async refreshLeaderboard(
    @Req() req: AuthRequest,
    @Param("boardKey") boardKey: string,
    @Body() body: { reason: string },
  ) {
    return this.adminService.refreshLeaderboardAdmin(toActor(req), boardKey, body?.reason);
  }

  @Post("leaderboards/exclude-user")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async excludeUserFromLeaderboards(
    @Req() req: AuthRequest,
    @Body() body: { targetUserId: string; excluded: boolean; reason: string },
  ) {
    return this.adminService.setUserLeaderboardExclusion(toActor(req), body);
  }

  @Get("fraud")
  async listFraudSignals(@Req() req: AuthRequest, @Query("status") status?: string) {
    return this.adminService.listFraudSignals(toActor(req), { status });
  }

  @Post("fraud/:signalId/resolve")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async resolveFraudSignal(
    @Req() req: AuthRequest,
    @Param("signalId") signalId: string,
    @Body()
    body: {
      disposition: "dismissed" | "confirmed_warn" | "confirmed_invalidate_xp" | "confirmed_freeze";
      freezeHours?: number;
      reason: string;
    },
  ) {
    return this.adminService.resolveFraudSignal(toActor(req), signalId, body);
  }

  @Post("adjustments")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async createAdjustment(
    @Req() req: AuthRequest,
    @Body()
    body: { targetUserId: string; xpDelta: number; reason: string; idempotencyKey?: string },
  ) {
    return this.adminService.createManualXpAdjustment(toActor(req), body);
  }

  @Get("reconciliation")
  async getReconciliation(@Req() req: AuthRequest) {
    return this.adminService.getReconciliationStatus(toActor(req));
  }

  @Post("reconciliation/run")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async runReconciliation(@Req() req: AuthRequest, @Body() body: { reason: string }) {
    return this.adminService.runReconciliationAdmin(toActor(req), body?.reason);
  }

  @Get("audit")
  async listAudit(@Req() req: AuthRequest, @Query("limit") limit?: string) {
    return this.adminService.listAuditActions(
      toActor(req),
      limit ? Number.parseInt(limit, 10) : 80,
    );
  }
}
