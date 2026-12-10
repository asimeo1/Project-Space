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
  OptionalAuthSessionGuard,
  RateLimitAction,
  type AuthRequest,
} from "../auth/auth.http.js";
import { BULLETINS_NOTIFICATIONS_SERVICE, SOCIAL_FEED_SERVICE } from "./social.tokens.js";
import { BulletinsNotificationsService } from "./bulletins-notifications.service.js";
import { SocialFeedService } from "./social-feed.service.js";

const uuidSchema = z.string().uuid();

const createBulletinSchema = z
  .object({
    subject: z.string().min(2).max(120),
    bodyText: z.string().min(1).max(2_000),
    visibility: z.enum(["public", "friends_only"]).default("friends_only"),
    repliesEnabled: z.boolean().optional(),
    durationHours: z
      .union([z.literal(24), z.literal(48), z.literal(72), z.literal(168)])
      .optional(),
    mediaIds: z.array(z.string().uuid()).max(2).optional(),
  })
  .strict();

const editBulletinSchema = z
  .object({
    subject: z.string().min(2).max(120).optional(),
    bodyText: z.string().min(1).max(2_000).optional(),
    visibility: z.enum(["public", "friends_only"]).optional(),
    repliesEnabled: z.boolean().optional(),
  })
  .strict();

const markReadSchema = z
  .object({
    notificationIds: z.array(z.string().uuid()).max(100).optional(),
    markAll: z.boolean().optional(),
  })
  .strict();

const notificationPrefsSchema = z
  .object({
    notifyComments: z.boolean().optional(),
    notifyReplies: z.boolean().optional(),
    notifyReactions: z.boolean().optional(),
    notifyBlogSubscriptions: z.boolean().optional(),
    notifyBulletins: z.boolean().optional(),
    notifyFriendActivity: z.boolean().optional(),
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
export class BulletinsNotificationsController {
  constructor(
    @Inject(BULLETINS_NOTIFICATIONS_SERVICE)
    private readonly service: BulletinsNotificationsService,
    @Inject(SOCIAL_FEED_SERVICE) private readonly socialFeedService: SocialFeedService,
  ) {}

  @Get("bulletins")
  @UseGuards(OptionalAuthSessionGuard)
  async listBulletins(
    @Req() req: AuthRequest,
    @Query("scope") scope?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const safeScope =
      scope === "public" || scope === "mine" ? scope : req.authSession ? "friends" : "public";
    const limit = limitRaw ? Number(limitRaw) : 25;
    return this.service.listBulletins(
      req.authSession ?? null,
      safeScope,
      Number.isFinite(limit) ? limit : 25,
    );
  }

  @Post("bulletins")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async createBulletin(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.service.createBulletin(req.authSession!, createBulletinSchema.parse(body));
  }

  @Get("bulletins/:id")
  @UseGuards(OptionalAuthSessionGuard)
  async getBulletin(@Req() req: AuthRequest, @Param("id") id: string) {
    return {
      bulletin: await this.service.getBulletinById(req.authSession ?? null, uuidSchema.parse(id)),
    };
  }

  @Patch("bulletins/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async editBulletin(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.service.editBulletin(
      req.authSession!,
      uuidSchema.parse(id),
      editBulletinSchema.parse(body),
    );
  }

  @Delete("bulletins/:id")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async deleteBulletin(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.service.deleteBulletin(req.authSession!, uuidSchema.parse(id));
  }

  @Post("bulletins/:id/read")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async markBulletinRead(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.service.markBulletinRead(req.authSession!, uuidSchema.parse(id));
  }

  @Post("bulletins/:id/report")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_report")
  async reportBulletin(@Req() req: AuthRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reportSchema.parse(body);
    return this.socialFeedService.reportSocialContent(req.authSession!, {
      targetType: "bulletin",
      targetId: uuidSchema.parse(id),
      ...parsed,
    });
  }

  // ==================== NOTIFICATIONS ====================

  @Get("notifications")
  @UseGuards(AuthSessionGuard)
  async listNotifications(@Req() req: AuthRequest, @Query("limit") limitRaw?: string) {
    const limit = limitRaw ? Number(limitRaw) : 30;
    return this.service.listNotifications(req.authSession!, Number.isFinite(limit) ? limit : 30);
  }

  @Post("notifications/read")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async markRead(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.service.markNotificationsRead(req.authSession!, markReadSchema.parse(body));
  }

  @Get("me/notification-preferences")
  @UseGuards(AuthSessionGuard)
  async getNotificationPreferences(@Req() req: AuthRequest) {
    return this.service.getNotificationPreferences(req.authSession!);
  }

  @Patch("me/notification-preferences")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async updateNotificationPreferences(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.service.updateNotificationPreferences(
      req.authSession!,
      notificationPrefsSchema.parse(body),
    );
  }
}
