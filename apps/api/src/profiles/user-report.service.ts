import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import { moderationCases, moderationReports, users } from "@retro-social/db";
import {
  and,
  eq,
  gte,
  inArray,
  recordAuditLog,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ProfileVisibilityPolicyService } from "./profile-visibility.service.js";

export const USER_REPORT_CATEGORIES = [
  "harassment_or_abuse",
  "hate_speech",
  "impersonation",
  "inappropriate_profile_content",
  "minor_safety_concern",
  "underage_account",
  "spam_or_scam",
  "threats_or_violence",
  "other",
] as const;

export type UserReportCategory = (typeof USER_REPORT_CATEGORIES)[number];

/** Critical CSAM/violence categories — never include underage_account (separate human review path). */
const CRITICAL_REPORT_CATEGORIES = new Set<UserReportCategory>([
  "minor_safety_concern",
  "threats_or_violence",
]);

const REPORT_CATEGORY_TO_CASE_VIOLATION: Record<UserReportCategory, string> = {
  harassment_or_abuse: "harassment",
  hate_speech: "hate_speech_discrimination",
  impersonation: "other_policy",
  inappropriate_profile_content: "prohibited_nsfw",
  minor_safety_concern: "child_exploitation",
  underage_account: "underage_account",
  spam_or_scam: "spam_abuse",
  threats_or_violence: "threats",
  other: "other_policy",
};

/** Coalesce duplicate underage reports from the same reporter→target within this window. */
export const UNDERAGE_REPORT_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Member-facing Abuse & Safety Report Intake (`POST /v1/reports`).
 * Creates Phase 1E `app.moderation_cases` + `app.moderation_reports` rows (`source: 'user_report'`),
 * auto-elevating priority when critical categories or minor accounts are involved.
 * Reporter identity is strictly protected and never exposed to reported targets.
 * Underage-account reports never auto-enforce; staff act only after human review.
 */
export class UserReportService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly visibilityPolicy: ProfileVisibilityPolicyService,
  ) {}

  async submitReport(
    actorSession: ValidatedSessionContext,
    input: {
      targetType: "user" | "profile";
      targetUserId: string;
      category: UserReportCategory;
      details: string;
    },
    now: Date = new Date(),
  ) {
    if (actorSession.userId === input.targetUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REPORT_SELF_DENIED",
        message: "You cannot submit a safety report against your own account.",
      });
    }

    const details = input.details.trim();
    if (details.length < 10 || details.length > 2000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REPORT_DETAILS_INVALID",
        message: "Please provide between 10 and 2000 characters explaining your safety report.",
      });
    }

    const [target] = await this.dbHandle.db
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(eq(users.id, input.targetUserId))
      .limit(1);

    if (!target) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "The reported member could not be found.",
      });
    }

    if (input.category === "underage_account") {
      const duplicate = await this.findRecentUnderageDuplicate(
        actorSession.userId,
        target.id,
        now,
      );
      if (duplicate) {
        return {
          reportId: duplicate.reportId,
          caseRef: duplicate.caseRef,
          status: "submitted",
          duplicate: true,
          message:
            "Thank you. An underage-account report for this member is already under Trust & Safety review.",
        };
      }
    }

    const [reporterPrivacy, targetPrivacy] = await Promise.all([
      this.visibilityPolicy.getEffectivePrivacy(actorSession.userId, now),
      this.visibilityPolicy.getEffectivePrivacy(target.id, now),
    ]);

    const involvesMinor =
      reporterPrivacy.ageEvaluated?.ageBand === "minor_16_17" ||
      targetPrivacy.ageEvaluated?.ageBand === "minor_16_17";
    const isCritical = CRITICAL_REPORT_CATEGORIES.has(input.category);
    const isUnderageAccount = input.category === "underage_account";

    const severityClass = isCritical ? "critical" : "moderate";
    const priority = isCritical
      ? "critical"
      : isUnderageAccount
        ? "high"
        : involvesMinor
          ? "high"
          : "normal";
    const caseRef = `RPT-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
    const safeSummary = isUnderageAccount
      ? `Member report (underage_account) regarding ${input.targetType} @${target.username}: ${details.slice(0, 280)}`
      : `Member report (${input.category}) regarding ${input.targetType} @${target.username}: ${details.slice(0, 280)}`;

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [modCase] = await tx
        .insert(moderationCases)
        .values({
          caseRef,
          subjectUserId: target.id,
          source: "user_report",
          violationCategory: REPORT_CATEGORY_TO_CASE_VIOLATION[input.category],
          severityClass,
          priority,
          status: "open",
          summary: safeSummary,
          createdByUserId: null, // Reporter identity kept strictly in moderation_reports, not case metadata
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [report] = await tx
        .insert(moderationReports)
        .values({
          caseId: modCase!.id,
          reporterUserId: actorSession.userId,
          targetUserId: target.id,
          targetResourceType: input.targetType === "user" ? "account" : "profile",
          targetResourceId: target.id,
          category: input.category,
          severityHint: severityClass,
          safeSummary,
          status: "submitted",
          createdAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        category: "safety.user_report_submitted",
        actorUserId: actorSession.userId,
        targetUserId: target.id,
        outcome: "success",
        sourceContext: "user_report",
        meta: {
          caseId: modCase!.id,
          category: input.category,
          targetType: input.targetType,
          priority,
          // Never log DOB, suspected age, or raw reporter notes beyond bounded meta.
        },
      });

      return { caseId: modCase!.id, caseRef: modCase!.caseRef, reportId: report!.id };
    });

    return {
      reportId: created.reportId,
      caseRef: created.caseRef,
      status: "submitted",
      duplicate: false,
      message: "Thank you. Your safety report has been submitted for Trust & Safety review.",
    };
  }

  private async findRecentUnderageDuplicate(
    reporterUserId: string,
    targetUserId: string,
    now: Date,
  ): Promise<{ reportId: string; caseRef: string } | null> {
    const since = new Date(now.getTime() - UNDERAGE_REPORT_DEDUPE_WINDOW_MS);
    const rows = await this.dbHandle.db
      .select({
        reportId: moderationReports.id,
        caseRef: moderationCases.caseRef,
        caseStatus: moderationCases.status,
      })
      .from(moderationReports)
      .innerJoin(moderationCases, eq(moderationReports.caseId, moderationCases.id))
      .where(
        and(
          eq(moderationReports.reporterUserId, reporterUserId),
          eq(moderationReports.targetUserId, targetUserId),
          eq(moderationReports.category, "underage_account"),
          gte(moderationReports.createdAt, since),
          inArray(moderationCases.status, ["open", "triaging", "under_review", "escalated"]),
        ),
      )
      .limit(1);

    const hit = rows[0];
    return hit ? { reportId: hit.reportId, caseRef: hit.caseRef } : null;
  }
}
