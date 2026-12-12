import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { STANDARD_PROFILE_SECTION_KEYS } from "@retro-social/db";
import { ALLOWED_UPLOAD_MIME_TYPES } from "@retro-social/moderation";
import { SOCIAL_HANDLE_PLATFORMS } from "./profile-validation.js";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { DiscoveryService } from "./discovery.service.js";
import {
  MaintenanceEnforcementGuard,
  RequireMaintenanceOpen,
} from "../admin/phase12/maintenance-gate.js";
import { ProfileService } from "./profile.service.js";
import { DISCOVERY_SERVICE, PROFILE_SERVICE, SOCIAL_GRAPH_SERVICE } from "./profiles.tokens.js";
import { SocialGraphService } from "./social-graph.service.js";

const PROFILE_VISIBILITIES = ["public", "members_only", "friends_only", "private"] as const;
const FRIEND_REQUEST_POLICIES = ["everyone", "friends_of_friends", "none"] as const;

const uuidSchema = z.string().uuid();

const updateProfileSchema = z
  .object({
    displayName: z.string().min(1).max(64).optional(),
    headline: z.string().max(140).nullable().optional(),
    mood: z.string().max(64).nullable().optional(),
    personalQuote: z.string().max(240).nullable().optional(),
    aboutMe: z.string().max(4000).nullable().optional(),
    whoIdLikeToMeet: z.string().max(2000).nullable().optional(),
    sections: z
      .array(
        z
          .object({
            sectionKey: z.enum(STANDARD_PROFILE_SECTION_KEYS),
            bodyText: z.string().max(2000),
          })
          .strict(),
      )
      .max(12)
      .optional(),
    socialHandles: z
      .array(
        z
          .object({
            platform: z.enum(SOCIAL_HANDLE_PLATFORMS),
            handleValue: z.string().max(200),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    assessSynchronously: z.boolean().optional(),
  })
  .strict();

const initiateProfileMediaSchema = z
  .object({
    declaredMime: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
    declaredSizeBytes: z.number().int().positive().max(10_485_760),
  })
  .strict();

const completeProfileMediaSchema = z
  .object({
    mediaId: z.string().uuid(),
    syntheticHintText: z.string().max(1000).optional(),
  })
  .strict();

const updatePrivacySchema = z
  .object({
    profileVisibility: z.enum(PROFILE_VISIBILITIES).optional(),
    discoverableInBrowse: z.boolean().optional(),
    discoverableInSearch: z.boolean().optional(),
    friendRequestPolicy: z.enum(FRIEND_REQUEST_POLICIES).optional(),
    friendsListVisibility: z.enum(PROFILE_VISIBILITIES).optional(),
    showOnlineStatus: z.boolean().optional(),
    showLastOnline: z.boolean().optional(),
    showViewCounter: z.boolean().optional(),
    showcaseEligible: z.boolean().optional(),
    searchEngineIndexingAllowed: z.boolean().optional(),
    socialHandlesPublic: z.boolean().optional(),
    privateMailPolicy: z.enum(["everyone", "friends_only", "none"]).optional(),
    instantMessagePolicy: z.enum(["everyone", "friends_only", "none"]).optional(),
    messageRequestPolicy: z.enum(["everyone", "friends_of_friends", "none"]).optional(),
    groupChatInvitePolicy: z.enum(["everyone", "friends_only", "none"]).optional(),
    communityInvitePolicy: z.enum(["everyone", "friends_only", "none"]).optional(),
    typingIndicatorsEnabled: z.boolean().optional(),
    readReceiptsEnabled: z.boolean().optional(),
    progressionVisibility: z.enum(["public", "members_only", "friends_only", "private"]).optional(),
    leaderboardOptIn: z.boolean().optional(),
    showAchievementsOnProfile: z.boolean().optional(),
  })
  .strict();

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(25).default(20),
});

const browseQuerySchema = paginationQuerySchema.extend({
  sort: z.enum(["newest", "recently_active"]).default("newest"),
  hasAvatar: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => v === "true" || v === "1"),
});

