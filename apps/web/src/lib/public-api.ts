/**
 * Same-origin Phase 3 Public Platform & Social API client for `apps/web`.
 * Uses `/api/*` rewritten by Next.js to NestJS `/v1/*` with HttpOnly session cookies
 * and explicit `X-CSRF-Token` headers sourced strictly from live in-memory session state.
 */

export interface PublicApiErrorPayload {
  code: string;
  message: string;
  requestId?: string;
}

export type PublicApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: PublicApiErrorPayload };

export async function publicApiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    csrfToken?: string | null;
  } = {},
): Promise<PublicApiResult<T>> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.csrfToken) {
    headers["X-CSRF-Token"] = options.csrfToken;
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers,
      cache: "no-store",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: {
        code: "NETWORK_UNAVAILABLE",
        message: "Unable to reach the server. Please try again in a moment.",
      },
    };
  }

  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }

  if (res.ok) {
    return { ok: true, status: res.status, data: parsed as T };
  }

  const errObj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
  const nested = (
    errObj.error && typeof errObj.error === "object" ? errObj.error : errObj
  ) as Record<string, unknown>;

  return {
    ok: false,
    status: res.status,
    error: {
      code: typeof nested.code === "string" ? nested.code : `HTTP_${res.status}`,
      message:
        typeof nested.message === "string"
          ? nested.message
          : "Request failed. Please check your input and try again.",
      requestId: typeof nested.requestId === "string" ? nested.requestId : undefined,
    },
  };
}

export interface DirectoryMemberCard {
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  avatarMediaId: string | null;
  avatarUrl: string | null;
  memberSince: string;
}

export interface LandingShowcasesResponse {
  topProSupporters: {
    slots: number;
    phase10Pending: boolean;
    title?: string;
    statusLabel: string;
    items: Array<{
      rank: number;
      userId?: string;
      username: string | null;
      displayName: string;
      avatarUrl: string | null;
      isAnonymous?: boolean;
      hasProBadge?: boolean;
      highestMilestoneSlug?: string | null;
      highestMilestoneName?: string | null;
      recognizedUsdMinor?: number | null;
    }>;
  };
  newMembers: {
    slots: number;
    windowDays: number;
    items: DirectoryMemberCard[];
  };
}

export interface PublicProfileResponse {
  user: {
    id: string;
    username: string;
    displayName: string;
    memberSince: string;
    accountStatus: string;
  };
  profile: {
    headline: string | null;
    mood: string | null;
    personalQuote: string | null;
    aboutMe: string | null;
    whoIdLikeToMeet: string | null;
    avatarMediaId: string | null;
    avatarUrl: string | null;
    bannerMediaId: string | null;
    bannerUrl: string | null;
    profileViewCount: number | null;
    isOnline: boolean | null;
    lastOnlineAt: string | null;
    sections: Array<{ sectionKey: string; bodyText: string }>;
    socialHandles: Array<{
      platform: "instagram" | "tiktok" | "discord";
      handleValue: string;
      canonicalUrl: string | null;
    }>;
    searchEngineIndexingAllowed: boolean;
  };
  social: {
    friendsCount: number;
    friendsListVisible: boolean;
    mutualFriendsCount: number | null;
    topFriends: Array<{
      position: number;
      userId: string;
      username: string;
      displayName: string;
      avatarMediaId: string | null;
      avatarUrl: string | null;
    }>;
  };
  viewerRelation: {
    isAuthenticated: boolean;
    isOwner: boolean;
    friendStatus: "none" | "outgoing_pending" | "incoming_pending" | "friends";
    pendingRequestId: string | null;
    isFavorite: boolean;
    canSendPrivateMail?: boolean;
    canStartInstantMessage?: boolean;
    canInviteToGroup?: boolean;
    canInviteToCommunity?: boolean;
    restrictionReasonCode?: string | null;
  };
  ownerModerationStatus: {
    latestRevisionStatus: string | null;
    latestRevisionNumber: number;
    publishedRevisionNumber: number;
    hasPendingAvatar: boolean;
    hasPendingBanner: boolean;
  } | null;
  progression?: {
    visible: boolean;
    totalXp: number;
    currentLevel: number;
    levelFloorXp: number;
    nextLevelXp: number;
    remainingXp: number;
    progressPercent: number;
    achievementsEarnedCount: number;
    rank: {
      rankKey: string;
      name: string;
      unlockSummary: string;
      colorHex: string;
      artworkUrl: string | null;
      featuredBadgeSlots: number;
    } | null;
    featuredAchievements: Array<{
      id: string;
      slug: string;
      name: string;
      description: string;
      rarityTier: string;
      category: string;
      position: number;
      artworkUrl: string | null;
      earnedAt: string;
    }>;
  } | null;
  futureSlots: Record<string, { available: boolean; plannedPhase: string; label: string }>;
}

