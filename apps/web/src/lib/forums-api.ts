import { publicApiRequest } from "./public-api";

async function apiFetch<T>(
  path: string,
  options?: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    csrfToken?: string;
    body?: string;
  },
): Promise<T> {
  const res = await publicApiRequest<T>(path, {
    method: options?.method ?? "GET",
    csrfToken: options?.csrfToken,
    body: options?.body ? JSON.parse(options.body) : undefined,
  });
  if (!res.ok) {
    throw new Error(res.error?.message ?? `Request failed (${res.status})`);
  }
  return res.data;
}

export interface ForumEmoticon {
  id: string;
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
    avatarUrl: string | null;
    staffBadge: string | null;
  } | null;
}

export interface ForumAuthorSidebar {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  staffBadge: string | null;
  joinedAt: string;
  forumPostCount: number;
  signatureHtml: string | null;
  progression: null;
  proSupporter: null;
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
  canEdit: boolean;
  canDelete: boolean;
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
    canEdit: boolean;
    canDelete: boolean;
    author: ForumAuthorSidebar | null;
  };
  poll: ForumPollData | null;
  replies: ForumReplyItem[];
  pagination: {
    page: number;
    limit: number;
    totalReplies: number;
    totalPages: number;
  };
  viewerState: {
    isSubscribed: boolean;
    isFavorited: boolean;
    hideSignatures: boolean;
  };
}

export interface ForumSignatureData {
  id: string;
  bodyFormat: string;
  rawSource: string;
  sanitizedHtml: string;
  status: string;
  isEnabled: boolean;
  charCount: number;
  lineCount: number;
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

export const forumsApi = {
  getIndex: () => apiFetch<{ groups: ForumIndexGroup[] }>("/v1/forums"),

  getEmoticons: () => apiFetch<{ emoticons: ForumEmoticon[] }>("/v1/forums/emoticons"),

  getRecent: (page = 1) =>
    apiFetch<{ topics: ForumTopicSummary[]; pagination: { page: number; totalPages: number } }>(
      `/v1/forums/recent?page=${page}`,
    ),

  getUnanswered: (page = 1) =>
    apiFetch<{ topics: ForumTopicSummary[]; pagination: { page: number; totalPages: number } }>(
      `/v1/forums/unanswered?page=${page}`,
    ),

  search: (params: { q: string; forumSlug?: string; author?: string; page?: number }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.forumSlug) qs.set("forumSlug", params.forumSlug);
    if (params.author) qs.set("author", params.author);
    if (params.page) qs.set("page", String(params.page));
    return apiFetch<{
      results: Array<{
        resultType: "topic" | "reply";
        topicId: string;
        replyId: string | null;
        replyNumber: number | null;
        forumSlug: string;
        forumName: string;
        title: string;
        excerpt: string;
        authorUsername: string;
        createdAt: string;
      }>;
      pagination: { page: number; totalPages: number };
    }>(`/v1/forums/search?${qs.toString()}`);
  },

  getBoard: (slug: string, page = 1, sort = "latest_activity") =>
    apiFetch<{
      group: { id: string; groupKey: string; name: string } | null;
      forum: ForumBoardSummary;
      canCreateTopic: boolean;
      isSubscribed: boolean;
      topics: ForumTopicSummary[];
      pagination: { page: number; totalPages: number; totalTopics: number };
    }>(
      `/v1/forums/boards/${encodeURIComponent(slug)}?page=${page}&sort=${encodeURIComponent(sort)}`,
    ),

