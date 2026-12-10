import {
  blogMedia,
  blogs,
  bulletinMedia,
  bulletins,
  communities,
  communityMembers,
  conversationParticipants,
  conversations,
  forumReplies,
  forumReplyMedia,
  forumSignatureMedia,
  forumSignatures,
  forumTopicMedia,
  forumTopics,
  forums,
  messageAttachments,
  messages,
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

  private async isAccountActive(userId: string): Promise<boolean> {
    const [u] = await this.dbHandle.db
      .select({ accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return u?.accountStatus === "active";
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

    // Check author account status FIRST (M-3: suspended/terminated/deleted accounts cannot bypass via isAuthor)
    const [authorRow] = await this.dbHandle.db
      .select({ accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, params.authorUserId))
      .limit(1);

    const authorIsActiveOrRestricted = Boolean(
      authorRow &&
      (authorRow.accountStatus === "active" || authorRow.accountStatus === "restricted"),
    );

    // Author self-view of own non-deleted content (active/restricted accounts only)
    if (isAuthor) {
      if (!authorIsActiveOrRestricted) {
        return {
          allowed: false,
          effectiveVisibility: params.visibility,
          reason: "author_inactive",
          isAuthor: true,
          isFriend: false,
          authorIsMinor: false,
        };
      }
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

    if (!authorIsActiveOrRestricted) {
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

    // Author age/privacy evaluation for MINOR-CONTENT-VISIBILITY (C-7: fail-closed for minor_16_17, unknown, under_16, or missing age state)
    const authorPrivacy = await this.profileVisibility.getEffectivePrivacy(
      params.authorUserId,
      now,
    );
    const authorIsMinor = authorPrivacy.ageEvaluated?.ageBand !== "adult";

    // Minors & unknown-age accounts' public UGC is capped to `friends_only` for unauthenticated viewers and non-friend adults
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

      // H-1: Collect ALL parent attachments across posts, blogs (inline + cover), and bulletins.
      // Fail closed if ANY parent is quarantined/removed for safety, or if no active parent permits the viewer.
      const postLinks = await this.dbHandle.db
        .select({
          authorUserId: posts.authorUserId,
          visibility: posts.visibility,
          status: posts.status,
        })
        .from(postMedia)
        .innerJoin(posts, eq(posts.id, postMedia.postId))
        .where(eq(postMedia.mediaObjectId, params.mediaId));

      const blogLinks = await this.dbHandle.db
        .select({
          authorUserId: blogs.authorUserId,
          visibility: blogs.visibility,
          status: blogs.status,
        })
        .from(blogMedia)
        .innerJoin(blogs, eq(blogs.id, blogMedia.blogId))
        .where(eq(blogMedia.mediaObjectId, params.mediaId));

      const blogCovers = await this.dbHandle.db
        .select({
          authorUserId: blogs.authorUserId,
          visibility: blogs.visibility,
          status: blogs.status,
        })
        .from(blogs)
        .where(eq(blogs.coverMediaId, params.mediaId));

      const bulletinLinks = await this.dbHandle.db
        .select({
          authorUserId: bulletins.authorUserId,
          visibility: bulletins.visibility,
          status: bulletins.status,
          expiresAt: bulletins.expiresAt,
        })
        .from(bulletinMedia)
        .innerJoin(bulletins, eq(bulletins.id, bulletinMedia.bulletinId))
        .where(eq(bulletinMedia.mediaObjectId, params.mediaId));

      const allSocialParents: Array<{
        authorUserId: string;
        visibility: SocialContentVisibility;
        status: string;
      }> = [
        ...postLinks.map((p) => ({
          authorUserId: p.authorUserId,
          visibility: p.visibility as SocialContentVisibility,
          status: p.status,
        })),
        ...blogLinks.map((b) => ({
          authorUserId: b.authorUserId,
          visibility: b.visibility as SocialContentVisibility,
          status: b.status,
        })),
        ...blogCovers.map((b) => ({
          authorUserId: b.authorUserId,
          visibility: b.visibility as SocialContentVisibility,
          status: b.status,
        })),
        ...bulletinLinks.map((b) => ({
          authorUserId: b.authorUserId,
          visibility: b.visibility as SocialContentVisibility,
          status:
            b.expiresAt && b.expiresAt.getTime() <= params.now.getTime() ? "expired" : b.status,
        })),
      ];

      if (allSocialParents.length > 0) {
        if (allSocialParents.some((p) => p.status === "quarantined" || p.status === "removed")) {
          return { allowed: false, reason: "parent_quarantined_or_removed" };
        }
        for (const parent of allSocialParents) {
          const decision = await this.canViewContent({
            authorUserId: parent.authorUserId,
            viewerUserId: params.viewerUserId,
            visibility: parent.visibility,
            status: parent.status,
            now: params.now,
          });
          if (decision.allowed) {
            return { allowed: true };
          }
        }
        return { allowed: false, reason: "parent_visibility_denied" };
      }

      // 3b. Check Phase 7 forum topic, reply, and signature attachments
      const forumTopicLinks = await this.dbHandle.db
        .select({
          authorUserId: forumTopics.authorUserId,
          status: forumTopics.status,
          forumVisibility: forums.visibility,
        })
        .from(forumTopicMedia)
        .innerJoin(forumTopics, eq(forumTopics.id, forumTopicMedia.topicId))
        .innerJoin(forums, eq(forums.id, forumTopics.forumId))
        .where(eq(forumTopicMedia.mediaObjectId, params.mediaId));

      const forumReplyLinks = await this.dbHandle.db
        .select({
          authorUserId: forumReplies.authorUserId,
          status: forumReplies.status,
          topicStatus: forumTopics.status,
          forumVisibility: forums.visibility,
        })
        .from(forumReplyMedia)
        .innerJoin(forumReplies, eq(forumReplies.id, forumReplyMedia.replyId))
        .innerJoin(forumTopics, eq(forumTopics.id, forumReplies.topicId))
        .innerJoin(forums, eq(forums.id, forumTopics.forumId))
        .where(eq(forumReplyMedia.mediaObjectId, params.mediaId));

      const forumSigLinks = await this.dbHandle.db
        .select({
          userId: forumSignatures.userId,
          status: forumSignatures.status,
        })
        .from(forumSignatureMedia)
        .innerJoin(forumSignatures, eq(forumSignatures.userId, forumSignatureMedia.userId))
        .where(eq(forumSignatureMedia.mediaObjectId, params.mediaId));

      if (forumTopicLinks.length > 0 || forumReplyLinks.length > 0 || forumSigLinks.length > 0) {
        if (
          forumTopicLinks.some((t) => t.status === "quarantined" || t.status === "removed") ||
          forumReplyLinks.some(
            (r) =>
              r.status === "quarantined" ||
              r.status === "removed" ||
              r.topicStatus === "quarantined" ||
              r.topicStatus === "removed",
          ) ||
          forumSigLinks.some((s) => s.status === "quarantined" || s.status === "removed")
        ) {
          return { allowed: false, reason: "parent_quarantined_or_removed" };
        }
        for (const t of forumTopicLinks) {
          const dec = await this.canViewForumTopic({
            forumVisibility: t.forumVisibility as "public" | "members_only" | "staff_only",
            authorUserId: t.authorUserId,
            viewerUserId: params.viewerUserId,
            viewerIsStaff: false,
            status: t.status,
            now: params.now,
          });
          if (dec.allowed) return { allowed: true };
        }
        for (const r of forumReplyLinks) {
          if (r.topicStatus !== "published") continue;
          const dec = await this.canViewForumReply({
            forumVisibility: r.forumVisibility as "public" | "members_only" | "staff_only",
            authorUserId: r.authorUserId,
            viewerUserId: params.viewerUserId,
            viewerIsStaff: false,
            status: r.status,
            now: params.now,
          });
          if (dec.allowed) return { allowed: true };
        }
        for (const s of forumSigLinks) {
          const dec = await this.canViewForumSignature({
            authorUserId: s.userId,
            viewerUserId: params.viewerUserId,
            status: s.status,
            now: params.now,
          });
          if (dec.allowed) return { allowed: true };
        }
        return { allowed: false, reason: "parent_visibility_denied" };
      }

      // 4. Phase 8: Check if attached to a private/group message (`app.message_attachments`)
      const msgAttachmentLinks = await this.dbHandle.db
        .select({
          messageId: messages.id,
          conversationId: messages.conversationId,
          senderUserId: messages.senderUserId,
          messageStatus: messages.status,
          convStatus: conversations.status,
        })
        .from(messageAttachments)
        .innerJoin(messages, eq(messages.id, messageAttachments.messageId))
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(eq(messageAttachments.mediaObjectId, params.mediaId));

      if (msgAttachmentLinks.length > 0) {
        if (!params.viewerUserId) {
          return { allowed: false, reason: "message_attachment_auth_required" };
        }
        for (const link of msgAttachmentLinks) {
          if (
            link.convStatus === "removed" ||
            link.messageStatus === "removed" ||
            link.messageStatus === "quarantined"
          ) {
            continue;
          }
          if (link.messageStatus !== "approved" && link.senderUserId !== params.viewerUserId) {
            continue;
          }
          const [activePart] = await this.dbHandle.db
            .select({ userId: conversationParticipants.userId })
            .from(conversationParticipants)
            .where(
              and(
                eq(conversationParticipants.conversationId, link.conversationId),
                eq(conversationParticipants.userId, params.viewerUserId),
                eq(conversationParticipants.membershipStatus, "active"),
              ),
            )
            .limit(1);
          if (!activePart) continue;
          if (
            link.senderUserId !== params.viewerUserId &&
            (await this.profileVisibility.isBlockedBetween(params.viewerUserId, link.senderUserId))
          ) {
            continue;
          }
          return { allowed: true };
        }
        return { allowed: false, reason: "message_attachment_access_denied" };
      }

      // 5. Phase 8: Check if attached to a community avatar or banner
      const communityLinks = await this.dbHandle.db
        .select({
          id: communities.id,
          membershipModel: communities.membershipModel,
          status: communities.status,
        })
        .from(communities)
        .where(
          or(
            eq(communities.avatarMediaId, params.mediaId),
            eq(communities.bannerMediaId, params.mediaId),
          ),
        );

      if (communityLinks.length > 0) {
        for (const comm of communityLinks) {
          if (comm.status !== "active") continue;
          if (comm.membershipModel === "public" || comm.membershipModel === "approval_required") {
            return { allowed: true };
          }
          if (params.viewerUserId) {
            const [member] = await this.dbHandle.db
              .select({ userId: communityMembers.userId })
              .from(communityMembers)
              .where(
                and(
                  eq(communityMembers.communityId, comm.id),
                  eq(communityMembers.userId, params.viewerUserId),
                  eq(communityMembers.status, "active"),
                ),
              )
              .limit(1);
            if (member) return { allowed: true };
          }
        }
        return { allowed: false, reason: "community_media_access_denied" };
      }

      // 6. Check if attached to profile avatar/banner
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

      // 5. Detached / unattached social media (H-1): apply owner account standing + minor cap + visibility scope
      const detachedDecision = await this.canViewContent({
        authorUserId: params.ownerUserId,
        viewerUserId: params.viewerUserId,
        visibility:
          params.visibilityScope === "private"
            ? "private"
            : params.visibilityScope === "friends_only"
              ? "friends_only"
              : "public",
        status: "published",
        now: params.now,
      });
      if (!detachedDecision.allowed) {
        return { allowed: false, reason: detachedDecision.reason };
      }

      return profileEvaluator(params);
    };
  }

  canViewForum(params: {
    forumVisibility: "public" | "members_only" | "staff_only";
    viewerUserId: string | null;
    viewerIsStaff?: boolean;
  }): { allowed: boolean; reason?: string } {
    if (params.forumVisibility === "public") return { allowed: true };
    if (params.forumVisibility === "members_only") {
      return params.viewerUserId
        ? { allowed: true }
        : { allowed: false, reason: "members_only_forum" };
    }
    return params.viewerIsStaff
      ? { allowed: true }
      : { allowed: false, reason: "staff_only_forum" };
  }

  async canViewForumTopic(params: {
    forumVisibility: "public" | "members_only" | "staff_only";
    authorUserId: string;
    viewerUserId: string | null;
    viewerIsStaff?: boolean;
    status: string;
    now?: Date;
  }): Promise<{ allowed: boolean; reason?: string }> {
    const forumDec = this.canViewForum({
      forumVisibility: params.forumVisibility,
      viewerUserId: params.viewerUserId,
      viewerIsStaff: params.viewerIsStaff,
    });
    if (!forumDec.allowed) return forumDec;

    const authorActive = await this.isAccountActive(params.authorUserId);
    if (!authorActive) {
      return { allowed: false, reason: "author_account_inactive" };
    }

    const isAuthor = params.viewerUserId !== null && params.viewerUserId === params.authorUserId;
    if (params.status !== "published") {
      if (isAuthor && (params.status === "pending_moderation" || params.status === "rejected")) {
        return { allowed: true };
      }
      return { allowed: false, reason: "topic_not_published" };
    }

    if (params.viewerUserId && !isAuthor) {
      const blocked = await this.isBlockedBetween(params.viewerUserId, params.authorUserId);
      if (blocked) {
        return { allowed: false, reason: "blocked" };
      }
    }

    return { allowed: true };
  }

  async canViewForumReply(params: {
    forumVisibility: "public" | "members_only" | "staff_only";
    authorUserId: string;
    viewerUserId: string | null;
    viewerIsStaff?: boolean;
    status: string;
    now?: Date;
  }): Promise<{ allowed: boolean; reason?: string }> {
    return this.canViewForumTopic(params);
  }

  async canViewForumSignature(params: {
    authorUserId: string;
    viewerUserId: string | null;
    status: string;
    now?: Date;
  }): Promise<{ allowed: boolean; reason?: string }> {
    if (params.status !== "published") {
      return { allowed: false, reason: "signature_not_published" };
    }
    const authorActive = await this.isAccountActive(params.authorUserId);
    if (!authorActive) {
      return { allowed: false, reason: "author_account_inactive" };
    }
    if (params.viewerUserId && params.viewerUserId !== params.authorUserId) {
      const blocked = await this.isBlockedBetween(params.viewerUserId, params.authorUserId);
      if (blocked) {
        return { allowed: false, reason: "blocked" };
      }
    }
    return { allowed: true };
  }
}
