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
  Put,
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
  OptionalAuthSessionGuard,
  RateLimitAction,
  type AuthRequest,
} from "../auth/auth.http.js";
import { RbacService } from "../rbac/rbac.service.js";
import { AUTH_DB_HANDLE, AUTH_RBAC_SERVICE } from "../auth/auth.tokens.js";
import type { DbHandle } from "@retro-social/db/client";
import { FORUMS_SERVICE } from "./forums.tokens.js";
import { ForumsService, type ForumViewerContext } from "./forums.service.js";

@Controller("forums")
@UseFilters(AuthHttpExceptionFilter)
export class ForumsController {
  constructor(
    @Inject(FORUMS_SERVICE) private readonly forumsService: ForumsService,
    @Inject(AUTH_RBAC_SERVICE) private readonly rbacService: RbacService,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
  ) {}

  private async buildViewer(req: AuthRequest): Promise<ForumViewerContext> {
    const userId = req.authSession?.userId ?? null;
    if (!userId) {
      return { userId: null, isStaff: false };
    }
    const snap = await this.rbacService.getLiveAuthorizationSnapshot(this.dbHandle.db, userId);
    return {
      userId,
      isStaff: snap.isStaff,
      permissions: snap.permissions,
    };
  }

  @Get()
  @UseGuards(OptionalAuthSessionGuard)
  async getIndex(@Req() req: AuthRequest) {
    return this.forumsService.getForumIndex(await this.buildViewer(req));
  }

  @Get("emoticons")
  async getEmoticons() {
    return this.forumsService.listEmoticons();
  }

  @Get("recent")
  @UseGuards(OptionalAuthSessionGuard)
  async getRecent(
    @Req() req: AuthRequest,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.forumsService.getRecentTopics(
      { page: Number(page) || 1, limit: Number(limit) || 25 },
      await this.buildViewer(req),
    );
  }

  @Get("unanswered")
  @UseGuards(OptionalAuthSessionGuard)
  async getUnanswered(
    @Req() req: AuthRequest,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.forumsService.getUnansweredTopics(
      { page: Number(page) || 1, limit: Number(limit) || 25 },
      await this.buildViewer(req),
    );
  }

  @Get("search")
  @UseGuards(OptionalAuthSessionGuard, AuthRateLimitGuard)
  @RateLimitAction("forum_search")
  async search(
    @Req() req: AuthRequest,
    @Query("q") q?: string,
    @Query("forumSlug") forumSlug?: string,
    @Query("authorUsername") authorUsername?: string,
    @Query("status") status?: string,
    @Query("replyFilter") replyFilter?: string,
    @Query("titlesOnly") titlesOnly?: string,
    @Query("includeReplies") includeReplies?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.forumsService.searchForums(
      {
        q,
        forumSlug,
        authorUsername,
        status,
        replyFilter,
        titlesOnly: titlesOnly === "true",
        includeReplies: includeReplies !== "false",
        page: Number(page) || 1,
        limit: Number(limit) || 20,
      },
      await this.buildViewer(req),
    );
  }

  @Get("me/activity")
  @UseGuards(AuthSessionGuard)
  async getMyActivity(@Req() req: AuthRequest, @Query("tab") tab?: string) {
    const validTabs = new Set([
      "created",
      "participated",
      "subscribed",
      "favorites",
      "drafts",
      "moderation",
    ]);
    const selected = (validTabs.has(tab ?? "") ? tab : "created") as
      "created" | "participated" | "subscribed" | "favorites" | "drafts" | "moderation";
    return this.forumsService.getMyActivity(
      req.authSession!.userId,
      selected,
      await this.buildViewer(req),
    );
  }

  @Post("preview")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  @HttpCode(HttpStatus.OK)
  async preview(
    @Req() req: AuthRequest,
    @Body()
    body: {
      format: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      mode?: "topic" | "reply" | "signature";
      convertToBbcode?: boolean;
    },
  ) {
    return this.forumsService.previewContent(req.authSession!.userId, body);
  }

  @Get("boards/:slug")
  @UseGuards(OptionalAuthSessionGuard)
  async getBoardTopics(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("sort") sort?: string,
  ) {
    return this.forumsService.getBoardTopics(
      slug,
      { page: Number(page) || 1, limit: Number(limit) || 25, sort },
      await this.buildViewer(req),
    );
  }

  @Post("boards/:slug/read")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async markBoardRead(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.forumsService.markBoardRead(req.authSession!.userId, slug);
  }

  @Post("boards/:slug/subscribe")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async subscribeBoard(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.forumsService.setBoardSubscription(
      req.authSession!.userId,
      slug,
      true,
      await this.buildViewer(req),
    );
  }

  @Delete("boards/:slug/subscribe")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async unsubscribeBoard(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.forumsService.setBoardSubscription(req.authSession!.userId, slug, false);
  }

  @Post("boards/:slug/topics")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createTopic(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body()
    body: {
      title: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      poll?: {
        question: string;
        options: string[];
        allowMultiple?: boolean;
        closesInDays?: number;
      };
    },
  ) {
    return this.forumsService.createTopic(
      req.authSession!.userId,
      slug,
      body,
      await this.buildViewer(req),
    );
  }

