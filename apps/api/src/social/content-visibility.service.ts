import {
  blogMedia,
  blogs,
  bulletinMedia,
  bulletins,
  postMedia,
  posts,
  profiles,
  users,
} from "@retro-social/db";
import { and, eq, or, type DbHandle } from "@retro-social/db/client";
import type { MediaVisibilityScope } from "@retro-social/moderation";
import { ProfileVisibilityPolicyService } from "../profiles/profile-visibility.service.js";

export type SocialContentVisibility = "public" | "friends_only" | "private";

export interface ContentAccessDecision {
  allowed: boolean;
  effectiveVisibility: SocialContentVisibility;
  reason: string;
  isAuthor: boolean;
  isFriend: boolean;
  authorIsMinor: boolean;
}

/**
 * Authoritative Phase 6 Content Visibility, Minor-Protection, Block & Parent-Inherited Media Gate.
 *
 * Security invariants:
 * - Symmetric `user_blocks` deny visibility in both directions across posts, blogs, bulletins, comments, and media.
 * - `MINOR-CONTENT-VISIBILITY`: `minor_16_17` authors' `public` content is capped to `friends_only`
 *   for unauthenticated viewers and non-friend adults (`effectiveVisibility = 'friends_only'`).
 * - Suspended, deactivated, or deleted author accounts are hidden from non-staff viewers.
 * - Unapproved/quarantined/removed items are hidden from non-author viewers (authors can view
 *   their own `draft`, `scheduled`, `pending_moderation`, or `rejected` items).
 * - Parent-inherited media access: media attached to a post, blog, or bulletin inherits the
 *   parent's live visibility, moderation status, block relationship, and minor protection.
 */
