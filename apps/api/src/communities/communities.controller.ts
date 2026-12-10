import {
  Body,
  Controller,
  Delete,
  Get,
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
import type { CommunityMembershipModel } from "@retro-social/db";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  OptionalAuthSessionGuard,
  RateLimitAction,
  type AuthRequest,
} from "../auth/auth.http.js";
import { COMMUNITIES_SERVICE } from "../messaging/messaging.tokens.js";
import { CommunitiesService } from "./communities.service.js";

@Controller("communities")
@UseFilters(AuthHttpExceptionFilter)
export class CommunitiesController {
  constructor(
    @Inject(COMMUNITIES_SERVICE) private readonly communitiesService: CommunitiesService,
  ) {}

  @Get("categories")
  async listCategories() {
    return this.communitiesService.listCategories();
  }

  @Get()
  @UseGuards(OptionalAuthSessionGuard, AuthRateLimitGuard)
  @RateLimitAction("community_search")
  async listDirectory(
    @Query("q") q?: string,
    @Query("category") categorySlug?: string,
    @Query("sort") sort?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    const safeSort = sort === "members" || sort === "active" ? sort : "newest";
    return this.communitiesService.listDirectory({
      q,
      categorySlug,
      sort: safeSort,
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
    });
  }

  @Get("creation-eligibility")
  @UseGuards(AuthSessionGuard)
  async getCreationEligibility(@Req() req: AuthRequest) {
    return this.communitiesService.evaluateCreationEligibility(req.authSession!.userId);
  }

  @Get("mine")
  @UseGuards(AuthSessionGuard)
  async listMine(@Req() req: AuthRequest) {
    return this.communitiesService.listMyCommunities(req.authSession!.userId);
  }

  @Get("invitations")
  @UseGuards(AuthSessionGuard)
  async listMyInvitations(@Req() req: AuthRequest) {
    return this.communitiesService.listMyCommunityInvitations(req.authSession!.userId);
  }

  @Post("invitations/:invitationId/respond")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_invite")
  async respondInvitation(
    @Req() req: AuthRequest,
    @Param("invitationId") invitationId: string,
    @Body() body: { decision: "accept" | "decline" },
  ) {
    return this.communitiesService.respondCommunityInvitation(
      req.authSession!,
      invitationId,
      body.decision,
    );
  }

  @Post()
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async createCommunity(
    @Req() req: AuthRequest,
    @Body()
    body: {
      name: string;
      slug?: string;
      description: string;
      rulesText?: string;
      welcomeText?: string;
      categorySlug?: string;
      membershipModel?: CommunityMembershipModel;
      enableChat?: boolean;
      themeConfig?: unknown;
    },
  ) {
    return this.communitiesService.createCommunity(req.authSession!, body);
  }

  @Post("reports")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportCommunity(
    @Req() req: AuthRequest,
    @Body()
    body: {
      resourceType: "community" | "community_announcement" | "forum_topic" | "forum_reply";
      communitySlug: string;
      resourceId?: string;
      category: string;
      reasonText: string;
    },
  ) {
    return this.communitiesService.reportCommunityResource(req.authSession!, body, {
      requestId: req.requestId,
    });
  }

  @Get(":slug")
  @UseGuards(OptionalAuthSessionGuard)
  async getDetail(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.communitiesService.getCommunityDetail(slug, req.authSession?.userId ?? null);
  }

  @Patch(":slug")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async updateCommunity(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body()
    body: {
      name?: string;
      description?: string;
      rulesText?: string;
      welcomeText?: string;
      themeConfig?: unknown;
    },
  ) {
    return this.communitiesService.submitCommunityRevision(req.authSession!, slug, body);
  }

  @Post(":slug/join")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async joinCommunity(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body?: { note?: string },
  ) {
    return this.communitiesService.joinCommunity(req.authSession!, slug, body?.note);
  }

  @Post(":slug/leave")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async leaveCommunity(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.communitiesService.removeOrBanMember(
      req.authSession!,
      slug,
      req.authSession!.userId,
      "leave",
    );
  }

