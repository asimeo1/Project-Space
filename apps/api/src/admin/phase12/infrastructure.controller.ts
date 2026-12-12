import {
  Controller,
  Get,
  Inject,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import { AdminNoStoreInterceptor, buildPhase11Ctx } from "../phase11/phase11-common.js";
import { InfrastructureService } from "./infrastructure.service.js";
import { INFRASTRUCTURE_SERVICE } from "./phase12.tokens.js";

/** Phase 12 infrastructure health (`/v1/admin/infrastructure`). Read-only. */
@Controller("admin/infrastructure")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class InfrastructureController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(INFRASTRUCTURE_SERVICE) private readonly service: InfrastructureService,
  ) {}

  @Get()
  @RequirePermission("ops.infrastructure.read")
  async get(@Req() req: RbacRequest) {
    return this.service.getInfrastructure(req.authSession!, buildPhase11Ctx(req, this.config));
  }
}
