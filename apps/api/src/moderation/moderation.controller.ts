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
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import {
  MEDIA_VISIBILITY_SCOPES,
  MODERATION_CONTENT_TYPES,
  MODERATION_VIOLATION_CATEGORIES,
  type FilterRuleDefinition,
} from "@retro-social/moderation";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthRateLimitGuard,
  AuthSessionGuard,
  CsrfMode,
  extractRequestNetworkContext,
} from "../auth/auth.http.js";
import { RbacPermissionGuard, RequireStaffSession, type RbacRequest } from "../rbac/rbac.guard.js";
import { APP_CONFIG } from "../tokens.js";
import { MediaQuarantineService } from "./media-quarantine.service.js";
import { ModerationGatewayService } from "./moderation-gateway.service.js";
import { ModerationPolicyService } from "./moderation-policy.service.js";
import {
  MEDIA_QUARANTINE_SERVICE,
  MODERATION_GATEWAY_SERVICE,
  MODERATION_POLICY_SERVICE,
} from "./moderation.tokens.js";

const uuidParamSchema = z.string().uuid();

const submitContentSchema = z
  .object({
    contentType: z.enum(MODERATION_CONTENT_TYPES),
    externalRefId: z.string().trim().min(1).max(160),
    text: z.string().max(65_536),
    language: z
      .string()
      .regex(/^[a-z]{2,8}$/)
      .optional(),
    visibilityScope: z.enum(MEDIA_VISIBILITY_SCOPES).optional(),
    recipientUserId: z.string().uuid().optional(),
    assessSynchronously: z.boolean().optional(),
    invokeSecondaryAi: z.boolean().optional(),
  })
  .strict();

const ruleInputSchema = z
  .object({
    ruleKey: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._:-]{2,80}$/),
    pattern: z.string().trim().min(2).max(200),
    matchStrategy: z.enum(["exact_word", "phrase", "contextual"]),
    category: z.enum(MODERATION_VIOLATION_CATEGORIES),
    severity: z.enum(["non_actionable", "moderate", "critical"]),
    action: z.enum(["allow", "flag_for_review", "reject", "quarantine"]),
    contextRequiredCues: z.array(z.string().min(1).max(80)).max(25).optional(),
    exceptions: z.array(z.string().min(1).max(80)).max(25).optional(),
    enabled: z.boolean().optional(),
    notes: z.string().max(500).optional(),
  })
  .strict();

const createDictionarySchema = z
  .object({
    versionTag: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._:-]{2,80}$/),
    name: z.string().trim().min(2).max(120),
    description: z.string().max(500).optional(),
    language: z
      .string()
      .regex(/^[a-z]{2,8}$/)
      .optional(),
    reason: z.string().trim().min(5).max(500),
    rules: z.array(ruleInputSchema).max(200).optional(),
  })
  .strict();

const upsertRuleSchema = ruleInputSchema.extend({
  reason: z.string().trim().min(5).max(500),
});

const dryRunSchema = z
  .object({
    sampleText: z.string().min(1).max(16_384),
    dictionaryId: z.string().uuid().optional(),
    language: z
      .string()
      .regex(/^[a-z]{2,8}$/)
      .optional(),
    linkContext: z
      .enum(["general_ugc", "profile_social", "layout_html_css", "official_announcement"])
      .optional(),
    proposedRules: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          pattern: z.string().min(2).max(200),
          matchStrategy: z.enum(["exact_word", "phrase", "contextual"]),
          category: z.enum(MODERATION_VIOLATION_CATEGORIES),
          severity: z.enum(["non_actionable", "moderate", "critical"]),
          action: z.enum(["allow", "flag_for_review", "reject", "quarantine"]),
          language: z.string().min(2).max(8),
          contextRequiredCues: z.array(z.string()).optional(),
          exceptions: z.array(z.string()).optional(),
          enabled: z.boolean(),
        }),
      )
      .max(50)
      .optional(),
  })
  .strict();

const reasonBodySchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
    allowCriticalRuleRemoval: z.boolean().optional(),
  })
  .strict();

const rollbackSchema = z
  .object({
    rollbackToDictionaryId: z.string().uuid(),
    reason: z.string().trim().min(5).max(500),
    allowCriticalRuleRemoval: z.boolean().optional(),
  })
  .strict();

