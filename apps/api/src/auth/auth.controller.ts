import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import type { ServerConfig } from "@retro-social/config";
import type { DbHandle } from "@retro-social/db/client";
import { APP_CONFIG } from "../tokens.js";
import {
  AUTH_COOKIE_SERVICE,
  AUTH_CSRF_SERVICE,
  AUTH_DB_HANDLE,
  AUTH_LOGIN_SERVICE,
  AUTH_RATE_LIMIT_SERVICE,
  AUTH_REGISTRATION_SERVICE,
  AUTH_SESSION_SERVICE,
} from "./auth.tokens.js";
import { AuthApiError } from "./auth.errors.js";
import {
  AuthCsrfGuard,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  extractRequestNetworkContext,
  RateLimitAction,
  type AuthRequest,
} from "./auth.http.js";
import {
  loginRequestSchema,
  registerRequestSchema,
  revokeSessionParamsSchema,
  type ActiveSessionsResponse,
  type AuthSessionResponse,
} from "./contracts/auth.contracts.js";
import { CookieService } from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import { LoginService } from "./login.service.js";
import { AuthRateLimitService } from "./rate-limit.service.js";
import { RegistrationService, type RegisterAccountResponse } from "./registration.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { SessionService } from "./session.service.js";

/**
 * Phase 1C Stage 1C.2 Authentication & Session Controller.
 *
 * Exposes ONLY Stage 1C.2 endpoints:
 * - `POST /v1/auth/register`
 * - `POST /v1/auth/login`
 * - `POST /v1/auth/logout`
 * - `POST /v1/auth/logout-all`
 * - `GET /v1/auth/session`
 * - `GET /v1/auth/sessions`
 * - `DELETE /v1/auth/sessions/:sessionId`
 *
 * Stage 1C.3 routes (email verification, password recovery, email change) remain intentionally
 * unimplemented (`404`) until Stage 1C.3 is approved.
 */
