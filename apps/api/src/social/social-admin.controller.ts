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
import { z } from "zod";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  RateLimitAction,
  type AuthRequest,
} from "../auth/auth.http.js";
import type { RbacRequestContext } from "../rbac/rbac.service.js";
import { SOCIAL_ADMIN_SERVICE } from "./social.tokens.js";
import { SocialAdminService } from "./social-admin.service.js";

const uuidSchema = z.string().uuid();

const moderateContentSchema = z
  .object({
    action: z.enum(["remove", "quarantine", "restore"]),
    reason: z.string().min(3).max(500),
    caseId: z.string().uuid().nullable().optional(),
  })
  .strict();

const hashtagStatusSchema = z
  .object({
    status: z.enum(["active", "restricted", "blocked"]),
    reason: z.string().min(3).max(500),
  })
  .strict();

const moderateBulletinSchema = z
  .object({
    action: z.enum(["remove", "quarantine", "expire", "restore"]),
    reason: z.string().min(3).max(500),
    caseId: z.string().uuid().nullable().optional(),
  })
  .strict();

const overrideBlogSchema = z
  .object({
    decision: z.enum([
      "approve_discoverable",
      "limit_promotion",
      "reject_spam",
      "quarantine_safety",
      "remove",
    ]),
    reason: z.string().min(3).max(500),
    caseId: z.string().uuid().nullable().optional(),
  })
  .strict();

const activateConfigSchema = z
  .object({
    notes: z.string().min(3).max(400).default("Activated via admin rollback"),
  })
  .strict();

const qualityConfigSchema = z
  .object({
    weightSubstance: z.number().int().min(0).max(100),
    weightCoherence: z.number().int().min(0).max(100),
    weightOriginality: z.number().int().min(0).max(100),
    weightCategoryRelevance: z.number().int().min(0).max(100),
    weightTitleConsistency: z.number().int().min(0).max(100),
    weightReaderValue: z.number().int().min(0).max(100),
    weightSpamFree: z.number().int().min(0).max(100),
    discoverableMinScore: z.number().int().min(0).max(100),
    limitedMinScore: z.number().int().min(0).max(100),
    reviewConfidenceMin: z.number().min(0).max(1),
    burstLimitPerHour: z.number().int().min(1).max(100),
    notes: z.string().min(3).max(400),
  })
  .strict();

const rankingConfigSchema = z
  .object({
    weightQuality: z.number().int().min(0).max(100),
    weightEngagement: z.number().int().min(0).max(100),
    weightReading: z.number().int().min(0).max(100),
    weightRecency: z.number().int().min(0).max(100),
    weightAuthorReliability: z.number().int().min(0).max(100),
    weightNewAuthorDiscovery: z.number().int().min(0).max(100),
    notes: z.string().min(3).max(400),
  })
  .strict();

const resolveFraudSchema = z
  .object({
    status: z.enum(["confirmed_fraud", "dismissed"]),
    notes: z.string().min(3).max(400),
  })
  .strict();

