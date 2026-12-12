import { HttpStatus } from "@nestjs/common";
import {
  officialCreatorDesignations,
  roleAssignmentHistory,
  rolePermissions,
  roles,
  userAgeState,
  userRoles,
  users,
} from "@retro-social/db";
import {
  and,
  count,
  desc,
  eq,
  isNull,
  recordAuditLog,
  ROLE_KEYS,
  sql,
  withTransaction,
  type DbHandle,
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

/** Platform-controlled — NEVER accepted from clients. */
export const OFFICIAL_CREATOR_BADGE_SLUG = "official-creator-v1";
export const OFFICIAL_CREATOR_DISPLAY_LABEL = "Official Creator";

/**
 * Phase 11 official creator designations (`/v1/admin/creators/*`).
 *
 * `official_creator` is a PROMOTIONAL badge role with zero permissions. Designation never grants
 * staff access, investigation rights, or incident permissions; the service additionally refuses to
 * operate if the seeded role has ever been given any permission (fail-closed).
 */
export class CreatorsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async designate(
    actor: ValidatedSessionContext,
    input: { targetUserId: string; promotionalNotes?: string | null; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "creators.designate", requireStepUp: true },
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
    if (actor.userId === input.targetUserId) {
      throw forbidden("SELF_DESIGNATION_FORBIDDEN", "You cannot designate your own account.");
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select({
          id: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, input.targetUserId))
        .for("update");
      if (!target || target.deletedAt !== null || target.accountStatus !== "active") {
        throw notFound(
          "TARGET_USER_NOT_ELIGIBLE",
          "Target account does not exist or is not active.",
        );
      }

      const [age] = await tx
        .select({
          ageBand: userAgeState.ageBand,
          ageEligibility: userAgeState.ageEligibility,
          manualAgeLock: userAgeState.manualAgeLock,
        })
        .from(userAgeState)
        .where(eq(userAgeState.userId, input.targetUserId))
        .limit(1);
      if (
        !age ||
        age.manualAgeLock ||
        age.ageEligibility !== "eligible_16_plus" ||
        age.ageBand !== "adult"
      ) {
        throw forbidden(
          "AGE_ELIGIBILITY_REQUIRED",
          "Official creator designation requires a verified adult account.",
        );
      }

      const roleId = await this.requirePermissionlessCreatorRole(tx);

      const [existing] = await tx
        .select()
        .from(officialCreatorDesignations)
        .where(eq(officialCreatorDesignations.userId, input.targetUserId))
        .for("update");
      if (existing?.status === "active") {
        throw conflict("CREATOR_ALREADY_DESIGNATED", "Account is already an official creator.");
      }

      const notes = input.promotionalNotes?.trim() || null;
      let designationId: string;
      if (existing) {
        await tx
          .update(officialCreatorDesignations)
          .set({
            status: "active",
            displayLabel: OFFICIAL_CREATOR_DISPLAY_LABEL,
            badgeSlug: OFFICIAL_CREATOR_BADGE_SLUG,
            promotionalNotes: notes,
            designatedByUserId: actor.userId,
            designatedAt: now,
            revokedAt: null,
            revokedByUserId: null,
            updatedAt: now,
          })
          .where(eq(officialCreatorDesignations.id, existing.id));
        designationId = existing.id;
      } else {
        const [inserted] = await tx
          .insert(officialCreatorDesignations)
          .values({
            userId: input.targetUserId,
            displayLabel: OFFICIAL_CREATOR_DISPLAY_LABEL,
            badgeSlug: OFFICIAL_CREATOR_BADGE_SLUG,
            status: "active",
            promotionalNotes: notes,
            designatedByUserId: actor.userId,
            designatedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: officialCreatorDesignations.id });
        designationId = inserted!.id;
      }

      const [activeRole] = await tx
        .select({ id: userRoles.id })
        .from(userRoles)
        .where(
          and(
            eq(userRoles.userId, input.targetUserId),
            eq(userRoles.roleId, roleId),
            isNull(userRoles.revokedAt),
          ),
        )
        .limit(1);
      if (!activeRole) {
        await tx.insert(userRoles).values({
          userId: input.targetUserId,
          roleId,
          assignedAt: now,
          assignedByUserId: actor.userId,
        });
        await tx.insert(roleAssignmentHistory).values({
          actorUserId: actor.userId,
          subjectUserId: input.targetUserId,
          roleId,
          action: "grant",
          reason,
          createdAt: now,
        });
      }

      await recordAuditLog(tx, {
        category: "admin.creator.designated",
        outcome: "success",
        actorUserId: actor.userId,
        targetUserId: input.targetUserId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.creators",
        meta: { designationId, badgeSlug: OFFICIAL_CREATOR_BADGE_SLUG, reason },
      });

      return {
        id: designationId,
        userId: input.targetUserId,
        status: "active" as const,
        badgeSlug: OFFICIAL_CREATOR_BADGE_SLUG,
        displayLabel: OFFICIAL_CREATOR_DISPLAY_LABEL,
        roleKey: ROLE_KEYS.officialCreator,
        grantsStaffPermissions: false as const,
      };
    });
  }

  async revoke(
    actor: ValidatedSessionContext,
    targetUserId: string,
    input: { reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "creators.designate", requireStepUp: true },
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
      const [existing] = await tx
        .select()
        .from(officialCreatorDesignations)
        .where(eq(officialCreatorDesignations.userId, targetUserId))
        .for("update");
      if (!existing) throw notFound("CREATOR_DESIGNATION_NOT_FOUND", "No designation exists.");
      if (existing.status !== "active") {
        throw conflict("CREATOR_NOT_ACTIVE", "Designation is already revoked.");
      }

      await tx
        .update(officialCreatorDesignations)
        .set({
          status: "revoked",
          revokedAt: now,
          revokedByUserId: actor.userId,
          updatedAt: now,
        })
        .where(eq(officialCreatorDesignations.id, existing.id));

      const [role] = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(eq(roles.key, ROLE_KEYS.officialCreator))
        .limit(1);
      let roleRevoked = false;
      if (role) {
        const revokedRows = await tx
          .update(userRoles)
          .set({
            revokedAt: sql`GREATEST(now(), ${userRoles.assignedAt})`,
            revokedByUserId: actor.userId,
          })
          .where(
            and(
              eq(userRoles.userId, targetUserId),
              eq(userRoles.roleId, role.id),
              isNull(userRoles.revokedAt),
            ),
          )
          .returning({ id: userRoles.id });
        roleRevoked = revokedRows.length > 0;
        if (roleRevoked) {
          await tx.insert(roleAssignmentHistory).values({
            actorUserId: actor.userId,
            subjectUserId: targetUserId,
            roleId: role.id,
            action: "revoke",
            reason,
            createdAt: now,
          });
        }
      }

      await recordAuditLog(tx, {
        category: "admin.creator.revoked",
        outcome: "success",
        actorUserId: actor.userId,
        targetUserId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.creators",
        meta: { designationId: existing.id, roleRevoked, reason },
      });

      return { id: existing.id, userId: targetUserId, status: "revoked" as const, roleRevoked };
    });
  }

  async list(
    actor: ValidatedSessionContext,
    filters: { status?: "active" | "revoked"; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "creators.designate", requireStepUp: true },
      ctx,
      now,
    );
    const limit = clampLimit(filters.limit, 25, 100);
    const offset = clampOffset(filters.offset);
    const where = filters.status
      ? eq(officialCreatorDesignations.status, filters.status)
      : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(officialCreatorDesignations)
      .where(where);
    const rows = await this.dbHandle.db
      .select({
        id: officialCreatorDesignations.id,
        userId: officialCreatorDesignations.userId,
        publicAccountId: users.publicAccountId,
        username: users.username,
        displayName: users.displayName,
        badgeSlug: officialCreatorDesignations.badgeSlug,
        displayLabel: officialCreatorDesignations.displayLabel,
        status: officialCreatorDesignations.status,
        promotionalNotes: officialCreatorDesignations.promotionalNotes,
        designatedByUserId: officialCreatorDesignations.designatedByUserId,
        designatedAt: officialCreatorDesignations.designatedAt,
        revokedAt: officialCreatorDesignations.revokedAt,
      })
      .from(officialCreatorDesignations)
      .innerJoin(users, eq(users.id, officialCreatorDesignations.userId))
      .where(where)
      .orderBy(desc(officialCreatorDesignations.designatedAt), desc(officialCreatorDesignations.id))
      .limit(limit)
      .offset(offset);

    return {
      total: Number(totalRow?.cnt ?? 0),
      limit,
      offset,
      items: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        publicAccountId: r.publicAccountId,
        username: r.username,
        displayName: r.displayName,
        badgeSlug: r.badgeSlug,
        displayLabel: r.displayLabel,
        status: r.status,
        promotionalNotes: r.promotionalNotes,
        designatedByUserId: r.designatedByUserId,
        designatedAt: r.designatedAt.toISOString(),
        revokedAt: isoOrNull(r.revokedAt),
      })),
    };
  }

  /** Resolves the `official_creator` role id and fail-closes if it holds ANY permission. */
  private async requirePermissionlessCreatorRole(tx: Tx): Promise<string> {
    const [role] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, ROLE_KEYS.officialCreator))
      .limit(1);
    if (!role) {
      throw new AuthApiError({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: "OFFICIAL_CREATOR_ROLE_MISSING",
        message: "The official creator role is not provisioned.",
      });
    }
    const [permCount] = await tx
      .select({ cnt: count() })
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, role.id));
    if (Number(permCount?.cnt ?? 0) > 0) {
      throw new AuthApiError({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: "OFFICIAL_CREATOR_ROLE_MISCONFIGURED",
        message: "The official creator role must never carry permissions.",
      });
    }
    return role.id;
  }
}
