import {
  accountEnforcements,
  computeEffectiveAgePermissions,
  friendships,
  privacySettings,
  profiles,
  userAgeState,
  userBlocks,
  users,
  type AgeAssuranceStatus,
  type AgeBand,
  type AgeEligibility,
  type AgeRestrictionsRecord,
  type EvaluatedAgeState,
  type FriendRequestPolicyLevel,
  type ProfileVisibilityLevel,
} from "@retro-social/db";
import { and, eq, or, sql, type DbHandle } from "@retro-social/db/client";
import type { MediaVisibilityScope } from "@retro-social/moderation";

export interface EffectiveUserPrivacy {
  profileVisibility: ProfileVisibilityLevel;
  discoverableInBrowse: boolean;
  discoverableInSearch: boolean;
  friendRequestPolicy: FriendRequestPolicyLevel;
  friendsListVisibility: ProfileVisibilityLevel;
  showOnlineStatus: boolean;
  showLastOnline: boolean;
  showViewCounter: boolean;
  showcaseEligible: boolean;
  searchEngineIndexingAllowed: boolean;
  socialHandlesPublic: boolean;
  allowUnsolicitedMessages: boolean;
  ageEvaluated: EvaluatedAgeState | null;
  ageEffective: AgeRestrictionsRecord;
  isMinorOrUnverified: boolean;
}

const FAIL_CLOSED_AGE_EFFECTIVE: AgeRestrictionsRecord = {
  allowPublicShowcase: false,
  allowSearchIndexing: false,
  allowUnsolicitedAdultMessages: false,
  allowPublicSocialHandles: false,
  allowAdultCapabilities: false,
};

export function canonicalPair(userA: string, userB: string): [string, string] {
  return userA < userB ? [userA, userB] : [userB, userA];
}

/**
 * Authoritative Phase 3 Profile Visibility, Privacy, Blocking, and Minor-Protection Policy Service.
 *
 * Used identically across:
 * - Public profile reads (`/v1/users/:username`)
 * - Friends list reads (`/v1/users/:username/friends`)
 * - Member browse & search (`/v1/browse/members`, `/v1/search/members`)
 * - Landing showcases (`/v1/landing/showcases`)
 * - Friend request authorization (`sendFriendRequest`)
 * - Phase 2 `MediaQuarantineService` (`setAccessPolicyEvaluator`) for avatar/banner/media reads!
 */
export class ProfileVisibilityPolicyService {
  constructor(private readonly dbHandle: DbHandle) {}

