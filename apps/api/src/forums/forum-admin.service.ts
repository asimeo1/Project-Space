import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import {
  forumCategoryGroups,
  forumModerationActions,
  forumQuoteReferences,
  forumReplies,
  forumSignatures,
  forumTopicSubscriptions,
  forumTopics,
  forums,
  moderationReports,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { restoreModerationReversedXpInTx } from "../progression/progression-hooks.js";

export interface ForumAdminActor {
  userId: string;
  sessionId: string;
  privilegeTier: string;
  mfaVerifiedAt: Date | null;
  lastStepUpAt?: Date | null;
  lastReauthAt?: Date | null;
  requestId: string;
}
import { RemovalPropagationService } from "../social/removal-propagation.service.js";

const VISIBILITY_RANK: Record<string, number> = {
  staff_only: 0,
  members_only: 1,
  public: 2,
};

export class ForumAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly removalService: RemovalPropagationService,
  ) {}

  private async requireAuth(
    actor: ForumAdminActor,
    requirement: { permission: string; requireStepUp?: boolean },
  ) {
    const sessionLike = {
      userId: actor.userId,
      sessionId: actor.sessionId,
      sessionPrivilegeTier: actor.privilegeTier,
      privilegeTier: actor.privilegeTier,
      mfaVerifiedAt: actor.mfaVerifiedAt,
      lastStepUpAt: actor.lastStepUpAt ?? actor.lastReauthAt ?? null,
    } as unknown as Parameters<RbacService["assertAuthorized"]>[0];
    return this.rbacService.assertAuthorized(
      sessionLike,
      requirement as Parameters<RbacService["assertAuthorized"]>[1],
      { requestId: actor.requestId } as RbacRequestContext,
    );
  }

  private async assertHierarchyOverAuthor(
    actor: ForumAdminActor,
    authorUserId: string,
  ): Promise<void> {
    if (actor.userId === authorUserId) return;
    const [actorAuthz, targetAuthz] = await Promise.all([
      this.rbacService.getLiveAuthorizationSnapshot(this.dbHandle.db, actor.userId),
      this.rbacService.getLiveAuthorizationSnapshot(this.dbHandle.db, authorUserId),
    ]);
    if (targetAuthz.highestRank >= actorAuthz.highestRank && targetAuthz.highestRank > 10) {
      throw new ForbiddenException(
        "Cannot moderate content authored by equal or higher-ranked staff",
      );
    }
  }

  // View 1: Overview
  async getOverview(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.overview.read" });
    const res = await this.dbHandle.db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM "app"."forums" WHERE "is_archived" = false) AS active_forums,
        (SELECT count(*)::int FROM "app"."forum_topics" WHERE "status" = 'published') AS published_topics,
        (SELECT count(*)::int FROM "app"."forum_replies" WHERE "status" = 'published') AS published_replies,
        (SELECT count(*)::int FROM "app"."forum_topics" WHERE "status" = 'pending_moderation') AS pending_topics,
        (SELECT count(*)::int FROM "app"."forum_replies" WHERE "status" = 'pending_moderation') AS pending_replies,
        (SELECT count(*)::int FROM "app"."forum_signatures" WHERE "status" = 'pending_moderation') AS pending_signatures,
        (SELECT count(*)::int FROM "app"."forum_topics" WHERE "status" = 'quarantined') AS quarantined_topics,
        (SELECT count(*)::int FROM "app"."forum_topics" WHERE "is_locked" = true AND "status" = 'published') AS locked_topics,
        (SELECT count(*)::int FROM "app"."moderation_reports" WHERE "target_resource_type" IN ('forum_topic', 'forum_reply', 'forum_signature') AND "status" IN ('submitted', 'under_review')) AS open_reports
    `);
    const row = ((res as unknown as { rows?: Array<Record<string, number>> }).rows ?? [])[0] ?? {};
    return {
      overview: {
        activeForums: Number(row.active_forums ?? 0),
        publishedTopics: Number(row.published_topics ?? 0),
        publishedReplies: Number(row.published_replies ?? 0),
        pendingTopics: Number(row.pending_topics ?? 0),
        pendingReplies: Number(row.pending_replies ?? 0),
        pendingSignatures: Number(row.pending_signatures ?? 0),
        quarantinedTopics: Number(row.quarantined_topics ?? 0),
        lockedTopics: Number(row.locked_topics ?? 0),
        openReports: Number(row.open_reports ?? 0),
      },
    };
  }

  // View 2: Forum Categories & Groups
  async listGroupsAndBoards(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.overview.read" });
    const [groups, boards] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(forumCategoryGroups)
        .orderBy(asc(forumCategoryGroups.sortOrder), asc(forumCategoryGroups.name)),
      this.dbHandle.db.select().from(forums).orderBy(asc(forums.sortOrder), asc(forums.name)),
    ]);
    return { groups, boards };
  }

  async createGroup(
    actor: ForumAdminActor,
    input: {
      groupKey: string;
      name: string;
      description?: string;
      sortOrder?: number;
      reason: string;
    },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.categories.manage",
      requireStepUp: true,
    });
    const now = new Date();
    const [group] = await this.dbHandle.db
      .insert(forumCategoryGroups)
      .values({
        groupKey: input.groupKey.trim().toLowerCase(),
        name: input.name.trim(),
        description: (input.description ?? "").trim(),
        sortOrder: input.sortOrder ?? 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await this.recordForumAdminAudit(
      actor,
      "forum_group",
      group!.id,
      "category_create",
      input.reason,
      {
        groupKey: group!.groupKey,
      },
    );
    return { group };
  }

  async createBoard(
    actor: ForumAdminActor,
    input: {
      groupId: string;
      slug: string;
      name: string;
      description?: string;
      iconKey?: string;
      sortOrder?: number;
      visibility?: "public" | "members_only" | "staff_only";
      postingPolicy?: "members" | "staff_only_topics" | "staff_only_all" | "read_only";
      isReadOnly?: boolean;
      isStaffOnlyTopics?: boolean;
      safetyNotice?: string | null;
      reason: string;
    },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.categories.manage",
      requireStepUp: true,
    });
    if (/spacehey/i.test(input.name) || /spacehey/i.test(input.slug)) {
      throw new BadRequestException("Disallowed forum category name");
    }
    const now = new Date();
    const [board] = await this.dbHandle.db
      .insert(forums)
      .values({
        groupId: input.groupId,
        slug: input.slug.trim().toLowerCase(),
        name: input.name.trim(),
        description: (input.description ?? "").trim(),
        iconKey: input.iconKey ?? "folder_blue",
        sortOrder: input.sortOrder ?? 100,
        visibility: input.visibility ?? "public",
        postingPolicy: input.postingPolicy ?? "members",
        isReadOnly: input.isReadOnly ?? false,
        isStaffOnlyTopics: input.isStaffOnlyTopics ?? false,
        safetyNotice: input.safetyNotice ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await this.recordForumAdminAudit(actor, "forum", board!.id, "category_create", input.reason, {
      slug: board!.slug,
    });
    return { board };
  }

  async updateBoard(
    actor: ForumAdminActor,
    boardId: string,
    input: {
      name?: string;
      description?: string;
      iconKey?: string;
      sortOrder?: number;
      visibility?: "public" | "members_only" | "staff_only";
      postingPolicy?: "members" | "staff_only_topics" | "staff_only_all" | "read_only";
      isReadOnly?: boolean;
      isStaffOnlyTopics?: boolean;
      isArchived?: boolean;
      safetyNotice?: string | null;
      reason: string;
    },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.categories.manage",
      requireStepUp: true,
    });
    if (input.name && /spacehey/i.test(input.name)) {
      throw new BadRequestException("Disallowed forum category name");
    }
    const [updated] = await this.dbHandle.db
      .update(forums)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.iconKey !== undefined ? { iconKey: input.iconKey } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(input.postingPolicy !== undefined ? { postingPolicy: input.postingPolicy } : {}),
        ...(input.isReadOnly !== undefined ? { isReadOnly: input.isReadOnly } : {}),
        ...(input.isStaffOnlyTopics !== undefined
          ? { isStaffOnlyTopics: input.isStaffOnlyTopics }
          : {}),
        ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
        ...(input.safetyNotice !== undefined ? { safetyNotice: input.safetyNotice } : {}),
        updatedAt: new Date(),
      })
      .where(eq(forums.id, boardId))
      .returning();
    if (!updated) throw new NotFoundException("Forum not found");

    await this.recordForumAdminAudit(actor, "forum", boardId, "category_update", input.reason, {
      slug: updated.slug,
    });
    return { board: updated };
  }

  // Views 3, 5, 7, 8, 9, 10: Topics list by filter
  async listTopics(
    actor: ForumAdminActor,
    filter: "all" | "pending" | "pinned" | "locked" | "archived" | "quarantined" | "removed",
  ) {
    await this.requireAuth(actor, { permission: "forums.overview.read" });
    const conds = [];
    if (filter === "pending") conds.push(eq(forumTopics.status, "pending_moderation"));
    if (filter === "pinned")
      conds.push(sql`("is_pinned" = true OR "is_global_announcement" = true)`);
    if (filter === "locked") conds.push(eq(forumTopics.isLocked, true));
    if (filter === "archived") conds.push(eq(forumTopics.isArchived, true));
    if (filter === "quarantined") conds.push(eq(forumTopics.status, "quarantined"));
    if (filter === "removed") conds.push(eq(forumTopics.status, "removed"));

    const rows = await this.dbHandle.db
      .select({
        id: forumTopics.id,
        title: forumTopics.title,
        status: forumTopics.status,
        forumId: forumTopics.forumId,
        forumSlug: forums.slug,
        forumName: forums.name,
        authorUserId: forumTopics.authorUserId,
        authorUsername: users.username,
        isPinned: forumTopics.isPinned,
        isGlobalAnnouncement: forumTopics.isGlobalAnnouncement,
        isLocked: forumTopics.isLocked,
        isArchived: forumTopics.isArchived,
        repliesCount: forumTopics.repliesCount,
        viewsCount: forumTopics.viewsCount,
        lastActivityAt: forumTopics.lastActivityAt,
        createdAt: forumTopics.createdAt,
      })
      .from(forumTopics)
      .innerJoin(forums, eq(forums.id, forumTopics.forumId))
      .innerJoin(users, eq(users.id, forumTopics.authorUserId))
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(forumTopics.lastActivityAt))
      .limit(100);

    return { topics: rows };
  }

  // Topic moderation actions: pin, unpin, announce, unannounce, lock, unlock, move, archive, unarchive, remove, quarantine, restore
  async actOnTopic(
    actor: ForumAdminActor,
    topicId: string,
    input: {
      action:
        | "pin"
        | "unpin"
        | "announce"
        | "unannounce"
        | "lock"
        | "unlock"
        | "move"
        | "archive"
        | "unarchive"
        | "remove"
        | "quarantine"
        | "restore";
      reason: string;
      targetForumId?: string;
      caseId?: string | null;
    },
  ) {
    const permMap: Record<string, { permission: string; requireStepUp: boolean }> = {
      pin: { permission: "forums.pin", requireStepUp: false },
      unpin: { permission: "forums.pin", requireStepUp: false },
      announce: { permission: "forums.announce", requireStepUp: true },
      unannounce: { permission: "forums.announce", requireStepUp: true },
      lock: { permission: "forums.lock", requireStepUp: false },
      unlock: { permission: "forums.lock", requireStepUp: false },
      move: { permission: "forums.move", requireStepUp: true },
      archive: { permission: "forums.topics.moderate", requireStepUp: true },
      unarchive: { permission: "forums.topics.moderate", requireStepUp: true },
      remove: { permission: "forums.topics.moderate", requireStepUp: true },
      quarantine: { permission: "forums.topics.moderate", requireStepUp: true },
      restore: { permission: "forums.topics.moderate", requireStepUp: true },
    };
    const reqPerm = permMap[input.action]!;
    await this.requireAuth(actor, reqPerm);

    const reason = (input.reason ?? "").trim();
    if (reason.length < 3)
      throw new BadRequestException("A moderation reason (>= 3 chars) is required");

    const [topic] = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(eq(forumTopics.id, topicId))
      .limit(1);
    if (!topic) throw new NotFoundException("Topic not found");

    await this.assertHierarchyOverAuthor(actor, topic.authorUserId);

    const now = new Date();
    const meta: Record<string, unknown> = {};

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.action === "pin" || input.action === "unpin") {
        await tx
          .update(forumTopics)
          .set({ isPinned: input.action === "pin", updatedAt: now })
          .where(eq(forumTopics.id, topicId));
      } else if (input.action === "announce" || input.action === "unannounce") {
        await tx
          .update(forumTopics)
          .set({ isGlobalAnnouncement: input.action === "announce", updatedAt: now })
          .where(eq(forumTopics.id, topicId));
      } else if (input.action === "lock" || input.action === "unlock") {
        await tx
          .update(forumTopics)
          .set({
            isLocked: input.action === "lock",
            lockedByUserId: input.action === "lock" ? actor.userId : null,
            lockedReason: input.action === "lock" ? reason : null,
            lockedAt: input.action === "lock" ? now : null,
            updatedAt: now,
          })
          .where(eq(forumTopics.id, topicId));
      } else if (input.action === "archive" || input.action === "unarchive") {
        await tx
          .update(forumTopics)
          .set({ isArchived: input.action === "archive", updatedAt: now })
          .where(eq(forumTopics.id, topicId));
      } else if (input.action === "move") {
        if (!input.targetForumId) throw new BadRequestException("targetForumId is required");
        const [srcForum] = await tx
          .select()
          .from(forums)
          .where(eq(forums.id, topic.forumId))
          .limit(1);
        const [dstForum] = await tx
          .select()
          .from(forums)
          .where(eq(forums.id, input.targetForumId))
          .limit(1);
        if (!dstForum || dstForum.isArchived)
          throw new NotFoundException("Destination forum not found");
        // Never silently widen restricted/staff-only content into a more open forum!
        if (
          srcForum &&
          (VISIBILITY_RANK[dstForum.visibility] ?? 0) > (VISIBILITY_RANK[srcForum.visibility] ?? 0)
        ) {
          throw new ForbiddenException(
            "Cannot move a topic from a restricted forum into a wider-visibility forum",
          );
        }
        await tx
          .update(forumTopics)
          .set({ forumId: dstForum.id, updatedAt: now })
          .where(eq(forumTopics.id, topicId));
        await this.removalService.recalculateForumStatsInTx(tx, topic.forumId, now);
        await this.removalService.recalculateForumStatsInTx(tx, dstForum.id, now);
        meta.fromForumId = topic.forumId;
        meta.toForumId = dstForum.id;
      } else if (input.action === "remove" || input.action === "quarantine") {
        await this.removalService.propagateRemovalInTx(tx, {
          targetType: "forum_topic",
          targetId: topicId,
          newStatus: input.action === "quarantine" ? "quarantined" : "removed",
          now,
        });
      } else if (input.action === "restore") {
        if (!topic.publishedRevisionId) {
          throw new BadRequestException("Cannot restore a topic with no approved revision");
        }
        await tx
          .update(forumTopics)
          .set({ status: "published", updatedAt: now })
          .where(eq(forumTopics.id, topicId));
        await this.removalService.recalculateForumStatsInTx(tx, topic.forumId, now);
        await restoreModerationReversedXpInTx(tx, {
          sourceEntityType: "forum_topic",
          sourceEntityId: topicId,
          reasonText: "XP restored following moderation restoration of forum topic",
          now,
        });
      }

      await tx.insert(forumModerationActions).values({
        actorUserId: actor.userId,
        targetType: "forum_topic",
        targetId: topicId,
        actionType: input.action,
        reason,
        caseId: input.caseId ?? null,
        metadataJson: meta,
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: `forum.topic.${input.action}`,
        outcome: "success",
        actorUserId: actor.userId,
        targetUserId: topic.authorUserId,
        sourceContext: "forum_admin",
        meta: { topicId, reason, ...meta },
      });
    });

    return { ok: true, topicId, action: input.action };
  }

  // Transactional Topic Merge (strictly equal visibility tier!)
  async mergeTopics(
    actor: ForumAdminActor,
    input: { sourceTopicId: string; targetTopicId: string; reason: string },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.topics.moderate",
      requireStepUp: true,
    });
    if (input.sourceTopicId === input.targetTopicId) {
      throw new BadRequestException("Cannot merge a topic into itself");
    }
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) throw new BadRequestException("Reason is required");

    const now = new Date();
    await withTransaction(this.dbHandle.db, async (tx) => {
      const [src] = await tx
        .select()
        .from(forumTopics)
        .where(eq(forumTopics.id, input.sourceTopicId))
        .limit(1);
      const [dst] = await tx
        .select()
        .from(forumTopics)
        .where(eq(forumTopics.id, input.targetTopicId))
        .limit(1);
      if (!src || !dst) throw new NotFoundException("Source or target topic not found");

      const [srcForum] = await tx.select().from(forums).where(eq(forums.id, src.forumId)).limit(1);
      const [dstForum] = await tx.select().from(forums).where(eq(forums.id, dst.forumId)).limit(1);
      if (!srcForum || !dstForum || srcForum.visibility !== dstForum.visibility) {
        throw new ForbiddenException(
          "Topic merge is only permitted between forums with identical visibility tier",
        );
      }

      const srcReplies = await tx
        .select()
        .from(forumReplies)
        .where(eq(forumReplies.topicId, src.id))
        .orderBy(asc(forumReplies.replyNumber));

      let nextNum = dst.nextReplyNumber;
      for (const r of srcReplies) {
        await tx
          .update(forumReplies)
          .set({ topicId: dst.id, replyNumber: nextNum, updatedAt: now })
          .where(eq(forumReplies.id, r.id));
        nextNum += 1;
      }

      // Rebind quote references & merge subscriptions
      await tx
        .update(forumQuoteReferences)
        .set({ sourceTopicId: dst.id })
        .where(eq(forumQuoteReferences.sourceTopicId, src.id));

      const srcSubs = await tx
        .select({
          userId: forumTopicSubscriptions.userId,
          notifyMode: forumTopicSubscriptions.notifyMode,
        })
        .from(forumTopicSubscriptions)
        .where(eq(forumTopicSubscriptions.topicId, src.id));
      for (const s of srcSubs) {
        await tx
          .insert(forumTopicSubscriptions)
          .values({ userId: s.userId, topicId: dst.id, notifyMode: s.notifyMode })
          .onConflictDoNothing();
      }

      await tx
        .update(forumTopics)
        .set({
          nextReplyNumber: nextNum,
          repliesCount:
            dst.repliesCount + srcReplies.filter((r) => r.status === "published").length,
          updatedAt: now,
        })
        .where(eq(forumTopics.id, dst.id));

      await tx
        .update(forumTopics)
        .set({
          status: "merged",
          mergedIntoTopicId: dst.id,
          isLocked: true,
          updatedAt: now,
        })
        .where(eq(forumTopics.id, src.id));

      await this.removalService.recalculateForumStatsInTx(tx, src.forumId, now);
      if (dst.forumId !== src.forumId) {
        await this.removalService.recalculateForumStatsInTx(tx, dst.forumId, now);
      }

      await tx.insert(forumModerationActions).values({
        actorUserId: actor.userId,
        targetType: "forum_topic",
        targetId: src.id,
        actionType: "merge",
        reason,
        metadataJson: { targetTopicId: dst.id, movedReplies: srcReplies.length },
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "forum.topic.merge",
        outcome: "success",
        actorUserId: actor.userId,
        sourceContext: "forum_admin",
        meta: { sourceTopicId: src.id, targetTopicId: dst.id, reason },
      });
    });

    return { ok: true, mergedIntoTopicId: input.targetTopicId };
  }

  // Transactional Topic Split (equal-or-narrower visibility!)
  async splitTopic(
    actor: ForumAdminActor,
    sourceTopicId: string,
    input: { replyIds: string[]; newTitle: string; targetForumId: string; reason: string },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.topics.moderate",
      requireStepUp: true,
    });
    if (!input.replyIds?.length)
      throw new BadRequestException("Select at least one reply to split");
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) throw new BadRequestException("Reason is required");

    const now = new Date();
    const newTopicId = await withTransaction(this.dbHandle.db, async (tx) => {
      const [src] = await tx
        .select()
        .from(forumTopics)
        .where(eq(forumTopics.id, sourceTopicId))
        .limit(1);
      if (!src) throw new NotFoundException("Source topic not found");

      const [srcForum] = await tx.select().from(forums).where(eq(forums.id, src.forumId)).limit(1);
      const [dstForum] = await tx
        .select()
        .from(forums)
        .where(eq(forums.id, input.targetForumId))
        .limit(1);
      if (!srcForum || !dstForum || dstForum.isArchived) {
        throw new NotFoundException("Destination forum not found");
      }
      if (
        (VISIBILITY_RANK[dstForum.visibility] ?? 0) > (VISIBILITY_RANK[srcForum.visibility] ?? 0)
      ) {
        throw new ForbiddenException("Cannot split replies into a wider-visibility forum");
      }

      const movedReplies = await tx
        .select()
        .from(forumReplies)
        .where(and(eq(forumReplies.topicId, src.id), inArray(forumReplies.id, input.replyIds)))
        .orderBy(asc(forumReplies.replyNumber));
      if (movedReplies.length === 0) throw new BadRequestException("No matching replies found");

      const lead = movedReplies[0]!;
      const [newTopic] = await tx
        .insert(forumTopics)
        .values({
          forumId: dstForum.id,
          authorUserId: lead.authorUserId,
          title: input.newTitle.trim().slice(0, 160),
          status: "published",
          splitFromTopicId: src.id,
          sanitizedHtml: lead.sanitizedHtml,
          plainText: lead.plainText,
          contentFormat: lead.contentFormat,
          contentSha256: lead.contentSha256,
          repliesCount: Math.max(0, movedReplies.length - 1),
          nextReplyNumber: movedReplies.length,
          lastActivityUserId: movedReplies[movedReplies.length - 1]!.authorUserId,
          lastActivityAt: now,
          publishedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      // Remove lead reply from old topic (it became the new topic OP), move remaining replies
      await tx.delete(forumReplies).where(eq(forumReplies.id, lead.id));
      let seq = 1;
      for (const r of movedReplies.slice(1)) {
        await tx
          .update(forumReplies)
          .set({ topicId: newTopic!.id, replyNumber: seq, updatedAt: now })
          .where(eq(forumReplies.id, r.id));
        seq += 1;
      }

      await this.removalService.recalculateForumStatsInTx(tx, src.forumId, now);
      if (dstForum.id !== src.forumId) {
        await this.removalService.recalculateForumStatsInTx(tx, dstForum.id, now);
      }

      await tx.insert(forumModerationActions).values({
        actorUserId: actor.userId,
        targetType: "forum_topic",
        targetId: newTopic!.id,
        actionType: "split",
        reason,
        metadataJson: { sourceTopicId: src.id, movedCount: movedReplies.length },
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "forum.topic.split",
        outcome: "success",
        actorUserId: actor.userId,
        sourceContext: "forum_admin",
        meta: { sourceTopicId: src.id, newTopicId: newTopic!.id, reason },
      });

      return newTopic!.id;
    });

    return { ok: true, newTopicId };
  }

  // View 4: All Replies & reply actions
  async listReplies(actor: ForumAdminActor, filter: "all" | "pending" | "quarantined" | "removed") {
    await this.requireAuth(actor, { permission: "forums.overview.read" });
    const cond =
      filter === "pending"
        ? eq(forumReplies.status, "pending_moderation")
        : filter === "quarantined"
          ? eq(forumReplies.status, "quarantined")
          : filter === "removed"
            ? eq(forumReplies.status, "removed")
            : undefined;

    const rows = await this.dbHandle.db
      .select({
        id: forumReplies.id,
        topicId: forumReplies.topicId,
        topicTitle: forumTopics.title,
        replyNumber: forumReplies.replyNumber,
        status: forumReplies.status,
        plainTextPreview: sql<string>`left(${forumReplies.plainText}, 180)`,
        authorUserId: forumReplies.authorUserId,
        authorUsername: users.username,
        createdAt: forumReplies.createdAt,
      })
      .from(forumReplies)
      .innerJoin(forumTopics, eq(forumTopics.id, forumReplies.topicId))
      .innerJoin(users, eq(users.id, forumReplies.authorUserId))
      .where(cond)
      .orderBy(desc(forumReplies.createdAt))
      .limit(100);

    return { replies: rows };
  }

  async actOnReply(
    actor: ForumAdminActor,
    replyId: string,
    input: { action: "remove" | "quarantine" | "restore"; reason: string; caseId?: string | null },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.replies.moderate",
      requireStepUp: true,
    });
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) throw new BadRequestException("Reason is required");

    const [reply] = await this.dbHandle.db
      .select()
      .from(forumReplies)
      .where(eq(forumReplies.id, replyId))
      .limit(1);
    if (!reply) throw new NotFoundException("Reply not found");

    await this.assertHierarchyOverAuthor(actor, reply.authorUserId);
    const now = new Date();

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.action === "remove" || input.action === "quarantine") {
        await this.removalService.propagateRemovalInTx(tx, {
          targetType: "forum_reply",
          targetId: replyId,
          newStatus: input.action === "quarantine" ? "quarantined" : "removed",
          now,
        });
      } else {
        if (!reply.publishedRevisionId) {
          throw new BadRequestException("Cannot restore a reply with no approved revision");
        }
        await tx
          .update(forumReplies)
          .set({ status: "published", updatedAt: now })
          .where(eq(forumReplies.id, replyId));
        await restoreModerationReversedXpInTx(tx, {
          sourceEntityType: "forum_reply",
          sourceEntityId: replyId,
          reasonText: "XP restored following moderation restoration of forum reply",
          now,
        });
      }

      await tx.insert(forumModerationActions).values({
        actorUserId: actor.userId,
        targetType: "forum_reply",
        targetId: replyId,
        actionType: input.action,
        reason,
        caseId: input.caseId ?? null,
        metadataJson: { topicId: reply.topicId },
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: `forum.reply.${input.action}`,
        outcome: "success",
        actorUserId: actor.userId,
        targetUserId: reply.authorUserId,
        sourceContext: "forum_admin",
        meta: { replyId, topicId: reply.topicId, reason },
      });
    });

    return { ok: true, replyId, action: input.action };
  }

  // View 6: Confidential Forum Reports
  async listReports(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.reports.read" });
    const rows = await this.dbHandle.db
      .select({
        id: moderationReports.id,
        caseId: moderationReports.caseId,
        targetType: moderationReports.targetResourceType,
        targetId: moderationReports.targetResourceId,
        reasonCategory: moderationReports.category,
        details: moderationReports.safeSummary,
        status: moderationReports.status,
        createdAt: moderationReports.createdAt,
      })
      .from(moderationReports)
      .where(
        inArray(moderationReports.targetResourceType, [
          "forum_topic",
          "forum_reply",
          "forum_signature",
        ]),
      )
      .orderBy(desc(moderationReports.createdAt))
      .limit(100);
    return { reports: rows };
  }

  // View 11: Signatures
  async listSignatures(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.signatures.moderate" });
    const rows = await this.dbHandle.db
      .select({
        userId: forumSignatures.userId,
        username: users.username,
        status: forumSignatures.status,
        plainText: forumSignatures.plainText,
        sanitizedHtml: forumSignatures.sanitizedHtml,
        updatedAt: forumSignatures.updatedAt,
      })
      .from(forumSignatures)
      .innerJoin(users, eq(users.id, forumSignatures.userId))
      .orderBy(desc(forumSignatures.updatedAt))
      .limit(100);
    return { signatures: rows };
  }

  async actOnSignature(
    actor: ForumAdminActor,
    targetUserId: string,
    input: { action: "approve" | "reject" | "remove" | "quarantine"; reason: string },
  ) {
    await this.requireAuth(actor, {
      permission: "forums.signatures.moderate",
    });
    await this.assertHierarchyOverAuthor(actor, targetUserId);
    const now = new Date();
    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.action === "remove" || input.action === "quarantine") {
        await this.removalService.propagateRemovalInTx(tx, {
          targetType: "forum_signature",
          targetId: targetUserId,
          newStatus: input.action === "quarantine" ? "quarantined" : "removed",
          now,
        });
      } else {
        await tx
          .update(forumSignatures)
          .set({
            status: input.action === "approve" ? "published" : "rejected",
            updatedAt: now,
          })
          .where(eq(forumSignatures.userId, targetUserId));
      }
      await tx.insert(forumModerationActions).values({
        actorUserId: actor.userId,
        targetType: "forum_signature",
        targetId: targetUserId,
        actionType: input.action,
        reason: input.reason.trim(),
        createdAt: now,
      });
    });
    return { ok: true };
  }

  // View 12: Spam & Abuse Signals (non-IP-only, deterministic)
  async getSpamSignals(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.analytics.read" });
    const dupTopicsRes = await this.dbHandle.db.execute(sql`
      SELECT "content_sha256", count(*)::int AS copies, count(DISTINCT "author_user_id")::int AS distinct_authors
      FROM "app"."forum_topics"
      WHERE "created_at" >= now() - interval '7 days' AND "content_sha256" <> ''
      GROUP BY "content_sha256"
      HAVING count(*) > 1
      ORDER BY count(*) DESC
      LIMIT 25
    `);
    return {
      duplicateContentClusters:
        (dupTopicsRes as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [],
    };
  }

  // View 13: Forum Analytics (aggregated non-PII)
  async getAnalytics(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.analytics.read" });
    const [topBoardsRes, unansweredRes] = await Promise.all([
      this.dbHandle.db
        .select({
          slug: forums.slug,
          name: forums.name,
          topicsCount: forums.topicsCount,
          repliesCount: forums.repliesCount,
        })
        .from(forums)
        .orderBy(desc(forums.repliesCount), desc(forums.topicsCount))
        .limit(10),
      this.dbHandle.db.execute(sql`
        SELECT count(*)::int AS n FROM "app"."forum_topics"
        WHERE "status" = 'published' AND "replies_count" = 0
      `),
    ]);

    return {
      topBoards: topBoardsRes,
      unansweredTopicsCount: Number(
        ((unansweredRes as unknown as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
      ),
    };
  }

  // View 14: Append-only Moderation Logs
  async listLogs(actor: ForumAdminActor) {
    await this.requireAuth(actor, { permission: "forums.overview.read" });
    const rows = await this.dbHandle.db
      .select({
        id: forumModerationActions.id,
        actorUserId: forumModerationActions.actorUserId,
        actorUsername: users.username,
        targetType: forumModerationActions.targetType,
        targetId: forumModerationActions.targetId,
        actionType: forumModerationActions.actionType,
        reason: forumModerationActions.reason,
        caseId: forumModerationActions.caseId,
        metadataJson: forumModerationActions.metadataJson,
        createdAt: forumModerationActions.createdAt,
      })
      .from(forumModerationActions)
      .innerJoin(users, eq(users.id, forumModerationActions.actorUserId))
      .orderBy(desc(forumModerationActions.createdAt))
      .limit(100);
    return { logs: rows };
  }

  private async recordForumAdminAudit(
    actor: ForumAdminActor,
    targetType: "forum_group" | "forum",
    targetId: string,
    actionType: "category_create" | "category_update",
    reason: string,
    meta: Record<string, unknown>,
  ): Promise<void> {
    const now = new Date();
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(forumModerationActions).values({
        actorUserId: actor.userId,
        targetType,
        targetId,
        actionType,
        reason: reason.trim() || actionType,
        metadataJson: meta,
        createdAt: now,
      });
      await recordAuditLog(tx, {
        category: `forum.${actionType}`,
        outcome: "success",
        actorUserId: actor.userId,
        sourceContext: "forum_admin",
        meta: { targetId, reason, ...meta },
      });
    });
  }
}