const searchQuerySchema = paginationQuerySchema.extend({
  q: z.string().max(64).default(""),
});

@Controller()
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class ProfilesController {
  constructor(
    @Inject(PROFILE_SERVICE) private readonly profileService: ProfileService,
    @Inject(SOCIAL_GRAPH_SERVICE) private readonly socialGraphService: SocialGraphService,
    @Inject(DISCOVERY_SERVICE) private readonly discoveryService: DiscoveryService,
  ) {}

  @Get("users/:username")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async getPublicProfile(@Req() req: AuthRequest, @Param("username") username: string) {
    return this.profileService.getPublicProfileByUsername(username, req.authSession ?? null);
  }

  @Get("users/:username/friends")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async getUserFriends(
    @Req() req: AuthRequest,
    @Param("username") username: string,
    @Query() query: unknown,
  ) {
    const parsed = paginationQuerySchema.parse(query);
    return this.socialGraphService.getUserFriends(username, req.authSession ?? null, parsed);
  }

  @Get("me/profile")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async getMyProfile(@Req() req: AuthRequest) {
    return this.profileService.getMyProfile(req.authSession!);
  }

  @Patch("me/profile")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async updateMyProfile(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = updateProfileSchema.parse(body);
    return this.profileService.updateMyProfile(req.authSession!, parsed);
  }

  @Post("me/profile/avatar/initiate")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async initiateAvatar(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = initiateProfileMediaSchema.parse(body);
    return this.profileService.initiateProfileMediaUpload(req.authSession!, "avatar", parsed);
  }

  @Post("me/profile/avatar/complete")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async completeAvatar(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = completeProfileMediaSchema.parse(body);
    return this.profileService.completeProfileMediaUpload(
      req.authSession!,
      "avatar",
      uuidSchema.parse(parsed.mediaId),
      parsed.syntheticHintText ? { syntheticHintText: parsed.syntheticHintText } : undefined,
    );
  }

  @Post("me/profile/banner/initiate")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async initiateBanner(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = initiateProfileMediaSchema.parse(body);
    return this.profileService.initiateProfileMediaUpload(req.authSession!, "banner", parsed);
  }

  @Post("me/profile/banner/complete")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async completeBanner(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = completeProfileMediaSchema.parse(body);
    return this.profileService.completeProfileMediaUpload(
      req.authSession!,
      "banner",
      uuidSchema.parse(parsed.mediaId),
      parsed.syntheticHintText ? { syntheticHintText: parsed.syntheticHintText } : undefined,
    );
  }

  @Get("me/privacy")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async getMyPrivacy(@Req() req: AuthRequest) {
    return this.profileService.getMyPrivacy(req.authSession!);
  }

  @Patch("me/privacy")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "private, no-store")
  async updateMyPrivacy(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = updatePrivacySchema.parse(body);
    return this.profileService.updateMyPrivacy(req.authSession!, parsed);
  }

  @Get("browse/members")
  @UseGuards(OptionalAuthSessionGuard)
  async browseMembers(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) reply: Response,
    @Query() query: unknown,
  ) {
    if (req.authSession) {
      reply.setHeader("Cache-Control", "private, no-store");
    }
    const parsed = browseQuerySchema.parse(query);
    return this.discoveryService.browseMembers(req.authSession ?? null, parsed);
  }

  @Get("search/members")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "private, no-store")
  async searchMembers(@Req() req: AuthRequest, @Query() query: unknown) {
    const parsed = searchQuerySchema.parse(query);
    return this.discoveryService.searchMembers(req.authSession ?? null, parsed);
  }

  @Get("landing/showcases")
  @UseGuards(OptionalAuthSessionGuard)
  async getLandingShowcases(@Req() req: AuthRequest, @Res({ passthrough: true }) reply: Response) {
    reply.setHeader("Cache-Control", req.authSession ? "private, no-store" : "public, max-age=30");
    return this.discoveryService.getLandingShowcases(req.authSession ?? null);
  }
}