export interface PrivacySettingsDto {
  profileVisibility: "public" | "members_only" | "friends_only" | "private";
  discoverableInBrowse: boolean;
  discoverableInSearch: boolean;
  friendRequestPolicy: "everyone" | "friends_of_friends" | "none";
  friendsListVisibility: "public" | "members_only" | "friends_only" | "private";
  showOnlineStatus: boolean;
  showLastOnline: boolean;
  showViewCounter: boolean;
  showcaseEligible: boolean;
  searchEngineIndexingAllowed: boolean;
  socialHandlesPublic: boolean;
  privateMailPolicy?: "everyone" | "friends_only" | "none";
  instantMessagePolicy?: "everyone" | "friends_only" | "none";
  messageRequestPolicy?: "everyone" | "friends_of_friends" | "none";
  groupChatInvitePolicy?: "everyone" | "friends_only" | "none";
  communityInvitePolicy?: "everyone" | "friends_only" | "none";
  readReceiptsEnabled?: boolean;
  typingIndicatorsEnabled?: boolean;
  progressionVisibility?: "public" | "members_only" | "friends_only" | "private";
  leaderboardOptIn?: boolean;
  showAchievementsOnProfile?: boolean;
  agePolicyBounds: {
    isMinorOrUnverified: boolean;
    allowPublicShowcase: boolean;
    allowSearchIndexing: boolean;
    allowPublicSocialHandles: boolean;
  };
}

export interface MyProfileResponse {
  user: {
    id: string;
    username: string;
    displayName: string;
    accountStatus: string;
    memberSince: string;
  };
  published: {
    headline: string | null;
    mood: string | null;
    personalQuote: string | null;
    aboutMe: string | null;
    whoIdLikeToMeet: string | null;
    avatarMediaId: string | null;
    avatarUrl: string | null;
    bannerMediaId: string | null;
    bannerUrl: string | null;
    publishedRevisionNumber: number;
    latestRevisionNumber: number;
    profileCompletedAt: string | null;
    sections: Array<{ sectionKey: string; bodyText: string }>;
    socialHandles: Array<{
      platform: "instagram" | "tiktok" | "discord";
      handleValue: string;
      canonicalUrl: string | null;
    }>;
  };
  pendingMedia: {
    avatar: { mediaId: string; uploadState: string } | null;
    banner: { mediaId: string; uploadState: string } | null;
  };
  recentRevisions: Array<{
    id: string;
    revisionNumber: number;
    status: string;
    moderationItemId: string | null;
    createdAt: string;
    publishedAt: string | null;
  }>;
  privacy: PrivacySettingsDto;
}

export interface FriendsOverviewResponse {
  friends: Array<{
    userId: string;
    username: string;
    displayName: string;
    avatarMediaId: string | null;
    avatarUrl: string | null;
    headline: string | null;
    friendsSince: string;
  }>;
  incomingRequests: Array<{
    requestId: string;
    userId: string;
    username: string;
    displayName: string;
    avatarMediaId: string | null;
    avatarUrl: string | null;
    createdAt: string;
  }>;
  outgoingRequests: Array<{
    requestId: string;
    userId: string;
    username: string;
    displayName: string;
    avatarMediaId: string | null;
    avatarUrl: string | null;
    createdAt: string;
  }>;
  topFriends: Array<{
    position: number;
    userId: string;
    username: string;
    displayName: string;
    avatarMediaId: string | null;
    avatarUrl: string | null;
  }>;
}

export interface PaginatedMembersResponse {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  sort?: "newest" | "recently_active";
  q?: string;
  items: DirectoryMemberCard[];
}

export interface MediaAccessResponse {
  mediaId: string;
  variant: string;
  url: string;
  expiresInSeconds: number;
}
