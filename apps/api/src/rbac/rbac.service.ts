import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  conversationParticipants,
  conversations,
  investigationAccessGrants,
  messages,
  mfaChallenges,
  mfaFactors,
  moderationCases,
  moderationReports,
  roleAssignmentHistory,
  rolePermissions,
  roles,
  sessions,
  userAgeState,
  userRoles,
  users,
} from "@retro-social/db";
import {
  and,
  eq,
  gt,
  inArray,
  isNull,
  isStaffRoleKey,
  PERMISSION_MAP,
  recordAuditLog,
  ROLE_HIERARCHY_RANK,
  ROLE_KEYS,
  sql,
  STAFF_ROLE_KEYS,
  withTransaction,
  type Database,
  type DbHandle,
  type InvestigationResourceScope,
  type PermissionKey,
  type RoleKey,
  type Tx,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { recordAuthSecurityEvent } from "../auth/security-events.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";

/** Dedicated transaction-scoped advisory lock for serializing concurrent RBAC mutations & last-owner checks. */
export const RBAC_MUTATION_LOCK_CLASS = 781_920_412;
export const RBAC_MUTATION_LOCK_OBJ = 1;

export interface LiveAuthorizationSnapshot {
  userId: string;
  roleKeys: RoleKey[];
  staffRoleKeys: RoleKey[];
  isStaff: boolean;
  highestRank: number;
  permissions: Set<PermissionKey>;
}

export interface AuthorizationRequirement {
  /** Explicit granular permission key required (deny by default — no wildcards). */
  permission?: PermissionKey;
  /** Require a fresh MFA step-up window (`lastStepUpAt` within `staffStepUpWindowSeconds`). */
  requireStepUp?: boolean;
  /** When set, additionally requires an active case-based `investigation_access_grants` row. */
  investigationScope?: InvestigationResourceScope;
  /** Optional target user ID for target-bound investigation grant checks. */
  targetUserId?: string;
}

export interface RbacRequestContext {
  ip: string;
  countryApprox: string | null;
  requestId: string;
}

/**
 * Centralised, server-authoritative, deny-by-default RBAC engine.
 *
 * Security invariants:
 * - Zero role/permission caching: always reads live PostgreSQL `user_roles` -> `roles` -> `role_permissions`.
 * - Enforces separation between ordinary `'user'` sessions and MFA-verified `'staff'` sessions:
 *   existing `'user'` sessions NEVER gain staff privileges after a role assignment.
 * - Enforces explicit granular permission keys (zero wildcards, zero hardcoded `if (role === 'owner')` bypasses).
 * - Prevents self-assignment, self-revocation, and privilege escalation above actor rank or permission set.
 * - Serializes concurrent role mutations and enforces strict Last-Owner Protection (`FOR UPDATE` + advisory lock).
 * - Immediately revokes staff sessions & pending MFA challenges upon staff-role removal.
 * - Enforces case-based investigation access grants even for Owner/SuperAdmin.
 */
export class RbacService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
  ) {}

  async getLiveAuthorizationSnapshot(
    db: Database | Tx,
    userId: string,
  ): Promise<LiveAuthorizationSnapshot> {
    const roleRows = await db
      .select({
        roleId: roles.id,
        roleKey: roles.key,
      })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt)));

    const roleKeys: RoleKey[] = [];
    const roleIds: string[] = [];
    for (const row of roleRows) {
      if (row.roleKey in ROLE_HIERARCHY_RANK) {
        roleKeys.push(row.roleKey as RoleKey);
        roleIds.push(row.roleId);
      }
    }

    const staffRoleKeys = roleKeys.filter((k) => isStaffRoleKey(k));
    const highestRank = roleKeys.reduce((max, k) => Math.max(max, ROLE_HIERARCHY_RANK[k] ?? 0), 0);

    const permissions = new Set<PermissionKey>();
    if (roleIds.length > 0) {
      const permRows = await db
        .select({ permissionKey: rolePermissions.permissionKey })
        .from(rolePermissions)
        .where(inArray(rolePermissions.roleId, roleIds));

      for (const row of permRows) {
        if (PERMISSION_MAP.has(row.permissionKey)) {
          permissions.add(row.permissionKey as PermissionKey);
        }
      }
    }

    return {
      userId,
      roleKeys,
      staffRoleKeys,
      isStaff: staffRoleKeys.length > 0,
      highestRank,
      permissions,
    };
  }

  /**
   * Centralised deny-by-default authorization check enforced on EVERY administrative request.
   */
  async assertAuthorized(
    session: ValidatedSessionContext,
    requirement: AuthorizationRequirement,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<LiveAuthorizationSnapshot> {
    const snapshot = await this.getLiveAuthorizationSnapshot(this.dbHandle.db, session.userId);

    // 1. Must hold an active staff role live in PostgreSQL.
    if (!snapshot.isStaff) {
      await this.recordDeniedAudit(session.userId, ctx, "not_staff", requirement);
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "STAFF_ACCESS_REQUIRED",
        message: "Staff authorisation is required for this resource.",
      });
    }

    // 2. Must hold an MFA-verified `staff`-tier session — pre-existing ordinary `'user'` sessions NEVER gain staff privileges!
    if (session.sessionPrivilegeTier !== "staff" || !session.mfaVerifiedAt) {
      await this.recordDeniedAudit(session.userId, ctx, "staff_mfa_session_required", requirement);
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "STAFF_MFA_SESSION_REQUIRED",
        message: "Sign in with multi-factor authentication to establish a staff session.",
      });
    }

    // 3. Explicit permission key check (deny by default; no wildcard bypasses).
    if (requirement.permission) {
      if (!snapshot.permissions.has(requirement.permission)) {
        await this.recordDeniedAudit(session.userId, ctx, "missing_permission", requirement);
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "INSUFFICIENT_PERMISSIONS",
          message: "You do not have the required permission for this action.",
        });
      }
    }

    // 4. Sensitive action step-up MFA freshness check.
    const permMeta = requirement.permission
      ? PERMISSION_MAP.get(requirement.permission)
      : undefined;
    const needsStepUp = Boolean(requirement.requireStepUp || permMeta?.requiresStepUp);
    if (needsStepUp) {
      const stepUpWindowMs = this.config.auth.sessions.staffStepUpWindowSeconds * 1000;
      const lastStepUpMs = session.lastStepUpAt?.getTime() ?? 0;
      if (!session.lastStepUpAt || now.getTime() - lastStepUpMs > stepUpWindowMs) {
        await this.recordDeniedAudit(session.userId, ctx, "step_up_mfa_required", requirement);
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "STEP_UP_MFA_REQUIRED",
          message:
            "Recent multi-factor authentication step-up is required for this sensitive action.",
        });
      }
    }

    // 5. Case-based investigation boundary — enforced even for Owner and SuperAdmin!
    const requiredScope = requirement.investigationScope ?? permMeta?.requiresInvestigationScope;
    if (requiredScope) {
      if (!requirement.targetUserId) {
        await this.recordDeniedAudit(
          session.userId,
          ctx,
          "investigation_target_required",
          requirement,
        );
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "INVESTIGATION_GRANT_REQUIRED",
          message:
            "A target-bound, purpose-documented case investigation access grant is required.",
        });
      }
      const hasGrant = await this.hasActiveInvestigationGrant(this.dbHandle.db, {
        granteeUserId: session.userId,
        resourceScope: requiredScope,
        targetUserId: requirement.targetUserId,
        now,
      });
      if (!hasGrant) {
        await this.recordDeniedAudit(
          session.userId,
          ctx,
          "investigation_grant_required",
          requirement,
        );
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "INVESTIGATION_GRANT_REQUIRED",
          message:
            "An active, purpose-documented case investigation access grant is required to access this restricted resource.",
        });
      }
    }

    return snapshot;
  }

  async hasActiveInvestigationGrant(
    db: Database | Tx,
    input: {
      granteeUserId: string;
      resourceScope: InvestigationResourceScope;
      targetUserId: string;
      now?: Date;
    },
  ): Promise<boolean> {
    const now = input.now ?? new Date();
    const rows = await db
      .select({ id: investigationAccessGrants.id })
      .from(investigationAccessGrants)
      .where(
        and(
          eq(investigationAccessGrants.granteeUserId, input.granteeUserId),
          eq(investigationAccessGrants.resourceScope, input.resourceScope),
          eq(investigationAccessGrants.targetUserId, input.targetUserId),
          isNull(investigationAccessGrants.revokedAt),
          gt(investigationAccessGrants.expiresAt, now),
        ),
      )
      .limit(1);

    return rows.length > 0;
  }

  /**
   * Transactionally assigns a role to a target user with concurrency protection, anti-self-assignment,
   * anti-privilege-escalation, mandatory staff MFA enforcement, and complete audit logging.
   */
  async assignRole(
    actorSession: ValidatedSessionContext,
    input: { targetUserId: string; roleKey: RoleKey; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{ assigned: true; roleKey: RoleKey; targetUserId: string; alreadyAssigned: boolean }> {
    await this.assertAuthorized(
      actorSession,
      { permission: "staff.roles.assign", requireStepUp: true },
      ctx,
      now,
    );

    if (actorSession.userId === input.targetUserId) {
      await this.recordDeniedAudit(actorSession.userId, ctx, "self_role_assignment", {
        permission: "staff.roles.assign",
      });
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_ROLE_MODIFICATION_FORBIDDEN",
        message: "Self-assignment of roles is forbidden.",
      });
    }

    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_AUDIT_REASON",
        message: "An audit reason (5-500 characters) is required for role assignment.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      // Serialize concurrent RBAC mutations across all workers/requests.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${RBAC_MUTATION_LOCK_CLASS}, ${RBAC_MUTATION_LOCK_OBJ})`,
      );

      // Lock actor & target user rows in deterministic UUID order to prevent deadlocks.
      const lockIds = [actorSession.userId, input.targetUserId].sort();
      for (const uid of lockIds) {
        await tx.select({ id: users.id }).from(users).where(eq(users.id, uid)).for("update");
      }

      // Re-load actor live authorization inside the lock (prevents TOCTOU privilege escalation!).
      const actorAuth = await this.getLiveAuthorizationSnapshot(tx, actorSession.userId);
      if (!actorAuth.permissions.has("staff.roles.assign")) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "INSUFFICIENT_PERMISSIONS",
          message: "You do not have permission to assign roles.",
        });
      }

      const [targetUser] = await tx
        .select({ id: users.id, accountStatus: users.accountStatus, deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, input.targetUserId))
        .limit(1);

      if (
        !targetUser ||
        targetUser.deletedAt !== null ||
        targetUser.accountStatus === "deleted" ||
        targetUser.accountStatus === "terminated" ||
        targetUser.accountStatus === "suspended" ||
        targetUser.accountStatus === "age_restricted"
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_USER_NOT_ELIGIBLE",
          message: "Target account does not exist or is ineligible for role assignment.",
        });
      }

      // Phase 1E Section 9: Staff role assignment MUST NEVER silently bypass age eligibility.
      if (isStaffRoleKey(input.roleKey)) {
        const [ageRow] = await tx
          .select({
            ageEligibility: userAgeState.ageEligibility,
            ageBand: userAgeState.ageBand,
            manualAgeLock: userAgeState.manualAgeLock,
          })
          .from(userAgeState)
          .where(eq(userAgeState.userId, input.targetUserId))
          .limit(1);

        if (
          !ageRow ||
          ageRow.manualAgeLock ||
          ageRow.ageEligibility !== "eligible_16_plus" ||
          ageRow.ageBand !== "adult"
        ) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "AGE_ELIGIBILITY_REQUIRED",
            message: "Staff role assignment cannot bypass account age eligibility requirements.",
          });
        }
      }

      const [targetRole] = await tx
        .select({ id: roles.id, key: roles.key })
        .from(roles)
        .where(eq(roles.key, input.roleKey))
        .limit(1);

      if (!targetRole) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "UNKNOWN_ROLE",
          message: "Requested role does not exist.",
        });
      }

      const targetRank = ROLE_HIERARCHY_RANK[input.roleKey];
      const actorIsOwner = actorAuth.roleKeys.includes(ROLE_KEYS.owner);

      // Anti-escalation #1: Only an active Owner may assign Owner; non-owners may only assign strictly lower-ranked roles.
      if (input.roleKey === ROLE_KEYS.owner && !actorIsOwner) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "PRIVILEGE_ESCALATION_DENIED",
          message: "Only an active Owner may assign the Owner role.",
        });
      }
      if (!actorIsOwner && targetRank >= actorAuth.highestRank) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "PRIVILEGE_ESCALATION_DENIED",
          message: "Cannot assign a role of equal or higher authority than your own.",
        });
      }

      // Anti-escalation #2: Actor cannot grant a role containing ANY permission key the actor does not hold.
      const rolePerms = await tx
        .select({ permissionKey: rolePermissions.permissionKey })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, targetRole.id));

      for (const rp of rolePerms) {
        if (!actorAuth.permissions.has(rp.permissionKey as PermissionKey)) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "PRIVILEGE_ESCALATION_DENIED",
            message: "Cannot assign a role containing permissions you do not possess.",
          });
        }
      }

      const [existingActive] = await tx
        .select({ id: userRoles.id })
        .from(userRoles)
        .where(
          and(
            eq(userRoles.userId, input.targetUserId),
            eq(userRoles.roleId, targetRole.id),
            isNull(userRoles.revokedAt),
          ),
        )
        .limit(1);

      if (existingActive) {
        return {
          assigned: true as const,
          roleKey: input.roleKey,
          targetUserId: input.targetUserId,
          alreadyAssigned: true,
        };
      }

      await tx.insert(userRoles).values({
        userId: input.targetUserId,
        roleId: targetRole.id,
        assignedAt: now,
        assignedByUserId: actorSession.userId,
      });

      await tx.insert(roleAssignmentHistory).values({
        actorUserId: actorSession.userId,
        subjectUserId: input.targetUserId,
        roleId: targetRole.id,
        action: "grant",
        reason: cleanReason,
        createdAt: now,
      });

      // If assigning a staff role and the target lacks a verified MFA factor, ensure mandatory MFA is flagged!
      if (isStaffRoleKey(input.roleKey)) {
        const activeMfa = await tx
          .select({ id: mfaFactors.id })
          .from(mfaFactors)
          .where(and(eq(mfaFactors.userId, input.targetUserId), isNull(mfaFactors.revokedAt)))
          .limit(1);

        if (activeMfa.length === 0) {
          await tx.insert(mfaFactors).values({
            userId: input.targetUserId,
            method: "totp",
            secretEncrypted: null,
            keyVersion: null,
            verifiedAt: null,
            required: true,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      await recordAuditLog(tx, {
        category: "rbac.role.assigned",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: input.targetUserId,
        requestId: ctx.requestId,
        sourceContext: "api:rbac-assign",
        meta: {
          roleKey: input.roleKey,
          reason: cleanReason,
        },
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.rbac.role_assigned",
        outcome: "success",
        userId: actorSession.userId,
        sessionId: actorSession.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          roleKey: input.roleKey,
          targetUserId: input.targetUserId,
        },
      });

      return {
        assigned: true as const,
        roleKey: input.roleKey,
        targetUserId: input.targetUserId,
        alreadyAssigned: false,
      };
    });
  }

  /**
   * Transactionally revokes a role with Last-Owner Protection, anti-self-revocation, anti-escalation,
   * and IMMEDIATE revocation of staff sessions & pending MFA challenges!
   */
  async revokeRole(
    actorSession: ValidatedSessionContext,
    input: { targetUserId: string; roleKey: RoleKey; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{ revoked: true; roleKey: RoleKey; targetUserId: string; sessionsRevoked: number }> {
    await this.assertAuthorized(
      actorSession,
      { permission: "staff.roles.assign", requireStepUp: true },
      ctx,
      now,
    );

    if (actorSession.userId === input.targetUserId) {
      await this.recordDeniedAudit(actorSession.userId, ctx, "self_role_revocation", {
        permission: "staff.roles.assign",
      });
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_ROLE_MODIFICATION_FORBIDDEN",
        message: "Self-revocation of roles is forbidden.",
      });
    }

    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_AUDIT_REASON",
        message: "An audit reason (5-500 characters) is required for role revocation.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${RBAC_MUTATION_LOCK_CLASS}, ${RBAC_MUTATION_LOCK_OBJ})`,
      );

      const lockIds = [actorSession.userId, input.targetUserId].sort();
      for (const uid of lockIds) {
        await tx.select({ id: users.id }).from(users).where(eq(users.id, uid)).for("update");
      }

      const actorAuth = await this.getLiveAuthorizationSnapshot(tx, actorSession.userId);
      if (!actorAuth.permissions.has("staff.roles.assign")) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "INSUFFICIENT_PERMISSIONS",
          message: "You do not have permission to revoke roles.",
        });
      }

      const [targetRole] = await tx
        .select({ id: roles.id, key: roles.key })
        .from(roles)
        .where(eq(roles.key, input.roleKey))
        .limit(1);

      if (!targetRole) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "UNKNOWN_ROLE",
          message: "Requested role does not exist.",
        });
      }

      const actorIsOwner = actorAuth.roleKeys.includes(ROLE_KEYS.owner);
      const targetRank = ROLE_HIERARCHY_RANK[input.roleKey];
      if (!actorIsOwner && targetRank >= actorAuth.highestRank) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "PRIVILEGE_ESCALATION_DENIED",
          message: "Cannot revoke a role of equal or higher authority than your own.",
        });
      }

      // Strict Last-Owner Protection: lock all active owner assignments and refuse removing the last owner!
      if (input.roleKey === ROLE_KEYS.owner) {
        const activeOwners = await tx
          .select({ id: userRoles.id, userId: userRoles.userId })
          .from(userRoles)
          .where(and(eq(userRoles.roleId, targetRole.id), isNull(userRoles.revokedAt)))
          .for("update");

        if (activeOwners.length <= 1) {
          await recordAuditLog(tx, {
            category: "rbac.last_owner.protected",
            outcome: "denied",
            actorUserId: actorSession.userId,
            targetUserId: input.targetUserId,
            requestId: ctx.requestId,
            sourceContext: "api:rbac-revoke",
            meta: { roleKey: ROLE_KEYS.owner },
          });
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "LAST_OWNER_PROTECTED",
            message: "Cannot revoke the last remaining active platform Owner.",
          });
        }
      }

      const revokedRows = await tx
        .update(userRoles)
        .set({
          revokedAt: sql`GREATEST(now(), ${userRoles.assignedAt})`,
          revokedByUserId: actorSession.userId,
        })
        .where(
          and(
            eq(userRoles.userId, input.targetUserId),
            eq(userRoles.roleId, targetRole.id),
            isNull(userRoles.revokedAt),
          ),
        )
        .returning({ id: userRoles.id });

      if (revokedRows.length === 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ROLE_ASSIGNMENT_NOT_FOUND",
          message: "Target user does not currently hold that active role.",
        });
      }

      await tx.insert(roleAssignmentHistory).values({
        actorUserId: actorSession.userId,
        subjectUserId: input.targetUserId,
        roleId: targetRole.id,
        action: "revoke",
        reason: cleanReason,
        createdAt: now,
      });

      // Immediately revoke ALL active staff sessions (and pending MFA challenges) on staff role removal!
      let sessionsRevoked = 0;
      if (isStaffRoleKey(input.roleKey)) {
        const remainingStaff = await tx
          .select({ id: userRoles.id })
          .from(userRoles)
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(
            and(
              eq(userRoles.userId, input.targetUserId),
              isNull(userRoles.revokedAt),
              inArray(roles.key, [...STAFF_ROLE_KEYS]),
            ),
          )
          .limit(1);

        const revokedSessions = await tx
          .update(sessions)
          .set({
            revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
            revokedReason: "staff_role_revoked",
          })
          .where(
            remainingStaff.length === 0
              ? and(eq(sessions.userId, input.targetUserId), isNull(sessions.revokedAt))
              : and(
                  eq(sessions.userId, input.targetUserId),
                  eq(sessions.sessionPrivilegeTier, "staff"),
                  isNull(sessions.revokedAt),
                ),
          )
          .returning({ id: sessions.id });

        sessionsRevoked = revokedSessions.length;

        // Also revoke any in-flight MFA challenges and active investigation grants for the demoted account.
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

        await tx
          .update(investigationAccessGrants)
          .set({
            revokedAt: sql`GREATEST(now(), ${investigationAccessGrants.createdAt})`,
            revokedByUserId: actorSession.userId,
          })
          .where(
            and(
              eq(investigationAccessGrants.granteeUserId, input.targetUserId),
              isNull(investigationAccessGrants.revokedAt),
            ),
          );
      }

      await recordAuditLog(tx, {
        category: "rbac.role.revoked",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: input.targetUserId,
        requestId: ctx.requestId,
        sourceContext: "api:rbac-revoke",
        meta: {
          roleKey: input.roleKey,
          reason: cleanReason,
          sessionsRevoked,
        },
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.rbac.role_revoked",
        outcome: "success",
        userId: actorSession.userId,
        sessionId: actorSession.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          roleKey: input.roleKey,
          targetUserId: input.targetUserId,
          sessionsRevoked,
        },
      });

      return {
        revoked: true as const,
        roleKey: input.roleKey,
        targetUserId: input.targetUserId,
        sessionsRevoked,
      };
    });
  }

  /**
   * Creates a time-boxed, target-bound, purpose-documented case investigation access grant.
   * Security invariant: an investigator may NEVER independently grant themselves access to
   * sensitive data, nor create an unrestricted wildcard grant (`targetUserId` is mandatory).
   */
  async createInvestigationGrant(
    actorSession: ValidatedSessionContext,
    input: {
      caseRef: string;
      granteeUserId: string;
      targetUserId: string;
      targetConversationId?: string;
      resourceScope: InvestigationResourceScope;
      purpose: string;
      ttlMinutes: number;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{ id: string; expiresAt: string }> {
    const actorAuth = await this.assertAuthorized(
      actorSession,
      { permission: "incidents.manage", requireStepUp: true },
      ctx,
      now,
    );

    if (actorSession.userId === input.granteeUserId) {
      await this.recordDeniedAudit(actorSession.userId, ctx, "self_investigation_grant", {
        permission: "incidents.manage",
        investigationScope: input.resourceScope,
        targetUserId: input.targetUserId,
      });
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_INVESTIGATION_GRANT_FORBIDDEN",
        message:
          "Independent self-granting of sensitive investigation access is forbidden. Another authorised approver must issue the case grant.",
      });
    }

    if (input.granteeUserId === input.targetUserId) {
      await this.recordDeniedAudit(actorSession.userId, ctx, "self_target_investigation_grant", {
        permission: "incidents.manage",
        investigationScope: input.resourceScope,
        targetUserId: input.targetUserId,
      });
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_TARGET_INVESTIGATION_FORBIDDEN",
        message: "An investigator cannot be granted investigation access targeting themselves.",
      });
    }

    const cleanCaseRef = input.caseRef.trim();
    const boundedMinutes = Math.max(5, Math.min(1_440, Math.floor(input.ttlMinutes)));
    const expiresAt = new Date(now.getTime() + boundedMinutes * 60_000);

    return withTransaction(this.dbHandle.db, async (tx) => {
      // Grantee must be an active staff account; target must be a real account.
      const granteeAuth = await this.getLiveAuthorizationSnapshot(tx, input.granteeUserId);
      if (!granteeAuth.isStaff) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_INVESTIGATION_GRANTEE",
          message: "Investigation access grants may only be issued to active staff accounts.",
        });
      }

      const [targetAccount] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.targetUserId))
        .limit(1);
      if (!targetAccount) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_USER_NOT_FOUND",
          message: "Target account for investigation access grant was not found.",
        });
      }

      // Staff hierarchy protection: investigating another staff account requires super_admin issuer
      const targetAuth = await this.getLiveAuthorizationSnapshot(tx, input.targetUserId);
      if (targetAuth.isStaff && !actorAuth.roleKeys.includes("super_admin")) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "STAFF_HIERARCHY_VIOLATION",
          message:
            "Only a super_admin may issue an investigation access grant targeting a staff account.",
        });
      }

      const boundConversationId: string | null = input.targetConversationId ?? null;
      if (input.resourceScope === "private_messages") {
        if (!boundConversationId) {
          throw new AuthApiError({
            statusCode: HttpStatus.BAD_REQUEST,
            code: "INVESTIGATION_CONVERSATION_REQUIRED",
            message:
              "private_messages investigation grants must explicitly bind a targetConversationId.",
          });
        }

        // Verify an active moderation case exists for caseRef
        const [activeCase] = await tx
          .select({
            id: moderationCases.id,
            status: moderationCases.status,
            subjectUserId: moderationCases.subjectUserId,
          })
          .from(moderationCases)
          .where(eq(moderationCases.caseRef, cleanCaseRef))
          .limit(1);

        const activeStatuses = new Set(["open", "triaging", "under_review", "escalated"]);
        if (!activeCase || !activeStatuses.has(activeCase.status)) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "INVESTIGATION_CASE_REQUIRED",
            message:
              "private_messages investigation grants require an active, open moderation case reference.",
          });
        }

        // Verify conversation exists and targetUserId is a participant
        const [conv] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.id, boundConversationId))
          .limit(1);
        if (!conv) {
          throw new AuthApiError({
            statusCode: HttpStatus.NOT_FOUND,
            code: "CONVERSATION_NOT_FOUND",
            message: "Target conversation for investigation grant was not found.",
          });
        }

        const [targetParticipant] = await tx
          .select({ userId: conversationParticipants.userId })
          .from(conversationParticipants)
          .where(
            and(
              eq(conversationParticipants.conversationId, boundConversationId),
              eq(conversationParticipants.userId, input.targetUserId),
            ),
          )
          .limit(1);
        if (!targetParticipant) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "GRANT_TARGET_MISMATCH",
            message: "Target user is not a participant of the bound conversation.",
          });
        }

        // Verify case is actually related to this conversation or target user
        const caseReports = await tx
          .select({
            resourceType: moderationReports.targetResourceType,
            resourceId: moderationReports.targetResourceId,
            targetUserId: moderationReports.targetUserId,
          })
          .from(moderationReports)
          .where(eq(moderationReports.caseId, activeCase.id))
          .limit(50);

        let caseBoundToConversation = false;
        for (const rep of caseReports) {
          if (
            (rep.resourceType === "conversation" || rep.resourceType === "group_chat") &&
            rep.resourceId === boundConversationId
          ) {
            caseBoundToConversation = true;
            break;
          }
          if (rep.resourceType === "message" && rep.resourceId) {
            const [msgMatch] = await tx
              .select({ id: messages.id })
              .from(messages)
              .where(
                and(
                  eq(messages.id, rep.resourceId),
                  eq(messages.conversationId, boundConversationId),
                ),
              )
              .limit(1);
            if (msgMatch) {
              caseBoundToConversation = true;
              break;
            }
          }
        }

        const caseBoundToSubject =
          activeCase.subjectUserId === input.targetUserId ||
          caseReports.some((r) => r.targetUserId === input.targetUserId);

        if (!caseBoundToConversation && !caseBoundToSubject) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "INVESTIGATION_CASE_UNRELATED",
            message:
              "Active moderation case is not associated with the target user or conversation.",
          });
        }
      }

      const [created] = await tx
        .insert(investigationAccessGrants)
        .values({
          caseRef: cleanCaseRef,
          granteeUserId: input.granteeUserId,
          grantedByUserId: actorSession.userId,
          targetUserId: input.targetUserId,
          targetConversationId: boundConversationId,
          resourceScope: input.resourceScope,
          purpose: input.purpose.trim(),
          createdAt: now,
          expiresAt,
        })
        .returning({
          id: investigationAccessGrants.id,
          expiresAt: investigationAccessGrants.expiresAt,
        });

      await recordAuditLog(tx, {
        category: "rbac.investigation_grant.created",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: input.granteeUserId,
        requestId: ctx.requestId,
        sourceContext: "api:rbac-investigation-grant",
        meta: {
          grantId: created!.id,
          caseRef: cleanCaseRef,
          resourceScope: input.resourceScope,
          subjectUserId: input.targetUserId,
          targetConversationId: boundConversationId,
          ttlMinutes: boundedMinutes,
        },
      });

      return { id: created!.id, expiresAt: created!.expiresAt.toISOString() };
    });
  }

  async revokeInvestigationGrant(
    actorSession: ValidatedSessionContext,
    grantId: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ): Promise<{ revoked: true; grantId: string }> {
    await this.assertAuthorized(
      actorSession,
      { permission: "incidents.manage", requireStepUp: true },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const updated = await tx
        .update(investigationAccessGrants)
        .set({
          revokedAt: sql`GREATEST(now(), ${investigationAccessGrants.createdAt})`,
          revokedByUserId: actorSession.userId,
        })
        .where(
          and(
            eq(investigationAccessGrants.id, grantId),
            isNull(investigationAccessGrants.revokedAt),
          ),
        )
        .returning({
          id: investigationAccessGrants.id,
          granteeUserId: investigationAccessGrants.granteeUserId,
        });

      if (updated.length !== 1) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "INVESTIGATION_GRANT_NOT_FOUND",
          message: "Active investigation access grant not found.",
        });
      }

      await recordAuditLog(tx, {
        category: "rbac.investigation_grant.revoked",
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: updated[0]!.granteeUserId,
        requestId: ctx.requestId,
        sourceContext: "api:rbac-investigation-grant-revoke",
        meta: { grantId },
      });

      return { revoked: true as const, grantId };
    });
  }

  private async recordDeniedAudit(
    actorUserId: string,
    ctx: RbacRequestContext,
    reason: string,
    requirement: AuthorizationRequirement,
  ): Promise<void> {
    await recordAuditLog(this.dbHandle.db, {
      category: "rbac.authorization.denied",
      outcome: "denied",
      actorUserId,
      requestId: ctx.requestId,
      sourceContext: "api:rbac-guard",
      meta: {
        reason,
        permission: requirement.permission ?? "staff_access",
        investigationScope: requirement.investigationScope ?? null,
      },
    }).catch(() => {});
  }
}
