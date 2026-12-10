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
import { MESSAGING_ADMIN_SERVICE } from "./messaging.tokens.js";
import { MessagingAdminService, type Phase8AdminActor } from "./messaging-admin.service.js";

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

@Controller("admin/messaging")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class MessagingAdminController {
  constructor(
    @Inject(MESSAGING_ADMIN_SERVICE) private readonly adminService: MessagingAdminService,
  ) {}

  @Get("overview")
  async getOverview(@Req() req: AuthRequest) {
    return this.adminService.getOverview(toActor(req));
  }

  @Get("reports/messages")
  async getReportedMessages(@Req() req: AuthRequest, @Query("status") status?: string) {
    return this.adminService.listReports(toActor(req), "message", status);
  }

  @Get("reports/conversations")
  async getReportedConversations(@Req() req: AuthRequest, @Query("status") status?: string) {
    return this.adminService.listReports(toActor(req), "conversation", status);
  }

  @Get("reports/group-chats")
  async getReportedGroupChats(@Req() req: AuthRequest, @Query("status") status?: string) {
    return this.adminService.listReports(toActor(req), "group_chat", status);
  }

  @Get("moderation-queue")
  async getModerationQueue(@Req() req: AuthRequest) {
    return this.adminService.listModerationQueue(toActor(req));
  }

  @Post("investigations/conversations/:conversationId/context")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async inspectConversationContext(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { anchorMessageId?: string; grantId: string; reason: string },
  ) {
    return this.adminService.inspectConversationContext(toActor(req), {
      conversationId,
      anchorMessageId: body.anchorMessageId,
      grantId: body.grantId,
      reason: body.reason,
    });
  }

  @Get("delivery-health")
  async getDeliveryHealth(@Req() req: AuthRequest) {
    return this.adminService.getDeliveryHealth(toActor(req));
  }

  @Get("abuse-signals")
  async getAbuseSignals(@Req() req: AuthRequest) {
    return this.adminService.getAbuseSignals(toActor(req));
  }

  @Post("restrictions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async applyRestriction(
    @Req() req: AuthRequest,
    @Body()
    body: {
      targetType: "message" | "conversation";
      targetId: string;
      action: "lock" | "quarantine" | "remove" | "restore";
      reason: string;
      caseRef?: string;
    },
  ) {
    return this.adminService.applyRestriction(toActor(req), body);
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
      maxMessageLength?: number;
      maxSubjectLength?: number;
      maxGroupMembers?: number;
      maxAttachmentsPerMessage?: number;
      attachmentsEnabled?: boolean;
      groupChatsEnabled?: boolean;
      instantMessengerEnabled?: boolean;
      retentionDaysDefault?: number;
      reason: string;
    },
  ) {
    return this.adminService.updateConfig(toActor(req), body);
  }

  @Get("retention/legal-holds")
  async listLegalHolds(@Req() req: AuthRequest) {
    return this.adminService.listLegalHolds(toActor(req));
  }

  @Post("retention/legal-holds")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async setLegalHold(
    @Req() req: AuthRequest,
    @Body()
    body: {
      targetType: "message" | "conversation";
      targetId: string;
      legalHold: boolean;
      reason: string;
      caseRef?: string;
    },
  ) {
    return this.adminService.setLegalHold(toActor(req), body);
  }

  @Get("audit-logs")
  async listAuditLogs(@Req() req: AuthRequest) {
    return this.adminService.listAuditLogs(toActor(req));
  }
}
