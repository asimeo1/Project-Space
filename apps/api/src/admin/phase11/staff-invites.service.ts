import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  hashTokenSha256,
  investigationAccessGrants,
  mfaChallenges,
  mfaFactors,
  roleAssignmentHistory,
  rolePermissions,
  roles,
  sessions,
  staffInvites,
  userAgeState,
  userEmails,
  userRoles,
  users,
} from "@retro-social/db";
import {
  and,
  count,
  desc,
  enqueueOutboxEvent,
  eq,
  gt,
  inArray,
  isNull,
  isStaffRoleKey,
  maskEmailAddress,
  recordAuditLog,
  recordSecurityEvent,
  ROLE_HIERARCHY_RANK,
  ROLE_KEYS,
  sql,
  STAFF_ROLE_KEYS,
  withTransaction,
  type DbHandle,
  type PermissionKey,
  type RoleKey,
  type Tx,
} from "@retro-social/db/client";
import { AuthApiError } from "../../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import {
  RBAC_MUTATION_LOCK_CLASS,
  RBAC_MUTATION_LOCK_OBJ,
  RbacService,
  type RbacRequestContext,
} from "../../rbac/rbac.service.js";
import {
  badRequest,
  clampLimit,
  clampOffset,
  conflict,
  forbidden,
  isoOrNull,
  notFound,
} from "./phase11-common.js";

export const STAFF_INVITE_DEFAULT_TTL_HOURS = 72;
export const STAFF_INVITE_MAX_TTL_HOURS = 72;

export interface StaffAccessRevocationResult {
  sessionsRevoked: number;
  mfaChallengesRevoked: number;
  investigationGrantsRevoked: number;
  invitesRevoked: number;
}

/**
 * Transaction-scoped revocation of every artifact that could keep a demoted/suspended/MFA-reset
 * staff account privileged: ALL active sessions, in-flight MFA challenges, active investigation
 * grants issued TO the account, and still-pending staff invites for its email addresses.
 *
 * Mirrors `RbacService.revokeRole` (sessions + challenges + grants) and is reused by
 * `AdminPortalService.forceMfaReenrol`. Account suspension already revokes standard sessions
 * through `AccountEnforcementService`.
 */
export async function revokeStaffAccessArtifactsInTx(
  tx: Tx,
  input: { targetUserId: string; actorUserId: string; sessionRevokedReason: string },
): Promise<StaffAccessRevocationResult> {
  const revokedSessions = await tx
    .update(sessions)
    .set({
      revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
      revokedReason: input.sessionRevokedReason,
    })
    .where(and(eq(sessions.userId, input.targetUserId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });

  const revokedChallenges = await tx
    .update(mfaChallenges)
    .set({ revokedAt: sql`GREATEST(now(), ${mfaChallenges.createdAt})` })
    .where(
      and(
        eq(mfaChallenges.userId, input.targetUserId),
        isNull(mfaChallenges.consumedAt),
        isNull(mfaChallenges.revokedAt),
      ),
    )
    .returning({ id: mfaChallenges.id });

  const revokedGrants = await tx
    .update(investigationAccessGrants)
    .set({
      revokedAt: sql`GREATEST(now(), ${investigationAccessGrants.createdAt})`,
      revokedByUserId: input.actorUserId,
    })
    .where(
      and(
        eq(investigationAccessGrants.granteeUserId, input.targetUserId),
        isNull(investigationAccessGrants.revokedAt),
      ),
    )
    .returning({ id: investigationAccessGrants.id });

  const emailRows = await tx
    .select({ emailNormalized: userEmails.emailNormalized })
    .from(userEmails)
    .where(eq(userEmails.userId, input.targetUserId));
  let invitesRevoked = 0;
  if (emailRows.length > 0) {
    const revokedInvites = await tx
      .update(staffInvites)
      .set({
        revokedAt: sql`GREATEST(now(), ${staffInvites.createdAt})`,
        revokedByUserId: input.actorUserId,
      })
      .where(
        and(
          inArray(
            staffInvites.emailNormalized,
            emailRows.map((r) => r.emailNormalized),
          ),
          isNull(staffInvites.acceptedAt),
          isNull(staffInvites.revokedAt),
        ),
      )
      .returning({ id: staffInvites.id });
    invitesRevoked = revokedInvites.length;
  }

  return {
    sessionsRevoked: revokedSessions.length,
    mfaChallengesRevoked: revokedChallenges.length,
    investigationGrantsRevoked: revokedGrants.length,
    invitesRevoked,
  };
}

type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

function deriveInviteStatus(
  row: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date,
): InviteStatus {
  if (row.acceptedAt) return "accepted";
  if (row.revokedAt) return "revoked";
  return row.expiresAt.getTime() <= now.getTime() ? "expired" : "pending";
}

const INVALID_INVITE_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.BAD_REQUEST,
    code: "INVALID_OR_EXPIRED_STAFF_INVITE",
    message: "This staff invitation is invalid, expired, revoked, or already used.",
  });

