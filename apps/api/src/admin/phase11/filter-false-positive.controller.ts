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
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
} from "../../auth/auth.http.js";
import { RequirePermission, RbacPermissionGuard, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import { FilterFalsePositiveService } from "./filter-false-positive.service.js";
import { AdminNoStoreInterceptor, buildPhase11Ctx } from "./phase11-common.js";
import { FILTER_FALSE_POSITIVE_SERVICE } from "./phase11.tokens.js";

const createSchema = z
  .object({
    dictionaryId: z.string().uuid(),
    ruleKey: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._:-]{2,80}$/),
    sampleTextRedacted: z.string().trim().min(1).max(2000),
  })
  .strict();

const resolveSchema = z
  .object({
    status: z.enum(["confirmed_fp", "confirmed_tp", "dismissed"]),
    resolutionNotes: z.string().trim().min(5).max(2000),
  })
  .strict();

@Controller("admin/moderation/false-positives")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class FilterFalsePositiveController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(FILTER_FALSE_POSITIVE_SERVICE) private readonly service: FilterFalsePositiveService,
  ) {}

  @Get()
  @RequirePermission("filters.false_positive.review")
  async list(
    @Req() req: RbacRequest,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.listReviews(
      req.authSession!,
      {
        status,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get("detection-stats")
  @RequirePermission("filters.false_positive.review")
  async detectionStats(@Req() req: RbacRequest, @Query("limit") limit?: string) {
    return this.service.detectionStats(
      req.authSession!,
      { limit: limit ? Number(limit) : undefined },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("filters.false_positive.review", { requireStepUp: true })
  async create(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = createSchema.parse(body);
    return this.service.createReview(req.authSession!, parsed, buildPhase11Ctx(req, this.config));
  }

  @Post(":reviewId/resolve")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("filters.false_positive.review", { requireStepUp: true })
  async resolve(
    @Req() req: RbacRequest,
    @Param("reviewId") reviewId: string,
    @Body() body: unknown,
  ) {
    const parsed = resolveSchema.parse(body);
    return this.service.resolveReview(
      req.authSession!,
      z.string().uuid().parse(reviewId),
      parsed,
      buildPhase11Ctx(req, this.config),
    );
  }
}
