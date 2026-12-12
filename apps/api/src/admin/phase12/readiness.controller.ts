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
import { READINESS_SERVICE } from "./phase12.tokens.js";
import { ReadinessService } from "./readiness.service.js";

/** Phase 12 production-readiness register view (`/v1/admin/readiness`). Read-only. */
@Controller("admin/readiness")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class ReadinessController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(READINESS_SERVICE) private readonly service: ReadinessService,
  ) {}

  @Get()
  @RequirePermission("ops.readiness.read")
  async get(@Req() req: RbacRequest) {
    return this.service.getReadiness(req.authSession!, buildPhase11Ctx(req, this.config));
  }
}
