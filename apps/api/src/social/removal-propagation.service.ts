import {
  blogFeaturedEntries,
  blogRankingSnapshots,
  blogs,
  bulletins,
  communities,
  communityAnnouncements,
  contentComments,
  contentHashtags,
  conversations,
  forumPolls,
  forumReplies,
  forumSignatures,
  forumTopics,
  forums,
  messageSearchTokens,
  messages,
  notifications,
  posts,
  realtimeOutboxEvents,
} from "@retro-social/db";
import { and, desc, eq, sql, type DbHandle } from "@retro-social/db/client";
import { reverseProgressionXpForSourceInTx } from "../progression/progression-hooks.js";

export type RemovalTargetType =
  | "post"
  | "blog_entry"
  | "bulletin"
  | "comment"
  | "forum_topic"
  | "forum_reply"
  | "forum_signature"
  | "message"
  | "conversation"
  | "community"
  | "community_announcement";
export type RemovalTargetStatus =
  "removed" | "quarantined" | "deleted" | "hidden_by_author" | "rejected";

/**
 * Centralized Phase 6 Removal, Quarantine & Delete Propagation Service.
 *
 * Guarantees immediate removal from:
 * - Target row status (`removed` / `quarantined` / `deleted`)
 * - Hashtag links (`content_hashtags`)
 * - Blog discovery surfaces (`blog_featured_entries`, `blog_ranking_snapshots`)
 * - Parent counters (`comments_count` / `replies_count`)
 * - Notifications (`notifications` referencing the removed target are purged immediately!)
 */
export class RemovalPropagationService {
  constructor(private readonly dbHandle: DbHandle) {}

