import {
  applyDecorators,
  HttpCode,
  HttpStatus,
  Injectable,
  UseGuards,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import type { Response } from "express";
import type { Observable } from "rxjs";
import { z, type ZodType } from "zod";
import { AuthApiError, mapZodErrorToAuthApiError } from "../../auth/auth.errors.js";
import { AuthCsrfGuard, CsrfMode, extractRequestNetworkContext } from "../../auth/auth.http.js";
import type { RbacRequest } from "../../rbac/rbac.guard.js";
import type { RbacRequestContext } from "../../rbac/rbac.service.js";

export const uuidSchema = z.string().uuid();

/** Forces `Cache-Control: no-store` on every Phase 11 admin response. */
@Injectable()
export class AdminNoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader("Cache-Control", "no-store");
    return next.handle();
  }
}

/** Mutating admin route: CSRF (authenticated mode) + explicit HTTP status. */
export function AdminMutation(status: HttpStatus = HttpStatus.OK) {
  return applyDecorators(HttpCode(status), UseGuards(AuthCsrfGuard), CsrfMode("authenticated"));
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw mapZodErrorToAuthApiError(parsed.error);
  }
  return parsed.data;
}

export function parseUuidParam(value: string, code = "INVALID_IDENTIFIER"): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code,
      message: "A valid identifier is required.",
    });
  }
  return parsed.data;
}

export function buildPhase11Ctx(req: RbacRequest, config: ServerConfig): RbacRequestContext {
  const net = extractRequestNetworkContext(req, config);
  return {
    ip: net.ip,
    countryApprox: net.countryApprox,
    requestId: req.requestId ?? "unknown",
  };
}

export function clampLimit(raw: number | undefined, defaultLimit = 25, maxLimit = 100): number {
  if (raw === undefined || !Number.isFinite(raw)) return defaultLimit;
  return Math.max(1, Math.min(maxLimit, Math.floor(raw)));
}

export function clampOffset(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

export function parseOptionalInt(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

/** Escapes `%`, `_`, and `\` for safe ILIKE patterns. */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[%_\\]/g, "\\$&");
}

export function notFound(code: string, message: string): AuthApiError {
  return new AuthApiError({ statusCode: HttpStatus.NOT_FOUND, code, message });
}

export function conflict(code: string, message: string): AuthApiError {
  return new AuthApiError({ statusCode: HttpStatus.CONFLICT, code, message });
}

export function badRequest(code: string, message: string): AuthApiError {
  return new AuthApiError({ statusCode: HttpStatus.BAD_REQUEST, code, message });
}

export function forbidden(code: string, message: string): AuthApiError {
  return new AuthApiError({ statusCode: HttpStatus.FORBIDDEN, code, message });
}

/** `local` and `test` are the only environments that may perform local-only simulated sends. */
export function isLocalOrTestEnv(appEnv: string): boolean {
  return appEnv === "local" || appEnv === "test";
}

export function isoOrNull(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}
