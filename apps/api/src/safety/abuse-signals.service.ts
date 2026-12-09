import { HttpStatus } from "@nestjs/common";
import { accountAbuseSignals, users } from "@retro-social/db";
import {
  and,
  desc,
  eq,
  gt,
  recordAuditLog,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { PROPOSED_ENFORCEMENT_POLICY } from "./moderation-policy.js";

export type AbuseSignalType =
  | "repeated_evasion_indicator"
  | "suspicious_registration_pattern"
  | "rate_limit_abuse"
  | "shared_network_context"
  | "account_relationship_indicator"
  | "security_incident_escalation";

/** Explicitly forbidden invasive browser fingerprinting metadata keys. */
const FORBIDDEN_FINGERPRINT_KEYS = new Set([
  "canvasHash",
  "canvasFingerprint",
  "webglFingerprint",
  "webglHash",
  "audioFingerprint",
  "installedFonts",
  "fontList",
  "hardwareFingerprint",
  "browserFingerprint",
  "deviceFingerprint",
]);

function assertNoFingerprintingMeta(meta: Record<string, unknown>): void {
  for (const key of Object.keys(meta)) {
    if (FORBIDDEN_FINGERPRINT_KEYS.has(key) || /fingerprint/i.test(key)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVASIVE_FINGERPRINTING_FORBIDDEN",
        message: `Metadata key "${key}" violates platform privacy policy (invasive browser fingerprinting is forbidden).`,
      });
    }
  }
}

export interface SharedIpAssessment {
  sharedIpObserved: boolean;
  samePersonConcluded: false;
  autoBanPermitted: false;
  requiresHumanReview: true;
  guidance: string;
}

/**
 * Privacy-conscious Account Abuse & Evasion Foundation (Phase 1E).
 *
 * Security & privacy invariants:
 * - NEVER concludes two accounts belong to the same person based solely on a shared IP address.
 * - NEVER triggers permanent automated IP bans without human review & policy controls.
 * - Rejects invasive browser fingerprinting metadata keys at validation.
 * - Enforces bounded retention (`1..90` days; never permanent by default).
 */
export class AbuseSignalsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * Pure policy evaluator proving shared IP context alone NEVER concludes same-person identity
   * or authorizes automated IP bans (protects schools, households, CGNAT, shared Wi-Fi).
   */
  assessSharedIpIndicator(input: {
    accountCountOnIp: number;
    hasIndependentCorroboration: boolean;
  }): SharedIpAssessment {
    return {
      sharedIpObserved: input.accountCountOnIp > 1,
      samePersonConcluded: false,
      autoBanPermitted: false,
      requiresHumanReview: true,
      guidance: input.hasIndependentCorroboration
        ? "Shared network context may be attached to a human-reviewed case alongside independent policy evidence, but never justifies automatic identity linking or permanent IP bans."
        : "Shared IP address alone is insufficient to link accounts (households, campuses, mobile CGNAT). Human review and independent evidence are required.",
    };
  }

  async recordSignal(
    actorSession: ValidatedSessionContext,
    input: {
      userId: string;
      relatedUserId?: string | null;
      signalType: AbuseSignalType;
      confidenceBand: "low" | "medium" | "high";
      caseId?: string | null;
      signalMeta?: Record<string, unknown>;
      retentionDays?: number;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "incidents.manage" },
      ctx,
      now,
    );

    const meta = input.signalMeta ?? {};
    assertNoFingerprintingMeta(meta);

    const bounds = PROPOSED_ENFORCEMENT_POLICY.abuseSignalRetentionDays;
    const days = input.retentionDays ?? bounds.proposedDefault;
    if (!Number.isInteger(days) || days < bounds.min || days > bounds.max) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_SIGNAL_RETENTION",
        message: `Abuse signal retention must be bounded between ${bounds.min} and ${bounds.max} days.`,
      });
    }

    // Shared-network context is capped at low confidence and strictly prohibits automated action.
    const effectiveConfidence =
      input.signalType === "shared_network_context" ? "low" : input.confidenceBand;
    const retentionExpiresAt = new Date(now.getTime() + days * 86_400_000);

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [userRow] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);
      if (!userRow) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "USER_NOT_FOUND",
          message: "Target account not found.",
        });
      }

      const [created] = await tx
        .insert(accountAbuseSignals)
        .values({
          userId: input.userId,
          relatedUserId: input.relatedUserId ?? null,
          signalType: input.signalType,
          confidenceBand: effectiveConfidence,
          requiresHumanReview: true,
          autoActionProhibited: true,
          signalMeta: meta,
          retentionExpiresAt,
          caseId: input.caseId ?? null,
          recordedByUserId: actorSession.userId,
          createdAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        category: "safety.abuse_signal.recorded",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: input.userId,
        requestId: ctx.requestId,
        sourceContext: "api:abuse-signal-record",
        meta: {
          signalId: created!.id,
          signalType: input.signalType,
          confidenceBand: effectiveConfidence,
          retentionDays: days,
        },
      });

      return {
        id: created!.id,
        userId: created!.userId,
        relatedUserId: created!.relatedUserId,
        signalType: created!.signalType,
        confidenceBand: created!.confidenceBand,
        requiresHumanReview: created!.requiresHumanReview,
        autoActionProhibited: created!.autoActionProhibited,
        retentionExpiresAt: created!.retentionExpiresAt.toISOString(),
        createdAt: created!.createdAt.toISOString(),
      };
    });
  }

  async listSignals(
    actorSession: ValidatedSessionContext,
    filters: {
      userId?: string;
      signalType?: AbuseSignalType;
      limit: number;
      offset: number;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "incidents.manage" },
      ctx,
      now,
    );

    const conditions = [gt(accountAbuseSignals.retentionExpiresAt, now)];
    if (filters.userId) conditions.push(eq(accountAbuseSignals.userId, filters.userId));
    if (filters.signalType) conditions.push(eq(accountAbuseSignals.signalType, filters.signalType));

    const rows = await this.dbHandle.db
      .select()
      .from(accountAbuseSignals)
      .where(and(...conditions))
      .orderBy(desc(accountAbuseSignals.createdAt))
      .limit(Math.min(100, Math.max(1, filters.limit)))
      .offset(Math.max(0, filters.offset));

    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      relatedUserId: r.relatedUserId,
      signalType: r.signalType,
      confidenceBand: r.confidenceBand,
      requiresHumanReview: r.requiresHumanReview,
      autoActionProhibited: r.autoActionProhibited,
      signalMeta: r.signalMeta,
      caseId: r.caseId,
      retentionExpiresAt: r.retentionExpiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
