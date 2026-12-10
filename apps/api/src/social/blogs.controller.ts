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
import { BLOGS_SERVICE, SOCIAL_FEED_SERVICE } from "./social.tokens.js";
import { BlogsService, type BlogDiscoveryTab, type BlogTimeframe } from "./blogs.service.js";
import { SocialFeedService } from "./social-feed.service.js";

const uuidSchema = z.string().uuid();
const visibilitySchema = z.enum(["public", "friends_only", "private"]);
const commentPolicySchema = z.enum(["everyone", "friends_only", "off"]);

const draftSchema = z
  .object({
    blogId: z.string().uuid().nullable().optional(),
    title: z.string().max(180).optional(),
    categoryId: z.string().uuid().nullable().optional(),
    rawHtml: z
      .string()
      .max(128 * 1024)
      .optional(),
    moodText: z.string().max(80).nullable().optional(),
    coverMediaId: z.string().uuid().nullable().optional(),
    visibility: visibilitySchema.optional(),
    commentPolicy: commentPolicySchema.optional(),
    tags: z.array(z.string().max(40)).max(8).optional(),
    scheduledPublishAt: z.string().datetime().nullable().optional(),
  })
  .strict();

const createBlogSchema = z
  .object({
    title: z.string().min(2).max(180),
    categorySlugOrId: z.string().min(1).max(100),
    bodyHtml: z
      .string()
      .min(1)
      .max(128 * 1024),
    moodText: z.string().max(80).nullable().optional(),
    coverMediaId: z.string().uuid().nullable().optional(),
    visibility: visibilitySchema.default("public"),
    commentPolicy: commentPolicySchema.optional(),
    tags: z.array(z.string().max(40)).max(8).optional(),
    hashtags: z.array(z.string().max(40)).max(8).optional(),
    scheduledPublishAt: z.string().datetime().nullable().optional(),
    draftId: z.string().uuid().nullable().optional(),
  })
  .strict();

const editBlogSchema = z
  .object({
    title: z.string().min(2).max(180).optional(),
    categorySlugOrId: z.string().min(1).max(100).optional(),
    bodyHtml: z
      .string()
      .min(1)
      .max(128 * 1024)
      .optional(),
    moodText: z.string().max(80).nullable().optional(),
    coverMediaId: z.string().uuid().nullable().optional(),
    visibility: visibilitySchema.optional(),
    commentPolicy: commentPolicySchema.optional(),
    tags: z.array(z.string().max(40)).max(8).optional(),
    hashtags: z.array(z.string().max(40)).max(8).optional(),
  })
  .strict();

const readingSignalSchema = z
  .object({
    completionBucket: z.enum(["lt25", "mid25_75", "gt75"]),
    dwellSeconds: z.number().min(0).max(1_800),
  })
  .strict();

const preferencesSchema = z
  .object({
    personalizationOptOut: z.boolean().optional(),
    excludedCategoryIds: z.array(z.string().uuid()).max(41).optional(),
    preferredCategoryIds: z.array(z.string().uuid()).max(41).optional(),
    mutedAuthorIds: z.array(z.string().uuid()).max(200).optional(),
  })
  .strict();

const reportSchema = z
  .object({
    reasonCategory: z.string().min(2).max(64),
    details: z.string().max(1_000).optional(),
  })
  .strict();

