import { HttpStatus } from "@nestjs/common";
import type Redis from "ioredis";
import type { ServerConfig } from "@retro-social/config";
import {
  accountAppeals,
  accountEnforcements,
  accountTokens,
  auditLogs,
  evidenceAccessHistory,
  investigationAccessGrants,
  membershipEntitlementGrants,
  mfaChallenges,
  mfaFactors,
  mfaRecoveryCodes,
  moderationCases,
  outboxEvents,
  roleAssignmentHistory,
  roles,
  securityEvents,
  sessions,
  userAgeState,
  userEmails,
  userProgressionState,
  userRoles,
  users,
} from "@retro-social/db";
import {
  and,
  buildPasswordRecoveryEmailContent,
  count,
  desc,
  enqueueOutboxEvent,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  recordAuditLog,
  recordSecurityEvent,
  sealAuthOutboxEmailPayload,
  sql,
  STAFF_ROLE_KEYS,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { MfaEncryptionKeyProvider } from "../auth/mfa-key-provider.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { TokenService } from "../auth/token.service.js";
import { revokeStaffAccessArtifactsInTx } from "./phase11/staff-invites.service.js";
import {
  RbacService,
  type LiveAuthorizationSnapshot,
  type RbacRequestContext,
} from "../rbac/rbac.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";

function clampLimit(raw: number | undefined, defaultLimit = 25, maxLimit = 100): number {
  if (!raw || !Number.isFinite(raw)) return defaultLimit;
  return Math.max(1, Math.min(maxLimit, Math.floor(raw)));
}

function clampOffset(raw: number | undefined): number {
  if (!raw || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

function parseIsoDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface PermissionScopedMetric<T> {
  authorized: boolean;
  value: T | null;
}

/**
 * Phase 1F Administration Foundation Service.
 *
 * Security & honesty invariants:
 * - Every metric and query strictly respects live server-side staff permissions.
 * - ZERO fabricated metrics, growth charts, revenue, subscriptions, or user activity.
 * - Explicitly distinguishes unauthorized (`authorized: false`), unimplemented (`unavailableInPhase1F`),
 *   and real zero counts (`0`).
 * - NEVER returns password hashes, session token hashes, MFA secrets, recovery-code hashes,
 *   or unrestricted private user data.
 * - Sensitive account PII/age inspection requires `users.lookup.pii` + recent step-up MFA +
 *   target-bound investigation grant + immutable audit trail.
 */
export class AdminPortalService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly redis: Redis,
    private readonly config: ServerConfig,
    private readonly mfaKeyProvider: MfaEncryptionKeyProvider,
    private readonly rbacService: RbacService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  async getOverview(
    snapshot: LiveAuthorizationSnapshot,
    now: Date = new Date(),
  ): Promise<{
    generatedAt: string;
    actorRoles: string[];
    metrics: {
      totalAccounts: PermissionScopedMetric<number>;
      accountStatusBreakdown: PermissionScopedMetric<Record<string, number>>;
      activeEnforcementsCount: PermissionScopedMetric<number>;
      openModerationCasesCount: PermissionScopedMetric<number>;
      pendingAppealsCount: PermissionScopedMetric<number>;
      staffAccountsCount: PermissionScopedMetric<number>;
      securityEventsLast24h: PermissionScopedMetric<Record<string, number>>;
    };
    systemHealth: PermissionScopedMetric<{
      database: { status: "ok" | "error"; latencyMs: number };
      redis: { status: "ok" | "error"; latencyMs: number };
      outbox: { pending: number; failed: number };
    }>;
    unavailableMetrics: {
      revenue: { status: string; reason: string };
      subscriptions: { status: string; reason: string };
      growthCharts: { status: string; reason: string };
      contentActivity: { status: string; reason: string };
    };
  }> {
    const canLookupUsers = snapshot.permissions.has("users.lookup.basic");
    const canViewModeration = snapshot.permissions.has("reports.queue");
    const canViewAudit = snapshot.permissions.has("audit.read");
    const canManageStaff =
      snapshot.permissions.has("staff.roles.assign") || snapshot.permissions.has("audit.read");

    let totalAccounts: PermissionScopedMetric<number> = { authorized: false, value: null };
    let accountStatusBreakdown: PermissionScopedMetric<Record<string, number>> = {
      authorized: false,
      value: null,
    };

    if (canLookupUsers) {
      const statusRows = await this.dbHandle.db
        .select({
          accountStatus: users.accountStatus,
          cnt: count(),
        })
        .from(users)
        .groupBy(users.accountStatus);

      const breakdown: Record<string, number> = {};
      let total = 0;
      for (const r of statusRows) {
        const n = Number(r.cnt);
        breakdown[r.accountStatus] = n;
        total += n;
      }
      totalAccounts = { authorized: true, value: total };
      accountStatusBreakdown = { authorized: true, value: breakdown };
    }

    let activeEnforcementsCount: PermissionScopedMetric<number> = {
      authorized: false,
      value: null,
    };
    let openModerationCasesCount: PermissionScopedMetric<number> = {
      authorized: false,
      value: null,
    };
    let pendingAppealsCount: PermissionScopedMetric<number> = {
      authorized: false,
      value: null,
    };

    if (canViewModeration) {
      const [enfRow] = await this.dbHandle.db
        .select({ cnt: count() })
        .from(accountEnforcements)
        .where(
          and(
            eq(accountEnforcements.status, "active"),
            or(isNull(accountEnforcements.endsAt), gt(accountEnforcements.endsAt, now)),
          ),
        );
      const [caseRow] = await this.dbHandle.db
        .select({ cnt: count() })
        .from(moderationCases)
        .where(inArray(moderationCases.status, ["open", "triaging", "under_review", "escalated"]));
      const [appealRow] = await this.dbHandle.db
        .select({ cnt: count() })
        .from(accountAppeals)
        .where(inArray(accountAppeals.status, ["submitted", "under_review"]));

      activeEnforcementsCount = { authorized: true, value: Number(enfRow?.cnt ?? 0) };
      openModerationCasesCount = { authorized: true, value: Number(caseRow?.cnt ?? 0) };
      pendingAppealsCount = { authorized: true, value: Number(appealRow?.cnt ?? 0) };
    }

    let staffAccountsCount: PermissionScopedMetric<number> = { authorized: false, value: null };
    if (canManageStaff) {
      const [staffRow] = await this.dbHandle.db
        .select({
          cnt: sql<number>`COUNT(DISTINCT ${userRoles.userId})`,
        })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(and(isNull(userRoles.revokedAt), inArray(roles.key, [...STAFF_ROLE_KEYS])));

      staffAccountsCount = { authorized: true, value: Number(staffRow?.cnt ?? 0) };
    }

    let securityEventsLast24h: PermissionScopedMetric<Record<string, number>> = {
      authorized: false,
      value: null,
    };
    let systemHealth: PermissionScopedMetric<{
      database: { status: "ok" | "error"; latencyMs: number };
      redis: { status: "ok" | "error"; latencyMs: number };
      outbox: { pending: number; failed: number };
    }> = { authorized: false, value: null };

    if (canViewAudit) {
      const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const evRows = await this.dbHandle.db
        .select({
          outcome: securityEvents.outcome,
          cnt: count(),
        })
        .from(securityEvents)
        .where(gte(securityEvents.createdAt, cutoff))
        .groupBy(securityEvents.outcome);

      const outcomes: Record<string, number> = {};
      for (const r of evRows) {
        outcomes[r.outcome] = Number(r.cnt);
      }
      securityEventsLast24h = { authorized: true, value: outcomes };

      const health = await this.getSystemHealth(now);
      systemHealth = {
        authorized: true,
        value: {
          database: {
            status: health.database.status,
            latencyMs: health.database.latencyMs,
          },
          redis: {
            status: health.redis.status,
            latencyMs: health.redis.latencyMs,
          },
          outbox: {
            pending: health.outbox.pending,
            failed: health.outbox.failed,
          },
        },
      };
    }

    return {
      generatedAt: now.toISOString(),
      actorRoles: snapshot.roleKeys,
      metrics: {
        totalAccounts,
        accountStatusBreakdown,
        activeEnforcementsCount,
        openModerationCasesCount,
        pendingAppealsCount,
        staffAccountsCount,
        securityEventsLast24h,
      },
      systemHealth,
      unavailableMetrics: {
        revenue: {
          status: "see_finance_or_analytics",
          reason:
            "Use /admin/finance (billing.read/finance.*) or /admin/analytics (analytics.aggregated) for permission-scoped financial aggregates. Live payment activation remains fail-closed.",
        },
        subscriptions: {
          status: "see_finance_or_accounts",
          reason:
            "Entitlement/subscription counts are available on account dossiers and Finance overview for authorized roles. Not duplicated here to avoid fabricated zeros.",
        },
        growthCharts: {
          status: "see_analytics_department",
          reason:
            "Time-series and retention cohorts live under /admin/analytics with explicit UTC definitions and small-cohort suppression.",
        },
        contentActivity: {
          status: "see_domain_admins",
          reason:
            "Content/moderation/incident activity is available via Moderation, Blogs, Forums, Messaging, and Critical Incidents departments.",
        },
      },
    };
  }

  /**
   * Bounded, paginated account search returning ONLY non-sensitive account summary fields.
   * NEVER exposes password hashes, token hashes, MFA secrets, recovery codes, DOB, or raw email.
   */
  async searchAccounts(filters: { q?: string; status?: string; limit?: number; offset?: number }) {
    const limit = clampLimit(filters.limit, 25, 50);
    const offset = clampOffset(filters.offset);
    const conditions = [];

    if (filters.status) {
      conditions.push(eq(users.accountStatus, filters.status));
    }

    const q = filters.q?.trim();
    if (q && q.length > 0) {
      const pattern = `%${q.slice(0, 64).replace(/[%_\\]/g, "\\$&")}%`;
      conditions.push(
        or(
          ilike(users.username, pattern),
          sql`${users.publicAccountId}::text ILIKE ${pattern}`,
          ilike(users.displayName, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(users)
      .where(whereClause);

    const rows = await this.dbHandle.db
      .select({
        id: users.id,
        publicAccountId: users.publicAccountId,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
        emailVerifiedAt: users.emailVerifiedAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset);

    const userIds = rows.map((r) => r.id);
    const staffSet = new Set<string>();
    const activeEnfCounts = new Map<string, number>();

    if (userIds.length > 0) {
      const staffRows = await this.dbHandle.db
        .select({ userId: userRoles.userId })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(
          and(
            inArray(userRoles.userId, userIds),
            isNull(userRoles.revokedAt),
            inArray(roles.key, [...STAFF_ROLE_KEYS]),
          ),
        );
      for (const s of staffRows) staffSet.add(s.userId);

      const enfRows = await this.dbHandle.db
        .select({
          userId: accountEnforcements.userId,
          cnt: count(),
        })
        .from(accountEnforcements)
        .where(
          and(
            inArray(accountEnforcements.userId, userIds),
            eq(accountEnforcements.status, "active"),
          ),
        )
        .groupBy(accountEnforcements.userId);
      for (const e of enfRows) activeEnfCounts.set(e.userId, Number(e.cnt));
    }

    return {
      total: Number(totalRow?.cnt ?? 0),
      limit,
      offset,
      items: rows.map((r) => ({
        id: r.id,
        publicAccountId: r.publicAccountId,
        username: r.username,
        displayName: r.displayName,
        accountStatus: r.accountStatus,
        emailVerified: r.emailVerifiedAt !== null,
        emailVerifiedAt: r.emailVerifiedAt ? r.emailVerifiedAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
        isStaffAccount: staffSet.has(r.id),
        activeEnforcementsCount: activeEnfCounts.get(r.id) ?? 0,
      })),
    };
  }

  /**
   * Safe account detail view (`users.lookup.basic`).
   * Exposes public identifiers, status, verification state, non-PII age eligibility summary,
   * live effective restrictions, enforcement history, and moderation case references.
   * NEVER exposes raw email, DOB, password hashes, session token hashes, MFA secrets, or recovery codes.
   */
  async getAccountDetail(
    actorSnapshot: LiveAuthorizationSnapshot,
    targetUserId: string,
    now: Date = new Date(),
  ) {
    const [user] = await this.dbHandle.db
      .select({
        id: users.id,
        publicAccountId: users.publicAccountId,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
        emailVerifiedAt: users.emailVerifiedAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!user) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ACCOUNT_NOT_FOUND",
        message: "Account not found.",
      });
    }

    const [ageRow] = await this.dbHandle.db
      .select({
        ageEligibility: userAgeState.ageEligibility,
        ageBand: userAgeState.ageBand,
        ageAssuranceStatus: userAgeState.ageAssuranceStatus,
        manualAgeLock: userAgeState.manualAgeLock,
      })
      .from(userAgeState)
      .where(eq(userAgeState.userId, targetUserId))
      .limit(1);

    const roleRows = await this.dbHandle.db
      .select({
        roleKey: roles.key,
        roleName: roles.name,
        assignedAt: userRoles.assignedAt,
      })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(userRoles.userId, targetUserId), isNull(userRoles.revokedAt)));

    const [activeSessionRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, targetUserId),
          isNull(sessions.revokedAt),
          gt(sessions.idleExpiresAt, now),
          gt(sessions.absoluteExpiresAt, now),
        ),
      );

    const [mfaRow] = await this.dbHandle.db
      .select({
        id: mfaFactors.id,
        verifiedAt: mfaFactors.verifiedAt,
        required: mfaFactors.required,
      })
      .from(mfaFactors)
      .where(and(eq(mfaFactors.userId, targetUserId), isNull(mfaFactors.revokedAt)))
      .limit(1);

    const effectiveRestrictions = await this.enforcementService.getEffectiveRestrictions(
      targetUserId,
      now,
    );

    const enforcements = await this.dbHandle.db
      .select({
        id: accountEnforcements.id,
        caseId: accountEnforcements.caseId,
        enforcementType: accountEnforcements.enforcementType,
        status: accountEnforcements.status,
        violationCategory: accountEnforcements.violationCategory,
        severityClass: accountEnforcements.severityClass,
        policyReason: accountEnforcements.policyReason,
        decisionRef: accountEnforcements.decisionRef,
        appealEligible: accountEnforcements.appealEligible,
        startsAt: accountEnforcements.startsAt,
        endsAt: accountEnforcements.endsAt,
        reversedAt: accountEnforcements.reversedAt,
        reversalReason: accountEnforcements.reversalReason,
        createdAt: accountEnforcements.createdAt,
      })
      .from(accountEnforcements)
      .where(eq(accountEnforcements.userId, targetUserId))
      .orderBy(desc(accountEnforcements.createdAt))
      .limit(50);

    const cases = actorSnapshot.permissions.has("reports.queue")
      ? await this.dbHandle.db
          .select({
            id: moderationCases.id,
            caseRef: moderationCases.caseRef,
            violationCategory: moderationCases.violationCategory,
            severityClass: moderationCases.severityClass,
            priority: moderationCases.priority,
            status: moderationCases.status,
            createdAt: moderationCases.createdAt,
          })
          .from(moderationCases)
          .where(eq(moderationCases.subjectUserId, targetUserId))
          .orderBy(desc(moderationCases.createdAt))
          .limit(25)
      : [];

    // Phase 11: progression summary (level/XP are part of the basic account lookup).
    const [progressionRow] = await this.dbHandle.db
      .select({
        totalXp: userProgressionState.totalXp,
        currentLevel: userProgressionState.currentLevel,
        currentRankKey: userProgressionState.currentRankKey,
        achievementsEarnedCount: userProgressionState.achievementsEarnedCount,
        leaderboardExcluded: userProgressionState.leaderboardExcluded,
      })
      .from(userProgressionState)
      .where(eq(userProgressionState.userId, targetUserId))
      .limit(1);

    // Phase 11: entitlement summary — only for billing/finance staff; safe fields only
    // (never sourceId, bundle payloads, or grant/revoke actor identifiers).
    const canSeeEntitlements =
      actorSnapshot.permissions.has("billing.read") ||
      actorSnapshot.permissions.has("finance.invoices.read");
    const entitlementRows = canSeeEntitlements
      ? await this.dbHandle.db
          .select({
            entitlementKey: membershipEntitlementGrants.entitlementKey,
            grantCategory: membershipEntitlementGrants.grantCategory,
            isComplimentary: membershipEntitlementGrants.isComplimentary,
            status: membershipEntitlementGrants.status,
            grantedAt: membershipEntitlementGrants.grantedAt,
          })
          .from(membershipEntitlementGrants)
          .where(eq(membershipEntitlementGrants.userId, targetUserId))
          .orderBy(desc(membershipEntitlementGrants.grantedAt))
          .limit(50)
      : [];

    return {
      progressionSummary: progressionRow
        ? {
            totalXp: progressionRow.totalXp,
            currentLevel: progressionRow.currentLevel,
            currentRankKey: progressionRow.currentRankKey,
            achievementsEarnedCount: progressionRow.achievementsEarnedCount,
            leaderboardExcluded: progressionRow.leaderboardExcluded,
          }
        : null,
      entitlementSummary: canSeeEntitlements
        ? {
            authorized: true as const,
            activeEntitlementKeys: [
              ...new Set(
                entitlementRows.filter((e) => e.status === "active").map((e) => e.entitlementKey),
              ),
            ],
            grants: entitlementRows.map((e) => ({
              entitlementKey: e.entitlementKey,
              grantCategory: e.grantCategory,
              isComplimentary: e.isComplimentary,
              status: e.status,
              grantedAt: e.grantedAt.toISOString(),
            })),
          }
        : { authorized: false as const, activeEntitlementKeys: null, grants: null },
      account: {
        id: user.id,
        publicAccountId: user.publicAccountId,
        username: user.username,
        displayName: user.displayName,
        accountStatus: user.accountStatus,
        emailVerified: user.emailVerifiedAt !== null,
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
        deletedAt: user.deletedAt ? user.deletedAt.toISOString() : null,
      },
      ageSummary: ageRow
        ? {
            ageEligibility: ageRow.ageEligibility,
            ageBand: ageRow.ageBand,
            ageAssuranceStatus: ageRow.ageAssuranceStatus,
            manualAgeLock: ageRow.manualAgeLock,
            dateOfBirthHidden: true,
          }
        : null,
      securitySummary: {
        activeSessionCount: Number(activeSessionRow?.cnt ?? 0),
        mfaEnrolled: Boolean(mfaRow?.verifiedAt),
        mfaRequired: Boolean(mfaRow?.required),
        roles: roleRows.map((r) => ({
          roleKey: r.roleKey,
          roleName: r.roleName,
          assignedAt: r.assignedAt.toISOString(),
        })),
      },
      effectiveRestrictions,
      enforcementHistory: enforcements.map((e) => ({
        id: e.id,
        caseId: e.caseId,
        enforcementType: e.enforcementType,
        status: e.status,
        violationCategory: e.violationCategory,
        severityClass: e.severityClass,
        policyReason: e.policyReason,
        decisionRef: e.decisionRef,
        appealEligible: e.appealEligible,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt ? e.endsAt.toISOString() : null,
        reversedAt: e.reversedAt ? e.reversedAt.toISOString() : null,
        reversalReason: e.reversalReason,
        createdAt: e.createdAt.toISOString(),
      })),
      moderationCaseRefs: cases.map((c) => ({
        id: c.id,
        caseRef: c.caseRef,
        violationCategory: c.violationCategory,
        severityClass: c.severityClass,
        priority: c.priority,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
      })),
      sensitiveDataNote:
        "Email address and private date-of-birth/age-assurance evidence are omitted here and require granular PII permission, recent MFA step-up, and an active target-bound case investigation grant.",
    };
  }

  /**
   * Sensitive account inspection (`users.lookup.pii` + recent step-up MFA + active target-bound
   * investigation grant for `age_assurance_evidence` or `security_records`).
   * STILL NEVER exposes password hashes, session token hashes, MFA secrets, or recovery codes.
   */
  async getSensitiveAccountDetails(
    actorSession: ValidatedSessionContext,
    targetUserId: string,
    input: { caseRef: string; accessReason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    const cleanReason = input.accessReason.trim();
    if (cleanReason.length < 10 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_ACCESS_REASON",
        message: "A documented access reason (10-500 characters) is required.",
      });
    }

    const cleanCaseRef = input.caseRef.trim();
    if (cleanCaseRef.length < 3 || cleanCaseRef.length > 64) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_CASE_REF",
        message: "A valid case reference (3-64 characters) is required.",
      });
    }

    await this.rbacService.assertAuthorized(
      actorSession,
      {
        permission: "users.lookup.pii",
        requireStepUp: true,
        investigationScope: "age_assurance_evidence",
        targetUserId,
      },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      // Phase 1G P1G-02: Bind requested `caseRef` directly to an active target-bound investigation grant!
      const [matchingGrant] = await tx
        .select({
          id: investigationAccessGrants.id,
          caseRef: investigationAccessGrants.caseRef,
        })
        .from(investigationAccessGrants)
        .where(
          and(
            eq(investigationAccessGrants.granteeUserId, actorSession.userId),
            eq(investigationAccessGrants.targetUserId, targetUserId),
            eq(investigationAccessGrants.resourceScope, "age_assurance_evidence"),
            eq(investigationAccessGrants.caseRef, cleanCaseRef),
            isNull(investigationAccessGrants.revokedAt),
            gt(investigationAccessGrants.expiresAt, now),
          ),
        )
        .limit(1);

      if (!matchingGrant) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "INVESTIGATION_GRANT_CASE_MISMATCH",
          message:
            "Active investigation grant does not match the specified case reference for this target account.",
        });
      }

      const [user] = await tx
        .select({
          id: users.id,
          publicAccountId: users.publicAccountId,
          username: users.username,
          accountStatus: users.accountStatus,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (!user) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACCOUNT_NOT_FOUND",
          message: "Account not found.",
        });
      }

      const [emailRow] = await tx
        .select({
          email: userEmails.email,
          verifiedAt: userEmails.verifiedAt,
        })
        .from(userEmails)
        .where(and(eq(userEmails.userId, targetUserId), eq(userEmails.isPrimary, true)))
        .limit(1);

      const [ageRow] = await tx
        .select({
          dateOfBirth: userAgeState.dateOfBirth,
          ageEligibility: userAgeState.ageEligibility,
          ageBand: userAgeState.ageBand,
          ageAssuranceStatus: userAgeState.ageAssuranceStatus,
          ageAssuranceConfidence: userAgeState.ageAssuranceConfidence,
          manualAgeLock: userAgeState.manualAgeLock,
        })
        .from(userAgeState)
        .where(eq(userAgeState.userId, targetUserId))
        .limit(1);

      // Write immutable append-only `evidence_access_history` row linked directly to `grantId`.
      await tx.insert(evidenceAccessHistory).values({
        caseId: null,
        evidenceItemId: null,
        targetUserId,
        actorUserId: actorSession.userId,
        grantId: matchingGrant.id,
        action: "view",
        resourceScope: "account_pii",
        reason: cleanReason,
        requestId: ctx.requestId.slice(0, 128),
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "admin.account.sensitive_pii_inspected",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId,
        requestId: ctx.requestId,
        sourceContext: "admin.portal.sensitive_account",
        meta: {
          caseRef: matchingGrant.caseRef,
          grantId: matchingGrant.id,
          accessReason: cleanReason,
          fieldsAccessed: ["primary_email", "user_age_state"],
        },
      });

      return {
        audited: true,
        caseRef: matchingGrant.caseRef,
        grantId: matchingGrant.id,
        account: {
          id: user.id,
          publicAccountId: user.publicAccountId,
          username: user.username,
          accountStatus: user.accountStatus,
          primaryEmail: emailRow?.email ?? null,
          emailVerifiedAt: emailRow?.verifiedAt ? emailRow.verifiedAt.toISOString() : null,
          ageState: ageRow
            ? {
                dateOfBirth: ageRow.dateOfBirth,
                ageEligibility: ageRow.ageEligibility,
                ageBand: ageRow.ageBand,
                ageAssuranceStatus: ageRow.ageAssuranceStatus,
                ageAssuranceConfidence: ageRow.ageAssuranceConfidence,
                manualAgeLock: ageRow.manualAgeLock,
              }
            : null,
        },
        excludedSecretsNotice:
          "Password hashes, session token hashes, MFA secrets, and recovery-code hashes are permanently excluded from all administrative APIs.",
      };
    });
  }

  /**
   * Phase 1G P1G-01: Transactionally revokes all active sessions for a target account with
   * strict staff hierarchy enforcement (lower/equal staff cannot forcibly revoke higher/equal
   * staff sessions) and mandatory append-only audit logging.
   */
  async revokeAccountSessions(
    actorSession: ValidatedSessionContext,
    targetUserId: string,
    reason: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{ userId: string; revokedSessionsCount: number; documentedReason: string }> {
    const cleanReason = reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REASON",
        message: "A documented reason (5-500 characters) is required.",
      });
    }

    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "users.sessions.revoke", requireStepUp: true },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [targetUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, targetUserId))
        .for("update");

      if (!targetUser) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACCOUNT_NOT_FOUND",
          message: "Account not found.",
        });
      }

      if (targetUserId !== actorSession.userId) {
        const actorAuth = await this.rbacService.getLiveAuthorizationSnapshot(
          tx,
          actorSession.userId,
        );
        const targetAuth = await this.rbacService.getLiveAuthorizationSnapshot(tx, targetUserId);
        if (targetAuth.isStaff && targetAuth.highestRank >= actorAuth.highestRank) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "STAFF_HIERARCHY_VIOLATION",
            message: "Cannot revoke sessions of a staff account with equal or higher authority.",
          });
        }
      }

      const revokedRows = await tx
        .update(sessions)
        .set({
          revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
          revokedReason: "security_incident",
        })
        .where(and(eq(sessions.userId, targetUserId), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });

      await recordAuditLog(tx, {
        category: "admin.account.sessions_revoked",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId,
        requestId: ctx.requestId,
        sourceContext: "admin.portal.revoke_sessions",
        meta: {
          revokedSessionsCount: revokedRows.length,
          reason: cleanReason,
        },
      });

      return {
        userId: targetUserId,
        revokedSessionsCount: revokedRows.length,
        documentedReason: cleanReason,
      };
    });
  }

  /**
   * Phase 11 (`users.password.require_reset` + step-up): forces a credential reset without ever
   * seeing or setting a password. Revokes every session and in-flight MFA challenge, voids prior
   * recovery links, and queues a sealed single-use `password_recovery` email (local outbox only).
   * Staff hierarchy applies: equal/higher staff cannot be targeted; self-targeting is refused.
   */
  async requirePasswordReset(
    actorSession: ValidatedSessionContext,
    targetUserId: string,
    reason: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{
    userId: string;
    sessionsRevoked: number;
    recoveryEmailQueued: true;
    documentedReason: string;
  }> {
    const cleanReason = reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REASON",
        message: "A documented reason (5-500 characters) is required.",
      });
    }
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "users.password.require_reset", requireStepUp: true },
      ctx,
      now,
    );
    if (targetUserId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_TARGET_FORBIDDEN",
        message: "Use the self-service password flow for your own account.",
      });
    }

    const tokenService = new TokenService();
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select({
          id: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .for("update");
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACCOUNT_NOT_FOUND",
          message: "Account not found.",
        });
      }
      if (
        target.deletedAt !== null ||
        target.accountStatus === "deleted" ||
        target.accountStatus === "terminated"
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "ACCOUNT_NOT_ELIGIBLE",
          message: "This account is not eligible for a credential reset.",
        });
      }

      const actorAuth = await this.rbacService.getLiveAuthorizationSnapshot(
        tx,
        actorSession.userId,
      );
      const targetAuth = await this.rbacService.getLiveAuthorizationSnapshot(tx, targetUserId);
      if (targetAuth.isStaff && targetAuth.highestRank >= actorAuth.highestRank) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "STAFF_HIERARCHY_VIOLATION",
          message: "Cannot require a reset for a staff account with equal or higher authority.",
        });
      }

      const [email] = await tx
        .select({ email: userEmails.email, verifiedAt: userEmails.verifiedAt })
        .from(userEmails)
        .where(and(eq(userEmails.userId, targetUserId), eq(userEmails.isPrimary, true)))
        .limit(1);
      if (!email || email.verifiedAt === null) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "NO_VERIFIED_RECOVERY_EMAIL",
          message: "The account has no verified primary email to deliver recovery instructions.",
        });
      }

      const revokedSessions = await tx
        .update(sessions)
        .set({
          revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
          revokedReason: "security_incident",
        })
        .where(and(eq(sessions.userId, targetUserId), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });

      await tx
        .update(mfaChallenges)
        .set({ revokedAt: sql`GREATEST(now(), ${mfaChallenges.createdAt})` })
        .where(
          and(
            eq(mfaChallenges.userId, targetUserId),
            isNull(mfaChallenges.consumedAt),
            isNull(mfaChallenges.revokedAt),
          ),
        );

      await tx
        .update(accountTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(accountTokens.userId, targetUserId),
            eq(accountTokens.purpose, "password_recovery"),
            isNull(accountTokens.consumedAt),
            isNull(accountTokens.revokedAt),
          ),
        );

      const { rawToken, tokenHash } = tokenService.generateOpaqueToken();
      const ttlSeconds = this.config.auth.tokens.passwordResetTtlSeconds;
      const [inserted] = await tx
        .insert(accountTokens)
        .values({
          userId: targetUserId,
          purpose: "password_recovery",
          tokenHash,
          createdAt: now,
          expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
        })
        .returning({ id: accountTokens.id });

      const idempotencyKey = `pw-reset:${inserted!.id}`;
      const sealedPayload = sealAuthOutboxEmailPayload({
        eventType: "auth.email.password_recovery_requested",
        idempotencyKey,
        sessionSecret: this.config.sessionSecret,
        outboxKeyRing: this.config.auth.outboxEncryption,
        content: buildPasswordRecoveryEmailContent({
          recipientEmail: email.email,
          publicOrigin: this.config.public.publicOrigin,
          rawToken,
          expiresMinutes: Math.max(1, Math.round(ttlSeconds / 60)),
        }),
      });
      await enqueueOutboxEvent(tx, {
        eventType: "auth.email.password_recovery_requested",
        payload: sealedPayload,
        idempotencyKey,
      });

      await recordAuditLog(tx, {
        category: "admin.account.credential_reset_required",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId,
        requestId: ctx.requestId,
        sourceContext: "admin.portal.require_reset",
        meta: {
          sessionsRevoked: revokedSessions.length,
          reason: cleanReason,
          deliveryChannel: "local_outbox_email",
        },
      });

      return {
        userId: targetUserId,
        sessionsRevoked: revokedSessions.length,
        recoveryEmailQueued: true as const,
        documentedReason: cleanReason,
      };
    });
  }

  /**
   * Phase 11 (`staff.roles.assign` + step-up): forces a STAFF account to re-enrol MFA.
   * Revokes sessions/challenges/investigation grants, retires existing factors and unused
   * recovery codes, and creates a fresh required-but-unverified TOTP placeholder so the account
   * cannot hold a staff session until enrolment completes. Never exposes any secret.
   */
  async forceMfaReenrol(
    actorSession: ValidatedSessionContext,
    targetUserId: string,
    reason: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{
    userId: string;
    sessionsRevoked: number;
    factorsRevoked: number;
    recoveryCodesInvalidated: number;
    enrolmentRequired: true;
    documentedReason: string;
  }> {
    const cleanReason = reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_REASON",
        message: "A documented reason (5-500 characters) is required.",
      });
    }
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "staff.roles.assign", requireStepUp: true },
      ctx,
      now,
    );
    if (targetUserId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_TARGET_FORBIDDEN",
        message: "You cannot force MFA re-enrolment on your own account.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, targetUserId))
        .for("update");
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACCOUNT_NOT_FOUND",
          message: "Account not found.",
        });
      }
      const actorAuth = await this.rbacService.getLiveAuthorizationSnapshot(
        tx,
        actorSession.userId,
      );
      const targetAuth = await this.rbacService.getLiveAuthorizationSnapshot(tx, targetUserId);
      if (!targetAuth.isStaff) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "TARGET_NOT_STAFF",
          message: "MFA re-enrolment can only be forced on staff accounts.",
        });
      }
      if (targetAuth.highestRank >= actorAuth.highestRank) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "STAFF_HIERARCHY_VIOLATION",
          message:
            "Cannot force MFA re-enrolment for a staff account with equal or higher authority.",
        });
      }

      const revoked = await revokeStaffAccessArtifactsInTx(tx, {
        targetUserId,
        actorUserId: actorSession.userId,
        sessionRevokedReason: "security_incident",
      });

      const revokedFactors = await tx
        .update(mfaFactors)
        .set({ revokedAt: sql`GREATEST(now(), ${mfaFactors.createdAt})`, updatedAt: now })
        .where(and(eq(mfaFactors.userId, targetUserId), isNull(mfaFactors.revokedAt)))
        .returning({ id: mfaFactors.id });

      const invalidatedCodes = await tx
        .update(mfaRecoveryCodes)
        .set({ usedAt: sql`GREATEST(now(), ${mfaRecoveryCodes.createdAt})` })
        .where(and(eq(mfaRecoveryCodes.userId, targetUserId), isNull(mfaRecoveryCodes.usedAt)))
        .returning({ id: mfaRecoveryCodes.id });

      await tx.insert(mfaFactors).values({
        userId: targetUserId,
        method: "totp",
        secretEncrypted: null,
        keyVersion: null,
        verifiedAt: null,
        required: true,
        createdAt: now,
        updatedAt: now,
      });

      await recordAuditLog(tx, {
        category: "admin.staff.mfa_reenrol_forced",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId,
        requestId: ctx.requestId,
        sourceContext: "admin.portal.force_mfa_reenrol",
        meta: {
          sessionsRevoked: revoked.sessionsRevoked,
          factorsRevoked: revokedFactors.length,
          backupCodesInvalidated: invalidatedCodes.length,
          investigationGrantsRevoked: revoked.investigationGrantsRevoked,
          reason: cleanReason,
        },
      });
      await recordSecurityEvent(tx, {
        category: "auth.mfa.reenrol_forced",
        outcome: "success",
        userId: targetUserId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: { actorUserId: actorSession.userId },
      });

      return {
        userId: targetUserId,
        sessionsRevoked: revoked.sessionsRevoked,
        factorsRevoked: revokedFactors.length,
        recoveryCodesInvalidated: invalidatedCodes.length,
        enrolmentRequired: true as const,
        documentedReason: cleanReason,
      };
    });
  }

  /**
   * Lists all active staff accounts, their roles, MFA enrollment status (boolean only),
   * and active staff session counts. NEVER exposes MFA secrets or recovery codes.
   */
  async listStaffAccounts(now: Date = new Date()) {
    const roleRows = await this.dbHandle.db
      .select({
        userId: users.id,
        publicAccountId: users.publicAccountId,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
        roleKey: roles.key,
        roleName: roles.name,
        assignedAt: userRoles.assignedAt,
      })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .innerJoin(users, eq(userRoles.userId, users.id))
      .where(and(isNull(userRoles.revokedAt), inArray(roles.key, [...STAFF_ROLE_KEYS])))
      .orderBy(users.username);

    const byUser = new Map<
      string,
      {
        userId: string;
        publicAccountId: string;
        username: string;
        displayName: string | null;
        accountStatus: string;
        roles: Array<{ roleKey: string; roleName: string; assignedAt: string }>;
      }
    >();

    for (const r of roleRows) {
      let entry = byUser.get(r.userId);
      if (!entry) {
        entry = {
          userId: r.userId,
          publicAccountId: r.publicAccountId,
          username: r.username,
          displayName: r.displayName,
          accountStatus: r.accountStatus,
          roles: [],
        };
        byUser.set(r.userId, entry);
      }
      entry.roles.push({
        roleKey: r.roleKey,
        roleName: r.roleName,
        assignedAt: r.assignedAt.toISOString(),
      });
    }

    const staffIds = [...byUser.keys()];
    const mfaVerifiedSet = new Set<string>();
    const activeSessionCounts = new Map<string, number>();

    if (staffIds.length > 0) {
      const mfaRows = await this.dbHandle.db
        .select({ userId: mfaFactors.userId, verifiedAt: mfaFactors.verifiedAt })
        .from(mfaFactors)
        .where(and(inArray(mfaFactors.userId, staffIds), isNull(mfaFactors.revokedAt)));
      for (const m of mfaRows) {
        if (m.verifiedAt !== null) mfaVerifiedSet.add(m.userId);
      }

      const sessRows = await this.dbHandle.db
        .select({ userId: sessions.userId, cnt: count() })
        .from(sessions)
        .where(
          and(
            inArray(sessions.userId, staffIds),
            isNull(sessions.revokedAt),
            gt(sessions.idleExpiresAt, now),
            gt(sessions.absoluteExpiresAt, now),
          ),
        )
        .groupBy(sessions.userId);
      for (const s of sessRows) activeSessionCounts.set(s.userId, Number(s.cnt));
    }

    return {
      total: staffIds.length,
      items: [...byUser.values()].map((s) => ({
        ...s,
        mfaVerified: mfaVerifiedSet.has(s.userId),
        activeSessionsCount: activeSessionCounts.get(s.userId) ?? 0,
      })),
    };
  }

  async listStaffRoleHistory(filters: { targetUserId?: string; limit?: number; offset?: number }) {
    const limit = clampLimit(filters.limit, 25, 100);
    const offset = clampOffset(filters.offset);
    const whereClause = filters.targetUserId
      ? eq(roleAssignmentHistory.subjectUserId, filters.targetUserId)
      : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(roleAssignmentHistory)
      .where(whereClause);

    const rows = await this.dbHandle.db
      .select({
        id: roleAssignmentHistory.id,
        targetUserId: roleAssignmentHistory.subjectUserId,
        actorUserId: roleAssignmentHistory.actorUserId,
        roleKey: roles.key,
        roleName: roles.name,
        action: roleAssignmentHistory.action,
        reason: roleAssignmentHistory.reason,
        createdAt: roleAssignmentHistory.createdAt,
      })
      .from(roleAssignmentHistory)
      .innerJoin(roles, eq(roleAssignmentHistory.roleId, roles.id))
      .where(whereClause)
      .orderBy(desc(roleAssignmentHistory.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      total: Number(totalRow?.cnt ?? 0),
      limit,
      offset,
      items: rows.map((r) => ({
        id: r.id,
        targetUserId: r.targetUserId,
        actorUserId: r.actorUserId,
        roleKey: r.roleKey,
        roleName: r.roleName,
        action: r.action,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Read-only paginated security events log (`audit.read`).
   * Preserves allowlisted metadata only; never permits SQL injection or historical deletion.
   */
  async listSecurityEvents(filters: {
    category?: string;
    outcome?: string;
    userId?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) {
    const limit = clampLimit(filters.limit, 30, 100);
    const offset = clampOffset(filters.offset);
    const conditions = [];

    if (filters.category) {
      conditions.push(eq(securityEvents.category, filters.category));
    }
    if (filters.outcome) {
      conditions.push(eq(securityEvents.outcome, filters.outcome));
    }
    if (filters.userId) {
      conditions.push(eq(securityEvents.userId, filters.userId));
    }
    const fromDate = parseIsoDate(filters.from);
    if (fromDate) {
      conditions.push(gte(securityEvents.createdAt, fromDate));
    }
    const toDate = parseIsoDate(filters.to);
    if (toDate) {
      conditions.push(lte(securityEvents.createdAt, toDate));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(securityEvents)
      .where(whereClause);

    const rows = await this.dbHandle.db
      .select({
        id: securityEvents.id,
        category: securityEvents.category,
        outcome: securityEvents.outcome,
        userId: securityEvents.userId,
        sessionId: securityEvents.sessionId,
        requestId: securityEvents.requestId,
        countryApprox: securityEvents.countryApprox,
        meta: securityEvents.meta,
        createdAt: securityEvents.createdAt,
      })
      .from(securityEvents)
      .where(whereClause)
      .orderBy(desc(securityEvents.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      total: Number(totalRow?.cnt ?? 0),
      limit,
      offset,
      integrityModel: "database_append_only_not_cryptographically_tamper_proof" as const,
      items: rows.map((r) => ({
        id: r.id,
        category: r.category,
        outcome: r.outcome,
        userId: r.userId,
        sessionId: r.sessionId,
        requestId: r.requestId,
        countryApprox: r.countryApprox,
        meta: r.meta,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Read-only paginated audit logs (`audit.read`).
   * Honestly states the database append-only model (NEVER falsely claims cryptographic tamper-proofing).
   */
  async listAuditLogs(filters: {
    category?: string;
    outcome?: string;
    actorUserId?: string;
    targetUserId?: string;
    caseRef?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) {
    const limit = clampLimit(filters.limit, 30, 100);
    const offset = clampOffset(filters.offset);
    const conditions = [];

    if (filters.category) {
      const escapedCategory = filters.category
        .trim()
        .slice(0, 64)
        .replace(/[%_\\]/g, "\\$&");
      if (escapedCategory.length > 0) {
        conditions.push(ilike(auditLogs.category, `%${escapedCategory}%`));
      }
    }
    if (filters.outcome) {
      conditions.push(eq(auditLogs.outcome, filters.outcome));
    }
    if (filters.actorUserId) {
      conditions.push(eq(auditLogs.actorUserId, filters.actorUserId));
    }
    if (filters.targetUserId) {
      conditions.push(eq(auditLogs.targetUserId, filters.targetUserId));
    }
    if (filters.caseRef) {
      conditions.push(sql`${auditLogs.meta}->>'caseRef' = ${filters.caseRef.slice(0, 64)}`);
    }
    const fromDate = parseIsoDate(filters.from);
    if (fromDate) {
      conditions.push(gte(auditLogs.createdAt, fromDate));
    }
    const toDate = parseIsoDate(filters.to);
    if (toDate) {
      conditions.push(lte(auditLogs.createdAt, toDate));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(auditLogs)
      .where(whereClause);

    const rows = await this.dbHandle.db
      .select({
        id: auditLogs.id,
        category: auditLogs.category,
        outcome: auditLogs.outcome,
        actorUserId: auditLogs.actorUserId,
        targetUserId: auditLogs.targetUserId,
        requestId: auditLogs.requestId,
        sourceContext: auditLogs.sourceContext,
        meta: auditLogs.meta,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    const [evidenceAccessCount] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(evidenceAccessHistory);

    return {
      total: Number(totalRow?.cnt ?? 0),
      evidenceAccessEventsTotal: Number(evidenceAccessCount?.cnt ?? 0),
      limit,
      offset,
      integrityModel: "database_append_only_not_cryptographically_tamper_proof" as const,
      items: rows.map((r) => ({
        id: r.id,
        category: r.category,
        outcome: r.outcome,
        actorUserId: r.actorUserId,
        targetUserId: r.targetUserId,
        requestId: r.requestId,
        sourceContext: r.sourceContext,
        meta: r.meta,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Real live infrastructure & worker outbox health checks (`audit.read`).
   * Never exposes secrets or raw connection strings.
   */
  async getSystemHealth(now: Date = new Date()) {
    const dbStart = Date.now();
    let dbStatus: "ok" | "error" = "ok";
    let dbRole = "unknown";
    let appliedMigrations = 0;
    try {
      const roleRes = await this.dbHandle.pool.query<{ current_user: string }>(
        "SELECT current_user",
      );
      dbRole = roleRes.rows[0]?.current_user ?? "unknown";
      const migRes = await this.dbHandle.pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM drizzle.__drizzle_migrations`,
      );
      appliedMigrations = Number(migRes.rows[0]?.cnt ?? 0);
    } catch {
      dbStatus = "error";
    }
    const dbLatencyMs = Date.now() - dbStart;

    const redisStart = Date.now();
    let redisStatus: "ok" | "error" = "ok";
    try {
      const pong = await this.redis.ping();
      if (pong !== "PONG") redisStatus = "error";
    } catch {
      redisStatus = "error";
    }
    const redisLatencyMs = Date.now() - redisStart;

    let pending = 0;
    let processing = 0;
    let failed = 0;
    let delivered = 0;
    try {
      const outboxRows = await this.dbHandle.db
        .select({
          status: outboxEvents.status,
          cnt: count(),
        })
        .from(outboxEvents)
        .groupBy(outboxEvents.status);
      for (const r of outboxRows) {
        const n = Number(r.cnt);
        if (r.status === "pending") pending = n;
        else if (r.status === "processing") processing = n;
        else if (r.status === "failed") failed = n;
        else if (r.status === "processed" || r.status === "delivered") delivered += n;
      }
    } catch {
      // Leave zeros if DB check already marked error.
    }

    return {
      checkedAt: now.toISOString(),
      environment: this.config.public.appEnv,
      publicRegistrationEnabled: this.config.publicRegistrationEnabled,
      database: {
        status: dbStatus,
        latencyMs: dbLatencyMs,
        runtimeRole: dbRole,
        appliedMigrations,
      },
      redis: {
        status: redisStatus,
        latencyMs: redisLatencyMs,
      },
      outbox: {
        pending,
        processing,
        failed,
        delivered,
      },
      mfaEncryption: {
        providerName: this.mfaKeyProvider.providerName,
        activeKeyVersion: this.mfaKeyProvider.activeKeyVersion,
      },
      emailDeliveryMode: this.config.auth.email.provider,
    };
  }
}
