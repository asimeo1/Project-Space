import {
  Body,
  Controller,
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
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  type AuthRequest,
} from "../auth/auth.http.js";
import type { ForumAdminActor } from "./forum-admin.service.js";
import { FORUM_ADMIN_SERVICE } from "./forums.tokens.js";
import { ForumAdminService } from "./forum-admin.service.js";

function toActor(req: AuthRequest): ForumAdminActor {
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

@Controller("admin/forums")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class ForumAdminController {
  constructor(@Inject(FORUM_ADMIN_SERVICE) private readonly forumAdminService: ForumAdminService) {}

  @Get("overview")
  async getOverview(@Req() req: AuthRequest) {
    return this.forumAdminService.getOverview(toActor(req));
  }

  @Get("groups")
  async listGroups(@Req() req: AuthRequest) {
    return this.forumAdminService.listGroupsAndBoards(toActor(req));
  }

  @Post("groups")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async createGroup(
    @Req() req: AuthRequest,
    @Body()
    body: {
      groupKey: string;
      name: string;
      description?: string;
      sortOrder?: number;
      reason: string;
    },
  ) {
    return this.forumAdminService.createGroup(toActor(req), body);
  }

  @Get("boards")
  async listBoards(@Req() req: AuthRequest) {
    return this.forumAdminService.listGroupsAndBoards(toActor(req));
  }

  @Post("boards")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async createBoard(
    @Req() req: AuthRequest,
    @Body()
    body: {
      groupId: string;
      slug: string;
      name: string;
      description?: string;
      iconKey?: string;
      sortOrder?: number;
      visibility?: "public" | "members_only" | "staff_only";
      postingPolicy?: "members" | "staff_only_topics" | "staff_only_all" | "read_only";
      isReadOnly?: boolean;
      isStaffOnlyTopics?: boolean;
      safetyNotice?: string | null;
      reason: string;
    },
  ) {
    return this.forumAdminService.createBoard(toActor(req), body);
  }

  @Patch("boards/:id")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateBoard(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body()
    body: {
      name?: string;
      description?: string;
      iconKey?: string;
      sortOrder?: number;
      visibility?: "public" | "members_only" | "staff_only";
      postingPolicy?: "members" | "staff_only_topics" | "staff_only_all" | "read_only";
      isReadOnly?: boolean;
      isStaffOnlyTopics?: boolean;
      isArchived?: boolean;
      safetyNotice?: string | null;
      reason: string;
    },
  ) {
    return this.forumAdminService.updateBoard(toActor(req), id, body);
  }

  @Get("topics")
  async listTopics(@Req() req: AuthRequest, @Query("filter") filter?: string) {
    const valid = new Set([
      "all",
      "pending",
      "pinned",
      "locked",
      "archived",
      "quarantined",
      "removed",
    ]);
    const f = (valid.has(filter ?? "") ? filter : "all") as
      "all" | "pending" | "pinned" | "locked" | "archived" | "quarantined" | "removed";
    return this.forumAdminService.listTopics(toActor(req), f);
  }

  @Post("topics/:id/action")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async actOnTopic(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body()
    body: {
      action:
        | "pin"
        | "unpin"
        | "announce"
        | "unannounce"
        | "lock"
        | "unlock"
        | "move"
        | "archive"
        | "unarchive"
        | "remove"
        | "quarantine"
        | "restore";
      reason: string;
      targetForumId?: string;
      caseId?: string | null;
    },
  ) {
    return this.forumAdminService.actOnTopic(toActor(req), id, body);
  }

  @Post("topics/merge")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async mergeTopics(
    @Req() req: AuthRequest,
    @Body() body: { sourceTopicId: string; targetTopicId: string; reason: string },
  ) {
    return this.forumAdminService.mergeTopics(toActor(req), body);
  }

  @Post("topics/:id/split")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async splitTopic(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() body: { replyIds: string[]; newTitle: string; targetForumId: string; reason: string },
  ) {
    return this.forumAdminService.splitTopic(toActor(req), id, body);
  }

  @Get("replies")
  async listReplies(@Req() req: AuthRequest, @Query("filter") filter?: string) {
    const valid = new Set(["all", "pending", "quarantined", "removed"]);
    const f = (valid.has(filter ?? "") ? filter : "all") as
      "all" | "pending" | "quarantined" | "removed";
    return this.forumAdminService.listReplies(toActor(req), f);
  }

  @Post("replies/:id/action")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async actOnReply(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body()
    body: { action: "remove" | "quarantine" | "restore"; reason: string; caseId?: string | null },
  ) {
    return this.forumAdminService.actOnReply(toActor(req), id, body);
  }

  @Get("reports")
  async listReports(@Req() req: AuthRequest) {
    return this.forumAdminService.listReports(toActor(req));
  }

  @Get("signatures")
  async listSignatures(@Req() req: AuthRequest) {
    return this.forumAdminService.listSignatures(toActor(req));
  }

  @Post("signatures/:userId/action")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async actOnSignature(
    @Req() req: AuthRequest,
    @Param("userId") userId: string,
    @Body() body: { action: "approve" | "reject" | "remove" | "quarantine"; reason: string },
  ) {
    return this.forumAdminService.actOnSignature(toActor(req), userId, body);
  }

  @Get("spam-signals")
  async getSpamSignals(@Req() req: AuthRequest) {
    return this.forumAdminService.getSpamSignals(toActor(req));
  }

  @Get("analytics")
  async getAnalytics(@Req() req: AuthRequest) {
    return this.forumAdminService.getAnalytics(toActor(req));
  }

  @Get("logs")
  async listLogs(@Req() req: AuthRequest) {
    return this.forumAdminService.listLogs(toActor(req));
  }
}
