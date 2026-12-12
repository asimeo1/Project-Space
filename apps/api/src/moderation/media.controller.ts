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
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ALLOWED_UPLOAD_MIME_TYPES, MEDIA_VISIBILITY_SCOPES } from "@retro-social/moderation";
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
import { MediaQuarantineService } from "./media-quarantine.service.js";
import {
  MaintenanceEnforcementGuard,
  RequireMaintenanceOpen,
} from "../admin/phase12/maintenance-gate.js";
import { MEDIA_QUARANTINE_SERVICE } from "./moderation.tokens.js";

const uuidParamSchema = z.string().uuid();

const ALLOWED_ASSET_PURPOSES = [
  "general",
  "profile_avatar",
  "profile_banner",
  "studio_asset",
  "post_image",
  "blog_cover",
  "blog_inline",
  "bulletin_image",
] as const;

const initiateUploadSchema = z
  .object({
    declaredMime: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
    declaredSizeBytes: z.number().int().positive().max(10_485_760),
    visibilityScope: z.enum(MEDIA_VISIBILITY_SCOPES).optional(),
    assetPurpose: z.enum(ALLOWED_ASSET_PURPOSES).optional(),
  })
  .strict();

const completeUploadSchema = z
  .object({
    syntheticHintText: z.string().max(1000).optional(),
  })
  .strict()
  .optional();

@Controller("media")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class MediaController {
  constructor(
    @Inject(MEDIA_QUARANTINE_SERVICE) private readonly mediaService: MediaQuarantineService,
  ) {}

  @Post("uploads/initiate")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async initiateUpload(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = initiateUploadSchema.parse(body);
    return this.mediaService.initiateUpload(req.authSession!, parsed);
  }

  @Post("uploads/:mediaId/complete")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @RateLimitAction("social_write")
  async completeUpload(
    @Req() req: AuthRequest,
    @Param("mediaId") mediaId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(mediaId);
    const parsed =
      body && Object.keys(body as object).length > 0 ? completeUploadSchema.parse(body) : undefined;
    return this.mediaService.completeUpload(req.authSession!, id, parsed);
  }

  @Get(":mediaId/access")
  @UseGuards(OptionalAuthSessionGuard)
  @RateLimitAction("media_stream")
  async accessApprovedMedia(
    @Req() req: AuthRequest,
    @Param("mediaId") mediaId: string,
    @Query("variant") variant?: "display" | "thumbnail",
  ) {
    const id = uuidParamSchema.parse(mediaId);
    const safeVariant = variant === "thumbnail" ? "thumbnail" : "display";
    return this.mediaService.getApprovedMediaAccess(req.authSession ?? null, id, safeVariant);
  }

  /**
   * P4-REV-01: First-party binary streaming for verified, sanitized, approved media.
   * Consumed by sandboxed profile renders and first-party web views under strict CSP/CORP headers.
   */
  @Get(":mediaId/file")
  @UseGuards(OptionalAuthSessionGuard)
  @RateLimitAction("media_stream")
  async streamApprovedMediaFile(
    @Req() req: AuthRequest,
    @Param("mediaId") mediaId: string,
    @Res() res: Response,
    @Query("variant") variant?: "display" | "thumbnail" | "thumb",
  ) {
    const id = uuidParamSchema.parse(mediaId);
    const safeVariant = variant === "thumbnail" || variant === "thumb" ? "thumbnail" : "display";
    const file = await this.mediaService.getApprovedMediaFile(
      req.authSession ?? null,
      id,
      safeVariant,
    );
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Length", String(file.sizeBytes));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "no-store");
    res.status(HttpStatus.OK).send(file.buffer);
  }
}
