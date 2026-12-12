import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
} from "../phase11/phase11-common.js";
import { assertMaintenanceBodyKeysAllowed, MaintenanceService } from "./maintenance.service.js";
import { MAINTENANCE_SERVICE } from "./phase12.tokens.js";

const updateSchema = z
  .object({
    maintenanceMode: z.boolean().optional(),
    registrationDisabled: z.boolean().optional(),
    uploadsDisabled: z.boolean().optional(),
    financeInvoicesDisabled: z.boolean().optional(),
    readOnlyMode: z.boolean().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

/**
 * Phase 12 platform maintenance flags (`/v1/admin/ops/maintenance`).
 * Restrictive locks only: never enables PUBLIC_REGISTRATION or finance activation.
 */
@Controller("admin/ops/maintenance")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class MaintenanceController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(MAINTENANCE_SERVICE) private readonly service: MaintenanceService,
  ) {}

  @Get()
  @RequirePermission("ops.infrastructure.read")
  async get(@Req() req: RbacRequest) {
    return this.service.getState(req.authSession!, buildPhase11Ctx(req, this.config));
  }

  @Post()
  @AdminMutation()
  @RequirePermission("ops.maintenance.manage", { requireStepUp: true })
  async update(@Req() req: RbacRequest, @Body() body: unknown) {
    assertMaintenanceBodyKeysAllowed(body);
    return this.service.updateState(
      req.authSession!,
      parseBody(updateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }
}
