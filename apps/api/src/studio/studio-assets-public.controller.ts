import {
  Controller,
  Get,
  Header,
  HttpStatus,
  Inject,
  Param,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import {
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { StudioAssetsService } from "./studio-assets.service.js";
import { STUDIO_ASSETS_SERVICE } from "./studio.tokens.js";

/**
 * Phase 5 Public & Authenticated Studio Asset Discovery & Revocation-Checked Binary Streaming API.
 */
@Controller("studio")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class StudioAssetsPublicController {
  constructor(@Inject(STUDIO_ASSETS_SERVICE) private readonly assetsService: StudioAssetsService) {}

  @Get("assets")
  @UseGuards(OptionalAuthSessionGuard)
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
  ) {
    return this.assetsService.listAssets(req.authSession ?? null, {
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
    });
  }

  @Get("asset-categories")
  @Header("Cache-Control", "private, max-age=60")
  async listCategories(@Query("scope") scope?: "asset" | "layout" | "both") {
    return this.assetsService.listCategories(scope);
  }

  @Get("asset-collections")
  @Header("Cache-Control", "private, max-age=60")
  async listCollections() {
    return this.assetsService.listCollections();
  }

  @Get("assets/:slug")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getAsset(@Req() req: AuthRequest, @Param("slug") slug: string) {
    return this.assetsService.getAssetBySlug(slug, req.authSession ?? null);
  }

  @Get("assets/:slug/file")
  @UseGuards(OptionalAuthSessionGuard)
  async streamAssetFile(
    @Req() req: AuthRequest,
    @Param("slug") slug: string,
    @Res() res: Response,
    @Query("variant") variant?: "display" | "thumb",
  ) {
    const safeVariant = variant === "thumb" ? "thumb" : "display";
    const file = await this.assetsService.getApprovedAssetFile(
      slug,
      safeVariant,
      req.authSession ?? null,
    );
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Length", String(file.sizeBytes));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "no-store");
    res.status(HttpStatus.OK).send(file.buffer);
  }
}
