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
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
} from "../phase11/phase11-common.js";
import { CentralLogsService, LOG_SEVERITIES, LOG_SOURCES } from "./central-logs.service.js";
import { CENTRAL_LOGS_SERVICE } from "./phase12.tokens.js";

const listQuerySchema = z
  .object({
    source: z.enum(LOG_SOURCES).optional(),
    severity: z.enum(LOG_SEVERITIES).optional(),
    service: z.string().trim().max(64).optional(),
    category: z.string().trim().max(64).optional(),
    outcome: z.enum(["success", "failure", "denied", "error"]).optional(),
    q: z.string().trim().max(64).optional(),
    from: z.string().trim().max(40).optional(),
    to: z.string().trim().max(40).optional(),
  })
  .strict();

/**
 * Phase 12 central log viewer (`/v1/admin/logs`).
 * Distinct from the legacy `/v1/admin/logs/security` and `/v1/admin/logs/audit` single-source routes.
 */
@Controller("admin/logs")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class CentralLogsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(CENTRAL_LOGS_SERVICE) private readonly service: CentralLogsService,
  ) {}

  @Get()
  @RequirePermission("ops.logs.read")
  async list(
    @Req() req: RbacRequest,
    @Query() query: Record<string, string | undefined>,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const q = parseBody(listQuerySchema, {
      source: query.source || undefined,
      severity: query.severity || undefined,
      service: query.service || undefined,
      category: query.category || undefined,
      outcome: query.outcome || undefined,
      q: query.q || undefined,
      from: query.from || undefined,
      to: query.to || undefined,
    });
    return this.service.listLogs(
      req.authSession!,
      {
        sources: q.source ? [q.source] : undefined,
        severity: q.severity,
        service: q.service,
        category: q.category,
        outcome: q.outcome,
        q: q.q,
        from: q.from,
        to: q.to,
        limit: parseOptionalInt(limit),
        offset: parseOptionalInt(offset),
      },
      buildPhase11Ctx(req, this.config),
    );
  }
}
