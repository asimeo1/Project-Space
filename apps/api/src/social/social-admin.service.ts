import { HttpStatus } from "@nestjs/common";
import {
  blogCategories,
  blogEngagementFraudSignals,
  blogFeaturedEntries,
  blogQualityAssessments,
  blogQualityConfigs,
  blogRankingConfigs,
  blogRankingSnapshots,
  blogRevisions,
  blogs,
  bulletins,
  contentComments,
  hashtags,
  postRevisions,
  posts,
  users,
} from "@retro-social/db";
import type { PermissionKey } from "@retro-social/db/client";
import {
  desc,
  eq,
  recordAuditLog,
  ROLE_KEYS,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import {
  RbacService,
  type LiveAuthorizationSnapshot,
  type RbacRequestContext,
} from "../rbac/rbac.service.js";
import { restoreModerationReversedXpInTx } from "../progression/progression-hooks.js";
import { RemovalPropagationService } from "./removal-propagation.service.js";
import { isAuthorAdultVerifiedInTx, syncHashtagsInTx } from "./social-promotion.js";

/**
 * Phase 6 Social Content Admin, Bulletins Admin & Dedicated 13-View Blogs Admin Service.
 *
 * Security invariants:
 * - Every action verifies granular RBAC permissions via `RbacService` (all 8 `blogs.*` permissions +
 *   `content.overview.read`, `content.moderate`, `hashtags.manage`, `bulletins.moderate`).
 * - High-risk mutations (updating AI Quality weights, updating Ranking weights, resolving/penalizing
 *   Engagement Fraud) strictly require Step-Up MFA (`requireStepUp: true`) and produce append-only
 *   `app.audit_logs` records!
 * - Zero fabricated metrics: every single overview count comes directly from live PostgreSQL queries.
 */
export class SocialAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly removalPropagation: RemovalPropagationService,
  ) {}

  private async requirePerm(
    session: ValidatedSessionContext,
    permission: PermissionKey,
    ctx: RbacRequestContext,
    requireStepUp = false,
  ): Promise<LiveAuthorizationSnapshot> {
    return this.rbacService.assertAuthorized(session, { permission, requireStepUp }, ctx);
  }

  private async assertHierarchyOverAuthor(
    actorSnap: LiveAuthorizationSnapshot,
    authorUserId: string,
  ): Promise<void> {
    if (authorUserId === actorSnap.userId) return;
    const targetSnap = await this.rbacService.getLiveAuthorizationSnapshot(
      this.dbHandle.db,
      authorUserId,
    );
    if (!targetSnap.isStaff) return;
    const actorIsOwner = actorSnap.roleKeys.includes(ROLE_KEYS.owner);
    if (!actorIsOwner && targetSnap.highestRank >= actorSnap.highestRank) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "STAFF_HIERARCHY_VIOLATION",
        message: "You cannot moderate or override content authored by equal or higher-tier staff.",
      });
    }
  }

  // ==================== SOCIAL CONTENT & HASHTAGS ADMIN ====================

  async getSocialContentOverview(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "content.overview.read", ctx);

    const [postStats, commentStats, hashtagStats, bulletinStats] = await Promise.all([
      this.dbHandle.pool.query<{ status: string; count: number }>(
        `SELECT status, count(*)::int AS count FROM app.posts GROUP BY status`,
      ),
      this.dbHandle.pool.query<{ status: string; count: number }>(
        `SELECT status, count(*)::int AS count FROM app.content_comments GROUP BY status`,
      ),
      this.dbHandle.pool.query<{ status: string; count: number }>(
        `SELECT status, count(*)::int AS count FROM app.hashtags GROUP BY status`,
      ),
      this.dbHandle.pool.query<{ status: string; count: number }>(
        `SELECT status, count(*)::int AS count FROM app.bulletins GROUP BY status`,
      ),
    ]);

    const recentPosts = await this.dbHandle.pool.query<{
      id: string;
      author_username: string;
      body_text: string;
      visibility: string;
      status: string;
      created_at: Date;
    }>(
      `SELECT p.id, u.username AS author_username, p.body_text, p.visibility, p.status, p.created_at
       FROM app.posts p
       INNER JOIN app.users u ON u.id = p.author_user_id
       ORDER BY p.created_at DESC
       LIMIT 30`,
    );

    const recentComments = await this.dbHandle.pool.query<{
      id: string;
      target_type: string;
      target_id: string;
      author_username: string;
      body_text: string;
      status: string;
      created_at: Date;
    }>(
      `SELECT c.id, c.target_type, c.target_id, u.username AS author_username, c.body_text, c.status, c.created_at
       FROM app.content_comments c
       INNER JOIN app.users u ON u.id = c.author_user_id
       ORDER BY c.created_at DESC
       LIMIT 30`,
    );

    const topHashtags = await this.dbHandle.pool.query<{
      id: string;
      normalized_tag: string;
      display_tag: string;
      status: string;
      usage_count: number;
    }>(
      `SELECT h.id, h.normalized_tag, h.display_tag, h.status, count(ch.target_id)::int AS usage_count
       FROM app.hashtags h
       LEFT JOIN app.content_hashtags ch ON ch.hashtag_id = h.id
       GROUP BY h.id, h.normalized_tag, h.display_tag, h.status
       ORDER BY usage_count DESC, h.updated_at DESC
       LIMIT 40`,
    );

    return {
      counts: {
        postsByStatus: Object.fromEntries(postStats.rows.map((r) => [r.status, Number(r.count)])),
        commentsByStatus: Object.fromEntries(
          commentStats.rows.map((r) => [r.status, Number(r.count)]),
        ),
        hashtagsByStatus: Object.fromEntries(
          hashtagStats.rows.map((r) => [r.status, Number(r.count)]),
        ),
        bulletinsByStatus: Object.fromEntries(
          bulletinStats.rows.map((r) => [r.status, Number(r.count)]),
        ),
      },
      recentPosts: recentPosts.rows.map((r) => ({
        id: r.id,
        authorUsername: r.author_username,
        bodyPreview: r.body_text.slice(0, 160),
        visibility: r.visibility,
        status: r.status,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      recentComments: recentComments.rows.map((r) => ({
        id: r.id,
        targetType: r.target_type,
        targetId: r.target_id,
        authorUsername: r.author_username,
        bodyPreview: r.body_text.slice(0, 160),
        status: r.status,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      hashtags: topHashtags.rows.map((h) => ({
        id: h.id,
        tag: h.normalized_tag,
        displayTag: h.display_tag,
        status: h.status,
        usageCount: Number(h.usage_count),
      })),
    };
  }

  async moderatePostOrComment(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    input: {
      targetType: "post" | "comment";
      targetId: string;
      action: "remove" | "quarantine" | "restore";
      reason: string;
      caseId?: string | null;
    },
    now: Date = new Date(),
  ) {
    const actorSnap = await this.requirePerm(session, "content.moderate", ctx, true);
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A moderation audit reason is required.",
      });
    }

    if (input.targetType === "post") {
      const [p] = await this.dbHandle.db
        .select({
          id: posts.id,
          authorUserId: posts.authorUserId,
          publishedRevisionId: posts.publishedRevisionId,
          visibility: posts.visibility,
        })
        .from(posts)
        .where(eq(posts.id, input.targetId))
        .limit(1);
      if (!p) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "POST_NOT_FOUND",
          message: "Post not found.",
        });
      }
      await this.assertHierarchyOverAuthor(actorSnap, p.authorUserId);
      if (input.action === "restore" && !p.publishedRevisionId) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "NO_APPROVED_REVISION",
          message: "Cannot restore a post that has no previously approved revision.",
        });
      }
    } else {
      const [c] = await this.dbHandle.db
        .select({
          id: contentComments.id,
          authorUserId: contentComments.authorUserId,
          publishedRevisionId: contentComments.publishedRevisionId,
          status: contentComments.status,
          targetType: contentComments.targetType,
          targetId: contentComments.targetId,
          parentCommentId: contentComments.parentCommentId,
        })
        .from(contentComments)
        .where(eq(contentComments.id, input.targetId))
        .limit(1);
      if (!c) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMENT_NOT_FOUND",
          message: "Comment not found.",
        });
      }
      await this.assertHierarchyOverAuthor(actorSnap, c.authorUserId);
      if (input.action === "restore" && !c.publishedRevisionId) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "NO_APPROVED_REVISION",
          message: "Cannot restore a comment that has no previously approved revision.",
        });
      }
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.action === "restore") {
        if (input.targetType === "post") {
          const [restoredPost] = await tx
            .update(posts)
            .set({ status: "published", updatedAt: now })
            .where(eq(posts.id, input.targetId))
            .returning({
              id: posts.id,
              authorUserId: posts.authorUserId,
              visibility: posts.visibility,
              publishedRevisionId: posts.publishedRevisionId,
            });
          if (restoredPost?.publishedRevisionId) {
            const [rev] = await tx
              .select({ hashtagsJson: postRevisions.hashtagsJson })
              .from(postRevisions)
              .where(eq(postRevisions.id, restoredPost.publishedRevisionId))
              .limit(1);
            const isPublicEligible =
              restoredPost.visibility === "public" &&
              (await isAuthorAdultVerifiedInTx(tx, restoredPost.authorUserId));
            await syncHashtagsInTx(
              tx,
              "post",
              restoredPost.id,
              ((rev?.hashtagsJson as string[]) ?? []).map((t) => String(t)),
              now,
              isPublicEligible,
            );
          }
          await restoreModerationReversedXpInTx(tx, {
            sourceEntityType: "post",
            sourceEntityId: input.targetId,
            reasonText: "XP restored following moderation restoration of post",
            now,
          });
        } else {
          const [prev] = await tx
            .select({
              status: contentComments.status,
              targetType: contentComments.targetType,
              targetId: contentComments.targetId,
              parentCommentId: contentComments.parentCommentId,
            })
            .from(contentComments)
            .where(eq(contentComments.id, input.targetId))
            .limit(1);
          await tx
            .update(contentComments)
            .set({ status: "published", updatedAt: now })
            .where(eq(contentComments.id, input.targetId));
          if (prev && prev.status !== "published") {
            if (prev.targetType === "post") {
              await tx.execute(
                sql`UPDATE app.posts SET comments_count = comments_count + 1, updated_at = ${now.toISOString()}::timestamptz WHERE id = ${prev.targetId}::uuid`,
              );
            } else if (prev.targetType === "blog_entry") {
              await tx.execute(
                sql`UPDATE app.blogs SET comments_count = comments_count + 1, updated_at = ${now.toISOString()}::timestamptz WHERE id = ${prev.targetId}::uuid`,
              );
            } else if (prev.targetType === "bulletin") {
              await tx.execute(
                sql`UPDATE app.bulletins SET replies_count = replies_count + 1, updated_at = ${now.toISOString()}::timestamptz WHERE id = ${prev.targetId}::uuid`,
              );
            }
            if (prev.parentCommentId) {
              await tx.execute(
                sql`UPDATE app.content_comments SET replies_count = replies_count + 1, updated_at = ${now.toISOString()}::timestamptz WHERE id = ${prev.parentCommentId}::uuid`,
              );
            }
          }
          await restoreModerationReversedXpInTx(tx, {
            sourceEntityType: "comment",
            sourceEntityId: input.targetId,
            reasonText: "XP restored following moderation restoration of comment",
            now,
          });
        }
      } else {
        await this.removalPropagation.propagateRemovalInTx(tx, {
          targetType: input.targetType,
          targetId: input.targetId,
          newStatus: input.action === "quarantine" ? "quarantined" : "removed",
          now,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: `admin.content.${input.targetType}.${input.action}`,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_content_controller",
        meta: {
          targetType: input.targetType,
          targetId: input.targetId,
          reason,
          ...(input.caseId ? { caseId: input.caseId } : {}),
        },
      });
    });

    return {
      ok: true,
      targetType: input.targetType,
      targetId: input.targetId,
      action: input.action,
    };
  }

  async updateHashtagStatus(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    hashtagId: string,
    input: { status: "active" | "restricted" | "blocked"; reason: string },
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "hashtags.manage", ctx, true);
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(hashtags)
        .set({ status: input.status, updatedAt: now })
        .where(eq(hashtags.id, hashtagId));
      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.hashtags.status_updated",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_content_controller",
        meta: { hashtagId, status: input.status, reason: input.reason.trim() },
      });
    });
    return { hashtagId, status: input.status };
  }

  // ==================== BULLETINS ADMIN ====================

  async listAdminBulletins(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "bulletins.moderate", ctx);
    const res = await this.dbHandle.pool.query<{
      id: string;
      author_username: string;
      subject: string;
      visibility: string;
      status: string;
      replies_count: number;
      expires_at: Date | null;
      created_at: Date;
    }>(
      `SELECT b.id, u.username AS author_username, b.subject, b.visibility, b.status,
              b.replies_count, b.expires_at, b.created_at
       FROM app.bulletins b
       INNER JOIN app.users u ON u.id = b.author_user_id
       ORDER BY b.created_at DESC
       LIMIT 50`,
    );
    return {
      items: res.rows.map((r) => ({
        id: r.id,
        authorUsername: r.author_username,
        subject: r.subject,
        visibility: r.visibility,
        status: r.status,
        repliesCount: Number(r.replies_count),
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  }

  async moderateBulletin(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    bulletinId: string,
    input: {
      action: "remove" | "quarantine" | "expire" | "restore";
      reason: string;
      caseId?: string | null;
    },
    now: Date = new Date(),
  ) {
    const actorSnap = await this.requirePerm(session, "bulletins.moderate", ctx, true);
    const [existing] = await this.dbHandle.db
      .select({
        id: bulletins.id,
        authorUserId: bulletins.authorUserId,
        publishedRevisionId: bulletins.publishedRevisionId,
      })
      .from(bulletins)
      .where(eq(bulletins.id, bulletinId))
      .limit(1);
    if (!existing) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BULLETIN_NOT_FOUND",
        message: "Bulletin not found.",
      });
    }
    await this.assertHierarchyOverAuthor(actorSnap, existing.authorUserId);
    if (input.action === "restore" && !existing.publishedRevisionId) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "NO_APPROVED_REVISION",
        message: "Cannot restore a bulletin that has no previously approved revision.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.action === "restore") {
        await tx
          .update(bulletins)
          .set({ status: "published", updatedAt: now })
          .where(eq(bulletins.id, bulletinId));
        await restoreModerationReversedXpInTx(tx, {
          sourceEntityType: "bulletin",
          sourceEntityId: bulletinId,
          reasonText: "XP restored following moderation restoration of bulletin",
          now,
        });
      } else if (input.action === "expire") {
        await tx
          .update(bulletins)
          .set({ status: "expired", expiresAt: now, updatedAt: now })
          .where(eq(bulletins.id, bulletinId));
      } else {
        await this.removalPropagation.propagateRemovalInTx(tx, {
          targetType: "bulletin",
          targetId: bulletinId,
          newStatus: input.action === "quarantine" ? "quarantined" : "removed",
          now,
        });
      }
      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: `admin.bulletins.${input.action}`,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_bulletins_controller",
        meta: {
          bulletinId,
          reason: input.reason.trim(),
          ...(input.caseId ? { caseId: input.caseId } : {}),
        },
      });
    });
    return { ok: true, bulletinId, action: input.action };
  }

  // ==================== DEDICATED 13-VIEW BLOGS ADMIN PORTAL ====================

  /** View 1: Blogs Overview Dashboard */
  async getBlogsOverview(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.overview.read", ctx);

    const [byStatus, byQuality, fraudOpen, featuredCount, scheduledCount, categoriesCount] =
      await Promise.all([
        this.dbHandle.pool.query<{ status: string; count: number }>(
          `SELECT status, count(*)::int AS count FROM app.blogs GROUP BY status`,
        ),
        this.dbHandle.pool.query<{ quality_state: string; count: number }>(
          `SELECT quality_state, count(*)::int AS count FROM app.blogs GROUP BY quality_state`,
        ),
        this.dbHandle.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM app.blog_engagement_fraud_signals WHERE status = 'open'`,
        ),
        this.dbHandle.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM app.blog_featured_entries WHERE is_active = true AND (ends_at IS NULL OR ends_at > NOW())`,
        ),
        this.dbHandle.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM app.blogs WHERE status = 'scheduled'`,
        ),
        this.dbHandle.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM app.blog_categories WHERE is_active = true`,
        ),
      ]);

    return {
      byStatus: Object.fromEntries(byStatus.rows.map((r) => [r.status, Number(r.count)])),
      byQualityState: Object.fromEntries(
        byQuality.rows.map((r) => [r.quality_state, Number(r.count)]),
      ),
      openFraudSignals: Number(fraudOpen.rows[0]?.n ?? 0),
      activeFeaturedCount: Number(featuredCount.rows[0]?.n ?? 0),
      scheduledQueueCount: Number(scheduledCount.rows[0]?.n ?? 0),
      activeCategoriesCount: Number(categoriesCount.rows[0]?.n ?? 0),
    };
  }

  /** View 2, 3, 4: Blog Review Queue, Spam/Low-Quality Queue & All Blogs Management */
  async listAdminBlogs(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    filter: "all" | "review_queue" | "spam_queue" | "scheduled" | "official" = "all",
  ) {
    await this.requirePerm(session, "blogs.review", ctx);

    const whereClause =
      filter === "review_queue"
        ? `b.quality_state IN ('pending_quality_review', 'quality_unavailable_pending', 'pending') OR b.status = 'pending_moderation'`
        : filter === "spam_queue"
          ? `b.quality_state IN ('rejected_spam', 'approved_limited_promotion')`
          : filter === "scheduled"
            ? `b.status = 'scheduled'`
            : filter === "official"
              ? `b.is_official = true`
              : `true`;

    const res = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      title: string;
      author_username: string;
      category_name: string;
      visibility: string;
      status: string;
      quality_state: string;
      quality_score: number;
      is_official: boolean;
      kudos_count: number;
      comments_count: number;
      scheduled_publish_at: Date | null;
      published_at: Date | null;
      created_at: Date;
    }>(
      `SELECT b.id, b.slug, b.title, u.username AS author_username, bc.name AS category_name,
              b.visibility, b.status, b.quality_state, b.quality_score, b.is_official,
              b.kudos_count, b.comments_count, b.scheduled_publish_at, b.published_at, b.created_at
       FROM app.blogs b
       INNER JOIN app.users u ON u.id = b.author_user_id
       INNER JOIN app.blog_categories bc ON bc.id = b.category_id
       WHERE ${whereClause}
       ORDER BY b.created_at DESC
       LIMIT 60`,
    );

    return {
      filter,
      items: res.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        authorUsername: r.author_username,
        categoryName: r.category_name,
        visibility: r.visibility,
        status: r.status,
        qualityState: r.quality_state,
        qualityScore: Number(r.quality_score),
        isOfficial: Boolean(r.is_official),
        kudosCount: Number(r.kudos_count),
        commentsCount: Number(r.comments_count),
        scheduledPublishAt: r.scheduled_publish_at
          ? new Date(r.scheduled_publish_at).toISOString()
          : null,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  }

  /** Human override of blog quality/moderation state */
  async overrideBlogDecision(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    blogId: string,
    input: {
      decision:
        "approve_discoverable" | "limit_promotion" | "reject_spam" | "quarantine_safety" | "remove";
      reason: string;
      caseId?: string | null;
    },
    now: Date = new Date(),
  ) {
    const actorSnap = await this.requirePerm(session, "blogs.review", ctx, true);
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Audit reason is required for blog review overrides.",
      });
    }

    const [existing] = await this.dbHandle.db
      .select({
        id: blogs.id,
        authorUserId: blogs.authorUserId,
        publishedRevisionId: blogs.publishedRevisionId,
        visibility: blogs.visibility,
      })
      .from(blogs)
      .where(eq(blogs.id, blogId))
      .limit(1);
    if (!existing) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BLOG_NOT_FOUND",
        message: "Blog entry not found.",
      });
    }
    await this.assertHierarchyOverAuthor(actorSnap, existing.authorUserId);

    // H-13: Never promote or publish an entry that has never passed safety moderation (published_revision_id IS NULL)
    if (
      (input.decision === "approve_discoverable" || input.decision === "limit_promotion") &&
      !existing.publishedRevisionId
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "NO_APPROVED_REVISION",
        message: "Cannot promote a blog entry with no safety-approved published revision.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.decision === "approve_discoverable") {
        await tx
          .update(blogs)
          .set({
            status: "published",
            qualityState: "approved_discoverable",
            publishedAt: sql`COALESCE(${blogs.publishedAt}, ${now.toISOString()}::timestamptz)`,
            updatedAt: now,
          })
          .where(eq(blogs.id, blogId));
        if (existing.publishedRevisionId) {
          const [rev] = await tx
            .select({ hashtagsJson: blogRevisions.hashtagsJson })
            .from(blogRevisions)
            .where(eq(blogRevisions.id, existing.publishedRevisionId))
            .limit(1);
          const isPublicEligible =
            existing.visibility === "public" &&
            (await isAuthorAdultVerifiedInTx(tx, existing.authorUserId));
          await syncHashtagsInTx(
            tx,
            "blog_entry",
            blogId,
            ((rev?.hashtagsJson as string[]) ?? []).map((t) => String(t)),
            now,
            isPublicEligible,
          );
        }
      } else if (input.decision === "limit_promotion") {
        await tx
          .update(blogs)
          .set({
            status: "published",
            qualityState: "approved_limited_promotion",
            updatedAt: now,
          })
          .where(eq(blogs.id, blogId));
        // H-13: Remove from editorial featured & ranking snapshots immediately
        await tx.delete(blogFeaturedEntries).where(eq(blogFeaturedEntries.blogId, blogId));
        await tx.delete(blogRankingSnapshots).where(eq(blogRankingSnapshots.blogId, blogId));
      } else if (input.decision === "reject_spam") {
        await this.removalPropagation.propagateRemovalInTx(tx, {
          targetType: "blog_entry",
          targetId: blogId,
          newStatus: "rejected",
          now,
        });
        await tx
          .update(blogs)
          .set({ qualityState: "rejected_spam", updatedAt: now })
          .where(eq(blogs.id, blogId));
      } else {
        await this.removalPropagation.propagateRemovalInTx(tx, {
          targetType: "blog_entry",
          targetId: blogId,
          newStatus: input.decision === "quarantine_safety" ? "quarantined" : "removed",
          now,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: `admin.blogs.review.${input.decision}`,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: {
          blogId,
          decision: input.decision,
          reason,
          ...(input.caseId ? { caseId: input.caseId } : {}),
        },
      });
    });

    return { ok: true, blogId, decision: input.decision };
  }

  /** View 5: Quality Assessments Inspector */
  async listQualityAssessments(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    blogId?: string,
  ) {
    await this.requirePerm(session, "blogs.quality.inspect", ctx);

    const rows = blogId
      ? await this.dbHandle.db
          .select()
          .from(blogQualityAssessments)
          .where(eq(blogQualityAssessments.blogId, blogId))
          .orderBy(desc(blogQualityAssessments.createdAt))
          .limit(30)
      : await this.dbHandle.db
          .select()
          .from(blogQualityAssessments)
          .orderBy(desc(blogQualityAssessments.createdAt))
          .limit(40);

    return {
      assessments: rows.map((a) => ({
        id: a.id,
        blogId: a.blogId,
        configVersion: a.configVersion,
        providerKey: a.providerName,
        modelVersion: a.providerVersion,
        deterministicPassed: (a.deterministicFlagsJson as string[]).length === 0,
        deterministicReasons: a.deterministicFlagsJson,
        aiScored: !a.providerUnavailable && Object.keys(a.scoresJson ?? {}).length > 0,
        dimensionScores: a.scoresJson,
        weightedScore: a.weightedScore,
        confidence: a.confidence,
        recommendedState: a.recommendedOutcome,
        finalState: a.finalOutcome,
        promptInjectionDetected: a.promptInjectionSuspected,
        providerErrorCode: a.providerUnavailable ? "QUALITY_PROVIDER_UNAVAILABLE" : null,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  /** View 6: Quality AI Config (Read & Versioned Update with Step-Up MFA) */
  async listQualityConfigs(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.quality.inspect", ctx);
    const configs = await this.dbHandle.db
      .select()
      .from(blogQualityConfigs)
      .orderBy(desc(blogQualityConfigs.version))
      .limit(20);
    return { configs };
  }

  async createAndActivateQualityConfig(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    input: {
      weightSubstance: number;
      weightCoherence: number;
      weightOriginality: number;
      weightCategoryRelevance: number;
      weightTitleConsistency: number;
      weightReaderValue: number;
      weightSpamFree: number;
      discoverableMinScore: number;
      limitedMinScore: number;
      reviewConfidenceMin: number;
      burstLimitPerHour: number;
      notes: string;
    },
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.ai_quality.config", ctx, true);

    const sum =
      input.weightSubstance +
      input.weightCoherence +
      input.weightOriginality +
      input.weightCategoryRelevance +
      input.weightTitleConsistency +
      input.weightReaderValue +
      input.weightSpamFree;
    if (sum !== 100) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_QUALITY_WEIGHTS",
        message: "The 7 blog quality weights must sum to exactly 100.",
      });
    }

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const maxRes = await tx.execute(
        sql`SELECT COALESCE(MAX(version), 0)::int AS v FROM app.blog_quality_configs`,
      );
      const nextVer = Number((maxRes.rows[0] as { v?: number } | undefined)?.v ?? 0) + 1;

      await tx
        .update(blogQualityConfigs)
        .set({ isActive: false })
        .where(eq(blogQualityConfigs.isActive, true));

      const [cfg] = await tx
        .insert(blogQualityConfigs)
        .values({
          version: nextVer,
          isActive: true,
          ...input,
          createdByUserId: session.userId,
          activatedByUserId: session.userId,
          activatedAt: now,
          createdAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.quality_config.activated",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { version: nextVer, notes: input.notes },
      });

      return cfg!;
    });

    return { config: created };
  }

  /** Rollback / activate an existing quality config version (Step-Up MFA required) */
  async activateQualityConfigVersion(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    version: number,
    notes: string,
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.ai_quality.config", ctx, true);
    const activated = await withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select()
        .from(blogQualityConfigs)
        .where(eq(blogQualityConfigs.version, version))
        .limit(1);
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "QUALITY_CONFIG_NOT_FOUND",
          message: `Quality config version ${version} was not found.`,
        });
      }
      await tx
        .update(blogQualityConfigs)
        .set({ isActive: false })
        .where(eq(blogQualityConfigs.isActive, true));
      const [updated] = await tx
        .update(blogQualityConfigs)
        .set({ isActive: true, activatedByUserId: session.userId, activatedAt: now })
        .where(eq(blogQualityConfigs.version, version))
        .returning();
      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.quality_config.rollback_activated",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { version, notes: notes.trim() },
      });
      return updated!;
    });
    return { config: activated };
  }

  /** View 7: Ranking Config (Read & Versioned Update with Step-Up MFA) */
  async listRankingConfigs(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.ranking.config", ctx);
    const configs = await this.dbHandle.db
      .select()
      .from(blogRankingConfigs)
      .orderBy(desc(blogRankingConfigs.version))
      .limit(20);
    return { configs };
  }

  async createAndActivateRankingConfig(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    input: {
      weightQuality: number;
      weightEngagement: number;
      weightReading: number;
      weightRecency: number;
      weightAuthorReliability: number;
      weightNewAuthorDiscovery: number;
      notes: string;
    },
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.ranking.config", ctx, true);

    const sum =
      input.weightQuality +
      input.weightEngagement +
      input.weightReading +
      input.weightRecency +
      input.weightAuthorReliability +
      input.weightNewAuthorDiscovery;
    if (sum !== 100) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_RANKING_WEIGHTS",
        message: "The 6 blog ranking weights must sum to exactly 100.",
      });
    }

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const maxRes = await tx.execute(
        sql`SELECT COALESCE(MAX(version), 0)::int AS v FROM app.blog_ranking_configs`,
      );
      const nextVer = Number((maxRes.rows[0] as { v?: number } | undefined)?.v ?? 0) + 1;

      await tx
        .update(blogRankingConfigs)
        .set({ isActive: false })
        .where(eq(blogRankingConfigs.isActive, true));

      const [cfg] = await tx
        .insert(blogRankingConfigs)
        .values({
          version: nextVer,
          isActive: true,
          ...input,
          createdByUserId: session.userId,
          activatedByUserId: session.userId,
          activatedAt: now,
          createdAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.ranking_config.activated",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { version: nextVer, notes: input.notes },
      });

      return cfg!;
    });

    return { config: created };
  }

  /** Rollback / activate an existing ranking config version (Step-Up MFA required) */
  async activateRankingConfigVersion(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    version: number,
    notes: string,
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.ranking.config", ctx, true);
    const activated = await withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select()
        .from(blogRankingConfigs)
        .where(eq(blogRankingConfigs.version, version))
        .limit(1);
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "RANKING_CONFIG_NOT_FOUND",
          message: `Ranking config version ${version} was not found.`,
        });
      }
      await tx
        .update(blogRankingConfigs)
        .set({ isActive: false })
        .where(eq(blogRankingConfigs.isActive, true));
      const [updated] = await tx
        .update(blogRankingConfigs)
        .set({ isActive: true, activatedByUserId: session.userId, activatedAt: now })
        .where(eq(blogRankingConfigs.version, version))
        .returning();
      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.ranking_config.rollback_activated",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { version, notes: notes.trim() },
      });
      return updated!;
    });
    return { config: activated };
  }

  /** View 8: Engagement Fraud Signals Investigation */
  async listFraudSignals(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.fraud.investigate", ctx);
    const rows = await this.dbHandle.db
      .select()
      .from(blogEngagementFraudSignals)
      .orderBy(desc(blogEngagementFraudSignals.createdAt))
      .limit(50);
    return { signals: rows };
  }

  async resolveFraudSignal(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    signalId: string,
    input: { status: "confirmed_fraud" | "discounted" | "dismissed" | "reversed"; notes: string },
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.fraud.investigate", ctx, true);
    const dbStatus = input.status === "confirmed_fraud" ? "discounted" : input.status;
    await withTransaction(this.dbHandle.db, async (tx) => {
      const [sig] = await tx
        .update(blogEngagementFraudSignals)
        .set({
          status: dbStatus,
          reviewedByUserId: session.userId,
          reviewerNotes: input.notes.trim(),
          reviewedAt: now,
        })
        .where(eq(blogEngagementFraudSignals.id, signalId))
        .returning();

      if (sig && dbStatus === "discounted" && sig.blogId) {
        // H-13: Demote confirmed fraud blog from Top/Rising/For You organic discovery & clear featured/ranking rows
        await tx
          .update(blogs)
          .set({ qualityState: "approved_limited_promotion", updatedAt: now })
          .where(eq(blogs.id, sig.blogId));
        await tx.delete(blogFeaturedEntries).where(eq(blogFeaturedEntries.blogId, sig.blogId));
        await tx.delete(blogRankingSnapshots).where(eq(blogRankingSnapshots.blogId, sig.blogId));
      }

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: `admin.blogs.fraud.${dbStatus}`,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { signalId, status: dbStatus, notes: input.notes },
      });
    });
    return { ok: true, signalId, status: dbStatus };
  }

  /** View 9: Editorial Featured Blogs Management (distinct from organic rank) */
  async listFeaturedBlogs(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.featured.manage", ctx);
    const res = await this.dbHandle.pool.query<{
      id: string;
      blog_id: string;
      slug: string;
      title: string;
      editorial_label: string;
      starts_at: Date;
      ends_at: Date | null;
      is_active: boolean;
    }>(
      `SELECT fe.id, fe.blog_id, b.slug, b.title, fe.editorial_label, fe.starts_at, fe.ends_at, fe.is_active
       FROM app.blog_featured_entries fe
       INNER JOIN app.blogs b ON b.id = fe.blog_id
       WHERE fe.is_active = true
       ORDER BY fe.starts_at DESC, fe.created_at DESC`,
    );
    return {
      featured: res.rows.map((r) => ({
        id: r.id,
        blogId: r.blog_id,
        slug: r.slug,
        title: r.title,
        badgeLabel: r.editorial_label,
        priority: 10,
        featuredAt: new Date(r.starts_at).toISOString(),
        expiresAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
      })),
    };
  }

  async featureBlog(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    input: { blogId: string; badgeLabel?: string; priority?: number; expiresAt?: string | null },
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.featured.manage", ctx);
    const [b] = await this.dbHandle.db
      .select({
        id: blogs.id,
        authorUserId: blogs.authorUserId,
        visibility: blogs.visibility,
        status: blogs.status,
        qualityState: blogs.qualityState,
        accountStatus: users.accountStatus,
      })
      .from(blogs)
      .innerJoin(users, eq(users.id, blogs.authorUserId))
      .where(eq(blogs.id, input.blogId))
      .limit(1);

    const adultVerified = b
      ? await isAuthorAdultVerifiedInTx(this.dbHandle.db, b.authorUserId)
      : false;

    // H-13: Only public, published, approved_discoverable entries by active adult-verified authors may be featured
    if (
      !b ||
      b.visibility !== "public" ||
      b.status !== "published" ||
      b.qualityState !== "approved_discoverable" ||
      (b.accountStatus !== "active" && b.accountStatus !== "restricted") ||
      !adultVerified
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "BLOG_NOT_ELIGIBLE_FOR_FEATURE",
        message:
          "Only public, published, approved_discoverable blogs by active adult-verified authors can be editorially featured.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.delete(blogFeaturedEntries).where(eq(blogFeaturedEntries.blogId, input.blogId));
      await tx.insert(blogFeaturedEntries).values({
        blogId: input.blogId,
        featuredByUserId: session.userId,
        editorialLabel: (input.badgeLabel ?? "Editor's Pick").trim().slice(0, 40),
        editorialNote: "",
        startsAt: now,
        endsAt: input.expiresAt ? new Date(input.expiresAt) : null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.featured.added",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { blogId: input.blogId, badgeLabel: input.badgeLabel ?? "Editor's Pick" },
      });
    });

    return { ok: true, blogId: input.blogId };
  }

  async unfeatureBlog(session: ValidatedSessionContext, ctx: RbacRequestContext, blogId: string) {
    await this.requirePerm(session, "blogs.featured.manage", ctx);
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.delete(blogFeaturedEntries).where(eq(blogFeaturedEntries.blogId, blogId));
      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.featured.removed",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { blogId },
      });
    });
    return { ok: true, blogId };
  }

  /** View 10: Categories Management (41 canonical categories) */
  async listAdminCategories(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.categories.manage", ctx);
    const rows = await this.dbHandle.db
      .select()
      .from(blogCategories)
      .orderBy(blogCategories.sortOrder);
    return { categories: rows };
  }

  async updateCategory(
    session: ValidatedSessionContext,
    ctx: RbacRequestContext,
    categoryId: string,
    input: { description?: string; isActive?: boolean; qualityProfileKey?: string },
    now: Date = new Date(),
  ) {
    await this.requirePerm(session, "blogs.categories.manage", ctx);
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(blogCategories)
        .set({
          ...(input.description !== undefined
            ? { description: input.description.slice(0, 300) }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.qualityProfileKey !== undefined
            ? { qualityProfileKey: input.qualityProfileKey }
            : {}),
          updatedAt: now,
        })
        .where(eq(blogCategories.id, categoryId));

      await recordAuditLog(tx, {
        actorUserId: session.userId,
        category: "admin.blogs.category.updated",
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_blogs_controller",
        meta: { categoryId, ...input },
      });
    });
    return { ok: true, categoryId };
  }

  /** View 11, 12, 13: Analytics (Reading Aggregates), Author Standing & Blogs Audit Trail */
  async getBlogsAnalyticsAndAudit(session: ValidatedSessionContext, ctx: RbacRequestContext) {
    await this.requirePerm(session, "blogs.overview.read", ctx);

    const [topReadBlogs, categoryVolumes, recentAudits] = await Promise.all([
      this.dbHandle.pool.query<{
        blog_id: string;
        slug: string;
        title: string;
        total_readers: number;
        gt75_reads: number;
        avg_completion_ratio: number;
      }>(
        `SELECT ra.blog_id, b.slug, b.title,
                ra.total_views::int AS total_readers,
                (ra.bucket_75_count + ra.bucket_100_count)::int AS gt75_reads,
                ra.avg_completion_ratio
         FROM app.blog_reading_aggregates ra
         INNER JOIN app.blogs b ON b.id = ra.blog_id
         ORDER BY ra.total_views DESC
         LIMIT 20`,
      ),
      this.dbHandle.pool.query<{
        category_slug: string;
        category_name: string;
        published_count: number;
      }>(
        `SELECT bc.slug AS category_slug, bc.name AS category_name,
                COUNT(b.id) FILTER (WHERE b.status = 'published')::int AS published_count
         FROM app.blog_categories bc
         LEFT JOIN app.blogs b ON b.category_id = bc.id
         GROUP BY bc.id, bc.slug, bc.name, bc.sort_order
         ORDER BY published_count DESC, bc.sort_order ASC
         LIMIT 20`,
      ),
      this.dbHandle.pool.query<{
        id: string;
        category: string;
        outcome: string;
        meta: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT id, category, outcome, meta, created_at
         FROM app.audit_logs
         WHERE category LIKE 'admin.blogs.%'
         ORDER BY created_at DESC
         LIMIT 40`,
      ),
    ]);

    return {
      readingAggregates: topReadBlogs.rows.map((r) => ({
        blogId: r.blog_id,
        slug: r.slug,
        title: r.title,
        totalReaders: Number(r.total_readers),
        gt75Reads: Number(r.gt75_reads),
        avgCompletionRatio: Number(r.avg_completion_ratio ?? 0),
      })),
      categoryVolumes: categoryVolumes.rows.map((r) => ({
        slug: r.category_slug,
        name: r.category_name,
        publishedCount: Number(r.published_count),
      })),
      auditTrail: recentAudits.rows.map((r) => ({
        id: r.id,
        category: r.category,
        outcome: r.outcome,
        meta: r.meta,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  }
}