  @Get("topics/:id")
  @UseGuards(OptionalAuthSessionGuard)
  async getTopic(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Query("page") page?: string,
    @Query("jump") jump?: "latest" | "unread",
  ) {
    return this.forumsService.getTopicThread(
      id,
      { page: Number(page) || 1, jump },
      await this.buildViewer(req),
    );
  }

  @Patch("topics/:id")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async editTopic(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body()
    body: {
      title?: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      editReason?: string;
    },
  ) {
    return this.forumsService.editTopic(req.authSession!.userId, id, body);
  }

  @Delete("topics/:id")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteTopic(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.deleteTopic(req.authSession!.userId, id);
  }

  @Get("topics/:id/revisions")
  @UseGuards(AuthSessionGuard)
  async getTopicRevisions(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.listTopicRevisions(id, await this.buildViewer(req));
  }

  @Post("topics/:id/read")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async markTopicRead(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() body: { lastReadReplyNumber?: number },
  ) {
    return this.forumsService.markTopicRead(
      req.authSession!.userId,
      id,
      body?.lastReadReplyNumber ?? 0,
    );
  }

  @Post("topics/:id/subscribe")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async subscribeTopic(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.setTopicSubscription(
      req.authSession!.userId,
      id,
      true,
      await this.buildViewer(req),
    );
  }

  @Delete("topics/:id/subscribe")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async unsubscribeTopic(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.setTopicSubscription(req.authSession!.userId, id, false);
  }

  @Post("topics/:id/favorite")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @HttpCode(HttpStatus.OK)
  async favoriteTopic(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.setTopicFavorite(
      req.authSession!.userId,
      id,
      true,
      await this.buildViewer(req),
    );
  }

  @Delete("topics/:id/favorite")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async unfavoriteTopic(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.setTopicFavorite(req.authSession!.userId, id, false);
  }

  @Post("topics/:id/reactions")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  @HttpCode(HttpStatus.OK)
  async reactTopic(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() body: { reactionType: string },
  ) {
    return this.forumsService.setReaction(
      req.authSession!.userId,
      "forum_topic",
      id,
      body.reactionType,
      await this.buildViewer(req),
    );
  }

  @Delete("topics/:id/reactions")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async unreactTopic(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.setReaction(req.authSession!.userId, "forum_topic", id, null);
  }

  @Post("topics/:id/poll/vote")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  @HttpCode(HttpStatus.OK)
  async votePoll(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() body: { optionIds: string[] },
  ) {
    return this.forumsService.votePoll(
      req.authSession!.userId,
      id,
      body.optionIds,
      await this.buildViewer(req),
    );
  }

  @Post("topics/:id/replies")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createReply(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body()
    body: {
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      parentReplyId?: string;
      quotes?: Array<{
        sourceType: "topic" | "reply";
        sourceId: string;
        excerptText: string;
        quoteDepth?: number;
      }>;
    },
  ) {
    return this.forumsService.createReply(
      req.authSession!.userId,
      id,
      body,
      await this.buildViewer(req),
    );
  }

  @Delete("replies/:id")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteReply(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.deleteReply(req.authSession!.userId, id);
  }

  @Post("replies/:id/reactions")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  @HttpCode(HttpStatus.OK)
  async reactReply(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() body: { reactionType: string },
  ) {
    return this.forumsService.setReaction(
      req.authSession!.userId,
      "forum_reply",
      id,
      body.reactionType,
      await this.buildViewer(req),
    );
  }

  @Delete("replies/:id/reactions")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async unreactReply(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.setReaction(req.authSession!.userId, "forum_reply", id, null);
  }

  @Get("drafts")
  @UseGuards(AuthSessionGuard)
  async listDrafts(@Req() req: AuthRequest) {
    return this.forumsService.listDrafts(req.authSession!.userId);
  }

  @Post("drafts")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async saveDraft(
    @Req() req: AuthRequest,
    @Body()
    body: {
      id?: string;
      draftKind: "topic" | "reply";
      forumId?: string;
      topicId?: string;
      title?: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      pollDraftJson?: Record<string, unknown> | null;
    },
  ) {
    return this.forumsService.saveDraft(req.authSession!.userId, body);
  }

  @Delete("drafts/:id")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteDraft(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.forumsService.deleteDraft(req.authSession!.userId, id);
  }

  @Get("me/signature")
  @UseGuards(AuthSessionGuard)
  async getSignature(@Req() req: AuthRequest) {
    return this.forumsService.getMySignature(req.authSession!.userId);
  }

  @Put("me/signature")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async upsertSignature(
    @Req() req: AuthRequest,
    @Body()
    body: {
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaId?: string | null;
    },
  ) {
    return this.forumsService.upsertMySignature(req.authSession!.userId, body);
  }

  @Delete("me/signature")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async deleteSignature(@Req() req: AuthRequest) {
    return this.forumsService.deleteMySignature(req.authSession!.userId);
  }

  @Post("reports")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportContent(
    @Req() req: AuthRequest,
    @Body()
    body: {
      targetType: "forum_topic" | "forum_reply" | "forum_signature";
      targetId: string;
      reasonCategory: string;
      details?: string;
    },
  ) {
    return this.forumsService.reportForumContent(
      req.authSession!.userId,
      body,
      await this.buildViewer(req),
    );
  }
}
