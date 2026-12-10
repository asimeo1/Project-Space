import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  blogs,
  bulletins,
  communityLayouts,
  contentCommentRevisions,
  contentComments,
  contentReactions,
  hashtags,
  mediaObjects,
  moderationCases,
  moderationItems,
  moderationReports,
  postDrafts,
  postMedia,
  postRevisions,
  posts,
  savedPosts,
  users,
} from "@retro-social/db";
import { and, eq, inArray, sql, withTransaction, type DbHandle } from "@retro-social/db/client";
import { extractHashtags, normalizeHashtag } from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import {
  ContentVisibilityPolicyService,
  type SocialContentVisibility,
} from "./content-visibility.service.js";
import { RemovalPropagationService } from "./removal-propagation.service.js";
import { applyPhase6SocialModerationOutcomeInTx } from "./social-promotion.js";

export type FeedTab = "friends" | "explore" | "saved";
export type ReactionType = "like" | "cool" | "vibe" | "rad";

function escapeIlike(raw: string): string {
  return raw.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}
export type CommentTargetType = "post" | "blog_entry" | "bulletin" | "community_layout";

const MAX_POST_BODY_CHARS = 3_000;
const MAX_POST_IMAGES = 4;
const MAX_COMMENT_BODY_CHARS = 1_500;

