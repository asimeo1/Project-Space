import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { accountEnforcements, mfaChallenges, sessions, userEmails, users } from "@retro-social/db";
import {
  and,
  buildEnforcementNoticeEmailContent,
  desc,
  enqueueOutboxEvent,
  eq,
  isNull,
  lte,
  recordAuditLog,
  sealAuthOutboxEmailPayload,
  sql,
  withTransaction,
  type Database,
  type DbHandle,
  type PermissionKey,
  type Tx,
} from "@retro-social/db/client";
import type { AccountStatus } from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import {
  defaultCapabilitiesForEnforcement,
  deriveEffectiveRestrictionsFromActiveRows,
  PROPOSED_ENFORCEMENT_POLICY,
  VIOLATION_POLICY_MAP,
  type ActiveEnforcementSummary,
  type CapabilityRestrictionFlags,
  type EffectiveAccountRestrictions,
  type EnforcementCapability,
  type EnforcementType,
  type ViolationCategory,
} from "./moderation-policy.js";

export interface ApplyEnforcementInput {
  targetUserId: string;
  caseId?: string | null;
  enforcementType: EnforcementType;
  violationCategory: ViolationCategory;
  policyReason: string;
  safeEvidenceSummary?: string | null;
  durationMinutes?: number | null;
  capabilityRestrictions?: CapabilityRestrictionFlags;
  appealEligible?: boolean;
  dedupeKey?: string | null;
}

export interface EnforcementRecordView {
  id: string;
  userId: string;
  caseId: string | null;
  enforcementType: EnforcementType;
  status: "active" | "expired" | "reversed";
  violationCategory: string;
  severityClass: string;
  policyReason: string;
  safeEvidenceSummary: string | null;
  decisionRef: string;
  capabilityRestrictions: CapabilityRestrictionFlags;
  appealEligible: boolean;
  issuedByUserId: string;
  startsAt: string;
  endsAt: string | null;
  reversedAt: string | null;
  reversedByUserId: string | null;
  reversalReason: string | null;
  expiredAt: string | null;
  createdAt: string;
}

function generateDecisionRef(): string {
  const year = new Date().getUTCFullYear();
  const suffix = randomBytes(4).toString("hex").toUpperCase();
  return `ENF-${year}-${suffix}`;
}

function requiredPermissionForEnforcement(type: EnforcementType): {
  permission: PermissionKey;
  requireStepUp: boolean;
} {
  switch (type) {
    case "warning":
      return { permission: "punishments.create.warning", requireStepUp: false };
    case "temporary_mute":
    case "extended_mute":
      return { permission: "punishments.create.mute", requireStepUp: false };
    case "emergency_restriction":
      return { permission: "punishments.create.emergency", requireStepUp: true };
    case "temporary_suspension":
    case "indefinite_suspension":
      return { permission: "punishments.create.suspend", requireStepUp: true };
    case "account_termination":
      return { permission: "punishments.create.terminate", requireStepUp: true };
  }
}

function formatDurationLabel(type: EnforcementType, endsAt: Date | null, startsAt: Date): string {
  if (type === "warning") return "Recorded warning (no access duration)";
  if (type === "indefinite_suspension")
    return "Indefinite (until staff review or successful appeal)";
  if (type === "account_termination") return "Permanent account termination";
  if (!endsAt) return "Until further review";
  const mins = Math.max(1, Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000));
  if (mins >= 1440) {
    const days = (mins / 1440).toFixed(mins % 1440 === 0 ? 0 : 1);
    return `${days} day(s) (until ${endsAt.toISOString()})`;
  }
  if (mins >= 60) {
    const hrs = (mins / 60).toFixed(mins % 60 === 0 ? 0 : 1);
    return `${hrs} hour(s) (until ${endsAt.toISOString()})`;
  }
  return `${mins} minute(s) (until ${endsAt.toISOString()})`;
}

