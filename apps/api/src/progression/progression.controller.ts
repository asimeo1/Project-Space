import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Put,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthApiError } from "../auth/auth.errors.js";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  OptionalAuthSessionGuard,
  type AuthRequest,
} from "../auth/auth.http.js";
import { AchievementsService, type AchievementDirectoryTab } from "./achievements.service.js";
import { LeaderboardsService } from "./leaderboards.service.js";
import { ProgressionLedgerService } from "./progression-ledger.service.js";
import {
  ACHIEVEMENTS_SERVICE,
  LEADERBOARDS_SERVICE,
  PROGRESSION_LEDGER_SERVICE,
  TRUST_ELIGIBILITY_SERVICE,
} from "./progression.tokens.js";
import { TrustEligibilityService } from "./trust-eligibility.service.js";

/**
 * Member & Public Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards Controller.
 *
 * SECURITY INVARIANT:
 * There are ZERO client-controlled XP award or achievement unlock endpoints!
 * All XP credits and achievement unlocks originate strictly from server-verified events
 * and server-side workers.
 */
@Controller()
@UseFilters(AuthHttpExceptionFilter)
export class ProgressionController {
  constructor(
    @Inject(PROGRESSION_LEDGER_SERVICE)
    private readonly ledgerService: ProgressionLedgerService,
    @Inject(TRUST_ELIGIBILITY_SERVICE)
    private readonly eligibilityService: TrustEligibilityService,
    @Inject(ACHIEVEMENTS_SERVICE)
    private readonly achievementsService: AchievementsService,
    @Inject(LEADERBOARDS_SERVICE)
    private readonly leaderboardsService: LeaderboardsService,
  ) {}

  @Get("progression/me")
  @UseGuards(AuthSessionGuard)
  async getMyProgression(@Req() req: AuthRequest) {
    const userId = req.authSession!.userId;
    const [summary, featured, eligibility, recentLedger] = await Promise.all([
      this.ledgerService.getMyProgressionSummary(userId),
      this.achievementsService.getFeaturedAchievements(userId),
      this.eligibilityService.evaluateAllFeaturesForUser(userId),
      this.ledgerService.getMyLedger(userId, { limit: 15, offset: 0 }),
    ]);
    return {
      ...summary,
      featuredAchievements: featured,
      eligibility,
      recentLedger: recentLedger.items,
    };
  }

  @Get("progression/me/ledger")
  @UseGuards(AuthSessionGuard)
  async getMyLedger(
    @Req() req: AuthRequest,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 30;
    const offset = offsetRaw ? Number.parseInt(offsetRaw, 10) : 0;
    return this.ledgerService.getMyLedger(req.authSession!.userId, {
      limit: Number.isFinite(limit) ? limit : 30,
      offset: Number.isFinite(offset) ? offset : 0,
    });
  }

  @Get("progression/me/eligibility")
  @UseGuards(AuthSessionGuard)
  async getMyEligibility(@Req() req: AuthRequest) {
    const items = await this.eligibilityService.evaluateAllFeaturesForUser(req.authSession!.userId);
    return { items };
  }

