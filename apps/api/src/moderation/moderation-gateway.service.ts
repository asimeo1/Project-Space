import { createHash, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  auditLogs,
  mediaObjects,
  moderationCases,
  moderationDecisions,
  moderationItemRevisions,
  moderationItems,
  moderationJobs,
  userAgeState,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  inArray,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  canTransitionLifecycleState,
  MODERATION_CONTENT_TYPES,
  normalizeTextForModeration,
  runUniversalModerationPipeline,
  SyntheticLocalAiModerationAdapter,
  SyntheticLocalImageModerationAdapter,
  SyntheticLocalMalwareScanAdapter,
  SyntheticLocalOcrAdapter,
  UnconfiguredImageModerationProvider,
  UnconfiguredMalwareScanProvider,
  UnconfiguredOcrProvider,
  UnconfiguredSecondaryAiProvider,
  type MediaVisibilityScope,
  type MinorProtectionContext,
  type ModerationContentType,
  type ModerationLifecycleState,
  type ModerationProviderSuite,
  type S3MediaStorageClient,
} from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { VIOLATION_POLICY_MAP, type ViolationCategory } from "../safety/moderation-policy.js";
import { MediaQuarantineService } from "./media-quarantine.service.js";
import { ModerationPolicyService } from "./moderation-policy.service.js";
import { applyProfileModerationOutcomeInTx } from "../profiles/profile-promotion.js";
import { applyStudioLayoutModerationOutcomeInTx } from "../studio/studio-promotion.js";
import { applyPhase6SocialModerationOutcomeInTx } from "../social/social-promotion.js";
import { applyPhase8ModerationOutcomeInTx } from "../messaging/phase8-promotion.js";

export function createModerationProviderSuite(config: ServerConfig): ModerationProviderSuite {
  if (
    config.moderation.providerMode === "synthetic_local_adapter" &&
    config.public.appEnv === "local"
  ) {
    return {
      secondaryAi: new SyntheticLocalAiModerationAdapter(),
      ocr: new SyntheticLocalOcrAdapter(),
      imageModeration: new SyntheticLocalImageModerationAdapter(),
      malwareScanner: new SyntheticLocalMalwareScanAdapter(),
    };
  }
  return {
    secondaryAi: new UnconfiguredSecondaryAiProvider(),
    ocr: new UnconfiguredOcrProvider(),
    imageModeration: new UnconfiguredImageModerationProvider(),
    malwareScanner: new UnconfiguredMalwareScanProvider(),
  };
}

