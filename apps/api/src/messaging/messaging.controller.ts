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
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  RateLimitAction,
  type AuthRequest,
} from "../auth/auth.http.js";
import { MESSAGING_SERVICE } from "./messaging.tokens.js";
import { MessagingService } from "./messaging.service.js";

@Controller("realtime")
@UseFilters(AuthHttpExceptionFilter)
export class RealtimeTicketController {
  constructor(@Inject(MESSAGING_SERVICE) private readonly messagingService: MessagingService) {}

  @Post("ticket")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("realtime_ticket")
  async issueTicket(@Req() req: AuthRequest) {
    const originHeader = req.headers.origin;
    const origin =
      typeof originHeader === "string"
        ? originHeader
        : Array.isArray(originHeader)
          ? (originHeader[0] ?? "")
          : "";
    return this.messagingService.issueRealtimeTicket(req.authSession!, origin);
  }
}

@Controller("messages")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class PrivateMailController {
  constructor(@Inject(MESSAGING_SERVICE) private readonly messagingService: MessagingService) {}

  @Get("unread-counts")
  async getUnreadCounts(@Req() req: AuthRequest) {
    return this.messagingService.getUnreadCounts(req.authSession!.userId);
  }

  @Get("mail")
  async listMail(
    @Req() req: AuthRequest,
    @Query("folder") folder?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    const safeFolder =
      folder === "sent" || folder === "requests" || folder === "archived" ? folder : "inbox";
    return this.messagingService.listMailFolder(
      req.authSession!.userId,
      safeFolder,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
    );
  }

  @Post("mail")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async composeMail(
    @Req() req: AuthRequest,
    @Body()
    body: {
      recipientUserId?: string;
      recipientUsername?: string;
      subject: string;
      body: string;
      attachmentMediaIds?: string[];
      clientIdempotencyKey?: string;
    },
  ) {
    return this.messagingService.composePrivateMail(req.authSession!, body);
  }

  @Get("mail/:conversationId")
  async getMailThread(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Query("beforeSeq") beforeSeq?: string,
    @Query("afterSeq") afterSeq?: string,
    @Query("limit") limit?: string,
  ) {
    const [conversation, messages] = await Promise.all([
      this.messagingService.getConversationDetail(req.authSession!.userId, conversationId),
      this.messagingService.getConversationMessages(req.authSession!.userId, conversationId, {
        beforeSeq: beforeSeq ? Number(beforeSeq) : undefined,
        afterSeq: afterSeq ? Number(afterSeq) : undefined,
        limit: limit ? Number(limit) : 50,
      }),
    ]);
    return { conversation, ...messages };
  }

  @Post("mail/:conversationId/replies")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async replyMail(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body()
    body: {
      body: string;
      attachmentMediaIds?: string[];
      clientIdempotencyKey?: string;
    },
  ) {
    return this.messagingService.sendMessage(req.authSession!, conversationId, body);
  }

  @Post("mail/:conversationId/read")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async markReadState(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { readSeq?: number; markUnread?: boolean },
  ) {
    return this.messagingService.acknowledgeConversation(
      req.authSession!.userId,
      conversationId,
      body,
    );
  }

  @Post("mail/:conversationId/folder")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateFolder(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { action: "archive" | "unarchive" | "accept_request" | "decline_request" },
  ) {
    return this.messagingService.updateFolderState(
      req.authSession!.userId,
      conversationId,
      body.action,
    );
  }

  @Delete("mail/:conversationId/my-copy")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteMyMailCopy(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Query("messageId") messageId?: string,
  ) {
    return this.messagingService.deleteMyCopy(req.authSession!.userId, conversationId, messageId);
  }

  @Get("drafts")
  async listDrafts(@Req() req: AuthRequest) {
    return { items: await this.messagingService.listDrafts(req.authSession!.userId) };
  }

  @Post("drafts")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async saveDraft(
    @Req() req: AuthRequest,
    @Body()
    body: {
      draftId?: string;
      recipientUserId?: string;
      conversationId?: string;
      subject?: string;
      body: string;
    },
  ) {
    return this.messagingService.saveDraft(req.authSession!.userId, body);
  }

  @Delete("drafts/:draftId")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteDraft(@Req() req: AuthRequest, @Param("draftId") draftId: string) {
    return this.messagingService.deleteDraft(req.authSession!.userId, draftId);
  }

  @Post("reports")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportMessaging(
    @Req() req: AuthRequest,
    @Body()
    body: {
      resourceType: "message" | "conversation" | "group_chat";
      conversationId: string;
      messageId?: string;
      category: string;
      reasonText: string;
    },
  ) {
    return this.messagingService.reportMessagingResource(req.authSession!, body, {
      requestId: req.requestId,
    });
  }
}

@Controller("conversations")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard)
export class ConversationsController {
  constructor(@Inject(MESSAGING_SERVICE) private readonly messagingService: MessagingService) {}

