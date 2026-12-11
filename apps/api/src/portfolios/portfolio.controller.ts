import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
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
import type { PortfolioDisciplineDb } from "@retro-social/db";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { PortfolioService } from "./portfolio.service.js";
import { PORTFOLIO_SERVICE } from "./portfolio.tokens.js";

@Controller()
@UseFilters(AuthHttpExceptionFilter)
export class PortfolioController {
  constructor(@Inject(PORTFOLIO_SERVICE) private readonly portfolioService: PortfolioService) {}

  // Multilingual profile translations
  @Get("users/:username/translations")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listTranslations(@Param("username") username: string, @Req() req: AuthRequest) {
    return this.portfolioService.listPublicTranslations(username, req.authSession?.userId ?? null);
  }

  @Put("profile/translations/:locale")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async upsertTranslation(
    @Param("locale") locale: string,
    @Req() req: AuthRequest,
    @Body()
    body: {
      headline?: string;
      aboutMe?: string;
      whoIdLikeToMeet?: string;
      customNavLabels?: Record<string, string>;
    },
  ) {
    return this.portfolioService.upsertProfileTranslation(req.authSession!, locale, body);
  }

  // Profile Guestbook (`REQ-PROF-001`)
  @Get("users/:username/guestbook")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listGuestbook(@Param("username") username: string, @Req() req: AuthRequest) {
    return this.portfolioService.listGuestbookEntries(username, req.authSession?.userId ?? null);
  }

  @Post("users/:username/guestbook")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async createGuestbook(
    @Param("username") username: string,
    @Req() req: AuthRequest,
    @Body() body: { bodyText: string },
  ) {
    return this.portfolioService.createGuestbookEntry(
      req.authSession!,
      username,
      String(body?.bodyText ?? ""),
    );
  }

  @Patch("users/:username/guestbook/:entryId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async toggleGuestbookHidden(
    @Param("entryId") entryId: string,
    @Req() req: AuthRequest,
    @Body() body: { hidden: boolean },
  ) {
    return this.portfolioService.updateOrDeleteGuestbookEntry(
      req.authSession!,
      entryId,
      body?.hidden ? "hide" : "unhide",
    );
  }

  @Delete("users/:username/guestbook/:entryId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async deleteGuestbook(@Param("entryId") entryId: string, @Req() req: AuthRequest) {
    return this.portfolioService.updateOrDeleteGuestbookEntry(req.authSession!, entryId, "delete");
  }

  // Owner portfolio management endpoints (for Studio UI — strictly owner-scoped)
  @Get("portfolio/my/collections")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listMyCollections(@Req() req: AuthRequest) {
    return this.portfolioService.listMyCollections(req.authSession!);
  }

  @Get("portfolio/my/media")
  @UseGuards(AuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listMyApprovedMedia(@Req() req: AuthRequest) {
    return this.portfolioService.listMyApprovedMedia(req.authSession!);
  }

  @Delete("portfolio/collections/:collectionId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async deleteCollection(@Param("collectionId") collectionId: string, @Req() req: AuthRequest) {
    return this.portfolioService.deleteCollection(req.authSession!, collectionId);
  }

  @Delete("portfolio/items/:itemId")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async deleteItem(@Param("itemId") itemId: string, @Req() req: AuthRequest) {
    return this.portfolioService.deletePortfolioItem(req.authSession!, itemId);
  }

  // Unified Creative Portfolio Collections & Items
  @Post("portfolio/collections")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async createCollection(
    @Req() req: AuthRequest,
    @Body()
    body: {
      slug: string;
      discipline: PortfolioDisciplineDb;
      title: string;
      description?: string;
      locale?: string;
      visibility?: "public" | "friends_only" | "private";
      defaultPreset?: string;
      sortMode?: "manual" | "newest" | "popular" | "duration";
    },
  ) {
    return this.portfolioService.createCollection(req.authSession!, body);
  }

  @Post("portfolio/items")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async createItem(
    @Req() req: AuthRequest,
    @Body()
    body: {
      collectionId: string;
      title: string;
      description?: string;
      locale?: string;
      isFeatured?: boolean;
      createdYearMonth?: string;
      toolsTags?: string[];
      creditsText?: string;
      rightsDeclaration?: string;
      metadata?: Record<string, unknown>;
      mediaAttachments?: Array<{
        mediaObjectId: string;
        role:
          | "primary"
          | "wip"
          | "final"
          | "poster"
          | "audio_track"
          | "video_clip"
          | "gallery_frame"
          | "turnaround_frame";
        caption?: string;
        altText?: string;
      }>;
    },
  ) {
    return this.portfolioService.createPortfolioItem(req.authSession!, body);
  }

  @Get("users/:username/portfolio/collections")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listPublicCollections(@Param("username") username: string, @Req() req: AuthRequest) {
    return this.portfolioService.listPublicCollections(username, req.authSession?.userId ?? null);
  }

  @Get("users/:username/portfolio/collections/:slug/items")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async listPublicCollectionItems(
    @Param("username") username: string,
    @Param("slug") slug: string,
    @Req() req: AuthRequest,
    @Query("q") q?: string,
    @Query("language") language?: string,
    @Query("performanceStyle") performanceStyle?: string,
    @Query("tone") tone?: string,
    @Query("accent") accent?: string,
    @Query("emotion") emotion?: string,
    @Query("vocalTexture") vocalTexture?: string,
    @Query("character") character?: string,
    @Query("category") category?: string,
    @Query("sort") sort?: "manual" | "newest" | "popular" | "duration",
  ) {
    return this.portfolioService.listPublicCollectionItems(
      username,
      slug,
      req.authSession?.userId ?? null,
      {
        q,
        language,
        performanceStyle,
        tone,
        accent,
        emotion,
        vocalTexture,
        character,
        category,
        sort,
      },
    );
  }

  @Post("portfolio/items/:itemId/favorite")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async favoriteItem(@Param("itemId") itemId: string, @Req() req: AuthRequest) {
    return this.portfolioService.toggleFavoritePortfolioItem(req.authSession!, itemId, true);
  }

  @Delete("portfolio/items/:itemId/favorite")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async unfavoriteItem(@Param("itemId") itemId: string, @Req() req: AuthRequest) {
    return this.portfolioService.toggleFavoritePortfolioItem(req.authSession!, itemId, false);
  }
}
