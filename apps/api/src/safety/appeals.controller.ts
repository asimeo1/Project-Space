import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import { APP_CONFIG } from "../tokens.js";
import { AuthApiError } from "../auth/auth.errors.js";
import {
  AllowRestrictedAppealsSession,
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  RateLimitAction,
  extractRequestNetworkContext,
  type AuthRequest,
} from "../auth/auth.http.js";
import { AUTH_COOKIE_SERVICE } from "../auth/auth.tokens.js";
import { CookieService } from "../auth/cookie.service.js";
import { AccountEnforcementService } from "./account-enforcement.service.js";
import { AppealsService } from "./appeals.service.js";
import { SAFETY_ACCOUNT_ENFORCEMENT_SERVICE, SAFETY_APPEALS_SERVICE } from "./safety.tokens.js";

const appealLoginSchema = z.object({
  identifier: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(256),
});

const submitAppealSchema = z.object({
  enforcementId: z.string().uuid(),
  statement: z.string().trim().min(10).max(4000),
});

function getUserAgent(req: AuthRequest): string | null {
  const ua = req.headers["user-agent"];
  return typeof ua === "string" ? ua : null;
}

/**
 * Restricted appeals boundary + live account enforcement capability status endpoint.
 *
 * Security invariants:
 * - `/v1/appeals/auth/login` issues ONLY `session_scope = 'restricted_appeals'` cookies.
 * - `restricted_appeals` cookies are rejected with `403 RESTRICTED_SESSION_SCOPE` by every
 *   ordinary platform route (`/v1/auth/*` authenticated routes, `/v1/admin/*`, future social APIs).
 * - `/v1/appeals/mine` and `/v1/appeals` expose ONLY privacy-safe enforcement summaries and the
 *   account owner's own appeal records — never reporter identities or private investigation notes.
 */
@Controller("v1/appeals")
@UseFilters(AuthHttpExceptionFilter)
export class AppealsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_COOKIE_SERVICE) private readonly cookieService: CookieService,
    @Inject(SAFETY_APPEALS_SERVICE) private readonly appealsService: AppealsService,
    @Inject(SAFETY_ACCOUNT_ENFORCEMENT_SERVICE)
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  @Post("auth/login")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  @CsrfMode("unauthenticated")
  @RateLimitAction("login")
  async loginForRestrictedAppeals(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Body() rawBody: unknown,
  ) {
    const body = appealLoginSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const existingSessionRawToken = this.cookieService.extractSessionCookie(req.headers.cookie);

    const result = await this.appealsService.authenticateForRestrictedAppeal(
      { identifier: body.identifier, password: body.password },
      {
        requestId: req.requestId ?? "unknown",
        ip: net.ip,
        countryApprox: net.countryApprox,
        userAgent: getUserAgent(req),
        existingSessionRawToken,
        requestScope: req.authRateLimitScope ?? { globalConsumed: false },
      },
    );

    const cookieHeader = this.cookieService.serializeSetCookie(
      result.rawSessionToken,
      result.cookieMaxAgeSeconds,
    );
    res.setHeader("Set-Cookie", cookieHeader);

    return {
      ...result.response,
      notice:
        "Restricted appeals session established. Ordinary platform access remains blocked while active account restrictions apply.",
    };
  }

  @Get("mine")
  @UseGuards(AuthSessionGuard)
  @AllowRestrictedAppealsSession()
  async getOwnAppealsAndEnforcements(@Req() req: AuthRequest) {
    const session = req.authSession!;
    return this.appealsService.listOwnAppeals(session);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthSessionGuard, AuthCsrfGuard)
  @AllowRestrictedAppealsSession()
  @CsrfMode("authenticated")
  async submitAppeal(@Req() req: AuthRequest, @Body() rawBody: unknown) {
    const session = req.authSession!;
    const body = submitAppealSchema.parse(rawBody);

    const appeal = await this.appealsService.submitAppeal(
      session,
      {
        enforcementId: body.enforcementId,
        statement: body.statement,
      },
      { requestId: req.requestId ?? "unknown" },
    );

    return {
      appeal,
      message:
        "Your appeal has been submitted for independent moderation review. Submitting an appeal does not remove active restrictions.",
    };
  }

  /**
   * Centralised enforcement capability contract check for ordinary (`standard`-scope) sessions.
   * Rejects `restricted_appeals` sessions via `AuthSessionGuard` (proving strict session separation)
   * and returns the live effective restrictions derived from all active enforcements.
   */
  @Get("capabilities")
  @UseGuards(AuthSessionGuard)
  async getLiveCapabilities(@Req() req: AuthRequest) {
    const session = req.authSession!;
    if (session.sessionScope !== "standard") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "RESTRICTED_SESSION_SCOPE",
        message: "Restricted appeal sessions cannot access standard platform capabilities.",
      });
    }
    const effective = await this.enforcementService.getEffectiveRestrictions(session.userId);
    return {
      userId: session.userId,
      accountStatus: effective.derivedAccountStatus,
      derivedAccountStatus: effective.derivedAccountStatus,
      highestPrecedenceType: effective.highestPrecedenceType,
      activeEnforcementsCount: effective.activeEnforcements.length,
      canAccessStandardPlatform: effective.canAccessStandardPlatform,
      canSendMessages: effective.canSendMessages,
      canPublishPostsAndComments: effective.canPublishPostsAndComments,
      canPublishBlogsAndForums: effective.canPublishBlogsAndForums,
      canParticipateInGroups: effective.canParticipateInGroups,
      canEditProfile: effective.canEditProfile,
      canConnectRealtime: effective.canConnectRealtime,
      canSubmitAppeal: effective.canSubmitAppeal,
      blockedCapabilities: effective.blockedCapabilities,
      activeEnforcements: effective.activeEnforcements,
    };
  }
}
