import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ServerConfig } from "@retro-social/config";
import type { InvestigationResourceScope, PermissionKey } from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { extractRequestNetworkContext, type AuthRequest } from "../auth/auth.http.js";
import { AUTH_RBAC_SERVICE } from "../auth/auth.tokens.js";
import { APP_CONFIG } from "../tokens.js";
import {
  RbacService,
  type AuthorizationRequirement,
  type LiveAuthorizationSnapshot,
} from "./rbac.service.js";

export const RBAC_REQUIREMENT_KEY = "rbac:requirement";

export interface RbacRequest extends AuthRequest {
  rbacSnapshot?: LiveAuthorizationSnapshot;
}

/**
 * Declares an explicit server-side permission requirement on a controller route.
 * Deny-by-default: routes protected by `RbacPermissionGuard` without an explicit requirement fail closed.
 */
export const RequirePermission = (
  permission: PermissionKey,
  options?: {
    requireStepUp?: boolean;
    investigationScope?: InvestigationResourceScope;
  },
) =>
  SetMetadata<string, AuthorizationRequirement>(RBAC_REQUIREMENT_KEY, {
    permission,
    requireStepUp: options?.requireStepUp,
    investigationScope: options?.investigationScope,
  });

/**
 * Requires a verified staff MFA session (for endpoints like `GET /v1/admin/rbac/me`).
 */
export const RequireStaffSession = () =>
  SetMetadata<string, AuthorizationRequirement>(RBAC_REQUIREMENT_KEY, {});

@Injectable()
export class RbacPermissionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_RBAC_SERVICE) private readonly rbacService: RbacService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RbacRequest>();
    const requirement = this.reflector.getAllAndOverride<AuthorizationRequirement | undefined>(
      RBAC_REQUIREMENT_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Deny by default if guard is applied without an explicit metadata requirement.
    if (!requirement) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "AUTHORIZATION_DENIED_BY_DEFAULT",
        message: "Access denied by default.",
      });
    }

    if (!req.authSession) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "UNAUTHENTICATED",
        message: "Authentication is required.",
      });
    }

    const net = extractRequestNetworkContext(req, this.config);
    const snapshot = await this.rbacService.assertAuthorized(req.authSession, requirement, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });

    req.rbacSnapshot = snapshot;
    return true;
  }
}
