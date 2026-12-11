import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { APPEARANCE_COOKIE_NAME } from "@retro-social/themes";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { ThemeEngineService } from "./theme-engine.service.js";
import { THEME_ENGINE_SERVICE } from "./themes.tokens.js";

function readCookieValue(req: AuthRequest, name: string): string | undefined {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return undefined;
}

function setAppearanceCookie(res: Response, serializedValue: string): void {
  res.cookie(APPEARANCE_COOKIE_NAME, serializedValue, {
    path: "/",
    httpOnly: false, // Readable by SSR + client appearance sync (non-sensitive display prefs only)
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 24 * 365,
  });
}

@Controller()
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard)
export class ThemesController {
  constructor(
    @Inject(THEME_ENGINE_SERVICE)
    private readonly themeEngine: ThemeEngineService,
  ) {}

  @Get("themes")
  @Header("Cache-Control", "public, max-age=60, must-revalidate")
  async listThemes() {
    return this.themeEngine.listPublicCatalog();
  }

  @Get("themes/:themeKey/manifest")
  async getThemeManifest(
    @Param("themeKey") themeKey: string,
    @Req() req: AuthRequest,
    @Res() res: Response,
  ) {
    const { manifest, etag } = await this.themeEngine.getActiveManifest(themeKey);
    res.setHeader("ETag", etag);
    res.setHeader(
      "Cache-Control",
      "public, max-age=60, stale-while-revalidate=120, must-revalidate",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.headers["if-none-match"] === etag) {
      res.status(HttpStatus.NOT_MODIFIED).end();
      return;
    }
    res.status(HttpStatus.OK).json(manifest);
  }

  @Get("themes/assets/:assetKey/file")
  async getThemeAssetFile(
    @Param("assetKey") assetKey: string,
    @Req() req: AuthRequest,
    @Res() res: Response,
  ) {
    try {
      const asset = await this.themeEngine.getThemeAssetBinary(assetKey);
      res.setHeader("Content-Type", asset.mimeType);
      res.setHeader("Content-Length", String(asset.buffer.length));
      res.setHeader("ETag", asset.etag);
      res.setHeader("Cache-Control", asset.cacheControl);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");

      if (req.headers["if-none-match"] === asset.etag) {
        res.status(HttpStatus.NOT_MODIFIED).end();
        return;
      }
      res.status(HttpStatus.OK).send(asset.buffer);
    } catch (err) {
      res.setHeader("Cache-Control", "no-store");
      throw err;
    }
  }

  @Get("appearance/preferences")
  @UseGuards(OptionalAuthSessionGuard)
  @Header("Cache-Control", "no-store")
  async getAppearancePreferences(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const guestCookie = readCookieValue(req, APPEARANCE_COOKIE_NAME);
    const result = await this.themeEngine.getAppearancePreferences(
      req.authSession?.userId ?? null,
      guestCookie,
    );
    if (req.authSession?.userId) {
      setAppearanceCookie(res, result.serializedCookie);
    }
    return {
      authenticated: result.authenticated,
      preferences: result.preferences,
      resolution: result.resolution,
    };
  }

  @Put("appearance/preferences")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async saveAppearancePreferences(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
  ) {
    const result = await this.themeEngine.saveUserAppearancePreferences(
      req.authSession!.userId,
      body ?? {},
    );
    setAppearanceCookie(res, result.serializedCookie);
    return {
      authenticated: true,
      preferences: result.preferences,
      fellBackToDefault: result.fellBackToDefault,
      fallbackReason: result.fallbackReason,
      adjustedFields: result.adjustedFields,
    };
  }

  @Post("appearance/preferences/reset")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  @Header("Cache-Control", "no-store")
  async resetAppearancePreferences(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.themeEngine.resetUserAppearancePreferences(req.authSession!.userId);
    setAppearanceCookie(res, result.serializedCookie);
    return {
      authenticated: true,
      preferences: result.preferences,
    };
  }
}
