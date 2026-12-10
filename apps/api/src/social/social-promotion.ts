import {
  blogCategories,
  blogFeaturedEntries,
  blogMedia,
  blogQualityAssessments,
  blogQualityConfigs,
  blogRankingSnapshots,
  blogRevisions,
  blogs,
  bulletinMedia,
  bulletinRevisions,
  bulletins,
  contentCommentRevisions,
  contentComments,
  contentHashtags,
  postMedia,
  postRevisions,
  posts,
} from "@retro-social/db";
import { and, eq, sql } from "@retro-social/db/client";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import {
  assessBlogQuality,
  DEFAULT_BLOG_QUALITY_CONFIG,
  SyntheticLocalBlogQualityProvider,
  UnconfiguredBlogQualityProvider,
  type BlogQualityConfigSnapshot,
  type ModerationLifecycleState,
} from "@retro-social/moderation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxHandle = any;

export interface Phase6ModerationPromotionResult {
  handled: boolean;
  entityType?: "post" | "comment" | "blog_entry" | "bulletin";
  entityId?: string;
  promoted: boolean;
  suppressed: boolean;
}

const TERMINAL_OR_RESTRICTED_STATUSES = new Set([
  "deleted",
  "removed",
  "quarantined",
  "expired",
  "hidden_by_author",
]);

async function isAuthorEligibleForPromotionInTx(
  tx: TxHandle,
  authorUserId: string,
  now: Date,
): Promise<boolean> {
  const userRes = await tx.execute(sql`
    SELECT account_status FROM app.users WHERE id = ${authorUserId}::uuid LIMIT 1
  `);
  const accountStatus = (userRes.rows[0] as { account_status?: string } | undefined)
    ?.account_status;
  if (accountStatus !== "active" && accountStatus !== "restricted") {
    return false;
  }
  const enfRes = await tx.execute(sql`
    SELECT 1 FROM app.account_enforcements
    WHERE user_id = ${authorUserId}::uuid
      AND status = 'active'
      AND reversed_at IS NULL
      AND expired_at IS NULL
      AND (ends_at IS NULL OR ends_at > ${now.toISOString()}::timestamptz)
      AND enforcement_type IN ('suspend', 'terminate', 'emergency_lock', 'mute')
    LIMIT 1
  `);
  return enfRes.rows.length === 0;
}

async function areMediaObjectsApprovedInTx(
  tx: TxHandle,
  ownerUserId: string,
  mediaIds: string[],
): Promise<boolean> {
  const unique = Array.from(new Set(mediaIds.filter(Boolean)));
  if (unique.length === 0) return true;
  for (const mediaId of unique) {
    const res = await tx.execute(sql`
      SELECT mo.upload_state, mi.lifecycle_state
      FROM app.media_objects mo
      JOIN app.moderation_items mi ON mi.id = mo.moderation_item_id
      WHERE mo.id = ${mediaId}::uuid
        AND mo.owner_user_id = ${ownerUserId}::uuid
      LIMIT 1
    `);
    const row = res.rows[0] as { upload_state?: string; lifecycle_state?: string } | undefined;
    if (!row || row.upload_state !== "approved" || row.lifecycle_state !== "approved") {
      return false;
    }
  }
  return true;
}

export async function isAuthorAdultVerifiedInTx(
  tx: TxHandle,
  authorUserId: string,
): Promise<boolean> {
  const res = await tx.execute(sql`
    SELECT age_band FROM app.user_age_state WHERE user_id = ${authorUserId}::uuid LIMIT 1
  `);
  const ageBand = (res.rows[0] as { age_band?: string } | undefined)?.age_band;
  return ageBand === "adult";
}

export async function syncHashtagsInTx(
  tx: TxHandle,
  targetType: "post" | "blog_entry" | "bulletin",
  targetId: string,
  normalizedTags: string[],
  now: Date,
  isPublicEligible = false,
): Promise<void> {
  await tx
    .delete(contentHashtags)
    .where(and(eq(contentHashtags.targetType, targetType), eq(contentHashtags.targetId, targetId)));

  const deduped = Array.from(new Set(normalizedTags.map((t) => t.toLowerCase()).filter(Boolean)));
  for (const tag of deduped) {
    const existingRes = await tx.execute(sql`
      INSERT INTO app.hashtags (normalized_tag, display_tag, status, created_at, updated_at)
      VALUES (${tag}, ${tag}, 'active', ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
      ON CONFLICT (normalized_tag) DO UPDATE SET updated_at = EXCLUDED.updated_at
      RETURNING id, status
    `);
    const tagRow = existingRes.rows[0] as { id: string; status: string } | undefined;
    if (!tagRow || tagRow.status === "blocked") continue;

    await tx
      .insert(contentHashtags)
      .values({
        hashtagId: tagRow.id,
        targetType,
        targetId,
        isPublicEligible,
        createdAt: now,
      })
      .onConflictDoNothing();
  }
}

