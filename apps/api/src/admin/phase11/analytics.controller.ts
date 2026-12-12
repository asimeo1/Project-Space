import {
  Controller,
  Get,
  Inject,
  Query,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import { AnalyticsService } from "./analytics.service.js";
import { AdminNoStoreInterceptor, buildPhase11Ctx } from "./phase11-common.js";
import { ANALYTICS_SERVICE } from "./phase11.tokens.js";

@Controller("admin/analytics")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class AnalyticsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(ANALYTICS_SERVICE) private readonly service: AnalyticsService,
  ) {}

  /** Aggregated, non-PII metrics for an explicit UTC date range (`?from=YYYY-MM-DD&to=YYYY-MM-DD`). */
  @Get()
  @RequirePermission("analytics.aggregated")
  async getMetrics(
    @Req() req: RbacRequest,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.service.getAggregatedMetrics(
      req.authSession!,
      { from, to },
      buildPhase11Ctx(req, this.config),
    );
  }
}
