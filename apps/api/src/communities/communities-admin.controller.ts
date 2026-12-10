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
import type { CommunityMemberRole } from "@retro-social/db";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  type AuthRequest,
} from "../auth/auth.http.js";
import type { Phase8AdminActor } from "../messaging/messaging-admin.service.js";
import { COMMUNITIES_ADMIN_SERVICE } from "../messaging/messaging.tokens.js";
import { CommunitiesAdminService } from "./communities-admin.service.js";

function toActor(req: AuthRequest): Phase8AdminActor {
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

@Controller("admin/communities")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class CommunitiesAdminController {
  constructor(
    @Inject(COMMUNITIES_ADMIN_SERVICE) private readonly adminService: CommunitiesAdminService,
  ) {}

  @Get("overview")
  async getOverview(@Req() req: AuthRequest) {
    return this.adminService.getOverview(toActor(req));
  }

  @Get("all")
  async listAll(
    @Req() req: AuthRequest,
    @Query("status") status?: string,
    @Query("membershipModel") membershipModel?: string,
    @Query("q") q?: string,
  ) {
    return this.adminService.listAllCommunities(toActor(req), { status, membershipModel, q });
  }

  @Get("pending")
  async listPending(@Req() req: AuthRequest) {
    return this.adminService.listPendingRevisions(toActor(req));
  }

  @Get("reports/communities")
  async listCommunityReports(@Req() req: AuthRequest) {
    return this.adminService.listReports(toActor(req), "communities");
  }

  @Get("reports/discussions")
  async listDiscussionReports(@Req() req: AuthRequest) {
    return this.adminService.listReports(toActor(req), "discussions");
  }

  @Get(":communityId/members")
  async listMembers(@Req() req: AuthRequest, @Param("communityId") communityId: string) {
    return this.adminService.listCommunityMembersAdmin(toActor(req), communityId);
  }

  @Post(":communityId/members/override")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async overrideMember(
    @Req() req: AuthRequest,
    @Param("communityId") communityId: string,
    @Body()
    body: { targetUserId: string; role?: CommunityMemberRole; ban?: boolean; reason: string },
  ) {
    return this.adminService.staffOverrideMember(toActor(req), communityId, body);
  }

  @Post(":communityId/status")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async setStatus(
    @Req() req: AuthRequest,
    @Param("communityId") communityId: string,
    @Body()
    body: { status: "active" | "restricted" | "quarantined" | "removed"; reason: string },
  ) {
    return this.adminService.setCommunityStatus(toActor(req), communityId, body);
  }

  @Get("categories")
  async listCategories(@Req() req: AuthRequest) {
    return this.adminService.listCategoriesAdmin(toActor(req));
  }

  @Post("categories")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async upsertCategory(
    @Req() req: AuthRequest,
    @Body()
    body: {
      id?: string;
      slug: string;
      name: string;
      description?: string;
      sortOrder?: number;
      isActive?: boolean;
      reason: string;
    },
  ) {
    return this.adminService.upsertCategory(toActor(req), body);
  }

  @Get("invitations-signals")
  async getInvitationSignals(@Req() req: AuthRequest) {
    return this.adminService.getInvitationSignals(toActor(req));
  }

  @Get("moderation-queue")
  async getModerationQueue(@Req() req: AuthRequest) {
    return this.adminService.listModerationQueue(toActor(req));
  }

  @Get("config")
  async getConfig(@Req() req: AuthRequest) {
    return this.adminService.getConfig(toActor(req));
  }

  @Post("config")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateConfig(
    @Req() req: AuthRequest,
    @Body()
    body: {
      eligibilityMode?: string;
      minAccountAgeDays?: number;
      maxOwnedCommunitiesPerUser?: number;
      maxCommunityInvitesPerDay?: number;
      requireHumanApprovalForPublic?: boolean;
      reason: string;
    },
  ) {
    return this.adminService.updateConfig(toActor(req), body);
  }

  @Get("analytics")
  async getAnalytics(@Req() req: AuthRequest) {
    return this.adminService.getAnalytics(toActor(req));
  }

  @Get("audit-logs")
  async listAuditLogs(@Req() req: AuthRequest) {
    return this.adminService.listAuditLogs(toActor(req));
  }
}
