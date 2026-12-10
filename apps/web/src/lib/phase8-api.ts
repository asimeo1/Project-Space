import { publicApiRequest, type PublicApiResult } from "./public-api";

export interface UnreadCountsResponse {
  privateMailUnread: number;
  instantMessageUnread: number;
  messageRequestsCount: number;
  pendingGroupInvites: number;
  totalUnread: number;
}

export interface ConversationPeerSummary {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: string;
  presence?: "online" | "away" | "offline";
}

export interface MailFolderItem {
  conversationId: string;
  subject: string;
  folder: string;
  requestState: string;
  unreadCount: number;
  messageCount: number;
  lastMessageAt: string | null;
  lastSeq: number;
  status: string;
  participants: ConversationPeerSummary[];
}

export interface ConversationListItem {
  conversationId: string;
  kind: "private_mail" | "direct_im" | "group_chat" | "community_chat";
  title: string | null;
  subject: string | null;
  folder: string;
  requestState: string;
  unreadCount: number;
  lastMessageSeq: number;
  lastMessageAt: string | null;
  status: string;
  myRole: string;
  communityId: string | null;
  participants: ConversationPeerSummary[];
}

export interface ConversationMessageAttachment {
  mediaId: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  accessUrl: string | null;
  status: string;
}

export interface ConversationMessageItem {
  id: string;
  conversationId: string;
  seq: number;
  senderUserId: string;
  senderUsername: string | null;
  senderDisplayName: string | null;
  senderAvatarUrl: string | null;
  status: string;
  bodyText: string | null;
  placeholder: string | null;
  isSenderBlocked: boolean;
  attachments: ConversationMessageAttachment[];
  createdAt: string;
}

export interface MessageDraftItem {
  id: string;
  recipientUserId: string | null;
  conversationId: string | null;
  subject: string | null;
  bodyText: string;
  updatedAt: string;
}

export interface GroupInvitationItem {
  id: string;
  conversationId: string;
  conversationTitle: string | null;
  inviterUsername: string;
  inviterDisplayName: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface RealtimeTicketResponse {
  ticket: string;
  expiresAt: string;
  wsOrigin: string;
  wsPath: string;
}

export interface CommunityCategoryItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface CommunityThemeConfigDto {
  backgroundColor?: string;
  headerColor?: string;
  accentColor?: string;
  textColor?: string;
  borderColor?: string;
  borderStyle?: "solid" | "double" | "ridge" | "dashed";
}

export interface CommunitySummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  membershipModel: "public_open" | "approval_required" | "private_invite_only";
  status: string;
  memberCount: number;
  discussionCount: number;
  categorySlug: string | null;
  categoryName: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  themeConfig: CommunityThemeConfigDto;
  createdAt: string;
}

export interface CommunityDetailResponse {
  community: CommunitySummary & {
    rulesText: string;
    welcomeText: string;
    discussionForumId: string | null;
    chatConversationId: string | null;
    ownerUserId: string;
    latestRevisionStatus: string | null;
  };
  viewerMembership: {
    status: "none" | "active" | "pending_request" | "banned";
    role: "owner" | "admin" | "moderator" | "member" | null;
    canManage: boolean;
    canModerate: boolean;
    canPost: boolean;
  };
}

export interface CommunityEligibilityResponse {
  eligible: boolean;
  eligibilityMode: string;
  reasons: string[];
  policySummary: {
    minAccountAgeDays: number;
    maxOwnedCommunitiesPerUser: number;
    currentOwnedCount: number;
    phase9ProgressionRequired: boolean;
  };
}

export interface CommunityMemberItem {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: "owner" | "admin" | "moderator" | "member";
  joinedAt: string;
}

export interface CommunityAnnouncementItem {
  id: string;
  title: string;
  sanitizedHtml: string;
  plainText: string;
  isPinned: boolean;
  status: string;
  authorUsername: string;
  authorDisplayName: string;
  publishedAt: string | null;
  createdAt: string;
}

export interface CommunityActivityItem {
  id: string;
  eventType: string;
  summaryText: string;
  actorUsername: string | null;
  createdAt: string;
}