  @Get(":slug/members")
  @UseGuards(OptionalAuthSessionGuard)
  async listMembers(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.communitiesService.listMembers(slug, req.authSession?.userId ?? null);
  }

  @Patch(":slug/members/:targetUserId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async setMemberRole(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("targetUserId") targetUserId: string,
    @Body() body: { role: "admin" | "moderator" | "member" },
  ) {
    return this.communitiesService.setMemberRole(req.authSession!, slug, targetUserId, body.role);
  }

  @Delete(":slug/members/:targetUserId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async removeOrBanMember(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("targetUserId") targetUserId: string,
    @Query("action") action?: string,
    @Query("reason") reason?: string,
  ) {
    const safeAction = action === "ban" ? "ban" : "remove";
    return this.communitiesService.removeOrBanMember(
      req.authSession!,
      slug,
      targetUserId,
      safeAction,
      reason,
    );
  }

  @Post(":slug/transfer-ownership")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async transferOwnership(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body: { newOwnerUserId: string },
  ) {
    return this.communitiesService.transferOwnership(req.authSession!, slug, body.newOwnerUserId);
  }

  @Get(":slug/join-requests")
  @UseGuards(AuthSessionGuard)
  async listJoinRequests(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.communitiesService.listJoinRequests(req.authSession!, slug);
  }

  @Post(":slug/join-requests/:requestId/decide")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async decideJoinRequest(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("requestId") requestId: string,
    @Body() body: { decision: "approve" | "decline" },
  ) {
    return this.communitiesService.decideJoinRequest(
      req.authSession!,
      slug,
      requestId,
      body.decision,
    );
  }

  @Post(":slug/invitations")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_invite")
  async inviteMember(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body: { inviteeUserId?: string; inviteeUsername?: string },
  ) {
    return this.communitiesService.inviteToCommunity(req.authSession!, slug, body);
  }

  @Delete(":slug/invitations/:invitationId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async revokeInvitation(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("invitationId") invitationId: string,
  ) {
    return this.communitiesService.revokeCommunityInvitation(req.authSession!, slug, invitationId);
  }

  @Get(":slug/announcements")
  @UseGuards(OptionalAuthSessionGuard)
  async listAnnouncements(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.communitiesService.listAnnouncements(slug, req.authSession?.userId ?? null);
  }

  @Post(":slug/announcements")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async createAnnouncement(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body: { title: string; bodyText: string; isPinned?: boolean },
  ) {
    return this.communitiesService.createAnnouncement(req.authSession!, slug, body);
  }

  @Get(":slug/activity")
  @UseGuards(OptionalAuthSessionGuard)
  async listActivity(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.communitiesService.listActivity(slug, req.authSession?.userId ?? null);
  }

  @Get(":slug/discussions")
  @UseGuards(OptionalAuthSessionGuard)
  async listDiscussions(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.communitiesService.listCommunityTopics(
      slug,
      req.authSession?.userId ?? null,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
    );
  }

  @Post(":slug/discussions")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async createDiscussion(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body: { title: string; body: string },
  ) {
    return this.communitiesService.createCommunityTopic(req.authSession!, slug, body);
  }

  @Get(":slug/discussions/:topicId")
  @UseGuards(OptionalAuthSessionGuard)
  async getDiscussion(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("topicId") topicId: string,
  ) {
    return this.communitiesService.getCommunityTopic(
      slug,
      topicId,
      req.authSession?.userId ?? null,
    );
  }

  @Post(":slug/discussions/:topicId/replies")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async replyDiscussion(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("topicId") topicId: string,
    @Body() body: { body: string },
  ) {
    return this.communitiesService.replyCommunityTopic(req.authSession!, slug, topicId, body.body);
  }

  @Post(":slug/discussions/:topicId/moderate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("community_write")
  async moderateDiscussion(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Param("topicId") topicId: string,
    @Body() body: { action: "pin" | "unpin" | "lock" | "unlock" | "remove" },
  ) {
    return this.communitiesService.moderateCommunityTopic(
      req.authSession!,
      slug,
      topicId,
      body.action,
    );
  }
}
