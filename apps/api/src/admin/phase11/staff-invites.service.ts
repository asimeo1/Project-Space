import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  hashTokenSha256,
  investigationAccessGrants,
  mfaChallenges,
  rolePermissions,
  roles,
  sessions,
  staffInvites,
  userEmails,
  userRoles,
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
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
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
 * Phase 11 staff invitations (`/v1/admin/staff-invites/*` + public accept stub).
 *
 * - Raw tokens are 256-bit random, returned ONCE to the inviter for manual hand-off, and persisted
 *   only as a SHA-256 digest. Invites are single-use and expire within 72 hours.
 * - Role assignment is hierarchy-bound exactly like `RbacService.assignRole` (no self-invite, no
 *   equal/higher rank, only an Owner may invite an Owner, cannot grant permissions the inviter lacks).
 * - Accepting an invite NEVER grants a role or sets a password. It consumes the token and directs
 *   the invitee to mandatory MFA enrolment; an authorised staff member completes role assignment
 *   afterwards through the normal `staff.roles.assign` path.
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
   * Public accept STUB: atomically consumes a valid single-use token (hash lookup only) and tells
   * the invitee MFA enrolment is required next. It deliberately does NOT grant the staff role,
   * create credentials, or set any password.
   */
  async acceptInvite(rawToken: string, ctx: RbacRequestContext, now: Date = new Date()) {
    const tokenHash = hashTokenSha256(rawToken);
    const result = await withTransaction(this.dbHandle.db, async (tx) => {
      const consumed = await tx
        .update(staffInvites)
        .set({
          acceptedAt: sql`GREATEST(${now.toISOString()}::timestamptz, ${staffInvites.createdAt})`,
        })
        .where(
          and(
            eq(staffInvites.tokenHash, tokenHash),
            isNull(staffInvites.acceptedAt),
            isNull(staffInvites.revokedAt),
            gt(staffInvites.expiresAt, now),
          ),
        )
        .returning({ id: staffInvites.id, roleId: staffInvites.roleId });

      const row = consumed[0];
      if (!row) return null;

      const [role] = await tx
        .select({ key: roles.key })
        .from(roles)
        .where(eq(roles.id, row.roleId))
        .limit(1);

      await recordSecurityEvent(tx, {
        category: "auth.staff_invite.accepted",
        outcome: "success",
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: { inviteId: row.id, roleKey: role?.key ?? null },
      });

      return { inviteId: row.id, roleKey: role?.key ?? null };
    });

    if (!result) {
      await recordSecurityEvent(this.dbHandle.db, {
        category: "auth.staff_invite.rejected",
        outcome: "denied",
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {},
      }).catch(() => undefined);
      throw INVALID_INVITE_ERROR();
    }

    return {
      accepted: true as const,
      inviteId: result.inviteId,
      roleKey: result.roleKey,
      nextStep: "mfa_enrolment_required" as const,
      roleGranted: false as const,
      passwordSet: false as const,
      message:
        "Invitation accepted. Create or sign in to your account and enrol multi-factor authentication; a staff administrator completes role assignment afterwards.",
    };
  }
}
