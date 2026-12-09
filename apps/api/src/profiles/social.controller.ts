import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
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
  type AuthRequest,
} from "../auth/auth.http.js";
import { SOCIAL_GRAPH_SERVICE, USER_REPORT_SERVICE } from "./profiles.tokens.js";
import { MAX_TOP_FRIENDS, SocialGraphService } from "./social-graph.service.js";
import { USER_REPORT_CATEGORIES, UserReportService } from "./user-report.service.js";

const uuidSchema = z.string().uuid();

const sendFriendRequestSchema = z
  .object({
    targetUserId: z.string().uuid(),
  })
  .strict();

const setTopFriendsSchema = z
  .object({
    friendUserIds: z.array(z.string().uuid()).max(MAX_TOP_FRIENDS),
  })
  .strict();

const blockUserSchema = z
  .object({
    reason: z.string().max(240).optional(),
  })
  .strict()
  .optional();

const submitReportSchema = z
  .object({
    targetType: z.enum(["user", "profile"]).default("profile"),
    targetUserId: z.string().uuid(),
    category: z.enum(USER_REPORT_CATEGORIES),
    details: z.string().min(10).max(2000),
  })
  .strict();

@Controller()
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class SocialController {
  constructor(
    @Inject(SOCIAL_GRAPH_SERVICE) private readonly socialGraphService: SocialGraphService,
    @Inject(USER_REPORT_SERVICE) private readonly userReportService: UserReportService,
  ) {}

  @Get("friends")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async getMyFriends(@Req() req: AuthRequest) {
    return this.socialGraphService.getMyFriendsOverview(req.authSession!);
  }

  @Post("friends/requests")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async sendFriendRequest(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = sendFriendRequestSchema.parse(body);
    return this.socialGraphService.sendFriendRequest(req.authSession!, parsed.targetUserId);
  }

  @Post("friends/requests/:id/accept")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async acceptFriendRequest(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialGraphService.respondToFriendRequest(
      req.authSession!,
      uuidSchema.parse(id),
      "accept",
    );
  }

  @Post("friends/requests/:id/reject")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async rejectFriendRequest(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialGraphService.respondToFriendRequest(
      req.authSession!,
      uuidSchema.parse(id),
      "reject",
    );
  }

  @Post("friends/requests/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async cancelFriendRequest(@Req() req: AuthRequest, @Param("id") id: string) {
    return this.socialGraphService.respondToFriendRequest(
      req.authSession!,
      uuidSchema.parse(id),
      "cancel",
    );
  }

  @Delete("friends/:friendUserId")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async removeFriend(@Req() req: AuthRequest, @Param("friendUserId") friendUserId: string) {
    return this.socialGraphService.removeFriend(req.authSession!, uuidSchema.parse(friendUserId));
  }

  @Put("me/top-friends")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async setTopFriends(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = setTopFriendsSchema.parse(body);
    return this.socialGraphService.setTopFriends(req.authSession!, parsed.friendUserIds);
  }

  @Get("favorites")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async listFavorites(@Req() req: AuthRequest) {
    return this.socialGraphService.listFavorites(req.authSession!);
  }

  @Post("favorites/:targetUserId")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async addFavorite(@Req() req: AuthRequest, @Param("targetUserId") targetUserId: string) {
    return this.socialGraphService.addFavorite(req.authSession!, uuidSchema.parse(targetUserId));
  }

  @Delete("favorites/:targetUserId")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async removeFavorite(@Req() req: AuthRequest, @Param("targetUserId") targetUserId: string) {
    return this.socialGraphService.removeFavorite(req.authSession!, uuidSchema.parse(targetUserId));
  }

  @Get("blocks")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async listBlocks(@Req() req: AuthRequest) {
    return this.socialGraphService.listBlocks(req.authSession!);
  }

  @Post("blocks/:targetUserId")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async blockUser(
    @Req() req: AuthRequest,
    @Param("targetUserId") targetUserId: string,
    @Body() body: unknown,
  ) {
    const parsed =
      body && Object.keys(body as object).length > 0 ? blockUserSchema.parse(body) : undefined;
    return this.socialGraphService.blockUser(
      req.authSession!,
      uuidSchema.parse(targetUserId),
      parsed?.reason,
    );
  }

  @Delete("blocks/:targetUserId")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async unblockUser(@Req() req: AuthRequest, @Param("targetUserId") targetUserId: string) {
    return this.socialGraphService.unblockUser(req.authSession!, uuidSchema.parse(targetUserId));
  }

  @Post("reports")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async submitReport(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = submitReportSchema.parse(body);
    return this.userReportService.submitReport(req.authSession!, parsed);
  }
}