  async isBlockedBetween(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    const [row] = await this.dbHandle.db
      .select({ blockerUserId: userBlocks.blockerUserId })
      .from(userBlocks)
      .where(
        or(
          and(eq(userBlocks.blockerUserId, userA), eq(userBlocks.blockedUserId, userB)),
          and(eq(userBlocks.blockerUserId, userB), eq(userBlocks.blockedUserId, userA)),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async areFriends(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    const [low, high] = canonicalPair(userA, userB);
    const [row] = await this.dbHandle.db
      .select({ id: friendships.id })
      .from(friendships)
      .where(and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)))
      .limit(1);
    return Boolean(row);
  }

  async hasMutualFriends(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    const res = await this.dbHandle.db.execute(sql`
      WITH a_friends AS (
        SELECT CASE WHEN user_low_id = ${userA}::uuid THEN user_high_id ELSE user_low_id END AS friend_id
        FROM app.friendships
        WHERE user_low_id = ${userA}::uuid OR user_high_id = ${userA}::uuid
      ),
      b_friends AS (
        SELECT CASE WHEN user_low_id = ${userB}::uuid THEN user_high_id ELSE user_low_id END AS friend_id
        FROM app.friendships
        WHERE user_low_id = ${userB}::uuid OR user_high_id = ${userB}::uuid
      )
      SELECT 1 FROM a_friends INNER JOIN b_friends ON a_friends.friend_id = b_friends.friend_id
      LIMIT 1
    `);
    return res.rows.length > 0;
  }

  async countMutualFriends(userA: string, userB: string): Promise<number> {
    if (userA === userB) return 0;
    const res = await this.dbHandle.db.execute(sql`
      WITH a_friends AS (
        SELECT CASE WHEN user_low_id = ${userA}::uuid THEN user_high_id ELSE user_low_id END AS friend_id
        FROM app.friendships
        WHERE user_low_id = ${userA}::uuid OR user_high_id = ${userA}::uuid
      ),
      b_friends AS (
        SELECT CASE WHEN user_low_id = ${userB}::uuid THEN user_high_id ELSE user_low_id END AS friend_id
        FROM app.friendships
        WHERE user_low_id = ${userB}::uuid OR user_high_id = ${userB}::uuid
      )
      SELECT count(*)::int AS cnt
      FROM a_friends INNER JOIN b_friends ON a_friends.friend_id = b_friends.friend_id
    `);
    return Number((res.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0);
  }

  async getEffectivePrivacy(userId: string, now: Date = new Date()): Promise<EffectiveUserPrivacy> {
    const [[priv], [ageRow]] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(privacySettings)
        .where(eq(privacySettings.userId, userId))
        .limit(1),
      this.dbHandle.db.select().from(userAgeState).where(eq(userAgeState.userId, userId)).limit(1),
    ]);

    let ageEvaluated: EvaluatedAgeState | null = null;
    let ageEffective: AgeRestrictionsRecord = { ...FAIL_CLOSED_AGE_EFFECTIVE };

    if (ageRow) {
      const computed = computeEffectiveAgePermissions(
        {
          dateOfBirth: ageRow.dateOfBirth,
          ageEligibility: ageRow.ageEligibility as AgeEligibility,
          ageBand: ageRow.ageBand as AgeBand,
          ageAssuranceStatus: ageRow.ageAssuranceStatus as AgeAssuranceStatus,
          ageAssuranceConfidence:
            ageRow.ageAssuranceConfidence === null ? null : Number(ageRow.ageAssuranceConfidence),
          verifiedAssuranceRecordId: ageRow.verifiedAssuranceRecordId,
          manualAgeLock: ageRow.manualAgeLock,
          ageRestrictions: ageRow.ageRestrictions,
        },
        now,
      );
      ageEvaluated = computed.evaluated;
      ageEffective = computed.effective;
    }

    const isMinorOrUnverified =
      !ageEvaluated ||
      ageEvaluated.ageBand !== "adult" ||
      ageEvaluated.ageAssuranceStatus !== "verified";

    // Default visibility: `members_only` for minors/unverified when unset or narrowed, `public` for verified adults when unset
    const rawVisibility: ProfileVisibilityLevel =
      priv?.profileVisibility ?? (isMinorOrUnverified ? "members_only" : "public");

    // Minors / unverified accounts CANNOT expose fully public profiles to anonymous visitors
    const profileVisibility: ProfileVisibilityLevel =
      isMinorOrUnverified && rawVisibility === "public" ? "members_only" : rawVisibility;

    const rawFriendPolicy: FriendRequestPolicyLevel =
      priv?.friendRequestPolicy ?? (isMinorOrUnverified ? "friends_of_friends" : "everyone");

    const rawFriendsListVis: ProfileVisibilityLevel =
      priv?.friendsListVisibility ?? (isMinorOrUnverified ? "friends_only" : "public");
    const friendsListVisibility: ProfileVisibilityLevel =
      isMinorOrUnverified && rawFriendsListVis === "public" ? "members_only" : rawFriendsListVis;

    // Eligibility for opt-in public adult exposure flags (showcase, search indexing, public handles)
    // requires `ageEffective.allowAdultCapabilities === true` (verified 18+ adult, meets confidence
    // threshold, not manual-locked), PLUS explicit opt-in in `privacy_settings`!
    const canOptInPublicAdultFeatures = ageEffective.allowAdultCapabilities;

    return {
      profileVisibility,
      discoverableInBrowse:
        !isMinorOrUnverified &&
        profileVisibility !== "private" &&
        profileVisibility !== "friends_only" &&
        (priv?.discoverableInBrowse ?? true),
      discoverableInSearch:
        profileVisibility !== "private" && (priv?.discoverableInSearch ?? !isMinorOrUnverified),
      friendRequestPolicy: rawFriendPolicy,
      friendsListVisibility,
      showOnlineStatus: priv?.showOnlineStatus ?? true,
      showLastOnline: priv?.showLastOnline ?? true,
      showViewCounter: priv?.showViewCounter ?? true,
      showcaseEligible: Boolean(priv?.showcaseEligible) && canOptInPublicAdultFeatures,
      searchEngineIndexingAllowed:
        Boolean(priv?.searchEngineIndexingAllowed) && canOptInPublicAdultFeatures,
      socialHandlesPublic: Boolean(priv?.socialHandlesPublic) && canOptInPublicAdultFeatures,
      allowUnsolicitedMessages:
        Boolean(priv?.allowUnsolicitedMessages) && ageEffective.allowUnsolicitedAdultMessages,
      ageEvaluated,
      ageEffective,
      isMinorOrUnverified,
    };
  }

