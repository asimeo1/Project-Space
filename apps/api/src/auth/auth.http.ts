import {
  ArgumentsHost,
  CanActivate,
  Catch,
  ExecutionContext,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import type { ServerConfig } from "@retro-social/config";
import type { DbHandle } from "@retro-social/db/client";
import { APP_CONFIG } from "../tokens.js";
import {
  AUTH_COOKIE_SERVICE,
  AUTH_CSRF_SERVICE,
  AUTH_DB_HANDLE,
  AUTH_RATE_LIMIT_SERVICE,
  AUTH_SESSION_SERVICE,
} from "./auth.tokens.js";
import { AuthApiError, mapZodErrorToAuthApiError } from "./auth.errors.js";
import { resolveTrustedClientIp, resolveTrustedCountryApprox } from "./client-ip.js";
import { MAX_AUTH_REQUEST_BODY_BYTES } from "./contracts/auth.contracts.js";
import { CookieService } from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import { MfaEncryptionError } from "./mfa-key-provider.js";
import { PasswordHashOverloadError } from "./password.service.js";
import {
  AuthRateLimitService,
  RateLimitUnavailableError,
  type AuthRateLimitControl,
  type RateLimitRequestScope,
} from "./rate-limit.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { SessionService, type ValidatedSessionContext } from "./session.service.js";

export type CsrfProtectionMode = "unauthenticated" | "authenticated" | "logout";

export const CSRF_MODE_KEY = "auth:csrf_mode";
export const RATE_LIMIT_CONTROL_KEY = "auth:rate_limit_control";
export const ALLOW_RESTRICTED_APPEALS_KEY = "auth:allow_restricted_appeals";

export type AuthRateLimitActionControl = Exclude<AuthRateLimitControl, "global_auth">;

export const CsrfMode = (mode: CsrfProtectionMode) => SetMetadata(CSRF_MODE_KEY, mode);
export const RateLimitAction = (control: AuthRateLimitActionControl) =>
  SetMetadata(RATE_LIMIT_CONTROL_KEY, control);
export const AllowRestrictedAppealsSession = () => SetMetadata(ALLOW_RESTRICTED_APPEALS_KEY, true);

export interface AuthRequest extends Request {
  requestId?: string;
  authSession?: ValidatedSessionContext;
  authRateLimitScope?: RateLimitRequestScope;
  authClientIp?: string;
  authCountryApprox?: string | null;
}

const DEFAULT_NON_AUTH_BODY_LIMIT_BYTES = 102_400;

/**
 * Sets mandatory defensive HTTP headers on all `/v1/auth/*` responses (including errors).
 */
export function applyAuthSecurityHeaders(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
}

function getHeaderSingle(req: Request, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" ? val : undefined;
}

function resolveRequestHostname(req: Request, config: ServerConfig): string {
  try {
    return new URL(config.public.publicOrigin).hostname;
  } catch {
    return req.hostname || "localhost";
  }
}

export function extractRequestNetworkContext(
  req: AuthRequest,
  config: ServerConfig,
): { ip: string; countryApprox: string | null; hostname: string } {
  const ip = req.authClientIp ?? resolveTrustedClientIp(req, config.trustedProxyHops) ?? "0.0.0.0";
  const countryApprox =
    req.authCountryApprox !== undefined
      ? req.authCountryApprox
      : resolveTrustedCountryApprox(req, config.trustedProxyHops, config.trustCloudflareHeaders);
  req.authClientIp = ip;
  req.authCountryApprox = countryApprox;
  return { ip, countryApprox, hostname: resolveRequestHostname(req, config) };
}

/**
 * Pre-parse security headers + strict body-size & JSON parser middleware.
 * - Enforces `MAX_AUTH_REQUEST_BODY_BYTES` (16 KiB) on `/v1/auth*` BEFORE JSON parsing or crypto,
 *   rejecting both oversized `Content-Length` headers and chunked/unbounded streams with `413`.
 * - Applies `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and frame/MIME protections
 *   to EVERY `/v1/auth*` response, including `4xx` / `5xx` errors.
 */
export function createAuthBodyLimitAndHeadersMiddleware() {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const isProtectedSecurityRoute =
      req.path === "/v1/auth" ||
      req.path.startsWith("/v1/auth/") ||
      req.path === "/v1/admin" ||
      req.path.startsWith("/v1/admin/") ||
      req.path === "/v1/appeals" ||
      req.path.startsWith("/v1/appeals/");
    const isSensitiveFinancialRoute =
      req.path === "/v1/account/billing" ||
      req.path.startsWith("/v1/account/billing/") ||
      req.path === "/v1/payments/invoices" ||
      req.path.startsWith("/v1/payments/invoices/");
    if (isProtectedSecurityRoute || isSensitiveFinancialRoute) {
      applyAuthSecurityHeaders(res);
    }

    const method = req.method.toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      next();
      return;
    }

    const isRichContentRoute =
      req.path === "/v1/blogs" ||
      req.path.startsWith("/v1/blogs/") ||
      req.path === "/v1/forums" ||
      req.path.startsWith("/v1/forums/");

    const maxBytes = isProtectedSecurityRoute
      ? MAX_AUTH_REQUEST_BODY_BYTES
      : isRichContentRoute
        ? 144 * 1024
        : DEFAULT_NON_AUTH_BODY_LIMIT_BYTES;
    const requestId = req.requestId ?? "unknown";

    const contentLengthHeader = getHeaderSingle(req, "content-length");
    if (contentLengthHeader !== undefined) {
      const declaredLength = Number(contentLengthHeader);
      if (!Number.isFinite(declaredLength) || declaredLength < 0) {
        res.status(HttpStatus.BAD_REQUEST).json({
          code: "INVALID_CONTENT_LENGTH",
          message: "Invalid Content-Length header.",
          requestId,
        });
        return;
      }
      if (declaredLength > maxBytes) {
        res.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
          code: "PAYLOAD_TOO_LARGE",
          message: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
          requestId,
        });
        return;
      }
    }

    // If a body was already parsed (e.g. custom adapter), keep going.
    if (req.body !== undefined) {
      next();
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;

    req.on("data", (chunk: Buffer | string) => {
      if (aborted) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        req.pause();
        res.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
          code: "PAYLOAD_TOO_LARGE",
          message: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
          requestId,
        });
        return;
      }
      chunks.push(buf);
    });

    req.on("end", () => {
      if (aborted) return;
      if (totalBytes === 0) {
        req.body = {};
        next();
        return;
      }

      const contentType = (getHeaderSingle(req, "content-type") ?? "").toLowerCase();
      if (isProtectedSecurityRoute && !contentType.includes("application/json")) {
        res.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE).json({
          code: "UNSUPPORTED_MEDIA_TYPE",
          message:
            "Authentication and administrative endpoints require application/json request bodies.",
          requestId,
        });
        return;
      }

      const rawBuffer = Buffer.concat(chunks);
      (req as AuthRequest & { rawBody?: Buffer }).rawBody = rawBuffer;
      const rawText = rawBuffer.toString("utf8").trim();
      if (!rawText) {
        req.body = {};
        next();
        return;
      }

      try {
        const parsed: unknown = JSON.parse(rawText);
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          res.status(HttpStatus.BAD_REQUEST).json({
            code: "INVALID_JSON",
            message: "Request body must be a valid JSON object.",
            requestId,
          });
          return;
        }
        req.body = parsed;
        next();
      } catch {
        res.status(HttpStatus.BAD_REQUEST).json({
          code: "INVALID_JSON",
          message: "Request body contains malformed JSON.",
          requestId,
        });
      }
    });

    req.on("error", () => {
      if (aborted) return;
      aborted = true;
      res.status(HttpStatus.BAD_REQUEST).json({
        code: "REQUEST_ABORTED",
        message: "Request stream could not be read.",
        requestId,
      });
    });
  };
}

