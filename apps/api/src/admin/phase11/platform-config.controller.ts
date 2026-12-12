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
import {
  RbacPermissionGuard,
  RequirePermission,
  RequireStaffSession,
  type RbacRequest,
} from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "./phase11-common.js";
import { PLATFORM_CONFIG_SERVICE } from "./phase11.tokens.js";
import { PlatformConfigService } from "./platform-config.service.js";

const proposeSchema = z
  .object({
    configKey: z.string().trim().min(3).max(64),
    payload: z.record(z.string(), z.unknown()),
    changeSummary: z.string().trim().min(10).max(1000),
  })
  .strict();

const decisionSchema = z.object({ decisionNote: z.string().trim().min(4).max(500) }).strict();
const activateSchema = z.object({ reason: z.string().trim().min(4).max(500) }).strict();
const rollbackSchema = z
  .object({
    targetRevisionId: z.string().uuid().optional(),
    reason: z.string().trim().min(4).max(500),
  })
  .strict();

@Controller("admin/config")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class PlatformConfigController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(PLATFORM_CONFIG_SERVICE) private readonly service: PlatformConfigService,
  ) {}

  /** Service re-asserts propose-or-approve permission. */
  @Get("revisions")
  @RequireStaffSession()
  async list(
    @Req() req: RbacRequest,
    @Query("configKey") configKey?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.listRevisions(
      req.authSession!,
      {
        configKey: configKey?.trim() || undefined,
        status: status?.trim() || undefined,
        limit: parseOptionalInt(limit),
        offset: parseOptionalInt(offset),
      },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get("active")
  @RequireStaffSession()
  async active(@Req() req: RbacRequest) {
    return this.service.listActive(req.authSession!, buildPhase11Ctx(req, this.config));
  }

  @Post("revisions")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("config.revisions.propose")
  async propose(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.proposeRevision(
      req.authSession!,
      parseBody(proposeSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("revisions/:revisionId/approve")
  @AdminMutation()
  @RequirePermission("config.revisions.approve", { requireStepUp: true })
  async approve(
    @Req() req: RbacRequest,
    @Param("revisionId") revisionId: string,
    @Body() body: unknown,
  ) {
    return this.service.approveRevision(
      req.authSession!,
      parseUuidParam(revisionId, "INVALID_REVISION_ID"),
      parseBody(decisionSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("revisions/:revisionId/reject")
  @AdminMutation()
  @RequirePermission("config.revisions.approve", { requireStepUp: true })
  async reject(
    @Req() req: RbacRequest,
    @Param("revisionId") revisionId: string,
    @Body() body: unknown,
  ) {
    return this.service.rejectRevision(
      req.authSession!,
      parseUuidParam(revisionId, "INVALID_REVISION_ID"),
      parseBody(decisionSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("revisions/:revisionId/activate")
  @AdminMutation()
  @RequirePermission("config.revisions.approve", { requireStepUp: true })
  async activate(
    @Req() req: RbacRequest,
    @Param("revisionId") revisionId: string,
    @Body() body: unknown,
  ) {
    return this.service.activateRevision(
      req.authSession!,
      parseUuidParam(revisionId, "INVALID_REVISION_ID"),
      parseBody(activateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("keys/:configKey/rollback")
  @AdminMutation()
  @RequirePermission("config.revisions.approve", { requireStepUp: true })
  async rollback(
    @Req() req: RbacRequest,
    @Param("configKey") configKey: string,
    @Body() body: unknown,
  ) {
    return this.service.rollback(
      req.authSession!,
      configKey,
      parseBody(rollbackSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }
}
