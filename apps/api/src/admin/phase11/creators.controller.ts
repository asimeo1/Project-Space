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
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import { CreatorsService } from "./creators.service.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "./phase11-common.js";
import { CREATORS_SERVICE } from "./phase11.tokens.js";

/** `badgeSlug`/`displayLabel` are platform-controlled; `.strict()` rejects any client attempt. */
const designateSchema = z
  .object({
    targetUserId: z.string().uuid(),
    promotionalNotes: z.string().trim().max(1000).nullable().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

const revokeSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

@Controller("admin/creators")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class CreatorsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(CREATORS_SERVICE) private readonly service: CreatorsService,
  ) {}

  @Get()
  @RequirePermission("creators.designate", { requireStepUp: true })
  async list(
    @Req() req: RbacRequest,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.list(
      req.authSession!,
      {
        status: status === "active" || status === "revoked" ? status : undefined,
        limit: parseOptionalInt(limit),
        offset: parseOptionalInt(offset),
      },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("designate")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("creators.designate", { requireStepUp: true })
  async designate(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.designate(
      req.authSession!,
      parseBody(designateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":userId/revoke")
  @AdminMutation()
  @RequirePermission("creators.designate", { requireStepUp: true })
  async revoke(@Req() req: RbacRequest, @Param("userId") userId: string, @Body() body: unknown) {
    return this.service.revoke(
      req.authSession!,
      parseUuidParam(userId, "INVALID_USER_ID"),
      parseBody(revokeSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }
}