/**
 * Guard validating authoritative PostgreSQL-backed session cookie + live account eligibility.
 * Fails closed with `401 AUTHENTICATION_REQUIRED` if missing, invalid, expired, revoked,
 * duplicate/smuggled, or account ineligible.
 */
@Injectable()
export class AuthSessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_COOKIE_SERVICE) private readonly cookieService: CookieService,
    @Inject(AUTH_SESSION_SERVICE) private readonly sessionService: SessionService,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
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
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTHENTICATION_REQUIRED",
        message: "Valid authentication session is required.",
      });
    }

    const rawToken = this.cookieService.extractSessionCookie(cookieHeader);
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

    // Strict separation between restricted appeal sessions and ordinary authenticated sessions.
    const allowRestrictedAppeals = Boolean(
      this.reflector.getAllAndOverride<boolean>(ALLOW_RESTRICTED_APPEALS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]),
    );
    if (validated.sessionScope === "restricted_appeals" && !allowRestrictedAppeals) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "RESTRICTED_SESSION_SCOPE",
        message: "Restricted appeal sessions cannot access standard platform endpoints.",
      });
    }

    req.authSession = validated;
    return true;
  }
}

/**
 * Optional session guard for public-read endpoints (e.g. approved public media derivatives,
 * public user profiles, browse/search). Rejects smuggled cookies fail-closed; if a valid
 * standard session cookie is present, attaches `req.authSession`, otherwise proceeds anonymously.
 */