export interface CommunityInvitationItem {
  id: string;
  communityId: string;
  communitySlug: string;
  communityName: string;
  inviterUsername: string;
  inviterDisplayName: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface CommunityDiscussionTopic {
  id: string;
  title: string;
  status: string;
  isPinned: boolean;
  isLocked: boolean;
  repliesCount: number;
  sanitizedHtml?: string;
  plainText?: string;
  authorUsername: string;
  authorDisplayName: string;
  lastActivityAt: string;
  createdAt: string;
}

export interface CommunityDiscussionReply {
  id: string;
  replyNumber: number;
  status: string;
  sanitizedHtml: string;
  plainText: string;
  authorUsername: string;
  authorDisplayName: string;
  createdAt: string;
}

type RawRec = Record<string, unknown>;

function mapPeer(p: RawRec): ConversationPeerSummary {
  return {
    userId: String(p.userId ?? ""),
    username: String(p.username ?? ""),
    displayName: String(p.displayName ?? p.username ?? ""),
    avatarUrl: (p.avatarUrl as string | null | undefined) ?? null,
    role: String(p.role ?? "member"),
    presence: (p.presence as "online" | "away" | "offline" | undefined) ?? undefined,
  };
}

function mapConversationSummary(r: RawRec): ConversationListItem {
  const id = String(r.conversationId ?? r.id ?? "");
  const kind = (r.kind ?? r.type ?? "direct_im") as ConversationListItem["kind"];
  const participants = Array.isArray(r.participants)
    ? (r.participants as RawRec[]).map(mapPeer)
    : [];
  return {
    conversationId: id,
    kind,
    title: (r.title as string | null | undefined) ?? null,
    subject: (r.subject as string | null | undefined) ?? null,
    folder: String(r.folder ?? "inbox"),
    requestState: String(r.requestState ?? (r.folder === "requests" ? "pending" : "accepted")),
    unreadCount: Number(r.unreadCount ?? 0),
    lastMessageSeq: Number(r.lastMessageSeq ?? r.lastSeq ?? 0),
    lastMessageAt: (r.lastMessageAt as string | null | undefined) ?? null,
    status: String(r.status ?? "active"),
    myRole: String(r.myRole ?? "member"),
    communityId: (r.communityId as string | null | undefined) ?? null,
    participants,
  };
}

function mapMailFolderItem(r: RawRec): MailFolderItem {
  const conv = mapConversationSummary(r);
  return {
    conversationId: conv.conversationId,
    subject: conv.subject || "(No subject)",
    folder: conv.folder,
    requestState: conv.requestState,
    unreadCount: conv.unreadCount,
    messageCount: Number(r.messageCount ?? 0),
    lastMessageAt: conv.lastMessageAt,
    lastSeq: conv.lastMessageSeq,
    status: conv.status,
    participants: conv.participants,
  };
}

function mapMessageItem(m: RawRec, fallbackConvId = ""): ConversationMessageItem {
  const rawBody = (m.bodyText ?? m.body ?? null) as string | null;
  const redacted = Boolean(m.redacted);
  const rawAttachments = Array.isArray(m.attachments) ? (m.attachments as RawRec[]) : [];
  return {
    id: String(m.id ?? ""),
    conversationId: String(m.conversationId ?? fallbackConvId),
    seq: Number(m.seq ?? 0),
    senderUserId: String(m.senderUserId ?? ""),
    senderUsername: (m.senderUsername as string | null | undefined) ?? null,
    senderDisplayName: (m.senderDisplayName as string | null | undefined) ?? null,
    senderAvatarUrl: (m.senderAvatarUrl as string | null | undefined) ?? null,
    status: String(m.status ?? "approved"),
    bodyText: redacted ? null : rawBody,
    placeholder: (m.placeholder as string | null | undefined) ?? (redacted ? rawBody : null),
    isSenderBlocked:
      Boolean(m.isSenderBlocked) || (redacted && Boolean(rawBody?.includes("Blocked"))),
    attachments: rawAttachments.map((a) => {
      const mediaId = String(a.mediaId ?? a.mediaObjectId ?? "");
      const status = String(a.status ?? "approved");
      return {
        mediaId,
        mimeType: String(a.mimeType ?? "image/jpeg"),
        width: (a.width as number | null | undefined) ?? null,
        height: (a.height as number | null | undefined) ?? null,
        accessUrl:
          (a.accessUrl as string | null | undefined) ??
          (mediaId && status === "approved"
            ? `/api/media/${encodeURIComponent(mediaId)}/content?variant=display`
            : null),
        status,
      };
    }),
    createdAt: String(m.createdAt ?? new Date().toISOString()),
  };
}

export const phase8Api = {
  // ── Realtime Ticket ───────────────────────────────────────────────────────
  issueRealtimeTicket: async (
    csrfToken: string,
  ): Promise<PublicApiResult<RealtimeTicketResponse>> => {
    const res = await publicApiRequest<RawRec>("/realtime/ticket", {
      method: "POST",
      csrfToken,
    });
    if (!res.ok) return res;
    return {
      ok: true,
      status: res.status,
      data: {
        ticket: String(res.data.ticket ?? ""),
        expiresAt: String(res.data.expiresAt ?? new Date(Date.now() + 30_000).toISOString()),
        wsOrigin: String(res.data.wsOrigin ?? "http://127.0.0.1:3001"),
        wsPath: String(res.data.wsPath ?? "/socket.io"),
      },
    };
  },

  // ── Unread & Private Mail ─────────────────────────────────────────────────
  getUnreadCounts: async (): Promise<PublicApiResult<UnreadCountsResponse>> => {
    const res = await publicApiRequest<RawRec>("/messages/unread-counts");
    if (!res.ok) return res;
    return {
      ok: true,
      status: res.status,
      data: {
        privateMailUnread: Number(res.data.privateMailUnread ?? res.data.unreadPrivateMail ?? 0),
        instantMessageUnread: Number(
          res.data.instantMessageUnread ?? res.data.unreadInstantMessages ?? 0,
        ),
        messageRequestsCount: Number(res.data.messageRequestsCount ?? res.data.unreadRequests ?? 0),
        pendingGroupInvites: Number(
          res.data.pendingGroupInvites ?? res.data.pendingGroupInvitations ?? 0,
        ),
        totalUnread: Number(res.data.totalUnread ?? 0),
      },
    };
  },

  listMail: async (
    folder: "inbox" | "sent" | "requests" | "archived",
    page = 1,
    pageSize = 20,
  ): Promise<
    PublicApiResult<{ items: MailFolderItem[]; page: number; pageSize: number; total: number }>
  > => {
    const res = await publicApiRequest<RawRec>(
      `/messages/mail?folder=${encodeURIComponent(folder)}&page=${page}&pageSize=${pageSize}`,
    );
    if (!res.ok) return res;
    const rawItems = Array.isArray(res.data.items) ? (res.data.items as RawRec[]) : [];
    return {
      ok: true,
      status: res.status,
      data: {
        items: rawItems.map(mapMailFolderItem),
        page: Number(res.data.page ?? page),
        pageSize: Number(res.data.pageSize ?? pageSize),
        total: Number(res.data.total ?? rawItems.length),
      },
    };
  },

  composeMail: (
    body: {
      recipientUserId?: string;
      recipientUsername?: string;
      subject: string;
      body: string;
      attachmentMediaIds?: string[];
      clientIdempotencyKey?: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{
      conversationId: string;
      messageId: string;
      seq: number;
      moderationStatus: string;
    }>("/messages/mail", { method: "POST", body, csrfToken }),

  getMailThread: async (
    conversationId: string,
    opts?: { beforeSeq?: number; afterSeq?: number },
  ): Promise<
    PublicApiResult<{
      conversation: ConversationListItem;
      messages: ConversationMessageItem[];
      hasMore: boolean;
    }>
  > => {
    const q = new URLSearchParams();
    if (opts?.beforeSeq) q.set("beforeSeq", String(opts.beforeSeq));
    if (opts?.afterSeq) q.set("afterSeq", String(opts.afterSeq));
    const qs = q.toString();
    const res = await publicApiRequest<RawRec>(
      `/messages/mail/${encodeURIComponent(conversationId)}${qs ? `?${qs}` : ""}`,
    );
    if (!res.ok) return res;
    const rawConv = (res.data.conversation ?? {}) as RawRec;
    const rawMsgs = Array.isArray(res.data.messages)
      ? (res.data.messages as RawRec[])
      : Array.isArray(res.data.items)
        ? (res.data.items as RawRec[])
        : [];
    return {
      ok: true,
      status: res.status,
      data: {
        conversation: mapConversationSummary(rawConv),
        messages: rawMsgs.map((m) => mapMessageItem(m, conversationId)),
        hasMore: Boolean(res.data.hasMore),
      },
    };
  },

  replyMail: (
    conversationId: string,
    body: { body: string; attachmentMediaIds?: string[]; clientIdempotencyKey?: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ messageId: string; seq: number; moderationStatus: string }>(
      `/messages/mail/${encodeURIComponent(conversationId)}/replies`,
      { method: "POST", body, csrfToken },
    ),

  markMailRead: (
    conversationId: string,
    body: { readSeq?: number; markUnread?: boolean },
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(`/messages/mail/${encodeURIComponent(conversationId)}/read`, {
      method: "POST",
      body,
      csrfToken,
    }),

  updateMailFolder: (
    conversationId: string,
    action: "archive" | "unarchive" | "accept_request" | "decline_request",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/messages/mail/${encodeURIComponent(conversationId)}/folder`,
      { method: "POST", body: { action }, csrfToken },
    ),

  deleteMyMailCopy: (conversationId: string, csrfToken: string, messageId?: string) =>
    publicApiRequest<{ ok: boolean; scope: string }>(
      `/messages/mail/${encodeURIComponent(conversationId)}/my-copy${
        messageId ? `?messageId=${encodeURIComponent(messageId)}` : ""
      }`,
      { method: "DELETE", csrfToken },
    ),

  listDrafts: () => publicApiRequest<{ items: MessageDraftItem[] }>("/messages/drafts"),

  saveDraft: (
    body: {
      draftId?: string;
      recipientUserId?: string;
      conversationId?: string;
      subject?: string;
      body: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{ draftId: string; updatedAt: string }>("/messages/drafts", {
      method: "POST",
      body,
      csrfToken,
    }),

  deleteDraft: (draftId: string, csrfToken: string) =>
    publicApiRequest<{ ok: boolean }>(`/messages/drafts/${encodeURIComponent(draftId)}`, {
      method: "DELETE",
      csrfToken,
    }),

  reportMessaging: (
    body: {
      resourceType: "message" | "conversation" | "group_chat";
      conversationId: string;
      messageId?: string;
      category: string;
      reasonText: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{ reportId: string; caseRef: string }>("/messages/reports", {
      method: "POST",
      body,
      csrfToken,
    }),

  // ── Instant Messenger & Group Chats ───────────────────────────────────────
  listConversations: async (
    filter: "inbox" | "requests" | "archived" = "inbox",
    limit = 50,
  ): Promise<PublicApiResult<{ items: ConversationListItem[] }>> => {
    const res = await publicApiRequest<RawRec>(
      `/conversations?filter=${encodeURIComponent(filter)}&limit=${limit}`,
    );
    if (!res.ok) return res;
    const rawItems = Array.isArray(res.data.items) ? (res.data.items as RawRec[]) : [];
    return { ok: true, status: res.status, data: { items: rawItems.map(mapConversationSummary) } };
  },

  openDirectConversation: (
    body: { targetUserId?: string; targetUsername?: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ conversationId: string; created: boolean; requestState: string }>(
      "/conversations/direct",
      { method: "POST", body, csrfToken },
    ),

  createGroupChat: (
    body: { title: string; inviteUserIds?: string[]; inviteUsernames?: string[] },
    csrfToken: string,
  ) =>
    publicApiRequest<{
      conversationId: string;
      moderationStatus: string;
      invitationsSent: number;
    }>("/conversations/group", { method: "POST", body, csrfToken }),

  listGroupInvitations: () =>
    publicApiRequest<{ items: GroupInvitationItem[] }>("/conversations/invitations"),

  respondGroupInvitation: (
    invitationId: string,
    decision: "accept" | "decline",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean; conversationId?: string }>(
      `/conversations/invitations/${encodeURIComponent(invitationId)}/respond`,
      { method: "POST", body: { decision }, csrfToken },
    ),

  getConversation: async (
    conversationId: string,
  ): Promise<PublicApiResult<ConversationListItem>> => {
    const res = await publicApiRequest<RawRec>(
      `/conversations/${encodeURIComponent(conversationId)}`,
    );
    if (!res.ok) return res;
    return { ok: true, status: res.status, data: mapConversationSummary(res.data) };
  },

  getConversationMessages: async (
    conversationId: string,
    opts?: { beforeSeq?: number; afterSeq?: number; limit?: number },
  ): Promise<PublicApiResult<{ messages: ConversationMessageItem[]; hasMore: boolean }>> => {
    const q = new URLSearchParams();
    if (opts?.beforeSeq) q.set("beforeSeq", String(opts.beforeSeq));
    if (opts?.afterSeq) q.set("afterSeq", String(opts.afterSeq));
    if (opts?.limit) q.set("limit", String(opts.limit));
    const qs = q.toString();
    const res = await publicApiRequest<RawRec>(
      `/conversations/${encodeURIComponent(conversationId)}/messages${qs ? `?${qs}` : ""}`,
    );
    if (!res.ok) return res;
    const rawMsgs = Array.isArray(res.data.messages)
      ? (res.data.messages as RawRec[])
      : Array.isArray(res.data.items)
        ? (res.data.items as RawRec[])
        : [];
    return {
      ok: true,
      status: res.status,
      data: {
        messages: rawMsgs.map((m) => mapMessageItem(m, conversationId)),
        hasMore: Boolean(res.data.hasMore),
      },
    };
  },

  searchConversationMessages: async (
    conversationId: string,
    query: string,
  ): Promise<PublicApiResult<{ items: ConversationMessageItem[] }>> => {
    const res = await publicApiRequest<RawRec>(
      `/conversations/${encodeURIComponent(conversationId)}/search?q=${encodeURIComponent(query)}`,
    );
    if (!res.ok) return res;
    const rawItems = Array.isArray(res.data.items) ? (res.data.items as RawRec[]) : [];
    return {
      ok: true,
      status: res.status,
      data: { items: rawItems.map((m) => mapMessageItem(m, conversationId)) },
    };
  },

  sendConversationMessage: (
    conversationId: string,
    body: { body: string; attachmentMediaIds?: string[]; clientIdempotencyKey?: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ messageId: string; seq: number; moderationStatus: string }>(
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: "POST", body, csrfToken },
    ),

  ackConversation: (
    conversationId: string,
    body: { deliveredSeq?: number; readSeq?: number; markUnread?: boolean },
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(`/conversations/${encodeURIComponent(conversationId)}/ack`, {
      method: "POST",
      body,
      csrfToken,
    }),

  updateConversationFolder: (
    conversationId: string,
    action: "archive" | "unarchive" | "accept_request" | "decline_request",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/conversations/${encodeURIComponent(conversationId)}/folder`,
      { method: "POST", body: { action }, csrfToken },
    ),

  deleteMyConversationCopy: (conversationId: string, csrfToken: string, messageId?: string) =>
    publicApiRequest<{ ok: boolean }>(
      `/conversations/${encodeURIComponent(conversationId)}/my-copy${
        messageId ? `?messageId=${encodeURIComponent(messageId)}` : ""
      }`,
      { method: "DELETE", csrfToken },
    ),

  updateGroupSettings: (conversationId: string, title: string, csrfToken: string) =>
    publicApiRequest<{ ok: boolean; moderationStatus: string }>(
      `/conversations/${encodeURIComponent(conversationId)}`,
      { method: "PATCH", body: { title }, csrfToken },
    ),

  inviteToGroup: (
    conversationId: string,
    body: { inviteeUserId?: string; inviteeUsername?: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ invitationId: string }>(
      `/conversations/${encodeURIComponent(conversationId)}/invitations`,
      { method: "POST", body, csrfToken },
    ),

  setGroupMemberRole: (
    conversationId: string,
    targetUserId: string,
    role: "admin" | "member",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(targetUserId)}`,
      { method: "PATCH", body: { role }, csrfToken },
    ),

  removeOrLeaveGroup: (conversationId: string, targetUserId: string, csrfToken: string) =>
    publicApiRequest<{ ok: boolean }>(
      `/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(targetUserId)}`,
      { method: "DELETE", csrfToken },
    ),

  transferGroupOwnership: (conversationId: string, newOwnerUserId: string, csrfToken: string) =>
    publicApiRequest<{ ok: boolean }>(
      `/conversations/${encodeURIComponent(conversationId)}/transfer-ownership`,
      { method: "POST", body: { newOwnerUserId }, csrfToken },
    ),

  // ── Communities ───────────────────────────────────────────────────────────
  listCommunityCategories: () =>
    publicApiRequest<{ items: CommunityCategoryItem[] }>("/communities/categories"),

  listCommunities: (opts?: {
    q?: string;
    category?: string;
    sort?: "newest" | "members" | "active";
    page?: number;
    pageSize?: number;
  }) => {
    const q = new URLSearchParams();
    if (opts?.q) q.set("q", opts.q);
    if (opts?.category) q.set("category", opts.category);
    if (opts?.sort) q.set("sort", opts.sort);
    if (opts?.page) q.set("page", String(opts.page));
    if (opts?.pageSize) q.set("pageSize", String(opts.pageSize));
    const qs = q.toString();
    return publicApiRequest<{
      items: CommunitySummary[];
      page: number;
      pageSize: number;
      total: number;
    }>(`/communities${qs ? `?${qs}` : ""}`);
  },

  getCommunityCreationEligibility: async (): Promise<
    PublicApiResult<CommunityEligibilityResponse>
  > => {
    const res = await publicApiRequest<RawRec>("/communities/creation-eligibility");
    if (!res.ok) return res;
    const mode = String(res.data.eligibilityMode ?? res.data.mode ?? "local_trust_only");
    const rawReasons = Array.isArray(res.data.reasons) ? res.data.reasons : [];
    const reasons = rawReasons.map((r) =>
      typeof r === "string" ? r : String((r as RawRec).message ?? (r as RawRec).code ?? ""),
    );
    const lim = (res.data.policySummary ?? res.data.limits ?? {}) as RawRec;
    return {
      ok: true,
      status: res.status,
      data: {
        eligible: Boolean(res.data.eligible),
        eligibilityMode: mode,
        reasons,
        policySummary: {
          minAccountAgeDays: Number(lim.minAccountAgeDays ?? 0),
          maxOwnedCommunitiesPerUser: Number(lim.maxOwnedCommunitiesPerUser ?? 3),
          currentOwnedCount: Number(lim.currentOwnedCount ?? 0),
          phase9ProgressionRequired: mode === "phase9_progression_required",
        },
      },
    };
  },

  listMyCommunities: () =>
    publicApiRequest<{
      items: Array<CommunitySummary & { myRole: string }>;
    }>("/communities/mine"),

  listMyCommunityInvitations: () =>
    publicApiRequest<{ items: CommunityInvitationItem[] }>("/communities/invitations"),

  respondCommunityInvitation: (
    invitationId: string,
    decision: "accept" | "decline",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean; communitySlug?: string }>(
      `/communities/invitations/${encodeURIComponent(invitationId)}/respond`,
      { method: "POST", body: { decision }, csrfToken },
    ),

  createCommunity: (
    body: {
      name: string;
      slug?: string;
      description: string;
      rulesText?: string;
      welcomeText?: string;
      categorySlug?: string;
      membershipModel?: "public_open" | "approval_required" | "private_invite_only";
      enableChat?: boolean;
      themeConfig?: CommunityThemeConfigDto;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{
      id: string;
      slug: string;
      status: string;
      moderationStatus: string;
    }>("/communities", { method: "POST", body, csrfToken }),

  getCommunityDetail: async (slug: string): Promise<PublicApiResult<CommunityDetailResponse>> => {
    const res = await publicApiRequest<RawRec>(`/communities/${encodeURIComponent(slug)}`);
    if (!res.ok) return res;
    // Handle both already-nested and flat server shapes cleanly
    if (res.data.community && res.data.viewerMembership) {
      return {
        ok: true,
        status: res.status,
        data: res.data as unknown as CommunityDetailResponse,
      };
    }
    const r = res.data;
    const cat = (r.category ?? null) as RawRec | null;
    const owner = (r.owner ?? null) as RawRec | null;
    const myMem = (r.myMembership ?? null) as RawRec | null;
    const role = (myMem?.role ?? null) as "owner" | "admin" | "moderator" | "member" | null;
    const pendingReq = Boolean(r.pendingJoinRequest);
    const status: "none" | "active" | "pending_request" | "banned" = myMem
      ? "active"
      : pendingReq
        ? "pending_request"
        : "none";
    return {
      ok: true,
      status: res.status,
      data: {
        community: {
          id: String(r.id ?? ""),
          slug: String(r.slug ?? slug),
          name: String(r.name ?? ""),
          description: String(r.description ?? ""),
          rulesText: String(r.rulesText ?? ""),
          welcomeText: String(r.welcomeText ?? ""),
          membershipModel: (r.membershipModel ??
            "public_open") as CommunitySummary["membershipModel"],
          status: String(r.status ?? "active"),
          memberCount: Number(r.memberCount ?? 0),
          discussionCount: Number(r.discussionCount ?? 0),
          categorySlug: cat ? String(cat.slug ?? "") : null,
          categoryName: cat ? String(cat.name ?? "") : null,
          avatarUrl: null,
          bannerUrl: null,
          themeConfig: (r.themeConfig ?? {}) as CommunityThemeConfigDto,
          createdAt: String(r.createdAt ?? new Date().toISOString()),
          discussionForumId: (r.discussionForumId as string | null | undefined) ?? null,
          chatConversationId: (r.chatConversationId as string | null | undefined) ?? null,
          ownerUserId: owner ? String(owner.id ?? "") : "",
          latestRevisionStatus: null,
        },
        viewerMembership: {
          status,
          role,
          canManage: role === "owner" || role === "admin",
          canModerate: role === "owner" || role === "admin" || role === "moderator",
          canPost: status === "active",
        },
      },
    };
  },

  updateCommunity: (
    slug: string,
    body: {
      name?: string;
      description?: string;
      rulesText?: string;
      welcomeText?: string;
      themeConfig?: CommunityThemeConfigDto;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{ revisionId: string; status: string }>(
      `/communities/${encodeURIComponent(slug)}`,
      { method: "PATCH", body, csrfToken },
    ),

  joinCommunity: (slug: string, csrfToken: string, note?: string) =>
    publicApiRequest<{ status: string }>(`/communities/${encodeURIComponent(slug)}/join`, {
      method: "POST",
      body: note ? { note } : {},
      csrfToken,
    }),

  leaveCommunity: (slug: string, csrfToken: string) =>
    publicApiRequest<{ ok: boolean }>(`/communities/${encodeURIComponent(slug)}/leave`, {
      method: "POST",
      csrfToken,
    }),

  listCommunityMembers: (slug: string) =>
    publicApiRequest<{ items: CommunityMemberItem[] }>(
      `/communities/${encodeURIComponent(slug)}/members`,
    ),

  setCommunityMemberRole: (
    slug: string,
    targetUserId: string,
    role: "admin" | "moderator" | "member",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/communities/${encodeURIComponent(slug)}/members/${encodeURIComponent(targetUserId)}`,
      { method: "PATCH", body: { role }, csrfToken },
    ),

  removeOrBanCommunityMember: (
    slug: string,
    targetUserId: string,
    action: "remove" | "ban",
    csrfToken: string,
    reason?: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/communities/${encodeURIComponent(slug)}/members/${encodeURIComponent(targetUserId)}?action=${action}${
        reason ? `&reason=${encodeURIComponent(reason)}` : ""
      }`,
      { method: "DELETE", csrfToken },
    ),

  transferCommunityOwnership: (slug: string, newOwnerUserId: string, csrfToken: string) =>
    publicApiRequest<{ ok: boolean }>(
      `/communities/${encodeURIComponent(slug)}/transfer-ownership`,
      { method: "POST", body: { newOwnerUserId }, csrfToken },
    ),

  listCommunityJoinRequests: (slug: string) =>
    publicApiRequest<{
      items: Array<{
        id: string;
        userId: string;
        username: string;
        displayName: string;
        note: string | null;
        status: string;
        createdAt: string;
      }>;
    }>(`/communities/${encodeURIComponent(slug)}/join-requests`),

  decideCommunityJoinRequest: (
    slug: string,
    requestId: string,
    decision: "approve" | "decline",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/communities/${encodeURIComponent(slug)}/join-requests/${encodeURIComponent(requestId)}/decide`,
      { method: "POST", body: { decision }, csrfToken },
    ),

  inviteToCommunity: (
    slug: string,
    body: { inviteeUserId?: string; inviteeUsername?: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ invitationId: string }>(
      `/communities/${encodeURIComponent(slug)}/invitations`,
      { method: "POST", body, csrfToken },
    ),

  listCommunityAnnouncements: (slug: string) =>
    publicApiRequest<{ items: CommunityAnnouncementItem[] }>(
      `/communities/${encodeURIComponent(slug)}/announcements`,
    ),

  createCommunityAnnouncement: (
    slug: string,
    body: { title: string; bodyText: string; isPinned?: boolean },
    csrfToken: string,
  ) =>
    publicApiRequest<{ id: string; status: string }>(
      `/communities/${encodeURIComponent(slug)}/announcements`,
      { method: "POST", body, csrfToken },
    ),

  listCommunityActivity: (slug: string) =>
    publicApiRequest<{ items: CommunityActivityItem[] }>(
      `/communities/${encodeURIComponent(slug)}/activity`,
    ),

  listCommunityDiscussions: (slug: string, page = 1) =>
    publicApiRequest<{ items: CommunityDiscussionTopic[]; total: number }>(
      `/communities/${encodeURIComponent(slug)}/discussions?page=${page}`,
    ),

  createCommunityDiscussion: (
    slug: string,
    body: { title: string; body: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ id: string; status: string }>(
      `/communities/${encodeURIComponent(slug)}/discussions`,
      { method: "POST", body, csrfToken },
    ),

  getCommunityDiscussion: (slug: string, topicId: string) =>
    publicApiRequest<{
      topic: CommunityDiscussionTopic;
      replies: CommunityDiscussionReply[];
    }>(`/communities/${encodeURIComponent(slug)}/discussions/${encodeURIComponent(topicId)}`),

  replyCommunityDiscussion: (slug: string, topicId: string, body: string, csrfToken: string) =>
    publicApiRequest<{ id: string; status: string }>(
      `/communities/${encodeURIComponent(slug)}/discussions/${encodeURIComponent(topicId)}/replies`,
      { method: "POST", body: { body }, csrfToken },
    ),

  moderateCommunityDiscussion: (
    slug: string,
    topicId: string,
    action: "pin" | "unpin" | "lock" | "unlock" | "remove",
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/communities/${encodeURIComponent(slug)}/discussions/${encodeURIComponent(topicId)}/moderate`,
      { method: "POST", body: { action }, csrfToken },
    ),

  reportCommunityResource: (
    body: {
      resourceType: "community" | "community_announcement" | "forum_topic" | "forum_reply";
      communitySlug: string;
      resourceId?: string;
      category: string;
      reasonText: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{ reportId: string; caseRef: string }>("/communities/reports", {
      method: "POST",
      body,
      csrfToken,
    }),

  // ── Media Attachment Helper (strictly through quarantine upload flow) ────
  uploadMessageImageAttachment: async (
    file: File,
    csrfToken: string,
  ): Promise<PublicApiResult<{ mediaId: string; uploadState: string }>> => {
    const init = await publicApiRequest<{
      mediaId: string;
      uploadUrl: string;
      requiredHeaders?: Record<string, string>;
    }>("/media/uploads/init", {
      method: "POST",
      body: {
        purpose: "message_attachment",
        contentType: file.type,
        byteSize: file.size,
      },
      csrfToken,
    });
    if (!init.ok) return init;

    const putRes = await fetch(init.data.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": file.type,
        ...(init.data.requiredHeaders ?? {}),
      },
      body: file,
    });
    if (!putRes.ok) {
      return {
        ok: false,
        status: putRes.status,
        error: { code: "UPLOAD_PUT_FAILED", message: "Image upload to quarantine storage failed." },
      };
    }

    return publicApiRequest<{ mediaId: string; uploadState: string }>(
      `/media/uploads/${encodeURIComponent(init.data.mediaId)}/complete`,
      { method: "POST", csrfToken },
    );
  },

  // ── Admin: Messaging (12 views) ───────────────────────────────────────────
  adminMessagingOverview: () =>
    publicApiRequest<Record<string, unknown>>("/admin/messaging/overview"),
  adminMessagingReports: (kind: "messages" | "conversations" | "group-chats") =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>(`/admin/messaging/reports/${kind}`),
  adminMessagingModerationQueue: () =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>(
      "/admin/messaging/moderation-queue",
    ),
  adminMessagingInspectContext: (
    conversationId: string,
    body: { anchorMessageId?: string; grantId: string; reason: string },
    csrfToken: string,
  ) =>
    publicApiRequest<Record<string, unknown>>(
      `/admin/messaging/investigations/conversations/${encodeURIComponent(conversationId)}/context`,
      { method: "POST", body, csrfToken },
    ),
  adminMessagingDeliveryHealth: () =>
    publicApiRequest<Record<string, unknown>>("/admin/messaging/delivery-health"),
  adminMessagingAbuseSignals: () =>
    publicApiRequest<Record<string, unknown>>("/admin/messaging/abuse-signals"),
  adminMessagingApplyRestriction: (
    body: {
      targetType: "message" | "conversation";
      targetId: string;
      action: "lock" | "quarantine" | "remove" | "restore";
      reason: string;
      caseRef?: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>("/admin/messaging/restrictions", {
      method: "POST",
      body,
      csrfToken,
    }),
  adminMessagingGetConfig: () =>
    publicApiRequest<Record<string, unknown>>("/admin/messaging/config"),
  adminMessagingUpdateConfig: (body: Record<string, unknown>, csrfToken: string) =>
    publicApiRequest<Record<string, unknown>>("/admin/messaging/config", {
      method: "POST",
      body,
      csrfToken,
    }),
  adminMessagingLegalHolds: () =>
    publicApiRequest<{
      conversations: Array<Record<string, unknown>>;
      messages: Array<Record<string, unknown>>;
    }>("/admin/messaging/retention/legal-holds"),
  adminMessagingSetLegalHold: (
    body: {
      targetType: "message" | "conversation";
      targetId: string;
      legalHold: boolean;
      reason: string;
      caseRef?: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>("/admin/messaging/retention/legal-holds", {
      method: "POST",
      body,
      csrfToken,
    }),
  adminMessagingAuditLogs: () =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>("/admin/messaging/audit-logs"),

  // ── Admin: Communities (13 views) ─────────────────────────────────────────
  adminCommunitiesOverview: () =>
    publicApiRequest<Record<string, unknown>>("/admin/communities/overview"),
  adminCommunitiesListAll: (q?: string, status?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (status) p.set("status", status);
    const qs = p.toString();
    return publicApiRequest<{ items: Array<Record<string, unknown>> }>(
      `/admin/communities/all${qs ? `?${qs}` : ""}`,
    );
  },
  adminCommunitiesPending: () =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>("/admin/communities/pending"),
  adminCommunitiesReports: (kind: "communities" | "discussions") =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>(
      `/admin/communities/reports/${kind}`,
    ),
  adminCommunitiesMembers: (communityId: string) =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>(
      `/admin/communities/${encodeURIComponent(communityId)}/members`,
    ),
  adminCommunitiesOverrideMember: (
    communityId: string,
    body: { targetUserId: string; role?: string; ban?: boolean; reason: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/admin/communities/${encodeURIComponent(communityId)}/members/override`,
      { method: "POST", body, csrfToken },
    ),
  adminCommunitiesSetStatus: (
    communityId: string,
    body: { status: "active" | "restricted" | "quarantined" | "removed"; reason: string },
    csrfToken: string,
  ) =>
    publicApiRequest<{ ok: boolean }>(
      `/admin/communities/${encodeURIComponent(communityId)}/status`,
      { method: "POST", body, csrfToken },
    ),
  adminCommunitiesCategories: () =>
    publicApiRequest<{ items: CommunityCategoryItem[] }>("/admin/communities/categories"),
  adminCommunitiesUpsertCategory: (
    body: {
      id?: string;
      slug: string;
      name: string;
      description?: string;
      sortOrder?: number;
      isActive?: boolean;
      reason: string;
    },
    csrfToken: string,
  ) =>
    publicApiRequest<Record<string, unknown>>("/admin/communities/categories", {
      method: "POST",
      body,
      csrfToken,
    }),
  adminCommunitiesInvitationSignals: () =>
    publicApiRequest<Record<string, unknown>>("/admin/communities/invitations-signals"),
  adminCommunitiesModerationQueue: () =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>(
      "/admin/communities/moderation-queue",
    ),
  adminCommunitiesGetConfig: () =>
    publicApiRequest<Record<string, unknown>>("/admin/communities/config"),
  adminCommunitiesUpdateConfig: (body: Record<string, unknown>, csrfToken: string) =>
    publicApiRequest<Record<string, unknown>>("/admin/communities/config", {
      method: "POST",
      body,
      csrfToken,
    }),
  adminCommunitiesAnalytics: () =>
    publicApiRequest<Record<string, unknown>>("/admin/communities/analytics"),
  adminCommunitiesAuditLogs: () =>
    publicApiRequest<{ items: Array<Record<string, unknown>> }>("/admin/communities/audit-logs"),
};
