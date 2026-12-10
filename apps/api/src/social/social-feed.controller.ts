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
import { z } from "zod";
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
import { SOCIAL_FEED_SERVICE } from "./social.tokens.js";
import { SocialFeedService } from "./social-feed.service.js";

const uuidSchema = z.string().uuid();
const visibilitySchema = z.enum(["public", "friends_only", "private"]);
const reactionSchema = z.object({ reactionType: z.enum(["like", "cool", "vibe", "rad"]) }).strict();

const upsertPostDraftSchema = z
  .object({
    bodyText: z.string().max(3_000),
    moodText: z.string().max(80).nullable().optional(),
    visibility: visibilitySchema,
    commentsEnabled: z.boolean(),
    mediaIds: z.array(z.string().uuid()).max(4).optional(),
  })
  .strict();

const createPostSchema = z
  .object({
    bodyText: z.string().min(1).max(3_000),
    moodText: z.string().max(80).nullable().optional(),
    visibility: visibilitySchema.default("friends_only"),
    commentsEnabled: z.boolean().optional(),
    mediaIds: z.array(z.string().uuid()).max(4).optional(),
  })
  .strict();

const editPostSchema = z
  .object({
    bodyText: z.string().min(1).max(3_000).optional(),
    moodText: z.string().max(80).nullable().optional(),
    visibility: visibilitySchema.optional(),
    commentsEnabled: z.boolean().optional(),
    mediaIds: z.array(z.string().uuid()).max(4).optional(),
  })
  .strict();

const createCommentSchema = z
  .object({
    targetType: z.enum(["post", "blog_entry", "bulletin", "community_layout"]),
    targetId: z.string().uuid(),
    parentCommentId: z.string().uuid().nullable().optional(),
    bodyText: z.string().min(1).max(1_500),
  })
  .strict();

const editCommentSchema = z.object({ bodyText: z.string().min(1).max(1_500) }).strict();

const reportSchema = z
  .object({
    reasonCategory: z.string().min(2).max(64),
    details: z.string().max(1_000).optional(),
  })
  .strict();

