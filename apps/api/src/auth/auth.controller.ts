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
  AUTH_ACCOUNT_SECURITY_SERVICE,
  AUTH_COOKIE_SERVICE,
  AUTH_CSRF_SERVICE,
  AUTH_DB_HANDLE,
  AUTH_EMAIL_VERIFICATION_SERVICE,
  AUTH_LOGIN_SERVICE,
  AUTH_MFA_SERVICE,
  AUTH_PASSWORD_RECOVERY_SERVICE,
  AUTH_RATE_LIMIT_SERVICE,
  AUTH_REGISTRATION_SERVICE,
  AUTH_SESSION_SERVICE,
} from "./auth.tokens.js";
import { AccountSecurityService } from "./account-security.service.js";
import type {
  EmailChangeConfirmResponse,
  EmailChangeRequestResponse,
} from "./account-security.service.js";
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
  emailChangeConfirmRequestSchema,
  emailChangeRequestSchema,
  emailResendRequestSchema,
  emailVerifyRequestSchema,
  loginRequestSchema,
  mfaChallengeVerifyRequestSchema,
  mfaEnrollConfirmRequestSchema,
  mfaEnrollStartRequestSchema,
  mfaRegenerateRecoveryCodesRequestSchema,
  mfaStepUpRequestSchema,
  passwordChangeRequestSchema,
  passwordForgotRequestSchema,
  passwordResetRequestSchema,
  registerRequestSchema,
  revokeSessionParamsSchema,
  type AccountSecurityOverviewResponse,
  type ActiveSessionsResponse,
  type AuthSessionResponse,
  type GenericAcceptedResponse,
} from "./contracts/auth.contracts.js";
import { CookieService } from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import {
  EmailVerificationService,
  type EmailVerifyResponse,
} from "./email-verification.service.js";
import { LoginService, type LoginResult } from "./login.service.js";
import {
  MfaService,
  type MfaChallengeVerifyResult,
  type MfaEnrollmentConfirmResult,
  type MfaEnrollmentStartResponse,
  type MfaStatusResponse,
} from "./mfa.service.js";
import {
  PasswordRecoveryService,
  type PasswordResetResponse,
} from "./password-recovery.service.js";
import { AuthRateLimitService } from "./rate-limit.service.js";
import { RegistrationService, type RegisterAccountResponse } from "./registration.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { SessionService } from "./session.service.js";

