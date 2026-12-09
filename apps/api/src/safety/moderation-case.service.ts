import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  evidenceAccessHistory,
  investigationAccessGrants,
  moderationCases,
  moderationEvidenceItems,
  moderationReports,
  users,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  gt,
  isNull,
  recordAuditLog,
  withTransaction,
  type DbHandle,
  type InvestigationResourceScope,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import {
  PROPOSED_ENFORCEMENT_POLICY,
  VIOLATION_POLICY_MAP,
  type ModerationPriority,
  type ViolationCategory,
} from "./moderation-policy.js";

export type CaseSource =
  "user_report" | "automated_signal" | "staff_escalation" | "appeal_review" | "incident";

export type CaseStatus = "open" | "triaging" | "under_review" | "resolved" | "escalated" | "closed";

export type EvidenceType =
  | "content_snapshot_ref"
  | "message_excerpt_ref"
  | "age_assurance_ref"
  | "security_signal_ref"
  | "external_report_ref";

export type EvidenceResourceScope =
  "moderation_evidence" | "private_messages" | "age_assurance_evidence" | "security_records";

function generateCaseRef(): string {
  const year = new Date().getUTCFullYear();
  const suffix = randomBytes(4).toString("hex").toUpperCase();
  return `CASE-${year}-${suffix}`;
}