@Controller()
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class SocialFeedController {
  constructor(@Inject(SOCIAL_FEED_SERVICE) private readonly socialFeedService: SocialFeedService) {}

  @Get("feed")
  @UseGuards(OptionalAuthSessionGuard)
  async getFeed(
    @Req() req: AuthRequest,
    @Query("tab") tab?: string,
    @Query("cursor") cursor?: string,
    @Query("limit") limitRaw?: string,
    @Query("author") authorUsername?: string,
  ) {
    const safeTab = tab === "friends" || tab === "saved" ? tab : "explore";
    const limit = limitRaw ? Number(limitRaw) : 20;
    return this.socialFeedService.getFeed(req.authSession ?? null, {
      tab: safeTab,
      cursor,
      limit: Number.isFinite(limit) ? limit : 20,
      authorUsername,
    });
  }

  @Get("posts/draft")
  @UseGuards(AuthSessionGuard)
  async getPostDraft(@Req() req: AuthRequest) {
    return this.socialFeedService.getPostDraft(req.authSession!);
  }

  @Put("posts/draft")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async upsertPostDraft(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = upsertPostDraftSchema.parse(body);
    return this.socialFeedService.upsertPostDraft(req.authSession!, parsed);
  }

  @Post("posts")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createPost(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = createPostSchema.parse(body);
    return this.socialFeedService.createPost(req.authSession!, parsed);
  }

  @Get("posts/:id")
  @UseGuards(OptionalAuthSessionGuard)
  async getPost(@Req() req: AuthRequest, @Param("id") id: string) {
    return {
      post: await this.socialFeedService.getPostById(req.authSession ?? null, uuidSchema.parse(id)),
    };
  }

  @Patch("posts/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async editPost(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.socialFeedService.editPost(
      req.authSession!,
      uuidSchema.parse(id),
      editPostSchema.parse(body),
    );
  }

  @Delete("posts/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async deletePost(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.deletePost(req.authSession!, uuidSchema.parse(id));
  }

  @Post("posts/:id/reactions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async reactPost(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reactionSchema.parse(body);
    return this.socialFeedService.setPostReaction(
      req.authSession!,
      uuidSchema.parse(id),
      parsed.reactionType,
    );
  }

  @Delete("posts/:id/reactions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async unreactPost(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.removePostReaction(req.authSession!, uuidSchema.parse(id));
  }

  @Post("posts/:id/save")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async savePost(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.savePost(req.authSession!, uuidSchema.parse(id));
  }

  @Delete("posts/:id/save")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async unsavePost(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.unsavePost(req.authSession!, uuidSchema.parse(id));
  }

  @Post("posts/:id/report")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportPost(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reportSchema.parse(body);
    return this.socialFeedService.reportSocialContent(req.authSession!, {
      targetType: "post",
      targetId: uuidSchema.parse(id),
      ...parsed,
    });
  }

  // ==================== COMMENTS ====================

  @Get("comments")
  @UseGuards(OptionalAuthSessionGuard)
  async listComments(
    @Req() req: AuthRequest,
    @Query("targetType") targetType?: string,
    @Query("targetId") targetId?: string,
  ) {
    const safeType = z
      .enum(["post", "blog_entry", "bulletin", "community_layout"])
      .parse(targetType);
    const safeId = uuidSchema.parse(targetId);
    return this.socialFeedService.listComments(req.authSession ?? null, safeType, safeId);
  }

  @Post("comments")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createComment(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.socialFeedService.createComment(req.authSession!, createCommentSchema.parse(body));
  }

  @Patch("comments/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async editComment(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = editCommentSchema.parse(body);
    return this.socialFeedService.editComment(
      req.authSession!,
      uuidSchema.parse(id),
      parsed.bodyText,
    );
  }

  @Delete("comments/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async deleteComment(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.deleteOrHideComment(
      req.authSession!,
      uuidSchema.parse(id),
      "delete",
    );
  }

  @Post("comments/:id/hide")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async hideComment(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.deleteOrHideComment(
      req.authSession!,
      uuidSchema.parse(id),
      "hide",
    );
  }

  @Post("comments/:id/reactions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async reactComment(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reactionSchema.parse(body);
    return this.socialFeedService.setCommentReaction(
      req.authSession!,
      uuidSchema.parse(id),
      parsed.reactionType,
    );
  }

  @Delete("comments/:id/reactions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async unreactComment(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialFeedService.removeCommentReaction(req.authSession!, uuidSchema.parse(id));
  }

  @Post("comments/:id/report")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportComment(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reportSchema.parse(body);
    return this.socialFeedService.reportSocialContent(req.authSession!, {
      targetType: "comment",
      targetId: uuidSchema.parse(id),
      ...parsed,
    });
  }

  // ==================== HASHTAGS & SOCIAL SEARCH ====================

  @Get("hashtags/:tag")
  @UseGuards(OptionalAuthSessionGuard)
  @RateLimitAction("social_search")
  async getHashtagFeed(@Req() req: AuthRequest, @Param("tag") tag: string) {
    return this.socialFeedService.getHashtagFeed(req.authSession ?? null, tag);
  }

  @Get("search/posts")
  @UseGuards(OptionalAuthSessionGuard)
  @RateLimitAction("social_search")
  async searchPosts(
    @Req() req: AuthRequest,
    @Query("q") q = "",
    @Query("limit") limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 20;
    return this.socialFeedService.searchPosts(
      req.authSession ?? null,
      q,
      Number.isFinite(limit) ? limit : 20,
    );
  }

  @Get("search/blogs")
  @UseGuards(OptionalAuthSessionGuard)
  @RateLimitAction("social_search")
  async searchBlogs(
    @Req() req: AuthRequest,
    @Query("q") q = "",
    @Query("limit") limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 20;
    return this.socialFeedService.searchBlogs(
      req.authSession ?? null,
      q,
      Number.isFinite(limit) ? limit : 20,
    );
  }

  @Get("search/hashtags")
  @RateLimitAction("social_search")
  async searchHashtags(@Query("q") q = "", @Query("limit") limitRaw?: string) {
    const limit = limitRaw ? Number(limitRaw) : 20;
    return this.socialFeedService.searchHashtags(q, Number.isFinite(limit) ? limit : 20);
  }
}