  getTopic: (topicId: string, page = 1, jump?: "latest" | "unread") => {
    const qs = new URLSearchParams({ page: String(page) });
    if (jump) qs.set("jump", jump);
    return apiFetch<ForumThreadResponse>(
      `/v1/forums/topics/${encodeURIComponent(topicId)}?${qs.toString()}`,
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
    }>("/v1/forums/preview", {
      method: "POST",
      csrfToken,
      body: JSON.stringify(body),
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
      `/v1/forums/boards/${encodeURIComponent(forumSlug)}/topics`,
      {
        method: "POST",
        csrfToken,
        body: JSON.stringify(body),
      },
    ),

  createReply: (
    csrfToken: string,
    topicId: string,
    body: {
      contentFormat: "rich_text" | "bbcode";
      rawSource: string;
      quotes?: Array<{ sourceType: "topic" | "reply"; sourceId: string; quoteIndex: number }>;
    },
  ) =>
    apiFetch<{ replyId: string; replyNumber: number; status: string }>(
      `/v1/forums/topics/${encodeURIComponent(topicId)}/replies`,
      {
        method: "POST",
        csrfToken,
        body: JSON.stringify(body),
      },
    ),

  deleteReply: (csrfToken: string, replyId: string) =>
    apiFetch<{ ok: boolean }>(`/v1/forums/replies/${encodeURIComponent(replyId)}`, {
      method: "DELETE",
      csrfToken,
    }),

  votePoll: (csrfToken: string, topicId: string, optionIds: string[]) =>
    apiFetch<{ ok: boolean; totalVotes: number }>(
      `/v1/forums/topics/${encodeURIComponent(topicId)}/poll/vote`,
      {
        method: "POST",
        csrfToken,
        body: JSON.stringify({ optionIds }),
      },
    ),

  toggleTopicSubscription: (csrfToken: string, topicId: string, subscribe: boolean) =>
    apiFetch<{ ok: boolean }>(`/v1/forums/topics/${encodeURIComponent(topicId)}/subscribe`, {
      method: subscribe ? "POST" : "DELETE",
      csrfToken,
      body: subscribe ? JSON.stringify({ notifyMode: "instant" }) : undefined,
    }),

  toggleTopicFavorite: (csrfToken: string, topicId: string, favorite: boolean) =>
    apiFetch<{ ok: boolean }>(`/v1/forums/topics/${encodeURIComponent(topicId)}/favorite`, {
      method: favorite ? "POST" : "DELETE",
      csrfToken,
    }),

  toggleBoardSubscription: (csrfToken: string, slug: string, subscribe: boolean) =>
    apiFetch<{ ok: boolean }>(`/v1/forums/boards/${encodeURIComponent(slug)}/subscribe`, {
      method: subscribe ? "POST" : "DELETE",
      csrfToken,
      body: subscribe ? JSON.stringify({ notifyMode: "instant" }) : undefined,
    }),

  getMySignature: () =>
    apiFetch<{ signature: ForumSignatureData | null }>("/v1/forums/me/signature"),

  saveMySignature: (
    csrfToken: string,
    body: { contentFormat: "rich_text" | "bbcode"; rawSource: string; isEnabled: boolean },
  ) =>
    apiFetch<{ signatureId: string; status: string }>("/v1/forums/me/signature", {
      method: "PUT",
      csrfToken,
      body: JSON.stringify(body),
    }),

  getMyTopics: (tab: "topics" | "replies" | "subscribed" | "favorites" = "topics") =>
    apiFetch<{ topics: ForumTopicSummary[] }>(`/v1/forums/me/topics?tab=${tab}`),

  getDrafts: () => apiFetch<{ drafts: ForumDraftItem[] }>("/v1/forums/drafts"),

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
    apiFetch<{ draft: ForumDraftItem }>("/v1/forums/drafts", {
      method: "POST",
      csrfToken,
      body: JSON.stringify(body),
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
    apiFetch<{ ok: boolean; reportId: string }>("/v1/forums/reports", {
      method: "POST",
      csrfToken,
      body: JSON.stringify(body),
    }),

  // Admin 14-view endpoints
  adminOverview: () => apiFetch<{ overview: Record<string, number> }>("/v1/admin/forums/overview"),
  adminBoards: () =>
    apiFetch<{ groups: ForumIndexGroup[]; forums: ForumBoardSummary[] }>("/v1/admin/forums/boards"),
  adminQueue: () =>
    apiFetch<{
      topics: Array<{ id: string; title: string; status: string; createdAt: string }>;
      replies: Array<{ id: string; topicId: string; status: string; createdAt: string }>;
      signatures: Array<{ id: string; userId: string; status: string; updatedAt: string }>;
    }>("/v1/admin/forums/queue"),
  adminTopics: () =>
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
    }>("/v1/admin/forums/topics"),
  adminTopicAction: (
    csrfToken: string,
    topicId: string,
    body: { action: string; reason: string; targetForumId?: string },
  ) =>
    apiFetch<{ ok: boolean }>(`/v1/admin/forums/topics/${encodeURIComponent(topicId)}/action`, {
      method: "POST",
      csrfToken,
      body: JSON.stringify(body),
    }),
  adminAuditLog: () =>
    apiFetch<{
      actions: Array<{
        id: string;
        actionType: string;
        targetType: string;
        targetId: string;
        reason: string;
        createdAt: string;
      }>;
    }>("/v1/admin/forums/audit"),
  adminEmoticons: () => apiFetch<{ emoticons: ForumEmoticon[] }>("/v1/admin/forums/emoticons"),
};