async function emitGroupedNotificationInTx(
  tx: TxHandle,
  params: {
    recipientUserId: string;
    actorUserId: string | null;
    eventType:
      "post_comment" | "comment_reply" | "blog_comment" | "bulletin_reply" | "blog_subscription";
    targetType: "post" | "comment" | "blog_entry" | "bulletin";
    targetId: string;
    groupKey: string;
    safeSummary: string;
    linkPath: string;
    now: Date;
  },
): Promise<void> {
  if (params.actorUserId && params.actorUserId === params.recipientUserId) return;

  if (params.actorUserId) {
    const blockCheck = await tx.execute(sql`
      SELECT 1 FROM app.user_blocks
      WHERE (blocker_user_id = ${params.recipientUserId}::uuid AND blocked_user_id = ${params.actorUserId}::uuid)
         OR (blocker_user_id = ${params.actorUserId}::uuid AND blocked_user_id = ${params.recipientUserId}::uuid)
      LIMIT 1
    `);
    if (blockCheck.rows.length > 0) return;
  }

  const prefRes = await tx.execute(sql`
    SELECT in_app_comments, in_app_blogs, in_app_bulletins
    FROM app.notification_preferences
    WHERE user_id = ${params.recipientUserId}::uuid
    LIMIT 1
  `);
  const pref = prefRes.rows[0] as
    { in_app_comments: boolean; in_app_blogs: boolean; in_app_bulletins: boolean } | undefined;
  if (pref) {
    if (
      (params.eventType === "post_comment" ||
        params.eventType === "comment_reply" ||
        params.eventType === "blog_comment") &&
      !pref.in_app_comments
    ) {
      return;
    }
    if (params.eventType === "bulletin_reply" && !pref.in_app_bulletins) return;
    if (params.eventType === "blog_subscription" && !pref.in_app_blogs) return;
  }

  const metaJson = JSON.stringify({ linkPath: params.linkPath, count: 1 });
  await tx.execute(sql`
    INSERT INTO app.notifications (
      recipient_user_id, actor_user_id, event_type, target_type, target_id,
      group_key, safe_summary, metadata_json, read_at, created_at, updated_at
    ) VALUES (
      ${params.recipientUserId}::uuid,
      ${params.actorUserId}::uuid,
      ${params.eventType},
      ${params.targetType},
      ${params.targetId}::uuid,
      ${params.groupKey},
      ${params.safeSummary},
      ${metaJson}::jsonb,
      NULL,
      ${params.now.toISOString()}::timestamptz,
      ${params.now.toISOString()}::timestamptz
    )
    ON CONFLICT (recipient_user_id, group_key) DO UPDATE SET
      actor_user_id = EXCLUDED.actor_user_id,
      safe_summary = EXCLUDED.safe_summary,
      metadata_json = jsonb_set(
        EXCLUDED.metadata_json,
        '{count}',
        to_jsonb(COALESCE((app.notifications.metadata_json->>'count')::int, 1) + 1)
      ),
      read_at = NULL,
      updated_at = EXCLUDED.updated_at
  `);
}