@Injectable()
export class OptionalAuthSessionGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_COOKIE_SERVICE) private readonly cookieService: CookieService,
    @Inject(AUTH_SESSION_SERVICE) private readonly sessionService: SessionService,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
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
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTHENTICATION_REQUIRED",
        message: "Invalid or duplicated session cookies.",
      });
    }

    const rawToken = this.cookieService.extractSessionCookie(cookieHeader);
    if (!rawToken) {
      req.authSession = undefined;
      return true;
    }

    const validated = await this.sessionService.validateSession(rawToken);
    if (validated && validated.sessionScope === "standard") {
      req.authSession = validated;
    } else {
      req.authSession = undefined;
    }
    return true;
  }
}

/**
 * Guard enforcing origin/Fetch-Metadata and session-bound CSRF token verification.
 */
@Injectable()
export class AuthCsrfGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_CSRF_SERVICE) private readonly csrfService: CsrfService,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const mode = this.reflector.getAllAndOverride<CsrfProtectionMode | undefined>(CSRF_MODE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!mode) return true;

    const req = context.switchToHttp().getRequest<AuthRequest>();
    const allowedOrigins = this.getAllowedOrigins();
    const origin = getHeaderSingle(req, "origin");
    const referer = getHeaderSingle(req, "referer");
    const secFetchSite = getHeaderSingle(req, "sec-fetch-site");
    const csrfToken = getHeaderSingle(req, "x-csrf-token");

    const decision =
      mode === "authenticated"
        ? this.csrfService.verifyAuthenticatedMutation({
            method: req.method,
            allowedOrigins,
            origin,
            referer,
            secFetchSite,
            sessionId: req.authSession?.sessionId ?? "",
            csrfToken,
          })
        : this.csrfService.verifyUnauthenticatedMutation({
            method: req.method,
            allowedOrigins,
            origin,
            referer,
            secFetchSite,
          });

    if (!decision.allowed) {
      const isTokenReason =
        typeof decision.reason === "string" && decision.reason.toLowerCase().includes("csrf token");
      if (!isTokenReason) {
        const net = extractRequestNetworkContext(req, this.config);
        await recordAuthSecurityEvent(this.dbHandle.db, {
          category: "auth.activity.suspicious",
          outcome: "denied",
          userId: req.authSession?.userId ?? null,
          sessionId: req.authSession?.sessionId ?? null,
          requestId: req.requestId ?? null,
          ip: net.ip,
          countryApprox: net.countryApprox,
          meta: {
            signal: "csrf_origin_mismatch",
            severity: "medium",
          },
        }).catch(() => {});
      }

      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: isTokenReason ? "CSRF_TOKEN_INVALID" : "CSRF_ORIGIN_INVALID",
        message: isTokenReason
          ? "Missing or invalid CSRF token."
          : "Cross-origin or untrusted request origin rejected.",
      });
    }

    return true;
  }

  private getAllowedOrigins(): string[] {
    const set = new Set<string>();
    if (this.config.public.publicOrigin) {
      set.add(this.config.public.publicOrigin);
    }
    for (const o of this.config.corsOrigins) {
      set.add(o);
    }
    return Array.from(set);
  }
}