const featureBlogSchema = z
  .object({
    blogId: z.string().uuid(),
    badgeLabel: z.string().min(2).max(40).optional(),
    priority: z.number().int().min(0).max(1000).optional(),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .strict();

const updateCategorySchema = z
  .object({
    description: z.string().max(300).optional(),
    isActive: z.boolean().optional(),
    qualityProfileKey: z
      .enum([
        "creative_short_form",
        "personal_journal",
        "technical_guide",
        "discussion",
        "lifestyle",
        "announcement",
      ])
      .optional(),
  })
  .strict();

function reqCtx(req: AuthRequest): RbacRequestContext {
  return {
    ip: req.ip ?? "127.0.0.1",
    countryApprox: null,
    requestId: req.requestId ?? "req-social-admin",
  };
}

@Controller("admin")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard, AuthSessionGuard)
export class SocialAdminController {
  constructor(@Inject(SOCIAL_ADMIN_SERVICE) private readonly adminService: SocialAdminService) {}

  // ==================== SOCIAL CONTENT & HASHTAGS ====================

  @Get("content/overview")
  async contentOverview(@Req() req: AuthRequest) {
    return this.adminService.getSocialContentOverview(req.authSession!, reqCtx(req));
  }

  @Post("content/posts/:id/moderate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async moderatePost(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = moderateContentSchema.parse(body);
    return this.adminService.moderatePostOrComment(req.authSession!, reqCtx(req), {
      targetType: "post",
      targetId: uuidSchema.parse(id),
      ...parsed,
    });
  }

  @Post("content/comments/:id/moderate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async moderateComment(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = moderateContentSchema.parse(body);
    return this.adminService.moderatePostOrComment(req.authSession!, reqCtx(req), {
      targetType: "comment",
      targetId: uuidSchema.parse(id),
      ...parsed,
    });
  }

  @Patch("content/hashtags/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async updateHashtag(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.adminService.updateHashtagStatus(
      req.authSession!,
      reqCtx(req),
      uuidSchema.parse(id),
      hashtagStatusSchema.parse(body),
    );
  }

  // ==================== BULLETINS ADMIN ====================

  @Get("bulletins")
  async listBulletins(@Req() req: AuthRequest) {
    return this.adminService.listAdminBulletins(req.authSession!, reqCtx(req));
  }

  @Post("bulletins/:id/moderate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async moderateBulletin(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.adminService.moderateBulletin(
      req.authSession!,
      reqCtx(req),
      uuidSchema.parse(id),
      moderateBulletinSchema.parse(body),
    );
  }

  // ==================== DEDICATED 13-VIEW BLOGS ADMIN ====================

  @Get("blogs/overview")
  async blogsOverview(@Req() req: AuthRequest) {
    return this.adminService.getBlogsOverview(req.authSession!, reqCtx(req));
  }

  @Get("blogs/list")
  async listBlogs(@Req() req: AuthRequest, @Query("filter") filter?: string) {
    const safeFilter =
      filter === "review_queue" ||
      filter === "spam_queue" ||
      filter === "scheduled" ||
      filter === "official"
        ? filter
        : "all";
    return this.adminService.listAdminBlogs(req.authSession!, reqCtx(req), safeFilter);
  }

  @Post("blogs/:id/review")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async overrideBlog(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.adminService.overrideBlogDecision(
      req.authSession!,
      reqCtx(req),
      uuidSchema.parse(id),
      overrideBlogSchema.parse(body),
    );
  }

  @Get("blogs/quality-assessments")
  async qualityAssessments(@Req() req: AuthRequest, @Query("blogId") blogId?: string) {
    return this.adminService.listQualityAssessments(
      req.authSession!,
      reqCtx(req),
      blogId ? uuidSchema.parse(blogId) : undefined,
    );
  }

  @Get("blogs/quality-configs")
  async listQualityConfigs(@Req() req: AuthRequest) {
    return this.adminService.listQualityConfigs(req.authSession!, reqCtx(req));
  }

  @Post("blogs/quality-configs")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createQualityConfig(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.adminService.createAndActivateQualityConfig(
      req.authSession!,
      reqCtx(req),
      qualityConfigSchema.parse(body),
    );
  }

  @Post("blogs/quality-configs/:version/activate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async activateQualityConfig(
    @Req() req: AuthRequest,
    @Param("version") versionRaw: string,
    @Body() body: unknown,
  ) {
    const version = z.coerce.number().int().positive().parse(versionRaw);
    const parsed =
      body && Object.keys(body as object).length > 0
        ? activateConfigSchema.parse(body)
        : { notes: "Activated via admin rollback" };
    return this.adminService.activateQualityConfigVersion(
      req.authSession!,
      reqCtx(req),
      version,
      parsed.notes,
    );
  }

  @Get("blogs/ranking-configs")
  async listRankingConfigs(@Req() req: AuthRequest) {
    return this.adminService.listRankingConfigs(req.authSession!, reqCtx(req));
  }

  @Post("blogs/ranking-configs")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createRankingConfig(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.adminService.createAndActivateRankingConfig(
      req.authSession!,
      reqCtx(req),
      rankingConfigSchema.parse(body),
    );
  }

  @Post("blogs/ranking-configs/:version/activate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async activateRankingConfig(
    @Req() req: AuthRequest,
    @Param("version") versionRaw: string,
    @Body() body: unknown,
  ) {
    const version = z.coerce.number().int().positive().parse(versionRaw);
    const parsed =
      body && Object.keys(body as object).length > 0
        ? activateConfigSchema.parse(body)
        : { notes: "Activated via admin rollback" };
    return this.adminService.activateRankingConfigVersion(
      req.authSession!,
      reqCtx(req),
      version,
      parsed.notes,
    );
  }

  @Get("blogs/fraud-signals")
  async listFraudSignals(@Req() req: AuthRequest) {
    return this.adminService.listFraudSignals(req.authSession!, reqCtx(req));
  }

  @Post("blogs/fraud-signals/:id/resolve")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async resolveFraud(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.adminService.resolveFraudSignal(
      req.authSession!,
      reqCtx(req),
      uuidSchema.parse(id),
      resolveFraudSchema.parse(body),
    );
  }

  @Get("blogs/featured")
  async listFeatured(@Req() req: AuthRequest) {
    return this.adminService.listFeaturedBlogs(req.authSession!, reqCtx(req));
  }

  @Post("blogs/featured")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async featureBlog(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.adminService.featureBlog(
      req.authSession!,
      reqCtx(req),
      featureBlogSchema.parse(body),
    );
  }

  @Delete("blogs/featured/:blogId")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async unfeatureBlog(@Req() req: AuthRequest, @Param("blogId") blogId: string) {
    return this.adminService.unfeatureBlog(req.authSession!, reqCtx(req), uuidSchema.parse(blogId));
  }

  @Get("blogs/categories")
  async listAdminCategories(@Req() req: AuthRequest) {
    return this.adminService.listAdminCategories(req.authSession!, reqCtx(req));
  }

  @Patch("blogs/categories/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateCategory(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.adminService.updateCategory(
      req.authSession!,
      reqCtx(req),
      uuidSchema.parse(id),
      updateCategorySchema.parse(body),
    );
  }

  @Get("blogs/analytics")
  async blogsAnalytics(@Req() req: AuthRequest) {
    return this.adminService.getBlogsAnalyticsAndAudit(req.authSession!, reqCtx(req));
  }
}