export class SocialFeedService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly visibilityPolicy: ContentVisibilityPolicyService,
    private readonly removalPropagation: RemovalPropagationService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  private async verifyAuthorOwnedApprovedMedia(
    authorUserId: string,
    mediaIds: readonly string[],
  ): Promise<string[]> {
    const unique = Array.from(new Set(mediaIds)).slice(0, MAX_POST_IMAGES);
    if (unique.length === 0) return [];

    const rows = await this.dbHandle.db
      .select({
        id: mediaObjects.id,
        ownerUserId: mediaObjects.ownerUserId,
        uploadState: mediaObjects.uploadState,
        lifecycleState: moderationItems.lifecycleState,
      })
      .from(mediaObjects)
      .innerJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
      .where(inArray(mediaObjects.id, unique));

    if (rows.length !== unique.length) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MEDIA_NOT_FOUND",
        message: "One or more attached images were not found.",
      });
    }
    for (const row of rows) {
      if (row.ownerUserId !== authorUserId) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "MEDIA_OWNERSHIP_DENIED",
          message: "You can only attach images uploaded by your own account.",
        });
      }
      if (row.uploadState !== "approved" || row.lifecycleState !== "approved") {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "MEDIA_NOT_APPROVED",
          message: "Attached images must pass moderation before publication.",
        });
      }
    }
    return unique;
  }

  private async hydratePosts(
    rows: Array<{
      id: string;
      author_user_id: string;
      username: string;
      display_name: string;
      avatar_media_id: string | null;
      visibility: string;
      status: string;
      body_text: string;
      mood_text: string | null;
      comments_enabled: boolean;
      reactions_count: number;
      comments_count: number;
      published_at: Date | null;
      edited_at: Date | null;
      created_at: Date;
    }>,
    viewerUserId: string | null,
  ) {
    if (rows.length === 0) return [];
    const postIds = rows.map((r) => r.id);

    const [mediaRows, tagRows, reactionRows, savedRows] = await Promise.all([
      this.dbHandle.db
        .select({
          postId: postMedia.postId,
          mediaObjectId: postMedia.mediaObjectId,
          sortOrder: postMedia.sortOrder,
        })
        .from(postMedia)
        .where(inArray(postMedia.postId, postIds)),
      this.dbHandle.pool.query<{ target_id: string; normalized_tag: string; display_tag: string }>(
        `SELECT ch.target_id, h.normalized_tag, h.display_tag
         FROM app.content_hashtags ch
         INNER JOIN app.hashtags h ON h.id = ch.hashtag_id
         WHERE ch.target_type = 'post' AND ch.target_id = ANY($1::uuid[]) AND h.status <> 'blocked'`,
        [postIds],
      ),
      viewerUserId
        ? this.dbHandle.db
            .select({
              targetId: contentReactions.targetId,
              reactionType: contentReactions.reactionType,
            })
            .from(contentReactions)
            .where(
              and(
                eq(contentReactions.targetType, "post"),
                inArray(contentReactions.targetId, postIds),
                eq(contentReactions.userId, viewerUserId),
              ),
            )
        : Promise.resolve([]),
      viewerUserId
        ? this.dbHandle.db
            .select({ postId: savedPosts.postId })
            .from(savedPosts)
            .where(and(eq(savedPosts.userId, viewerUserId), inArray(savedPosts.postId, postIds)))
        : Promise.resolve([]),
    ]);

    const mediaByPost = new Map<
      string,
      Array<{ mediaId: string; url: string; sortOrder: number }>
    >();
    for (const m of mediaRows) {
      const list = mediaByPost.get(m.postId) ?? [];
      list.push({
        mediaId: m.mediaObjectId,
        url: `/v1/media/${m.mediaObjectId}/file`,
        sortOrder: m.sortOrder,
      });
      mediaByPost.set(m.postId, list);
    }
    for (const list of mediaByPost.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }

    const tagsByPost = new Map<string, string[]>();
    for (const t of tagRows.rows) {
      const list = tagsByPost.get(t.target_id) ?? [];
      list.push(t.normalized_tag);
      tagsByPost.set(t.target_id, list);
    }

    const viewerReactionByPost = new Map<string, string>();
    for (const r of reactionRows) {
      viewerReactionByPost.set(r.targetId, r.reactionType);
    }
    const savedSet = new Set(savedRows.map((s) => s.postId));

    return rows.map((r) => ({
      id: r.id,
      author: {
        id: r.author_user_id,
        username: r.username,
        displayName: r.display_name,
        avatarUrl: r.avatar_media_id ? `/v1/media/${r.avatar_media_id}/file?variant=thumb` : null,
      },
      visibility: r.visibility as SocialContentVisibility,
      status: r.status,
      bodyText: r.body_text,
      moodText: r.mood_text,
      commentsEnabled: r.comments_enabled,
      reactionsCount: Number(r.reactions_count),
      commentsCount: Number(r.comments_count),
      hashtags: tagsByPost.get(r.id) ?? [],
      media: mediaByPost.get(r.id) ?? [],
      viewerReaction: (viewerReactionByPost.get(r.id) ?? null) as ReactionType | null,
      viewerSaved: savedSet.has(r.id),
      isAuthor: viewerUserId === r.author_user_id,
      publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
      editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async getPostDraft(session: ValidatedSessionContext) {
    const [row] = await this.dbHandle.db
      .select()
      .from(postDrafts)
      .where(eq(postDrafts.userId, session.userId))
      .limit(1);

    return {
      draft: row
        ? {
            bodyText: row.bodyText,
            moodText: row.moodText,
            visibility: row.visibility as SocialContentVisibility,
            commentsEnabled: true,
            mediaIds: (row.mediaIdsJson as string[]) ?? [],
            updatedAt: row.updatedAt.toISOString(),
          }
        : null,
    };
  }

  async upsertPostDraft(
    session: ValidatedSessionContext,
    input: {
      bodyText: string;
      moodText?: string | null;
      visibility: SocialContentVisibility;
      commentsEnabled: boolean;
      mediaIds?: string[];
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );
    const bodyText = input.bodyText.slice(0, MAX_POST_BODY_CHARS);
    const moodText = input.moodText ? input.moodText.trim().slice(0, 80) : null;
    const mediaIds = (input.mediaIds ?? []).slice(0, MAX_POST_IMAGES);

    await this.dbHandle.db
      .insert(postDrafts)
      .values({
        userId: session.userId,
        bodyText,
        moodText,
        visibility: input.visibility,
        mediaIdsJson: mediaIds,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: postDrafts.userId,
        set: {
          bodyText,
          moodText,
          visibility: input.visibility,
          mediaIdsJson: mediaIds,
          updatedAt: now,
        },
      });

    return { saved: true, updatedAt: now.toISOString() };
  }

  async createPost(
    session: ValidatedSessionContext,
    input: {
      bodyText: string;
      moodText?: string | null;
      visibility: SocialContentVisibility;
      commentsEnabled?: boolean;
      mediaIds?: string[];
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );

    const bodyText = input.bodyText.trim();
    if (!bodyText || bodyText.length > MAX_POST_BODY_CHARS) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_POST_BODY",
        message: `Post text must be between 1 and ${MAX_POST_BODY_CHARS} characters.`,
      });
    }

    const moodText = input.moodText ? input.moodText.trim().slice(0, 80) : null;
    const commentsEnabled = input.commentsEnabled ?? true;
    const verifiedMediaIds = await this.verifyAuthorOwnedApprovedMedia(
      session.userId,
      input.mediaIds ?? [],
    );
    const extracted = extractHashtags(bodyText);
    const normalizedTags = extracted.map((t) => t.normalized);

    // Create post shell + revision 1 in pending_moderation
    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [post] = await tx
        .insert(posts)
        .values({
          authorUserId: session.userId,
          visibility: input.visibility,
          status: "pending_moderation",
          latestRevisionNumber: 1,
          bodyText: "",
          moodText: null,
          commentsEnabled,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(postRevisions)
        .values({
          postId: post!.id,
          authorUserId: session.userId,
          revisionNumber: 1,
          bodyText,
          moodText,
          visibility: input.visibility,
          hashtagsJson: normalizedTags,
          mediaIdsJson: verifiedMediaIds,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return { postId: post!.id, revisionId: rev!.id };
    });

    // Route through Universal Moderation Pipeline (C-1: unique per-revision externalRefId)
    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType: "post",
        externalRefId: `post:${created.postId}:rev:1`,
        text: `${bodyText}${moodText ? `\nMood: ${moodText}` : ""}`,
        visibilityScope: input.visibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(postRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(postRevisions.id, created.revisionId));

      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });

      // Clear user post draft once submitted successfully
      await tx.delete(postDrafts).where(eq(postDrafts.userId, session.userId));
    });

    const post = await this.getPostById(session, created.postId, now);
    return {
      post,
      moderationState: moderationRes.lifecycleState,
    };
  }

  async editPost(
    session: ValidatedSessionContext,
    postId: string,
    input: {
      bodyText?: string;
      moodText?: string | null;
      visibility?: SocialContentVisibility;
      commentsEnabled?: boolean;
      mediaIds?: string[];
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );

    const [existing] = await this.dbHandle.db
      .select()
      .from(posts)
      .where(eq(posts.id, postId))
      .limit(1);

    if (
      !existing ||
      existing.status === "deleted" ||
      existing.status === "removed" ||
      existing.status === "quarantined" ||
      existing.status === "rejected"
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "POST_NOT_FOUND",
        message: "Post not found or cannot be edited in its current state.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "POST_OWNERSHIP_DENIED",
        message: "You can only edit your own posts.",
      });
    }

    const nextBody = input.bodyText !== undefined ? input.bodyText.trim() : existing.bodyText;
    if (!nextBody || nextBody.length > MAX_POST_BODY_CHARS) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_POST_BODY",
        message: `Post text must be between 1 and ${MAX_POST_BODY_CHARS} characters.`,
      });
    }
    const nextMood =
      input.moodText !== undefined
        ? input.moodText
          ? input.moodText.trim().slice(0, 80)
          : null
        : existing.moodText;
    const nextVisibility = (input.visibility ?? existing.visibility) as SocialContentVisibility;
    const nextCommentsEnabled = input.commentsEnabled ?? existing.commentsEnabled;

    const existingMediaRows = await this.dbHandle.db
      .select({ mediaObjectId: postMedia.mediaObjectId })
      .from(postMedia)
      .where(eq(postMedia.postId, postId));
    const verifiedMediaIds =
      input.mediaIds !== undefined
        ? await this.verifyAuthorOwnedApprovedMedia(session.userId, input.mediaIds)
        : existingMediaRows.map((m) => m.mediaObjectId);

    const normalizedTags = extractHashtags(nextBody).map((t) => t.normalized);

    // H-11: Lock parent row FOR UPDATE inside transaction before computing next revision number
    const { revId, nextRevNum } = await withTransaction(this.dbHandle.db, async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT status, latest_revision_number FROM app.posts WHERE id = ${postId}::uuid FOR UPDATE
      `);
      const locked = lockedRes.rows[0] as
        { status: string; latest_revision_number: number } | undefined;
      if (
        !locked ||
        locked.status === "deleted" ||
        locked.status === "removed" ||
        locked.status === "quarantined" ||
        locked.status === "rejected"
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "POST_NOT_FOUND",
          message: "Post not found or cannot be edited in its current state.",
        });
      }
      const allocatedRevNum = Number(locked.latest_revision_number) + 1;

      await tx
        .update(posts)
        .set({
          latestRevisionNumber: allocatedRevNum,
          commentsEnabled: nextCommentsEnabled,
          updatedAt: now,
        })
        .where(eq(posts.id, postId));

      const [rev] = await tx
        .insert(postRevisions)
        .values({
          postId,
          authorUserId: session.userId,
          revisionNumber: allocatedRevNum,
          bodyText: nextBody,
          moodText: nextMood,
          visibility: nextVisibility,
          hashtagsJson: normalizedTags,
          mediaIdsJson: verifiedMediaIds,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return { revId: rev!.id, nextRevNum: allocatedRevNum };
    });

    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType: "post",
        externalRefId: `post:${postId}:rev:${nextRevNum}`,
        text: `${nextBody}${nextMood ? `\nMood: ${nextMood}` : ""}`,
        visibilityScope: nextVisibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(postRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(postRevisions.id, revId));

      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });
    });

    const updated = await this.getPostById(session, postId, now);
    return {
      post: updated,
      moderationState: moderationRes.lifecycleState,
    };
  }

  async deletePost(session: ValidatedSessionContext, postId: string, now: Date = new Date()) {
    const [existing] = await this.dbHandle.db
      .select({ id: posts.id, authorUserId: posts.authorUserId, status: posts.status })
      .from(posts)
      .where(eq(posts.id, postId))
      .limit(1);

    if (!existing || existing.status === "deleted") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "POST_NOT_FOUND",
        message: "Post not found.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "POST_OWNERSHIP_DENIED",
        message: "You can only delete your own posts.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.removalPropagation.propagateRemovalInTx(tx, {
        targetType: "post",
        targetId: postId,
        newStatus: "deleted",
        now,
      });
    });

    return { deleted: true, postId };
  }

  async getPostById(
    session: ValidatedSessionContext | null,
    postId: string,
    now: Date = new Date(),
  ) {
    const res = await this.dbHandle.pool.query<{
      id: string;
      author_user_id: string;
      username: string;
      display_name: string;
      avatar_media_id: string | null;
      visibility: string;
      status: string;
      body_text: string;
      mood_text: string | null;
      comments_enabled: boolean;
      reactions_count: number;
      comments_count: number;
      published_at: Date | null;
      edited_at: Date | null;
      created_at: Date;
    }>(
      `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
              p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
              p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at
       FROM app.posts p
       INNER JOIN app.users u ON u.id = p.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
       WHERE p.id = $1::uuid
       LIMIT 1`,
      [postId],
    );

    const row = res.rows[0];
    if (!row) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "POST_NOT_FOUND",
        message: "Post not found.",
      });
    }

    const decision = await this.visibilityPolicy.canViewContent({
      authorUserId: row.author_user_id,
      viewerUserId: session?.userId ?? null,
      visibility: row.visibility as SocialContentVisibility,
      status: row.status,
      now,
    });
    if (!decision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "POST_NOT_FOUND",
        message: "Post not found.",
      });
    }

    const [hydrated] = await this.hydratePosts([row], session?.userId ?? null);
    return hydrated!;
  }

  async getFeed(
    session: ValidatedSessionContext | null,
    params: { tab: FeedTab; limit?: number; cursor?: string; authorUsername?: string },
    now: Date = new Date(),
  ) {
    const limit = Math.max(1, Math.min(params.limit ?? 20, 50));
    const viewerUserId = session?.userId ?? null;

    if ((params.tab === "friends" || params.tab === "saved") && !viewerUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTH_REQUIRED",
        message: "Sign in to view this feed.",
      });
    }

    let cursorCreatedAt: string | null = null;
    if (params.cursor) {
      const parsedDate = new Date(params.cursor);
      if (!Number.isNaN(parsedDate.getTime())) {
        cursorCreatedAt = parsedDate.toISOString();
      }
    }

    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];
    const friendIds = viewerUserId ? await this.visibilityPolicy.getFriendIds(viewerUserId) : [];

    // Fetch candidate window with headroom for minor-visibility filtering
    let queryRes;
    if (params.authorUsername) {
      const [author] = await this.dbHandle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameNormalized, params.authorUsername.trim().toLowerCase()))
        .limit(1);
      if (!author) return { items: [], nextCursor: null };

      queryRes = await this.dbHandle.pool.query(
        `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
                p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at
         FROM app.posts p
         INNER JOIN app.users u ON u.id = p.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
         WHERE p.author_user_id = $1::uuid
           AND p.status = 'published'
           AND ($2::timestamptz IS NULL OR p.created_at < $2::timestamptz)
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $3`,
        [author.id, cursorCreatedAt, limit * 2],
      );
    } else if (params.tab === "saved" && viewerUserId) {
      queryRes = await this.dbHandle.pool.query(
        `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
                p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at,
                sp.created_at AS saved_at
         FROM app.saved_posts sp
         INNER JOIN app.posts p ON p.id = sp.post_id
         INNER JOIN app.users u ON u.id = p.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
         WHERE sp.user_id = $1::uuid
           AND p.status = 'published'
           AND ($2::timestamptz IS NULL OR sp.created_at < $2::timestamptz)
         ORDER BY sp.created_at DESC, p.id DESC
         LIMIT $3`,
        [viewerUserId, cursorCreatedAt, Math.min(limit * 4, 100)],
      );
    } else if (params.tab === "friends" && viewerUserId) {
      const allowedAuthors = Array.from(new Set([viewerUserId, ...friendIds]));
      queryRes = await this.dbHandle.pool.query(
        `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
                p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at
         FROM app.posts p
         INNER JOIN app.users u ON u.id = p.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
         WHERE p.status = 'published'
           AND p.author_user_id = ANY($1::uuid[])
           AND (p.author_user_id = $2::uuid OR p.visibility IN ('public', 'friends_only'))
           AND NOT (p.author_user_id = ANY($3::uuid[]))
           AND ($4::timestamptz IS NULL OR p.created_at < $4::timestamptz)
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $5`,
        [allowedAuthors, viewerUserId, blockedIds, cursorCreatedAt, Math.min(limit * 4, 100)],
      );
    } else {
      // Explore tab: public approved posts, strictly respecting blocks & minor visibility
      queryRes = await this.dbHandle.pool.query(
        `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
                p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at
         FROM app.posts p
         INNER JOIN app.users u ON u.id = p.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
         WHERE p.status = 'published'
           AND p.visibility = 'public'
           AND u.account_status IN ('active', 'restricted')
           AND NOT (p.author_user_id = ANY($1::uuid[]))
           AND ($2::timestamptz IS NULL OR p.created_at < $2::timestamptz)
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $3`,
        [blockedIds, cursorCreatedAt, Math.min(limit * 4, 100)],
      );
    }

    const visibleRows = [];
    for (const row of queryRes.rows) {
      if (visibleRows.length >= limit) break;
      const decision = await this.visibilityPolicy.canViewContent({
        authorUserId: row.author_user_id,
        viewerUserId,
        visibility: row.visibility as SocialContentVisibility,
        status: row.status,
        now,
      });
      if (decision.allowed) {
        visibleRows.push(row);
      }
    }

    const items = await this.hydratePosts(visibleRows, viewerUserId);
    const lastVisibleRow = visibleRows[visibleRows.length - 1] as
      ((typeof visibleRows)[number] & { saved_at?: Date }) | undefined;
    const lastItem = items[items.length - 1];
    const nextCursorValue =
      params.tab === "saved" && lastVisibleRow?.saved_at
        ? new Date(lastVisibleRow.saved_at).toISOString()
        : (lastItem?.createdAt ?? null);
    return {
      items,
      nextCursor: items.length === limit && nextCursorValue ? nextCursorValue : null,
    };
  }

  async setPostReaction(
    session: ValidatedSessionContext,
    postId: string,
    reactionType: ReactionType,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );
    const postView = await this.getPostById(session, postId, now);

    const reactionsCount = await withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select({ id: contentReactions.id, reactionType: contentReactions.reactionType })
        .from(contentReactions)
        .where(
          and(
            eq(contentReactions.targetType, "post"),
            eq(contentReactions.targetId, postId),
            eq(contentReactions.userId, session.userId),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(contentReactions)
          .set({ reactionType })
          .where(eq(contentReactions.id, existing.id));
      } else {
        await tx.insert(contentReactions).values({
          targetType: "post",
          targetId: postId,
          userId: session.userId,
          reactionType,
          createdAt: now,
        });
        await tx.execute(sql`
          UPDATE app.posts
          SET reactions_count = reactions_count + 1, updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${postId}::uuid
        `);
        await enqueueProgressionEventSafe(tx, {
          userId: session.userId,
          actorUserId: session.userId,
          eventType: "reaction_given",
          sourceEntityType: "reaction",
          sourceEntityId: `${postId}:${session.userId}`,
          idempotencyKey: `reaction_given:post:${postId}:${session.userId}`,
          occurredAt: now,
        });
        if (postView.author.id !== session.userId) {
          await enqueueProgressionEventSafe(tx, {
            userId: postView.author.id,
            actorUserId: session.userId,
            eventType: "received_reaction",
            sourceEntityType: "reaction",
            sourceEntityId: `${postId}:${session.userId}`,
            idempotencyKey: `received_reaction:post:${postId}:${session.userId}`,
            occurredAt: now,
          });
        }
      }

      const [updated] = await tx
        .select({ reactionsCount: posts.reactionsCount })
        .from(posts)
        .where(eq(posts.id, postId))
        .limit(1);
      return updated?.reactionsCount ?? 0;
    });

    return { postId, reactionType, reactionsCount };
  }

  async removePostReaction(
    session: ValidatedSessionContext,
    postId: string,
    now: Date = new Date(),
  ) {
    // M-5: Verify viewer can access the target post before returning counts
    await this.getPostById(session, postId, now);
    const reactionsCount = await withTransaction(this.dbHandle.db, async (tx) => {
      const deleted = await tx
        .delete(contentReactions)
        .where(
          and(
            eq(contentReactions.targetType, "post"),
            eq(contentReactions.targetId, postId),
            eq(contentReactions.userId, session.userId),
          ),
        )
        .returning({ id: contentReactions.id });

      if (deleted.length > 0) {
        await tx.execute(sql`
          UPDATE app.posts
          SET reactions_count = GREATEST(0, reactions_count - 1), updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${postId}::uuid
        `);
      }
      const [updated] = await tx
        .select({ reactionsCount: posts.reactionsCount })
        .from(posts)
        .where(eq(posts.id, postId))
        .limit(1);
      return updated?.reactionsCount ?? 0;
    });

    return { postId, reactionType: null, reactionsCount };
  }

  async savePost(session: ValidatedSessionContext, postId: string, now: Date = new Date()) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );
    await this.getPostById(session, postId, now);
    await this.dbHandle.db
      .insert(savedPosts)
      .values({ userId: session.userId, postId, createdAt: now })
      .onConflictDoNothing();
    return { postId, saved: true };
  }

  async unsavePost(session: ValidatedSessionContext, postId: string) {
    await this.dbHandle.db
      .delete(savedPosts)
      .where(and(eq(savedPosts.userId, session.userId), eq(savedPosts.postId, postId)));
    return { postId, saved: false };
  }

  // ==================== UNIFIED BOUNDED 2-LEVEL COMMENTS ====================

  private async verifyCommentTargetAccess(
    targetType: CommentTargetType,
    targetId: string,
    viewerUserId: string | null,
    requireCommentingOpen: boolean,
    now: Date,
  ): Promise<{ ownerUserId: string; visibility: SocialContentVisibility }> {
    if (targetType === "post") {
      const [row] = await this.dbHandle.db
        .select({
          authorUserId: posts.authorUserId,
          visibility: posts.visibility,
          status: posts.status,
          commentsEnabled: posts.commentsEnabled,
        })
        .from(posts)
        .where(eq(posts.id, targetId))
        .limit(1);
      if (!row) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_NOT_FOUND",
          message: "Post not found.",
        });
      }
      const decision = await this.visibilityPolicy.canViewContent({
        authorUserId: row.authorUserId,
        viewerUserId,
        visibility: row.visibility as SocialContentVisibility,
        status: row.status,
        now,
      });
      if (!decision.allowed) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_NOT_FOUND",
          message: "Post not found.",
        });
      }
      if (requireCommentingOpen && !row.commentsEnabled) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "COMMENTS_DISABLED",
          message: "Comments are disabled on this post.",
        });
      }
      return {
        ownerUserId: row.authorUserId,
        visibility: row.visibility as SocialContentVisibility,
      };
    }

    if (targetType === "blog_entry") {
      const [row] = await this.dbHandle.db
        .select({
          authorUserId: blogs.authorUserId,
          visibility: blogs.visibility,
          status: blogs.status,
          commentPolicy: blogs.commentPolicy,
        })
        .from(blogs)
        .where(eq(blogs.id, targetId))
        .limit(1);
      if (!row) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_NOT_FOUND",
          message: "Blog entry not found.",
        });
      }
      const decision = await this.visibilityPolicy.canViewContent({
        authorUserId: row.authorUserId,
        viewerUserId,
        visibility: row.visibility as SocialContentVisibility,
        status: row.status,
        now,
      });
      if (!decision.allowed) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_NOT_FOUND",
          message: "Blog entry not found.",
        });
      }
      if (requireCommentingOpen) {
        if (row.commentPolicy === "off") {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "COMMENTS_DISABLED",
            message: "Comments are disabled on this blog entry.",
          });
        }
        if (
          row.commentPolicy === "friends_only" &&
          viewerUserId !== row.authorUserId &&
          !decision.isFriend
        ) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "COMMENTS_FRIENDS_ONLY",
            message: "Only friends of the author can comment on this blog entry.",
          });
        }
      }
      return {
        ownerUserId: row.authorUserId,
        visibility: row.visibility as SocialContentVisibility,
      };
    }

    if (targetType === "bulletin") {
      const [row] = await this.dbHandle.db
        .select({
          authorUserId: bulletins.authorUserId,
          visibility: bulletins.visibility,
          status: bulletins.status,
          repliesEnabled: bulletins.repliesEnabled,
          expiresAt: bulletins.expiresAt,
        })
        .from(bulletins)
        .where(eq(bulletins.id, targetId))
        .limit(1);
      if (!row) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_NOT_FOUND",
          message: "Bulletin not found.",
        });
      }
      // H-2: Treat expired bulletins as expired immediately even before BulletinExpiryWorker runs
      const effectiveStatus =
        row.expiresAt && row.expiresAt.getTime() <= now.getTime() ? "expired" : row.status;
      const decision = await this.visibilityPolicy.canViewContent({
        authorUserId: row.authorUserId,
        viewerUserId,
        visibility: row.visibility as SocialContentVisibility,
        status: effectiveStatus,
        now,
      });
      if (!decision.allowed) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "TARGET_NOT_FOUND",
          message: "Bulletin not found.",
        });
      }
      if (requireCommentingOpen && (!row.repliesEnabled || effectiveStatus === "expired")) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "REPLIES_DISABLED",
          message: "Replies are disabled on this bulletin.",
        });
      }
      return {
        ownerUserId: row.authorUserId,
        visibility: row.visibility as SocialContentVisibility,
      };
    }

    // C-4: Strictly validate community_layout target instead of falling through with viewerUserId!
    const [layout] = await this.dbHandle.db
      .select({
        creatorUserId: communityLayouts.creatorUserId,
        status: communityLayouts.status,
      })
      .from(communityLayouts)
      .where(eq(communityLayouts.id, targetId))
      .limit(1);

    if (!layout || layout.status !== "published" || !layout.creatorUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "TARGET_NOT_FOUND",
        message: "Community layout not found.",
      });
    }
    const layoutDecision = await this.visibilityPolicy.canViewContent({
      authorUserId: layout.creatorUserId,
      viewerUserId,
      visibility: "public",
      status: "published",
      now,
    });
    if (!layoutDecision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "TARGET_NOT_FOUND",
        message: "Community layout not found.",
      });
    }
    return { ownerUserId: layout.creatorUserId, visibility: "public" };
  }

  async listComments(
    session: ValidatedSessionContext | null,
    targetType: CommentTargetType,
    targetId: string,
    now: Date = new Date(),
  ) {
    const viewerUserId = session?.userId ?? null;
    const { ownerUserId } = await this.verifyCommentTargetAccess(
      targetType,
      targetId,
      viewerUserId,
      false,
      now,
    );
    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];

    const res = await this.dbHandle.pool.query<{
      id: string;
      author_user_id: string;
      username: string;
      display_name: string;
      avatar_media_id: string | null;
      parent_comment_id: string | null;
      root_comment_id: string | null;
      depth: number;
      body_text: string;
      status: string;
      reactions_count: number;
      replies_count: number;
      edited_at: Date | null;
      created_at: Date;
    }>(
      `SELECT c.id, c.author_user_id, u.username, u.display_name, pr.avatar_media_id,
              c.parent_comment_id, c.root_comment_id, c.depth, c.body_text, c.status,
              c.reactions_count, c.replies_count, c.edited_at, c.created_at
       FROM app.content_comments c
       INNER JOIN app.users u ON u.id = c.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = c.author_user_id
       LEFT JOIN app.content_comments parent_c ON parent_c.id = c.parent_comment_id
       WHERE c.target_type = $1
         AND c.target_id = $2::uuid
         AND c.status = 'published'
         AND (c.parent_comment_id IS NULL OR parent_c.status = 'published')
         AND u.account_status IN ('active', 'restricted')
         AND NOT (c.author_user_id = ANY($3::uuid[]))
       ORDER BY c.created_at ASC, c.id ASC
       LIMIT 200`,
      [targetType, targetId, blockedIds],
    );

    const commentIds = res.rows.map((r) => r.id);
    const reactionRows =
      viewerUserId && commentIds.length > 0
        ? await this.dbHandle.db
            .select({
              targetId: contentReactions.targetId,
              reactionType: contentReactions.reactionType,
            })
            .from(contentReactions)
            .where(
              and(
                eq(contentReactions.targetType, "comment"),
                inArray(contentReactions.targetId, commentIds),
                eq(contentReactions.userId, viewerUserId),
              ),
            )
        : [];
    const viewerReactionMap = new Map(reactionRows.map((r) => [r.targetId, r.reactionType]));

    const items = res.rows.map((r) => ({
      id: r.id,
      targetType,
      targetId,
      parentCommentId: r.parent_comment_id,
      rootCommentId: r.root_comment_id,
      depth: Number(r.depth),
      bodyText: r.body_text,
      status: r.status,
      reactionsCount: Number(r.reactions_count),
      repliesCount: Number(r.replies_count),
      viewerReaction: (viewerReactionMap.get(r.id) ?? null) as ReactionType | null,
      author: {
        id: r.author_user_id,
        username: r.username,
        displayName: r.display_name,
        avatarUrl: r.avatar_media_id ? `/v1/media/${r.avatar_media_id}/file?variant=thumb` : null,
      },
      canDelete: viewerUserId === r.author_user_id || viewerUserId === ownerUserId,
      canHide: viewerUserId === ownerUserId && viewerUserId !== r.author_user_id,
      editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));

    return { items };
  }

  async createComment(
    session: ValidatedSessionContext,
    input: {
      targetType: CommentTargetType;
      targetId: string;
      parentCommentId?: string | null;
      bodyText: string;
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );

    const bodyText = input.bodyText.trim();
    if (!bodyText || bodyText.length > MAX_COMMENT_BODY_CHARS) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMENT_BODY",
        message: `Comment must be between 1 and ${MAX_COMMENT_BODY_CHARS} characters.`,
      });
    }

    const { visibility } = await this.verifyCommentTargetAccess(
      input.targetType,
      input.targetId,
      session.userId,
      true,
      now,
    );

    let depth = 0;
    let parentCommentId: string | null = null;
    let rootCommentId: string | null = null;

    if (input.parentCommentId) {
      const [parent] = await this.dbHandle.db
        .select({
          id: contentComments.id,
          targetType: contentComments.targetType,
          targetId: contentComments.targetId,
          depth: contentComments.depth,
          status: contentComments.status,
        })
        .from(contentComments)
        .where(eq(contentComments.id, input.parentCommentId))
        .limit(1);

      if (
        !parent ||
        parent.status !== "published" ||
        parent.targetType !== input.targetType ||
        parent.targetId !== input.targetId
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "PARENT_COMMENT_NOT_FOUND",
          message: "Parent comment not found.",
        });
      }
      if (parent.depth >= 1) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "COMMENT_MAX_DEPTH_EXCEEDED",
          message: "Replies are bounded to 2 levels; reply to the top-level comment instead.",
        });
      }
      depth = 1;
      parentCommentId = parent.id;
      rootCommentId = parent.id;
    }

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [comment] = await tx
        .insert(contentComments)
        .values({
          targetType: input.targetType,
          targetId: input.targetId,
          authorUserId: session.userId,
          parentCommentId,
          rootCommentId,
          depth,
          bodyText: "",
          status: "pending_moderation",
          latestRevisionNumber: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(contentCommentRevisions)
        .values({
          commentId: comment!.id,
          authorUserId: session.userId,
          revisionNumber: 1,
          bodyText,
          status: "pending_moderation",
          createdAt: now,
        })
        .returning();

      return { commentId: comment!.id, revisionId: rev!.id };
    });

    const moderationContentType =
      input.targetType === "blog_entry"
        ? "blog_comment"
        : input.targetType === "bulletin"
          ? "bulletin_reply"
          : "comment";

    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType: moderationContentType,
        externalRefId: `comment:${created.commentId}:rev:1`,
        text: bodyText,
        visibilityScope: visibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(contentCommentRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(contentCommentRevisions.id, created.revisionId));

      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });
    });

    const [commentRow] = await this.dbHandle.db
      .select()
      .from(contentComments)
      .where(eq(contentComments.id, created.commentId))
      .limit(1);

    return {
      comment: {
        id: created.commentId,
        targetType: input.targetType,
        targetId: input.targetId,
        parentCommentId,
        rootCommentId,
        depth,
        bodyText: commentRow?.bodyText ?? "",
        status: commentRow?.status ?? "pending_moderation",
        createdAt: now.toISOString(),
      },
      moderationState: moderationRes.lifecycleState,
    };
  }

  async editComment(
    session: ValidatedSessionContext,
    commentId: string,
    bodyTextRaw: string,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );
    const bodyText = bodyTextRaw.trim();
    if (!bodyText || bodyText.length > MAX_COMMENT_BODY_CHARS) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMENT_BODY",
        message: `Comment must be between 1 and ${MAX_COMMENT_BODY_CHARS} characters.`,
      });
    }

    const [existing] = await this.dbHandle.db
      .select()
      .from(contentComments)
      .where(eq(contentComments.id, commentId))
      .limit(1);
    if (
      !existing ||
      existing.status === "deleted" ||
      existing.status === "removed" ||
      existing.status === "quarantined" ||
      existing.status === "rejected" ||
      existing.status === "hidden_by_author"
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMENT_NOT_FOUND",
        message: "Comment not found or cannot be edited in its current state.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMENT_OWNERSHIP_DENIED",
        message: "You can only edit your own comments.",
      });
    }

    // H-6: Re-verify parent target visibility, blocks, commenting-open & expiry on edit
    const { visibility: parentVisibility } = await this.verifyCommentTargetAccess(
      existing.targetType as CommentTargetType,
      existing.targetId,
      session.userId,
      true,
      now,
    );

    // H-11: Lock comment row FOR UPDATE inside transaction before allocating next revision number
    const { revId, nextRevNum } = await withTransaction(this.dbHandle.db, async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT status, latest_revision_number FROM app.content_comments WHERE id = ${commentId}::uuid FOR UPDATE
      `);
      const locked = lockedRes.rows[0] as
        { status: string; latest_revision_number: number } | undefined;
      if (
        !locked ||
        locked.status === "deleted" ||
        locked.status === "removed" ||
        locked.status === "quarantined" ||
        locked.status === "rejected" ||
        locked.status === "hidden_by_author"
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMENT_NOT_FOUND",
          message: "Comment not found or cannot be edited in its current state.",
        });
      }
      const allocatedRevNum = Number(locked.latest_revision_number) + 1;
      await tx
        .update(contentComments)
        .set({ latestRevisionNumber: allocatedRevNum, updatedAt: now })
        .where(eq(contentComments.id, commentId));
      const [rev] = await tx
        .insert(contentCommentRevisions)
        .values({
          commentId,
          authorUserId: session.userId,
          revisionNumber: allocatedRevNum,
          bodyText,
          status: "pending_moderation",
          createdAt: now,
        })
        .returning();
      return { revId: rev!.id, nextRevNum: allocatedRevNum };
    });

    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType:
          existing.targetType === "blog_entry"
            ? "blog_comment"
            : existing.targetType === "bulletin"
              ? "bulletin_reply"
              : "comment",
        externalRefId: `comment:${commentId}:rev:${nextRevNum}`,
        text: bodyText,
        visibilityScope: parentVisibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(contentCommentRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(contentCommentRevisions.id, revId));
      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });
    });

    return { commentId, moderationState: moderationRes.lifecycleState };
  }

  async deleteOrHideComment(
    session: ValidatedSessionContext,
    commentId: string,
    mode: "delete" | "hide",
    now: Date = new Date(),
  ) {
    const [existing] = await this.dbHandle.db
      .select()
      .from(contentComments)
      .where(eq(contentComments.id, commentId))
      .limit(1);
    if (!existing || existing.status === "deleted") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMENT_NOT_FOUND",
        message: "Comment not found.",
      });
    }

    const { ownerUserId } = await this.verifyCommentTargetAccess(
      existing.targetType as CommentTargetType,
      existing.targetId,
      session.userId,
      false,
      now,
    );

    const isCommentAuthor = existing.authorUserId === session.userId;
    const isContentOwner = ownerUserId === session.userId;
    if (!isCommentAuthor && !isContentOwner) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMENT_OWNERSHIP_DENIED",
        message: "You cannot moderate or delete this comment.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.removalPropagation.propagateRemovalInTx(tx, {
        targetType: "comment",
        targetId: commentId,
        newStatus: mode === "hide" && !isCommentAuthor ? "hidden_by_author" : "deleted",
        now,
      });
    });

    return {
      commentId,
      status: mode === "hide" && !isCommentAuthor ? "hidden_by_author" : "deleted",
    };
  }

  async setCommentReaction(
    session: ValidatedSessionContext,
    commentId: string,
    reactionType: ReactionType,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );
    const [comment] = await this.dbHandle.db
      .select({
        id: contentComments.id,
        targetType: contentComments.targetType,
        targetId: contentComments.targetId,
        status: contentComments.status,
      })
      .from(contentComments)
      .where(eq(contentComments.id, commentId))
      .limit(1);

    if (!comment || comment.status !== "published") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMENT_NOT_FOUND",
        message: "Comment not found.",
      });
    }
    await this.verifyCommentTargetAccess(
      comment.targetType as CommentTargetType,
      comment.targetId,
      session.userId,
      false,
      now,
    );

    const reactionsCount = await withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select({ id: contentReactions.id })
        .from(contentReactions)
        .where(
          and(
            eq(contentReactions.targetType, "comment"),
            eq(contentReactions.targetId, commentId),
            eq(contentReactions.userId, session.userId),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(contentReactions)
          .set({ reactionType })
          .where(eq(contentReactions.id, existing.id));
      } else {
        await tx.insert(contentReactions).values({
          targetType: "comment",
          targetId: commentId,
          userId: session.userId,
          reactionType,
          createdAt: now,
        });
        await tx.execute(sql`
          UPDATE app.content_comments
          SET reactions_count = reactions_count + 1, updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${commentId}::uuid
        `);
      }

      const [updated] = await tx
        .select({ reactionsCount: contentComments.reactionsCount })
        .from(contentComments)
        .where(eq(contentComments.id, commentId))
        .limit(1);
      return updated?.reactionsCount ?? 0;
    });

    return { commentId, reactionType, reactionsCount };
  }

  async removeCommentReaction(
    session: ValidatedSessionContext,
    commentId: string,
    now: Date = new Date(),
  ) {
    // M-5: Verify viewer can access the comment and its parent target before returning counts
    const [comment] = await this.dbHandle.db
      .select({
        id: contentComments.id,
        authorUserId: contentComments.authorUserId,
        status: contentComments.status,
        targetType: contentComments.targetType,
        targetId: contentComments.targetId,
      })
      .from(contentComments)
      .where(eq(contentComments.id, commentId))
      .limit(1);
    if (!comment || comment.status !== "published") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMENT_NOT_FOUND",
        message: "Comment not found.",
      });
    }
    await this.verifyCommentTargetAccess(
      comment.targetType as CommentTargetType,
      comment.targetId,
      session.userId,
      false,
      now,
    );
    const blocked = await this.visibilityPolicy.getBlockedUserIds(session.userId);
    if (blocked.includes(comment.authorUserId)) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMENT_NOT_FOUND",
        message: "Comment not found.",
      });
    }

    const reactionsCount = await withTransaction(this.dbHandle.db, async (tx) => {
      const deleted = await tx
        .delete(contentReactions)
        .where(
          and(
            eq(contentReactions.targetType, "comment"),
            eq(contentReactions.targetId, commentId),
            eq(contentReactions.userId, session.userId),
          ),
        )
        .returning({ id: contentReactions.id });

      if (deleted.length > 0) {
        await tx.execute(sql`
          UPDATE app.content_comments
          SET reactions_count = GREATEST(0, reactions_count - 1), updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${commentId}::uuid
        `);
      }
      const [updated] = await tx
        .select({ reactionsCount: contentComments.reactionsCount })
        .from(contentComments)
        .where(eq(contentComments.id, commentId))
        .limit(1);
      return updated?.reactionsCount ?? 0;
    });

    return { commentId, reactionType: null, reactionsCount };
  }

  // ==================== HASHTAGS, SOCIAL SEARCH & REPORTING ====================

  async getHashtagFeed(
    session: ValidatedSessionContext | null,
    rawTag: string,
    now: Date = new Date(),
  ) {
    const norm = normalizeHashtag(rawTag);
    if (!norm) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_HASHTAG",
        message: "Invalid hashtag.",
      });
    }

    const [tagRow] = await this.dbHandle.db
      .select()
      .from(hashtags)
      .where(eq(hashtags.normalizedTag, norm.normalized))
      .limit(1);

    if (!tagRow || tagRow.status === "blocked") {
      return {
        hashtag: {
          tag: norm.normalized,
          status: tagRow?.status ?? "active",
          usageCount: 0,
        },
        posts: [],
        blogs: [],
      };
    }

    const viewerUserId = session?.userId ?? null;
    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];

    // H-4: Count only publicly eligible active non-blocked hashtag usages so private/minor/blocked items never leak
    const usageRes = await this.dbHandle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n
       FROM app.content_hashtags ch
       LEFT JOIN app.posts p ON ch.target_type = 'post' AND p.id = ch.target_id
       LEFT JOIN app.blogs b ON ch.target_type = 'blog_entry' AND b.id = ch.target_id
       WHERE ch.hashtag_id = $1::uuid
         AND ch.is_public_eligible = true
         AND (
           (ch.target_type = 'post' AND p.status = 'published' AND p.visibility = 'public' AND NOT (p.author_user_id = ANY($2::uuid[])))
           OR
           (ch.target_type = 'blog_entry' AND b.status = 'published' AND b.visibility = 'public' AND NOT (b.author_user_id = ANY($2::uuid[])))
         )`,
      [tagRow.id, blockedIds],
    );
    const usageCount = Number(usageRes.rows[0]?.n ?? 0);

    const postRes = await this.dbHandle.pool.query(
      `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
              p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
              p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at
       FROM app.content_hashtags ch
       INNER JOIN app.posts p ON p.id = ch.target_id
       INNER JOIN app.users u ON u.id = p.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
       WHERE ch.hashtag_id = $1::uuid
         AND ch.target_type = 'post'
         AND p.status = 'published'
         AND NOT (p.author_user_id = ANY($2::uuid[]))
       ORDER BY p.created_at DESC
       LIMIT 30`,
      [tagRow.id, blockedIds],
    );

    const visiblePostRows = [];
    for (const row of postRes.rows) {
      const dec = await this.visibilityPolicy.canViewContent({
        authorUserId: row.author_user_id,
        viewerUserId,
        visibility: row.visibility as SocialContentVisibility,
        status: row.status,
        now,
      });
      if (dec.allowed) visiblePostRows.push(row);
    }

    const blogRes = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      title: string;
      excerpt: string;
      author_user_id: string;
      username: string;
      display_name: string;
      category_slug: string;
      category_name: string;
      visibility: string;
      status: string;
      kudos_count: number;
      comments_count: number;
      estimated_read_minutes: number;
      published_at: Date | null;
    }>(
      `SELECT b.id, b.slug, b.title, b.excerpt, b.author_user_id, u.username, u.display_name,
              bc.slug AS category_slug, bc.name AS category_name, b.visibility, b.status,
              b.kudos_count, b.comments_count, b.estimated_read_minutes, b.published_at
       FROM app.content_hashtags ch
       INNER JOIN app.blogs b ON b.id = ch.target_id
       INNER JOIN app.users u ON u.id = b.author_user_id
       INNER JOIN app.blog_categories bc ON bc.id = b.category_id
       WHERE ch.hashtag_id = $1::uuid
         AND ch.target_type = 'blog_entry'
         AND b.status = 'published'
         AND b.quality_state IN ('approved_discoverable', 'approved_limited_promotion', 'quality_unavailable_pending')
         AND NOT (b.author_user_id = ANY($2::uuid[]))
       ORDER BY b.published_at DESC NULLS LAST
       LIMIT 20`,
      [tagRow.id, blockedIds],
    );

    const visibleBlogs = [];
    for (const b of blogRes.rows) {
      const dec = await this.visibilityPolicy.canViewContent({
        authorUserId: b.author_user_id,
        viewerUserId,
        visibility: b.visibility as SocialContentVisibility,
        status: b.status,
        now,
      });
      if (dec.allowed) {
        visibleBlogs.push({
          id: b.id,
          slug: b.slug,
          title: b.title,
          excerpt: b.excerpt,
          author: { id: b.author_user_id, username: b.username, displayName: b.display_name },
          category: { slug: b.category_slug, name: b.category_name },
          kudosCount: Number(b.kudos_count),
          commentsCount: Number(b.comments_count),
          estimatedReadMinutes: Number(b.estimated_read_minutes),
          publishedAt: b.published_at ? new Date(b.published_at).toISOString() : null,
        });
      }
    }

    return {
      hashtag: {
        tag: tagRow.normalizedTag,
        displayTag: tagRow.displayTag,
        status: tagRow.status,
        usageCount,
      },
      posts: await this.hydratePosts(visiblePostRows, viewerUserId),
      blogs: visibleBlogs,
    };
  }

  async searchPosts(
    session: ValidatedSessionContext | null,
    query: string,
    limit = 20,
    now: Date = new Date(),
  ) {
    const q = query.trim();
    if (!q) return { items: [] };

    const viewerUserId = session?.userId ?? null;
    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];

    const res = await this.dbHandle.pool.query(
      `SELECT p.id, p.author_user_id, u.username, u.display_name, pr.avatar_media_id,
              p.visibility, p.status, p.body_text, p.mood_text, p.comments_enabled,
              p.reactions_count, p.comments_count, p.published_at, p.edited_at, p.created_at
       FROM app.posts p
       INNER JOIN app.users u ON u.id = p.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = p.author_user_id
       WHERE p.status = 'published'
         AND p.visibility = 'public'
         AND u.account_status IN ('active', 'restricted')
         AND NOT (p.author_user_id = ANY($1::uuid[]))
         AND (p.search_tsv @@ plainto_tsquery('simple', $2) OR p.body_text ILIKE $3 ESCAPE '\\')
       ORDER BY p.created_at DESC
       LIMIT $4`,
      [blockedIds, q, `%${escapeIlike(q)}%`, Math.min(limit * 2, 50)],
    );

    const visible = [];
    for (const row of res.rows) {
      if (visible.length >= limit) break;
      const dec = await this.visibilityPolicy.canViewContent({
        authorUserId: row.author_user_id,
        viewerUserId,
        visibility: row.visibility as SocialContentVisibility,
        status: row.status,
        now,
      });
      if (dec.allowed) visible.push(row);
    }

    return { items: await this.hydratePosts(visible, viewerUserId) };
  }

  async searchBlogs(
    session: ValidatedSessionContext | null,
    query: string,
    limit = 20,
    now: Date = new Date(),
  ) {
    const q = query.trim();
    if (!q) return { items: [] };

    const viewerUserId = session?.userId ?? null;
    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];

    const res = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      title: string;
      excerpt: string;
      author_user_id: string;
      username: string;
      display_name: string;
      category_slug: string;
      category_name: string;
      visibility: string;
      status: string;
      quality_state: string;
      kudos_count: number;
      comments_count: number;
      estimated_read_minutes: number;
      published_at: Date | null;
    }>(
      `SELECT b.id, b.slug, b.title, b.excerpt, b.author_user_id, u.username, u.display_name,
              bc.slug AS category_slug, bc.name AS category_name, b.visibility, b.status,
              b.quality_state, b.kudos_count, b.comments_count, b.estimated_read_minutes, b.published_at
       FROM app.blogs b
       INNER JOIN app.users u ON u.id = b.author_user_id
       INNER JOIN app.blog_categories bc ON bc.id = b.category_id
       WHERE b.status = 'published'
         AND b.visibility = 'public'
         AND b.quality_state IN ('approved_discoverable', 'approved_limited_promotion', 'quality_unavailable_pending')
         AND u.account_status IN ('active', 'restricted')
         AND NOT (b.author_user_id = ANY($1::uuid[]))
         AND (b.search_tsv @@ plainto_tsquery('simple', $2) OR b.title ILIKE $3 ESCAPE '\\')
       ORDER BY b.published_at DESC NULLS LAST
       LIMIT $4`,
      [blockedIds, q, `%${escapeIlike(q)}%`, Math.min(limit * 2, 50)],
    );

    const items = [];
    for (const b of res.rows) {
      if (items.length >= limit) break;
      const dec = await this.visibilityPolicy.canViewContent({
        authorUserId: b.author_user_id,
        viewerUserId,
        visibility: b.visibility as SocialContentVisibility,
        status: b.status,
        now,
      });
      if (dec.allowed) {
        items.push({
          id: b.id,
          slug: b.slug,
          title: b.title,
          excerpt: b.excerpt,
          author: { id: b.author_user_id, username: b.username, displayName: b.display_name },
          category: { slug: b.category_slug, name: b.category_name },
          kudosCount: Number(b.kudos_count),
          commentsCount: Number(b.comments_count),
          estimatedReadMinutes: Number(b.estimated_read_minutes),
          publishedAt: b.published_at ? new Date(b.published_at).toISOString() : null,
        });
      }
    }
    return { items };
  }

  async searchHashtags(query: string, limit = 20) {
    const q = query.trim().toLowerCase().replace(/^#+/, "");
    // H-4: Public hashtag directory/search aggregates strictly `is_public_eligible = true` links on published public content by active authors
    const rows = q
      ? await this.dbHandle.pool.query<{
          id: string;
          normalized_tag: string;
          display_tag: string;
          usage_count: number;
          status: string;
        }>(
          `SELECT h.id, h.normalized_tag, h.display_tag, count(ch.target_id)::int AS usage_count, h.status
           FROM app.hashtags h
           INNER JOIN app.content_hashtags ch ON ch.hashtag_id = h.id AND ch.is_public_eligible = true
           WHERE h.status = 'active' AND h.normalized_tag ILIKE $1 ESCAPE '\\'
           GROUP BY h.id, h.normalized_tag, h.display_tag, h.status
           HAVING count(ch.target_id) > 0
           ORDER BY usage_count DESC, h.updated_at DESC
           LIMIT $2`,
          [`%${escapeIlike(q)}%`, Math.min(limit, 50)],
        )
      : await this.dbHandle.pool.query<{
          id: string;
          normalized_tag: string;
          display_tag: string;
          usage_count: number;
          status: string;
        }>(
          `SELECT h.id, h.normalized_tag, h.display_tag, count(ch.target_id)::int AS usage_count, h.status
           FROM app.hashtags h
           INNER JOIN app.content_hashtags ch ON ch.hashtag_id = h.id AND ch.is_public_eligible = true
           WHERE h.status = 'active'
           GROUP BY h.id, h.normalized_tag, h.display_tag, h.status
           HAVING count(ch.target_id) > 0
           ORDER BY usage_count DESC, h.updated_at DESC
           LIMIT $1`,
          [Math.min(limit, 50)],
        );

    return {
      items: rows.rows.map((r) => ({
        tag: r.normalized_tag,
        displayTag: r.display_tag,
        usageCount: Number(r.usage_count),
      })),
    };
  }

  async reportSocialContent(
    session: ValidatedSessionContext,
    input: {
      targetType: "post" | "comment" | "blog_entry" | "bulletin";
      targetId: string;
      reasonCategory: string;
      details?: string;
    },
    now: Date = new Date(),
  ) {
    // H-10: Enforce account capability & live content visibility (prevents UUID existence oracle on private/deleted/blocked items)
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );

    let subjectUserId: string | null = null;
    if (input.targetType === "post") {
      const [p] = await this.dbHandle.db
        .select({
          authorUserId: posts.authorUserId,
          visibility: posts.visibility,
          status: posts.status,
        })
        .from(posts)
        .where(eq(posts.id, input.targetId))
        .limit(1);
      if (p) {
        const dec = await this.visibilityPolicy.canViewContent({
          authorUserId: p.authorUserId,
          viewerUserId: session.userId,
          visibility: p.visibility as SocialContentVisibility,
          status: p.status,
          now,
        });
        if (dec.allowed) subjectUserId = p.authorUserId;
      }
    } else if (input.targetType === "comment") {
      const [c] = await this.dbHandle.db
        .select({
          authorUserId: contentComments.authorUserId,
          status: contentComments.status,
          targetType: contentComments.targetType,
          targetId: contentComments.targetId,
        })
        .from(contentComments)
        .where(eq(contentComments.id, input.targetId))
        .limit(1);
      if (c && c.status === "published") {
        try {
          await this.verifyCommentTargetAccess(
            c.targetType as CommentTargetType,
            c.targetId,
            session.userId,
            false,
            now,
          );
          const blocked = await this.visibilityPolicy.getBlockedUserIds(session.userId);
          if (!blocked.includes(c.authorUserId)) {
            subjectUserId = c.authorUserId;
          }
        } catch {
          subjectUserId = null;
        }
      }
    } else if (input.targetType === "blog_entry") {
      const [b] = await this.dbHandle.db
        .select({
          authorUserId: blogs.authorUserId,
          visibility: blogs.visibility,
          status: blogs.status,
        })
        .from(blogs)
        .where(eq(blogs.id, input.targetId))
        .limit(1);
      if (b) {
        const dec = await this.visibilityPolicy.canViewContent({
          authorUserId: b.authorUserId,
          viewerUserId: session.userId,
          visibility: b.visibility as SocialContentVisibility,
          status: b.status,
          now,
        });
        if (dec.allowed) subjectUserId = b.authorUserId;
      }
    } else if (input.targetType === "bulletin") {
      const [bul] = await this.dbHandle.db
        .select({
          authorUserId: bulletins.authorUserId,
          visibility: bulletins.visibility,
          status: bulletins.status,
          expiresAt: bulletins.expiresAt,
        })
        .from(bulletins)
        .where(eq(bulletins.id, input.targetId))
        .limit(1);
      if (bul) {
        const effStatus =
          bul.expiresAt && bul.expiresAt.getTime() <= now.getTime() ? "expired" : bul.status;
        const dec = await this.visibilityPolicy.canViewContent({
          authorUserId: bul.authorUserId,
          viewerUserId: session.userId,
          visibility: bul.visibility as SocialContentVisibility,
          status: effStatus,
          now,
        });
        if (dec.allowed) subjectUserId = bul.authorUserId;
      }
    }

    if (!subjectUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "TARGET_NOT_FOUND",
        message: "Reported content was not found.",
      });
    }

    const validCategories = new Set([
      "targeted_abuse",
      "bullying",
      "harassment",
      "spam_abuse",
      "evasion",
      "sexual_exploitation_grooming",
      "prohibited_nsfw",
      "hate_speech_discrimination",
      "sexual_harassment",
      "doxxing",
      "extortion",
      "threats",
      "illegal_drug_distribution",
      "criminal_recruitment",
      "child_exploitation",
      "other_policy",
    ]);
    const normalizedCat = validCategories.has(input.reasonCategory.trim())
      ? input.reasonCategory.trim()
      : "other_policy";
    const safeSummary =
      (input.details ?? "").trim().slice(0, 500) ||
      `User report on ${input.targetType} (${normalizedCat})`;

    const report = await withTransaction(this.dbHandle.db, async (tx) => {
      const caseRef = `REP-${now.getUTCFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
      const [createdCase] = await tx
        .insert(moderationCases)
        .values({
          caseRef,
          subjectUserId,
          source: "user_report",
          violationCategory: normalizedCat,
          severityClass: "moderate",
          priority: "normal",
          status: "open",
          summary: safeSummary.slice(0, 300),
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: moderationCases.id });

      const [createdReport] = await tx
        .insert(moderationReports)
        .values({
          caseId: createdCase!.id,
          reporterUserId: session.userId,
          targetUserId: subjectUserId,
          targetResourceType: input.targetType,
          targetResourceId: input.targetId,
          category: normalizedCat,
          severityHint: "moderate",
          safeSummary,
          status: "submitted",
          createdAt: now,
        })
        .returning({ id: moderationReports.id, status: moderationReports.status });

      return { ...createdReport!, caseId: createdCase!.id };
    });

    return {
      reportId: report.id,
      caseId: report.caseId,
      status: report.status,
    };
  }
}