export async function applyPhase6SocialModerationOutcomeInTx(
  tx: TxHandle,
  params: {
    moderationItemId: string;
    targetState: ModerationLifecycleState;
    now: Date;
    blogQualityProviderMode?: "unconfigured" | "synthetic_local_adapter" | "external_configured";
    appEnv?: string;
  },
): Promise<Phase6ModerationPromotionResult> {
  const nowIso = params.now.toISOString();

  // ---- 1. Post Revisions ----
  const postRevRes = await tx.execute(sql`
    SELECT id, post_id, author_user_id, revision_number, body_text, mood_text, visibility,
           hashtags_json, media_ids_json, status
    FROM app.post_revisions
    WHERE moderation_item_id = ${params.moderationItemId}::uuid
    ORDER BY revision_number DESC
    LIMIT 1
    FOR UPDATE
  `);
  const postRev = postRevRes.rows[0] as
    | {
        id: string;
        post_id: string;
        author_user_id: string;
        revision_number: number;
        body_text: string;
        mood_text: string | null;
        visibility: string;
        hashtags_json: string[];
        media_ids_json: string[];
        status: string;
      }
    | undefined;

  if (postRev) {
    const postRes = await tx.execute(sql`
      SELECT id, status, published_revision_id, published_revision_number, published_at
      FROM app.posts
      WHERE id = ${postRev.post_id}::uuid
      FOR UPDATE
    `);
    const post = postRes.rows[0] as
      | {
          id: string;
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
          published_at: Date | null;
        }
      | undefined;
    if (!post) return { handled: true, entityType: "post", promoted: false, suppressed: false };

    if (params.targetState === "approved") {
      if (
        TERMINAL_OR_RESTRICTED_STATUSES.has(post.status) ||
        postRev.status !== "pending_moderation" ||
        postRev.revision_number <= Number(post.published_revision_number)
      ) {
        return {
          handled: true,
          entityType: "post",
          entityId: post.id,
          promoted: false,
          suppressed: false,
        };
      }

      const mediaIds = Array.isArray(postRev.media_ids_json) ? postRev.media_ids_json : [];
      const [authorOk, mediaOk] = await Promise.all([
        isAuthorEligibleForPromotionInTx(tx, postRev.author_user_id, params.now),
        areMediaObjectsApprovedInTx(tx, postRev.author_user_id, mediaIds),
      ]);
      if (!authorOk || !mediaOk) {
        await tx
          .update(postRevisions)
          .set({ status: "rejected", updatedAt: params.now })
          .where(eq(postRevisions.id, postRev.id));
        return {
          handled: true,
          entityType: "post",
          entityId: post.id,
          promoted: false,
          suppressed: false,
        };
      }

      await tx
        .update(postRevisions)
        .set({ status: "superseded", updatedAt: params.now })
        .where(
          and(eq(postRevisions.postId, post.id), eq(postRevisions.status, "approved_published")),
        );
      await tx
        .update(postRevisions)
        .set({ status: "approved_published", publishedAt: params.now, updatedAt: params.now })
        .where(eq(postRevisions.id, postRev.id));

      const isEdit = Number(post.published_revision_number) > 0;
      await tx
        .update(posts)
        .set({
          status: "published",
          bodyText: postRev.body_text,
          moodText: postRev.mood_text,
          visibility: postRev.visibility,
          publishedRevisionId: postRev.id,
          publishedRevisionNumber: postRev.revision_number,
          publishedAt: post.published_at ? new Date(post.published_at) : params.now,
          editedAt: isEdit ? params.now : null,
          updatedAt: params.now,
        })
        .where(eq(posts.id, post.id));

      await tx.delete(postMedia).where(eq(postMedia.postId, post.id));
      for (let i = 0; i < mediaIds.length; i++) {
        await tx
          .insert(postMedia)
          .values({
            postId: post.id,
            mediaObjectId: mediaIds[i]!,
            sortOrder: i,
            createdAt: params.now,
          })
          .onConflictDoNothing();
      }

      const tags = Array.isArray(postRev.hashtags_json) ? postRev.hashtags_json : [];
      const authorIsAdult = await isAuthorAdultVerifiedInTx(tx, postRev.author_user_id);
      const isPublicEligible = postRev.visibility === "public" && authorIsAdult;
      await syncHashtagsInTx(tx, "post", post.id, tags, params.now, isPublicEligible);
      if (!isEdit) {
        await enqueueProgressionEventSafe(tx, {
          userId: postRev.author_user_id,
          eventType: "post_published",
          sourceEntityType: "post",
          sourceEntityId: post.id,
          idempotencyKey: `post_published:${post.id}`,
          metadata: { charLength: postRev.body_text.length },
          occurredAt: params.now,
        });
      }
      return {
        handled: true,
        entityType: "post",
        entityId: post.id,
        promoted: true,
        suppressed: false,
      };
    }

    if (
      params.targetState === "rejected" ||
      params.targetState === "quarantined" ||
      params.targetState === "removed"
    ) {
      const revStatus = params.targetState === "rejected" ? "rejected" : "quarantined";
      await tx
        .update(postRevisions)
        .set({ status: revStatus, updatedAt: params.now })
        .where(eq(postRevisions.id, postRev.id));

      const isActiveRevision =
        post.published_revision_id === postRev.id || Number(post.published_revision_number) === 0;
      if (isActiveRevision) {
        const nextPostStatus =
          params.targetState === "removed"
            ? "removed"
            : params.targetState === "quarantined"
              ? "quarantined"
              : "rejected";
        await tx
          .update(posts)
          .set({ status: nextPostStatus, updatedAt: params.now })
          .where(eq(posts.id, post.id));
        await syncHashtagsInTx(tx, "post", post.id, [], params.now);
        await tx.execute(sql`
          DELETE FROM app.notifications WHERE target_type = 'post' AND target_id = ${post.id}::uuid
        `);
      }
      return {
        handled: true,
        entityType: "post",
        entityId: post.id,
        promoted: false,
        suppressed: isActiveRevision,
      };
    }
    return {
      handled: true,
      entityType: "post",
      entityId: post.id,
      promoted: false,
      suppressed: false,
    };
  }

  // ---- 2. Unified Comment Revisions ----
  const cRevRes = await tx.execute(sql`
    SELECT id, comment_id, author_user_id, revision_number, body_text, status
    FROM app.content_comment_revisions
    WHERE moderation_item_id = ${params.moderationItemId}::uuid
    ORDER BY revision_number DESC
    LIMIT 1
    FOR UPDATE
  `);
  const cRev = cRevRes.rows[0] as
    | {
        id: string;
        comment_id: string;
        author_user_id: string;
        revision_number: number;
        body_text: string;
        status: string;
      }
    | undefined;

  if (cRev) {
    const cRes = await tx.execute(sql`
      SELECT id, target_type, target_id, author_user_id, parent_comment_id, status,
             published_revision_id, published_revision_number
      FROM app.content_comments
      WHERE id = ${cRev.comment_id}::uuid
      FOR UPDATE
    `);
    const comment = cRes.rows[0] as
      | {
          id: string;
          target_type: string;
          target_id: string;
          author_user_id: string;
          parent_comment_id: string | null;
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
        }
      | undefined;
    if (!comment) {
      return { handled: true, entityType: "comment", promoted: false, suppressed: false };
    }

    if (params.targetState === "approved") {
      if (
        TERMINAL_OR_RESTRICTED_STATUSES.has(comment.status) ||
        cRev.status !== "pending_moderation" ||
        cRev.revision_number <= Number(comment.published_revision_number)
      ) {
        return {
          handled: true,
          entityType: "comment",
          entityId: comment.id,
          promoted: false,
          suppressed: false,
        };
      }

      const authorOk = await isAuthorEligibleForPromotionInTx(tx, cRev.author_user_id, params.now);
      if (!authorOk) {
        await tx
          .update(contentCommentRevisions)
          .set({ status: "rejected", updatedAt: params.now })
          .where(eq(contentCommentRevisions.id, cRev.id));
        return {
          handled: true,
          entityType: "comment",
          entityId: comment.id,
          promoted: false,
          suppressed: false,
        };
      }

      if (cRev.revision_number > Number(comment.published_revision_number)) {
        const wasPublished = comment.status === "published";
        await tx
          .update(contentCommentRevisions)
          .set({ status: "superseded", updatedAt: params.now })
          .where(
            and(
              eq(contentCommentRevisions.commentId, comment.id),
              eq(contentCommentRevisions.status, "approved_published"),
            ),
          );
        await tx
          .update(contentCommentRevisions)
          .set({ status: "approved_published", updatedAt: params.now })
          .where(eq(contentCommentRevisions.id, cRev.id));

        await tx
          .update(contentComments)
          .set({
            status: "published",
            bodyText: cRev.body_text,
            publishedRevisionId: cRev.id,
            publishedRevisionNumber: cRev.revision_number,
            editedAt: Number(comment.published_revision_number) > 0 ? params.now : null,
            updatedAt: params.now,
          })
          .where(eq(contentComments.id, comment.id));

        if (!wasPublished) {
          await enqueueProgressionEventSafe(tx, {
            userId: comment.author_user_id,
            eventType: "comment_created",
            sourceEntityType: "comment",
            sourceEntityId: comment.id,
            idempotencyKey: `comment_created:${comment.id}`,
            metadata: { charLength: cRev.body_text.length, targetType: comment.target_type },
            occurredAt: params.now,
          });
          if (comment.parent_comment_id) {
            await tx.execute(sql`
              UPDATE app.content_comments
              SET replies_count = replies_count + 1, updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.parent_comment_id}::uuid
            `);
            const parentRow = await tx.execute(sql`
              SELECT author_user_id FROM app.content_comments WHERE id = ${comment.parent_comment_id}::uuid
            `);
            const parentAuthor = (parentRow.rows[0] as { author_user_id?: string } | undefined)
              ?.author_user_id;
            if (parentAuthor) {
              await emitGroupedNotificationInTx(tx, {
                recipientUserId: parentAuthor,
                actorUserId: comment.author_user_id,
                eventType: "comment_reply",
                targetType: "comment",
                targetId: comment.parent_comment_id,
                groupKey: `comment_reply:${comment.parent_comment_id}`,
                safeSummary: "New reply to your comment",
                linkPath:
                  comment.target_type === "post"
                    ? `/posts/${comment.target_id}`
                    : comment.target_type === "blog_entry"
                      ? `/blog/${comment.target_id}`
                      : `/bulletins/${comment.target_id}`,
                now: params.now,
              });
            }
          }

          if (comment.target_type === "post") {
            await tx.execute(sql`
              UPDATE app.posts
              SET comments_count = comments_count + 1, updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.target_id}::uuid
            `);
            const pRow = await tx.execute(sql`
              SELECT author_user_id FROM app.posts WHERE id = ${comment.target_id}::uuid
            `);
            const pAuthor = (pRow.rows[0] as { author_user_id?: string } | undefined)
              ?.author_user_id;
            if (pAuthor) {
              await emitGroupedNotificationInTx(tx, {
                recipientUserId: pAuthor,
                actorUserId: comment.author_user_id,
                eventType: "post_comment",
                targetType: "post",
                targetId: comment.target_id,
                groupKey: `post_comment:${comment.target_id}`,
                safeSummary: "New comment on your post",
                linkPath: `/posts/${comment.target_id}`,
                now: params.now,
              });
            }
          } else if (comment.target_type === "blog_entry") {
            await tx.execute(sql`
              UPDATE app.blogs
              SET comments_count = comments_count + 1, updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.target_id}::uuid
            `);
            const bRow = await tx.execute(sql`
              SELECT author_user_id, slug FROM app.blogs WHERE id = ${comment.target_id}::uuid
            `);
            const bData = bRow.rows[0] as { author_user_id?: string; slug?: string } | undefined;
            if (bData?.author_user_id) {
              await emitGroupedNotificationInTx(tx, {
                recipientUserId: bData.author_user_id,
                actorUserId: comment.author_user_id,
                eventType: "blog_comment",
                targetType: "blog_entry",
                targetId: comment.target_id,
                groupKey: `blog_comment:${comment.target_id}`,
                safeSummary: "New comment on your blog entry",
                linkPath: `/blog/${bData.slug ?? comment.target_id}`,
                now: params.now,
              });
            }
          } else if (comment.target_type === "bulletin") {
            await tx.execute(sql`
              UPDATE app.bulletins
              SET replies_count = replies_count + 1, updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.target_id}::uuid
            `);
            const bulRow = await tx.execute(sql`
              SELECT author_user_id FROM app.bulletins WHERE id = ${comment.target_id}::uuid
            `);
            const bulAuthor = (bulRow.rows[0] as { author_user_id?: string } | undefined)
              ?.author_user_id;
            if (bulAuthor) {
              await emitGroupedNotificationInTx(tx, {
                recipientUserId: bulAuthor,
                actorUserId: comment.author_user_id,
                eventType: "bulletin_reply",
                targetType: "bulletin",
                targetId: comment.target_id,
                groupKey: `bulletin_reply:${comment.target_id}`,
                safeSummary: "New reply on your bulletin",
                linkPath: `/bulletins/${comment.target_id}`,
                now: params.now,
              });
            }
          }
        }
        return {
          handled: true,
          entityType: "comment",
          entityId: comment.id,
          promoted: true,
          suppressed: false,
        };
      }
      return {
        handled: true,
        entityType: "comment",
        entityId: comment.id,
        promoted: false,
        suppressed: false,
      };
    }

    if (
      params.targetState === "rejected" ||
      params.targetState === "quarantined" ||
      params.targetState === "removed"
    ) {
      const revStatus = params.targetState === "rejected" ? "rejected" : "quarantined";
      await tx
        .update(contentCommentRevisions)
        .set({ status: revStatus, updatedAt: params.now })
        .where(eq(contentCommentRevisions.id, cRev.id));

      const isActiveRevision =
        comment.published_revision_id === cRev.id ||
        Number(comment.published_revision_number) === 0;
      if (isActiveRevision) {
        const wasPublished = comment.status === "published";
        const nextStatus =
          params.targetState === "removed"
            ? "removed"
            : params.targetState === "quarantined"
              ? "quarantined"
              : "rejected";
        await tx
          .update(contentComments)
          .set({ status: nextStatus, updatedAt: params.now })
          .where(eq(contentComments.id, comment.id));

        if (wasPublished) {
          if (comment.parent_comment_id) {
            await tx.execute(sql`
              UPDATE app.content_comments
              SET replies_count = GREATEST(0, replies_count - 1), updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.parent_comment_id}::uuid
            `);
          }
          if (comment.target_type === "post") {
            await tx.execute(sql`
              UPDATE app.posts
              SET comments_count = GREATEST(0, comments_count - 1), updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.target_id}::uuid
            `);
          } else if (comment.target_type === "blog_entry") {
            await tx.execute(sql`
              UPDATE app.blogs
              SET comments_count = GREATEST(0, comments_count - 1), updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.target_id}::uuid
            `);
          } else if (comment.target_type === "bulletin") {
            await tx.execute(sql`
              UPDATE app.bulletins
              SET replies_count = GREATEST(0, replies_count - 1), updated_at = ${nowIso}::timestamptz
              WHERE id = ${comment.target_id}::uuid
            `);
          }
        }
      }
      return {
        handled: true,
        entityType: "comment",
        entityId: comment.id,
        promoted: false,
        suppressed: isActiveRevision,
      };
    }
    return {
      handled: true,
      entityType: "comment",
      entityId: comment.id,
      promoted: false,
      suppressed: false,
    };
  }

  // ---- 3. Blog Revisions ----
  const bRevRes = await tx.execute(sql`
    SELECT id, blog_id, author_user_id, revision_number, title, category_id, excerpt,
           sanitized_html, plain_text, content_sha256, simhash64, mood_text, cover_media_id,
           visibility, comment_policy, hashtags_json, inline_media_ids_json, status
    FROM app.blog_revisions
    WHERE moderation_item_id = ${params.moderationItemId}::uuid
    ORDER BY revision_number DESC
    LIMIT 1
    FOR UPDATE
  `);
  const bRev = bRevRes.rows[0] as
    | {
        id: string;
        blog_id: string;
        author_user_id: string;
        revision_number: number;
        title: string;
        category_id: string;
        excerpt: string;
        sanitized_html: string;
        plain_text: string;
        content_sha256: string;
        simhash64: string;
        mood_text: string | null;
        cover_media_id: string | null;
        visibility: string;
        comment_policy: string;
        hashtags_json: string[];
        inline_media_ids_json: string[];
        status: string;
      }
    | undefined;

  if (bRev) {
    const blogRes = await tx.execute(sql`
      SELECT id, slug, author_user_id, status, schedule_status, scheduled_publish_at,
             published_revision_id, published_revision_number, published_at, is_official
      FROM app.blogs
      WHERE id = ${bRev.blog_id}::uuid
      FOR UPDATE
    `);
    const blog = blogRes.rows[0] as
      | {
          id: string;
          slug: string;
          author_user_id: string;
          status: string;
          schedule_status: string;
          scheduled_publish_at: Date | null;
          published_revision_id: string | null;
          published_revision_number: number;
          published_at: Date | null;
          is_official: boolean;
        }
      | undefined;
    if (!blog) {
      return { handled: true, entityType: "blog_entry", promoted: false, suppressed: false };
    }

    if (params.targetState === "approved") {
      const isFutureScheduled =
        blog.schedule_status === "scheduled" &&
        blog.scheduled_publish_at &&
        new Date(blog.scheduled_publish_at).getTime() > params.now.getTime();

      if (isFutureScheduled) {
        await tx
          .update(blogRevisions)
          .set({ status: "scheduled", updatedAt: params.now })
          .where(eq(blogRevisions.id, bRev.id));
        return {
          handled: true,
          entityType: "blog_entry",
          entityId: blog.id,
          promoted: false,
          suppressed: false,
        };
      }

      if (
        TERMINAL_OR_RESTRICTED_STATUSES.has(blog.status) ||
        (bRev.status !== "pending_moderation" && bRev.status !== "scheduled") ||
        bRev.revision_number <= Number(blog.published_revision_number)
      ) {
        return {
          handled: true,
          entityType: "blog_entry",
          entityId: blog.id,
          promoted: false,
          suppressed: false,
        };
      }

      const inlineIdsCheck = Array.isArray(bRev.inline_media_ids_json)
        ? bRev.inline_media_ids_json
        : [];
      const allBlogMediaIds = [
        ...(bRev.cover_media_id ? [bRev.cover_media_id] : []),
        ...inlineIdsCheck,
      ];
      const [authorOk, mediaOk] = await Promise.all([
        isAuthorEligibleForPromotionInTx(tx, blog.author_user_id, params.now),
        areMediaObjectsApprovedInTx(tx, blog.author_user_id, allBlogMediaIds),
      ]);
      if (!authorOk || !mediaOk) {
        await tx
          .update(blogRevisions)
          .set({ status: "rejected", updatedAt: params.now })
          .where(eq(blogRevisions.id, bRev.id));
        return {
          handled: true,
          entityType: "blog_entry",
          entityId: blog.id,
          promoted: false,
          suppressed: false,
        };
      }

      if (bRev.revision_number > Number(blog.published_revision_number)) {
        const qualityOutcome = await runInlineBlogQualityAssessmentInTx(tx, {
          blogId: blog.id,
          blogRevisionId: bRev.id,
          authorUserId: blog.author_user_id,
          categoryId: bRev.category_id,
          title: bRev.title,
          plainText: bRev.plain_text,
          contentSha256: bRev.content_sha256,
          simhash64: bRev.simhash64,
          hashtags: Array.isArray(bRev.hashtags_json) ? bRev.hashtags_json : [],
          isOfficial: blog.is_official,
          now: params.now,
          providerMode: params.blogQualityProviderMode ?? "synthetic_local_adapter",
          appEnv: params.appEnv ?? "local",
        });

        await tx
          .update(blogRevisions)
          .set({ status: "superseded", updatedAt: params.now })
          .where(
            and(eq(blogRevisions.blogId, blog.id), eq(blogRevisions.status, "approved_published")),
          );
        await tx
          .update(blogRevisions)
          .set({ status: "approved_published", publishedAt: params.now, updatedAt: params.now })
          .where(eq(blogRevisions.id, bRev.id));

        const words = bRev.plain_text.match(/[\p{L}\p{N}]+/gu) ?? [];
        const estMinutes = Math.max(1, Math.ceil(words.length / 200));
        const isFirstPublish = Number(blog.published_revision_number) === 0;
        const nextBlogStatus =
          qualityOutcome.qualityState === "rejected_spam" ? "rejected" : "published";

        await tx
          .update(blogs)
          .set({
            status: nextBlogStatus,
            title: bRev.title,
            categoryId: bRev.category_id,
            excerpt: bRev.excerpt,
            sanitizedHtml: bRev.sanitized_html,
            plainText: bRev.plain_text,
            contentSha256: bRev.content_sha256,
            simhash64: bRev.simhash64,
            moodText: bRev.mood_text,
            coverMediaId: bRev.cover_media_id,
            visibility: bRev.visibility,
            commentPolicy: bRev.comment_policy,
            estimatedReadMinutes: estMinutes,
            publishedRevisionId: bRev.id,
            publishedRevisionNumber: bRev.revision_number,
            qualityState: qualityOutcome.qualityState,
            qualityScore: qualityOutcome.qualityScore ?? 0,
            scheduleStatus:
              blog.schedule_status === "scheduled" ? "published" : blog.schedule_status,
            publishedAt: blog.published_at ? new Date(blog.published_at) : params.now,
            editedAt: !isFirstPublish ? params.now : null,
            updatedAt: params.now,
          })
          .where(eq(blogs.id, blog.id));

        await tx.delete(blogMedia).where(eq(blogMedia.blogId, blog.id));
        if (bRev.cover_media_id) {
          await tx
            .insert(blogMedia)
            .values({
              blogId: blog.id,
              mediaObjectId: bRev.cover_media_id,
              role: "cover",
              createdAt: params.now,
            })
            .onConflictDoNothing();
        }
        const inlineIds = Array.isArray(bRev.inline_media_ids_json)
          ? bRev.inline_media_ids_json
          : [];
        for (const inlineMediaId of inlineIds) {
          await tx
            .insert(blogMedia)
            .values({
              blogId: blog.id,
              mediaObjectId: inlineMediaId,
              role: "inline",
              createdAt: params.now,
            })
            .onConflictDoNothing();
        }

        const tags = Array.isArray(bRev.hashtags_json) ? bRev.hashtags_json : [];
        const authorIsAdult = await isAuthorAdultVerifiedInTx(tx, blog.author_user_id);
        const isPublicEligible =
          nextBlogStatus === "published" && bRev.visibility === "public" && authorIsAdult;
        await syncHashtagsInTx(
          tx,
          "blog_entry",
          blog.id,
          nextBlogStatus === "published" ? tags : [],
          params.now,
          isPublicEligible,
        );

        if (isFirstPublish && nextBlogStatus === "published" && bRev.visibility !== "private") {
          // H-3: Only notify subscribers who are permitted to view this entry (friends check for friends_only or minor authors)
          const requiresFriendship = bRev.visibility === "friends_only" || !authorIsAdult;
          const subs = requiresFriendship
            ? await tx.execute(sql`
                SELECT bs.subscriber_user_id
                FROM app.blog_subscriptions bs
                JOIN app.friendships f
                  ON (f.user_low_id = LEAST(bs.subscriber_user_id, bs.author_user_id)
                      AND f.user_high_id = GREATEST(bs.subscriber_user_id, bs.author_user_id))
                WHERE bs.author_user_id = ${blog.author_user_id}::uuid
                LIMIT 250
              `)
            : await tx.execute(sql`
                SELECT subscriber_user_id FROM app.blog_subscriptions
                WHERE author_user_id = ${blog.author_user_id}::uuid
                LIMIT 250
              `);
          const safeSummary = requiresFriendship
            ? "New blog entry from a friend you subscribe to"
            : `New blog entry: ${bRev.title.slice(0, 80)}`;
          for (const sub of subs.rows as Array<{ subscriber_user_id: string }>) {
            await emitGroupedNotificationInTx(tx, {
              recipientUserId: sub.subscriber_user_id,
              actorUserId: blog.author_user_id,
              eventType: "blog_subscription",
              targetType: "blog_entry",
              targetId: blog.id,
              groupKey: `blog_sub:${blog.id}`,
              safeSummary,
              linkPath: `/blog/${blog.slug}`,
              now: params.now,
            });
          }
        }

        if (nextBlogStatus === "published") {
          await enqueueProgressionEventSafe(tx, {
            userId: blog.author_user_id,
            eventType: "blog_published",
            sourceEntityType: "blog_entry",
            sourceEntityId: blog.id,
            idempotencyKey: `blog_published:${blog.id}`,
            metadata: { charLength: String(bRev.plain_text ?? "").length },
            occurredAt: params.now,
          });
        }

        return {
          handled: true,
          entityType: "blog_entry",
          entityId: blog.id,
          promoted: nextBlogStatus === "published",
          suppressed: nextBlogStatus !== "published",
        };
      }
      return {
        handled: true,
        entityType: "blog_entry",
        entityId: blog.id,
        promoted: false,
        suppressed: false,
      };
    }

    if (
      params.targetState === "rejected" ||
      params.targetState === "quarantined" ||
      params.targetState === "removed"
    ) {
      const revStatus = params.targetState === "rejected" ? "rejected" : "quarantined";
      await tx
        .update(blogRevisions)
        .set({ status: revStatus, updatedAt: params.now })
        .where(eq(blogRevisions.id, bRev.id));

      const isActiveRevision =
        blog.published_revision_id === bRev.id || Number(blog.published_revision_number) === 0;
      if (isActiveRevision) {
        const nextStatus =
          params.targetState === "removed"
            ? "removed"
            : params.targetState === "quarantined"
              ? "quarantined"
              : "rejected";
        const nextQuality =
          params.targetState === "quarantined"
            ? "quarantined_safety"
            : params.targetState === "removed"
              ? "removed"
              : "rejected_spam";
        await tx
          .update(blogs)
          .set({ status: nextStatus, qualityState: nextQuality, updatedAt: params.now })
          .where(eq(blogs.id, blog.id));
        await tx.delete(blogFeaturedEntries).where(eq(blogFeaturedEntries.blogId, blog.id));
        await tx.delete(blogRankingSnapshots).where(eq(blogRankingSnapshots.blogId, blog.id));
        await syncHashtagsInTx(tx, "blog_entry", blog.id, [], params.now);
        await tx.execute(sql`
          DELETE FROM app.notifications WHERE target_type = 'blog_entry' AND target_id = ${blog.id}::uuid
        `);
      }
      return {
        handled: true,
        entityType: "blog_entry",
        entityId: blog.id,
        promoted: false,
        suppressed: isActiveRevision,
      };
    }
    return {
      handled: true,
      entityType: "blog_entry",
      entityId: blog.id,
      promoted: false,
      suppressed: false,
    };
  }

  // ---- 4. Bulletin Revisions ----
  const bulRevRes = await tx.execute(sql`
    SELECT id, bulletin_id, author_user_id, revision_number, subject, body_text, visibility,
           media_id, media_ids_json, status
    FROM app.bulletin_revisions
    WHERE moderation_item_id = ${params.moderationItemId}::uuid
    ORDER BY revision_number DESC
    LIMIT 1
    FOR UPDATE
  `);
  const bulRev = bulRevRes.rows[0] as
    | {
        id: string;
        bulletin_id: string;
        author_user_id: string;
        revision_number: number;
        subject: string;
        body_text: string;
        visibility: string;
        media_id: string | null;
        media_ids_json: string[];
        status: string;
      }
    | undefined;

  if (bulRev) {
    const bulRes = await tx.execute(sql`
      SELECT id, status, published_revision_id, published_revision_number, published_at, expires_at
      FROM app.bulletins
      WHERE id = ${bulRev.bulletin_id}::uuid
      FOR UPDATE
    `);
    const bul = bulRes.rows[0] as
      | {
          id: string;
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
          published_at: Date | null;
          expires_at: Date | null;
        }
      | undefined;
    if (!bul) {
      return { handled: true, entityType: "bulletin", promoted: false, suppressed: false };
    }

    if (params.targetState === "approved") {
      if (
        TERMINAL_OR_RESTRICTED_STATUSES.has(bul.status) ||
        bulRev.status !== "pending_moderation" ||
        bulRev.revision_number <= Number(bul.published_revision_number)
      ) {
        return {
          handled: true,
          entityType: "bulletin",
          entityId: bul.id,
          promoted: false,
          suppressed: false,
        };
      }

      const mediaIds =
        Array.isArray(bulRev.media_ids_json) && bulRev.media_ids_json.length > 0
          ? bulRev.media_ids_json
          : bulRev.media_id
            ? [bulRev.media_id]
            : [];
      const [authorOk, mediaOk] = await Promise.all([
        isAuthorEligibleForPromotionInTx(tx, bulRev.author_user_id, params.now),
        areMediaObjectsApprovedInTx(tx, bulRev.author_user_id, mediaIds),
      ]);
      if (!authorOk || !mediaOk) {
        await tx
          .update(bulletinRevisions)
          .set({ status: "rejected", updatedAt: params.now })
          .where(eq(bulletinRevisions.id, bulRev.id));
        return {
          handled: true,
          entityType: "bulletin",
          entityId: bul.id,
          promoted: false,
          suppressed: false,
        };
      }

      await tx
        .update(bulletinRevisions)
        .set({ status: "superseded", updatedAt: params.now })
        .where(
          and(
            eq(bulletinRevisions.bulletinId, bul.id),
            eq(bulletinRevisions.status, "approved_published"),
          ),
        );
      await tx
        .update(bulletinRevisions)
        .set({ status: "approved_published", updatedAt: params.now })
        .where(eq(bulletinRevisions.id, bulRev.id));

      const defaultExpiry = new Date(params.now.getTime() + 72 * 3_600_000);
      await tx
        .update(bulletins)
        .set({
          status: "published",
          subject: bulRev.subject,
          bodyText: bulRev.body_text,
          visibility: bulRev.visibility,
          publishedRevisionId: bulRev.id,
          publishedRevisionNumber: bulRev.revision_number,
          publishedAt: bul.published_at ? new Date(bul.published_at) : params.now,
          expiresAt: bul.expires_at ? new Date(bul.expires_at) : defaultExpiry,
          editedAt: Number(bul.published_revision_number) > 0 ? params.now : null,
          updatedAt: params.now,
        })
        .where(eq(bulletins.id, bul.id));

      await tx.delete(bulletinMedia).where(eq(bulletinMedia.bulletinId, bul.id));
      for (const mId of mediaIds) {
        await tx
          .insert(bulletinMedia)
          .values({
            bulletinId: bul.id,
            mediaObjectId: mId,
            createdAt: params.now,
          })
          .onConflictDoNothing();
      }
      if (Number(bul.published_revision_number) === 0) {
        await enqueueProgressionEventSafe(tx, {
          userId: bulRev.author_user_id,
          eventType: "bulletin_posted",
          sourceEntityType: "bulletin",
          sourceEntityId: bul.id,
          idempotencyKey: `bulletin_posted:${bul.id}`,
          metadata: { charLength: bulRev.body_text.length },
          occurredAt: params.now,
        });
      }
      return {
        handled: true,
        entityType: "bulletin",
        entityId: bul.id,
        promoted: true,
        suppressed: false,
      };
    }

    if (
      params.targetState === "rejected" ||
      params.targetState === "quarantined" ||
      params.targetState === "removed"
    ) {
      const revStatus = params.targetState === "rejected" ? "rejected" : "quarantined";
      await tx
        .update(bulletinRevisions)
        .set({ status: revStatus, updatedAt: params.now })
        .where(eq(bulletinRevisions.id, bulRev.id));
      const isActiveRevision =
        bul.published_revision_id === bulRev.id || Number(bul.published_revision_number) === 0;
      if (isActiveRevision) {
        const nextStatus =
          params.targetState === "removed"
            ? "removed"
            : params.targetState === "quarantined"
              ? "quarantined"
              : "rejected";
        await tx
          .update(bulletins)
          .set({ status: nextStatus, updatedAt: params.now })
          .where(eq(bulletins.id, bul.id));
        await tx.execute(sql`
          DELETE FROM app.notifications WHERE target_type = 'bulletin' AND target_id = ${bul.id}::uuid
        `);
      }
      return {
        handled: true,
        entityType: "bulletin",
        entityId: bul.id,
        promoted: false,
        suppressed: isActiveRevision,
      };
    }
    return {
      handled: true,
      entityType: "bulletin",
      entityId: bul.id,
      promoted: false,
      suppressed: false,
    };
  }

  return { handled: false, promoted: false, suppressed: false };
}

