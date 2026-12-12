import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "./phase11-common.js";
import { SEO_ADMIN_SERVICE } from "./phase11.tokens.js";
import { SEO_ROBOTS_DIRECTIVES, SeoAdminService } from "./seo-admin.service.js";

const settingsFields = {
  defaultTitleTemplate: z.string().trim().min(3).max(200),
  defaultDescription: z.string().trim().min(10).max(320),
  defaultOgImagePath: z.string().trim().max(300).nullable().optional(),
  robotsTxt: z.string().max(4000).optional(),
  sitemapEnabled: z.boolean().optional(),
  indexPublicProfiles: z.boolean().optional(),
  indexPublicBlogs: z.boolean().optional(),
  indexPublicForums: z.boolean().optional(),
  // Only `true` is ever accepted; the service additionally hard-codes enforcement.
  forceNoindexMinors: z.literal(true).optional(),
  forceNoindexPrivate: z.literal(true).optional(),
};

const createDraftSchema = z
  .object({ versionTag: z.string().trim().min(3).max(64), ...settingsFields })
  .strict();

const updateDraftSchema = z
  .object({
    defaultTitleTemplate: settingsFields.defaultTitleTemplate.optional(),
    defaultDescription: settingsFields.defaultDescription.optional(),
    defaultOgImagePath: settingsFields.defaultOgImagePath,
    robotsTxt: settingsFields.robotsTxt,
    sitemapEnabled: settingsFields.sitemapEnabled,
    indexPublicProfiles: settingsFields.indexPublicProfiles,
    indexPublicBlogs: settingsFields.indexPublicBlogs,
    indexPublicForums: settingsFields.indexPublicForums,
    forceNoindexMinors: settingsFields.forceNoindexMinors,
    forceNoindexPrivate: settingsFields.forceNoindexPrivate,
  })
  .strict();

const activateSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

const overrideFields = {
  title: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(320).nullable().optional(),
  canonicalPath: z.string().trim().max(200).nullable().optional(),
  ogTitle: z.string().trim().max(120).nullable().optional(),
  ogDescription: z.string().trim().max(320).nullable().optional(),
  robotsDirective: z.enum(SEO_ROBOTS_DIRECTIVES).optional(),
  indexingAllowed: z.boolean().optional(),
};

const createOverrideSchema = z
  .object({ pathPattern: z.string().trim().min(1).max(200), ...overrideFields })
  .strict();
const updateOverrideSchema = z.object({ ...overrideFields }).strict();

@Controller("admin/seo")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class SeoAdminController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(SEO_ADMIN_SERVICE) private readonly service: SeoAdminService,
  ) {}

  @Get("settings")
  @RequirePermission("seo.manage")
  async listSettings(@Req() req: RbacRequest) {
    return this.service.listSettings(req.authSession!, buildPhase11Ctx(req, this.config));
  }

  @Post("settings")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("seo.manage")
  async createDraft(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.createDraft(
      req.authSession!,
      parseBody(createDraftSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Patch("settings/:settingsId")
  @AdminMutation()
  @RequirePermission("seo.manage")
  async updateDraft(
    @Req() req: RbacRequest,
    @Param("settingsId") settingsId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateDraft(
      req.authSession!,
      parseUuidParam(settingsId, "INVALID_SETTINGS_ID"),
      parseBody(updateDraftSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("settings/:settingsId/activate")
  @AdminMutation()
  @RequirePermission("seo.manage", { requireStepUp: true })
  async activate(
    @Req() req: RbacRequest,
    @Param("settingsId") settingsId: string,
    @Body() body: unknown,
  ) {
    return this.service.activateSettings(
      req.authSession!,
      parseUuidParam(settingsId, "INVALID_SETTINGS_ID"),
      parseBody(activateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get("overrides")
  @RequirePermission("seo.manage")
  async listOverrides(@Req() req: RbacRequest) {
    return this.service.listOverrides(req.authSession!, buildPhase11Ctx(req, this.config));
  }

  @Post("overrides")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("seo.manage")
  async createOverride(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.createOverride(
      req.authSession!,
      parseBody(createOverrideSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Patch("overrides/:overrideId")
  @AdminMutation()
  @RequirePermission("seo.manage")
  async updateOverride(
    @Req() req: RbacRequest,
    @Param("overrideId") overrideId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateOverride(
      req.authSession!,
      parseUuidParam(overrideId, "INVALID_OVERRIDE_ID"),
      parseBody(updateOverrideSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Delete("overrides/:overrideId")
  @AdminMutation()
  @RequirePermission("seo.manage")
  async deleteOverride(@Req() req: RbacRequest, @Param("overrideId") overrideId: string) {
    return this.service.deleteOverride(
      req.authSession!,
      parseUuidParam(overrideId, "INVALID_OVERRIDE_ID"),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get("sitemap-preview")
  @RequirePermission("seo.manage")
  async previewSitemap(@Req() req: RbacRequest, @Query("limit") limit?: string) {
    return this.service.previewSitemapCandidates(
      req.authSession!,
      { limit: parseOptionalInt(limit) },
      buildPhase11Ctx(req, this.config),
    );
  }
}