function mapRowToView(row: typeof accountEnforcements.$inferSelect): EnforcementRecordView {
  return {
    id: row.id,
    userId: row.userId,
    caseId: row.caseId ?? null,
    enforcementType: row.enforcementType as EnforcementType,
    status: row.status as "active" | "expired" | "reversed",
    violationCategory: row.violationCategory,
    severityClass: row.severityClass,
    policyReason: row.policyReason,
    safeEvidenceSummary: row.safeEvidenceSummary ?? null,
    decisionRef: row.decisionRef,
    capabilityRestrictions: (row.capabilityRestrictions ?? {}) as CapabilityRestrictionFlags,
    appealEligible: row.appealEligible,
    issuedByUserId: row.issuedByUserId,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    reversedAt: row.reversedAt ? row.reversedAt.toISOString() : null,
    reversedByUserId: row.reversedByUserId ?? null,
    reversalReason: row.reversalReason ?? null,
    expiredAt: row.expiredAt ? row.expiredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Centralised Account Enforcement Service (Phase 1E).
 *
 * Security invariants:
 * - Multiple concurrent punishments supported independently; NEVER collapsed to a single mutable flag.
 * - Transactional row-locked reconciliation of `users.account_status` from ALL active punishments.
 * - Ordinary profanity (`ordinary_profanity_exempt`) is rejected for punishment creation.
 * - Automatic expiration of temporary punishments recomputes effective status without clearing other active punishments.
 * - Immediate session & MFA challenge revocation when suspension/termination/login-blocking restriction takes effect.
 * - Safe encrypted email notifications queued via `outbox_events` (local Mailpit only; zero reporter/evidence leakage).
 */
export class AccountEnforcementService {
  private userEnforcedHook:
    ((event: { userId: string; reason: string }) => Promise<void> | void) | null = null;

  setUserEnforcedHook(
    hook: (event: { userId: string; reason: string }) => Promise<void> | void,
  ): void {
    this.userEnforcedHook = hook;
  }
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * Reconciles elapsed temporary enforcements for a user and computes authoritative effective restrictions
   * inside an active transaction (caller should lock `users` row before mutating).
   */
  async reconcileEffectiveRestrictionsInTx(
    tx: Tx,
    userId: string,
    now: Date = new Date(),
  ): Promise<{
    restrictions: EffectiveAccountRestrictions;
    expiredCount: number;
    statusChanged: boolean;
  }> {
    const [userRow] = await tx
      .select({ id: users.id, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");

    if (!userRow) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "USER_NOT_FOUND",
        message: "Target account not found.",
      });
    }

    // 1. Expire elapsed temporary punishments atomically.
    const expiredRows = await tx
      .update(accountEnforcements)
      .set({
        status: "expired",
        expiredAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(accountEnforcements.userId, userId),
          eq(accountEnforcements.status, "active"),
          lte(accountEnforcements.endsAt, now),
        ),
      )
      .returning({ id: accountEnforcements.id });

    // 2. Load ALL remaining active punishments.
    const activeRows = await tx
      .select()
      .from(accountEnforcements)
      .where(and(eq(accountEnforcements.userId, userId), eq(accountEnforcements.status, "active")))
      .orderBy(desc(accountEnforcements.createdAt));

    const summaries: ActiveEnforcementSummary[] = activeRows.map((row) => ({
      id: row.id,
      enforcementType: row.enforcementType as EnforcementType,
      violationCategory: row.violationCategory,
      severityClass: row.severityClass,
      policyReason: row.policyReason,
      decisionRef: row.decisionRef,
      appealEligible: row.appealEligible,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt ? row.endsAt.toISOString() : null,
      capabilityRestrictions: (row.capabilityRestrictions ?? {}) as CapabilityRestrictionFlags,
    }));

    const currentStatus = userRow.accountStatus as AccountStatus;
    // Preserve manually suspended/terminated fixture states when zero enforcement rows exist at all
    // (backwards-compatible with Phase 1C/1D direct-status fixtures), while ALWAYS deriving
    // authoritatively whenever ANY enforcement record (active, expired, or reversed) exists!
    let baseStatusForDerivation: AccountStatus = currentStatus;
    if (
      activeRows.length === 0 &&
      (currentStatus === "suspended" ||
        currentStatus === "terminated" ||
        currentStatus === "restricted")
    ) {
      const anyHistorical = await tx
        .select({ id: accountEnforcements.id })
        .from(accountEnforcements)
        .where(eq(accountEnforcements.userId, userId))
        .limit(1);
      if (anyHistorical.length === 0) {
        // Legacy fixture without enforcement rows — keep status intact.
        return {
          restrictions: {
            derivedAccountStatus: currentStatus,
            highestPrecedenceType: null,
            activeEnforcements: [],
            canAccessStandardPlatform: currentStatus === "restricted",
            canSendMessages: false,
            canPublishPostsAndComments: false,
            canPublishBlogsAndForums: false,
            canParticipateInGroups: false,
            canEditProfile: false,
            canConnectRealtime: false,
            canSubmitAppeal: false,
            blockedCapabilities:
              currentStatus === "restricted"
                ? [
                    "messaging",
                    "posts_and_comments",
                    "blogs_and_forums",
                    "groups",
                    "profile_editing",
                  ]
                : [
                    "standard_platform_access",
                    "messaging",
                    "posts_and_comments",
                    "blogs_and_forums",
                    "groups",
                    "profile_editing",
                    "realtime_connections",
                  ],
          },
          expiredCount: expiredRows.length,
          statusChanged: false,
        };
      }
      baseStatusForDerivation = "active";
    }

    const restrictions = deriveEffectiveRestrictionsFromActiveRows(
      baseStatusForDerivation,
      summaries,
    );

    const statusChanged = restrictions.derivedAccountStatus !== currentStatus;
    if (statusChanged) {
      await tx
        .update(users)
        .set({
          accountStatus: restrictions.derivedAccountStatus,
          updatedAt: now,
        })
        .where(eq(users.id, userId));
    }

    return {
      restrictions,
      expiredCount: expiredRows.length,
      statusChanged,
    };
  }

  /**
   * Read + auto-reconcile effective restrictions for an account (safe to invoke from auth, session
   * validation, and future social/realtime capability guards).
   */
  async getEffectiveRestrictions(
    userId: string,
    now: Date = new Date(),
  ): Promise<EffectiveAccountRestrictions> {
    const result = await withTransaction(this.dbHandle.db, (tx) =>
      this.reconcileEffectiveRestrictionsInTx(tx, userId, now),
    );
    return result.restrictions;
  }

  /**
   * Centralised capability enforcement hook for future messaging, posts/comments, blogs/forums,
   * groups, profile editing, and realtime connections (Phase 2+).
   */
  async assertCapabilityAllowed(
    userId: string,
    capability: EnforcementCapability,
    now: Date = new Date(),
  ): Promise<EffectiveAccountRestrictions> {
    const restrictions = await this.getEffectiveRestrictions(userId, now);
    if (restrictions.blockedCapabilities.includes(capability)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "ACCOUNT_ENFORCEMENT_RESTRICTED",
        message: `Action "${capability}" is currently restricted by an active account enforcement.`,
      });
    }
    return restrictions;
  }

  /**
   * Transactionally applies an enforcement action, reconciles effective restrictions,
   * immediately revokes sessions where required, queues a safe encrypted notice, and records audit logs.
   */
  async applyEnforcement(
    actorSession: ValidatedSessionContext,
    input: ApplyEnforcementInput,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{
    enforcement: EnforcementRecordView;
    effectiveRestrictions: EffectiveAccountRestrictions;
    sessionsRevoked: number;
    idempotentReplay: boolean;
  }> {
    const reqPerm = requiredPermissionForEnforcement(input.enforcementType);
    await this.rbacService.assertAuthorized(actorSession, reqPerm, ctx, now);

    if (actorSession.userId === input.targetUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_ENFORCEMENT_FORBIDDEN",
        message: "Staff members cannot issue enforcement actions against their own account.",
      });
    }

    const policyDef = VIOLATION_POLICY_MAP.get(input.violationCategory);
    if (!policyDef) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "UNKNOWN_VIOLATION_CATEGORY",
        message: "Unknown moderation policy violation category.",
      });
    }
    if (!policyDef.punishmentAllowed || policyDef.severityClass === "non_actionable") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "NON_ACTIONABLE_POLICY_EXEMPTION",
        message:
          "Ordinary profanity alone is exempt under platform moderation policy and cannot trigger an account punishment.",
      });
    }

    const cleanReason = input.policyReason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 2000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_POLICY_REASON",
        message: "A documented policy reason (5-2000 characters) is required.",
      });
    }

    // Validate duration bounds per enforcement type.
    const isTemporary =
      input.enforcementType === "temporary_mute" ||
      input.enforcementType === "extended_mute" ||
      input.enforcementType === "temporary_suspension";
    const isPermanent =
      input.enforcementType === "warning" ||
      input.enforcementType === "indefinite_suspension" ||
      input.enforcementType === "account_termination";

    let endsAt: Date | null = null;
    if (
      isTemporary ||
      (input.enforcementType === "emergency_restriction" && input.durationMinutes)
    ) {
      const bounds =
        PROPOSED_ENFORCEMENT_POLICY.durationMinutesBounds[
          input.enforcementType as keyof typeof PROPOSED_ENFORCEMENT_POLICY.durationMinutesBounds
        ];
      const mins = input.durationMinutes ?? bounds.proposedDefault;
      if (!Number.isInteger(mins) || mins < bounds.min || mins > bounds.max) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_ENFORCEMENT_DURATION",
          message: `Duration for ${input.enforcementType} must be between ${bounds.min} and ${bounds.max} minutes.`,
        });
      }
      endsAt = new Date(now.getTime() + mins * 60_000);
    } else if (isPermanent && input.durationMinutes) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "DURATION_NOT_APPLICABLE",
        message: `Enforcement type "${input.enforcementType}" does not accept a finite duration.`,
      });
    }

    const capabilities = defaultCapabilitiesForEnforcement(
      input.enforcementType,
      input.capabilityRestrictions,
    );
    const appealEligible = input.appealEligible ?? true;

    return withTransaction(this.dbHandle.db, async (tx) => {
      // Lock subject user row to serialize concurrent moderation decisions cleanly!
      const [targetUser] = await tx
        .select({
          id: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, input.targetUserId))
        .for("update");

      if (!targetUser || targetUser.deletedAt !== null || targetUser.accountStatus === "deleted") {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_USER_NOT_FOUND",
          message: "Target account does not exist or has been deleted.",
        });
      }

      // Enforce staff hierarchy: a lower- or equal-ranked staff member cannot punish a higher/equal staff member.
      const actorAuth = await this.rbacService.getLiveAuthorizationSnapshot(
        tx,
        actorSession.userId,
      );
      const targetAuth = await this.rbacService.getLiveAuthorizationSnapshot(
        tx,
        input.targetUserId,
      );
      if (targetAuth.isStaff && targetAuth.highestRank >= actorAuth.highestRank) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "STAFF_HIERARCHY_VIOLATION",
          message:
            "Cannot issue an enforcement action against a staff account of equal or higher authority.",
        });
      }

      // Idempotent apply check via `(case_id, enforcement_type, dedupe_key)`.
      if (input.caseId && input.dedupeKey) {
        const [existing] = await tx
          .select()
          .from(accountEnforcements)
          .where(
            and(
              eq(accountEnforcements.caseId, input.caseId),
              eq(accountEnforcements.enforcementType, input.enforcementType),
              eq(accountEnforcements.dedupeKey, input.dedupeKey),
            ),
          )
          .limit(1);
        if (existing) {
          const reconciled = await this.reconcileEffectiveRestrictionsInTx(
            tx,
            input.targetUserId,
            now,
          );
          return {
            enforcement: mapRowToView(existing),
            effectiveRestrictions: reconciled.restrictions,
            sessionsRevoked: 0,
            idempotentReplay: true,
          };
        }
      }

      const decisionRef = generateDecisionRef();
      const [created] = await tx
        .insert(accountEnforcements)
        .values({
          userId: input.targetUserId,
          caseId: input.caseId ?? null,
          enforcementType: input.enforcementType,
          status: "active",
          violationCategory: input.violationCategory,
          severityClass: policyDef.severityClass,
          policyReason: cleanReason,
          safeEvidenceSummary: input.safeEvidenceSummary?.trim() || null,
          decisionRef,
          capabilityRestrictions: capabilities,
          appealEligible,
          dedupeKey: input.dedupeKey ?? null,
          issuedByUserId: actorSession.userId,
          startsAt: now,
          endsAt,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const reconciled = await this.reconcileEffectiveRestrictionsInTx(tx, input.targetUserId, now);

      // Immediately revoke active standard/staff sessions & open MFA challenges if standard access is blocked!
      let sessionsRevoked = 0;
      if (!reconciled.restrictions.canAccessStandardPlatform) {
        const revoked = await tx
          .update(sessions)
          .set({
            revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
            revokedReason:
              input.enforcementType === "account_termination"
                ? "account_terminated"
                : "account_suspended",
          })
          .where(
            and(
              eq(sessions.userId, input.targetUserId),
              eq(sessions.sessionScope, "standard"),
              isNull(sessions.revokedAt),
            ),
          )
          .returning({ id: sessions.id });
        sessionsRevoked = revoked.length;

        await tx
          .update(mfaChallenges)
          .set({ revokedAt: sql`GREATEST(now(), ${mfaChallenges.createdAt})` })
          .where(
            and(
              eq(mfaChallenges.userId, input.targetUserId),
              isNull(mfaChallenges.consumedAt),
              isNull(mfaChallenges.revokedAt),
            ),
          );
      }

      // Queue safe encrypted enforcement notice email via sealed outbox.
      await this.enqueueEnforcementNoticeInTx(tx, {
        userId: input.targetUserId,
        idempotencyKey: `enforcement-applied:${created!.id}`,
        action: "applied",
        enforcementType: input.enforcementType,
        policyReason: cleanReason,
        effectiveDurationLabel: formatDurationLabel(input.enforcementType, endsAt, now),
        appealEligible,
        safeEvidenceSummary: created!.safeEvidenceSummary ?? null,
        decisionRef,
      });

      await recordAuditLog(tx, {
        category: "enforcement.applied",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: input.targetUserId,
        requestId: ctx.requestId,
        sourceContext: "api:enforcement-apply",
        meta: {
          enforcementId: created!.id,
          decisionRef,
          enforcementType: input.enforcementType,
          violationCategory: input.violationCategory,
          severityClass: policyDef.severityClass,
          derivedStatus: reconciled.restrictions.derivedAccountStatus,
          sessionsRevoked,
        },
      });

      return {
        enforcement: mapRowToView(created!),
        effectiveRestrictions: reconciled.restrictions,
        sessionsRevoked,
        idempotentReplay: false,
      };
    }).then(async (result) => {
      if (
        this.userEnforcedHook &&
        (result.sessionsRevoked > 0 ||
          result.effectiveRestrictions.blockedCapabilities.includes("realtime_connections") ||
          result.effectiveRestrictions.blockedCapabilities.includes("messaging"))
      ) {
        await Promise.resolve(
          this.userEnforcedHook({
            userId: input.targetUserId,
            reason: input.enforcementType,
          }),
        ).catch(() => {});
      }
      return result;
    });
  }

  /**
   * Independently reverses ONE specific enforcement record and recomputes effective account status
   * from all remaining active enforcement actions.
   */
  async reverseEnforcement(
    actorSession: ValidatedSessionContext,
    input: { enforcementId: string; reversalReason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{
    enforcement: EnforcementRecordView;
    effectiveRestrictions: EffectiveAccountRestrictions;
  }> {
    const cleanReason = input.reversalReason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 1000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REVERSAL_REASON",
        message: "A documented reversal reason (5-1000 characters) is required.",
      });
    }

    // Look up enforcement type to determine whether `punishments.restore_account` or `punishments.reverse` is needed.
    const [precheck] = await this.dbHandle.db
      .select({
        id: accountEnforcements.id,
        userId: accountEnforcements.userId,
        enforcementType: accountEnforcements.enforcementType,
      })
      .from(accountEnforcements)
      .where(eq(accountEnforcements.id, input.enforcementId))
      .limit(1);

    if (!precheck) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ENFORCEMENT_NOT_FOUND",
        message: "Enforcement record not found.",
      });
    }

    if (precheck.userId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_REVERSAL_FORBIDDEN",
        message: "Staff members cannot reverse enforcement actions on their own account.",
      });
    }

    const permission: PermissionKey =
      precheck.enforcementType === "account_termination"
        ? "punishments.restore_account"
        : "punishments.reverse";

    await this.rbacService.assertAuthorized(
      actorSession,
      { permission, requireStepUp: true },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) =>
      this.reverseEnforcementInTx(tx, {
        enforcementId: input.enforcementId,
        actorUserId: actorSession.userId,
        reversalReason: cleanReason,
        requestId: ctx.requestId,
        sourceContext: "api:enforcement-reverse",
        now,
      }),
    );
  }

  /**
   * Internal transactional helper shared by direct reversal and appeal acceptance so reversing
   * ONE enforcement ALWAYS recomputes effective status from all remaining active punishments.
   */
  async reverseEnforcementInTx(
    tx: Tx,
    input: {
      enforcementId: string;
      actorUserId: string;
      reversalReason: string;
      requestId: string;
      sourceContext: string;
      skipEmailNotice?: boolean;
      now: Date;
    },
  ): Promise<{
    enforcement: EnforcementRecordView;
    effectiveRestrictions: EffectiveAccountRestrictions;
  }> {
    const [existing] = await tx
      .select()
      .from(accountEnforcements)
      .where(eq(accountEnforcements.id, input.enforcementId))
      .for("update");

    if (!existing) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ENFORCEMENT_NOT_FOUND",
        message: "Enforcement record not found.",
      });
    }

    // Lock user row cleanly.
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, existing.userId))
      .for("update");

    if (existing.status !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "ENFORCEMENT_NOT_ACTIVE",
        message: `Enforcement is already ${existing.status} and cannot be reversed.`,
      });
    }

    const [updated] = await tx
      .update(accountEnforcements)
      .set({
        status: "reversed",
        reversedAt: input.now,
        reversedByUserId: input.actorUserId,
        reversalReason: input.reversalReason,
        updatedAt: input.now,
      })
      .where(eq(accountEnforcements.id, existing.id))
      .returning();

    const reconciled = await this.reconcileEffectiveRestrictionsInTx(
      tx,
      existing.userId,
      input.now,
    );

    if (!input.skipEmailNotice) {
      await this.enqueueEnforcementNoticeInTx(tx, {
        userId: existing.userId,
        idempotencyKey: `enforcement-reversed:${existing.id}`,
        action: "reversed",
        enforcementType: existing.enforcementType,
        policyReason: input.reversalReason,
        effectiveDurationLabel: "Reversed",
        appealEligible: false,
        safeEvidenceSummary: null,
        decisionRef: existing.decisionRef,
      });
    }

    await recordAuditLog(tx, {
      category: "enforcement.reversed",
      outcome: "success",
      actorUserId: input.actorUserId,
      targetUserId: existing.userId,
      requestId: input.requestId,
      sourceContext: input.sourceContext,
      meta: {
        enforcementId: existing.id,
        decisionRef: existing.decisionRef,
        enforcementType: existing.enforcementType,
        remainingActiveCount: reconciled.restrictions.activeEnforcements.length,
        derivedStatus: reconciled.restrictions.derivedAccountStatus,
      },
    });

    return {
      enforcement: mapRowToView(updated!),
      effectiveRestrictions: reconciled.restrictions,
    };
  }

  async listEnforcements(
    filters: {
      userId?: string;
      caseId?: string;
      status?: "active" | "expired" | "reversed";
      limit: number;
      offset: number;
    },
    db: Database = this.dbHandle.db,
  ): Promise<EnforcementRecordView[]> {
    const conditions = [];
    if (filters.userId) conditions.push(eq(accountEnforcements.userId, filters.userId));
    if (filters.caseId) conditions.push(eq(accountEnforcements.caseId, filters.caseId));
    if (filters.status) conditions.push(eq(accountEnforcements.status, filters.status));

    const rows = await db
      .select()
      .from(accountEnforcements)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(accountEnforcements.createdAt))
      .limit(Math.min(100, Math.max(1, filters.limit)))
      .offset(Math.max(0, filters.offset));

    return rows.map(mapRowToView);
  }

  private async enqueueEnforcementNoticeInTx(
    tx: Tx,
    input: {
      userId: string;
      idempotencyKey: string;
      action: "applied" | "reversed";
      enforcementType: string;
      policyReason: string;
      effectiveDurationLabel: string;
      appealEligible: boolean;
      safeEvidenceSummary: string | null;
      decisionRef: string;
    },
  ): Promise<void> {
    const [primaryEmail] = await tx
      .select({ email: userEmails.email })
      .from(userEmails)
      .where(and(eq(userEmails.userId, input.userId), eq(userEmails.isPrimary, true)))
      .limit(1);

    if (!primaryEmail) return;

    await enqueueOutboxEvent(tx, {
      eventType: "auth.email.enforcement_notice",
      idempotencyKey: input.idempotencyKey,
      payload: sealAuthOutboxEmailPayload({
        eventType: "auth.email.enforcement_notice",
        idempotencyKey: input.idempotencyKey,
        sessionSecret: this.config.sessionSecret,
        outboxKeyRing: this.config.auth.outboxEncryption,
        content: buildEnforcementNoticeEmailContent({
          recipientEmail: primaryEmail.email,
          action: input.action,
          enforcementType: input.enforcementType,
          policyReason: input.policyReason,
          effectiveDurationLabel: input.effectiveDurationLabel,
          appealEligible: input.appealEligible,
          safeEvidenceSummary: input.safeEvidenceSummary,
          decisionRef: input.decisionRef,
          publicOrigin: this.config.public.publicOrigin,
        }),
      }),
    });
  }
}