/**
 * Phase 11 staff invitations (`/v1/admin/staff-invites/*` + authenticated accept).
 *
 * - Raw tokens are 256-bit random, returned ONCE to the inviter for manual hand-off, and persisted
 *   only as a SHA-256 digest. Invites are single-use and expire within 72 hours.
 * - Role assignment is hierarchy-bound exactly like `RbacService.assignRole` (no self-invite, no
 *   equal/higher rank, only an Owner may invite an Owner, cannot grant permissions the inviter lacks).
 * - Accepting an invite requires an authenticated invitee owning the verified invited address. It
 *   grants the role together with a REQUIRED, UNVERIFIED MFA factor (staff access stays inactive
 *   until MFA is verified), revokes the invitee's sessions, and never sets a password.
 */
export class StaffInvitesService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async createInvite(
    actor: ValidatedSessionContext,
    input: { email: string; roleKey: RoleKey; ttlHours?: number; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    const actorAuth = await this.rbacService.assertAuthorized(
      actor,
      { permission: "staff.invite", requireStepUp: true },
      ctx,
      now,
    );

    const emailNormalized = input.email.trim().toLowerCase();
    if (
      emailNormalized.length < 5 ||
      emailNormalized.length > 254 ||
      !/^[^@\s]+@[^@\s]+$/.test(emailNormalized)
    ) {
      throw badRequest("INVALID_INVITE_EMAIL", "A valid invitee email address is required.");
    }
    if (!isStaffRoleKey(input.roleKey)) {
      throw badRequest("INVALID_INVITE_ROLE", "Invitations may only target staff roles.");
    }
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 500) {
      throw badRequest(
        "INVALID_AUDIT_REASON",
        "A documented reason (5-500 characters) is required.",
      );
    }
    const ttlHours = Math.max(
      1,
      Math.min(
        STAFF_INVITE_MAX_TTL_HOURS,
        Math.floor(input.ttlHours ?? STAFF_INVITE_DEFAULT_TTL_HOURS),
      ),
    );

    // Hierarchy / anti-escalation (mirrors RbacService.assignRole).
    const actorIsOwner = actorAuth.roleKeys.includes(ROLE_KEYS.owner);
    if (input.roleKey === ROLE_KEYS.owner && !actorIsOwner) {
      throw forbidden(
        "PRIVILEGE_ESCALATION_DENIED",
        "Only an active Owner may invite the Owner role.",
      );
    }
    if (!actorIsOwner && ROLE_HIERARCHY_RANK[input.roleKey] >= actorAuth.highestRank) {
      throw forbidden(
        "PRIVILEGE_ESCALATION_DENIED",
        "Cannot invite a role of equal or higher authority than your own.",
      );
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = hashTokenSha256(rawToken);
    const expiresAt = new Date(now.getTime() + ttlHours * 3_600_000);

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [role] = await tx
        .select({ id: roles.id, key: roles.key })
        .from(roles)
        .where(eq(roles.key, input.roleKey))
        .limit(1);
      if (!role) throw badRequest("UNKNOWN_ROLE", "Requested role does not exist.");

      const rolePerms = await tx
        .select({ permissionKey: rolePermissions.permissionKey })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, role.id));
      for (const rp of rolePerms) {
        if (!actorAuth.permissions.has(rp.permissionKey as PermissionKey)) {
          throw forbidden(
            "PRIVILEGE_ESCALATION_DENIED",
            "Cannot invite a role containing permissions you do not possess.",
          );
        }
      }

      // Anti-self: the inviter can never invite one of their own addresses.
      const [ownAddress] = await tx
        .select({ id: userEmails.id })
        .from(userEmails)
        .where(
          and(eq(userEmails.userId, actor.userId), eq(userEmails.emailNormalized, emailNormalized)),
        )
        .limit(1);
      if (ownAddress) {
        throw forbidden("SELF_INVITE_FORBIDDEN", "You cannot invite your own account.");
      }

      // Refuse when the address already belongs to an active staff account.
      const [existingStaff] = await tx
        .select({ userId: userEmails.userId })
        .from(userEmails)
        .innerJoin(userRoles, eq(userRoles.userId, userEmails.userId))
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(
          and(
            eq(userEmails.emailNormalized, emailNormalized),
            isNull(userRoles.revokedAt),
            inArray(roles.key, [...STAFF_ROLE_KEYS]),
          ),
        )
        .limit(1);
      if (existingStaff) {
        throw conflict("ACCOUNT_ALREADY_STAFF", "That address already belongs to a staff account.");
      }

      const [pending] = await tx
        .select({ id: staffInvites.id })
        .from(staffInvites)
        .where(
          and(
            eq(staffInvites.emailNormalized, emailNormalized),
            isNull(staffInvites.acceptedAt),
            isNull(staffInvites.revokedAt),
            gt(staffInvites.expiresAt, now),
          ),
        )
        .limit(1);
      if (pending) {
        throw conflict(
          "STAFF_INVITE_ALREADY_PENDING",
          "A pending invitation already exists for that address; revoke it first.",
        );
      }

      const [invite] = await tx
        .insert(staffInvites)
        .values({
          emailNormalized,
          roleId: role.id,
          tokenHash,
          expiresAt,
          invitedByUserId: actor.userId,
          createdAt: now,
        })
        .returning({ id: staffInvites.id });

      await enqueueOutboxEvent(tx, {
        eventType: "admin.staff_invite.created",
        idempotencyKey: `staff-invite-created:${invite!.id}`,
        payload: {
          inviteId: invite!.id,
          roleKey: input.roleKey,
          expiresAt: expiresAt.toISOString(),
          deliveryScope: "manual_handoff_only",
        },
      });
      await recordAuditLog(tx, {
        category: "admin.staff_invite.created",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.staff_invites",
        meta: {
          inviteId: invite!.id,
          roleKey: input.roleKey,
          inviteeMasked: maskEmailAddress(emailNormalized),
          expiresAt: expiresAt.toISOString(),
          reason,
        },
      });

      return {
        id: invite!.id,
        emailNormalized,
        roleKey: input.roleKey,
        expiresAt: expiresAt.toISOString(),
        inviteToken: rawToken,
        tokenDelivery: "returned_once_for_manual_handoff" as const,
        singleUse: true as const,
      };
    });
  }

  async listInvites(
    actor: ValidatedSessionContext,
    filters: { status?: "pending" | "all"; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "staff.invite", requireStepUp: true },
      ctx,
      now,
    );
    const limit = clampLimit(filters.limit, 25, 100);
    const offset = clampOffset(filters.offset);
    const pendingOnly = (filters.status ?? "pending") === "pending";
    const where = pendingOnly
      ? and(
          isNull(staffInvites.acceptedAt),
          isNull(staffInvites.revokedAt),
          gt(staffInvites.expiresAt, now),
        )
      : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(staffInvites)
      .where(where);
    const rows = await this.dbHandle.db
      .select({
        id: staffInvites.id,
        emailNormalized: staffInvites.emailNormalized,
        roleKey: roles.key,
        expiresAt: staffInvites.expiresAt,
        acceptedAt: staffInvites.acceptedAt,
        revokedAt: staffInvites.revokedAt,
        invitedByUserId: staffInvites.invitedByUserId,
        createdAt: staffInvites.createdAt,
      })
      .from(staffInvites)
      .innerJoin(roles, eq(staffInvites.roleId, roles.id))
      .where(where)
      .orderBy(desc(staffInvites.createdAt), desc(staffInvites.id))
      .limit(limit)
      .offset(offset);

    return {
      total: Number(totalRow?.cnt ?? 0),
      limit,
      offset,
      items: rows.map((r) => ({
        id: r.id,
        emailNormalized: r.emailNormalized,
        roleKey: r.roleKey,
        status: deriveInviteStatus(r, now),
        expiresAt: r.expiresAt.toISOString(),
        acceptedAt: isoOrNull(r.acceptedAt),
        revokedAt: isoOrNull(r.revokedAt),
        invitedByUserId: r.invitedByUserId,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async revokeInvite(
    actor: ValidatedSessionContext,
    inviteId: string,
    input: { reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "staff.invite", requireStepUp: true },
      ctx,
      now,
    );
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 500) {
      throw badRequest(
        "INVALID_AUDIT_REASON",
        "A documented reason (5-500 characters) is required.",
      );
    }
    return withTransaction(this.dbHandle.db, async (tx) => {
      const revoked = await tx
        .update(staffInvites)
        .set({
          revokedAt: sql`GREATEST(${now.toISOString()}::timestamptz, ${staffInvites.createdAt})`,
          revokedByUserId: actor.userId,
        })
        .where(
          and(
            eq(staffInvites.id, inviteId),
            isNull(staffInvites.acceptedAt),
            isNull(staffInvites.revokedAt),
          ),
        )
        .returning({ id: staffInvites.id });
      if (revoked.length === 0) {
        const [exists] = await tx
          .select({ id: staffInvites.id })
          .from(staffInvites)
          .where(eq(staffInvites.id, inviteId))
          .limit(1);
        if (!exists) throw notFound("STAFF_INVITE_NOT_FOUND", "Invitation not found.");
        throw conflict(
          "STAFF_INVITE_NOT_PENDING",
          "Only unaccepted, unrevoked invitations can be revoked.",
        );
      }
      await recordAuditLog(tx, {
        category: "admin.staff_invite.revoked",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.staff_invites",
        meta: { inviteId, reason },
      });
      return { id: inviteId, revoked: true as const };
    });
  }

  /**
   * Local accept flow (authenticated invitee). Consumes a valid single-use token ONLY when ALL of the
   * following hold inside one transaction (any failure rolls back, leaving the token unconsumed):
   *
   * - the caller is signed in (ordinary `user` session) and owns a VERIFIED email equal to the
   *   invited address (token possession alone never links an account — hand-off is manual);
   * - the account is eligible (not deleted/suspended/terminated/age-restricted, 16+ adult age band,
   *   no manual age lock) and does not already hold a staff role;
   * - the original inviter is STILL an eligible staff member who holds `staff.invite`, the same
   *   hierarchy rules as `createInvite`/`RbacService.assignRole` still pass against the inviter's
   *   LIVE authority (a demoted/suspended inviter cannot be laundered through an old invite);
   *
   * On success the role is granted and a REQUIRED, UNVERIFIED MFA factor is created (identical to
   * `RbacService.assignRole`). Staff privileges stay inactive until MFA is enrolled and verified:
   * `RbacService.assertAuthorized` requires a `staff`-tier, MFA-verified session, the login
   * eligibility gate denies staff accounts until MFA is satisfied, and every pre-existing session of
   * the invitee is revoked here. No account is created and no password is set by this flow;
   * public registration remains governed by its own gate.
   */
  async acceptInvite(
    rawToken: string,
    ctx: RbacRequestContext,
    session: ValidatedSessionContext | undefined,
    now: Date = new Date(),
  ) {
    if (!session) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTHENTICATION_REQUIRED",
        message: "Sign in to the account that received the invitation before accepting it.",
      });
    }
    const tokenHash = hashTokenSha256(rawToken);

    let result: { inviteId: string; roleKey: RoleKey };
    try {
      result = await withTransaction(this.dbHandle.db, async (tx) => {
        // Serialize against concurrent RBAC mutations (same lock as RbacService.assignRole/revokeRole).
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${RBAC_MUTATION_LOCK_CLASS}, ${RBAC_MUTATION_LOCK_OBJ})`,
        );

        const [invite] = await tx
          .select({
            id: staffInvites.id,
            emailNormalized: staffInvites.emailNormalized,
            roleId: staffInvites.roleId,
            invitedByUserId: staffInvites.invitedByUserId,
          })
          .from(staffInvites)
          .where(
            and(
              eq(staffInvites.tokenHash, tokenHash),
              isNull(staffInvites.acceptedAt),
              isNull(staffInvites.revokedAt),
              gt(staffInvites.expiresAt, now),
            ),
          )
          .limit(1)
          .for("update");
        if (!invite || !invite.invitedByUserId) throw INVALID_INVITE_ERROR();
        if (invite.invitedByUserId === session.userId) {
          throw forbidden("SELF_INVITE_FORBIDDEN", "You cannot accept an invitation you issued.");
        }

        const lockIds = [session.userId, invite.invitedByUserId].sort();
        for (const uid of lockIds) {
          await tx.select({ id: users.id }).from(users).where(eq(users.id, uid)).for("update");
        }

        const [role] = await tx
          .select({ id: roles.id, key: roles.key })
          .from(roles)
          .where(eq(roles.id, invite.roleId))
          .limit(1);
        if (!role || !isStaffRoleKey(role.key as RoleKey)) {
          throw badRequest("INVALID_INVITE_ROLE", "Invitations may only target staff roles.");
        }
        const roleKey = role.key as RoleKey;

        // Invitee must own the invited address as a VERIFIED email.
        const [ownedEmail] = await tx
          .select({ id: userEmails.id })
          .from(userEmails)
          .where(
            and(
              eq(userEmails.userId, session.userId),
              eq(userEmails.emailNormalized, invite.emailNormalized),
              sql`${userEmails.verifiedAt} is not null`,
            ),
          )
          .limit(1);
        if (!ownedEmail) {
          throw forbidden(
            "STAFF_INVITE_ACCOUNT_MISMATCH",
            "This invitation was issued to a different, or an unverified, email address.",
          );
        }

        const assertEligibleAccount = async (userId: string, code: string) => {
          const [u] = await tx
            .select({
              accountStatus: users.accountStatus,
              deletedAt: users.deletedAt,
            })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);
          if (
            !u ||
            u.deletedAt !== null ||
            ["deleted", "terminated", "suspended", "age_restricted"].includes(u.accountStatus)
          ) {
            throw forbidden(code, "Account is not eligible for this staff invitation.");
          }
        };
        await assertEligibleAccount(session.userId, "TARGET_USER_NOT_ELIGIBLE");
        await assertEligibleAccount(invite.invitedByUserId, "INVITER_NOT_ELIGIBLE");

        // Staff must be 16+ adult-band with no manual age lock (never bypass age eligibility).
        const [ageRow] = await tx
          .select({
            ageEligibility: userAgeState.ageEligibility,
            ageBand: userAgeState.ageBand,
            manualAgeLock: userAgeState.manualAgeLock,
          })
          .from(userAgeState)
          .where(eq(userAgeState.userId, session.userId))
          .limit(1);
        if (
          !ageRow ||
          ageRow.manualAgeLock ||
          ageRow.ageEligibility !== "eligible_16_plus" ||
          ageRow.ageBand !== "adult"
        ) {
          throw forbidden(
            "AGE_ELIGIBILITY_REQUIRED",
            "Staff role assignment cannot bypass account age eligibility requirements.",
          );
        }

        // An account that already holds any active staff role cannot be re-onboarded via invite.
        const [existingStaff] = await tx
          .select({ id: userRoles.id })
          .from(userRoles)
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(
            and(
              eq(userRoles.userId, session.userId),
              isNull(userRoles.revokedAt),
              inArray(roles.key, [...STAFF_ROLE_KEYS]),
            ),
          )
          .limit(1);
        if (existingStaff) {
          throw conflict("ACCOUNT_ALREADY_STAFF", "This account already holds a staff role.");
        }

        // Re-validate hierarchy against the inviter's LIVE authority (anti-escalation preserved).
        const inviterAuth = await this.rbacService.getLiveAuthorizationSnapshot(
          tx,
          invite.invitedByUserId,
        );
        if (!inviterAuth.isStaff || !inviterAuth.permissions.has("staff.invite")) {
          throw forbidden(
            "INVITER_AUTHORITY_LOST",
            "The inviter no longer holds authority to issue staff invitations.",
          );
        }
        const inviterIsOwner = inviterAuth.roleKeys.includes(ROLE_KEYS.owner);
        if (roleKey === ROLE_KEYS.owner && !inviterIsOwner) {
          throw forbidden(
            "PRIVILEGE_ESCALATION_DENIED",
            "Only an active Owner may invite the Owner role.",
          );
        }
        if (!inviterIsOwner && ROLE_HIERARCHY_RANK[roleKey] >= inviterAuth.highestRank) {
          throw forbidden(
            "PRIVILEGE_ESCALATION_DENIED",
            "Cannot invite a role of equal or higher authority than the inviter's own.",
          );
        }
        const rolePerms = await tx
          .select({ permissionKey: rolePermissions.permissionKey })
          .from(rolePermissions)
          .where(eq(rolePermissions.roleId, role.id));
        for (const rp of rolePerms) {
          if (!inviterAuth.permissions.has(rp.permissionKey as PermissionKey)) {
            throw forbidden(
              "PRIVILEGE_ESCALATION_DENIED",
              "Cannot invite a role containing permissions the inviter does not possess.",
            );
          }
        }

        // Single-use consumption (guarded UPDATE; the FOR UPDATE lock above already serialises).
        const consumed = await tx
          .update(staffInvites)
          .set({
            acceptedAt: sql`GREATEST(${now.toISOString()}::timestamptz, ${staffInvites.createdAt})`,
          })
          .where(
            and(
              eq(staffInvites.id, invite.id),
              isNull(staffInvites.acceptedAt),
              isNull(staffInvites.revokedAt),
              gt(staffInvites.expiresAt, now),
            ),
          )
          .returning({ id: staffInvites.id });
        if (consumed.length === 0) throw INVALID_INVITE_ERROR();

        await tx.insert(userRoles).values({
          userId: session.userId,
          roleId: role.id,
          assignedAt: now,
          assignedByUserId: invite.invitedByUserId,
        });
        await tx.insert(roleAssignmentHistory).values({
          actorUserId: invite.invitedByUserId,
          subjectUserId: session.userId,
          roleId: role.id,
          action: "grant",
          reason: "Staff invitation accepted by invitee (MFA enrolment pending).",
          createdAt: now,
        });

        // Mandatory MFA gate: same as RbacService.assignRole — required, UNVERIFIED factor when none.
        const activeMfa = await tx
          .select({ id: mfaFactors.id })
          .from(mfaFactors)
          .where(and(eq(mfaFactors.userId, session.userId), isNull(mfaFactors.revokedAt)))
          .limit(1);
        if (activeMfa.length === 0) {
          await tx.insert(mfaFactors).values({
            userId: session.userId,
            method: "totp",
            secretEncrypted: null,
            keyVersion: null,
            verifiedAt: null,
            required: true,
            createdAt: now,
            updatedAt: now,
          });
        }

        // Force a fresh sign-in through the staff MFA path; no pre-existing session survives.
        await tx
          .update(sessions)
          .set({
            revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
            revokedReason: "staff_invite_accepted_reauth_required",
          })
          .where(and(eq(sessions.userId, session.userId), isNull(sessions.revokedAt)));

        await recordAuditLog(tx, {
          category: "admin.staff_invite.accepted",
          outcome: "success",
          actorUserId: session.userId,
          targetUserId: session.userId,
          requestId: ctx.requestId,
          sourceContext: "admin.phase11.staff_invites",
          meta: {
            inviteId: invite.id,
            roleKey,
            invitedByUserId: invite.invitedByUserId,
            mfaEnrolmentRequired: true,
          },
        });
        await recordSecurityEvent(tx, {
          category: "auth.staff_invite.accepted",
          outcome: "success",
          userId: session.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: { inviteId: invite.id, roleKey },
        });

        return { inviteId: invite.id, roleKey };
      });
    } catch (err) {
      await recordSecurityEvent(this.dbHandle.db, {
        category: "auth.staff_invite.rejected",
        outcome: "denied",
        userId: session.userId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: { reason: err instanceof AuthApiError ? err.code : "unexpected" },
      }).catch(() => undefined);
      throw err;
    }

    return {
      accepted: true as const,
      inviteId: result.inviteId,
      roleKey: result.roleKey,
      roleGranted: true as const,
      staffAccessActive: false as const,
      mfaEnrolmentRequired: true as const,
      nextStep: "mfa_enrolment_required" as const,
      sessionsRevoked: true as const,
      passwordSet: false as const,
      message:
        "Invitation accepted. Sign in again and enrol multi-factor authentication; staff access stays inactive until your MFA factor is verified.",
    };
  }
}
