import { publicApiRequest } from "./public-api";

async function apiFetch<T>(
  path: string,
  options?: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    csrfToken?: string;
    body?: unknown;
  },
): Promise<T> {
  const res = await publicApiRequest<T>(path, {
    method: options?.method ?? "GET",
    csrfToken: options?.csrfToken,
    body: options?.body,
  });
  if (!res.ok) {
    throw new Error(res.error?.message ?? `Request failed (${res.status})`);
  }
  return res.data;
}

export interface ForumEmoticon {
  id?: string;
  key: string;
  shortcode: string;
  label: string;
  category: string;
  svgMarkup: string;
  sortOrder: number;
}

export interface ForumBoardSummary {
  id: string;
  groupId: string;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  visibility: string;
  postingPolicy: string;
  isStaffOnlyTopics: boolean;
  isReadOnly: boolean;
  isArchived: boolean;
  safetyNotice: string | null;
  topicsCount: number;
  repliesCount: number;
  lastTopicId: string | null;
  lastActivityAt: string | null;
  isSubscribed?: boolean;
  canCreateTopic?: boolean;
}

export interface ForumIndexGroup {
  id: string;
  groupKey: string;
  name: string;
  description: string;
  sortOrder: number;
  forums: ForumBoardSummary[];
}

export interface ForumTopicSummary {
  id: string;
  forumId: string;
  forumSlug?: string;
  forumName?: string;
  title: string;
  status: string;
  isPinned: boolean;
  isAnnouncement: boolean;
  isLocked: boolean;
  hasPoll: boolean;
  repliesCount: number;
  viewsCount: number;
  reactionsCount: number;
  lastActivityAt: string;
  createdAt: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
    staffBadge?: string | null;
  } | null;
}

export interface ForumAuthorSidebar {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  avatarMediaId?: string | null;
  staffBadge?: string | null;
  joinedAt: string;
  forumPostCount: number;
  signatureHtml: string | null;
  progression?: null;
  proSupporter?: null;
}

export interface ForumReplyItem {
  id: string;
  replyNumber: number;
  status: string;
  hiddenPlaceholder: string | null;
  sanitizedHtml: string | null;
  plainText: string | null;
  author: ForumAuthorSidebar | null;
  reactionsCount: number;
  editCount: number;
  editedAt: string | null;
  createdAt: string;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface ForumPollData {
  id: string;
  question: string;
  allowMultiple: boolean;
  closesAt: string | null;
  isClosed: boolean;
  totalVotes: number;
  viewerVotedOptionIds: string[];
  options: Array<{
    id: string;
    optionIndex: number;
    label: string;
    votesCount: number;
  }>;
}

export interface ForumThreadResponse {
  mergedIntoTopicId?: string;
  redirect?: string;
  group: { id: string; groupKey: string; name: string } | null;
  forum: {
    id: string;
    slug: string;
    name: string;
    isReadOnly: boolean;
    safetyNotice: string | null;
  };
  topic: {
    id: string;
    title: string;
    status: string;
    isPinned: boolean;
    isAnnouncement: boolean;
    isGlobalAnnouncement?: boolean;
    isLocked: boolean;
    hasPoll: boolean;
    sanitizedHtml: string;
    plainText: string;
    repliesCount: number;
    viewsCount: number;
    reactionsCount: number;
    editCount: number;
    editedAt: string | null;
    createdAt: string;
    isSubscribed: boolean;
    isFavorited: boolean;
    canReply: boolean;
    canEdit: boolean;
    canDelete: boolean;
    author: ForumAuthorSidebar | null;
  };
  poll: ForumPollData | null;
  replies: ForumReplyItem[];
  firstUnreadReplyId?: string | null;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ForumSignatureData {
  userId?: string;
  sanitizedHtml: string;
  plainText?: string;
  status: string;
  publishedRevisionNumber?: number;
  latestRevisionNumber?: number;
  updatedAt?: string;
}

export interface ForumSignatureRevisionData {
  id: string;
  revisionNumber: number;
  contentFormat: "rich_text" | "bbcode";
  rawSource: string;
  sanitizedHtml: string;
  plainText: string;
  charCount: number;
  lineCount: number;
  status: string;
}

export interface ForumDraftItem {
  id: string;
  draftKind: "topic" | "reply";
  forumId: string | null;
  topicId: string | null;
  title: string;
  contentFormat: string;
  rawSource: string;
  updatedAt: string;
}

export interface ForumSearchReplyHit {
  id: string;
  topicId: string;
  topicTitle: string;
  forumSlug: string;
  replyNumber: number;
  excerpt: string;
  authorUsername: string;
  createdAt: string;
}

export const forumsApi = {
  getIndex: () =>
    apiFetch<{
      groups: ForumIndexGroup[];
      statistics?: {
        totalBoards: number;
        totalTopics: number;
        totalReplies: number;
        activeTopicsLast24h: number;
      };
    }>("/forums"),

  getEmoticons: () => apiFetch<{ emoticons: ForumEmoticon[] }>("/forums/emoticons"),

  getRecent: (page = 1) =>
    apiFetch<{ topics: ForumTopicSummary[]; pagination: { page: number; limit: number } }>(
      `/forums/recent?page=${page}`,
    ),

  getUnanswered: (page = 1) =>
    apiFetch<{ topics: ForumTopicSummary[]; pagination: { page: number; limit: number } }>(
      `/forums/unanswered?page=${page}`,
    ),

  search: (params: { q: string; forumSlug?: string; author?: string; page?: number }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.forumSlug) qs.set("forumSlug", params.forumSlug);
    if (params.author) qs.set("authorUsername", params.author);
    if (params.page) qs.set("page", String(params.page));
    return apiFetch<{
      topics: ForumTopicSummary[];
      replies: ForumSearchReplyHit[];
      pagination: { page: number; limit: number };
    }>(`/forums/search?${qs.toString()}`);
  },

