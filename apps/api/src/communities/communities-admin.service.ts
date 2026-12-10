import { randomUUID } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  communities,
  communityCategories,
  communityConfig,
  communityInvitations,
  communityMembers,
  communityModerationActions,
  communityRevisions,
  moderationCases,
  moderationItems,
  moderationReports,
  users,
  type CommunityMemberRole,
  type CommunityMembershipModel,
  type CommunityStatus,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { Phase8AdminActor } from "../messaging/messaging-admin.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { RemovalPropagationService } from "../social/removal-propagation.service.js";

/**
 * Isolated Communities Admin Service (13 admin views under `/v1/admin/communities/*`).
 */
export class CommunitiesAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly removalService: RemovalPropagationService,
  ) {}

  private async requireAuth(
    actor: Phase8AdminActor,
    requirement: { permission: string; requireStepUp?: boolean },
  ) {
    const sessionLike = {
      userId: actor.userId,
      sessionId: actor.sessionId,
      sessionPrivilegeTier: actor.privilegeTier,
      privilegeTier: actor.privilegeTier,
      mfaVerifiedAt: actor.mfaVerifiedAt,
      lastStepUpAt: actor.lastStepUpAt ?? null,
    } as unknown as Parameters<RbacService["assertAuthorized"]>[0];

    const ctx: RbacRequestContext = {
      requestId: actor.requestId,
      ip: "internal",
      countryApprox: null,
    };

    return this.rbacService.assertAuthorized(
      sessionLike,
      requirement as Parameters<RbacService["assertAuthorized"]>[1],
      ctx,
    );
  }

  async getOverview(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.overview.read" });
    const [byStatus, totalMembers, pendingRevs, openReports] = await Promise.all([
      this.dbHandle.db
        .select({ status: communities.status, count: sql<number>`count(*)::int` })
        .from(communities)
        .groupBy(communities.status),
      this.dbHandle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(communityMembers)
        .where(eq(communityMembers.status, "active")),
      this.dbHandle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(communityRevisions)
        .where(eq(communityRevisions.status, "pending_moderation")),
      this.dbHandle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(moderationReports)
        .where(
          and(
            inArray(moderationReports.targetResourceType, ["community", "community_announcement"]),
            eq(moderationReports.status, "submitted"),
          ),
        ),
    ]);

    return {
      communitiesByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.count])),
      activeMemberships: totalMembers[0]?.count ?? 0,
      pendingRevisions: pendingRevs[0]?.count ?? 0,
      openCommunityReports: openReports[0]?.count ?? 0,
    };
  }

  async listAllCommunities(
    actor: Phase8AdminActor,
    query: { status?: string; membershipModel?: string; q?: string } = {},
  ) {
    await this.requireAuth(actor, { permission: "communities.overview.read" });
    const conditions = [];
    if (query.status) {
      conditions.push(eq(communities.status, query.status as CommunityStatus));
    }
    if (query.membershipModel) {
      conditions.push(
        eq(communities.membershipModel, query.membershipModel as CommunityMembershipModel),
      );
    }
    if (query.q && query.q.trim()) {
      const term = `%${query.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
      conditions.push(
        sql`(${communities.name} ILIKE ${term} ESCAPE '\\' OR ${communities.slug} ILIKE ${term} ESCAPE '\\')`,
      );
    }

    const rows = await this.dbHandle.db
      .select({
        id: communities.id,
        slug: communities.slug,
        name: communities.name,
        membershipModel: communities.membershipModel,
        status: communities.status,
        memberCount: communities.memberCount,
        ownerUserId: communities.ownerUserId,
        ownerUsername: users.username,
        createdAt: communities.createdAt,
      })
      .from(communities)
      .innerJoin(users, eq(users.id, communities.ownerUserId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(communities.createdAt))
      .limit(100);

    return { items: rows };
  }

  async listPendingRevisions(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.moderation.review" });
    const rows = await this.dbHandle.db
      .select({
        id: communityRevisions.id,
        communityId: communityRevisions.communityId,
        communitySlug: communities.slug,
        revisionNumber: communityRevisions.revisionNumber,
        name: communityRevisions.name,
        description: communityRevisions.description,
        status: communityRevisions.status,
        moderationItemId: communityRevisions.moderationItemId,
        authorUsername: users.username,
        createdAt: communityRevisions.createdAt,
      })
      .from(communityRevisions)
      .innerJoin(communities, eq(communities.id, communityRevisions.communityId))
      .innerJoin(users, eq(users.id, communityRevisions.authorUserId))
      .where(eq(communityRevisions.status, "pending_moderation"))
      .orderBy(asc(communityRevisions.createdAt))
      .limit(100);
    return { items: rows };
  }

  async listReports(actor: Phase8AdminActor, kind: "communities" | "discussions") {
    await this.requireAuth(actor, { permission: "communities.reports.read" });
    const types =
      kind === "communities"
        ? (["community"] as const)
        : (["community_announcement", "forum_topic", "forum_reply"] as const);

    const rows = await this.dbHandle.db
      .select({
        id: moderationReports.id,
        resourceType: moderationReports.targetResourceType,
        resourceId: moderationReports.targetResourceId,
        category: moderationReports.category,
        severity: moderationReports.severityHint,
        reasonText: moderationReports.safeSummary,
        status: moderationReports.status,
        caseRef: moderationCases.caseRef,
        createdAt: moderationReports.createdAt,
      })
      .from(moderationReports)
      .leftJoin(moderationCases, eq(moderationCases.id, moderationReports.caseId))
      .where(inArray(moderationReports.targetResourceType, [...types]))
      .orderBy(desc(moderationReports.createdAt))
      .limit(100);

    return { kind, items: rows };
  }

  async listCommunityMembersAdmin(actor: Phase8AdminActor, communityId: string) {
    await this.requireAuth(actor, { permission: "communities.members.manage" });
    const rows = await this.dbHandle.db
      .select({
        userId: communityMembers.userId,
        username: users.username,
        role: communityMembers.role,
        status: communityMembers.status,
        joinedAt: communityMembers.joinedAt,
        restrictionReason: communityMembers.restrictionReason,
      })
      .from(communityMembers)
      .innerJoin(users, eq(users.id, communityMembers.userId))
      .where(eq(communityMembers.communityId, communityId))
      .orderBy(asc(communityMembers.joinedAt))
      .limit(200);
    return { communityId, items: rows };
  }

  async staffOverrideMember(
    actor: Phase8AdminActor,
    communityId: string,
    input: { targetUserId: string; role?: CommunityMemberRole; ban?: boolean; reason: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "communities.members.manage",
      requireStepUp: true,
    });
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Provide a reason for member override.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.ban) {
        await tx
          .update(communityMembers)
          .set({
            status: "banned",
            restrictedByUserId: actor.userId,
            restrictionReason: cleanReason,
            updatedAt: now,
          })
          .where(
            and(
              eq(communityMembers.communityId, communityId),
              eq(communityMembers.userId, input.targetUserId),
            ),
          );
      } else if (input.role) {
        await tx
          .update(communityMembers)
          .set({ role: input.role, updatedAt: now })
          .where(
            and(
              eq(communityMembers.communityId, communityId),
              eq(communityMembers.userId, input.targetUserId),
            ),
          );
        if (input.role === "owner") {
          await tx
            .update(communities)
            .set({ ownerUserId: input.targetUserId, updatedAt: now })
            .where(eq(communities.id, communityId));
        }
      }

      await tx.insert(communityModerationActions).values({
        id: randomUUID(),
        communityId,
        actorUserId: actor.userId,
        actorScope: "platform_staff",
        actionType: input.ban ? "staff_ban_member" : "staff_role_override",
        targetType: "community_member",
        targetId: input.targetUserId,
        reason: cleanReason,
        metadataJson: { role: input.role ?? null, ban: Boolean(input.ban) },
        createdAt: now,
      });
    });

    return { updated: true };
  }

  async setCommunityStatus(
    actor: Phase8AdminActor,
    communityId: string,
    input: { status: "active" | "restricted" | "quarantined" | "removed"; reason: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "communities.restrictions.apply",
      requireStepUp: true,
    });
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Provide a reason for changing community status.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.status === "quarantined" || input.status === "removed") {
        await this.removalService.propagateRemovalInTx(tx, {
          targetType: "community",
          targetId: communityId,
          newStatus: input.status,
          now,
        });
      } else {
        await tx
          .update(communities)
          .set({ status: input.status, updatedAt: now })
          .where(eq(communities.id, communityId));
      }

      await tx.insert(communityModerationActions).values({
        id: randomUUID(),
        communityId,
        actorUserId: actor.userId,
        actorScope: "platform_staff",
        actionType: `status_${input.status}`,
        targetType: "community",
        targetId: communityId,
        reason: cleanReason,
        metadataJson: { status: input.status },
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "admin.communities.status_changed",
        actorUserId: actor.userId,
        outcome: "success",
        requestId: actor.requestId,
        sourceContext: "admin_communities",
        meta: { communityId, status: input.status },
      });
    });

    return { communityId, status: input.status };
  }

  async listCategoriesAdmin(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.overview.read" });
    const rows = await this.dbHandle.db
      .select()
      .from(communityCategories)
      .orderBy(asc(communityCategories.sortOrder), asc(communityCategories.name));
    return { items: rows };
  }

  async upsertCategory(
    actor: Phase8AdminActor,
    input: {
      id?: string;
      slug: string;
      name: string;
      description?: string;
      sortOrder?: number;
      isActive?: boolean;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "communities.categories.manage",
      requireStepUp: true,
    });
    const cleanSlug = input.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-");
    const cleanName = input.name.trim();
    if (!cleanSlug || !cleanName) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_CATEGORY",
        message: "Category slug and name are required.",
      });
    }

    const saved = await withTransaction(this.dbHandle.db, async (tx) => {
      let row;
      if (input.id) {
        [row] = await tx
          .update(communityCategories)
          .set({
            slug: cleanSlug,
            name: cleanName,
            description: input.description ?? "",
            sortOrder: input.sortOrder ?? 0,
            isActive: input.isActive ?? true,
            updatedAt: now,
          })
          .where(eq(communityCategories.id, input.id))
          .returning();
      } else {
        [row] = await tx
          .insert(communityCategories)
          .values({
            id: randomUUID(),
            slug: cleanSlug,
            name: cleanName,
            description: input.description ?? "",
            sortOrder: input.sortOrder ?? 0,
            isActive: input.isActive ?? true,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
      }

      await recordAuditLog(tx, {
        category: input.id
          ? "admin.communities.category_updated"
          : "admin.communities.category_created",
        actorUserId: actor.userId,
        outcome: "success",
        requestId: actor.requestId,
        sourceContext: "admin_communities",
        meta: { categoryId: row!.id, slug: cleanSlug, reason: input.reason },
      });

      return row!;
    });

    return { category: saved };
  }

  async getInvitationSignals(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.invitations.read" });
    const since24h = new Date(Date.now() - 86_400_000);
    const [byStatus, highDecliners] = await Promise.all([
      this.dbHandle.db
        .select({ status: communityInvitations.status, count: sql<number>`count(*)::int` })
        .from(communityInvitations)
        .where(gte(communityInvitations.createdAt, since24h))
        .groupBy(communityInvitations.status),
      this.dbHandle.db
        .select({
          inviterUserId: communityInvitations.inviterUserId,
          declinedCount: sql<number>`count(*)::int`,
        })
        .from(communityInvitations)
        .where(
          and(
            inArray(communityInvitations.status, ["declined", "revoked"]),
            gte(communityInvitations.createdAt, since24h),
          ),
        )
        .groupBy(communityInvitations.inviterUserId)
        .having(sql`count(*) >= 3`)
        .limit(50),
    ]);

    return {
      invitations24hByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.count])),
      flaggedInviters24h: highDecliners,
    };
  }

  async listModerationQueue(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.moderation.review" });
    const rows = await this.dbHandle.db
      .select({
        id: moderationItems.id,
        contentType: moderationItems.contentType,
        externalRefId: moderationItems.externalRefId,
        authorUserId: moderationItems.authorUserId,
        authorUsername: users.username,
        lifecycleState: moderationItems.lifecycleState,
        priority: moderationItems.priority,
        highestSeverity: moderationItems.highestSeverity,
        createdAt: moderationItems.createdAt,
      })
      .from(moderationItems)
      .innerJoin(users, eq(users.id, moderationItems.authorUserId))
      .where(
        and(
          inArray(moderationItems.contentType, [
            "community_profile",
            "community_rules",
            "community_announcement",
            "community_join_note",
            "group_description",
          ]),
          inArray(moderationItems.lifecycleState, [
            "pending_automated_scan",
            "pending_human_review",
            "quarantined",
          ]),
        ),
      )
      .orderBy(desc(moderationItems.createdAt))
      .limit(100);

    return { items: rows };
  }

  async getConfig(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.overview.read" });
    const [active] = await this.dbHandle.db
      .select()
      .from(communityConfig)
      .where(eq(communityConfig.isActive, true))
      .orderBy(desc(communityConfig.version))
      .limit(1);
    return { config: active ?? null };
  }

  async updateConfig(
    actor: Phase8AdminActor,
    input: {
      eligibilityMode?: string;
      minAccountAgeDays?: number;
      maxOwnedCommunitiesPerUser?: number;
      maxCommunityInvitesPerDay?: number;
      requireHumanApprovalForPublic?: boolean;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "communities.config.manage",
      requireStepUp: true,
    });
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Provide a reason for configuration changes.",
      });
    }

    const saved = await withTransaction(this.dbHandle.db, async (tx) => {
      const [prev] = await tx
        .select()
        .from(communityConfig)
        .where(eq(communityConfig.isActive, true))
        .orderBy(desc(communityConfig.version))
        .limit(1);

      const nextVersion = (prev?.version ?? 0) + 1;
      await tx
        .update(communityConfig)
        .set({ isActive: false })
        .where(eq(communityConfig.isActive, true));

      const [nextRow] = await tx
        .insert(communityConfig)
        .values({
          id: randomUUID(),
          version: nextVersion,
          isActive: true,
          eligibilityMode:
            input.eligibilityMode ?? prev?.eligibilityMode ?? "phase9_progression_required",
          minAccountAgeDays: input.minAccountAgeDays ?? prev?.minAccountAgeDays ?? 7,
          maxOwnedCommunitiesPerUser:
            input.maxOwnedCommunitiesPerUser ?? prev?.maxOwnedCommunitiesPerUser ?? 3,
          maxCommunityInvitesPerDay:
            input.maxCommunityInvitesPerDay ?? prev?.maxCommunityInvitesPerDay ?? 20,
          requireHumanApprovalForPublic:
            input.requireHumanApprovalForPublic ?? prev?.requireHumanApprovalForPublic ?? false,
          updatedByUserId: actor.userId,
          changeReason: cleanReason,
          createdAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        category: "admin.communities.config_updated",
        actorUserId: actor.userId,
        outcome: "success",
        requestId: actor.requestId,
        sourceContext: "admin_communities",
        meta: { version: nextVersion, reason: cleanReason },
      });

      return nextRow!;
    });

    return { config: saved };
  }

  async getAnalytics(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.analytics.read" });
    const [byMembershipModel, byCategory] = await Promise.all([
      this.dbHandle.db
        .select({
          membershipModel: communities.membershipModel,
          count: sql<number>`count(*)::int`,
          totalMembers: sql<number>`coalesce(sum(${communities.memberCount}), 0)::int`,
        })
        .from(communities)
        .groupBy(communities.membershipModel),
      this.dbHandle.db
        .select({
          categorySlug: communityCategories.slug,
          categoryName: communityCategories.name,
          communityCount: sql<number>`count(${communities.id})::int`,
        })
        .from(communityCategories)
        .leftJoin(communities, eq(communities.categoryId, communityCategories.id))
        .groupBy(communityCategories.slug, communityCategories.name)
        .orderBy(desc(sql`count(${communities.id})`)),
    ]);

    return { byMembershipModel, byCategory };
  }

  async listAuditLogs(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "communities.audit.read" });
    const rows = await this.dbHandle.db
      .select({
        id: communityModerationActions.id,
        communityId: communityModerationActions.communityId,
        actorUserId: communityModerationActions.actorUserId,
        actorUsername: users.username,
        actorScope: communityModerationActions.actorScope,
        targetType: communityModerationActions.targetType,
        targetId: communityModerationActions.targetId,
        actionType: communityModerationActions.actionType,
        reason: communityModerationActions.reason,
        metadataJson: communityModerationActions.metadataJson,
        createdAt: communityModerationActions.createdAt,
      })
      .from(communityModerationActions)
      .innerJoin(users, eq(users.id, communityModerationActions.actorUserId))
      .orderBy(desc(communityModerationActions.createdAt))
      .limit(100);
    return { items: rows };
  }
}
