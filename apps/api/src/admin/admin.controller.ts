import {
  Body,
  Controller,
  Get,
  Header,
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
import { APP_CONFIG } from "../tokens.js";
import {
  AuthCsrfGuard,
  AuthHttpExceptionFilter,
  AuthSessionGuard,
  CsrfMode,
  extractRequestNetworkContext,
} from "../auth/auth.http.js";
import {
  RbacPermissionGuard,
  RequirePermission,
  RequireStaffSession,
  type RbacRequest,
} from "../rbac/rbac.guard.js";
import { AbuseSignalsService, type AbuseSignalType } from "../safety/abuse-signals.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { AppealsService } from "../safety/appeals.service.js";
import {
  ModerationCaseService,
  type CaseSource,
  type CaseStatus,
  type EvidenceResourceScope,
  type EvidenceType,
} from "../safety/moderation-case.service.js";
import {
  PROPOSED_ENFORCEMENT_POLICY,
  VIOLATION_POLICY_CATALOGUE,
  type EnforcementType,
  type ModerationPriority,
  type ViolationCategory,
} from "../safety/moderation-policy.js";
import {
  ADMIN_PORTAL_SERVICE,
  SAFETY_ABUSE_SIGNALS_SERVICE,
  SAFETY_ACCOUNT_ENFORCEMENT_SERVICE,
  SAFETY_APPEALS_SERVICE,
  SAFETY_MODERATION_CASE_SERVICE,
} from "../safety/safety.tokens.js";
import { AdminPortalService } from "./admin.service.js";

const uuidParamSchema = z.string().uuid();

const sensitiveAccountSchema = z.object({
  caseRef: z.string().trim().min(3).max(64),
  accessReason: z.string().trim().min(10).max(500),
});

const revokeUserSessionsSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

const createCaseSchema = z.object({
  subjectUserId: z.string().uuid(),
  source: z.enum([
    "user_report",
    "automated_signal",
    "staff_escalation",
    "appeal_review",
    "incident",
  ]),
  violationCategory: z.string().trim().min(2).max(64),
  priority: z.enum(["low", "normal", "high", "critical"]).optional(),
  summary: z.string().trim().min(5).max(2000),
  reviewerNotes: z.string().trim().max(4000).optional().nullable(),
});

const assignCaseSchema = z.object({
  reviewerUserId: z.string().uuid(),
  reason: z.string().trim().min(5).max(500),
});

const updateCaseStatusSchema = z.object({
  status: z.enum(["open", "triaging", "under_review", "resolved", "escalated", "closed"]),
  reviewerNotes: z.string().trim().max(4000).optional(),
  reason: z.string().trim().min(5).max(1000),
});

const addReportSchema = z.object({
  reporterUserId: z.string().uuid().nullable().optional(),
  targetUserId: z.string().uuid(),
  targetResourceType: z.enum([
    "account",
    "profile",
    "post",
    "comment",
    "blog",
    "forum",
    "message",
    "group",
    "asset",
    "other",
  ]),
  targetResourceId: z.string().trim().max(256).nullable().optional(),
  category: z.string().trim().min(2).max(64),
  severityHint: z.enum(["low", "moderate", "critical"]).optional(),
  summary: z.string().trim().min(5).max(2000),
});

const attachEvidenceSchema = z.object({
  evidenceType: z.enum([
    "content_snapshot_ref",
    "message_excerpt_ref",
    "age_assurance_ref",
    "security_signal_ref",
    "external_report_ref",
  ]),
  resourceScope: z.enum([
    "moderation_evidence",
    "private_messages",
    "age_assurance_evidence",
    "security_records",
  ]),
  storageRef: z.string().trim().min(3).max(512),
  sha256Digest: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional()
    .nullable(),
  safeRedactedSummary: z.string().trim().min(5).max(1000),
  retentionDays: z.number().int().min(1).max(90).optional(),
});

const applyEnforcementSchema = z.object({
  targetUserId: z.string().uuid(),
  caseId: z.string().uuid().nullable().optional(),
  enforcementType: z.enum([
    "warning",
    "temporary_mute",
    "extended_mute",
    "emergency_restriction",
    "temporary_suspension",
    "indefinite_suspension",
    "account_termination",
  ]),
  violationCategory: z.string().trim().min(2).max(64),
  policyReason: z.string().trim().min(5).max(2000),
  safeEvidenceSummary: z.string().trim().max(1000).nullable().optional(),
  durationMinutes: z.number().int().positive().nullable().optional(),
  appealEligible: z.boolean().optional(),
  dedupeKey: z.string().trim().max(128).nullable().optional(),
});

const reverseEnforcementSchema = z.object({
  reversalReason: z.string().trim().min(5).max(1000),
});

const assignAppealSchema = z.object({
  reviewerUserId: z.string().uuid(),
});

const decideAppealSchema = z.object({
  decision: z.enum(["accepted", "rejected"]),
  decisionReason: z.string().trim().min(5).max(1000),
});

const recordAbuseSignalSchema = z.object({
  userId: z.string().uuid(),
  relatedUserId: z.string().uuid().nullable().optional(),
  signalType: z.enum([
    "repeated_evasion_indicator",
    "suspicious_registration_pattern",
    "rate_limit_abuse",
    "shared_network_context",
    "account_relationship_indicator",
    "security_incident_escalation",
  ]),
  confidenceBand: z.enum(["low", "medium", "high"]),
  caseId: z.string().uuid().nullable().optional(),
  signalMeta: z.record(z.string(), z.unknown()).optional(),
  retentionDays: z.number().int().min(1).max(90).optional(),
});

function parseOptionalInt(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Phase 1F Administration Portal Server-Side API (`/v1/admin/*`).
 *
 * Security invariants:
 * - Every route requires an authenticated `standard` staff-tier MFA session + explicit permission.
 * - All mutating routes require `AuthCsrfGuard("authenticated")`.
 * - Zero reliance on frontend role checks or hidden navigation.
 */
@Controller("admin")
@UseFilters(AuthHttpExceptionFilter)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class AdminController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(ADMIN_PORTAL_SERVICE) private readonly adminService: AdminPortalService,
    @Inject(SAFETY_MODERATION_CASE_SERVICE)
    private readonly caseService: ModerationCaseService,
    @Inject(SAFETY_ACCOUNT_ENFORCEMENT_SERVICE)
    private readonly enforcementService: AccountEnforcementService,
    @Inject(SAFETY_APPEALS_SERVICE) private readonly appealsService: AppealsService,
    @Inject(SAFETY_ABUSE_SIGNALS_SERVICE)
    private readonly abuseSignalsService: AbuseSignalsService,
  ) {}

  private buildCtx(req: RbacRequest) {
    const net = extractRequestNetworkContext(req, this.config);
    return {
      ip: net.ip,
      countryApprox: net.countryApprox,
      requestId: req.requestId ?? "unknown",
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Overview
  // ---------------------------------------------------------------------------
  @Get("overview")
  @RequireStaffSession()
  async getOverview(@Req() req: RbacRequest) {
    return this.adminService.getOverview(req.rbacSnapshot!);
  }

  // ---------------------------------------------------------------------------
  // 2. Accounts
  // ---------------------------------------------------------------------------
  @Get("accounts")
  @RequirePermission("users.lookup.basic")
  async searchAccounts(
    @Query("q") q?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.adminService.searchAccounts({
      q,
      status,
      limit: parseOptionalInt(limit),
      offset: parseOptionalInt(offset),
    });
  }

  @Get("accounts/:userId")
  @RequirePermission("users.lookup.basic")
  async getAccountDetail(@Req() req: RbacRequest, @Param("userId") userId: string) {
    const validUserId = uuidParamSchema.parse(userId);
    return this.adminService.getAccountDetail(req.rbacSnapshot!, validUserId);
  }

  @Post("accounts/:userId/sensitive")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("users.lookup.pii", { requireStepUp: true })
  async inspectSensitiveAccount(
    @Req() req: RbacRequest,
    @Param("userId") userId: string,
    @Body() rawBody: unknown,
  ) {
    const validUserId = uuidParamSchema.parse(userId);
    const body = sensitiveAccountSchema.parse(rawBody);
    return this.adminService.getSensitiveAccountDetails(
      req.authSession!,
      validUserId,
      body,
      this.buildCtx(req),
    );
  }

  @Post("accounts/:userId/revoke-sessions")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("users.sessions.revoke", { requireStepUp: true })
  async revokeUserSessions(
    @Req() req: RbacRequest,
    @Param("userId") userId: string,
    @Body() rawBody: unknown,
  ) {
    const validUserId = uuidParamSchema.parse(userId);
    const body = revokeUserSessionsSchema.parse(rawBody);
    return this.adminService.revokeAccountSessions(
      req.authSession!,
      validUserId,
      body.reason,
      this.buildCtx(req),
    );
  }

  @Post("accounts/:userId/require-password-reset")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("users.password.require_reset", { requireStepUp: true })
  async requirePasswordReset(
    @Req() req: RbacRequest,
    @Param("userId") userId: string,
    @Body() rawBody: unknown,
  ) {
    const validUserId = uuidParamSchema.parse(userId);
    const body = revokeUserSessionsSchema.strict().parse(rawBody);
    return this.adminService.requirePasswordReset(
      req.authSession!,
      validUserId,
      body.reason,
      this.buildCtx(req),
    );
  }

  @Post("accounts/:userId/force-mfa-reenrol")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("staff.roles.assign", { requireStepUp: true })
  async forceMfaReenrol(
    @Req() req: RbacRequest,
    @Param("userId") userId: string,
    @Body() rawBody: unknown,
  ) {
    const validUserId = uuidParamSchema.parse(userId);
    const body = revokeUserSessionsSchema.strict().parse(rawBody);
    return this.adminService.forceMfaReenrol(
      req.authSession!,
      validUserId,
      body.reason,
      this.buildCtx(req),
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Staff & Roles (pairs with `/v1/admin/rbac/*`)
  // ---------------------------------------------------------------------------
  @Get("staff")
  @RequirePermission("audit.read")
  async listStaffAccounts() {
    return this.adminService.listStaffAccounts();
  }

  @Get("staff/history")
  @RequirePermission("audit.read")
  async listStaffHistory(
    @Query("targetUserId") targetUserId?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.adminService.listStaffRoleHistory({
      targetUserId: targetUserId ? uuidParamSchema.parse(targetUserId) : undefined,
      limit: parseOptionalInt(limit),
      offset: parseOptionalInt(offset),
    });
  }

  // ---------------------------------------------------------------------------
  // 4. Trust & Safety (Policy Catalogue & Abuse Signals)
  // ---------------------------------------------------------------------------
  @Get("safety/policies")
  @RequirePermission("reports.queue")
  async getModerationPolicies() {
    return {
      policyConfig: PROPOSED_ENFORCEMENT_POLICY,
      categories: VIOLATION_POLICY_CATALOGUE,
    };
  }

  @Get("safety/abuse-signals")
  @RequirePermission("reports.queue")
  async listAbuseSignals(
    @Req() req: RbacRequest,
    @Query("userId") userId?: string,
    @Query("signalType") signalType?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.abuseSignalsService.listSignals(
      req.authSession!,
      {
        userId: userId ? uuidParamSchema.parse(userId) : undefined,
        signalType: signalType as AbuseSignalType | undefined,
        limit: parseOptionalInt(limit) ?? 25,
        offset: parseOptionalInt(offset) ?? 0,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/abuse-signals")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async recordAbuseSignal(@Req() req: RbacRequest, @Body() rawBody: unknown) {
    const body = recordAbuseSignalSchema.parse(rawBody);
    return this.abuseSignalsService.recordSignal(
      req.authSession!,
      {
        userId: body.userId,
        relatedUserId: body.relatedUserId ?? null,
        signalType: body.signalType,
        confidenceBand: body.confidenceBand,
        caseId: body.caseId ?? null,
        signalMeta: body.signalMeta,
        retentionDays: body.retentionDays,
      },
      this.buildCtx(req),
    );
  }

  // ---------------------------------------------------------------------------
  // 5. Moderation Cases & Case-Scoped Evidence
  // ---------------------------------------------------------------------------
  @Get("safety/cases")
  @RequirePermission("reports.queue")
  async listCases(
    @Req() req: RbacRequest,
    @Query("status") status?: string,
    @Query("priority") priority?: string,
    @Query("subjectUserId") subjectUserId?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.caseService.listCases(
      req.authSession!,
      {
        status: status as CaseStatus | undefined,
        priority: priority as ModerationPriority | undefined,
        subjectUserId: subjectUserId ? uuidParamSchema.parse(subjectUserId) : undefined,
        limit: parseOptionalInt(limit) ?? 25,
        offset: parseOptionalInt(offset) ?? 0,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/cases")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async createCase(@Req() req: RbacRequest, @Body() rawBody: unknown) {
    const body = createCaseSchema.parse(rawBody);
    return this.caseService.createCase(
      req.authSession!,
      {
        subjectUserId: body.subjectUserId,
        source: body.source as CaseSource,
        violationCategory: body.violationCategory as ViolationCategory,
        priority: body.priority,
        summary: body.summary,
        reviewerNotes: body.reviewerNotes ?? null,
      },
      this.buildCtx(req),
    );
  }

  @Get("safety/cases/:caseId")
  @RequirePermission("reports.queue")
  async getCaseDetail(@Req() req: RbacRequest, @Param("caseId") caseId: string) {
    const validCaseId = uuidParamSchema.parse(caseId);
    return this.caseService.getCaseDetail(req.authSession!, validCaseId, this.buildCtx(req));
  }

  @Post("safety/cases/:caseId/assign")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async assignCase(
    @Req() req: RbacRequest,
    @Param("caseId") caseId: string,
    @Body() rawBody: unknown,
  ) {
    const validCaseId = uuidParamSchema.parse(caseId);
    const body = assignCaseSchema.parse(rawBody);
    return this.caseService.assignCase(
      req.authSession!,
      {
        caseId: validCaseId,
        reviewerUserId: body.reviewerUserId,
        reason: body.reason,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/cases/:caseId/status")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async updateCaseStatus(
    @Req() req: RbacRequest,
    @Param("caseId") caseId: string,
    @Body() rawBody: unknown,
  ) {
    const validCaseId = uuidParamSchema.parse(caseId);
    const body = updateCaseStatusSchema.parse(rawBody);
    return this.caseService.updateCaseStatus(
      req.authSession!,
      {
        caseId: validCaseId,
        status: body.status,
        reviewerNotes: body.reviewerNotes,
        reason: body.reason,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/cases/:caseId/reports")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async addCaseReport(
    @Req() req: RbacRequest,
    @Param("caseId") caseId: string,
    @Body() rawBody: unknown,
  ) {
    const validCaseId = uuidParamSchema.parse(caseId);
    const body = addReportSchema.parse(rawBody);
    return this.caseService.addReportToCase(
      req.authSession!,
      {
        caseId: validCaseId,
        reporterUserId: body.reporterUserId ?? null,
        targetUserId: body.targetUserId,
        targetResourceType: body.targetResourceType,
        targetResourceId: body.targetResourceId ?? null,
        category: body.category,
        severityHint: body.severityHint,
        safeSummary: body.summary,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/cases/:caseId/evidence")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async attachEvidence(
    @Req() req: RbacRequest,
    @Param("caseId") caseId: string,
    @Body() rawBody: unknown,
  ) {
    const validCaseId = uuidParamSchema.parse(caseId);
    const body = attachEvidenceSchema.parse(rawBody);
    return this.caseService.attachEvidenceItem(
      req.authSession!,
      {
        caseId: validCaseId,
        evidenceType: body.evidenceType as EvidenceType,
        resourceScope: body.resourceScope as EvidenceResourceScope,
        storageRef: body.storageRef,
        sha256Digest: body.sha256Digest ?? null,
        safeRedactedSummary: body.safeRedactedSummary,
        retentionDays: body.retentionDays,
      },
      this.buildCtx(req),
    );
  }

  @Get("safety/cases/:caseId/evidence/:evidenceId")
  @RequireStaffSession()
  async inspectEvidence(
    @Req() req: RbacRequest,
    @Param("caseId") caseId: string,
    @Param("evidenceId") evidenceId: string,
    @Query("reason") reason?: string,
  ) {
    const validCaseId = uuidParamSchema.parse(caseId);
    const validEvidenceId = uuidParamSchema.parse(evidenceId);
    const cleanReason = reason?.trim() ?? "";
    return this.caseService.inspectEvidenceItem(
      req.authSession!,
      {
        caseId: validCaseId,
        evidenceId: validEvidenceId,
        reason: cleanReason,
      },
      this.buildCtx(req),
    );
  }

  // ---------------------------------------------------------------------------
  // 6. Account Enforcement Actions
  // ---------------------------------------------------------------------------
  @Get("safety/enforcements")
  @RequirePermission("reports.queue")
  async listEnforcements(
    @Query("userId") userId?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.enforcementService.listEnforcements({
      userId: userId ? uuidParamSchema.parse(userId) : undefined,
      status: status as "active" | "expired" | "reversed" | undefined,
      limit: parseOptionalInt(limit) ?? 25,
      offset: parseOptionalInt(offset) ?? 0,
    });
  }

  @Post("safety/enforcements")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequireStaffSession()
  async applyEnforcement(@Req() req: RbacRequest, @Body() rawBody: unknown) {
    const body = applyEnforcementSchema.parse(rawBody);
    return this.enforcementService.applyEnforcement(
      req.authSession!,
      {
        targetUserId: body.targetUserId,
        caseId: body.caseId ?? null,
        enforcementType: body.enforcementType as EnforcementType,
        violationCategory: body.violationCategory as ViolationCategory,
        policyReason: body.policyReason,
        safeEvidenceSummary: body.safeEvidenceSummary ?? null,
        durationMinutes: body.durationMinutes ?? null,
        appealEligible: body.appealEligible,
        dedupeKey: body.dedupeKey ?? null,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/enforcements/:enforcementId/reverse")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequireStaffSession()
  async reverseEnforcement(
    @Req() req: RbacRequest,
    @Param("enforcementId") enforcementId: string,
    @Body() rawBody: unknown,
  ) {
    const validEnforcementId = uuidParamSchema.parse(enforcementId);
    const body = reverseEnforcementSchema.parse(rawBody);
    return this.enforcementService.reverseEnforcement(
      req.authSession!,
      {
        enforcementId: validEnforcementId,
        reversalReason: body.reversalReason,
      },
      this.buildCtx(req),
    );
  }

  // ---------------------------------------------------------------------------
  // 7. Appeals Administration
  // ---------------------------------------------------------------------------
  @Get("safety/appeals")
  @RequirePermission("reports.queue")
  async listAppeals(
    @Req() req: RbacRequest,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.appealsService.listAppealsForAdmin(
      req.authSession!,
      {
        status: status as "submitted" | "under_review" | "accepted" | "rejected" | undefined,
        limit: parseOptionalInt(limit) ?? 25,
        offset: parseOptionalInt(offset) ?? 0,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/appeals/:appealId/assign")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequirePermission("reports.queue")
  async assignAppeal(
    @Req() req: RbacRequest,
    @Param("appealId") appealId: string,
    @Body() rawBody: unknown,
  ) {
    const validAppealId = uuidParamSchema.parse(appealId);
    const body = assignAppealSchema.parse(rawBody);
    return this.appealsService.assignAppeal(
      req.authSession!,
      {
        appealId: validAppealId,
        reviewerUserId: body.reviewerUserId,
      },
      this.buildCtx(req),
    );
  }

  @Post("safety/appeals/:appealId/decide")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard)
  @CsrfMode("authenticated")
  @RequireStaffSession()
  async decideAppeal(
    @Req() req: RbacRequest,
    @Param("appealId") appealId: string,
    @Body() rawBody: unknown,
  ) {
    const validAppealId = uuidParamSchema.parse(appealId);
    const body = decideAppealSchema.parse(rawBody);
    return this.appealsService.decideAppeal(
      req.authSession!,
      {
        appealId: validAppealId,
        decision: body.decision,
        decisionReason: body.decisionReason,
      },
      this.buildCtx(req),
    );
  }

  // ---------------------------------------------------------------------------
  // 8 & 9. Security Events & Audit Logs (Read-Only, Paginated, Filtered)
  // ---------------------------------------------------------------------------
  @Get("logs/security")
  @RequirePermission("audit.read")
  async listSecurityEvents(
    @Query("category") category?: string,
    @Query("outcome") outcome?: string,
    @Query("userId") userId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.adminService.listSecurityEvents({
      category,
      outcome,
      userId: userId ? uuidParamSchema.parse(userId) : undefined,
      from,
      to,
      limit: parseOptionalInt(limit),
      offset: parseOptionalInt(offset),
    });
  }

  @Get("logs/audit")
  @RequirePermission("audit.read")
  async listAuditLogs(
    @Query("category") category?: string,
    @Query("outcome") outcome?: string,
    @Query("actorUserId") actorUserId?: string,
    @Query("targetUserId") targetUserId?: string,
    @Query("caseRef") caseRef?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.adminService.listAuditLogs({
      category,
      outcome,
      actorUserId: actorUserId ? uuidParamSchema.parse(actorUserId) : undefined,
      targetUserId: targetUserId ? uuidParamSchema.parse(targetUserId) : undefined,
      caseRef,
      from,
      to,
      limit: parseOptionalInt(limit),
      offset: parseOptionalInt(offset),
    });
  }

  // ---------------------------------------------------------------------------
  // 10. System Health
  // ---------------------------------------------------------------------------
  @Get("system/health")
  @RequirePermission("audit.read")
  async getSystemHealth() {
    return this.adminService.getSystemHealth();
  }
}