  @Get()
  async listConversations(
    @Req() req: AuthRequest,
    @Query("filter") filter?: string,
    @Query("limit") limit?: string,
  ) {
    const safeFilter = filter === "requests" || filter === "archived" ? filter : "inbox";
    return this.messagingService.listImConversations(
      req.authSession!.userId,
      safeFilter,
      limit ? Number(limit) : 50,
    );
  }

  @Post("direct")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async openDirect(
    @Req() req: AuthRequest,
    @Body() body: { targetUserId?: string; targetUsername?: string },
  ) {
    return this.messagingService.openDirectConversation(req.authSession!, body);
  }

  @Post("group")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async createGroup(
    @Req() req: AuthRequest,
    @Body() body: { title: string; inviteUserIds?: string[]; inviteUsernames?: string[] },
  ) {
    return this.messagingService.createGroupChat(req.authSession!, body);
  }

  @Get("invitations")
  async listMyGroupInvitations(@Req() req: AuthRequest) {
    return this.messagingService.listMyGroupInvitations(req.authSession!.userId);
  }

  @Post("invitations/:invitationId/respond")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_invite")
  async respondInvitation(
    @Req() req: AuthRequest,
    @Param("invitationId") invitationId: string,
    @Body() body: { decision: "accept" | "decline" },
  ) {
    return this.messagingService.respondGroupInvitation(
      req.authSession!,
      invitationId,
      body.decision,
    );
  }

  @Get(":conversationId")
  async getConversation(@Req() req: AuthRequest, @Param("conversationId") conversationId: string) {
    return this.messagingService.getConversationDetail(req.authSession!.userId, conversationId);
  }

  @Get(":conversationId/messages")
  async getMessages(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Query("beforeSeq") beforeSeq?: string,
    @Query("afterSeq") afterSeq?: string,
    @Query("limit") limit?: string,
  ) {
    return this.messagingService.getConversationMessages(req.authSession!.userId, conversationId, {
      beforeSeq: beforeSeq ? Number(beforeSeq) : undefined,
      afterSeq: afterSeq ? Number(afterSeq) : undefined,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get(":conversationId/search")
  @UseGuards(AuthRateLimitGuard)
  @RateLimitAction("messaging_search")
  async searchMessages(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Query("q") q?: string,
  ) {
    return this.messagingService.searchConversationMessages(
      req.authSession!.userId,
      conversationId,
      q ?? "",
    );
  }

  @Post(":conversationId/messages")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async sendMessage(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body()
    body: {
      body: string;
      attachmentMediaIds?: string[];
      clientIdempotencyKey?: string;
    },
  ) {
    return this.messagingService.sendMessage(req.authSession!, conversationId, body);
  }

  @Post(":conversationId/ack")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async ackConversation(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { deliveredSeq?: number; readSeq?: number; markUnread?: boolean },
  ) {
    return this.messagingService.acknowledgeConversation(
      req.authSession!.userId,
      conversationId,
      body,
    );
  }

  @Post(":conversationId/folder")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateFolder(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { action: "archive" | "unarchive" | "accept_request" | "decline_request" },
  ) {
    return this.messagingService.updateFolderState(
      req.authSession!.userId,
      conversationId,
      body.action,
    );
  }

  @Delete(":conversationId/my-copy")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteMyCopy(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Query("messageId") messageId?: string,
  ) {
    return this.messagingService.deleteMyCopy(req.authSession!.userId, conversationId, messageId);
  }

  @Patch(":conversationId")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async updateGroupSettings(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { title?: string },
  ) {
    return this.messagingService.updateGroupChatSettings(req.authSession!, conversationId, body);
  }

  @Post(":conversationId/invitations")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_invite")
  async inviteMember(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { inviteeUserId?: string; inviteeUsername?: string },
  ) {
    return this.messagingService.inviteToGroupChat(req.authSession!, conversationId, body);
  }

  @Patch(":conversationId/members/:targetUserId")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async setMemberRole(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Param("targetUserId") targetUserId: string,
    @Body() body: { role: "admin" | "member" },
  ) {
    return this.messagingService.setGroupMemberRole(
      req.authSession!,
      conversationId,
      targetUserId,
      body.role,
    );
  }

  @Delete(":conversationId/members/:targetUserId")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async removeOrLeaveMember(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Param("targetUserId") targetUserId: string,
  ) {
    return this.messagingService.removeOrLeaveGroupMember(
      req.authSession!,
      conversationId,
      targetUserId,
    );
  }

  @Post(":conversationId/transfer-ownership")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("messaging_write")
  async transferOwnership(
    @Req() req: AuthRequest,
    @Param("conversationId") conversationId: string,
    @Body() body: { newOwnerUserId: string },
  ) {
    return this.messagingService.transferGroupOwnership(
      req.authSession!,
      conversationId,
      body.newOwnerUserId,
    );
  }
}