const upsertAllowlistSchema = z
  .object({
    host: z.string().trim().min(3).max(253),
    label: z.string().trim().min(2).max(120),
    allowedPathPrefixes: z.array(z.string().min(1).max(120)).max(20).optional(),
    disallowedPathPrefixes: z.array(z.string().min(1).max(120)).max(20).optional(),
    allowedContexts: z
      .array(z.enum(["general_ugc", "profile_social", "layout_html_css", "official_announcement"]))
      .min(1)
      .optional(),
    enabled: z.boolean().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

const emergencyKillSwitchSchema = z
  .object({
    active: z.boolean(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

const reviewDecisionSchema = z
  .object({
    action: z.enum([
      "approve",
      "reject",
      "quarantine",
      "remove",
      "escalate",
      "mark_eligible_for_restoration",
      "reassess",
    ]),
    reason: z.string().trim().min(5).max(1000),
    assignToSelf: z.boolean().optional(),
    falsePositiveCorrection: z.boolean().optional(),
    overrideSeverity: z.enum(["non_actionable", "moderate", "critical"]).optional(),
  })
  .strict();

const assignReviewerSchema = z.object({ reviewerUserId: z.string().uuid() }).strict();

const legalHoldSchema = z
  .object({
    legalHold: z.boolean(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

@Controller("moderation")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard, AuthSessionGuard, RbacPermissionGuard)
@RequireStaffSession()
export class ModerationGatewayController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(MODERATION_GATEWAY_SERVICE) private readonly gateway: ModerationGatewayService,
  ) {}

  /**
   * P2-REV-03: Direct HTTP submission to the raw universal moderation gateway is restricted to
   * authorised staff diagnostics (`incidents.manage`). Ordinary users MUST NOT bypass domain
   * ownership, canonical `externalRefId`, visibility, or capability checks — all UGC features
   * (Profiles, Media, Posts, Blogs, Messaging) invoke `ModerationGatewayService` server-side.
   */
  @Post("submit")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async submitContent(@Req() req: RbacRequest, @Body() body: unknown) {
    const net = extractRequestNetworkContext(req, this.config);
    const parsed = submitContentSchema.parse(body);
    return this.gateway.submitStaffDiagnosticContent(req.authSession!, parsed, {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    });
  }
}

@Controller("admin/moderation")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthRateLimitGuard, AuthSessionGuard, RbacPermissionGuard)
@RequireStaffSession()
export class ModerationAdminController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(MODERATION_GATEWAY_SERVICE) private readonly gateway: ModerationGatewayService,
    @Inject(MODERATION_POLICY_SERVICE) private readonly policy: ModerationPolicyService,
    @Inject(MEDIA_QUARANTINE_SERVICE) private readonly media: MediaQuarantineService,
  ) {}

  private ctx(req: RbacRequest) {
    const net = extractRequestNetworkContext(req, this.config);
    return {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    };
  }

  @Get("overview")
  async getOverview(@Req() req: RbacRequest) {
    return this.gateway.getModerationOverview(req.authSession!, this.ctx(req));
  }

  @Get("items")
  async listItems(
    @Req() req: RbacRequest,
    @Query("queue") queue?: "assessment" | "human_review" | "quarantined" | "critical" | "all",
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.gateway.listModerationItems(
      req.authSession!,
      {
        queue,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      },
      this.ctx(req),
    );
  }

  @Post("items/:itemId/assign")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async assignReviewer(
    @Req() req: RbacRequest,
    @Param("itemId") itemId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(itemId);
    const parsed = assignReviewerSchema.parse(body);
    return this.gateway.assignReviewer(req.authSession!, id, parsed.reviewerUserId, this.ctx(req));
  }

  @Post("items/:itemId/review")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async submitReview(
    @Req() req: RbacRequest,
    @Param("itemId") itemId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(itemId);
    const parsed = reviewDecisionSchema.parse(body);
    return this.gateway.submitHumanReviewDecision(req.authSession!, id, parsed, this.ctx(req));
  }

  @Get("jobs")
  async listJobs(
    @Req() req: RbacRequest,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.gateway.listModerationJobs(
      req.authSession!,
      {
        status,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      },
      this.ctx(req),
    );
  }

  @Post("jobs/:jobId/retry")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async retryJob(@Req() req: RbacRequest, @Param("jobId") jobId: string) {
    const id = uuidParamSchema.parse(jobId);
    return this.gateway.retryFailedJob(req.authSession!, id, this.ctx(req));
  }

  @Get("decisions")
  async listDecisions(
    @Req() req: RbacRequest,
    @Query("itemId") itemId?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.gateway.listDecisionHistory(
      req.authSession!,
      {
        itemId: itemId ? uuidParamSchema.parse(itemId) : undefined,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      },
      this.ctx(req),
    );
  }

  @Get("audit-logs")
  async listAuditLogs(
    @Req() req: RbacRequest,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.gateway.listModerationAuditLogs(
      req.authSession!,
      {
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      },
      this.ctx(req),
    );
  }

  @Get("dictionaries")
  async listDictionaries(@Req() req: RbacRequest) {
    return { items: await this.policy.listDictionaries(req.authSession!, this.ctx(req)) };
  }

  @Post("dictionaries")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async createDictionary(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = createDictionarySchema.parse(body);
    return this.policy.createDraftDictionary(req.authSession!, parsed, this.ctx(req));
  }

  @Post("dictionaries/:dictionaryId/rules")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async upsertRule(
    @Req() req: RbacRequest,
    @Param("dictionaryId") dictionaryId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(dictionaryId);
    const parsed = upsertRuleSchema.parse(body);
    return this.policy.addOrUpdateRule(req.authSession!, id, parsed, this.ctx(req));
  }

  @Post("dictionaries/:dictionaryId/activate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async activateDictionary(
    @Req() req: RbacRequest,
    @Param("dictionaryId") dictionaryId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(dictionaryId);
    const parsed = reasonBodySchema.parse(body);
    return this.policy.activateDictionary(
      req.authSession!,
      id,
      parsed.reason,
      this.ctx(req),
      new Date(),
      { allowCriticalRuleRemoval: Boolean(parsed.allowCriticalRuleRemoval) },
    );
  }

  @Post("dictionaries/:dictionaryId/rollback")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async rollbackDictionary(
    @Req() req: RbacRequest,
    @Param("dictionaryId") dictionaryId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(dictionaryId);
    const parsed = rollbackSchema.parse(body);
    return this.policy.rollbackDictionary(
      req.authSession!,
      id,
      parsed.rollbackToDictionaryId,
      parsed.reason,
      this.ctx(req),
      new Date(),
      { allowCriticalRuleRemoval: Boolean(parsed.allowCriticalRuleRemoval) },
    );
  }

  @Post("filters/dry-run")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async dryRunFilters(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = dryRunSchema.parse(body);
    return this.policy.dryRunRules(
      req.authSession!,
      {
        ...parsed,
        proposedRules: parsed.proposedRules as FilterRuleDefinition[] | undefined,
      },
      this.ctx(req),
    );
  }

  @Get("link-allowlist")
  async listLinkAllowlist(@Req() req: RbacRequest) {
    return { items: await this.policy.listLinkAllowlist(req.authSession!, this.ctx(req)) };
  }

  @Post("link-allowlist")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async upsertLinkAllowlist(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = upsertAllowlistSchema.parse(body);
    return this.policy.upsertLinkAllowlistEntry(req.authSession!, parsed, this.ctx(req));
  }

  @Post("emergency-publish-restriction")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async setEmergencyPublish(@Req() req: RbacRequest, @Body() body: unknown) {
    const parsed = emergencyKillSwitchSchema.parse(body);
    return this.policy.setEmergencyPublishRestriction(
      req.authSession!,
      parsed.active,
      parsed.reason,
      this.ctx(req),
    );
  }

  @Get("media")
  async listMediaQueue(
    @Req() req: RbacRequest,
    @Query("uploadState") uploadState?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.media.listAdminMediaQueue(
      req.authSession!,
      {
        uploadState,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      },
      this.ctx(req),
    );
  }

  @Post("media/:mediaId/legal-hold")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  async setMediaLegalHold(
    @Req() req: RbacRequest,
    @Param("mediaId") mediaId: string,
    @Body() body: unknown,
  ) {
    const id = uuidParamSchema.parse(mediaId);
    const parsed = legalHoldSchema.parse(body);
    return this.media.setMediaLegalHold(
      req.authSession!,
      id,
      parsed.legalHold,
      parsed.reason,
      this.ctx(req),
    );
  }
}
