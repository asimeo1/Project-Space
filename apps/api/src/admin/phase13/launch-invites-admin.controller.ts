import {
  Body,
  Controller,
  Get,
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
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { LaunchInvitesService } from "../../auth/launch-invites.service.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "../phase11/phase11-common.js";

export const LAUNCH_INVITES_SERVICE = Symbol("LAUNCH_INVITES_SERVICE");

const createBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    label: z.string().trim().min(1).max(120).optional(),
    maxUses: z.number().int().min(1).max(10_000).optional(),
    ttlHours: z
      .number()
      .int()
      .min(1)
      .max(24 * 90)
      .optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

@Controller("admin/launch-invites")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class LaunchInvitesAdminController {
  constructor(
    @Inject(APP_CONFIG) private readonly _config: ServerConfig,
    @Inject(LAUNCH_INVITES_SERVICE) private readonly service: LaunchInvitesService,
  ) {}

  @Get()
  @RequirePermission("launch.invites.manage", { requireStepUp: true })
  async list(@Query("limit") limit?: string) {
    return {
      invites: await this.service.listInvites(parseOptionalInt(limit) ?? 50),
    };
  }

  @Post()
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("launch.invites.manage", { requireStepUp: true })
  async create(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = parseBody(createBodySchema, body);
    const created = await this.service.createInvite({
      ...parsed,
      createdByUserId: req.authSession?.userId ?? null,
    });
    return {
      ...created,
      warning:
        "Raw invite token is returned once. Store it securely for hand-off; it cannot be recovered.",
    };
  }

  @Post(":inviteId/revoke")
  @AdminMutation(HttpStatus.OK)
  @RequirePermission("launch.invites.manage", { requireStepUp: true })
  async revoke(@Req() req: RbacRequest, @Param("inviteId") inviteId: string) {
    return this.service.revokeInvite(
      parseUuidParam(inviteId, "inviteId"),
      req.authSession?.userId ?? null,
    );
  }
}