/**
 * Pre-validation global + IP (and authenticated session/account) rate-limit guard.
 * Guarantees `global_auth` and IP buckets are enforced BEFORE request body validation,
 * DB lookups, or attacker-controlled identifier buckets are allocated.
 * Fails closed (`503`) if Redis is unavailable.
 */
@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_RATE_LIMIT_SERVICE) private readonly rateLimitService: AuthRateLimitService,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const control = this.reflector.getAllAndOverride<AuthRateLimitActionControl | undefined>(
      RATE_LIMIT_CONTROL_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!control) return true;

    const req = context.switchToHttp().getRequest<AuthRequest>();
    const net = extractRequestNetworkContext(req, this.config);
    const scope = req.authRateLimitScope ?? this.rateLimitService.createRequestScope();
    req.authRateLimitScope = scope;

    const decision = await this.rateLimitService.consumeControl(
      control,
      {
        ip: net.ip,
        accountId: req.authSession?.userId,
        sessionId: req.authSession?.sessionId,
      },
      { requestScope: scope },
    );

    if (!decision.allowed) {
      // Avoid security-event write amplification during global-ceiling flood attacks.
      if (decision.dimension !== "global") {
        await recordAuthSecurityEvent(this.dbHandle.db, {
          category: "auth.rate_limit.triggered",
          outcome: "denied",
          userId: req.authSession?.userId ?? null,
          sessionId: req.authSession?.sessionId ?? null,
          requestId: req.requestId ?? null,
          ip: net.ip,
          countryApprox: net.countryApprox,
          meta: {
            control: decision.control,
            dimension: decision.dimension,
            retryAfterSeconds: decision.retryAfterSeconds,
          },
        }).catch(() => {});
      }

      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again later.",
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }

    return true;
  }
}

/**
 * Global safe exception filter for the API.
 * Maps domain errors, overload/dependency failures, validation errors, and unexpected exceptions
 * into structured Problem+JSON responses without leaking stack traces, SQL errors, or secrets.
 */
@Catch()
export class AuthHttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<AuthRequest>();
    const res = ctx.getResponse<Response>();

    if (
      req.path === "/v1/auth" ||
      req.path.startsWith("/v1/auth/") ||
      req.path === "/v1/admin" ||
      req.path.startsWith("/v1/admin/")
    ) {
      applyAuthSecurityHeaders(res);
    }

    const requestId = req.requestId ?? "unknown";

    if (exception instanceof AuthApiError) {
      if (exception.retryAfterSeconds !== undefined) {
        res.setHeader("Retry-After", String(exception.retryAfterSeconds));
      }
      res.status(exception.statusCode).json(exception.toResponse(requestId));
      return;
    }

    if (exception instanceof ZodError) {
      const mapped = mapZodErrorToAuthApiError(exception);
      res.status(mapped.statusCode).json(mapped.toResponse(requestId));
      return;
    }

    if (exception instanceof RateLimitUnavailableError) {
      res.setHeader("Retry-After", "5");
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        code: "AUTH_SECURITY_DEPENDENCY_UNAVAILABLE",
        message:
          "Authentication protection services are temporarily unavailable. Please try again shortly.",
        requestId,
        retryAfterSeconds: 5,
      });
      return;
    }

    if (exception instanceof MfaEncryptionError) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        code: exception.code,
        message: "Multi-factor authentication cryptography service is currently unavailable.",
        requestId,
      });
      return;
    }

    if (exception instanceof PasswordHashOverloadError) {
      res.setHeader("Retry-After", "5");
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        code: "AUTH_OVERLOADED",
        message: "Authentication service is temporarily busy. Please try again shortly.",
        requestId,
        retryAfterSeconds: 5,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      res.status(status).json({
        code: status === HttpStatus.NOT_FOUND ? "NOT_FOUND" : `HTTP_${status}`,
        message:
          status === HttpStatus.NOT_FOUND
            ? "Endpoint not found."
            : status >= 500
              ? "An internal error occurred."
              : "Request could not be processed.",
        requestId,
      });
      return;
    }

    // Never expose internal exception messages or stack traces to HTTP clients.
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
      requestId,
    });
  }
}
