import { HttpStatus } from "@nestjs/common";
import {
  favorites,
  featuredFriends,
  friendRequests,
  friendships,
  mediaObjects,
  privacySettings,
  profileRevisions,
  profiles,
  profileSections,
  profileSocialHandles,
  sessions,
  users,
  type FriendRequestPolicyLevel,
  type ProfileVisibilityLevel,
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
import type { MediaVisibilityScope } from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { MediaQuarantineService } from "../moderation/media-quarantine.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { applyProfileModerationOutcomeInTx } from "./profile-promotion.js";
import {
  buildProfileModerationText,
  PROFILE_FIELD_LIMITS,
  sanitizePlainTextField,
  validateProfileSections,
  validateProfileSocialHandles,
  type ValidatedProfileSnapshot,
} from "./profile-validation.js";
import { canonicalPair, ProfileVisibilityPolicyService } from "./profile-visibility.service.js";

export interface UpdateProfileInput {
  displayName?: string;
  headline?: string | null;
  mood?: string | null;
  personalQuote?: string | null;
  aboutMe?: string | null;
  whoIdLikeToMeet?: string | null;
  sections?: Array<{ sectionKey: string; bodyText: string }>;
  socialHandles?: Array<{ platform: string; handleValue: string }>;
  /** When false, evaluates via worker asynchronously instead of synchronous gate. Default true. */
  assessSynchronously?: boolean;
}

export interface UpdatePrivacyInput {
  profileVisibility?: ProfileVisibilityLevel;
  discoverableInBrowse?: boolean;
  discoverableInSearch?: boolean;
  friendRequestPolicy?: FriendRequestPolicyLevel;
  friendsListVisibility?: ProfileVisibilityLevel;
  showOnlineStatus?: boolean;
  showLastOnline?: boolean;
  showViewCounter?: boolean;
  showcaseEligible?: boolean;
  searchEngineIndexingAllowed?: boolean;
  socialHandlesPublic?: boolean;
  privateMailPolicy?: "everyone" | "friends_only" | "none";
  instantMessagePolicy?: "everyone" | "friends_only" | "none";
  messageRequestPolicy?: "everyone" | "friends_of_friends" | "none";
  groupChatInvitePolicy?: "everyone" | "friends_only" | "none";
  communityInvitePolicy?: "everyone" | "friends_only" | "none";
  typingIndicatorsEnabled?: boolean;
  readReceiptsEnabled?: boolean;
  progressionVisibility?: "public" | "members_only" | "friends_only" | "private";
  leaderboardOptIn?: boolean;
  showAchievementsOnProfile?: boolean;
}

const ONLINE_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes

export class ProfileService {
  private progressionProfileProvider:
    | ((
        viewerUserId: string | null,
        targetUserId: string,
        isFriendWithViewer: boolean,
      ) => Promise<unknown | null>)
    | null = null;

  setProgressionProfileProvider(
    provider: (
      viewerUserId: string | null,
      targetUserId: string,
      isFriendWithViewer: boolean,
    ) => Promise<unknown | null>,
  ): void {
    this.progressionProfileProvider = provider;
  }

  private progressionEventHook:
    | ((evt: {
        userId: string;
        eventType: string;
        sourceEntityType: string;
        sourceEntityId: string;
        idempotencyKey: string;
      }) => Promise<void> | void)
    | null = null;

  setProgressionEventHook(fn: NonNullable<ProfileService["progressionEventHook"]>): void {
    this.progressionEventHook = fn;
  }

  private contactEligibilityEvaluator:
    | ((
        viewerUserId: string | null,
        targetUserId: string,
        now?: Date,
      ) => Promise<{
        canSendPrivateMail: boolean;
        canStartInstantMessage: boolean;
        canInviteToGroup: boolean;
        canInviteToCommunity: boolean;
        restrictionReasonCode: string | null;
      }>)
    | null = null;

  setContactEligibilityEvaluator(
    evaluator: (
      viewerUserId: string | null,
      targetUserId: string,
      now?: Date,
    ) => Promise<{
      canSendPrivateMail: boolean;
      canStartInstantMessage: boolean;
      canInviteToGroup: boolean;
      canInviteToCommunity: boolean;
      restrictionReasonCode: string | null;
    }>,
  ): void {
    this.contactEligibilityEvaluator = evaluator;
  }

  private privacyUpdatedHook:
    | ((evt: {
        userId: string;
        showOnlineStatus?: boolean;
        typingIndicatorsEnabled?: boolean;
      }) => Promise<void> | void)
    | null = null;

  setPrivacyUpdatedHook(
    hook: (evt: {
      userId: string;
      showOnlineStatus?: boolean;
      typingIndicatorsEnabled?: boolean;
    }) => Promise<void> | void,
  ): void {
    this.privacyUpdatedHook = hook;
  }
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly visibilityPolicy: ProfileVisibilityPolicyService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly mediaQuarantine: MediaQuarantineService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  async ensureProfileExists(userId: string, now: Date = new Date()): Promise<void> {
    await this.dbHandle.db
      .insert(profiles)
      .values({ userId, createdAt: now, updatedAt: now })
      .onConflictDoNothing();
  }

  private async getLastActivityAt(userId: string): Promise<Date | null> {
    const [row] = await this.dbHandle.db
      .select({ lastSeenAt: sessions.lastSeenAt })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), sql`${sessions.revokedAt} IS NULL`))
      .orderBy(desc(sessions.lastSeenAt))
      .limit(1);
    return row?.lastSeenAt ?? null;
  }

  private mapMediaUrl(mediaId: string | null): string | null {
    return mediaId ? `/v1/media/${mediaId}/access?variant=display` : null;
  }

  private mapAvatarUrl(mediaId: string | null): string | null {
    return mediaId ? `/v1/media/${mediaId}/access?variant=thumbnail` : null;
  }

  /**
   * Public/member profile read (`GET /v1/users/:username`).
   * - Uniform `404 PROFILE_NOT_FOUND` for nonexistent, blocked, suspended, terminated, deleted, or restricted visibility.
   * - Serves ONLY approved published fields, approved avatar/banner media IDs, and visibility-filtered Top Friends.
   * - Never leaks email, DOB, IP, sessions, or unapproved revision text!
   */
  async getPublicProfileByUsername(
    rawUsername: string,
    viewerSession: ValidatedSessionContext | null,
    now: Date = new Date(),
  ) {
    const normalized = rawUsername.trim().toLowerCase();
    if (!normalized || normalized.length > 64) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const [userRow] = await this.dbHandle.db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.usernameNormalized, normalized))
      .limit(1);

    if (!userRow) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const viewerUserId = viewerSession?.userId ?? null;
    const access = await this.visibilityPolicy.canViewProfile(userRow.id, viewerUserId, now);
    if (!access.allowed || !access.privacy) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    await this.ensureProfileExists(userRow.id, now);

    // Increment view counter atomically for non-owner views when enabled
    let profileRow;
    if (!access.isOwner) {
      const [updated] = await this.dbHandle.db
        .update(profiles)
        .set({
          profileViewCount: sql`${profiles.profileViewCount} + 1`,
        })
        .where(eq(profiles.userId, userRow.id))
        .returning();
      profileRow = updated;
    } else {
      const [existing] = await this.dbHandle.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userRow.id))
        .limit(1);
      profileRow = existing;
    }

    const [sectionsRows, handlesRows, friendCountRes, topFriendsRaw, lastSeenAt] =
      await Promise.all([
        this.dbHandle.db
          .select({
            sectionKey: profileSections.sectionKey,
            bodyText: profileSections.bodyText,
          })
          .from(profileSections)
          .where(eq(profileSections.userId, userRow.id)),
        this.dbHandle.db
          .select({
            platform: profileSocialHandles.platform,
            handleValue: profileSocialHandles.handleValue,
            canonicalUrl: profileSocialHandles.canonicalUrl,
          })
          .from(profileSocialHandles)
          .where(eq(profileSocialHandles.userId, userRow.id)),
        this.dbHandle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(friendships)
          .where(or(eq(friendships.userLowId, userRow.id), eq(friendships.userHighId, userRow.id))),
        this.dbHandle.db
          .select({
            position: featuredFriends.position,
            friendUserId: featuredFriends.friendUserId,
            username: users.username,
            displayName: users.displayName,
            accountStatus: users.accountStatus,
            avatarMediaId: profiles.avatarMediaId,
          })
          .from(featuredFriends)
          .innerJoin(users, eq(users.id, featuredFriends.friendUserId))
          .leftJoin(profiles, eq(profiles.userId, featuredFriends.friendUserId))
          .where(eq(featuredFriends.userId, userRow.id))
          .orderBy(featuredFriends.position),
        this.getLastActivityAt(userRow.id),
      ]);

    // Filter Top Friends to remove blocked/suspended/unviewable entries cleanly
    const visibleTopFriends: Array<{
      position: number;
      userId: string;
      username: string;
      displayName: string;
      avatarMediaId: string | null;
      avatarUrl: string | null;
    }> = [];
    for (const tf of topFriendsRaw) {
      if (tf.accountStatus !== "active" && tf.accountStatus !== "restricted") continue;
      if (viewerUserId && viewerUserId !== tf.friendUserId) {
        const blocked = await this.visibilityPolicy.isBlockedBetween(viewerUserId, tf.friendUserId);
        if (blocked) continue;
      }
      visibleTopFriends.push({
        position: tf.position,
        userId: tf.friendUserId,
        username: tf.username,
        displayName: tf.displayName,
        avatarMediaId: tf.avatarMediaId ?? null,
        avatarUrl: this.mapAvatarUrl(tf.avatarMediaId ?? null),
      });
    }

    // Viewer relationship state
    let friendRequestStatus: "none" | "outgoing_pending" | "incoming_pending" | "friends" =
      access.isFriend ? "friends" : "none";
    let pendingRequestId: string | null = null;
    let isFavorite = false;
    let mutualFriendsCount = 0;

    if (viewerUserId && !access.isOwner) {
      const [favRow] = await this.dbHandle.db
        .select({ userId: favorites.userId })
        .from(favorites)
        .where(and(eq(favorites.userId, viewerUserId), eq(favorites.targetUserId, userRow.id)))
        .limit(1);
      isFavorite = Boolean(favRow);

      if (!access.isFriend) {
        const [reqRow] = await this.dbHandle.db
          .select({
            id: friendRequests.id,
            requesterUserId: friendRequests.requesterUserId,
          })
          .from(friendRequests)
          .where(
            and(
              eq(friendRequests.status, "pending"),
              or(
                and(
                  eq(friendRequests.requesterUserId, viewerUserId),
                  eq(friendRequests.recipientUserId, userRow.id),
                ),
                and(
                  eq(friendRequests.requesterUserId, userRow.id),
                  eq(friendRequests.recipientUserId, viewerUserId),
                ),
              ),
            ),
          )
          .limit(1);
        if (reqRow) {
          pendingRequestId = reqRow.id;
          friendRequestStatus =
            reqRow.requesterUserId === viewerUserId ? "outgoing_pending" : "incoming_pending";
        }
      }

      mutualFriendsCount = await this.visibilityPolicy.countMutualFriends(viewerUserId, userRow.id);
    }

    const friendsListAccess = await this.visibilityPolicy.canViewFriendsList(
      userRow.id,
      viewerUserId,
      now,
    );

    const isOnline =
      access.privacy.showOnlineStatus &&
      Boolean(lastSeenAt && now.getTime() - lastSeenAt.getTime() <= ONLINE_THRESHOLD_MS);

    // Social handles shown publicly only if privacy & age policy permit (or owner viewing self)
    const showHandles = access.isOwner || access.privacy.socialHandlesPublic;

    // Owner moderation status banner info (only exposed to the owner)
    let ownerModerationStatus: {
      latestRevisionStatus: string | null;
      latestRevisionNumber: number;
      publishedRevisionNumber: number;
      hasPendingAvatar: boolean;
      hasPendingBanner: boolean;
    } | null = null;

    if (access.isOwner) {
      const [latestRev] = await this.dbHandle.db
        .select({
          status: profileRevisions.status,
          revisionNumber: profileRevisions.revisionNumber,
        })
        .from(profileRevisions)
        .where(eq(profileRevisions.userId, userRow.id))
        .orderBy(desc(profileRevisions.revisionNumber))
        .limit(1);
      ownerModerationStatus = {
        latestRevisionStatus: latestRev?.status ?? null,
        latestRevisionNumber: profileRow?.latestRevisionNumber ?? 0,
        publishedRevisionNumber: profileRow?.publishedRevisionNumber ?? 0,
        hasPendingAvatar: Boolean(profileRow?.pendingAvatarMediaId),
        hasPendingBanner: Boolean(profileRow?.pendingBannerMediaId),
      };
    }

    return {
      user: {
        id: userRow.id,
        username: userRow.username,
        displayName: userRow.displayName,
        memberSince: userRow.createdAt.toISOString(),
        accountStatus: userRow.accountStatus,
      },
      profile: {
        headline: profileRow?.headline ?? null,
        mood: profileRow?.mood ?? null,
        personalQuote: profileRow?.personalQuote ?? null,
        aboutMe: profileRow?.aboutMe ?? null,
        whoIdLikeToMeet: profileRow?.whoIdLikeToMeet ?? null,
        avatarMediaId: profileRow?.avatarMediaId ?? null,
        avatarUrl: this.mapAvatarUrl(profileRow?.avatarMediaId ?? null),
        bannerMediaId: profileRow?.bannerMediaId ?? null,
        bannerUrl: this.mapMediaUrl(profileRow?.bannerMediaId ?? null),
        profileViewCount: access.privacy.showViewCounter
          ? (profileRow?.profileViewCount ?? 0)
          : null,
        isOnline: access.privacy.showOnlineStatus ? isOnline : null,
        lastOnlineAt: access.privacy.showLastOnline && lastSeenAt ? lastSeenAt.toISOString() : null,
        sections: sectionsRows,
        socialHandles: showHandles ? handlesRows : [],
        searchEngineIndexingAllowed: access.privacy.searchEngineIndexingAllowed,
      },
      social: {
        friendsCount: friendCountRes[0]?.count ?? 0,
        friendsListVisible: friendsListAccess.allowed,
        mutualFriendsCount: viewerUserId && !access.isOwner ? mutualFriendsCount : null,
        topFriends: visibleTopFriends,
      },
      viewerRelation: {
        isAuthenticated: viewerUserId !== null,
        isOwner: access.isOwner,
        friendStatus: friendRequestStatus,
        pendingRequestId,
        isFavorite,
        ...(this.contactEligibilityEvaluator
          ? await this.contactEligibilityEvaluator(viewerUserId, userRow.id, now)
          : {
              canSendPrivateMail: false,
              canStartInstantMessage: false,
              canInviteToGroup: false,
              canInviteToCommunity: false,
              restrictionReasonCode: null,
            }),
      },
      progression: this.progressionProfileProvider
        ? await this.progressionProfileProvider(
            viewerUserId,
            userRow.id,
            friendRequestStatus === "friends",
          )
        : null,
      ownerModerationStatus,
      futureSlots: {
        profileCustomization: {
          available: false,
          plannedPhase: "Phase 4",
          label: "Custom HTML/CSS Profile Layouts & Themes",
        },
        profileMusic: {
          available: false,
          plannedPhase: "Phase 5",
          label: "Profile Audio & Music Player",
        },
        wallAndBlog: {
          available: false,
          plannedPhase: "Phase 6",
          label: "Profile Comments, Wall & Blog",
        },
        messaging: {
          available: true,
          plannedPhase: "Phase 8",
          label: "Direct Messaging & Instant Messenger",
        },
        supporterBadges: {
          available: false,
          plannedPhase: "Phase 10",
          label: "Pro Supporter Badges",
        },
      },
    };
  }

  /**
   * Owner profile editor fetch (`GET /v1/me/profile`).
   */
  async getMyProfile(actorSession: ValidatedSessionContext, now: Date = new Date()) {
    await this.ensureProfileExists(actorSession.userId, now);

    const [[userRow], [profileRow], sectionsRows, handlesRows, latestRevs, effectivePrivacy] =
      await Promise.all([
        this.dbHandle.db
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            createdAt: users.createdAt,
            accountStatus: users.accountStatus,
          })
          .from(users)
          .where(eq(users.id, actorSession.userId))
          .limit(1),
        this.dbHandle.db
          .select()
          .from(profiles)
          .where(eq(profiles.userId, actorSession.userId))
          .limit(1),
        this.dbHandle.db
          .select({
            sectionKey: profileSections.sectionKey,
            bodyText: profileSections.bodyText,
          })
          .from(profileSections)
          .where(eq(profileSections.userId, actorSession.userId)),
        this.dbHandle.db
          .select({
            platform: profileSocialHandles.platform,
            handleValue: profileSocialHandles.handleValue,
            canonicalUrl: profileSocialHandles.canonicalUrl,
          })
          .from(profileSocialHandles)
          .where(eq(profileSocialHandles.userId, actorSession.userId)),
        this.dbHandle.db
          .select()
          .from(profileRevisions)
          .where(eq(profileRevisions.userId, actorSession.userId))
          .orderBy(desc(profileRevisions.revisionNumber))
          .limit(5),
        this.visibilityPolicy.getEffectivePrivacy(actorSession.userId, now),
      ]);

    const pendingMediaIds = [
      profileRow?.pendingAvatarMediaId,
      profileRow?.pendingBannerMediaId,
    ].filter((id): id is string => Boolean(id));

    const pendingMediaRows =
      pendingMediaIds.length > 0
        ? await this.dbHandle.db
            .select({
              id: mediaObjects.id,
              uploadState: mediaObjects.uploadState,
              moderationItemId: mediaObjects.moderationItemId,
            })
            .from(mediaObjects)
            .where(inArray(mediaObjects.id, pendingMediaIds))
        : [];
    const pendingMediaMap = new Map(pendingMediaRows.map((m) => [m.id, m]));

    return {
      user: {
        id: userRow!.id,
        username: userRow!.username,
        displayName: userRow!.displayName,
        accountStatus: userRow!.accountStatus,
        memberSince: userRow!.createdAt.toISOString(),
      },
      published: {
        headline: profileRow?.headline ?? null,
        mood: profileRow?.mood ?? null,
        personalQuote: profileRow?.personalQuote ?? null,
        aboutMe: profileRow?.aboutMe ?? null,
        whoIdLikeToMeet: profileRow?.whoIdLikeToMeet ?? null,
        avatarMediaId: profileRow?.avatarMediaId ?? null,
        avatarUrl: this.mapAvatarUrl(profileRow?.avatarMediaId ?? null),
        bannerMediaId: profileRow?.bannerMediaId ?? null,
        bannerUrl: this.mapMediaUrl(profileRow?.bannerMediaId ?? null),
        publishedRevisionNumber: profileRow?.publishedRevisionNumber ?? 0,
        latestRevisionNumber: profileRow?.latestRevisionNumber ?? 0,
        profileCompletedAt: profileRow?.profileCompletedAt?.toISOString() ?? null,
        sections: sectionsRows,
        socialHandles: handlesRows,
      },
      pendingMedia: {
        avatar: profileRow?.pendingAvatarMediaId
          ? {
              mediaId: profileRow.pendingAvatarMediaId,
              uploadState:
                pendingMediaMap.get(profileRow.pendingAvatarMediaId)?.uploadState ?? "unknown",
            }
          : null,
        banner: profileRow?.pendingBannerMediaId
          ? {
              mediaId: profileRow.pendingBannerMediaId,
              uploadState:
                pendingMediaMap.get(profileRow.pendingBannerMediaId)?.uploadState ?? "unknown",
            }
          : null,
      },
      recentRevisions: latestRevs.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        status: r.status,
        moderationItemId: r.moderationItemId,
        createdAt: r.createdAt.toISOString(),
        publishedAt: r.publishedAt?.toISOString() ?? null,
      })),
      privacy: this.serializePrivacy(effectivePrivacy),
    };
  }

  /**
   * Owner profile update (`PATCH /v1/me/profile`).
   * - Enforces `AccountEnforcementService.assertCapabilityAllowed(userId, "profile_editing")`.
   * - Validates plain-text safety (rejects raw HTML/script/CSS) & strict Instagram/TikTok/Discord rules.
   * - Persists an immutable `app.profile_revisions` snapshot FIRST.
   * - Routes ALL content through Phase 2 `ModerationGatewayService.submitContentForModeration()`.
   * - ONLY publishes snapshot to `app.profiles`/`profile_sections`/`profile_social_handles` if moderation approves!
   * - If held/quarantined/rejected, previously approved profile stays intact and unapproved edits NEVER leak!
   */
  async updateMyProfile(
    actorSession: ValidatedSessionContext,
    input: UpdateProfileInput,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      actorSession.userId,
      "profile_editing",
      now,
    );

    await this.ensureProfileExists(actorSession.userId, now);

    const [[currentUser], [currentProfile], currentSections, currentHandles] = await Promise.all([
      this.dbHandle.db
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, actorSession.userId))
        .limit(1),
      this.dbHandle.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, actorSession.userId))
        .limit(1),
      this.dbHandle.db
        .select({
          sectionKey: profileSections.sectionKey,
          title: profileSections.title,
          bodyText: profileSections.bodyText,
          displayOrder: profileSections.displayOrder,
        })
        .from(profileSections)
        .where(eq(profileSections.userId, actorSession.userId)),
      this.dbHandle.db
        .select({
          platform: profileSocialHandles.platform,
          handleValue: profileSocialHandles.handleValue,
          canonicalUrl: profileSocialHandles.canonicalUrl,
        })
        .from(profileSocialHandles)
        .where(eq(profileSocialHandles.userId, actorSession.userId)),
    ]);

    const nextDisplayName =
      input.displayName !== undefined
        ? sanitizePlainTextField(
            "Display name",
            input.displayName,
            PROFILE_FIELD_LIMITS.displayName,
          )
        : (currentUser?.displayName ?? null);
    if (input.displayName !== undefined && !nextDisplayName) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PROFILE_DISPLAY_NAME_REQUIRED",
        message: "Display name cannot be empty.",
      });
    }

    const snapshot: ValidatedProfileSnapshot = {
      displayName: nextDisplayName || undefined,
      headline:
        input.headline !== undefined
          ? sanitizePlainTextField("Headline", input.headline, PROFILE_FIELD_LIMITS.headline)
          : (currentProfile?.headline ?? ""),
      mood:
        input.mood !== undefined
          ? sanitizePlainTextField("Mood", input.mood, PROFILE_FIELD_LIMITS.mood)
          : (currentProfile?.mood ?? ""),
      personalQuote:
        input.personalQuote !== undefined
          ? sanitizePlainTextField(
              "Personal quote",
              input.personalQuote,
              PROFILE_FIELD_LIMITS.personalQuote,
              { allowNewlines: true },
            )
          : (currentProfile?.personalQuote ?? ""),
      aboutMe:
        input.aboutMe !== undefined
          ? sanitizePlainTextField("About Me", input.aboutMe, PROFILE_FIELD_LIMITS.aboutMe, {
              allowNewlines: true,
            })
          : (currentProfile?.aboutMe ?? ""),
      whoIdLikeToMeet:
        input.whoIdLikeToMeet !== undefined
          ? sanitizePlainTextField(
              "Who I'd Like to Meet",
              input.whoIdLikeToMeet,
              PROFILE_FIELD_LIMITS.whoIdLikeToMeet,
              { allowNewlines: true },
            )
          : (currentProfile?.whoIdLikeToMeet ?? ""),
      sections:
        input.sections !== undefined
          ? validateProfileSections(input.sections)
          : currentSections.map((s) => ({
              sectionKey: s.sectionKey,
              title: s.title,
              bodyText: s.bodyText,
              displayOrder: s.displayOrder,
            })),
      socialHandles:
        input.socialHandles !== undefined
          ? validateProfileSocialHandles(input.socialHandles)
          : currentHandles.map((h) => ({
              platform: h.platform as ValidatedProfileSnapshot["socialHandles"][number]["platform"],
              handleValue: h.handleValue,
              canonicalUrl: h.canonicalUrl,
            })),
    };

    const effectivePrivacy = await this.visibilityPolicy.getEffectivePrivacy(
      actorSession.userId,
      now,
    );
    const modVisibilityScope: MediaVisibilityScope =
      effectivePrivacy.profileVisibility === "public"
        ? "public"
        : effectivePrivacy.profileVisibility === "friends_only"
          ? "friends_only"
          : "private";

    // Allocate revision number atomically before submitting to moderation
    const revisionRow = await withTransaction(this.dbHandle.db, async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT latest_revision_number
        FROM app.profiles
        WHERE user_id = ${actorSession.userId}::uuid
        FOR UPDATE
      `);
      const nextRevNum =
        Number(
          (lockedRes.rows[0] as { latest_revision_number?: number } | undefined)
            ?.latest_revision_number ?? 0,
        ) + 1;

      await tx
        .update(profiles)
        .set({ latestRevisionNumber: nextRevNum, updatedAt: now })
        .where(eq(profiles.userId, actorSession.userId));

      const [rev] = await tx
        .insert(profileRevisions)
        .values({
          userId: actorSession.userId,
          revisionNumber: nextRevNum,
          status: "pending_moderation",
          payloadSnapshot: snapshot,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return rev!;
    });

    // Submit combined profile snapshot text through Phase 2 Universal Moderation Gateway!
    const combinedText = buildProfileModerationText(snapshot);
    const modResult = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "profile_bio",
        externalRefId: `profile:${actorSession.userId}:rev:${revisionRow.revisionNumber}`,
        text: combinedText,
        visibilityScope: modVisibilityScope,
        assessSynchronously: input.assessSynchronously ?? true,
      },
      now,
    );

    // Link moderation item ID to the profile revision & promote ONLY if approved!
    const promotion = await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(profileRevisions)
        .set({ moderationItemId: modResult.itemId, updatedAt: now })
        .where(eq(profileRevisions.id, revisionRow.id));

      return applyProfileModerationOutcomeInTx(tx, {
        moderationItemId: modResult.itemId,
        mediaObjectId: null,
        targetState: modResult.lifecycleState,
        now,
      });
    });

    return {
      revisionId: revisionRow.id,
      revisionNumber: revisionRow.revisionNumber,
      moderationItemId: modResult.itemId,
      moderationState: modResult.lifecycleState,
      published: promotion.revisionPromoted,
      message: promotion.revisionPromoted
        ? "Profile changes approved and published."
        : modResult.lifecycleState === "pending_automated_assessment" ||
            modResult.lifecycleState === "pending_human_review"
          ? "Profile changes submitted and are awaiting moderation review. Previously approved content remains visible."
          : "Profile changes could not be published under platform safety policy.",
    };
  }

  /**
   * Initiate avatar or banner upload via Phase 2 `MediaQuarantineService` and bind `pending_*_media_id`.
   */
  async initiateProfileMediaUpload(
    actorSession: ValidatedSessionContext,
    kind: "avatar" | "banner",
    input: { declaredMime: string; declaredSizeBytes: number },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      actorSession.userId,
      "profile_editing",
      now,
    );
    await this.ensureProfileExists(actorSession.userId, now);

    const effectivePrivacy = await this.visibilityPolicy.getEffectivePrivacy(
      actorSession.userId,
      now,
    );
    const visibilityScope: MediaVisibilityScope =
      effectivePrivacy.profileVisibility === "friends_only"
        ? "friends_only"
        : effectivePrivacy.profileVisibility === "private"
          ? "private"
          : "public";

    const initiated = await this.mediaQuarantine.initiateUpload(
      actorSession,
      {
        declaredMime: input.declaredMime,
        declaredSizeBytes: input.declaredSizeBytes,
        visibilityScope,
      },
      now,
    );

    await this.dbHandle.db
      .update(profiles)
      .set(
        kind === "avatar"
          ? { pendingAvatarMediaId: initiated.mediaId, updatedAt: now }
          : { pendingBannerMediaId: initiated.mediaId, updatedAt: now },
      )
      .where(eq(profiles.userId, actorSession.userId));

    return {
      kind,
      ...initiated,
    };
  }

  /**
   * Complete avatar or banner upload via Phase 2 `MediaQuarantineService`.
   * Remains strictly in `pending_*_media_id` until worker or human reviewer approves it!
   */
  async completeProfileMediaUpload(
    actorSession: ValidatedSessionContext,
    kind: "avatar" | "banner",
    mediaId: string,
    input?: { syntheticHintText?: string },
    now: Date = new Date(),
  ) {
    const [profileRow] = await this.dbHandle.db
      .select({
        pendingAvatarMediaId: profiles.pendingAvatarMediaId,
        pendingBannerMediaId: profiles.pendingBannerMediaId,
      })
      .from(profiles)
      .where(eq(profiles.userId, actorSession.userId))
      .limit(1);

    const expectedPending =
      kind === "avatar" ? profileRow?.pendingAvatarMediaId : profileRow?.pendingBannerMediaId;
    if (!expectedPending || expectedPending !== mediaId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PROFILE_MEDIA_MISMATCH",
        message: `Media ID does not match your pending ${kind} upload.`,
      });
    }

    const completed = await this.mediaQuarantine.completeUpload(actorSession, mediaId, input, now);
    return {
      kind,
      published: false,
      ...completed,
    };
  }

  async getMyPrivacy(actorSession: ValidatedSessionContext, now: Date = new Date()) {
    const effective = await this.visibilityPolicy.getEffectivePrivacy(actorSession.userId, now);
    return this.serializePrivacy(effective);
  }

  async updateMyPrivacy(
    actorSession: ValidatedSessionContext,
    input: UpdatePrivacyInput,
    now: Date = new Date(),
  ) {
    const current = await this.visibilityPolicy.getEffectivePrivacy(actorSession.userId, now);

    // Clamp minor/unverified restricted flags fail-closed!
    const requestedVisibility = input.profileVisibility ?? current.profileVisibility;
    const clampedVisibility: ProfileVisibilityLevel =
      current.isMinorOrUnverified && requestedVisibility === "public"
        ? "members_only"
        : requestedVisibility;

    const requestedFriendsListVis = input.friendsListVisibility ?? current.friendsListVisibility;
    const clampedFriendsListVis: ProfileVisibilityLevel =
      current.isMinorOrUnverified && requestedFriendsListVis === "public"
        ? "members_only"
        : requestedFriendsListVis;

    const canOptInPublicAdultFeatures = current.ageEffective.allowAdultCapabilities;
    const clampedShowcase =
      (input.showcaseEligible ?? current.showcaseEligible) && canOptInPublicAdultFeatures;
    const clampedIndexing =
      (input.searchEngineIndexingAllowed ?? current.searchEngineIndexingAllowed) &&
      canOptInPublicAdultFeatures;
    const clampedSocialHandlesPublic =
      (input.socialHandlesPublic ?? current.socialHandlesPublic) && canOptInPublicAdultFeatures;
    const clampedDiscoverableBrowse =
      !current.isMinorOrUnverified &&
      clampedVisibility !== "private" &&
      clampedVisibility !== "friends_only" &&
      (input.discoverableInBrowse ?? current.discoverableInBrowse);
    const clampedDiscoverableSearch =
      clampedVisibility !== "private" &&
      (input.discoverableInSearch ?? current.discoverableInSearch);

    const clampMessagingPolicy = (
      val: "everyone" | "friends_only" | "none" | undefined,
      fallback: "everyone" | "friends_only" | "none",
    ): "everyone" | "friends_only" | "none" => {
      const chosen = val ?? fallback;
      return current.isMinorOrUnverified && chosen === "everyone" ? "friends_only" : chosen;
    };
    const [existingPriv] = await this.dbHandle.db
      .select()
      .from(privacySettings)
      .where(eq(privacySettings.userId, actorSession.userId))
      .limit(1);

    const clampedPrivateMail = clampMessagingPolicy(
      input.privateMailPolicy,
      existingPriv?.privateMailPolicy ?? "friends_only",
    );
    const clampedIm = clampMessagingPolicy(
      input.instantMessagePolicy,
      existingPriv?.instantMessagePolicy ?? "friends_only",
    );
    const requestedReqPolicy =
      input.messageRequestPolicy ?? existingPriv?.messageRequestPolicy ?? "none";
    const clampedReqPolicy =
      current.isMinorOrUnverified || !canOptInPublicAdultFeatures ? "none" : requestedReqPolicy;
    const clampedGroupInvite = clampMessagingPolicy(
      input.groupChatInvitePolicy,
      existingPriv?.groupChatInvitePolicy ?? "friends_only",
    );
    const clampedCommunityInvite = clampMessagingPolicy(
      input.communityInvitePolicy,
      existingPriv?.communityInvitePolicy ?? "friends_only",
    );
    const typingEnabled =
      input.typingIndicatorsEnabled ?? existingPriv?.typingIndicatorsEnabled ?? true;
    const readReceiptsEnabled =
      input.readReceiptsEnabled ?? existingPriv?.readReceiptsEnabled ?? false;
    const progressionVisibility =
      input.progressionVisibility ?? existingPriv?.progressionVisibility ?? "public";
    const requestedLeaderboardOptIn =
      input.leaderboardOptIn ?? existingPriv?.leaderboardOptIn ?? false;
    const clampedLeaderboardOptIn =
      requestedLeaderboardOptIn &&
      canOptInPublicAdultFeatures &&
      !current.isMinorOrUnverified &&
      clampedVisibility === "public" &&
      progressionVisibility === "public";
    const showAchievementsOnProfile =
      input.showAchievementsOnProfile ?? existingPriv?.showAchievementsOnProfile ?? true;

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .insert(privacySettings)
        .values({
          userId: actorSession.userId,
          profileVisibility: clampedVisibility,
          discoverableInBrowse: clampedDiscoverableBrowse,
          discoverableInSearch: clampedDiscoverableSearch,
          friendRequestPolicy: input.friendRequestPolicy ?? current.friendRequestPolicy,
          friendsListVisibility: clampedFriendsListVis,
          showOnlineStatus: input.showOnlineStatus ?? current.showOnlineStatus,
          showLastOnline: input.showLastOnline ?? current.showLastOnline,
          showViewCounter: input.showViewCounter ?? current.showViewCounter,
          showcaseEligible: clampedShowcase,
          searchEngineIndexingAllowed: clampedIndexing,
          socialHandlesPublic: clampedSocialHandlesPublic,
          allowUnsolicitedMessages: current.allowUnsolicitedMessages,
          privateMailPolicy: clampedPrivateMail,
          instantMessagePolicy: clampedIm,
          messageRequestPolicy: clampedReqPolicy,
          groupChatInvitePolicy: clampedGroupInvite,
          communityInvitePolicy: clampedCommunityInvite,
          typingIndicatorsEnabled: typingEnabled,
          readReceiptsEnabled,
          progressionVisibility,
          leaderboardOptIn: clampedLeaderboardOptIn,
          showAchievementsOnProfile,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: privacySettings.userId,
          set: {
            profileVisibility: clampedVisibility,
            discoverableInBrowse: clampedDiscoverableBrowse,
            discoverableInSearch: clampedDiscoverableSearch,
            friendRequestPolicy: input.friendRequestPolicy ?? current.friendRequestPolicy,
            friendsListVisibility: clampedFriendsListVis,
            showOnlineStatus: input.showOnlineStatus ?? current.showOnlineStatus,
            showLastOnline: input.showLastOnline ?? current.showLastOnline,
            showViewCounter: input.showViewCounter ?? current.showViewCounter,
            showcaseEligible: clampedShowcase,
            searchEngineIndexingAllowed: clampedIndexing,
            socialHandlesPublic: clampedSocialHandlesPublic,
            privateMailPolicy: clampedPrivateMail,
            instantMessagePolicy: clampedIm,
            messageRequestPolicy: clampedReqPolicy,
            groupChatInvitePolicy: clampedGroupInvite,
            communityInvitePolicy: clampedCommunityInvite,
            typingIndicatorsEnabled: typingEnabled,
            readReceiptsEnabled,
            progressionVisibility,
            leaderboardOptIn: clampedLeaderboardOptIn,
            showAchievementsOnProfile,
            updatedAt: now,
          },
        });

      await recordAuditLog(tx, {
        category: "privacy.settings_updated",
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        outcome: "success",
        sourceContext: "profile_privacy",
        meta: {
          profileVisibility: clampedVisibility,
          discoverableInBrowse: clampedDiscoverableBrowse,
          discoverableInSearch: clampedDiscoverableSearch,
          showcaseEligible: clampedShowcase,
          socialHandlesPublic: clampedSocialHandlesPublic,
          minorOrUnverifiedClamped: current.isMinorOrUnverified,
        },
      });
    });

    const updated = await this.visibilityPolicy.getEffectivePrivacy(actorSession.userId, now);
    if (this.privacyUpdatedHook) {
      await Promise.resolve(
        this.privacyUpdatedHook({
          userId: actorSession.userId,
          showOnlineStatus: updated.showOnlineStatus,
          typingIndicatorsEnabled: typingEnabled,
        }),
      ).catch(() => {});
    }
    return this.serializePrivacy(updated);
  }

  private serializePrivacy(
    p: Awaited<ReturnType<ProfileVisibilityPolicyService["getEffectivePrivacy"]>>,
  ) {
    return {
      profileVisibility: p.profileVisibility,
      discoverableInBrowse: p.discoverableInBrowse,
      discoverableInSearch: p.discoverableInSearch,
      friendRequestPolicy: p.friendRequestPolicy,
      friendsListVisibility: p.friendsListVisibility,
      showOnlineStatus: p.showOnlineStatus,
      showLastOnline: p.showLastOnline,
      showViewCounter: p.showViewCounter,
      showcaseEligible: p.showcaseEligible,
      searchEngineIndexingAllowed: p.searchEngineIndexingAllowed,
      socialHandlesPublic: p.socialHandlesPublic,
      agePolicyBounds: {
        isMinorOrUnverified: p.isMinorOrUnverified,
        allowPublicShowcase: p.ageEffective.allowAdultCapabilities,
        allowSearchIndexing: p.ageEffective.allowAdultCapabilities,
        allowPublicSocialHandles: p.ageEffective.allowAdultCapabilities,
      },
    };
  }
}

export { canonicalPair };
