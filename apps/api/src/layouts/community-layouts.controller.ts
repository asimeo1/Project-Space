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
  type AuthRequest,
} from "../auth/auth.http.js";
import { StudioAssetsService } from "../studio/studio-assets.service.js";
import { STUDIO_ASSETS_SERVICE } from "../studio/studio.tokens.js";
import { CommunityLayoutsService } from "./community-layouts.service.js";
import { COMMUNITY_LAYOUTS_SERVICE } from "./layouts.tokens.js";

/**
 * Phase 5 Community Layouts Public & Creator API (`/v1/layouts/*`).
 */
@Controller("layouts")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class CommunityLayoutsController {
  constructor(
    @Inject(COMMUNITY_LAYOUTS_SERVICE) private readonly layoutsService: CommunityLayoutsService,
    @Inject(STUDIO_ASSETS_SERVICE) private readonly assetsService: StudioAssetsService,
  ) {}

  @Get()
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listLayouts(
    @Req() req: AuthRequest,
    @Query("tab") tab?: "featured" | "popular" | "newest" | "official" | "favorites",
    @Query("category") category?: string,
    @Query("aesthetic") aesthetic?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.layoutsService.listLayouts(req.authSession ?? null, {
      tab,
      category,
      aesthetic,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get("categories")
  @Header("Cache-Control", "private, max-age=60")
  async listCategories() {
    return this.assetsService.listCategories("layout");
  }

  @Get("mine")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listMine(@Req() req: AuthRequest) {
    return this.layoutsService.listMySubmissions(req.authSession!);
  }

  @Post("submissions")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async submitNewLayout(
    @Req() req: AuthRequest,
    @Body()
    body: {
      title: string;
      description: string;
      categorySlug: string;
      aesthetic: string;
      tags?: string[];
      document?: unknown;
      changeSummary?: string;
      fromActiveDraft?: boolean;
    },
  ) {
    return this.layoutsService.submitNewLayout(req.authSession!, body, req.requestId);
  }

  @Post("submissions/:layoutId/revisions")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async submitNewRevision(
    @Req() req: AuthRequest,
    @Param("layoutId") layoutId: string,
    @Body()
    body: {
      document?: unknown;
      changeSummary?: string;
      fromActiveDraft?: boolean;
    },
  ) {
    return this.layoutsService.submitNewRevision(req.authSession!, layoutId, body, req.requestId);
  }

  @Post("submissions/:layoutId/withdraw")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async withdrawSubmission(@Req() req: AuthRequest, @Param("layoutId") layoutId: string) {
    return this.layoutsService.withdrawOrRetireSubmission(
      req.authSession!,
      layoutId,
      "withdraw",
      req.requestId,
    );
  }

  @Post("submissions/:layoutId/retire")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async retireSubmission(@Req() req: AuthRequest, @Param("layoutId") layoutId: string) {
    return this.layoutsService.withdrawOrRetireSubmission(
      req.authSession!,
      layoutId,
      "retire",
      req.requestId,
    );
  }

  @Get(":slug")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getLayoutDetails(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.layoutsService.getLayoutDetails(slug, req.authSession ?? null);
  }

  @Post(":slug/preview")
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async createPreview(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.layoutsService.createLayoutPreview(slug, req.authSession ?? null);
  }

  @Get(":slug/source")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getLayoutSource(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.layoutsService.getLayoutSource(slug, req.authSession ?? null);
  }

  @Post(":slug/apply")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async applyLayout(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body?: { publishNow?: boolean },
  ) {
    return this.layoutsService.applyLayoutToUser(
      req.authSession!,
      slug,
      { publishNow: Boolean(body?.publishNow) },
      req.requestId,
    );
  }

  @Post(":slug/favorite")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async favoriteLayout(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.layoutsService.setFavorite(req.authSession!, slug, true);
  }

  @Delete(":slug/favorite")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async unfavoriteLayout(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.layoutsService.setFavorite(req.authSession!, slug, false);
  }

  @Post(":slug/report")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async reportLayout(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Body() body: { reasonCategory: string; details: string },
  ) {
    return this.layoutsService.reportLayout(req.authSession!, slug, body, req.requestId);
  }
}
