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
  Query,
  Req,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { compileCanonicalModuleCss } from "@retro-social/moderation";
import { PORTFOLIO_DISCIPLINE_LABELS, PROFILE_MODULE_REGISTRY } from "@retro-social/shared";
import {
  MaintenanceEnforcementGuard,
  RequireMaintenanceOpen,
} from "../admin/phase12/maintenance-gate.js";
import { StudioAssetsService } from "./studio-assets.service.js";
import { StudioService } from "./studio.service.js";
import { STUDIO_ASSETS_SERVICE, STUDIO_SERVICE } from "./studio.tokens.js";

@Controller()
@UseFilters(AuthHttpExceptionFilter)
export class StudioController {
  constructor(
    @Inject(STUDIO_SERVICE) private readonly studioService: StudioService,
    @Inject(STUDIO_ASSETS_SERVICE) private readonly assetsService: StudioAssetsService,
  ) {}

  @Get("profile/studio/state")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getStudioState(@Req() req: AuthRequest) {
    return this.studioService.getStudioState(req.authSession!);
  }

  @Put("profile/studio/draft")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async saveDraft(
    @Req() req: AuthRequest,
    @Body()
    body: {
      expectedDraftVersion: number;
      document: unknown;
      documentV2?: unknown;
      htmlSource?: string;
      cssSource?: string;
      syncMode?: "visual" | "code" | "split";
    },
  ) {
    return this.studioService.saveDraft(req.authSession!, body);
  }

  @Post("profile/studio/sync")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async syncWorkspace(
    @Req() req: AuthRequest,
    @Body()
    body: {
      direction: "visual_to_code" | "code_to_visual";
      document?: unknown;
      htmlSource?: string;
      cssSource?: string;
    },
  ) {
    return this.studioService.syncWorkspace(req.authSession!, body);
  }

  @Post("profile/studio/preview")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async createPreview(
    @Req() req: AuthRequest,
    @Body()
    body?: {
      document?: unknown;
      htmlSource?: string;
      cssSource?: string;
    },
  ) {
    return this.studioService.createPreviewBundle(req.authSession!, body ?? {});
  }

  @Post("profile/studio/publish")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async publishLayout(
    @Req() req: AuthRequest,
    @Body()
    body?: {
      document?: unknown;
      documentV2?: unknown;
      htmlSource?: string;
      cssSource?: string;
      changeSummary?: string;
    },
  ) {
    return this.studioService.publishLayout(
      req.authSession!,
      body ?? {},
      typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : undefined,
    );
  }

  @Get("profile/studio/revisions")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listRevisions(@Req() req: AuthRequest) {
    return this.studioService.listRevisions(req.authSession!);
  }

  @Post("profile/studio/revisions/:revisionId/restore")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async restoreRevision(@Req() req: AuthRequest, @Param("revisionId") revisionId: string) {
    return this.studioService.restoreRevision(
      req.authSession!,
      revisionId,
      typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : undefined,
    );
  }

  @Post("profile/studio/reset-default")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async resetToDefault(@Req() req: AuthRequest, @Body() body?: { resetDraft?: boolean }) {
    return this.studioService.resetToDefault(
      req.authSession!,
      body ?? {},
      typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : undefined,
    );
  }

  @Post("profile/studio/import")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async importLayout(
    @Req() req: AuthRequest,
    @Body()
    body: {
      rawInput: string;
      applyToDraft?: boolean;
      expectedDraftVersion?: number;
    },
  ) {
    return this.studioService.importLayout(req.authSession!, body);
  }

  @Get("profile/studio/export")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async exportLayout(@Req() req: AuthRequest) {
    return this.studioService.exportLayout(req.authSession!);
  }

  @Get("profile/studio/assets")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listAssets(
    @Req() req: AuthRequest,
    @Query("assetType") assetType?: string,
    @Query("category") category?: string,
    @Query("aesthetic") aesthetic?: string,
    @Query("dominantColor") dominantColor?: string,
    @Query("collection") collection?: string,
    @Query("q") q?: string,
    @Query("freeOnly") freeOnly?: string,
    @Query("favoritesOnly") favoritesOnly?: string,
    @Query("recentOnly") recentOnly?: string,
    @Query("sort") sort?: "featured" | "name" | "recent",
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.assetsService.listAssets(req.authSession!, {
      assetType,
      category,
      aesthetic,
      dominantColor,
      collection,
      q,
      freeOnly: freeOnly === "true",
      favoritesOnly: favoritesOnly === "true",
      recentOnly: recentOnly === "true",
      sort,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Post("profile/studio/assets/:assetId/use")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async recordAssetUse(@Req() req: AuthRequest, @Param("assetId") assetId: string) {
    return this.assetsService.recordAssetUse(req.authSession!, assetId);
  }

  @Post("profile/studio/assets/:assetId/favorite")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async favoriteAsset(@Req() req: AuthRequest, @Param("assetId") assetId: string) {
    return this.assetsService.setAssetFavorite(req.authSession!, assetId, true);
  }

  @Delete("profile/studio/assets/:assetId/favorite")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async unfavoriteAsset(@Req() req: AuthRequest, @Param("assetId") assetId: string) {
    return this.assetsService.setAssetFavorite(req.authSession!, assetId, false);
  }

  @Get("profile/studio/media")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listStudioMedia(@Req() req: AuthRequest) {
    const items = await this.assetsService.listUserStudioMedia(req.authSession!);
    return { items };
  }

  @Post("profile/studio/media/uploads/initiate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async initiateStudioMediaUpload(
    @Req() req: AuthRequest,
    @Body() body: { declaredMime: string; declaredSizeBytes: number },
  ) {
    return this.assetsService.initiateCustomStudioMediaUpload(req.authSession!, body);
  }

  @Post("profile/studio/media/uploads/:mediaId/complete")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, MaintenanceEnforcementGuard)
  @RequireMaintenanceOpen("uploads")
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async completeStudioMediaUpload(@Req() req: AuthRequest, @Param("mediaId") mediaId: string) {
    return this.assetsService.completeCustomStudioMediaUpload(req.authSession!, mediaId);
  }

  @Get("profile/studio/modules/catalog")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getModuleCatalog(@Query("q") q?: string, @Query("category") category?: string) {
    const qLower = q?.trim().toLowerCase() ?? "";
    const items = PROFILE_MODULE_REGISTRY.filter((m) => {
      if (category && category !== "all" && m.category !== category) return false;
      if (qLower) {
        const hay = `${m.label} ${m.type} ${m.description} ${m.category}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
    return { items, disciplines: PORTFOLIO_DISCIPLINE_LABELS };
  }

  @Post("profile/studio/modules/compile-css")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async compileModuleCss(@Body() body: { cssSource?: string; instanceIds?: string[] }) {
    const validIds = Array.isArray(body?.instanceIds)
      ? new Set(body.instanceIds.filter((s) => typeof s === "string"))
      : undefined;
    return compileCanonicalModuleCss(String(body?.cssSource ?? ""), validIds);
  }

  @Get("users/:username/layout")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getPublicUserLayout(@Req() req: AuthRequest, @Param("username") username: string) {
    return this.studioService.getPublicUserLayout(username, req.authSession?.userId ?? null);
  }
}