/**
 * Phase 1C Authentication, Session, Recovery & Account Security Controller.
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
    @Inject(AUTH_EMAIL_VERIFICATION_SERVICE)
    private readonly emailVerificationService: EmailVerificationService,
    @Inject(AUTH_PASSWORD_RECOVERY_SERVICE)
    private readonly passwordRecoveryService: PasswordRecoveryService,
    @Inject(AUTH_ACCOUNT_SECURITY_SERVICE)
    private readonly accountSecurityService: AccountSecurityService,
    @Inject(AUTH_MFA_SERVICE) private readonly mfaService: MfaService,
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

    // Public registration (local-only) OR Phase 13 invite-only controlled launch.
    // PUBLIC_REGISTRATION_ENABLED remains false in staging/production; invite-only is independent.
    if (
      !this.registrationService.isRegistrationEnabled() &&
      !this.registrationService.isInviteOnlyRegistrationEnabled()
    ) {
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
  ): Promise<LoginResult["response"]> {
    const parsedBody = loginRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const requestId = req.requestId ?? "unknown";

    if (this.cookieService.hasSuspiciousSessionCookies(req.headers.cookie)) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.activity.suspicious",
        outcome: "denied",
        requestId,
        ip: net.ip,
        countryApprox: net.countryApprox,
        meta: {
          signal: "cookie_smuggling_detected",
          severity: "medium",
        },
      }).catch(() => {});
    }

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

    if (result.kind === "session") {
      res.setHeader(
        "Set-Cookie",
        this.cookieService.serializeSetCookie(result.rawSessionToken, result.cookieMaxAgeSeconds),
      );
    }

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
    const inviteOnlyRegistrationEnabled =
      this.registrationService.isInviteOnlyRegistrationEnabled();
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
        inviteOnlyRegistrationEnabled,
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
        inviteOnlyRegistrationEnabled,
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
        inviteOnlyRegistrationEnabled,
        csrfToken: null,
        sessionScope: null,
        account: null,
      };
    }

    const csrfToken = this.csrfService.generateTokenForSession(validated.sessionId);

    return {
      authenticated: true,
      publicRegistrationEnabled,
      inviteOnlyRegistrationEnabled,
      csrfToken,
      sessionScope: validated.sessionScope,
      sessionPrivilegeTier: validated.sessionPrivilegeTier,
      mfaVerifiedAt: validated.mfaVerifiedAt ? validated.mfaVerifiedAt.toISOString() : null,
      isStaff: validated.isStaffAccount,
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
    if (this.cookieService.hasSuspiciousSessionCookies(req.headers.cookie)) {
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
    }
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

    res.setHeader("Set-Cookie", [
      this.cookieService.serializeClearCookie(),
      "ps_appearance=; Path=/; Max-Age=0; SameSite=Lax",
    ]);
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

    res.setHeader("Set-Cookie", [
      this.cookieService.serializeClearCookie(),
      "ps_appearance=; Path=/; Max-Age=0; SameSite=Lax",
    ]);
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

  /**
   * POST-only single-use email verification confirmation (never GET-consumable).
   */
  @Post("email/verify")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("email_verification_submit")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async verifyEmail(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<EmailVerifyResponse> {
    const parsedBody = emailVerifyRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    return this.emailVerificationService.verifyEmail(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }

  /**
   * Resends email verification via transactional outbox with non-enumerating 202 response.
   */
  @Post("email/resend")
  @HttpCode(HttpStatus.ACCEPTED)
  @CsrfMode("unauthenticated")
  @RateLimitAction("email_verification_request")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async resendVerification(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<GenericAcceptedResponse> {
    const parsedBody = emailResendRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    return this.emailVerificationService.resendVerification(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      hostname: net.hostname,
      requestId: req.requestId ?? "unknown",
      requestScope,
    });
  }

  /**
   * Non-enumerating password recovery request (`202` regardless of account existence).
   */
  @Post("password/forgot")
  @HttpCode(HttpStatus.ACCEPTED)
  @CsrfMode("unauthenticated")
  @RateLimitAction("password_recovery_request")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async forgotPassword(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<GenericAcceptedResponse> {
    const parsedBody = passwordForgotRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    return this.passwordRecoveryService.requestPasswordRecovery(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      hostname: net.hostname,
      requestId: req.requestId ?? "unknown",
      requestScope,
    });
  }

  /**
   * POST-only single-use password reset; revokes all active sessions and NEVER auto-logs in.
   */
  @Post("password/reset")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("password_recovery_submit")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async resetPassword(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PasswordResetResponse> {
    const parsedBody = passwordResetRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const result = await this.passwordRecoveryService.resetPassword(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
    res.setHeader("Set-Cookie", this.cookieService.serializeClearCookie());
    return result;
  }

  /**
   * Authenticated account security overview (masked email, pending email, password age, active sessions, MFA status).
   */
  @Get("account/security")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard)
  async getSecurityOverview(@Req() req: AuthRequest): Promise<AccountSecurityOverviewResponse> {
    const session = req.authSession!;
    return this.accountSecurityService.getSecurityOverview(session.userId);
  }

  /**
   * Step-up authenticated password change: rotates current session and revokes all other sessions.
   */
  @Post("password/change")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RateLimitAction("sensitive_account_change")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  async changePassword(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ passwordChanged: true; otherSessionsRevoked: number; csrfToken: string }> {
    const parsedBody = passwordChangeRequestSchema.parse(rawBody);
    const session = req.authSession!;
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const rawSessionToken = this.cookieService.extractSessionCookie(req.headers.cookie) ?? "";
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    const result = await this.accountSecurityService.changePassword(parsedBody, session, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      userAgent,
      requestId: req.requestId ?? "unknown",
      rawSessionToken,
      requestScope,
    });

    res.setHeader(
      "Set-Cookie",
      this.cookieService.serializeSetCookie(result.rawSessionToken, result.cookieMaxAgeSeconds),
    );
    return result.response;
  }

  /**
   * Step 1 of two-step verified email change: verifies current password, creates pending email,
   * notifies old primary email, and queues verification email to new address.
   */
  @Post("email/change")
  @HttpCode(HttpStatus.ACCEPTED)
  @CsrfMode("authenticated")
  @RateLimitAction("sensitive_account_change")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  async requestEmailChange(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<EmailChangeRequestResponse> {
    const parsedBody = emailChangeRequestSchema.parse(rawBody);
    const session = req.authSession!;
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const rawSessionToken = this.cookieService.extractSessionCookie(req.headers.cookie) ?? "";
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    return this.accountSecurityService.requestEmailChange(parsedBody, session, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      userAgent,
      requestId: req.requestId ?? "unknown",
      rawSessionToken,
      requestScope,
    });
  }

  /**
   * Step 2 of two-step verified email change (POST-only single-use confirmation).
   */
  @Post("email/change/confirm")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("email_verification_submit")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async confirmEmailChange(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<EmailChangeConfirmResponse> {
    const parsedBody = emailChangeConfirmRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    return this.accountSecurityService.confirmEmailChange(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }

  /**
   * Phase 1D: Authenticated MFA status overview (no secrets or hashes).
   */
  @Get("mfa/status")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthSessionGuard)
  async getMfaStatus(@Req() req: AuthRequest): Promise<MfaStatusResponse> {
    return this.mfaService.getMfaStatus(req.authSession!);
  }

  /**
   * Phase 1D: Start TOTP enrolment (generates encrypted unverified secret + QR data URL).
   * Supports either an active CSRF-verified session OR a `mfa_enrollment_required` challenge token.
   */
  @Post("mfa/enroll/start")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("mfa_verify")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async startMfaEnrollment(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<MfaEnrollmentStartResponse> {
    const parsedBody = mfaEnrollStartRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const requestId = req.requestId ?? "unknown";
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    if (parsedBody.challengeToken) {
      return this.mfaService.startTotpEnrollment(
        {
          challengeToken: parsedBody.challengeToken,
          label: parsedBody.label,
        },
        {
          ip: net.ip,
          countryApprox: net.countryApprox,
          userAgent,
          requestId,
          requestScope,
        },
      );
    }

    const session = await this.requireAuthenticatedSessionAndCsrf(req);
    return this.mfaService.startTotpEnrollment(
      {
        session,
        label: parsedBody.label,
      },
      {
        ip: net.ip,
        countryApprox: net.countryApprox,
        userAgent,
        requestId,
        requestScope,
      },
    );
  }

  /**
   * Phase 1D: Confirm TOTP enrolment with a live 6-digit code.
   * Activates factor, returns single-use recovery codes ONCE, revokes other sessions,
   * and issues a fresh MFA-verified session cookie when issued.
   */
  @Post("mfa/enroll/confirm")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("mfa_verify")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async confirmMfaEnrollment(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{
    enrolled: true;
    factorId: string;
    recoveryCodes: string[];
    session?: MfaEnrollmentConfirmResult["sessionIssued"] extends infer S
      ? S extends { response: infer R }
        ? R
        : never
      : never;
  }> {
    const parsedBody = mfaEnrollConfirmRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const requestId = req.requestId ?? "unknown";
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
    const rawSessionToken = this.cookieService.extractSessionCookie(req.headers.cookie);

    const session = parsedBody.challengeToken
      ? null
      : await this.requireAuthenticatedSessionAndCsrf(req);

    const result = await this.mfaService.confirmTotpEnrollment(
      {
        factorId: parsedBody.factorId,
        code: parsedBody.code,
        challengeToken: parsedBody.challengeToken,
        session,
      },
      {
        ip: net.ip,
        countryApprox: net.countryApprox,
        userAgent,
        requestId,
        existingSessionRawToken: rawSessionToken,
        requestScope,
      },
    );

    if (result.sessionIssued) {
      res.setHeader(
        "Set-Cookie",
        this.cookieService.serializeSetCookie(
          result.sessionIssued.rawSessionToken,
          result.sessionIssued.cookieMaxAgeSeconds,
        ),
      );
    }

    return {
      enrolled: true,
      factorId: result.factorId,
      recoveryCodes: result.recoveryCodes,
      ...(result.sessionIssued ? { session: result.sessionIssued.response } : {}),
    };
  }

  /**
   * Phase 1D: Complete an active login MFA challenge using TOTP or a single-use recovery code.
   * Issues a session cookie ONLY after MFA verification and live account eligibility pass.
   */
  @Post("mfa/challenge/verify")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("unauthenticated")
  @RateLimitAction("mfa_verify")
  @UseGuards(AuthCsrfGuard, AuthRateLimitGuard)
  async verifyMfaChallenge(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MfaChallengeVerifyResult["response"]> {
    const parsedBody = mfaChallengeVerifyRequestSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const requestId = req.requestId ?? "unknown";
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
    const existingSessionRawToken = this.cookieService.extractSessionCookie(req.headers.cookie);

    const result = await this.mfaService.verifyLoginChallenge(parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      userAgent,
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
   * Phase 1D: Step-up TOTP verification for sensitive administrative operations.
   */
  @Post("mfa/step-up")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RateLimitAction("mfa_verify")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  async verifyMfaStepUp(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
  ): Promise<{ steppedUp: true; lastStepUpAt: string }> {
    const parsedBody = mfaStepUpRequestSchema.parse(rawBody);
    const session = req.authSession!;
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
    return this.mfaService.verifyStepUp(session, parsedBody.code, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      userAgent,
      requestId: req.requestId ?? "unknown",
      requestScope,
    });
  }

  /**
   * Phase 1D: Regenerate single-use recovery codes (requires current password + live TOTP).
   * Atomically invalidates all old recovery codes, revokes other sessions, rotates current session.
   */
  @Post("mfa/recovery-codes/regenerate")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RateLimitAction("sensitive_account_change")
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, AuthRateLimitGuard)
  async regenerateRecoveryCodes(
    @Body() rawBody: unknown,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ recoveryCodes: string[]; otherSessionsRevoked: number; csrfToken: string }> {
    const parsedBody = mfaRegenerateRecoveryCodesRequestSchema.parse(rawBody);
    const session = req.authSession!;
    const net = extractRequestNetworkContext(req, this.config);
    const requestScope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    const rawSessionToken = this.cookieService.extractSessionCookie(req.headers.cookie) ?? "";
    const userAgent =
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    const result = await this.mfaService.regenerateRecoveryCodes(session, parsedBody, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      userAgent,
      requestId: req.requestId ?? "unknown",
      rawSessionToken,
      requestScope,
    });

    res.setHeader(
      "Set-Cookie",
      this.cookieService.serializeSetCookie(result.rawSessionToken, result.cookieMaxAgeSeconds),
    );
    return result.response;
  }

  private async requireAuthenticatedSessionAndCsrf(req: AuthRequest) {
    if (this.cookieService.hasSuspiciousSessionCookies(req.headers.cookie)) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTHENTICATION_REQUIRED",
        message: "Valid authentication session is required.",
      });
    }
    const rawToken = this.cookieService.extractSessionCookie(req.headers.cookie);
    if (!rawToken) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTHENTICATION_REQUIRED",
        message: "Valid authentication session is required.",
      });
    }
    const validated = await this.sessionService.validateSession(rawToken);
    if (!validated) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTHENTICATION_REQUIRED",
        message: "Valid authentication session is required.",
      });
    }
    const csrfHeader =
      typeof req.headers["x-csrf-token"] === "string" ? req.headers["x-csrf-token"] : undefined;
    if (!csrfHeader || !this.csrfService.verifyTokenForSession(validated.sessionId, csrfHeader)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "CSRF_TOKEN_INVALID",
        message: "Missing or invalid CSRF token.",
      });
    }
    return validated;
  }
}