@Controller()
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class BlogsController {
  constructor(
    @Inject(BLOGS_SERVICE) private readonly blogsService: BlogsService,
    @Inject(SOCIAL_FEED_SERVICE) private readonly socialFeedService: SocialFeedService,
  ) {}

  @Get("blogs/categories")
  async listCategories() {
    return this.blogsService.listCategories();
  }

  @Get("blogs/drafts")
  @UseGuards(AuthSessionGuard)
  async listDrafts(@Req() req: AuthRequest) {
    return this.blogsService.listDrafts(req.authSession!);
  }

  @Post("blogs/drafts")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createDraft(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.blogsService.createDraft(req.authSession!, draftSchema.parse(body));
  }

  @Put("blogs/drafts/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async updateDraft(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.blogsService.updateDraft(
      req.authSession!,
      uuidSchema.parse(id),
      draftSchema.parse(body),
    );
  }

  @Delete("blogs/drafts/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async deleteDraft(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.deleteDraft(req.authSession!, uuidSchema.parse(id));
  }

  @Get("blogs")
  @UseGuards(OptionalAuthSessionGuard)
  async listBlogs(
    @Req() req: AuthRequest,
    @Query("tab") tab?: string,
    @Query("timeframe") timeframe?: string,
    @Query("category") category?: string,
    @Query("author") authorUsername?: string,
    @Query("q") q?: string,
    @Query("page") pageRaw?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const allowedTabs: BlogDiscoveryTab[] = [
      "top",
      "recent",
      "rising",
      "featured",
      "for_you",
      "subscriptions",
      "my_blogs",
      "saved",
      "drafts",
    ];
    const safeTab: BlogDiscoveryTab = allowedTabs.includes(tab as BlogDiscoveryTab)
      ? (tab as BlogDiscoveryTab)
      : "top";
    const allowedTimeframes: BlogTimeframe[] = ["24h", "7d", "30d", "all"];
    const safeTimeframe: BlogTimeframe = allowedTimeframes.includes(timeframe as BlogTimeframe)
      ? (timeframe as BlogTimeframe)
      : "7d";
    const page = pageRaw ? Number(pageRaw) : 1;
    const limit = limitRaw ? Number(limitRaw) : 15;

    return this.blogsService.listBlogs(req.authSession ?? null, {
      tab: safeTab,
      timeframe: safeTimeframe,
      category,
      authorUsername,
      q,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 15,
    });
  }

  @Post("blogs")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createBlog(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.blogsService.createBlog(req.authSession!, createBlogSchema.parse(body));
  }

  @Get("blogs/:slugOrId")
  @UseGuards(OptionalAuthSessionGuard)
  async getBlog(@Req() req: AuthRequest, @Param("slugOrId") slugOrId: string) {
    return { blog: await this.blogsService.getBlogBySlugOrId(req.authSession ?? null, slugOrId) };
  }

  @Patch("blogs/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async editBlog(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.blogsService.editBlog(
      req.authSession!,
      uuidSchema.parse(id),
      editBlogSchema.parse(body),
    );
  }

  @Delete("blogs/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async deleteBlog(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.deleteBlog(req.authSession!, uuidSchema.parse(id));
  }

  @Get("blogs/:id/revisions")
  @UseGuards(AuthSessionGuard)
  async listRevisions(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.listRevisions(req.authSession!, uuidSchema.parse(id));
  }

  @Post("blogs/:id/revisions/:revId/restore")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async restoreRevision(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Param("revId") revId: string,
  ) {
    return this.blogsService.restoreRevision(
      req.authSession!,
      uuidSchema.parse(id),
      uuidSchema.parse(revId),
    );
  }

  @Delete("blogs/:id/schedule")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async cancelSchedule(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.cancelSchedule(req.authSession!, uuidSchema.parse(id));
  }

  @Post("blogs/:id/kudos")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async giveKudos(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.giveKudos(req.authSession!, uuidSchema.parse(id));
  }

  @Delete("blogs/:id/kudos")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async removeKudos(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.removeKudos(req.authSession!, uuidSchema.parse(id));
  }

  @Post("blogs/:id/save")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async saveBlog(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.saveBlog(req.authSession!, uuidSchema.parse(id));
  }

  @Delete("blogs/:id/save")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async unsaveBlog(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.blogsService.unsaveBlog(req.authSession!, uuidSchema.parse(id));
  }

  @Post("blogs/:id/reading-signal")
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalAuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("unauthenticated")
  @RateLimitAction("social_read_signal")
  async recordReadingSignal(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const anonKey = `${req.ip ?? ""}:${String(req.headers["user-agent"] ?? "").slice(0, 120)}`;
    return this.blogsService.recordReadingSignal(
      req.authSession ?? null,
      uuidSchema.parse(id),
      readingSignalSchema.parse(body),
      new Date(),
      anonKey,
    );
  }

  @Post("blogs/:id/report")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportBlog(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reportSchema.parse(body);
    return this.socialFeedService.reportSocialContent(req.authSession!, {
      targetType: "blog_entry",
      targetId: uuidSchema.parse(id),
      ...parsed,
    });
  }

  @Post("authors/:userId/subscribe")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async subscribeAuthor(@Req() req: AuthRequest, @Param("userId") userId: string) {
    return this.blogsService.subscribeAuthor(req.authSession!, uuidSchema.parse(userId));
  }

  @Delete("authors/:userId/subscribe")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async unsubscribeAuthor(@Req() req: AuthRequest, @Param("userId") userId: string) {
    return this.blogsService.unsubscribeAuthor(req.authSession!, uuidSchema.parse(userId));
  }

  @Get("me/blog-subscriptions")
  @UseGuards(AuthSessionGuard)
  async listSubscriptions(@Req() req: AuthRequest) {
    return this.blogsService.listSubscriptions(req.authSession!);
  }

  @Get("me/blog-preferences")
  @UseGuards(AuthSessionGuard)
  async getPreferences(@Req() req: AuthRequest) {
    return this.blogsService.getBlogPreferences(req.authSession!);
  }

  @Patch("me/blog-preferences")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async updatePreferences(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.blogsService.updateBlogPreferences(req.authSession!, preferencesSchema.parse(body));
  }
}
