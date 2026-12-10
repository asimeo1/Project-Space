import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import {
  ROLE_DEFINITIONS,
  ROLE_KEYS,
  type InvestigationResourceScope,
  type RoleKey,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import {
  AuthCsrfGuard,
  AuthSessionGuard,
  CsrfMode,
  extractRequestNetworkContext,
} from "../auth/auth.http.js";
import { AUTH_RBAC_SERVICE } from "../auth/auth.tokens.js";
import { APP_CONFIG } from "../tokens.js";
import {
  RbacPermissionGuard,
  RequirePermission,
  RequireStaffSession,
  type RbacRequest,
} from "./rbac.guard.js";
import { RbacService } from "./rbac.service.js";

const roleKeyValues = Object.values(ROLE_KEYS) as [RoleKey, ...RoleKey[]];

const assignOrRevokeRoleSchema = z
  .object({
    targetUserId: z.string().uuid(),
    roleKey: z.enum(roleKeyValues),
    reason: z.string().min(5).max(500),
  })
  .strict();

const createInvestigationGrantSchema = z
  .object({
    caseRef: z.string().regex(/^[A-Za-z0-9._:-]{3,64}$/),
    granteeUserId: z.string().uuid(),
    targetUserId: z.string().uuid(),
    targetConversationId: z.string().uuid().optional(),
    resourceScope: z.enum([
      "moderation_evidence",
      "private_messages",
      "age_assurance_evidence",
      "security_records",
    ]),
    purpose: z.string().min(10).max(1000),
    ttlMinutes: z.number().int().min(5).max(1_440),
  })
  .strict();

const grantIdParamSchema = z.object({ grantId: z.string().uuid() }).strict();

const investigationCheckQuerySchema = z
  .object({
    scope: z.enum([
      "moderation_evidence",
      "private_messages",
      "age_assurance_evidence",
      "security_records",
    ]),
    targetUserId: z.string().uuid(),
  })
  .strict();

/**
 * Phase 1D audited administrative RBAC & investigation boundary controller.
 * Enforces: AuthSessionGuard -> RbacPermissionGuard (staff MFA session + live PG permission + step-up)
 * -> AuthCsrfGuard on all mutations. No full admin dashboard UI is built in Phase 1D.
 */
@Controller("admin/rbac")
export class RbacController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_RBAC_SERVICE) private readonly rbacService: RbacService,
  ) {}

  @Get("me")
  @RequireStaffSession()
  @UseGuards(AuthSessionGuard, RbacPermissionGuard)
  async getMyStaffAccess(@Req() req: RbacRequest) {
    const snap = req.rbacSnapshot!;
    const session = req.authSession!;
    return {
      userId: snap.userId,
      roles: snap.roleKeys,
      staffRoles: snap.staffRoleKeys,
      permissions: Array.from(snap.permissions).sort(),
      sessionPrivilegeTier: session.sessionPrivilegeTier,
      mfaVerifiedAt: session.mfaVerifiedAt?.toISOString() ?? null,
      lastStepUpAt: session.lastStepUpAt?.toISOString() ?? null,
    };
  }

  @Get("roles")
  @RequirePermission("staff.roles.assign")
  @UseGuards(AuthSessionGuard, RbacPermissionGuard)
  async listRoleCatalogue() {
    return {
      status: "proposed_defaults",
      roles: ROLE_DEFINITIONS.map((r) => ({
        key: r.key,
        name: r.name,
        description: r.description,
        permissions: r.permissions,
      })),
    };
  }

  @Post("roles/assign")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RequirePermission("staff.roles.assign", { requireStepUp: true })
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, RbacPermissionGuard)
  async assignRole(@Body() rawBody: unknown, @Req() req: RbacRequest) {
    const body = assignOrRevokeRoleSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    return this.rbacService.assignRole(req.authSession!, body, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }

  @Post("roles/revoke")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RequirePermission("staff.roles.assign", { requireStepUp: true })
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, RbacPermissionGuard)
  async revokeRole(@Body() rawBody: unknown, @Req() req: RbacRequest) {
    const body = assignOrRevokeRoleSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    return this.rbacService.revokeRole(req.authSession!, body, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }

  @Post("investigations/grants")
  @HttpCode(HttpStatus.CREATED)
  @CsrfMode("authenticated")
  @RequirePermission("incidents.manage", { requireStepUp: true })
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, RbacPermissionGuard)
  async createInvestigationGrant(@Body() rawBody: unknown, @Req() req: RbacRequest) {
    const body = createInvestigationGrantSchema.parse(rawBody);
    const net = extractRequestNetworkContext(req, this.config);
    return this.rbacService.createInvestigationGrant(req.authSession!, body, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }

  @Post("investigations/grants/:grantId/revoke")
  @HttpCode(HttpStatus.OK)
  @CsrfMode("authenticated")
  @RequirePermission("incidents.manage", { requireStepUp: true })
  @UseGuards(AuthSessionGuard, AuthCsrfGuard, RbacPermissionGuard)
  async revokeInvestigationGrant(@Param("grantId") rawGrantId: string, @Req() req: RbacRequest) {
    const { grantId } = grantIdParamSchema.parse({ grantId: rawGrantId });
    const net = extractRequestNetworkContext(req, this.config);
    return this.rbacService.revokeInvestigationGrant(req.authSession!, grantId, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }

  /**
   * Foundational investigation boundary verification endpoint: enforces BOTH the granular
   * permission AND an active case-based `investigation_access_grants` row (even for Owner).
   */
  @Get("investigations/access-check")
  @UseGuards(AuthSessionGuard)
  async checkInvestigationBoundary(
    @Query("scope") scope: string,
    @Query("targetUserId") targetUserId: string | undefined,
    @Req() req: RbacRequest,
  ) {
    const parsed = investigationCheckQuerySchema.parse({ scope, targetUserId });
    const permissionByScope: Record<
      InvestigationResourceScope,
      "investigations.conversation" | "evidence.view" | "users.security.ip_history"
    > = {
      private_messages: "investigations.conversation",
      age_assurance_evidence: "evidence.view",
      moderation_evidence: "evidence.view",
      security_records: "users.security.ip_history",
    };

    const net = extractRequestNetworkContext(req, this.config);
    const perm = permissionByScope[parsed.scope];
    if (!perm) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_INVESTIGATION_SCOPE",
        message: "Unknown investigation scope.",
      });
    }

    await this.rbacService.assertAuthorized(
      req.authSession!,
      {
        permission: perm,
        requireStepUp: true,
        investigationScope: parsed.scope,
        targetUserId: parsed.targetUserId,
      },
      {
        ip: net.ip,
        countryApprox: net.countryApprox,
        requestId: req.requestId ?? "unknown",
      },
    );

    return {
      authorized: true,
      scope: parsed.scope,
      targetUserId: parsed.targetUserId ?? null,
    };
  }
}