  /**
   * Evaluate whether `viewerUserId` (or anonymous `null`) is allowed to view `targetUserId`'s profile.
   * Returns `allowed: false` for suspended/terminated/deleted/pending accounts, blocks (both directions),
   * and visibility mismatches. Callers MUST map `allowed: false` to uniform `404 PROFILE_NOT_FOUND`
   * so private/blocked/suspended accounts are never enumerable!
   */
  async canViewProfile(
    targetUserId: string,
    viewerUserId: string | null,
    now: Date = new Date(),
  ): Promise<{
    allowed: boolean;
    isOwner: boolean;
    isFriend: boolean;
    privacy: EffectiveUserPrivacy | null;
  }> {
    const [targetUser] = await this.dbHandle.db
      .select({ id: users.id, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!targetUser) {
      return { allowed: false, isOwner: false, isFriend: false, privacy: null };
    }

    const isOwner = viewerUserId === targetUser.id;
    if (targetUser.accountStatus !== "active" && targetUser.accountStatus !== "restricted") {
      return { allowed: false, isOwner, isFriend: false, privacy: null };
    }

    const privacy = await this.getEffectivePrivacy(targetUser.id, now);
    if (isOwner) {
      return { allowed: true, isOwner: true, isFriend: false, privacy };
    }

    if (viewerUserId) {
      const blocked = await this.isBlockedBetween(viewerUserId, targetUser.id);
      if (blocked) {
        return { allowed: false, isOwner: false, isFriend: false, privacy };
      }
    }

    const isFriend = viewerUserId ? await this.areFriends(viewerUserId, targetUser.id) : false;

    if (privacy.profileVisibility === "private") {
      return { allowed: false, isOwner: false, isFriend, privacy };
    }
    if (privacy.profileVisibility === "friends_only") {
      return { allowed: isFriend, isOwner: false, isFriend, privacy };
    }
    if (privacy.profileVisibility === "members_only") {
      return { allowed: viewerUserId !== null, isOwner: false, isFriend, privacy };
    }

    return { allowed: true, isOwner: false, isFriend, privacy };
  }

  async canViewFriendsList(
    targetUserId: string,
    viewerUserId: string | null,
    now: Date = new Date(),
  ): Promise<{ allowed: boolean; isOwner: boolean; isFriend: boolean }> {
    const profileCheck = await this.canViewProfile(targetUserId, viewerUserId, now);
    if (!profileCheck.allowed || !profileCheck.privacy) {
      return { allowed: false, isOwner: profileCheck.isOwner, isFriend: profileCheck.isFriend };
    }
    if (profileCheck.isOwner) {
      return { allowed: true, isOwner: true, isFriend: false };
    }
    const vis = profileCheck.privacy.friendsListVisibility;
    if (vis === "private")
      return { allowed: false, isOwner: false, isFriend: profileCheck.isFriend };
    if (vis === "friends_only") {
      return { allowed: profileCheck.isFriend, isOwner: false, isFriend: profileCheck.isFriend };
    }
    if (vis === "members_only") {
      return { allowed: viewerUserId !== null, isOwner: false, isFriend: profileCheck.isFriend };
    }
    return { allowed: true, isOwner: false, isFriend: profileCheck.isFriend };
  }

  /**
   * Authoritative friend request guard (`PROFILE-ADULT-MINOR-FRIENDS`):
   * - Enforces active account status & bidirectional blocks.
   * - Fail-closed adult-to-minor guard: verified adults (18+) and unresolved/unverified accounts
   *   CANNOT send unsolicited friend requests to `minor_16_17` accounts while minor contact policy
   *   is unresolved in Decision Register (`MSG-ADULT-MINOR` / `PROFILE-ADULT-MINOR-FRIENDS`).
   * - Respects recipient `friendRequestPolicy` (`everyone`, `friends_of_friends`, `nobody`).
   */
  async canSendFriendRequest(
    requesterUserId: string,
    recipientUserId: string,
    now: Date = new Date(),
  ): Promise<{ allowed: boolean; code?: string; message?: string }> {
    if (requesterUserId === recipientUserId) {
      return {
        allowed: false,
        code: "FRIEND_REQUEST_SELF_DENIED",
        message: "You cannot send a friend request to yourself.",
      };
    }

    const [recipientUser] = await this.dbHandle.db
      .select({ id: users.id, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, recipientUserId))
      .limit(1);

    if (
      !recipientUser ||
      (recipientUser.accountStatus !== "active" && recipientUser.accountStatus !== "restricted")
    ) {
      return {
        allowed: false,
        code: "PROFILE_NOT_FOUND",
        message: "The requested member could not be found.",
      };
    }

    if (await this.isBlockedBetween(requesterUserId, recipientUserId)) {
      return {
        allowed: false,
        code: "FRIEND_REQUEST_NOT_ALLOWED",
        message: "You cannot send a friend request to this member.",
      };
    }

    const [requesterPrivacy, recipientPrivacy] = await Promise.all([
      this.getEffectivePrivacy(requesterUserId, now),
      this.getEffectivePrivacy(recipientUserId, now),
    ]);

    // Fail-closed minor protection: adults (18+) and unknown/unverified accounts cannot initiate
    // unsolicited friend requests to minor_16_17 accounts.
    const recipientIsMinor = recipientPrivacy.ageEvaluated?.ageBand === "minor_16_17";
    const requesterIsMinor = requesterPrivacy.ageEvaluated?.ageBand === "minor_16_17";
    if (recipientIsMinor && !requesterIsMinor) {
      return {
        allowed: false,
        code: "FRIEND_REQUEST_MINOR_PROTECTED",
        message: "This member's safety settings do not accept this friend request.",
      };
    }

    if (recipientPrivacy.friendRequestPolicy === "none") {
      return {
        allowed: false,
        code: "FRIEND_REQUEST_NOT_ALLOWED",
        message: "This member is not currently accepting friend requests.",
      };
    }

    if (recipientPrivacy.friendRequestPolicy === "friends_of_friends") {
      const hasMutual = await this.hasMutualFriends(requesterUserId, recipientUserId);
      if (!hasMutual) {
        return {
          allowed: false,
          code: "FRIEND_REQUEST_MUTUAL_REQUIRED",
          message: "This member only accepts friend requests from friends of friends.",
        };
      }
    }

    return { allowed: true };
  }

  async hasActiveDisqualifyingEnforcement(
    userId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const res = await this.dbHandle.db
      .select({ id: accountEnforcements.id })
      .from(accountEnforcements)
      .where(
        and(
          eq(accountEnforcements.userId, userId),
          eq(accountEnforcements.status, "active"),
          or(
            sql`${accountEnforcements.endsAt} IS NULL`,
            sql`${accountEnforcements.endsAt} > ${now.toISOString()}::timestamptz`,
          ),
        ),
      )
      .limit(1);
    return res.length > 0;
  }

  /**
   * Creates the Phase 3 `MediaAccessPolicyEvaluator` wired directly into Phase 2
   * `MediaQuarantineService.setAccessPolicyEvaluator(...)` so approved avatars/banners
   * obey blocks, privacy visibility (`members_only`, `friends_only`, `private`), and minor rules!
   */
  createMediaAccessEvaluator() {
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
        const blocked = await this.isBlockedBetween(params.viewerUserId, params.ownerUserId);
        if (blocked) {
          return { allowed: false, reason: "blocked" };
        }
      }

      if (params.visibilityScope === "private" || params.visibilityScope === "staff_quarantine") {
        return { allowed: false, reason: "private_scope" };
      }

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
        const profileCheck = await this.canViewProfile(
          params.ownerUserId,
          params.viewerUserId,
          params.now,
        );
        if (!profileCheck.allowed) {
          return { allowed: false, reason: "profile_visibility_denied" };
        }
        if (params.visibilityScope === "friends_only" && !profileCheck.isFriend) {
          return { allowed: false, reason: "friends_only" };
        }
        return { allowed: true };
      }

      if (params.visibilityScope === "friends_only") {
        if (!params.viewerUserId) {
          return { allowed: false, reason: "friends_only" };
        }
        const isFriend = await this.areFriends(params.viewerUserId, params.ownerUserId);
        if (!isFriend) {
          return { allowed: false, reason: "friends_only" };
        }
      }

      return { allowed: true };
    };
  }
}