export async function runInlineBlogQualityAssessmentInTx(
  tx: TxHandle,
  params: {
    blogId: string;
    blogRevisionId: string;
    authorUserId: string;
    categoryId: string;
    title: string;
    plainText: string;
    contentSha256: string;
    simhash64: string;
    hashtags: readonly string[];
    isOfficial: boolean;
    now: Date;
    providerMode: "unconfigured" | "synthetic_local_adapter" | "external_configured";
    appEnv: string;
  },
) {
  const [cat] = await tx
    .select({
      slug: blogCategories.slug,
      name: blogCategories.name,
      qualityProfileKey: blogCategories.qualityProfileKey,
    })
    .from(blogCategories)
    .where(eq(blogCategories.id, params.categoryId))
    .limit(1);

  const [activeCfg] = await tx
    .select()
    .from(blogQualityConfigs)
    .where(eq(blogQualityConfigs.isActive, true))
    .limit(1);

  const configSnapshot: BlogQualityConfigSnapshot = activeCfg
    ? {
        version: activeCfg.version,
        weightSubstance: activeCfg.weightSubstance,
        weightCoherence: activeCfg.weightCoherence,
        weightOriginality: activeCfg.weightOriginality,
        weightCategoryRelevance: activeCfg.weightCategoryRelevance,
        weightTitleConsistency: activeCfg.weightTitleConsistency,
        weightReaderValue: activeCfg.weightReaderValue,
        weightSpamFree: activeCfg.weightSpamFree,
        discoverableMinScore: activeCfg.discoverableMinScore,
        limitedMinScore: activeCfg.limitedMinScore,
        reviewConfidenceMin: activeCfg.reviewConfidenceMin,
        burstLimitPerHour: activeCfg.burstLimitPerHour,
      }
    : DEFAULT_BLOG_QUALITY_CONFIG;

  const recentBlogsRes = await tx.execute(sql`
    SELECT content_sha256, simhash64
    FROM app.blogs
    WHERE id <> ${params.blogId}::uuid
      AND status IN ('published', 'rejected')
      AND created_at > ${new Date(params.now.getTime() - 30 * 86_400_000).toISOString()}::timestamptz
    ORDER BY created_at DESC
    LIMIT 200
  `);
  const existingSha256Set = new Set<string>();
  const existingSimhashes: string[] = [];
  for (const row of recentBlogsRes.rows as Array<{ content_sha256: string; simhash64: string }>) {
    if (row.content_sha256) existingSha256Set.add(row.content_sha256);
    if (row.simhash64 && row.simhash64 !== "0") existingSimhashes.push(row.simhash64);
  }

  const burstRes = await tx.execute(sql`
    SELECT count(*)::int AS n
    FROM app.blogs
    WHERE author_user_id = ${params.authorUserId}::uuid
      AND id <> ${params.blogId}::uuid
      AND created_at > ${new Date(params.now.getTime() - 3_600_000).toISOString()}::timestamptz
  `);
  const recentCount = Number((burstRes.rows[0] as { n?: number } | undefined)?.n ?? 0);

  const provider =
    params.providerMode === "synthetic_local_adapter" &&
    (params.appEnv === "local" || params.appEnv === "test")
      ? new SyntheticLocalBlogQualityProvider()
      : new UnconfiguredBlogQualityProvider();

  const words = params.plainText.match(/[\p{L}\p{N}]+/gu) ?? [];
  const extractedLinkCount = (params.plainText.match(/https?:\/\//gi) ?? []).length;
  const categoryProfile = (
    params.isOfficial ? "announcement" : (cat?.qualityProfileKey ?? "discussion")
  ) as
    | "creative_short_form"
    | "personal_journal"
    | "technical_guide"
    | "discussion"
    | "lifestyle"
    | "announcement";

  const result = await assessBlogQuality(
    {
      title: params.title,
      plainText: params.plainText,
      categorySlug: cat?.slug ?? "community-discussions",
      categoryName: cat?.name ?? "Community Discussions",
      qualityProfileKey: categoryProfile,
      hashtags: params.hashtags,
      extractedLinkCount,
      wordCount: words.length,
      contentSha256: params.contentSha256,
      simhash64: params.simhash64,
      existingSha256Set,
      existingSimhashes,
      recentAuthorSubmissionsLastHour: recentCount,
      config: configSnapshot,
    },
    provider,
  );

  await tx
    .insert(blogQualityAssessments)
    .values({
      blogId: params.blogId,
      blogRevisionId: params.blogRevisionId,
      configVersion: result.configVersion,
      providerName: result.providerName,
      providerVersion: result.modelVersion,
      categoryProfile,
      deterministicFlagsJson: result.deterministicFlags,
      scoresJson: result.dimensionScores ?? {},
      weightedScore: result.qualityScore ?? 0,
      confidence: result.confidence ?? 0,
      recommendedOutcome: result.qualityState,
      finalOutcome: result.qualityState,
      reasonCodesJson: [...result.deterministicFlags, ...result.aiFlags],
      promptInjectionSuspected: result.aiFlags.includes("prompt_injection_attempt"),
      providerUnavailable: result.providerUnavailable,
      createdAt: params.now,
    })
    .onConflictDoNothing();

  return result;
}