export class ContentVisibilityPolicyService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly profileVisibility: ProfileVisibilityPolicyService,
  ) {}

  async isBlockedBetween(userA: string, userB: string): Promise<boolean> {
    return this.profileVisibility.isBlockedBetween(userA, userB);
  }

  async areFriends(userA: string, userB: string): Promise<boolean> {
    return this.profileVisibility.areFriends(userA, userB);
  }

  async getFriendIds(userId: string): Promise<string[]> {
    const res = await this.dbHandle.pool.query<{ friend_id: string }>(
      `SELECT CASE WHEN user_low_id = $1::uuid THEN user_high_id ELSE user_low_id END AS friend_id
       FROM app.friendships
       WHERE user_low_id = $1::uuid OR user_high_id = $1::uuid`,
      [userId],
    );
    return res.rows.map((r) => r.friend_id);
  }

  async getBlockedUserIds(userId: string): Promise<string[]> {
    const res = await this.dbHandle.pool.query<{ other_id: string }>(
      `SELECT CASE WHEN blocker_user_id = $1::uuid THEN blocked_user_id ELSE blocker_user_id END AS other_id
       FROM app.user_blocks
       WHERE blocker_user_id = $1::uuid OR blocked_user_id = $1::uuid`,
      [userId],
    );
    return res.rows.map((r) => r.other_id);
  }

  async canViewContent(params: {
    authorUserId: string;
    viewerUserId: string | null;
    visibility: SocialContentVisibility;
    status: string;
    now?: Date;
    viewerIsStaff?: boolean;
  }): Promise<ContentAccessDecision> {
    const now = params.now ?? new Date();
    const isAuthor = Boolean(params.viewerUserId && params.viewerUserId === params.authorUserId);

    // Author self-view of own non-deleted content (including drafts, scheduled, pending_moderation, rejected)
    if (isAuthor) {
      if (params.status === "deleted") {
        return {
          allowed: false,
          effectiveVisibility: params.visibility,
          reason: "deleted",
          isAuthor: true,
          isFriend: false,
          authorIsMinor: false,
        };
      }
      return {
        allowed: true,
        effectiveVisibility: params.visibility,
        reason: "author_self",
        isAuthor: true,
        isFriend: false,
        authorIsMinor: false,
      };
    }

    // Non-author viewers may ONLY see `published` content (unless explicit staff inspection)
    if (params.status !== "published") {
      if (params.viewerIsStaff) {
        return {
          allowed: true,
          effectiveVisibility: params.visibility,
          reason: "staff_inspection",
          isAuthor: false,
          isFriend: false,
          authorIsMinor: false,
        };
      }
      return {
        allowed: false,
        effectiveVisibility: params.visibility,
        reason: "not_published",
        isAuthor: false,
        isFriend: false,
        authorIsMinor: false,
      };
    }

    // Check author account status
    const [authorRow] = await this.dbHandle.db
      .select({ accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, params.authorUserId))
      .limit(1);

    if (
      !authorRow ||
      (authorRow.accountStatus !== "active" && authorRow.accountStatus !== "restricted")
    ) {
      return {
        allowed: false,
        effectiveVisibility: params.visibility,
        reason: "author_inactive",
        isAuthor: false,
        isFriend: false,
        authorIsMinor: false,
      };
    }

    // Symmetric block check
    if (params.viewerUserId) {
      const blocked = await this.profileVisibility.isBlockedBetween(
        params.viewerUserId,
        params.authorUserId,
      );
      if (blocked) {
        return {
          allowed: false,
          effectiveVisibility: params.visibility,
          reason: "blocked",
          isAuthor: false,
          isFriend: false,
          authorIsMinor: false,
        };
      }
    }

    // Author age/privacy evaluation for MINOR-CONTENT-VISIBILITY
    const authorPrivacy = await this.profileVisibility.getEffectivePrivacy(
      params.authorUserId,
      now,
    );
    const authorIsMinor = authorPrivacy.ageEvaluated?.ageBand === "minor_16_17";

    // Minors' public UGC is capped to `friends_only` for unauthenticated viewers and non-friend adults
    let effectiveVisibility: SocialContentVisibility = params.visibility;
    if (authorIsMinor && params.visibility === "public") {
      if (!params.viewerUserId) {
        effectiveVisibility = "friends_only";
      } else {
        const viewerPrivacy = await this.profileVisibility.getEffectivePrivacy(
          params.viewerUserId,
          now,
        );
        const viewerIsMinor = viewerPrivacy.ageEvaluated?.ageBand === "minor_16_17";
        if (!viewerIsMinor) {
          effectiveVisibility = "friends_only";
        }
      }
    }

    if (effectiveVisibility === "private") {
      return {
        allowed: false,
        effectiveVisibility,
        reason: "private_owner_only",
        isAuthor: false,
        isFriend: false,
        authorIsMinor,
      };
    }

    const isFriend = params.viewerUserId
      ? await this.profileVisibility.areFriends(params.viewerUserId, params.authorUserId)
      : false;

    if (effectiveVisibility === "friends_only") {
      return {
        allowed: isFriend,
        effectiveVisibility,
        reason: isFriend ? "friends_allowed" : "friends_only",
        isAuthor: false,
        isFriend,
        authorIsMinor,
      };
    }

    return {
      allowed: true,
      effectiveVisibility: "public",
      reason: "public_allowed",
      isAuthor: false,
      isFriend,
      authorIsMinor,
    };
  }

  /**
   * Authoritative Phase 6 parent-inherited MediaAccessPolicyEvaluator wired into
   * `MediaQuarantineService.setAccessPolicyEvaluator(...)`.
   * Checks profile avatar/banner AND parent post/blog/bulletin visibility, status, blocks, and minor caps!
   */
  createUnifiedMediaAccessEvaluator() {
    const profileEvaluator = this.profileVisibility.createMediaAccessEvaluator();

    return async (params: {
      mediaId: string;
      ownerUserId: string;
      viewerUserId: string | null;
      visibilityScope: MediaVisibilityScope;
      now: Date;
    }): Promise<{ allowed: boolean; reason?: string }> => {
      if (params.viewerUserId === params.ownerUserId) {
        return { allowed: true };
      }

      if (params.viewerUserId) {
        const blocked = await this.profileVisibility.isBlockedBetween(
          params.viewerUserId,
          params.ownerUserId,
        );
        if (blocked) {
          return { allowed: false, reason: "blocked" };
        }
      }

      if (params.visibilityScope === "staff_quarantine") {
        return { allowed: false, reason: "quarantine_restricted" };
      }

      // 1. Check if attached to a Post
      const [postLink] = await this.dbHandle.db
        .select({
          authorUserId: posts.authorUserId,
          visibility: posts.visibility,
          status: posts.status,
        })
        .from(postMedia)
        .innerJoin(posts, eq(posts.id, postMedia.postId))
        .where(eq(postMedia.mediaObjectId, params.mediaId))
        .limit(1);

      if (postLink) {
        const decision = await this.canViewContent({
          authorUserId: postLink.authorUserId,
          viewerUserId: params.viewerUserId,
          visibility: postLink.visibility as SocialContentVisibility,
          status: postLink.status,
          now: params.now,
        });
        return { allowed: decision.allowed, reason: decision.reason };
      }

      // 2. Check if attached to a Blog (inline media OR cover media)
      const [blogLink] = await this.dbHandle.db
        .select({
          authorUserId: blogs.authorUserId,
          visibility: blogs.visibility,
          status: blogs.status,
        })
        .from(blogMedia)
        .innerJoin(blogs, eq(blogs.id, blogMedia.blogId))
        .where(eq(blogMedia.mediaObjectId, params.mediaId))
        .limit(1);

      if (blogLink) {
        const decision = await this.canViewContent({
          authorUserId: blogLink.authorUserId,
          viewerUserId: params.viewerUserId,
          visibility: blogLink.visibility as SocialContentVisibility,
          status: blogLink.status,
          now: params.now,
        });
        return { allowed: decision.allowed, reason: decision.reason };
      }

      const [blogCover] = await this.dbHandle.db
        .select({
          authorUserId: blogs.authorUserId,
          visibility: blogs.visibility,
          status: blogs.status,
        })
        .from(blogs)
        .where(eq(blogs.coverMediaId, params.mediaId))
        .limit(1);

      if (blogCover) {
        const decision = await this.canViewContent({
          authorUserId: blogCover.authorUserId,
          viewerUserId: params.viewerUserId,
          visibility: blogCover.visibility as SocialContentVisibility,
          status: blogCover.status,
          now: params.now,
        });
        return { allowed: decision.allowed, reason: decision.reason };
      }

      // 3. Check if attached to a Bulletin
      const [bulletinLink] = await this.dbHandle.db
        .select({
          authorUserId: bulletins.authorUserId,
          visibility: bulletins.visibility,
          status: bulletins.status,
        })
        .from(bulletinMedia)
        .innerJoin(bulletins, eq(bulletins.id, bulletinMedia.bulletinId))
        .where(eq(bulletinMedia.mediaObjectId, params.mediaId))
        .limit(1);

      if (bulletinLink) {
        const decision = await this.canViewContent({
          authorUserId: bulletinLink.authorUserId,
          viewerUserId: params.viewerUserId,
          visibility: bulletinLink.visibility as SocialContentVisibility,
          status: bulletinLink.status,
          now: params.now,
        });
        return { allowed: decision.allowed, reason: decision.reason };
      }

      // 4. Check if attached to profile avatar/banner or fall back to Phase 3 evaluator
      const [attachedProfile] = await this.dbHandle.db
        .select({ userId: profiles.userId })
        .from(profiles)
        .where(
          and(
            eq(profiles.userId, params.ownerUserId),
            or(
              eq(profiles.avatarMediaId, params.mediaId),
              eq(profiles.bannerMediaId, params.mediaId),
              eq(profiles.pendingAvatarMediaId, params.mediaId),
              eq(profiles.pendingBannerMediaId, params.mediaId),
            ),
          ),
        )
        .limit(1);

      if (attachedProfile) {
        return profileEvaluator(params);
      }

      return profileEvaluator(params);
    };
  }
}
