import { HttpStatus } from "@nestjs/common";
import {
  favorites,
  featuredFriends,
  friendRequests,
  friendships,
  profiles,
  userBlocks,
  users,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  inArray,
  or,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { canonicalPair, ProfileVisibilityPolicyService } from "./profile-visibility.service.js";

export const MAX_TOP_FRIENDS = 8;

export class SocialGraphService {
  private userBlockedHook:
    ((event: { blockerUserId: string; blockedUserId: string }) => Promise<void> | void) | null =
    null;

  setUserBlockedHook(
    hook: (event: { blockerUserId: string; blockedUserId: string }) => Promise<void> | void,
  ): void {
    this.userBlockedHook = hook;
  }
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly visibilityPolicy: ProfileVisibilityPolicyService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  private avatarUrl(mediaId: string | null): string | null {
    return mediaId ? `/v1/media/${mediaId}/access?variant=thumbnail` : null;
  }

  /**
   * List authenticated user's friends, incoming requests, outgoing requests, and Top Friends.
   */
  async getMyFriendsOverview(actorSession: ValidatedSessionContext) {
    const userId = actorSession.userId;

    const [friendshipRows, incomingRows, outgoingRows, topRows] = await Promise.all([
      this.dbHandle.db.execute(sql`
        SELECT
          u.id,
          u.username,
          u.display_name,
          p.avatar_media_id,
          p.headline,
          f.created_at AS friends_since
        FROM app.friendships f
        INNER JOIN app.users u
          ON u.id = CASE WHEN f.user_low_id = ${userId}::uuid THEN f.user_high_id ELSE f.user_low_id END
        LEFT JOIN app.profiles p ON p.user_id = u.id
        WHERE (f.user_low_id = ${userId}::uuid OR f.user_high_id = ${userId}::uuid)
          AND u.account_status IN ('active', 'restricted')
        ORDER BY f.created_at DESC
      `),
      this.dbHandle.db
        .select({
          requestId: friendRequests.id,
          createdAt: friendRequests.createdAt,
          userId: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarMediaId: profiles.avatarMediaId,
        })
        .from(friendRequests)
        .innerJoin(users, eq(users.id, friendRequests.requesterUserId))
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .where(
          and(
            eq(friendRequests.recipientUserId, userId),
            eq(friendRequests.status, "pending"),
            inArray(users.accountStatus, ["active", "restricted"]),
          ),
        )
        .orderBy(desc(friendRequests.createdAt)),
      this.dbHandle.db
        .select({
          requestId: friendRequests.id,
          createdAt: friendRequests.createdAt,
          userId: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarMediaId: profiles.avatarMediaId,
        })
        .from(friendRequests)
        .innerJoin(users, eq(users.id, friendRequests.recipientUserId))
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .where(
          and(
            eq(friendRequests.requesterUserId, userId),
            eq(friendRequests.status, "pending"),
            inArray(users.accountStatus, ["active", "restricted"]),
          ),
        )
        .orderBy(desc(friendRequests.createdAt)),
      this.dbHandle.db
        .select({
          position: featuredFriends.position,
          userId: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarMediaId: profiles.avatarMediaId,
        })
        .from(featuredFriends)
        .innerJoin(users, eq(users.id, featuredFriends.friendUserId))
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .where(
          and(
            eq(featuredFriends.userId, userId),
            inArray(users.accountStatus, ["active", "restricted"]),
          ),
        )
        .orderBy(featuredFriends.position),
    ]);

    return {
      friends: (
        friendshipRows.rows as Array<{
          id: string;
          username: string;
          display_name: string;
          avatar_media_id: string | null;
          headline: string | null;
          friends_since: Date;
        }>
      ).map((r) => ({
        userId: r.id,
        username: r.username,
        displayName: r.display_name,
        avatarMediaId: r.avatar_media_id,
        avatarUrl: this.avatarUrl(r.avatar_media_id),
        headline: r.headline,
        friendsSince: new Date(r.friends_since).toISOString(),
      })),
      incomingRequests: incomingRows.map((r) => ({
        requestId: r.requestId,
        userId: r.userId,
        username: r.username,
        displayName: r.displayName,
        avatarMediaId: r.avatarMediaId ?? null,
        avatarUrl: this.avatarUrl(r.avatarMediaId ?? null),
        createdAt: r.createdAt.toISOString(),
      })),
      outgoingRequests: outgoingRows.map((r) => ({
        requestId: r.requestId,
        userId: r.userId,
        username: r.username,
        displayName: r.displayName,
        avatarMediaId: r.avatarMediaId ?? null,
        avatarUrl: this.avatarUrl(r.avatarMediaId ?? null),
        createdAt: r.createdAt.toISOString(),
      })),
      topFriends: topRows.map((r) => ({
        position: r.position,
        userId: r.userId,
        username: r.username,
        displayName: r.displayName,
        avatarMediaId: r.avatarMediaId ?? null,
        avatarUrl: this.avatarUrl(r.avatarMediaId ?? null),
      })),
    };
  }

  /**
   * Public/member visibility-gated friends list (`GET /v1/users/:username/friends`).
   */
  async getUserFriends(
    rawUsername: string,
    viewerSession: ValidatedSessionContext | null,
    pagination: { page: number; limit: number },
    now: Date = new Date(),
  ) {
    const normalized = rawUsername.trim().toLowerCase();
    const [target] = await this.dbHandle.db
      .select({ id: users.id, username: users.username, displayName: users.displayName })
      .from(users)
      .where(eq(users.usernameNormalized, normalized))
      .limit(1);

    if (!target) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const viewerId = viewerSession?.userId ?? null;
    const access = await this.visibilityPolicy.canViewFriendsList(target.id, viewerId, now);
    if (!access.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const limit = Math.min(Math.max(pagination.limit, 1), 25);
    const page = Math.max(pagination.page, 1);
    const offset = (page - 1) * limit;

    const rowsRes = await this.dbHandle.db.execute(sql`
      SELECT
        u.id,
        u.username,
        u.display_name,
        p.avatar_media_id,
        p.headline,
        f.created_at AS friends_since
      FROM app.friendships f
      INNER JOIN app.users u
        ON u.id = CASE WHEN f.user_low_id = ${target.id}::uuid THEN f.user_high_id ELSE f.user_low_id END
      LEFT JOIN app.profiles p ON p.user_id = u.id
      WHERE (f.user_low_id = ${target.id}::uuid OR f.user_high_id = ${target.id}::uuid)
        AND u.account_status IN ('active', 'restricted')
        ${
          viewerId
            ? sql`AND NOT EXISTS (
                SELECT 1 FROM app.user_blocks b
                WHERE (b.blocker_user_id = ${viewerId}::uuid AND b.blocked_user_id = u.id)
                   OR (b.blocker_user_id = u.id AND b.blocked_user_id = ${viewerId}::uuid)
              )`
            : sql``
        }
      ORDER BY f.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);

    const countRes = await this.dbHandle.db.execute(sql`
      SELECT count(*)::int AS total
      FROM app.friendships f
      INNER JOIN app.users u
        ON u.id = CASE WHEN f.user_low_id = ${target.id}::uuid THEN f.user_high_id ELSE f.user_low_id END
      WHERE (f.user_low_id = ${target.id}::uuid OR f.user_high_id = ${target.id}::uuid)
        AND u.account_status IN ('active', 'restricted')
        ${
          viewerId
            ? sql`AND NOT EXISTS (
                SELECT 1 FROM app.user_blocks b
                WHERE (b.blocker_user_id = ${viewerId}::uuid AND b.blocked_user_id = u.id)
                   OR (b.blocker_user_id = u.id AND b.blocked_user_id = ${viewerId}::uuid)
              )`
            : sql``
        }
    `);

    const total = Number((countRes.rows[0] as { total?: number } | undefined)?.total ?? 0);
    const mutualFriendsCount =
      viewerId && viewerId !== target.id
        ? await this.visibilityPolicy.countMutualFriends(viewerId, target.id)
        : null;

    return {
      user: {
        username: target.username,
        displayName: target.displayName,
      },
      mutualFriendsCount,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      items: (
        rowsRes.rows as Array<{
          id: string;
          username: string;
          display_name: string;
          avatar_media_id: string | null;
          headline: string | null;
          friends_since: Date;
        }>
      ).map((r) => ({
        userId: r.id,
        username: r.username,
        displayName: r.display_name,
        avatarMediaId: r.avatar_media_id,
        avatarUrl: this.avatarUrl(r.avatar_media_id),
        headline: r.headline,
        friendsSince: new Date(r.friends_since).toISOString(),
      })),
    };
  }

  async sendFriendRequest(
    actorSession: ValidatedSessionContext,
    targetUserId: string,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      actorSession.userId,
      "posts_and_comments",
      now,
    );

    const guard = await this.visibilityPolicy.canSendFriendRequest(
      actorSession.userId,
      targetUserId,
      now,
    );
    if (!guard.allowed) {
      throw new AuthApiError({
        statusCode:
          guard.code === "PROFILE_NOT_FOUND"
            ? HttpStatus.NOT_FOUND
            : guard.code === "FRIEND_REQUEST_SELF_DENIED"
              ? HttpStatus.BAD_REQUEST
              : HttpStatus.FORBIDDEN,
        code: guard.code ?? "FRIEND_REQUEST_NOT_ALLOWED",
        message: guard.message ?? "Cannot send friend request.",
      });
    }

    const [low, high] = canonicalPair(actorSession.userId, targetUserId);

    return withTransaction(this.dbHandle.db, async (tx) => {
      // Advisory-lock canonical pair inside transaction to serialize reverse requests & concurrent privacy/block updates (P3-REV-04)
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`friend:${low}:${high}`}))`);

      // Re-verify privacy/block/minor policy INSIDE the advisory lock to prevent TOCTOU races
      const inLockGuard = await this.visibilityPolicy.canSendFriendRequest(
        actorSession.userId,
        targetUserId,
        now,
      );
      if (!inLockGuard.allowed) {
        throw new AuthApiError({
          statusCode:
            inLockGuard.code === "PROFILE_NOT_FOUND"
              ? HttpStatus.NOT_FOUND
              : inLockGuard.code === "FRIEND_REQUEST_SELF_DENIED"
                ? HttpStatus.BAD_REQUEST
                : HttpStatus.FORBIDDEN,
          code: inLockGuard.code ?? "FRIEND_REQUEST_NOT_ALLOWED",
          message: inLockGuard.message ?? "Cannot send friend request.",
        });
      }

      const [existingFriend] = await tx
        .select({ id: friendships.id })
        .from(friendships)
        .where(and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)))
        .limit(1);
      if (existingFriend) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "ALREADY_FRIENDS",
          message: "You are already friends with this member.",
        });
      }

      const [existingPending] = await tx
        .select()
        .from(friendRequests)
        .where(
          and(
            eq(friendRequests.status, "pending"),
            or(
              and(
                eq(friendRequests.requesterUserId, actorSession.userId),
                eq(friendRequests.recipientUserId, targetUserId),
              ),
              and(
                eq(friendRequests.requesterUserId, targetUserId),
                eq(friendRequests.recipientUserId, actorSession.userId),
              ),
            ),
          ),
        )
        .limit(1);

      if (existingPending) {
        if (existingPending.requesterUserId === actorSession.userId) {
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "FRIEND_REQUEST_ALREADY_PENDING",
            message: "A friend request is already pending.",
          });
        }
        // Reverse request exists from target -> requester: tell user clearly rather than silently mutating
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "FRIEND_REQUEST_INCOMING_EXISTS",
          message:
            "This member has already sent you a friend request — accept it in your Requests list.",
        });
      }

      const [created] = await tx
        .insert(friendRequests)
        .values({
          requesterUserId: actorSession.userId,
          recipientUserId: targetUserId,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return {
        requestId: created!.id,
        status: created!.status,
        recipientUserId: created!.recipientUserId,
        createdAt: created!.createdAt.toISOString(),
      };
    });
  }

  async respondToFriendRequest(
    actorSession: ValidatedSessionContext,
    requestId: string,
    action: "accept" | "reject" | "cancel",
    now: Date = new Date(),
  ) {
    return withTransaction(this.dbHandle.db, async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id, requester_user_id, recipient_user_id, status
        FROM app.friend_requests
        WHERE id = ${requestId}::uuid
        FOR UPDATE
      `);
      const req = lockedRes.rows[0] as
        | {
            id: string;
            requester_user_id: string;
            recipient_user_id: string;
            status: string;
          }
        | undefined;

      if (!req || req.status !== "pending") {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "FRIEND_REQUEST_NOT_FOUND",
          message: "Pending friend request not found.",
        });
      }

      if (action === "cancel") {
        if (req.requester_user_id !== actorSession.userId) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "FRIEND_REQUEST_FORBIDDEN",
            message: "Only the sender can cancel this friend request.",
          });
        }
        await tx
          .update(friendRequests)
          .set({ status: "cancelled", respondedAt: now, updatedAt: now })
          .where(eq(friendRequests.id, req.id));
        return { requestId: req.id, status: "cancelled" as const };
      }

      if (req.recipient_user_id !== actorSession.userId) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "FRIEND_REQUEST_FORBIDDEN",
          message: "Only the recipient can respond to this friend request.",
        });
      }

      if (action === "reject") {
        await tx
          .update(friendRequests)
          .set({ status: "rejected", respondedAt: now, updatedAt: now })
          .where(eq(friendRequests.id, req.id));
        return { requestId: req.id, status: "rejected" as const };
      }

      // Accept: serialize pair & re-verify neither party is blocked or suspended/terminated (P3-REV-04)
      const [low, high] = canonicalPair(req.requester_user_id, req.recipient_user_id);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`friend:${low}:${high}`}))`);

      if (
        await this.visibilityPolicy.isBlockedBetween(req.requester_user_id, req.recipient_user_id)
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "FRIEND_REQUEST_NOT_ALLOWED",
          message: "Cannot accept this friend request.",
        });
      }

      const activeUsers = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            inArray(users.id, [req.requester_user_id, req.recipient_user_id]),
            inArray(users.accountStatus, ["active", "restricted"]),
          ),
        );
      if (activeUsers.length < 2) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "PROFILE_NOT_FOUND",
          message: "Member account is no longer available.",
        });
      }

      await tx
        .update(friendRequests)
        .set({ status: "accepted", respondedAt: now, updatedAt: now })
        .where(eq(friendRequests.id, req.id));

      await tx
        .insert(friendships)
        .values({ userLowId: low, userHighId: high, createdAt: now })
        .onConflictDoNothing();

      await Promise.all([
        enqueueProgressionEventSafe(tx, {
          userId: low,
          actorUserId: high,
          eventType: "friendship_accepted",
          sourceEntityType: "friendship",
          sourceEntityId: `${low}:${high}`,
          idempotencyKey: `friendship:${low}:${high}`,
          occurredAt: now,
        }),
        enqueueProgressionEventSafe(tx, {
          userId: high,
          actorUserId: low,
          eventType: "friendship_accepted",
          sourceEntityType: "friendship",
          sourceEntityId: `${low}:${high}`,
          idempotencyKey: `friendship:${high}:${low}`,
          occurredAt: now,
        }),
      ]);

      return { requestId: req.id, status: "accepted" as const };
    });
  }

  async removeFriend(
    actorSession: ValidatedSessionContext,
    friendUserId: string,
    now: Date = new Date(),
  ) {
    const [low, high] = canonicalPair(actorSession.userId, friendUserId);
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .delete(friendships)
        .where(and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)));

      // Clean up featured friends (Top Friends) on both sides
      await tx
        .delete(featuredFriends)
        .where(
          or(
            and(
              eq(featuredFriends.userId, actorSession.userId),
              eq(featuredFriends.friendUserId, friendUserId),
            ),
            and(
              eq(featuredFriends.userId, friendUserId),
              eq(featuredFriends.friendUserId, actorSession.userId),
            ),
          ),
        );
    });
    return { removed: true, friendUserId, removedAt: now.toISOString() };
  }

  /**
   * Replace ordered Top Friends (`PUT /v1/me/top-friends`, max 8 active non-blocked friends).
   */
  async setTopFriends(
    actorSession: ValidatedSessionContext,
    friendUserIds: string[],
    now: Date = new Date(),
  ) {
    if (friendUserIds.length > MAX_TOP_FRIENDS) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "TOP_FRIENDS_LIMIT_EXCEEDED",
        message: `You can feature at most ${MAX_TOP_FRIENDS} Top Friends.`,
      });
    }

    const unique = [...new Set(friendUserIds)];
    if (unique.length !== friendUserIds.length) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "TOP_FRIENDS_DUPLICATE",
        message: "Duplicate friends cannot appear in Top Friends.",
      });
    }

    for (const fid of unique) {
      if (fid === actorSession.userId) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "TOP_FRIENDS_SELF_DENIED",
          message: "You cannot add yourself to Top Friends.",
        });
      }
      const isFriend = await this.visibilityPolicy.areFriends(actorSession.userId, fid);
      const isBlocked = await this.visibilityPolicy.isBlockedBetween(actorSession.userId, fid);
      if (!isFriend || isBlocked) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "TOP_FRIENDS_NOT_A_FRIEND",
          message: "Top Friends may only include your active, non-blocked friends.",
        });
      }
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.delete(featuredFriends).where(eq(featuredFriends.userId, actorSession.userId));
      if (unique.length > 0) {
        await tx.insert(featuredFriends).values(
          unique.map((friendUserId, idx) => ({
            userId: actorSession.userId,
            friendUserId,
            position: idx + 1,
            createdAt: now,
            updatedAt: now,
          })),
        );
      }
    });

    return {
      topFriends: unique.map((friendUserId, idx) => ({ position: idx + 1, friendUserId })),
    };
  }

  // ---- Favorites ----

  async listFavorites(actorSession: ValidatedSessionContext) {
    const rows = await this.dbHandle.db
      .select({
        targetUserId: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarMediaId: profiles.avatarMediaId,
        headline: profiles.headline,
        savedAt: favorites.createdAt,
      })
      .from(favorites)
      .innerJoin(users, eq(users.id, favorites.targetUserId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(
        and(
          eq(favorites.userId, actorSession.userId),
          inArray(users.accountStatus, ["active", "restricted"]),
        ),
      )
      .orderBy(desc(favorites.createdAt));

    return {
      items: rows.map((r) => ({
        userId: r.targetUserId,
        username: r.username,
        displayName: r.displayName,
        avatarMediaId: r.avatarMediaId ?? null,
        avatarUrl: this.avatarUrl(r.avatarMediaId ?? null),
        headline: r.headline ?? null,
        savedAt: r.savedAt.toISOString(),
      })),
    };
  }

  async addFavorite(
    actorSession: ValidatedSessionContext,
    targetUserId: string,
    now: Date = new Date(),
  ) {
    if (actorSession.userId === targetUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "FAVORITE_SELF_DENIED",
        message: "You cannot add yourself to Favorites.",
      });
    }

    const access = await this.visibilityPolicy.canViewProfile(
      targetUserId,
      actorSession.userId,
      now,
    );
    if (!access.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    await this.dbHandle.db
      .insert(favorites)
      .values({ userId: actorSession.userId, targetUserId, createdAt: now })
      .onConflictDoNothing();

    return { favorited: true, targetUserId };
  }

  async removeFavorite(actorSession: ValidatedSessionContext, targetUserId: string) {
    await this.dbHandle.db
      .delete(favorites)
      .where(
        and(eq(favorites.userId, actorSession.userId), eq(favorites.targetUserId, targetUserId)),
      );
    return { favorited: false, targetUserId };
  }

  // ---- Blocking (Atomic Graph Severance) ----

  async listBlocks(actorSession: ValidatedSessionContext) {
    const rows = await this.dbHandle.db
      .select({
        blockedUserId: users.id,
        username: users.username,
        displayName: users.displayName,
        blockedAt: userBlocks.createdAt,
      })
      .from(userBlocks)
      .innerJoin(users, eq(users.id, userBlocks.blockedUserId))
      .where(eq(userBlocks.blockerUserId, actorSession.userId))
      .orderBy(desc(userBlocks.createdAt));

    return {
      items: rows.map((r) => ({
        userId: r.blockedUserId,
        username: r.username,
        displayName: r.displayName,
        blockedAt: r.blockedAt.toISOString(),
      })),
    };
  }

  /**
   * Atomically block a user and sever ALL social edges between the pair:
   * - `friendships` deleted
   * - pending `friend_requests` in both directions marked `cancelled`
   * - `featured_friends` (Top Friends) removed on both sides
   * - `favorites` removed on both sides
   */
  async blockUser(
    actorSession: ValidatedSessionContext,
    blockedUserId: string,
    reason?: string,
    now: Date = new Date(),
  ) {
    if (actorSession.userId === blockedUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "BLOCK_SELF_DENIED",
        message: "You cannot block yourself.",
      });
    }

    const [target] = await this.dbHandle.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, blockedUserId))
      .limit(1);
    if (!target) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Member not found.",
      });
    }

    const [low, high] = canonicalPair(actorSession.userId, blockedUserId);
    const trimmedReason = reason?.trim().slice(0, 240) || null;

    await withTransaction(this.dbHandle.db, async (tx) => {
      // H-7: Serialize against concurrent sendFriendRequest / respondToFriendRequest
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`friend:${low}:${high}`}))`);

      await tx
        .insert(userBlocks)
        .values({
          blockerUserId: actorSession.userId,
          blockedUserId,
          reasonNote: trimmedReason ?? "",
          createdAt: now,
        })
        .onConflictDoNothing();

      // Sever friendship
      await tx
        .delete(friendships)
        .where(and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)));

      // Cancel pending friend requests in both directions
      await tx
        .update(friendRequests)
        .set({ status: "cancelled", respondedAt: now, updatedAt: now })
        .where(
          and(
            eq(friendRequests.status, "pending"),
            or(
              and(
                eq(friendRequests.requesterUserId, actorSession.userId),
                eq(friendRequests.recipientUserId, blockedUserId),
              ),
              and(
                eq(friendRequests.requesterUserId, blockedUserId),
                eq(friendRequests.recipientUserId, actorSession.userId),
              ),
            ),
          ),
        );

      // Remove Top Friends entries on both sides
      await tx
        .delete(featuredFriends)
        .where(
          or(
            and(
              eq(featuredFriends.userId, actorSession.userId),
              eq(featuredFriends.friendUserId, blockedUserId),
            ),
            and(
              eq(featuredFriends.userId, blockedUserId),
              eq(featuredFriends.friendUserId, actorSession.userId),
            ),
          ),
        );

      // Phase 6: Sever blog subscriptions symmetrically in both directions, purge saved items & cross-user notifications (H-7)
      await tx.execute(sql`
        DELETE FROM app.blog_subscriptions
        WHERE (subscriber_user_id = ${actorSession.userId}::uuid AND author_user_id = ${blockedUserId}::uuid)
           OR (subscriber_user_id = ${blockedUserId}::uuid AND author_user_id = ${actorSession.userId}::uuid)
      `);
      await tx.execute(sql`
        DELETE FROM app.saved_posts sp
        USING app.posts p
        WHERE sp.post_id = p.id
          AND ((sp.user_id = ${actorSession.userId}::uuid AND p.author_user_id = ${blockedUserId}::uuid)
            OR (sp.user_id = ${blockedUserId}::uuid AND p.author_user_id = ${actorSession.userId}::uuid))
      `);
      await tx.execute(sql`
        WITH deleted_saves AS (
          DELETE FROM app.saved_blogs sb
          USING app.blogs b
          WHERE sb.blog_id = b.id
            AND ((sb.user_id = ${actorSession.userId}::uuid AND b.author_user_id = ${blockedUserId}::uuid)
              OR (sb.user_id = ${blockedUserId}::uuid AND b.author_user_id = ${actorSession.userId}::uuid))
          RETURNING sb.blog_id
        )
        UPDATE app.blogs b
        SET saves_count = GREATEST(0, b.saves_count - sub.cnt), updated_at = ${now}
        FROM (SELECT blog_id, count(*)::int AS cnt FROM deleted_saves GROUP BY blog_id) sub
        WHERE b.id = sub.blog_id
      `);
      await tx.execute(sql`
        DELETE FROM app.notifications
        WHERE (recipient_user_id = ${actorSession.userId}::uuid AND actor_user_id = ${blockedUserId}::uuid)
           OR (recipient_user_id = ${blockedUserId}::uuid AND actor_user_id = ${actorSession.userId}::uuid)
           OR (recipient_user_id = ${actorSession.userId}::uuid AND target_type = 'post' AND target_id IN (SELECT id FROM app.posts WHERE author_user_id = ${blockedUserId}::uuid))
           OR (recipient_user_id = ${blockedUserId}::uuid AND target_type = 'post' AND target_id IN (SELECT id FROM app.posts WHERE author_user_id = ${actorSession.userId}::uuid))
           OR (recipient_user_id = ${actorSession.userId}::uuid AND target_type = 'blog_entry' AND target_id IN (SELECT id FROM app.blogs WHERE author_user_id = ${blockedUserId}::uuid))
           OR (recipient_user_id = ${blockedUserId}::uuid AND target_type = 'blog_entry' AND target_id IN (SELECT id FROM app.blogs WHERE author_user_id = ${actorSession.userId}::uuid))
           OR (recipient_user_id = ${actorSession.userId}::uuid AND target_type = 'bulletin' AND target_id IN (SELECT id FROM app.bulletins WHERE author_user_id = ${blockedUserId}::uuid))
           OR (recipient_user_id = ${blockedUserId}::uuid AND target_type = 'bulletin' AND target_id IN (SELECT id FROM app.bulletins WHERE author_user_id = ${actorSession.userId}::uuid))
           OR (recipient_user_id = ${actorSession.userId}::uuid AND target_type = 'comment' AND target_id IN (SELECT id FROM app.content_comments WHERE author_user_id = ${blockedUserId}::uuid))
           OR (recipient_user_id = ${blockedUserId}::uuid AND target_type = 'comment' AND target_id IN (SELECT id FROM app.content_comments WHERE author_user_id = ${actorSession.userId}::uuid))
      `);

      // Remove Favorites on both sides
      await tx
        .delete(favorites)
        .where(
          or(
            and(
              eq(favorites.userId, actorSession.userId),
              eq(favorites.targetUserId, blockedUserId),
            ),
            and(
              eq(favorites.userId, blockedUserId),
              eq(favorites.targetUserId, actorSession.userId),
            ),
          ),
        );

      // P4-REC-01: Eagerly revoke active sandbox render bundles between blocker and blocked user
      await tx.execute(sql`
        UPDATE app.sandbox_render_bundles
        SET revoked_at = ${now}
        WHERE revoked_at IS NULL
          AND (
            (target_user_id = ${actorSession.userId}::uuid AND viewer_user_id = ${blockedUserId}::uuid)
            OR (target_user_id = ${blockedUserId}::uuid AND viewer_user_id = ${actorSession.userId}::uuid)
          )
      `);

      // Phase 8: Cancel pending group chat & community invitations symmetrically between blocked peers
      await tx.execute(sql`
        UPDATE app.group_chat_invitations
        SET status = 'revoked', responded_at = ${now}
        WHERE status = 'pending'
          AND (
            (inviter_user_id = ${actorSession.userId}::uuid AND invitee_user_id = ${blockedUserId}::uuid)
            OR (inviter_user_id = ${blockedUserId}::uuid AND invitee_user_id = ${actorSession.userId}::uuid)
          )
      `);
      await tx.execute(sql`
        UPDATE app.community_invitations
        SET status = 'revoked', responded_at = ${now}
        WHERE status = 'pending'
          AND (
            (inviter_user_id = ${actorSession.userId}::uuid AND invitee_user_id = ${blockedUserId}::uuid)
            OR (inviter_user_id = ${blockedUserId}::uuid AND invitee_user_id = ${actorSession.userId}::uuid)
          )
      `);

      await recordAuditLog(tx, {
        category: "social.user_blocked",
        actorUserId: actorSession.userId,
        targetUserId: blockedUserId,
        outcome: "success",
        sourceContext: "social_graph",
        meta: { severedSocialEdges: true },
      });
    });

    if (this.userBlockedHook) {
      await Promise.resolve(
        this.userBlockedHook({ blockerUserId: actorSession.userId, blockedUserId }),
      ).catch(() => {});
    }

    return { blocked: true, blockedUserId };
  }

  async unblockUser(
    actorSession: ValidatedSessionContext,
    blockedUserId: string,
    _now: Date = new Date(),
  ) {
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .delete(userBlocks)
        .where(
          and(
            eq(userBlocks.blockerUserId, actorSession.userId),
            eq(userBlocks.blockedUserId, blockedUserId),
          ),
        );
      await recordAuditLog(tx, {
        category: "social.user_unblocked",
        actorUserId: actorSession.userId,
        targetUserId: blockedUserId,
        outcome: "success",
        sourceContext: "social_graph",
        meta: {},
      });
    });

    return { blocked: false, blockedUserId };
  }
}
