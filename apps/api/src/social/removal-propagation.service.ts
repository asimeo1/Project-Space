import {
  blogFeaturedEntries,
  blogRankingSnapshots,
  blogs,
  bulletins,
  contentComments,
  contentHashtags,
  notifications,
  posts,
} from "@retro-social/db";
import { and, eq, sql, type DbHandle } from "@retro-social/db/client";

export type RemovalTargetType = "post" | "blog_entry" | "bulletin" | "comment";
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
    }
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