function generateAutoCaseRef(): string {
  const year = new Date().getUTCFullYear();
  return `MOD-${year}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

function mapCategoryToPhase1E(cat: string | undefined): ViolationCategory {
  if (cat && VIOLATION_POLICY_MAP.has(cat as ViolationCategory)) {
    return cat as ViolationCategory;
  }
  return "other_policy";
}

/**
 * Central Universal Moderation Gateway & Human Review Workflow Service
 * (Phase 2 Sections 2, 3, 5, 6, 7, 14, 15, 16, 18, 19).
 *
 * All future UGC systems (Phases 3–10) MUST route creation, edits, imports, and
 * background mutations through `submitContentForModeration()`.
 */
export class ModerationGatewayService {
  private readonly providers: ModerationProviderSuite;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly policyService: ModerationPolicyService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly mediaService: MediaQuarantineService,
    private readonly storage: S3MediaStorageClient,
    private readonly rbacService: RbacService,
  ) {
    this.providers = createModerationProviderSuite(config);
  }

  /**
   * Build privacy-minimised minor protection context from `app.user_age_state`.
   * NEVER reads or transmits raw `dateOfBirth` or `age_assurance_records`.
   */
  async buildMinorProtectionContext(
    authorUserId: string,
    recipientUserId?: string,
  ): Promise<MinorProtectionContext> {
    const [authorAge] = await this.dbHandle.db
      .select({
        ageBand: userAgeState.ageBand,
        assuranceStatus: userAgeState.ageAssuranceStatus,
      })
      .from(userAgeState)
      .where(eq(userAgeState.userId, authorUserId))
      .limit(1);

    const authorAgeBand =
      authorAge?.ageBand === "minor_16_17" || authorAge?.ageBand === "adult"
        ? authorAge.ageBand
        : "unknown";
    const authorVerifiedAdult =
      authorAgeBand === "adult" && authorAge?.assuranceStatus === "verified";

    let recipientAgeBand: "minor_16_17" | "adult" | "unknown" | undefined;
    if (recipientUserId) {
      const [recAge] = await this.dbHandle.db
        .select({ ageBand: userAgeState.ageBand })
        .from(userAgeState)
        .where(eq(userAgeState.userId, recipientUserId))
        .limit(1);
      recipientAgeBand =
        recAge?.ageBand === "minor_16_17" || recAge?.ageBand === "adult"
          ? recAge.ageBand
          : "unknown";
    }

    // Fail-closed minor protection: self-declared unverified adult does NOT bypass minor checks.
    const minorInvolved =
      authorAgeBand === "minor_16_17" ||
      recipientAgeBand === "minor_16_17" ||
      authorAgeBand === "unknown" ||
      recipientAgeBand === "unknown";

    return {
      authorAgeBand,
      authorVerifiedAdult,
      ...(recipientAgeBand ? { recipientAgeBand } : {}),
      minorInvolved,
    };
  }

  /**
   * P2-REV-03: Staff-only HTTP diagnostic submission wrapper. Ordinary users must submit UGC
   * strictly through domain services (Profiles, Media, Posts, Blogs, Messaging) which invoke
   * `submitContentForModeration()` internally with server-owned `externalRefId` & visibility.
   */
  async submitStaffDiagnosticContent(
    actorSession: ValidatedSessionContext,
    input: Parameters<ModerationGatewayService["submitContentForModeration"]>[1],
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "incidents.manage" },
      ctx,
      now,
    );
    return this.submitContentForModeration(actorSession, input, now);
  }

  /**
   * Central UGC submission & revision reassessment contract.
   *
   * - Editing previously approved content increments `currentRevisionNumber`, cancels
   *   obsolete queued jobs on older revisions, resets `lifecycleState` to
   *   `pending_automated_assessment` (never leaving an unassessed edit publicly visible!),
   *   and enqueues a fresh revision-bound moderation job.
   * - Enforces active account capability restrictions via Phase 1E `AccountEnforcementService`.
   */
  async submitContentForModeration(
    actorSession: ValidatedSessionContext,
    input: {
      contentType: ModerationContentType;
      externalRefId: string;
      text: string;
      language?: string;
      visibilityScope?: MediaVisibilityScope;
      recipientUserId?: string;
      /** When true, runs deterministic assessment synchronously in addition to audit/ledger recording. */
      assessSynchronously?: boolean;
      invokeSecondaryAi?: boolean;
    },
    now: Date = new Date(),
  ) {
    if (!MODERATION_CONTENT_TYPES.includes(input.contentType)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_CONTENT_TYPE",
        message: "Unsupported UGC content type.",
      });
    }

    // Check active account restrictions before accepting any UGC write
    const capability =
      input.contentType === "private_message" ||
      input.contentType === "group_message" ||
      input.contentType === "private_mail_subject" ||
      input.contentType === "group_chat_name"
        ? "messaging"
        : input.contentType.startsWith("community_") || input.contentType === "group_description"
          ? "groups"
          : input.contentType.startsWith("profile_")
            ? "profile_editing"
            : input.contentType === "blog" || input.contentType.startsWith("forum_")
              ? "blogs_and_forums"
              : "posts_and_comments";

    await this.enforcementService.assertCapabilityAllowed(actorSession.userId, capability, now);

    const policy = await this.policyService.getActivePolicySnapshot(input.language ?? "en");
    const minorContext = await this.buildMinorProtectionContext(
      actorSession.userId,
      input.recipientUserId,
    );

    const originalText = input.text;
    const normalizedPreview = normalizeTextForModeration(originalText);
    const contentSha256 = createHash("sha256").update(originalText).digest("hex");
    const visibilityScope: MediaVisibilityScope =
      input.visibilityScope && input.visibilityScope !== "staff_quarantine"
        ? input.visibilityScope
        : "public";

    const submitted = await withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(moderationItems)
        .where(
          and(
            eq(moderationItems.contentType, input.contentType),
            eq(moderationItems.externalRefId, input.externalRefId.trim()),
          ),
        )
        .limit(1);

      let itemRow;
      let revisionNumber = 1;

      if (existing) {
        if (existing.authorUserId !== actorSession.userId) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "CONTENT_OWNERSHIP_DENIED",
            message: "Cannot submit revisions for another account's content item.",
          });
        }
        revisionNumber = existing.currentRevisionNumber + 1;

        // Cancel any obsolete queued jobs for older revisions so stale results cannot overwrite this edit.
        await tx
          .update(moderationJobs)
          .set({ status: "cancelled", updatedAt: now })
          .where(and(eq(moderationJobs.itemId, existing.id), eq(moderationJobs.status, "queued")));

        const [updated] = await tx
          .update(moderationItems)
          .set({
            currentRevisionNumber: revisionNumber,
            lifecycleState: "pending_automated_assessment",
            visibilityScope,
            requiresHumanReview: false,
            lastInfrastructureFailure: false,
            updatedAt: now,
          })
          .where(eq(moderationItems.id, existing.id))
          .returning();
        itemRow = updated!;
      } else {
        const [inserted] = await tx
          .insert(moderationItems)
          .values({
            contentType: input.contentType,
            externalRefId: input.externalRefId.trim(),
            authorUserId: actorSession.userId,
            currentRevisionNumber: 1,
            lifecycleState: "pending_automated_assessment",
            visibilityScope,
            priority: "normal",
            highestSeverity: "non_actionable",
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        itemRow = inserted!;
      }

      const [revision] = await tx
        .insert(moderationItemRevisions)
        .values({
          itemId: itemRow.id,
          revisionNumber,
          contentSha256,
          originalText,
          normalizedSummary: {
            originalLength: normalizedPreview.originalLength,
            truncated: normalizedPreview.truncated,
            obfuscationSignals: normalizedPreview.obfuscationSignals,
          },
          language: (input.language ?? "en").toLowerCase(),
          authorAgeBand: minorContext.authorAgeBand,
          minorInvolved: minorContext.minorInvolved,
          submittedByUserId: actorSession.userId,
          createdAt: now,
        })
        .returning();

      const dedupeKey = `text:${itemRow.id}:rev:${revisionNumber}:${policy.policyVersion}`;
      const [job] = await tx
        .insert(moderationJobs)
        .values({
          itemId: itemRow.id,
          revisionId: revision!.id,
          revisionNumber,
          jobType: "text_and_link_assess",
          dedupeKey,
          status: input.assessSynchronously ? "completed" : "queued",
          priority: "normal",
          policyVersion: policy.policyVersion,
          providerMode: this.config.moderation.providerMode,
          completedAt: input.assessSynchronously ? now : null,
          nextAttemptAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: moderationJobs.dedupeKey })
        .returning();

      return { item: itemRow, revision: revision!, job: job ?? null };
    });

    if (!input.assessSynchronously) {
      return {
        itemId: submitted.item.id,
        revisionId: submitted.revision.id,
        revisionNumber: submitted.revision.revisionNumber,
        lifecycleState: submitted.item.lifecycleState as ModerationLifecycleState,
        publiclyAccessible: false,
        jobId: submitted.job?.id ?? null,
      };
    }

    // Synchronous assessment path (for interactive API gates such as bio/post submission)
    const outcome = await runUniversalModerationPipeline(
      {
        contentType: input.contentType,
        text: originalText,
        language: input.language ?? "en",
        dictionaryVersion: policy.dictionaryVersion,
        policyVersion: policy.policyVersion,
        filterRules: policy.rules,
        linkAllowlistEntries: policy.linkAllowlist,
        officialPlatformHosts: this.config.moderation.officialPlatformHosts,
        minorContext,
        invokeSecondaryAi: Boolean(input.invokeSecondaryAi),
        emergencyPublishRestrictionActive: policy.emergencyPublishRestrictionActive,
      },
      this.providers,
    );

    const applied = await this.recordAssessmentOutcome({
      itemId: submitted.item.id,
      revisionId: submitted.revision.id,
      revisionNumber: submitted.revision.revisionNumber,
      authorUserId: actorSession.userId,
      previousState: "pending_automated_assessment",
      dedupeKey: `decision:${submitted.item.id}:rev:${submitted.revision.revisionNumber}:${policy.policyVersion}`,
      outcome,
      now,
    });

    return {
      itemId: submitted.item.id,
      revisionId: submitted.revision.id,
      revisionNumber: submitted.revision.revisionNumber,
      lifecycleState: applied.resultingState,
      publiclyAccessible: applied.resultingState === "approved",
      verdict: outcome.verdict,
      severity: outcome.severity,
      priority: outcome.priority,
      categories: outcome.categories,
      reasonCodes: outcome.reasonCodes,
      isInfrastructureFailure: outcome.isInfrastructureFailure,
      isSimulated: outcome.isSimulated,
      linkedCaseId: applied.linkedCaseId,
      decisionId: applied.decisionId,
    };
  }

  /**
   * Atomically record an automated assessment decision with stale-revision protection,
   * dedupe-key idempotency, and Phase 1E moderation case creation (never on infrastructure outage).
   */
  async recordAssessmentOutcome(input: {
    itemId: string;
    revisionId: string;
    revisionNumber: number;
    authorUserId: string;
    previousState: ModerationLifecycleState;
    dedupeKey: string;
    outcome: Awaited<ReturnType<typeof runUniversalModerationPipeline>>;
    now?: Date;
  }): Promise<{
    applied: boolean;
    resultingState: ModerationLifecycleState;
    decisionId: string | null;
    linkedCaseId: string | null;
  }> {
    const now = input.now ?? new Date();
    return withTransaction(this.dbHandle.db, async (tx) => {
      // Lock the item row so concurrent decisions or revision edits serialize cleanly.
      const lockedRes = await tx.execute(
        sql`SELECT id, current_revision_number, lifecycle_state, linked_case_id
            FROM app.moderation_items
            WHERE id = ${input.itemId}::uuid
            FOR UPDATE`,
      );
      const locked = lockedRes.rows[0] as
        | {
            id: string;
            current_revision_number: number;
            lifecycle_state: ModerationLifecycleState;
            linked_case_id: string | null;
          }
        | undefined;

      if (!locked) {
        return {
          applied: false,
          resultingState: input.previousState,
          decisionId: null,
          linkedCaseId: null,
        };
      }

      // Stale-revision guard: NEVER let an assessment of revision N overwrite newer revision N+1.
      if (locked.current_revision_number !== input.revisionNumber) {
        return {
          applied: false,
          resultingState: locked.lifecycle_state,
          decisionId: null,
          linkedCaseId: locked.linked_case_id,
        };
      }

      // Idempotency guard: duplicate delivery on same dedupe_key is a clean no-op.
      const [existingDec] = await tx
        .select({ id: moderationDecisions.id, resultingState: moderationDecisions.resultingState })
        .from(moderationDecisions)
        .where(eq(moderationDecisions.dedupeKey, input.dedupeKey))
        .limit(1);
      if (existingDec) {
        return {
          applied: false,
          resultingState: existingDec.resultingState as ModerationLifecycleState,
          decisionId: existingDec.id,
          linkedCaseId: locked.linked_case_id,
        };
      }

      let linkedCaseId = locked.linked_case_id;
      // Only create a moderation case for genuine policy violations — NEVER for infrastructure failures!
      if (
        input.outcome.shouldCreateCase &&
        !input.outcome.isInfrastructureFailure &&
        !linkedCaseId
      ) {
        const primaryCat = mapCategoryToPhase1E(input.outcome.categories[0]);
        const [createdCase] = await tx
          .insert(moderationCases)
          .values({
            caseRef: generateAutoCaseRef(),
            subjectUserId: input.authorUserId,
            source: input.outcome.specialistCsamEscalation ? "incident" : "automated_signal",
            violationCategory: primaryCat,
            severityClass: input.outcome.severity,
            priority: input.outcome.priority,
            status: input.outcome.specialistCsamEscalation ? "escalated" : "open",
            summary: `Automated moderation ${input.outcome.targetState} (${input.outcome.categories.join(", ") || "policy_review"})`,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        linkedCaseId = createdCase?.id ?? null;
      }

      const [decision] = await tx
        .insert(moderationDecisions)
        .values({
          itemId: input.itemId,
          revisionId: input.revisionId,
          revisionNumber: input.revisionNumber,
          dedupeKey: input.dedupeKey,
          decisionSource: input.outcome.isInfrastructureFailure
            ? "system_fail_closed"
            : "automated_pipeline",
          previousState: locked.lifecycle_state,
          resultingState: input.outcome.targetState,
          verdict: input.outcome.verdict,
          severity: input.outcome.severity,
          priority: input.outcome.priority,
          categories: input.outcome.categories,
          confidencePct: Math.round(Math.max(0, Math.min(1, input.outcome.confidence)) * 100),
          reasonCodes: input.outcome.reasonCodes,
          dictionaryVersion: input.outcome.dictionaryVersion,
          policyVersion: input.outcome.policyVersion,
          providerSummary: {
            providerMode: this.config.moderation.providerMode,
            isSimulated: input.outcome.isSimulated,
            aiModelVersion: input.outcome.aiResult?.modelVersion ?? null,
            ocrConfidence: input.outcome.ocrResult?.confidence ?? null,
            specialistCsamEscalation: input.outcome.specialistCsamEscalation,
            infrastructureErrorCode: input.outcome.infrastructureErrorCode ?? null,
          },
          isInfrastructureFailure: input.outcome.isInfrastructureFailure,
          isSimulated: input.outcome.isSimulated,
          createdAt: now,
        })
        .returning();

      await tx
        .update(moderationItems)
        .set({
          lifecycleState: input.outcome.targetState,
          linkedCaseId,
          priority: input.outcome.priority,
          highestSeverity: input.outcome.severity,
          categories: input.outcome.categories,
          requiresHumanReview: input.outcome.requiresHumanReview,
          specialistCsamEscalation: input.outcome.specialistCsamEscalation,
          lastInfrastructureFailure: input.outcome.isInfrastructureFailure,
          updatedAt: now,
        })
        .where(eq(moderationItems.id, input.itemId));

      return {
        applied: true,
        resultingState: input.outcome.targetState,
        decisionId: decision?.id ?? null,
        linkedCaseId,
      };
    });
  }

  /**
   * Human Review Workflow (Phase 2 Section 18):
   * - Row-locked concurrency serialization
   * - Strict RBAC (`reports.queue`, plus `content.remove` for remove/quarantine, `incidents.manage` + step-up for escalation/CSAM)
   * - Mandatory documented reason
   * - Revokes approved media derivatives immediately when quarantining or removing
   * - Supports false-positive correction, eligible restoration, and reassessment
   */
  async submitHumanReviewDecision(
    actorSession: ValidatedSessionContext,
    itemId: string,
    input: {
      action:
        | "approve"
        | "reject"
        | "quarantine"
        | "remove"
        | "escalate"
        | "mark_eligible_for_restoration"
        | "reassess";
      reason: string;
      assignToSelf?: boolean;
      overrideSeverity?: "non_actionable" | "moderate" | "critical";
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    const requiredPermission =
      input.action === "escalate"
        ? "incidents.manage"
        : input.action === "remove" || input.action === "quarantine"
          ? "content.remove"
          : "reports.queue";
    const requireStepUp =
      input.action === "escalate" ||
      input.action === "mark_eligible_for_restoration" ||
      input.action === "remove";

    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: requiredPermission, requireStepUp },
      ctx,
      now,
    );

    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reviewer reason (>= 5 characters) is required.",
      });
    }

    const targetStateMap: Record<typeof input.action, ModerationLifecycleState> = {
      approve: "approved",
      reject: "rejected",
      quarantine: "quarantined",
      remove: "removed",
      escalate: "quarantined",
      mark_eligible_for_restoration: "eligible_for_restoration",
      reassess: "pending_automated_assessment",
    };
    const verdictMap: Record<typeof input.action, "allow" | "review" | "block" | "quarantine"> = {
      approve: "allow",
      reject: "block",
      quarantine: "quarantine",
      remove: "block",
      escalate: "quarantine",
      mark_eligible_for_restoration: "review",
      reassess: "review",
    };

    const policy = await this.policyService.getActivePolicySnapshot("en");

    const updated = await withTransaction(this.dbHandle.db, async (tx) => {
      const lockedRes = await tx.execute(
        sql`SELECT id, author_user_id, current_revision_number, lifecycle_state, priority, highest_severity, categories, specialist_csam_escalation, linked_case_id, assigned_reviewer_user_id
            FROM app.moderation_items
            WHERE id = ${itemId}::uuid
            FOR UPDATE`,
      );
      const locked = lockedRes.rows[0] as
        | {
            id: string;
            author_user_id: string;
            current_revision_number: number;
            lifecycle_state: ModerationLifecycleState;
            priority: string;
            highest_severity: string;
            categories: string[];
            specialist_csam_escalation: boolean;
            linked_case_id: string | null;
            assigned_reviewer_user_id: string | null;
          }
        | undefined;

      if (!locked) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MODERATION_ITEM_NOT_FOUND",
          message: "Moderation item not found.",
        });
      }

      // Prevent reviewers from bypassing CSAM specialist legal escalation controls with a casual approve.
      if (locked.specialist_csam_escalation && input.action === "approve") {
        await this.rbacService.assertAuthorized(
          actorSession,
          { permission: "incidents.manage", requireStepUp: true },
          ctx,
          now,
        );
      }

      const targetState = targetStateMap[input.action];
      if (
        locked.lifecycle_state !== targetState &&
        !canTransitionLifecycleState(locked.lifecycle_state, targetState)
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "INVALID_LIFECYCLE_TRANSITION",
          message: `Cannot transition moderation item from "${locked.lifecycle_state}" to "${targetState}".`,
        });
      }

      const [latestRev] = await tx
        .select()
        .from(moderationItemRevisions)
        .where(
          and(
            eq(moderationItemRevisions.itemId, locked.id),
            eq(moderationItemRevisions.revisionNumber, locked.current_revision_number),
          ),
        )
        .limit(1);

      if (!latestRev) {
        throw new AuthApiError({
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: "REVISION_MISSING",
          message: "Current content revision record is missing.",
        });
      }

      const decisionDedupe = `human:${locked.id}:rev:${locked.current_revision_number}:${now.getTime()}:${randomBytes(4).toString("hex")}`;
      const [decision] = await tx
        .insert(moderationDecisions)
        .values({
          itemId: locked.id,
          revisionId: latestRev.id,
          revisionNumber: locked.current_revision_number,
          dedupeKey: decisionDedupe,
          decisionSource: "human_reviewer",
          previousState: locked.lifecycle_state,
          resultingState: targetState,
          verdict: verdictMap[input.action],
          severity: input.overrideSeverity ?? locked.highest_severity,
          priority: input.action === "escalate" ? "critical" : locked.priority,
          categories: locked.categories,
          confidencePct: 100,
          reasonCodes: [`human_review:${input.action}`],
          dictionaryVersion: policy.dictionaryVersion,
          policyVersion: policy.policyVersion,
          providerSummary: { reviewerAction: input.action },
          isInfrastructureFailure: false,
          isSimulated: false,
          reviewerUserId: actorSession.userId,
          decisionReason: reason,
          createdAt: now,
        })
        .returning();

      await tx
        .update(moderationItems)
        .set({
          lifecycleState: targetState,
          assignedReviewerUserId:
            input.assignToSelf === true
              ? actorSession.userId
              : (locked.assigned_reviewer_user_id ?? actorSession.userId),
          priority: input.action === "escalate" ? "critical" : locked.priority,
          highestSeverity: input.overrideSeverity ?? locked.highest_severity,
          requiresHumanReview: targetState === "pending_human_review",
          updatedAt: now,
        })
        .where(eq(moderationItems.id, locked.id));

      // Phase 3: Atomically promote or revoke any linked profile revision / pending avatar or banner
      await applyProfileModerationOutcomeInTx(tx, {
        moderationItemId: locked.id,
        mediaObjectId: latestRev.mediaObjectId ?? null,
        targetState,
        now,
      });

      // Phase 4: Atomically promote or deactivate any linked Profile Studio layout revision
      await applyStudioLayoutModerationOutcomeInTx(tx, {
        moderationItemId: locked.id,
        targetState,
        now,
      });

      // Phase 6: Atomically promote or suppress any linked Post, Comment, Blog, or Bulletin revision
      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: locked.id,
        targetState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });

      // Phase 8: Atomically promote or suppress any linked Message, Conversation Subject, Community Revision, or Announcement
      await applyPhase8ModerationOutcomeInTx(tx, {
        moderationItemId: locked.id,
        targetState,
        searchHmacSecret: this.config.messaging.searchHmacSecret,
        now,
      });

      // If reassessment requested, enqueue a fresh worker job
      if (input.action === "reassess") {
        await tx
          .insert(moderationJobs)
          .values({
            itemId: locked.id,
            revisionId: latestRev.id,
            revisionNumber: locked.current_revision_number,
            jobType: "reassess_item",
            dedupeKey: `reassess:${locked.id}:rev:${locked.current_revision_number}:${now.getTime()}`,
            status: "queued",
            priority: locked.priority,
            policyVersion: policy.policyVersion,
            providerMode: this.config.moderation.providerMode,
            nextAttemptAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }

      await recordAuditLog(tx, {
        category: "admin.moderation.human_review_decision",
        actorUserId: actorSession.userId,
        targetUserId: locked.author_user_id,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_review",
        meta: {
          itemId: locked.id,
          action: input.action,
          previousState: locked.lifecycle_state,
          resultingState: targetState,
          decisionId: decision!.id,
          reason,
        },
      });

      return {
        itemId: locked.id,
        previousState: locked.lifecycle_state,
        resultingState: targetState,
        decisionId: decision!.id,
        mediaObjectId: latestRev.mediaObjectId,
      };
    });

    // Promote sanitized derivatives if reviewer approved a media item, OR immediately revoke if rejected/quarantined/removed.
    if (updated.mediaObjectId && updated.resultingState === "approved") {
      await this.mediaService.publishApprovedDerivatives(updated.mediaObjectId, undefined, now);
    } else if (
      updated.mediaObjectId &&
      (updated.resultingState === "quarantined" ||
        updated.resultingState === "removed" ||
        updated.resultingState === "rejected")
    ) {
      await this.mediaService.revokeApprovedDerivatives(updated.mediaObjectId, now);
      await this.dbHandle.db
        .update(mediaObjects)
        .set({
          uploadState:
            updated.resultingState === "removed"
              ? "removed"
              : updated.resultingState === "rejected"
                ? "rejected"
                : "quarantined",
          updatedAt: now,
        })
        .where(eq(mediaObjects.id, updated.mediaObjectId));
    }

    return updated;
  }

  async assignReviewer(
    actorSession: ValidatedSessionContext,
    itemId: string,
    reviewerUserId: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    const [updated] = await this.dbHandle.db
      .update(moderationItems)
      .set({ assignedReviewerUserId: reviewerUserId, updatedAt: now })
      .where(eq(moderationItems.id, itemId))
      .returning();

    if (!updated) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MODERATION_ITEM_NOT_FOUND",
        message: "Moderation item not found.",
      });
    }

    await recordAuditLog(this.dbHandle.db, {
      category: "admin.moderation.reviewer_assigned",
      actorUserId: actorSession.userId,
      targetUserId: updated.authorUserId,
      outcome: "success",
      requestId: ctx.requestId,
      sourceContext: "admin_moderation_review",
      meta: { itemId: updated.id, assignedReviewerUserId: reviewerUserId },
    });

    return updated;
  }

  // ==================== Administration Portal Department Queries (Section 16) ====================

  async getModerationOverview(
    actorSession: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    const [
      stateCountsRes,
      jobCountsRes,
      mediaCountsRes,
      criticalCasesRes,
      latencyRes,
      activePolicy,
      s3Health,
    ] = await Promise.all([
      this.dbHandle.db.execute(
        sql`SELECT lifecycle_state, count(*)::int AS count FROM app.moderation_items GROUP BY lifecycle_state`,
      ),
      this.dbHandle.db.execute(
        sql`SELECT status, count(*)::int AS count FROM app.moderation_jobs GROUP BY status`,
      ),
      this.dbHandle.db.execute(
        sql`SELECT upload_state, count(*)::int AS count FROM app.media_objects GROUP BY upload_state`,
      ),
      this.dbHandle.db.execute(
        sql`SELECT count(*)::int AS count FROM app.moderation_cases WHERE priority = 'critical' AND status NOT IN ('resolved', 'closed')`,
      ),
      this.dbHandle.db.execute(
        sql`SELECT
              count(*)::int AS completed_jobs,
              COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (completed_at - created_at)) * 1000))::int, 0) AS avg_ms,
              COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (completed_at - created_at)) * 1000))::int, 0) AS p95_ms
            FROM app.moderation_jobs
            WHERE status = 'completed' AND completed_at IS NOT NULL`,
      ),
      this.policyService.getActivePolicySnapshot("en"),
      this.storage.checkHealth(),
    ]);

    const itemCounts: Record<string, number> = {};
    for (const r of stateCountsRes.rows as Array<{ lifecycle_state: string; count: number }>) {
      itemCounts[r.lifecycle_state] = Number(r.count);
    }
    const jobCounts: Record<string, number> = {};
    for (const r of jobCountsRes.rows as Array<{ status: string; count: number }>) {
      jobCounts[r.status] = Number(r.count);
    }
    const mediaCounts: Record<string, number> = {};
    for (const r of mediaCountsRes.rows as Array<{ upload_state: string; count: number }>) {
      mediaCounts[r.upload_state] = Number(r.count);
    }

    const perfRow = latencyRes.rows[0] as
      { completed_jobs: number; avg_ms: number; p95_ms: number } | undefined;

    const providerMode = this.config.moderation.providerMode;
    const isSimulatedLocal = providerMode === "synthetic_local_adapter";

    return {
      generatedAt: now.toISOString(),
      itemCounts,
      jobCounts,
      mediaCounts,
      openCriticalSafetyCases: Number(
        (criticalCasesRes.rows[0] as { count: number } | undefined)?.count ?? 0,
      ),
      activePolicy: {
        dictionaryVersion: activePolicy.dictionaryVersion,
        policyVersion: activePolicy.policyVersion,
        activeRuleCount: activePolicy.rules.length,
        activeAllowlistHosts: activePolicy.linkAllowlist.length,
        emergencyPublishRestrictionActive: activePolicy.emergencyPublishRestrictionActive,
      },
      performanceMetrics: {
        completedJobs: Number(perfRow?.completed_jobs ?? 0),
        avgJobLatencyMs: Number(perfRow?.avg_ms ?? 0),
        p95JobLatencyMs: Number(perfRow?.p95_ms ?? 0),
        measurementNote:
          "Computed strictly from actual local database timestamps (not fabricated or production capacity estimates).",
      },
      providerStatus: {
        providerMode,
        externalProductionProvidersConfigured: providerMode === "external_configured",
        secondaryAi: {
          name: this.providers.secondaryAi.providerName,
          mode: this.providers.secondaryAi.providerMode,
          isSimulated: isSimulatedLocal,
          status: isSimulatedLocal
            ? "local_synthetic_test_adapter"
            : providerMode === "external_configured"
              ? "configured"
              : "unavailable_unconfigured_fail_closed",
        },
        ocr: {
          name: this.providers.ocr.providerName,
          mode: this.providers.ocr.providerMode,
          isSimulated: isSimulatedLocal,
          status: isSimulatedLocal
            ? "local_synthetic_test_adapter"
            : providerMode === "external_configured"
              ? "configured"
              : "unavailable_unconfigured_fail_closed",
        },
        imageModeration: {
          name: this.providers.imageModeration.providerName,
          mode: this.providers.imageModeration.providerMode,
          isSimulated: isSimulatedLocal,
          status: isSimulatedLocal
            ? "local_synthetic_test_adapter"
            : providerMode === "external_configured"
              ? "configured"
              : "unavailable_unconfigured_fail_closed",
        },
        malwareScanner: {
          name: this.providers.malwareScanner.providerName,
          mode: this.providers.malwareScanner.providerMode,
          isSimulated: isSimulatedLocal,
          status: isSimulatedLocal
            ? "local_synthetic_test_adapter"
            : providerMode === "external_configured"
              ? "configured"
              : "unavailable_unconfigured_fail_closed",
        },
        objectStorage: {
          endpoint: this.config.s3.endpoint,
          quarantineBucket: this.config.s3.bucketQuarantine,
          approvedBucket: this.config.s3.bucketApproved,
          reachable: s3Health.reachable,
          status: s3Health.reachable ? "reachable" : "unavailable",
        },
      },
    };
  }

  async listModerationItems(
    actorSession: ValidatedSessionContext,
    filters: {
      queue?: "assessment" | "human_review" | "quarantined" | "critical" | "all";
      limit?: number;
      offset?: number;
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

    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = Math.max(filters.offset ?? 0, 0);
    const q = filters.queue ?? "all";

    const whereClause =
      q === "assessment"
        ? inArray(moderationItems.lifecycleState, ["received", "pending_automated_assessment"])
        : q === "human_review"
          ? eq(moderationItems.lifecycleState, "pending_human_review")
          : q === "quarantined"
            ? eq(moderationItems.lifecycleState, "quarantined")
            : q === "critical"
              ? eq(moderationItems.priority, "critical")
              : undefined;

    const rows = whereClause
      ? await this.dbHandle.db
          .select()
          .from(moderationItems)
          .where(whereClause)
          .orderBy(desc(moderationItems.updatedAt))
          .limit(limit)
          .offset(offset)
      : await this.dbHandle.db
          .select()
          .from(moderationItems)
          .orderBy(desc(moderationItems.updatedAt))
          .limit(limit)
          .offset(offset);

    return { items: rows, limit, offset };
  }

  async listModerationJobs(
    actorSession: ValidatedSessionContext,
    filters: { status?: string; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = Math.max(filters.offset ?? 0, 0);

    const rows = filters.status
      ? await this.dbHandle.db
          .select()
          .from(moderationJobs)
          .where(eq(moderationJobs.status, filters.status))
          .orderBy(desc(moderationJobs.updatedAt))
          .limit(limit)
          .offset(offset)
      : await this.dbHandle.db
          .select()
          .from(moderationJobs)
          .orderBy(desc(moderationJobs.updatedAt))
          .limit(limit)
          .offset(offset);

    return { items: rows, limit, offset };
  }

  async retryFailedJob(
    actorSession: ValidatedSessionContext,
    jobId: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "incidents.manage", requireStepUp: true },
      ctx,
      now,
    );

    const [updated] = await this.dbHandle.db
      .update(moderationJobs)
      .set({
        status: "queued",
        nextAttemptAt: now,
        leasedBy: null,
        leaseExpiresAt: null,
        attemptCount: 0,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(moderationJobs.id, jobId),
          inArray(moderationJobs.status, ["failed", "dead_letter"]),
        ),
      )
      .returning();

    if (!updated) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "JOB_NOT_RETRYABLE",
        message: "Failed or dead-letter moderation job not found.",
      });
    }

    await recordAuditLog(this.dbHandle.db, {
      category: "admin.moderation.job_retried",
      actorUserId: actorSession.userId,
      outcome: "success",
      requestId: ctx.requestId,
      sourceContext: "admin_moderation_jobs",
      meta: { jobId: updated.id, itemId: updated.itemId },
    });

    return updated;
  }

  async listDecisionHistory(
    actorSession: ValidatedSessionContext,
    filters: { itemId?: string; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    const limit = Math.min(Math.max(filters.limit ?? 30, 1), 100);
    const offset = Math.max(filters.offset ?? 0, 0);

    const rows = filters.itemId
      ? await this.dbHandle.db
          .select()
          .from(moderationDecisions)
          .where(eq(moderationDecisions.itemId, filters.itemId))
          .orderBy(desc(moderationDecisions.createdAt))
          .limit(limit)
          .offset(offset)
      : await this.dbHandle.db
          .select()
          .from(moderationDecisions)
          .orderBy(desc(moderationDecisions.createdAt))
          .limit(limit)
          .offset(offset);

    return { items: rows, limit, offset };
  }

  async listModerationAuditLogs(
    actorSession: ValidatedSessionContext,
    filters: { limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actorSession, { permission: "audit.read" }, ctx, now);

    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = Math.max(filters.offset ?? 0, 0);

    const rows = await this.dbHandle.db
      .select()
      .from(auditLogs)
      .where(
        sql`${auditLogs.category} LIKE 'admin.moderation.%' OR ${auditLogs.category} LIKE 'retention.%'`,
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      integrityNotice: "database_append_only_not_cryptographically_tamper_proof",
      items: rows,
      limit,
      offset,
    };
  }
}