  getBoard: (slug: string, page = 1, sort = "latest_activity") =>
    apiFetch<{
      group: { id: string; groupKey: string; name: string } | null;
      forum: ForumBoardSummary & { isSubscribed: boolean; canCreateTopic: boolean };
      topics: ForumTopicSummary[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/forums/boards/${encodeURIComponent(slug)}?page=${page}&sort=${encodeURIComponent(sort)}`),

  getTopic: (topicId: string, page = 1, jump?: "latest" | "unread") => {
    const qs = new URLSearchParams({ page: String(page) });
    if (jump) qs.set("jump", jump);
    return apiFetch<ForumThreadResponse>(
      `/forums/topics/${encodeURIComponent(topicId)}?${qs.toString()}`,
    );
  },

  preview: (
    csrfToken: string,
    body: {
      contentFormat: "rich_text" | "bbcode";
      rawSource: string;
      mode?: "topic" | "reply" | "signature";
    },
  ) =>
    apiFetch<{
      sanitizedHtml: string;
      plainText: string;
      warnings: string[];
      unsupportedTags: string[];
    }>("/forums/preview", {
      method: "POST",
      csrfToken,
      body: {
        format: body.contentFormat,
        rawSource: body.rawSource,
        mode: body.mode,
      },
    }),

  createTopic: (
    csrfToken: string,
    forumSlug: string,
    body: {
      title: string;
      contentFormat: "rich_text" | "bbcode";
      rawSource: string;
      poll?: { question: string; options: string[]; allowMultiple?: boolean };
    },
  ) =>
    apiFetch<{ topicId: string; status: string }>(
      `/forums/boards/${encodeURIComponent(forumSlug)}/topics`,
      {
        method: "POST",
        csrfToken,
        body,
      },
    ),

  createReply: (
    csrfToken: string,
    topicId: string,
    body: {
      contentFormat: "rich_text" | "bbcode";
      rawSource: string;
      quotes?: Array<{
        sourceType: "topic" | "reply";
        sourceId: string;
        excerptText: string;
        quoteDepth?: number;
      }>;
    },
  ) =>
    apiFetch<{ replyId: string; replyNumber: number; status: string }>(
      `/forums/topics/${encodeURIComponent(topicId)}/replies`,
      {
        method: "POST",
        csrfToken,
        body,
      },
    ),

  deleteReply: (csrfToken: string, replyId: string) =>
    apiFetch<{ ok: boolean }>(`/forums/replies/${encodeURIComponent(replyId)}`, {
      method: "DELETE",
      csrfToken,
    }),

  votePoll: (csrfToken: string, topicId: string, optionIds: string[]) =>
    apiFetch<{ ok: boolean; totalVotes?: number }>(
      `/forums/topics/${encodeURIComponent(topicId)}/poll/vote`,
      {
        method: "POST",
        csrfToken,
        body: { optionIds },
      },
    ),

  toggleTopicSubscription: (csrfToken: string, topicId: string, subscribe: boolean) =>
    apiFetch<{ ok: boolean }>(`/forums/topics/${encodeURIComponent(topicId)}/subscribe`, {
      method: subscribe ? "POST" : "DELETE",
      csrfToken,
      body: subscribe ? { notifyMode: "instant" } : undefined,
    }),

  toggleTopicFavorite: (csrfToken: string, topicId: string, favorite: boolean) =>
    apiFetch<{ ok: boolean }>(`/forums/topics/${encodeURIComponent(topicId)}/favorite`, {
      method: favorite ? "POST" : "DELETE",
      csrfToken,
    }),

  toggleBoardSubscription: (csrfToken: string, slug: string, subscribe: boolean) =>
    apiFetch<{ ok: boolean }>(`/forums/boards/${encodeURIComponent(slug)}/subscribe`, {
      method: subscribe ? "POST" : "DELETE",
      csrfToken,
      body: subscribe ? { notifyMode: "instant" } : undefined,
    }),

  getMySignature: () =>
    apiFetch<{
      signature: ForumSignatureData | null;
      latestRevision: ForumSignatureRevisionData | null;
    }>("/forums/me/signature"),

  saveMySignature: (
    csrfToken: string,
    body: { contentFormat: "rich_text" | "bbcode"; rawSource: string },
  ) =>
    apiFetch<{ status: string; revisionNumber?: number }>("/forums/me/signature", {
      method: "PUT",
      csrfToken,
      body,
    }),

  getMyTopics: (tab: "topics" | "replies" | "subscribed" | "favorites" = "topics") => {
    const apiTab = tab === "topics" ? "created" : tab === "replies" ? "participated" : tab;
    return apiFetch<{ topics: ForumTopicSummary[] }>(
      `/forums/me/activity?tab=${encodeURIComponent(apiTab)}`,
    );
  },

  getDrafts: () => apiFetch<{ drafts: ForumDraftItem[] }>("/forums/drafts"),

  saveDraft: (
    csrfToken: string,
    body: {
      draftKind: "topic" | "reply";
      forumId?: string;
      topicId?: string;
      title?: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
    },
  ) =>
    apiFetch<{ draft: ForumDraftItem }>("/forums/drafts", {
      method: "POST",
      csrfToken,
      body,
    }),

  reportContent: (
    csrfToken: string,
    body: {
      targetType: "forum_topic" | "forum_reply" | "forum_signature";
      targetId: string;
      reasonCode: string;
      details?: string;
    },
  ) =>
    apiFetch<{ ok: boolean; reportId: string }>("/forums/reports", {
      method: "POST",
      csrfToken,
      body,
    }),

  // Admin 14-view endpoints
  adminOverview: () => apiFetch<{ overview: Record<string, number> }>("/admin/forums/overview"),
  adminBoards: () =>
    apiFetch<{ groups: ForumIndexGroup[]; forums: ForumBoardSummary[] }>("/admin/forums/boards"),
  adminTopics: (filter = "all") =>
    apiFetch<{
      topics: Array<{
        id: string;
        title: string;
        status: string;
        isPinned: boolean;
        isLocked: boolean;
        repliesCount: number;
        createdAt: string;
      }>;
    }>(`/admin/forums/topics?filter=${encodeURIComponent(filter)}`),
  adminReplies: (filter = "all") =>
    apiFetch<{
      replies: Array<{
        id: string;
        topicId: string;
        status: string;
        replyNumber: number;
        createdAt: string;
      }>;
    }>(`/admin/forums/replies?filter=${encodeURIComponent(filter)}`),
  adminTopicAction: (
    csrfToken: string,
    topicId: string,
    body: { action: string; reason: string; targetForumId?: string },
  ) =>
    apiFetch<{ ok: boolean }>(`/admin/forums/topics/${encodeURIComponent(topicId)}/action`, {
      method: "POST",
      csrfToken,
      body,
    }),
  adminReports: () =>
    apiFetch<{
      reports: Array<{
        id: string;
        targetResourceType: string;
        targetResourceId: string;
        reasonCategory: string;
        status: string;
        createdAt: string;
      }>;
    }>("/admin/forums/reports"),
  adminSignatures: () =>
    apiFetch<{
      signatures: Array<{
        userId: string;
        username?: string;
        status: string;
        plainText: string;
        updatedAt: string;
      }>;
    }>("/admin/forums/signatures"),
  adminAnalytics: () =>
    apiFetch<{
      topBoards: Array<{
        id: string;
        slug: string;
        name: string;
        topicsCount: number;
        repliesCount: number;
      }>;
      unansweredTopicsCount: number;
    }>("/admin/forums/analytics"),
  adminAuditLog: () =>
    apiFetch<{
      logs: Array<{
        id: string;
        actionType: string;
        targetType: string;
        targetId: string;
        reason: string;
        createdAt: string;
      }>;
    }>("/admin/forums/logs"),
  adminEmoticons: () => apiFetch<{ emoticons: ForumEmoticon[] }>("/forums/emoticons"),
};