export class ModerationCaseService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async createCase(
    actorSession: ValidatedSessionContext,
    input: {
      subjectUserId: string;
      source: CaseSource;
      violationCategory: ViolationCategory;
      priority?: ModerationPriority;
      summary: string;
      reviewerNotes?: string | null;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    const policy = VIOLATION_POLICY_MAP.get(input.violationCategory);
    if (!policy) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "UNKNOWN_VIOLATION_CATEGORY",
        message: "Unknown violation category.",
      });
    }

    const priority = input.priority ?? policy.defaultPriority;
    const caseRef = generateCaseRef();

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [subject] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.subjectUserId))
        .limit(1);
      if (!subject) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "SUBJECT_USER_NOT_FOUND",
          message: "Subject user not found.",
        });
      }

      const [created] = await tx
        .insert(moderationCases)
        .values({
          caseRef,
          subjectUserId: input.subjectUserId,
          source: input.source,
          violationCategory: input.violationCategory,
          severityClass: policy.severityClass,
          priority,
          status: "open",
          summary: input.summary.trim(),
          reviewerNotes: input.reviewerNotes?.trim() || null,
          createdByUserId: actorSession.userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        category: "moderation.case.created",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: input.subjectUserId,
        requestId: ctx.requestId,
        sourceContext: "api:moderation-case-create",
        meta: {
          caseId: created!.id,
          caseRef,
          violationCategory: input.violationCategory,
          severityClass: policy.severityClass,
          priority,
        },
      });

      return {
        id: created!.id,
        caseRef: created!.caseRef,
        subjectUserId: created!.subjectUserId,
        assignedReviewerId: created!.assignedReviewerId,
        source: created!.source,
        violationCategory: created!.violationCategory,
        severityClass: created!.severityClass,
        priority: created!.priority,
        status: created!.status,
        summary: created!.summary,
        reviewerNotes: created!.reviewerNotes,
        createdAt: created!.createdAt.toISOString(),
      };
    });
  }

  async listCases(
    actorSession: ValidatedSessionContext,
    filters: {
      status?: CaseStatus;
      priority?: ModerationPriority;
      subjectUserId?: string;
      assignedReviewerId?: string;
      limit: number;
      offset: number;
    },
    ctx: RbacRequestContext,
  ) {
    await this.rbacService.assertAuthorized(actorSession, { permission: "reports.queue" }, ctx);

    const conditions = [];
    if (filters.status) conditions.push(eq(moderationCases.status, filters.status));
    if (filters.priority) conditions.push(eq(moderationCases.priority, filters.priority));
    if (filters.subjectUserId) {
      conditions.push(eq(moderationCases.subjectUserId, filters.subjectUserId));
    }
    if (filters.assignedReviewerId) {
      conditions.push(eq(moderationCases.assignedReviewerId, filters.assignedReviewerId));
    }

    const rows = await this.dbHandle.db
      .select()
      .from(moderationCases)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(moderationCases.createdAt))
      .limit(Math.min(100, Math.max(1, filters.limit)))
      .offset(Math.max(0, filters.offset));

    return rows.map((r) => ({
      id: r.id,
      caseRef: r.caseRef,
      subjectUserId: r.subjectUserId,
      assignedReviewerId: r.assignedReviewerId,
      source: r.source,
      violationCategory: r.violationCategory,
      severityClass: r.severityClass,
      priority: r.priority,
      status: r.status,
      summary: r.summary,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      closedAt: r.closedAt?.toISOString() ?? null,
    }));
  }

  async getCaseDetail(
    actorSession: ValidatedSessionContext,
    caseId: string,
    ctx: RbacRequestContext,
  ) {
    await this.rbacService.assertAuthorized(actorSession, { permission: "reports.queue" }, ctx);

    const [row] = await this.dbHandle.db
      .select()
      .from(moderationCases)
      .where(eq(moderationCases.id, caseId))
      .limit(1);

    if (!row) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MODERATION_CASE_NOT_FOUND",
        message: "Moderation case not found.",
      });
    }

    const reports = await this.dbHandle.db
      .select({
        id: moderationReports.id,
        targetUserId: moderationReports.targetUserId,
        targetResourceType: moderationReports.targetResourceType,
        targetResourceId: moderationReports.targetResourceId,
        category: moderationReports.category,
        severityHint: moderationReports.severityHint,
        safeSummary: moderationReports.safeSummary,
        status: moderationReports.status,
        createdAt: moderationReports.createdAt,
        // Note: `reporterUserId` is intentionally omitted by default to protect reporter identity!
      })
      .from(moderationReports)
      .where(eq(moderationReports.caseId, caseId))
      .orderBy(desc(moderationReports.createdAt));

    const evidenceMeta = await this.dbHandle.db
      .select({
        id: moderationEvidenceItems.id,
        evidenceType: moderationEvidenceItems.evidenceType,
        resourceScope: moderationEvidenceItems.resourceScope,
        safeRedactedSummary: moderationEvidenceItems.safeRedactedSummary,
        retentionExpiresAt: moderationEvidenceItems.retentionExpiresAt,
        legalHold: moderationEvidenceItems.legalHold,
        purgedAt: moderationEvidenceItems.purgedAt,
        createdAt: moderationEvidenceItems.createdAt,
        // Note: `storageRef` & `sha256Digest` are NOT returned in ordinary case listing —
        // inspecting evidence requires explicit `evidence.view` + case access & writes `evidence_access_history`!
      })
      .from(moderationEvidenceItems)
      .where(eq(moderationEvidenceItems.caseId, caseId))
      .orderBy(desc(moderationEvidenceItems.createdAt));

    return {
      case: {
        id: row.id,
        caseRef: row.caseRef,
        subjectUserId: row.subjectUserId,
        assignedReviewerId: row.assignedReviewerId,
        source: row.source,
        violationCategory: row.violationCategory,
        severityClass: row.severityClass,
        priority: row.priority,
        status: row.status,
        summary: row.summary,
        reviewerNotes: row.reviewerNotes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
      },
      reports: reports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      evidenceItems: evidenceMeta.map((e) => ({
        ...e,
        retentionExpiresAt: e.retentionExpiresAt.toISOString(),
        purgedAt: e.purgedAt?.toISOString() ?? null,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  async assignCase(
    actorSession: ValidatedSessionContext,
    input: { caseId: string; reviewerUserId: string; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const reviewerSnap = await this.rbacService.getLiveAuthorizationSnapshot(
        tx,
        input.reviewerUserId,
      );
      if (!reviewerSnap.isStaff) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_REVIEWER",
          message: "Assigned reviewer must be an active staff account.",
        });
      }

      const [updated] = await tx
        .update(moderationCases)
        .set({
          assignedReviewerId: input.reviewerUserId,
          status: "under_review",
          updatedAt: now,
        })
        .where(eq(moderationCases.id, input.caseId))
        .returning();

      if (!updated) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MODERATION_CASE_NOT_FOUND",
          message: "Moderation case not found.",
        });
      }

      await recordAuditLog(tx, {
        category: "moderation.case.assigned",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: updated.subjectUserId,
        requestId: ctx.requestId,
        sourceContext: "api:moderation-case-assign",
        meta: {
          caseId: updated.id,
          caseRef: updated.caseRef,
          reviewerUserId: input.reviewerUserId,
          reason: input.reason.trim(),
        },
      });

      return {
        id: updated.id,
        assignedReviewerId: updated.assignedReviewerId,
        status: updated.status,
      };
    });
  }

  async updateCaseStatus(
    actorSession: ValidatedSessionContext,
    input: {
      caseId: string;
      status: CaseStatus;
      priority?: ModerationPriority;
      reviewerNotes?: string;
      reason: string;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [updated] = await tx
        .update(moderationCases)
        .set({
          status: input.status,
          ...(input.priority ? { priority: input.priority } : {}),
          ...(input.reviewerNotes !== undefined ? { reviewerNotes: input.reviewerNotes } : {}),
          closedAt: input.status === "closed" || input.status === "resolved" ? now : null,
          updatedAt: now,
        })
        .where(eq(moderationCases.id, input.caseId))
        .returning();

      if (!updated) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MODERATION_CASE_NOT_FOUND",
          message: "Moderation case not found.",
        });
      }

      await recordAuditLog(tx, {
        category: "moderation.case.updated",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: updated.subjectUserId,
        requestId: ctx.requestId,
        sourceContext: "api:moderation-case-status",
        meta: {
          caseId: updated.id,
          caseRef: updated.caseRef,
          status: updated.status,
          priority: updated.priority,
          reason: input.reason.trim(),
        },
      });

      return {
        id: updated.id,
        status: updated.status,
        priority: updated.priority,
        closedAt: updated.closedAt?.toISOString() ?? null,
      };
    });
  }

  async addReportToCase(
    actorSession: ValidatedSessionContext,
    input: {
      caseId: string;
      reporterUserId?: string | null;
      targetUserId: string;
      targetResourceType:
        | "account"
        | "profile"
        | "message"
        | "post"
        | "comment"
        | "blog"
        | "forum"
        | "group"
        | "asset"
        | "other";
      targetResourceId?: string | null;
      category: string;
      severityHint?: "low" | "moderate" | "critical";
      safeSummary: string;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existingCase] = await tx
        .select({ id: moderationCases.id })
        .from(moderationCases)
        .where(eq(moderationCases.id, input.caseId))
        .limit(1);
      if (!existingCase) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MODERATION_CASE_NOT_FOUND",
          message: "Moderation case not found.",
        });
      }

      const [created] = await tx
        .insert(moderationReports)
        .values({
          caseId: input.caseId,
          reporterUserId: input.reporterUserId ?? null,
          targetUserId: input.targetUserId,
          targetResourceType: input.targetResourceType,
          targetResourceId: input.targetResourceId ?? null,
          category: input.category.trim(),
          severityHint: input.severityHint ?? "moderate",
          safeSummary: input.safeSummary.trim(),
          status: "linked",
          createdAt: now,
        })
        .returning({ id: moderationReports.id, createdAt: moderationReports.createdAt });

      return { id: created!.id, createdAt: created!.createdAt.toISOString() };
    });
  }

  /**
   * Attaches a retention-limited evidence reference to a case.
   * Permanent retention by default is strictly prohibited (`retentionDays` bounded 1..90).
   */
  async attachEvidenceItem(
    actorSession: ValidatedSessionContext,
    input: {
      caseId: string;
      evidenceType: EvidenceType;
      resourceScope: EvidenceResourceScope;
      storageRef: string;
      safeRedactedSummary: string;
      sha256Digest?: string | null;
      retentionDays?: number;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "evidence.view" },
      ctx,
      now,
    );

    const bounds = PROPOSED_ENFORCEMENT_POLICY.evidenceRetentionDays;
    const days = input.retentionDays ?? bounds.proposedDefault;
    if (!Number.isInteger(days) || days < bounds.min || days > bounds.max) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_EVIDENCE_RETENTION",
        message: `Evidence retention must be bounded between ${bounds.min} and ${bounds.max} days (permanent retention by default is prohibited).`,
      });
    }

    const retentionExpiresAt = new Date(now.getTime() + days * 86_400_000);

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [parentCase] = await tx
        .select({ id: moderationCases.id, subjectUserId: moderationCases.subjectUserId })
        .from(moderationCases)
        .where(eq(moderationCases.id, input.caseId))
        .limit(1);
      if (!parentCase) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MODERATION_CASE_NOT_FOUND",
          message: "Moderation case not found.",
        });
      }

      const [created] = await tx
        .insert(moderationEvidenceItems)
        .values({
          caseId: parentCase.id,
          subjectUserId: parentCase.subjectUserId,
          evidenceType: input.evidenceType,
          resourceScope: input.resourceScope,
          storageRef: input.storageRef.trim(),
          safeRedactedSummary: input.safeRedactedSummary.trim(),
          sha256Digest: input.sha256Digest ?? null,
          retentionExpiresAt,
          legalHold: false,
          createdByUserId: actorSession.userId,
          createdAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        category: "moderation.evidence.attached",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: parentCase.subjectUserId,
        requestId: ctx.requestId,
        sourceContext: "api:moderation-evidence-attach",
        meta: {
          caseId: parentCase.id,
          evidenceItemId: created!.id,
          evidenceType: input.evidenceType,
          resourceScope: input.resourceScope,
          retentionDays: days,
        },
      });

      return {
        id: created!.id,
        caseId: created!.caseId,
        evidenceType: created!.evidenceType,
        resourceScope: created!.resourceScope,
        retentionExpiresAt: created!.retentionExpiresAt.toISOString(),
      };
    });
  }

  /**
   * Permission-controlled, case-scoped, audited evidence inspection.
   * - Requires `evidence.view` + recent MFA step-up.
   * - For sensitive scopes (`private_messages`, `age_assurance_evidence`, `security_records`),
   *   ALSO requires an active target-bound `investigation_access_grants` row (even for Owner!).
   * - Always writes an append-only row into `app.evidence_access_history` and `app.audit_logs`.
   */
  async inspectEvidenceItem(
    actorSession: ValidatedSessionContext,
    input: { caseId: string; evidenceId: string; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_ACCESS_REASON",
        message: "A documented inspection reason (5-500 characters) is required.",
      });
    }

    const [item] = await this.dbHandle.db
      .select()
      .from(moderationEvidenceItems)
      .where(
        and(
          eq(moderationEvidenceItems.id, input.evidenceId),
          eq(moderationEvidenceItems.caseId, input.caseId),
        ),
      )
      .limit(1);

    if (!item) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "EVIDENCE_ITEM_NOT_FOUND",
        message: "Evidence item not found for this case.",
      });
    }

    const sensitiveScopes: ReadonlySet<string> = new Set([
      "private_messages",
      "age_assurance_evidence",
      "security_records",
    ]);
    const requiresInvestigationGrant = sensitiveScopes.has(item.resourceScope);

    await this.rbacService.assertAuthorized(
      actorSession,
      {
        permission: "evidence.view",
        requireStepUp: true,
        ...(requiresInvestigationGrant
          ? {
              investigationScope: item.resourceScope as InvestigationResourceScope,
              targetUserId: item.subjectUserId,
            }
          : {}),
      },
      ctx,
      now,
    );

    // Resolve matching grant ID for immutable `evidence_access_history` linkage when applicable.
    let grantId: string | null = null;
    if (requiresInvestigationGrant) {
      const [grantRow] = await this.dbHandle.db
        .select({ id: investigationAccessGrants.id })
        .from(investigationAccessGrants)
        .where(
          and(
            eq(investigationAccessGrants.granteeUserId, actorSession.userId),
            eq(investigationAccessGrants.resourceScope, item.resourceScope),
            eq(investigationAccessGrants.targetUserId, item.subjectUserId),
            isNull(investigationAccessGrants.revokedAt),
            gt(investigationAccessGrants.expiresAt, now),
          ),
        )
        .limit(1);
      grantId = grantRow?.id ?? null;
    }

    if (item.purgedAt || (!item.legalHold && item.retentionExpiresAt.getTime() <= now.getTime())) {
      throw new AuthApiError({
        statusCode: HttpStatus.GONE,
        code: "EVIDENCE_EXPIRED_OR_PURGED",
        message: "This evidence item has passed its retention window or has been purged.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(evidenceAccessHistory).values({
        caseId: item.caseId,
        evidenceItemId: item.id,
        targetUserId: item.subjectUserId,
        actorUserId: actorSession.userId,
        grantId,
        action: "view",
        resourceScope: item.resourceScope,
        reason: cleanReason,
        requestId: ctx.requestId,
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "evidence.accessed",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: item.subjectUserId,
        requestId: ctx.requestId,
        sourceContext: "api:evidence-inspect",
        meta: {
          caseId: item.caseId,
          evidenceItemId: item.id,
          resourceScope: item.resourceScope,
          grantId,
        },
      });
    });

    return {
      id: item.id,
      caseId: item.caseId,
      subjectUserId: item.subjectUserId,
      evidenceType: item.evidenceType,
      resourceScope: item.resourceScope,
      storageRef: item.storageRef,
      safeRedactedSummary: item.safeRedactedSummary,
      sha256Digest: item.sha256Digest,
      retentionExpiresAt: item.retentionExpiresAt.toISOString(),
      legalHold: item.legalHold,
    };
  }
}