@Controller("auth")
export class AuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_COOKIE_SERVICE) private readonly cookieService: CookieService,
    @Inject(AUTH_CSRF_SERVICE) private readonly csrfService: CsrfService,
    @Inject(AUTH_RATE_LIMIT_SERVICE) private readonly rateLimitService: AuthRateLimitService,
    @Inject(AUTH_REGISTRATION_SERVICE) private readonly registrationService: RegistrationService,
    @Inject(AUTH_LOGIN_SERVICE) private readonly loginService: LoginService,
    @Inject(AUTH_SESSION_SERVICE) private readonly sessionService: SessionService,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
  ) {}

  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @CsrfMode("unauthenticated")
  @RateLimitAction("register")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async register(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<RegisterAccountResponse> {
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const requestId = req.requestId ?? "unknown";

    // Check server-side registration gate BEFORE detailed payload errors so disabled environments
    // fail closed consistently with 403 REGISTRATION_DISABLED.
    if (!this.registrationService.isRegistrationEnabled()) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.registration.rejected",
        outcome: "denied",
        requestId,
        ip: net.ip,
        countryApprox: net.countryApprox,
        meta: { reason: "registration_disabled" },
      }).catch(() => {});

      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "REGISTRATION_DISABLED",
        message: "Account registration is currently disabled.",
      });
    }

    const parsedBody = registerRequestSchema.parse(rawBody);
    return this.registrationService.register(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      hostname: net.hostname,
      requestId,
      requestScope,
    });
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("login")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async login(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse & { redirectTo: string }> {
    const parsedBody = loginRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const requestId = req.requestId ?? "unknown";

    const existingSessionRawToken = this.cookieService.extractSessionCookie(req.headers.cookie);
    const userAgentHeader =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    const result = await this.loginService.login(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      userAgent: userAgentHeader,
      hostname: net.hostname,
      requestId,
      existingSessionRawToken,
      requestScope,
    });

    res.setHeader(
      "Set-Cookie",
      this.cookieService.serializeSetCookie(result.rawSessionToken, result.cookieMaxAgeSeconds),
    );

    return result.response;
  }

  /**
   * Authoritative current session state + secure session-bound CSRF token retrieval endpoint.
   * Never leaks session tokens, digests, password hashes, or private telemetry.
   */
  @Get("session")
  @HttpCode(HttpStatus.OK)
  async getSession(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const publicRegistrationEnabled = this.registrationService.isRegistrationEnabled();
    const cookieHeader = req.headers.cookie;

    if (this.cookieService.hasSuspiciousSessionCookies(cookieHeader)) {
      const net = extractRequestNetworkContext(req, this.config);
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.activity.suspicious",
        outcome: "denied",
        requestId: req.requestId ?? null,
        ip: net.ip,
        countryApprox: net.countryApprox,
        meta: {
          signal: "cookie_smuggling_detected",
          severity: "medium",
        },
      }).catch(() => {});
      res.setHeader("Set-Cookie", this.cookieService.serializeClearCookie());
      return {
        authenticated: false,
        publicRegistrationEnabled,
        csrfToken: null,
        sessionScope: null,
        account: null,
      };
    }

    const rawToken = this.cookieService.extractSessionCookie(cookieHeader);
    if (!rawToken) {
      return {
        authenticated: false,
        publicRegistrationEnabled,
        csrfToken: null,
        sessionScope: null,
        account: null,
      };
    }

    const validated = await this.sessionService.validateSession(rawToken);
    if (!validated) {
      res.setHeader("Set-Cookie", this.cookieService.serializeClearCookie());
      return {
        authenticated: false,
        publicRegistrationEnabled,
        csrfToken: null,
        sessionScope: null,
        account: null,
      };
    }

    const csrfToken = this.csrfService.generateTokenForSession(validated.sessionId);

    return {
      authenticated: true,
      publicRegistrationEnabled,
      csrfToken,
      sessionScope: validated.sessionScope,
      account: validated.eligibility.accountSummary,
    };
  }

  /**
   * Revokes the current session (when active and CSRF-verified) and ALWAYS clears the session
   * cookie safely even if the supplied session cookie is expired, revoked, or invalid.
   */
  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("logout")
  @UseGuards(AuthCsrfGuard)
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ loggedOut: true }> {
    const net = extractRequestNetworkContext(req, this.config);
    const rawToken = this.cookieService.extractSessionCookie(req.headers.cookie);

    if (rawToken) {
      const active = await this.sessionService.findActiveSessionForLogout(rawToken);
      if (active) {
        const csrfHeader =
          typeof req.headers["x-csrf-token"] === "string" ? req.headers["x-csrf-token"] : undefined;
        if (!csrfHeader || !this.csrfService.verifyTokenForSession(active.sessionId, csrfHeader)) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "CSRF_TOKEN_INVALID",
            message: "Missing or invalid CSRF token.",
          });
        }

        await this.sessionService.revokeOwnedSession({
          userId: active.userId,
          targetSessionId: active.sessionId,
          actingSessionId: active.sessionId,
          reason: "user_logout",
          requestId: req.requestId ?? null,
          ip: net.ip,
          countryApprox: net.countryApprox,
        });
      }
    }

    res.setHeader("Set-Cookie", this.cookieService.serializeClearCookie());
    return { loggedOut: true };
  }

  /**
   * Global session revocation across all devices owned by the authenticated account.
   */
  @Post("logout-all")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RateLimitAction("sensitive_account_change")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  async logoutAll(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ revokedCount: number }> {
    const session = req.authSession!;
    const net = extractRequestNetworkContext(req, this.config);

    const revokedCount = await this.sessionService.revokeAllUserSessions({
      userId: session.userId,
      actingSessionId: session.sessionId,
      reason: "logout_all",
      requestId: req.requestId ?? null,
      ip: net.ip,
      countryApprox: net.countryApprox,
    });

    res.setHeader("Set-Cookie", this.cookieService.serializeClearCookie());
    return { revokedCount };
  }

  /**
   * Lists only safe user-facing active session metadata owned by the authenticated user.
   */
  @Get("sessions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard)
  async listSessions(@Req() req: AuthRequest): Promise<ActiveSessionsResponse> {
    const session = req.authSession!;
    const active = await this.sessionService.listActiveSessions(session.userId, session.sessionId);
    return { sessions: active };
  }

  /**
   * Revokes a single owned active session by UUID. Rejects cross-account attempts with 404.
   */
  @Delete("sessions/:sessionId")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RateLimitAction("sensitive_account_change")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  async revokeSession(
    @Param() rawParams: Record<string, unknown>,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ revoked: true; sessionId: string }> {
    const params = revokeSessionParamsSchema.parse(rawParams);
    const session = req.authSession!;
    const net = extractRequestNetworkContext(req, this.config);

    await this.sessionService.revokeOwnedSessionOrThrow({
      userId: session.userId,
      targetSessionId: params.sessionId,
      actingSessionId: session.sessionId,
      requestId: req.requestId ?? null,
      ip: net.ip,
      countryApprox: net.countryApprox,
    });

    if (params.sessionId === session.sessionId) {
      res.setHeader("Set-Cookie", this.cookieService.serializeClearCookie());
    }

    return { revoked: true, sessionId: params.sessionId };
  }
}