  async propagateRemovalInTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    params: {
      targetType: RemovalTargetType;
      targetId: string;
      newStatus: RemovalTargetStatus;
      now: Date;
    },
  ): Promise<void> {
    const nowIso = params.now.toISOString();

    // Phase 9: Append-only compensating XP reversal on moderation removal/quarantine/rejection
    // OR <24h voluntary anti-churn deletion (never touches private messages/conversations).
    if (
      params.targetType !== "message" &&
      params.targetType !== "conversation" &&
      params.targetType !== "forum_signature"
    ) {
      const isVoluntaryDelete =
        params.newStatus === "deleted" || params.newStatus === "hidden_by_author";
      await reverseProgressionXpForSourceInTx(tx, {
        sourceEntityType: params.targetType,
        sourceEntityId: params.targetId,
        reasonCode: isVoluntaryDelete ? "VOLUNTARY_DELETE_ANTI_CHURN" : "MODERATION_REMOVAL",
        reasonText: isVoluntaryDelete
          ? `XP reversed because ${params.targetType} was deleted within 24 hours`
          : `XP reversed following moderation ${params.newStatus} of ${params.targetType}`,
        maxAgeHours: isVoluntaryDelete ? 24 : undefined,
        now: params.now,
      });
    }

    if (params.targetType === "post") {
      await tx
        .update(posts)
        .set({
          status: params.newStatus === "hidden_by_author" ? "deleted" : params.newStatus,
          deletedAt: params.newStatus === "deleted" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(posts.id, params.targetId));

      await this.detachHashtagsInTx(tx, "post", params.targetId);
      await this.purgeNotificationsForTargetInTx(tx, "post", params.targetId);
      await this.purgeChildCommentNotificationsInTx(tx, "post", params.targetId);
      return;
    }

    if (params.targetType === "blog_entry") {
      const qualityState = params.newStatus === "quarantined" ? "quarantined_safety" : "removed";

      await tx
        .update(blogs)
        .set({
          status: params.newStatus === "hidden_by_author" ? "deleted" : params.newStatus,
          qualityState,
          deletedAt: params.newStatus === "deleted" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(blogs.id, params.targetId));

      await tx.delete(blogFeaturedEntries).where(eq(blogFeaturedEntries.blogId, params.targetId));
      await tx.delete(blogRankingSnapshots).where(eq(blogRankingSnapshots.blogId, params.targetId));
      await this.detachHashtagsInTx(tx, "blog_entry", params.targetId);
      await this.purgeNotificationsForTargetInTx(tx, "blog_entry", params.targetId);
      await this.purgeChildCommentNotificationsInTx(tx, "blog_entry", params.targetId);
      return;
    }

    if (params.targetType === "bulletin") {
      await tx
        .update(bulletins)
        .set({
          status: params.newStatus === "hidden_by_author" ? "deleted" : params.newStatus,
          deletedAt: params.newStatus === "deleted" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(bulletins.id, params.targetId));

      await this.detachHashtagsInTx(tx, "bulletin", params.targetId);
      await this.purgeNotificationsForTargetInTx(tx, "bulletin", params.targetId);
      await this.purgeChildCommentNotificationsInTx(tx, "bulletin", params.targetId);
      return;
    }

    if (params.targetType === "comment") {
      const [comment] = await tx
        .select({
          id: contentComments.id,
          status: contentComments.status,
          targetType: contentComments.targetType,
          targetId: contentComments.targetId,
          parentCommentId: contentComments.parentCommentId,
        })
        .from(contentComments)
        .where(eq(contentComments.id, params.targetId))
        .limit(1);

      if (!comment) return;

      const wasPublished = comment.status === "published";
      await tx
        .update(contentComments)
        .set({
          status: params.newStatus,
          deletedAt: params.newStatus === "deleted" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(contentComments.id, params.targetId));

      // H-5: Cascade parent comment removal/hiding to published child replies so no orphan replies remain visible
      const cascadedReplies = await tx.execute(sql`
        UPDATE app.content_comments
        SET status = ${params.newStatus},
            deleted_at = CASE WHEN ${params.newStatus} = 'deleted' THEN ${nowIso}::timestamptz ELSE deleted_at END,
            updated_at = ${nowIso}::timestamptz
        WHERE parent_comment_id = ${params.targetId}::uuid
          AND status = 'published'
        RETURNING id
      `);
      const cascadedCount = Number((cascadedReplies.rows ?? []).length);
      const totalRemoved = (wasPublished ? 1 : 0) + cascadedCount;

      if (totalRemoved > 0) {
        if (comment.parentCommentId && wasPublished) {
          await tx.execute(sql`
            UPDATE app.content_comments
            SET replies_count = GREATEST(0, replies_count - 1), updated_at = ${nowIso}::timestamptz
            WHERE id = ${comment.parentCommentId}::uuid
          `);
        }
        if (comment.targetType === "post") {
          await tx.execute(sql`
            UPDATE app.posts
            SET comments_count = GREATEST(0, comments_count - ${totalRemoved}), updated_at = ${nowIso}::timestamptz
            WHERE id = ${comment.targetId}::uuid
          `);
        } else if (comment.targetType === "blog_entry") {
          await tx.execute(sql`
            UPDATE app.blogs
            SET comments_count = GREATEST(0, comments_count - ${totalRemoved}), updated_at = ${nowIso}::timestamptz
            WHERE id = ${comment.targetId}::uuid
          `);
        } else if (comment.targetType === "bulletin") {
          await tx.execute(sql`
            UPDATE app.bulletins
            SET replies_count = GREATEST(0, replies_count - ${totalRemoved}), updated_at = ${nowIso}::timestamptz
            WHERE id = ${comment.targetId}::uuid
          `);
        }
      }

      await this.purgeNotificationsForTargetInTx(tx, "comment", params.targetId);
      await tx.execute(sql`
        DELETE FROM app.notifications
        WHERE target_type = 'comment'
          AND target_id IN (SELECT id FROM app.content_comments WHERE parent_comment_id = ${params.targetId}::uuid)
      `);
      return;
    }

    if (params.targetType === "forum_topic") {
      const [topic] = await tx
        .select({ id: forumTopics.id, forumId: forumTopics.forumId })
        .from(forumTopics)
        .where(eq(forumTopics.id, params.targetId))
        .limit(1);
      if (!topic) return;

      const mappedStatus = params.newStatus === "hidden_by_author" ? "deleted" : params.newStatus;
      await tx
        .update(forumTopics)
        .set({
          status: mappedStatus,
          deletedAt: mappedStatus === "deleted" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(forumTopics.id, params.targetId));

      await tx
        .update(forumPolls)
        .set({
          status: mappedStatus === "quarantined" ? "quarantined" : "removed",
          updatedAt: params.now,
        })
        .where(eq(forumPolls.topicId, params.targetId));

      await this.purgeNotificationsForTargetInTx(tx, "forum_topic", params.targetId);
      await tx.execute(sql`
        DELETE FROM "app"."notifications"
        WHERE "target_type" = 'forum_reply'
          AND "target_id" IN (
            SELECT "id" FROM "app"."forum_replies" WHERE "topic_id" = ${params.targetId}::uuid
          )
      `);
      await this.recalculateForumStatsInTx(tx, topic.forumId, params.now);
      return;
    }

    if (params.targetType === "forum_reply") {
      const [reply] = await tx
        .select({ id: forumReplies.id, topicId: forumReplies.topicId })
        .from(forumReplies)
        .where(eq(forumReplies.id, params.targetId))
        .limit(1);
      if (!reply) return;

      const mappedStatus = params.newStatus === "hidden_by_author" ? "deleted" : params.newStatus;
      await tx
        .update(forumReplies)
        .set({
          status: mappedStatus,
          deletedAt: mappedStatus === "deleted" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(forumReplies.id, params.targetId));

      await this.purgeNotificationsForTargetInTx(tx, "forum_reply", params.targetId);

      const [topic] = await tx
        .select({
          id: forumTopics.id,
          forumId: forumTopics.forumId,
          authorUserId: forumTopics.authorUserId,
          publishedAt: forumTopics.publishedAt,
          createdAt: forumTopics.createdAt,
        })
        .from(forumTopics)
        .where(eq(forumTopics.id, reply.topicId))
        .limit(1);

      if (topic) {
        const countRes = await tx.execute(sql`
          SELECT count(*)::int AS n FROM "app"."forum_replies"
          WHERE "topic_id" = ${topic.id}::uuid AND "status" = 'published'
        `);
        const repliesCount = Number(
          ((countRes as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
        );
        const [latestReply] = await tx
          .select({
            id: forumReplies.id,
            authorUserId: forumReplies.authorUserId,
            publishedAt: forumReplies.publishedAt,
            createdAt: forumReplies.createdAt,
          })
          .from(forumReplies)
          .where(and(eq(forumReplies.topicId, topic.id), eq(forumReplies.status, "published")))
          .orderBy(desc(forumReplies.replyNumber))
          .limit(1);

        await tx
          .update(forumTopics)
          .set({
            repliesCount,
            lastReplyId: latestReply?.id ?? null,
            lastActivityUserId: latestReply?.authorUserId ?? topic.authorUserId,
            lastActivityAt:
              latestReply?.publishedAt ??
              latestReply?.createdAt ??
              topic.publishedAt ??
              topic.createdAt,
            updatedAt: params.now,
          })
          .where(eq(forumTopics.id, topic.id));

        await this.recalculateForumStatsInTx(tx, topic.forumId, params.now);
      }
      return;
    }

    if (params.targetType === "forum_signature") {
      const mappedStatus = params.newStatus === "hidden_by_author" ? "deleted" : params.newStatus;
      await tx
        .update(forumSignatures)
        .set({
          status: mappedStatus,
          updatedAt: params.now,
        })
        .where(eq(forumSignatures.userId, params.targetId));

      await this.purgeNotificationsForTargetInTx(tx, "forum_signature", params.targetId);
      return;
    }

    if (params.targetType === "message") {
      const mappedStatus =
        params.newStatus === "quarantined"
          ? "quarantined"
          : params.newStatus === "rejected"
            ? "rejected"
            : "removed";
      const [msg] = await tx
        .update(messages)
        .set({
          status: mappedStatus,
          removedAt: mappedStatus === "removed" ? params.now : undefined,
          updatedAt: params.now,
        })
        .where(eq(messages.id, params.targetId))
        .returning({ id: messages.id, conversationId: messages.conversationId, seq: messages.seq });

      await tx
        .delete(messageSearchTokens)
        .where(eq(messageSearchTokens.messageId, params.targetId));
      await this.purgeNotificationsForTargetInTx(tx, "message", params.targetId);

      if (msg) {
        await tx.insert(realtimeOutboxEvents).values({
          eventType: "message.removed",
          targetRoom: `conv:${msg.conversationId}`,
          payloadJson: {
            conversationId: msg.conversationId,
            messageId: msg.id,
            seq: msg.seq,
            status: mappedStatus,
          },
          createdAt: params.now,
        });
      }
      return;
    }

    if (params.targetType === "conversation") {
      const mappedStatus = params.newStatus === "quarantined" ? "quarantined" : "removed";
      await tx
        .update(conversations)
        .set({ status: mappedStatus, updatedAt: params.now })
        .where(eq(conversations.id, params.targetId));
      await tx
        .delete(messageSearchTokens)
        .where(eq(messageSearchTokens.conversationId, params.targetId));
      await this.purgeNotificationsForTargetInTx(tx, "conversation", params.targetId);
      return;
    }

    if (params.targetType === "community") {
      const mappedStatus = params.newStatus === "quarantined" ? "quarantined" : "removed";
      await tx
        .update(communities)
        .set({ status: mappedStatus, updatedAt: params.now })
        .where(eq(communities.id, params.targetId));
      await this.purgeNotificationsForTargetInTx(tx, "community", params.targetId);
      return;
    }

    if (params.targetType === "community_announcement") {
      const mappedStatus = params.newStatus === "quarantined" ? "quarantined" : "removed";
      await tx
        .update(communityAnnouncements)
        .set({ status: mappedStatus, updatedAt: params.now })
        .where(eq(communityAnnouncements.id, params.targetId));
      await this.purgeNotificationsForTargetInTx(tx, "community_announcement", params.targetId);
      return;
    }
  }

  async recalculateForumStatsInTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    forumId: string,
    now: Date,
  ): Promise<void> {
    const countsRes = await tx.execute(sql`
      SELECT
        count(*)::int AS topics_count,
        coalesce(sum("replies_count"), 0)::int AS replies_count
      FROM "app"."forum_topics"
      WHERE "forum_id" = ${forumId}::uuid AND "status" = 'published'
    `);
    const countsRow = ((
      countsRes as { rows?: Array<{ topics_count: number; replies_count: number }> }
    ).rows ?? [])[0];

    const [latestTopic] = await tx
      .select({
        id: forumTopics.id,
        lastReplyId: forumTopics.lastReplyId,
        lastActivityAt: forumTopics.lastActivityAt,
        lastActivityUserId: forumTopics.lastActivityUserId,
      })
      .from(forumTopics)
      .where(and(eq(forumTopics.forumId, forumId), eq(forumTopics.status, "published")))
      .orderBy(desc(forumTopics.lastActivityAt))
      .limit(1);

    await tx
      .update(forums)
      .set({
        topicsCount: Number(countsRow?.topics_count ?? 0),
        repliesCount: Number(countsRow?.replies_count ?? 0),
        lastTopicId: latestTopic?.id ?? null,
        lastReplyId: latestTopic?.lastReplyId ?? null,
        lastActivityAt: latestTopic?.lastActivityAt ?? null,
        lastActivityUserId: latestTopic?.lastActivityUserId ?? null,
        updatedAt: now,
      })
      .where(eq(forums.id, forumId));
  }

  async purgeChildCommentNotificationsInTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    targetType: "post" | "blog_entry" | "bulletin",
    targetId: string,
  ): Promise<void> {
    await tx.execute(sql`
      DELETE FROM app.notifications
      WHERE target_type = 'comment'
        AND target_id IN (
          SELECT id FROM app.content_comments
          WHERE target_type = ${targetType} AND target_id = ${targetId}::uuid
        )
    `);
  }

  async detachHashtagsInTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    targetType: "post" | "blog_entry" | "bulletin",
    targetId: string,
  ): Promise<void> {
    await tx
      .delete(contentHashtags)
      .where(
        and(eq(contentHashtags.targetType, targetType), eq(contentHashtags.targetId, targetId)),
      );
  }

  async purgeNotificationsForTargetInTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    targetType: string,
    targetId: string,
  ): Promise<void> {
    await tx
      .delete(notifications)
      .where(and(eq(notifications.targetType, targetType), eq(notifications.targetId, targetId)));
  }

  async getDbHandle(): Promise<DbHandle> {
    return this.dbHandle;
  }
}