  @Put("progression/me/featured-achievements")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async setFeaturedAchievements(
    @Req() req: AuthRequest,
    @Body() body: { achievementIds?: unknown },
  ) {
    if (!Array.isArray(body?.achievementIds)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_ACHIEVEMENT_IDS",
        message: "achievementIds must be an array of UUIDs.",
      });
    }
    const ids = body.achievementIds.filter((v): v is string => typeof v === "string");
    const featured = await this.achievementsService.setFeaturedAchievements(
      req.authSession!.userId,
      ids,
    );
    return { featuredAchievements: featured };
  }

  @Patch("progression/me/privacy")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @CsrfMode("authenticated")
  async updateProgressionPrivacy(
    @Req() req: AuthRequest,
    @Body()
    body: {
      progressionVisibility?: unknown;
      leaderboardOptIn?: unknown;
      showAchievementsOnProfile?: unknown;
    },
  ) {
    const vis = body?.progressionVisibility;
    if (
      vis !== undefined &&
      vis !== "public" &&
      vis !== "members_only" &&
      vis !== "friends_only" &&
      vis !== "private"
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_PROGRESSION_VISIBILITY",
        message: "progressionVisibility must be public, members_only, friends_only, or private.",
      });
    }
    const updated = await this.ledgerService.updateProgressionPrivacy(req.authSession!.userId, {
      progressionVisibility: vis,
      leaderboardOptIn:
        typeof body?.leaderboardOptIn === "boolean" ? body.leaderboardOptIn : undefined,
      showAchievementsOnProfile:
        typeof body?.showAchievementsOnProfile === "boolean"
          ? body.showAchievementsOnProfile
          : undefined,
    });
    return { privacy: updated };
  }

  @Get("progression/artwork/:slug")
  async getArtwork(@Param("slug") slug: string, @Res() res: Response) {
    if (!/^[a-z0-9_-]{2,80}$/.test(slug)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_ARTWORK_SLUG",
        message: "Invalid badge artwork slug.",
      });
    }
    const art = await this.achievementsService.getArtworkBinary(slug);
    res.setHeader("Content-Type", art.mimeType);
    res.setHeader("Content-Length", String(art.buffer.byteLength));
    res.setHeader("Cache-Control", "public, max-age=86400, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("ETag", `"${art.sha256}"`);
    res.status(HttpStatus.OK).send(art.buffer);
  }

  @Get("achievements")
  @UseGuards(OptionalAuthSessionGuard)
  async listAchievements(
    @Req() req: Request & { authSession?: { userId: string } },
    @Query("tab") tab?: string,
    @Query("category") category?: string,
    @Query("rarity") rarity?: string,
    @Query("q") q?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const allowedTabs = new Set<AchievementDirectoryTab>([
      "all",
      "mine",
      "recent",
      "in_progress",
      "locked",
      "hidden",
    ]);
    const validTab: AchievementDirectoryTab =
      tab && allowedTabs.has(tab as AchievementDirectoryTab)
        ? (tab as AchievementDirectoryTab)
        : "all";
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 60;
    const offset = offsetRaw ? Number.parseInt(offsetRaw, 10) : 0;

    return this.achievementsService.listAchievements(req.authSession?.userId ?? null, {
      tab: validTab,
      category: category || undefined,
      rarity: rarity || undefined,
      q: q || undefined,
      limit: Number.isFinite(limit) ? limit : 60,
      offset: Number.isFinite(offset) ? offset : 0,
    });
  }

  @Get("achievements/:slug")
  @UseGuards(OptionalAuthSessionGuard)
  async getAchievementDetail(
    @Req() req: Request & { authSession?: { userId: string } },
    @Param("slug") slug: string,
  ) {
    return this.achievementsService.getAchievementDetail(slug, req.authSession?.userId ?? null);
  }

  @Get("leaderboards")
  @UseGuards(OptionalAuthSessionGuard)
  async listLeaderboards() {
    const items = await this.leaderboardsService.listLeaderboards();
    return { items };
  }

  @Get("leaderboards/:slug")
  @UseGuards(OptionalAuthSessionGuard)
  async getLeaderboard(
    @Req() req: Request & { authSession?: { userId: string } },
    @Param("slug") slug: string,
    @Query("q") q?: string,
    @Query("page") pageRaw?: string,
    @Query("limit") limitRaw?: string,
    @Query("snapshotId") snapshotId?: string,
  ) {
    const page = pageRaw ? Number.parseInt(pageRaw, 10) : 1;
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 25;
    return this.leaderboardsService.getLeaderboard(slug, req.authSession?.userId ?? null, {
      q: q || undefined,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 25,
      snapshotId: snapshotId || undefined,
    });
  }
}
