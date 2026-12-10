import {
  forumBoardSubscriptions,
  forumTopics,
  forums,
  friendships,
  notifications,
  userAgeState,
  userBlocks,
  users,
} from "@retro-social/db";
import { and, desc, eq, or, sql, withTransaction, type DbHandle } from "@retro-social/db/client";

/**
 * Phase 7 Forum Activity Reconciliation Worker.
 * Bounded transactional refresh of eligible forum counts and latest-activity pointers.
 * Operates strictly under `retro_worker_runtime` least-privilege grants (ZERO `forum_drafts` access).
 */
export class ForumActivityReconcileWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(limit = 50): Promise<{ reconciledBoards: number }> {
    const boards = await this.dbHandle.db
      .select({ id: forums.id })
      .from(forums)
      .where(eq(forums.isArchived, false))
      .limit(limit);

    let reconciledBoards = 0;
    const now = new Date();
    for (const board of boards) {
      await withTransaction(this.dbHandle.db, async (tx) => {
        const countsRes = await tx.execute(sql`
          SELECT
            count(*)::int AS topics_count,
            coalesce(sum(t."replies_count"), 0)::int AS replies_count
          FROM "app"."forum_topics" t
          INNER JOIN "app"."users" u ON u."id" = t."author_user_id"
          WHERE t."forum_id" = ${board.id}::uuid
            AND t."status" = 'published'
            AND u."account_status" = 'active'
        `);
        const row = ((
          countsRes as unknown as {
            rows?: Array<{ topics_count: number; replies_count: number }>;
          }
        ).rows ?? [])[0];

        const [latestTopic] = await tx
          .select({
            id: forumTopics.id,
            lastReplyId: forumTopics.lastReplyId,
            lastActivityAt: forumTopics.lastActivityAt,
            lastActivityUserId: forumTopics.lastActivityUserId,
          })
          .from(forumTopics)
          .innerJoin(users, eq(users.id, forumTopics.authorUserId))
          .where(
            and(
              eq(forumTopics.forumId, board.id),
              eq(forumTopics.status, "published"),
              eq(users.accountStatus, "active"),
            ),
          )
          .orderBy(desc(forumTopics.lastActivityAt))
          .limit(1);

        await tx
          .update(forums)
          .set({
            topicsCount: Number(row?.topics_count ?? 0),
            repliesCount: Number(row?.replies_count ?? 0),
            lastTopicId: latestTopic?.id ?? null,
            lastReplyId: latestTopic?.lastReplyId ?? null,
            lastActivityAt: latestTopic?.lastActivityAt ?? null,
            lastActivityUserId: latestTopic?.lastActivityUserId ?? null,
            updatedAt: now,
          })
          .where(eq(forums.id, board.id));
      });
      reconciledBoards += 1;
    }

    return { reconciledBoards };
  }
}

/**
 * Phase 7 Board Subscription Notification Worker.
 * Fans out notifications for newly published topics to opt-in board subscribers,
 * enforcing live account standing, bidirectional blocks, and anti-contact-bypass minor rules.
 */
export class ForumNotificationWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(lookbackMinutes = 15, topicLimit = 25): Promise<{ notified: number }> {
    const recentTopics = await this.dbHandle.db
      .select({
        id: forumTopics.id,
        forumId: forumTopics.forumId,
        authorUserId: forumTopics.authorUserId,
        title: forumTopics.title,
        forumVisibility: forums.visibility,
      })
      .from(forumTopics)
      .innerJoin(forums, eq(forums.id, forumTopics.forumId))
      .innerJoin(users, eq(users.id, forumTopics.authorUserId))
      .where(
        and(
          eq(forumTopics.status, "published"),
          eq(users.accountStatus, "active"),
          sql`${forumTopics.publishedAt} >= now() - (${lookbackMinutes}::int * interval '1 minute')`,
        ),
      )
      .orderBy(desc(forumTopics.publishedAt))
      .limit(topicLimit);

    let notified = 0;
    for (const topic of recentTopics) {
      if (topic.forumVisibility === "staff_only") continue;

      const [authorAge] = await this.dbHandle.db
        .select({ ageBand: userAgeState.ageBand })
        .from(userAgeState)
        .where(eq(userAgeState.userId, topic.authorUserId))
        .limit(1);
      const authorIsAdult = authorAge?.ageBand === "adult";

      const subs = await this.dbHandle.db
        .select({
          userId: forumBoardSubscriptions.userId,
          notifyMode: forumBoardSubscriptions.notifyMode,
        })
        .from(forumBoardSubscriptions)
        .where(eq(forumBoardSubscriptions.forumId, topic.forumId))
        .limit(100);

      for (const sub of subs) {
        if (sub.userId === topic.authorUserId || sub.notifyMode === "muted") continue;

        const [block] = await this.dbHandle.db
          .select({ blockerUserId: userBlocks.blockerUserId })
          .from(userBlocks)
          .where(
            or(
              and(
                eq(userBlocks.blockerUserId, sub.userId),
                eq(userBlocks.blockedUserId, topic.authorUserId),
              ),
              and(
                eq(userBlocks.blockerUserId, topic.authorUserId),
                eq(userBlocks.blockedUserId, sub.userId),
              ),
            ),
          )
          .limit(1);
        if (block) continue;

        if (authorIsAdult) {
          const [subAge] = await this.dbHandle.db
            .select({ ageBand: userAgeState.ageBand })
            .from(userAgeState)
            .where(eq(userAgeState.userId, sub.userId))
            .limit(1);
          if (subAge?.ageBand === "minor_16_17") {
            const [low, high] =
              topic.authorUserId < sub.userId
                ? [topic.authorUserId, sub.userId]
                : [sub.userId, topic.authorUserId];
            const [fr] = await this.dbHandle.db
              .select({ id: friendships.id })
              .from(friendships)
              .where(and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)))
              .limit(1);
            if (!fr) continue;
          }
        }

        const inserted = await this.dbHandle.db
          .insert(notifications)
          .values({
            recipientUserId: sub.userId,
            actorUserId: topic.authorUserId,
            eventType: "forum_subscription",
            targetType: "forum_topic",
            targetId: topic.id,
            groupKey: `forum_board_topic:${topic.id}`,
            safeSummary: `New forum topic: "${topic.title.slice(0, 80)}"`,
            metadataJson: { topicId: topic.id, forumId: topic.forumId },
          })
          .onConflictDoNothing()
          .returning({ id: notifications.id });

        if (inserted.length > 0) notified += 1;
      }
    }

    return { notified };
  }
}
