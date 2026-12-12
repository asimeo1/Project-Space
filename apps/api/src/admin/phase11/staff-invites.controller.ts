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
  Query,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import { STAFF_ROLE_KEYS, type RoleKey } from "@retro-social/db/client";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  RateLimitAction,
} from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "./phase11-common.js";
import { STAFF_INVITES_SERVICE } from "./phase11.tokens.js";
import { StaffInvitesService } from "./staff-invites.service.js";

const createInviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    roleKey: z.enum(STAFF_ROLE_KEYS as unknown as [RoleKey, ...RoleKey[]]),
    ttlHours: z.number().int().min(1).max(72).optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

const revokeInviteSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

const acceptInviteSchema = z.object({ token: z.string().min(32).max(256) }).strict();

@Controller("admin/staff-invites")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class StaffInvitesController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(STAFF_INVITES_SERVICE) private readonly service: StaffInvitesService,
  ) {}

  @Post()
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("staff.invite", { requireStepUp: true })
  async create(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.createInvite(
      req.authSession!,
      parseBody(createInviteSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get()
  @RequirePermission("staff.invite", { requireStepUp: true })
  async list(
    @Req() req: RbacRequest,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.listInvites(
      req.authSession!,
      {
        status: status === "all" ? "all" : "pending",
        limit: parseOptionalInt(limit),
        offset: parseOptionalInt(offset),
      },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":inviteId/revoke")
  @AdminMutation()
  @RequirePermission("staff.invite", { requireStepUp: true })
  async revoke(
    @Req() req: RbacRequest,
    @Param("inviteId") inviteId: string,
    @Body() body: unknown,
  ) {
    return this.service.revokeInvite(
      req.authSession!,
      parseUuidParam(inviteId, "INVALID_INVITE_ID"),
      parseBody(revokeInviteSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }
}

/**
 * Authenticated, CSRF-protected, rate-limited accept endpoint. The invitee must be signed in to the
 * account that owns the invited (verified) email. Grants the staff role with a REQUIRED, UNVERIFIED
 * MFA factor — staff access stays inactive until MFA enrolment is verified.
 */
@Controller("auth/staff-invites")
@UseFilters(AuthHttpExceptionFilter)
export class StaffInviteAcceptController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(STAFF_INVITES_SERVICE) private readonly service: StaffInvitesService,
  ) {}

  @Post("accept")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @CsrfMode("authenticated")
  @RateLimitAction("email_verification_submit")
  @UseGuards(AuthRateLimitGuard, AuthSessionGuard, AuthCsrfGuard)
  async accept(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = parseBody(acceptInviteSchema, body);
    return this.service.acceptInvite(
      parsed.token,
      buildPhase11Ctx(req, this.config),
      req.authSession,
    );
  }
}
