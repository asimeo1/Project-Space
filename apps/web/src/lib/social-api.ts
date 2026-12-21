import { publicApiRequest, type PublicApiResult } from "./public-api";

export type SocialVisibility = "public" | "friends_only" | "private";
export type ReactionType = "like" | "cool" | "vibe" | "rad";
export type FeedTab = "friends" | "explore" | "saved";
export type BlogTab =
  | "top"
  | "recent"
  | "rising"
  | "featured"
  | "for_you"
  | "subscriptions"
  | "my_blogs"
  | "saved"
  | "drafts";
export type BlogTimeframe = "24h" | "7d" | "30d" | "all";
export type BlogCommentPolicy = "everyone" | "friends_only" | "off";
export type BulletinScope = "friends" | "public" | "mine";
export type BulletinDurationHours = 24 | 48 | 72 | 168;

export interface SocialAuthorDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface PostItemDto {
  id: string;
  bodyText: string;
  moodText: string | null;
  visibility: SocialVisibility;
  commentsEnabled: boolean;
  status: string;
  reactionsCount: number;
  commentsCount: number;
  savesCount: number;
  hashtags: string[];
  media: Array<{ mediaId: string; url: string }>;
  viewerReaction: ReactionType | null;
  viewerSaved: boolean;
  isAuthor: boolean;
  author: SocialAuthorDto;
  publishedAt: string | null;
  editedAt: string | null;
  createdAt: string;
}

export interface CommentItemDto {
  id: string;
  targetType: string;
  targetId: string;
  parentCommentId: string | null;
  depth: 0 | 1;
  bodyText: string;
  status: string;
  reactionsCount: number;
  repliesCount: number;
  viewerReaction: ReactionType | null;
  isAuthor: boolean;
  canHide: boolean;
  author: SocialAuthorDto;
  createdAt: string;
  editedAt: string | null;
  replies?: CommentItemDto[];
}

export interface BlogCategoryDto {
  id: string;
  slug: string;
  name: string;
  groupKey: string;
  groupLabel: string;
  description: string;
  qualityProfileKey: string;
  isStaffOnly: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface BlogSummaryDto {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  moodText: string | null;
  coverUrl: string | null;
  visibility: SocialVisibility;
  status: string;
  qualityState: string;
  isOfficial: boolean;
  isFeatured: boolean;
  featuredBadge: string | null;
  estimatedReadMinutes: number;
  kudosCount: number;
  commentsCount: number;
  savesCount: number;
  scheduledPublishAt: string | null;
  scheduleStatus: string;
  author: SocialAuthorDto;
  category: { id: string; slug: string; name: string };
  publishedAt: string | null;
  createdAt: string;
}

export interface BlogDetailDto {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  sanitizedHtml: string;
  moodText: string | null;
  coverMediaId: string | null;
  coverUrl: string | null;
  visibility: SocialVisibility;
  commentPolicy: BlogCommentPolicy;
  status: string;
  qualityState: string;
  isOfficial: boolean;
  estimatedReadMinutes: number;
  kudosCount: number;
  commentsCount: number;
  savesCount: number;
  hashtags: string[];
  author: SocialAuthorDto;
  category: { id: string; slug: string; name: string; groupLabel: string };
  viewerHasKudos: boolean;
  viewerSaved: boolean;
  viewerSubscribedAuthor: boolean;
  isAuthor: boolean;
  scheduledPublishAt: string | null;
  scheduleStatus: string;
  publishedAt: string | null;
  editedAt: string | null;
  createdAt: string;
  relatedEntries: Array<{
    id: string;
    slug: string;
    title: string;
    authorUsername: string;
    authorDisplayName: string;
    publishedAt: string | null;
  }>;
}

export interface BlogDraftDto {
  id: string;
  blogId: string | null;
  title: string;
  categoryId: string | null;
  rawHtml: string;
  moodText: string | null;
  coverMediaId: string | null;
  visibility: SocialVisibility;
  commentPolicy: BlogCommentPolicy;
  tags: string[];
  updatedAt: string;
}

export interface BulletinItemDto {
  id: string;
  subject: string;
  bodyText: string;
  visibility: "public" | "friends_only";
  repliesEnabled: boolean;
  status: string;
  repliesCount: number;
  isRead?: boolean;
  isAuthor: boolean;
  author: SocialAuthorDto;
  media?: Array<{ mediaId: string; url: string }>;
  expiresAt: string | null;
  publishedAt: string | null;
  editedAt: string | null;
  createdAt: string;
}

export interface NotificationItemDto {
  id: string;
  eventType: string;
  targetType: string;
  targetId: string;
  aggregateCount: number;
  title: string;
  linkPath: string;
  isRead: boolean;
  actor: { id: string; username: string; displayName: string } | null;
  updatedAt: string;
}

export interface NotificationPrefsDto {
  notifyComments: boolean;
  notifyReplies: boolean;
  notifyReactions: boolean;
  notifyBlogSubscriptions: boolean;
  notifyBulletins: boolean;
  notifyFriendActivity: boolean;
  notifyPrivateMail?: boolean;
  notifyInstantMessages?: boolean;
  notifyMessageRequests?: boolean;
  notifyGroupInvites?: boolean;
  notifyCommunityInvites?: boolean;
  notifyCommunityAnnouncements?: boolean;
  notifyProgression?: boolean;
}

export interface BlogPreferencesDto {
  personalizationOptOut: boolean;
  excludedCategoryIds: string[];
  preferredCategoryIds?: string[];
}

export const socialApi = {
  // Feed & Posts
  getFeed(tab: FeedTab = "friends", cursor?: string) {
    const qs = new URLSearchParams({ tab, limit: "20" });
    if (cursor) qs.set("cursor", cursor);
    return publicApiRequest<{ tab: FeedTab; nextCursor: string | null; items: PostItemDto[] }>(
      `/feed?${qs.toString()}`,
    );
  },
  getPostDraft() {
    return publicApiRequest<{
      draft: {
        bodyText: string;
        moodText: string | null;
        visibility: SocialVisibility;
        commentsEnabled: boolean;
        mediaIds: string[];
        updatedAt: string;
      } | null;
    }>("/posts/draft");
  },
  upsertPostDraft(
    body: {
      bodyText: string;
      moodText?: string | null;
      visibility: SocialVisibility;
      commentsEnabled: boolean;
      mediaIds?: string[];
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest("/posts/draft", { method: "PUT", body, csrfToken });
  },
  createPost(
    body: {
      bodyText: string;
      moodText?: string | null;
      visibility: SocialVisibility;
      commentsEnabled?: boolean;
      mediaIds?: string[];
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ post: PostItemDto; moderationState: string }>("/posts", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  async getPost(id: string): Promise<PublicApiResult<PostItemDto>> {
    const res = await publicApiRequest<{ post: PostItemDto }>(`/posts/${encodeURIComponent(id)}`);
    return res.ok ? { ...res, data: res.data.post } : res;
  },
  editPost(
    id: string,
    body: {
      bodyText?: string;
      moodText?: string | null;
      visibility?: SocialVisibility;
      commentsEnabled?: boolean;
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ post: PostItemDto; moderationState: string }>(
      `/posts/${encodeURIComponent(id)}`,
      { method: "PATCH", body, csrfToken },
    );
  },
  deletePost(id: string, csrfToken: string | null) {
    return publicApiRequest<{ deleted: boolean }>(`/posts/${encodeURIComponent(id)}`, {
      method: "DELETE",
      csrfToken,
    });
  },
  reactPost(id: string, reactionType: ReactionType, csrfToken: string | null) {
    return publicApiRequest<{ reactionsCount: number; reactionType: ReactionType }>(
      `/posts/${encodeURIComponent(id)}/reactions`,
      { method: "POST", body: { reactionType }, csrfToken },
    );
  },
  unreactPost(id: string, csrfToken: string | null) {
    return publicApiRequest<{ reactionsCount: number }>(
      `/posts/${encodeURIComponent(id)}/reactions`,
      { method: "DELETE", csrfToken },
    );
  },
  savePost(id: string, csrfToken: string | null) {
    return publicApiRequest<{ saved: boolean }>(`/posts/${encodeURIComponent(id)}/save`, {
      method: "POST",
      csrfToken,
    });
  },
  unsavePost(id: string, csrfToken: string | null) {
    return publicApiRequest<{ saved: boolean }>(`/posts/${encodeURIComponent(id)}/save`, {
      method: "DELETE",
      csrfToken,
    });
  },
  reportPost(id: string, reasonCategory: string, details: string, csrfToken: string | null) {
    return publicApiRequest<{ reportId: string }>(`/posts/${encodeURIComponent(id)}/report`, {
      method: "POST",
      body: { reasonCategory, details },
      csrfToken,
    });
  },

  // Bounded 2-Level Comments
  listComments(
    targetType: "post" | "blog_entry" | "bulletin" | "community_layout",
    targetId: string,
  ) {
    const qs = new URLSearchParams({ targetType, targetId, limit: "50" });
    return publicApiRequest<{ items: CommentItemDto[] }>(`/comments?${qs.toString()}`);
  },
  createComment(
    body: {
      targetType: "post" | "blog_entry" | "bulletin" | "community_layout";
      targetId: string;
      parentCommentId?: string | null;
      bodyText: string;
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ comment: CommentItemDto; moderationState: string }>("/comments", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  deleteComment(id: string, csrfToken: string | null) {
    return publicApiRequest(`/comments/${encodeURIComponent(id)}`, {
      method: "DELETE",
      csrfToken,
    });
  },
  hideComment(id: string, csrfToken: string | null) {
    return publicApiRequest(`/comments/${encodeURIComponent(id)}/hide`, {
      method: "POST",
      csrfToken,
    });
  },
  reactComment(id: string, reactionType: ReactionType, csrfToken: string | null) {
    return publicApiRequest<{ reactionsCount: number }>(
      `/comments/${encodeURIComponent(id)}/reactions`,
      { method: "POST", body: { reactionType }, csrfToken },
    );
  },
  reportComment(id: string, reasonCategory: string, details: string, csrfToken: string | null) {
    return publicApiRequest(`/comments/${encodeURIComponent(id)}/report`, {
      method: "POST",
      body: { reasonCategory, details },
      csrfToken,
    });
  },

  // Hashtags & Search
  getHashtag(tag: string) {
    return publicApiRequest<{
      hashtag: { tag: string; displayTag?: string; status: string; usageCount: number };
      posts: PostItemDto[];
      blogs: Array<{
        id: string;
        slug: string;
        title: string;
        excerpt: string;
        authorUsername: string;
        authorDisplayName: string;
        publishedAt: string | null;
      }>;
    }>(`/hashtags/${encodeURIComponent(tag)}`);
  },
  searchPosts(q: string) {
    return publicApiRequest<{ items: PostItemDto[] }>(
      `/search/posts?q=${encodeURIComponent(q)}&limit=25`,
    );
  },
  searchBlogs(q: string) {
    return publicApiRequest<{ items: BlogSummaryDto[] }>(
      `/search/blogs?q=${encodeURIComponent(q)}&limit=25`,
    );
  },
  searchHashtags(q: string) {
    return publicApiRequest<{
      items: Array<{ tag: string; displayTag: string; usageCount: number }>;
    }>(`/search/hashtags?q=${encodeURIComponent(q)}&limit=30`);
  },

  // Blogs
  getBlogCategories() {
    return publicApiRequest<{
      categories: BlogCategoryDto[];
      groups: Array<{ groupKey: string; groupLabel: string; categories: BlogCategoryDto[] }>;
    }>("/blogs/categories");
  },
  listBlogs(params: {
    tab?: BlogTab;
    timeframe?: BlogTimeframe;
    category?: string;
    q?: string;
    page?: number;
  }) {
    const qs = new URLSearchParams();
    if (params.tab) qs.set("tab", params.tab);
    if (params.timeframe) qs.set("timeframe", params.timeframe);
    if (params.category) qs.set("category", params.category);
    if (params.q) qs.set("q", params.q);
    if (params.page) qs.set("page", String(params.page));
    return publicApiRequest<{
      tab: BlogTab;
      timeframe: BlogTimeframe;
      page: number;
      personalizationActive?: boolean;
      items: BlogSummaryDto[];
      drafts?: BlogDraftDto[];
    }>(`/blogs?${qs.toString()}`);
  },
  async getBlog(slugOrId: string): Promise<PublicApiResult<BlogDetailDto>> {
    const res = await publicApiRequest<{ blog: BlogDetailDto }>(
      `/blogs/${encodeURIComponent(slugOrId)}`,
    );
    return res.ok ? { ...res, data: res.data.blog } : res;
  },
  listBlogDrafts() {
    return publicApiRequest<{ drafts: BlogDraftDto[] }>("/blogs/drafts");
  },
  createBlogDraft(
    body: {
      blogId?: string | null;
      title?: string;
      categoryId?: string | null;
      rawHtml?: string;
      moodText?: string | null;
      visibility?: SocialVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ draft: BlogDraftDto }>("/blogs/drafts", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  updateBlogDraft(
    draftId: string,
    body: {
      title?: string;
      categoryId?: string | null;
      rawHtml?: string;
      moodText?: string | null;
      visibility?: SocialVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ draft: BlogDraftDto }>(
      `/blogs/drafts/${encodeURIComponent(draftId)}`,
      { method: "PUT", body, csrfToken },
    );
  },
  deleteBlogDraft(draftId: string, csrfToken: string | null) {
    return publicApiRequest(`/blogs/drafts/${encodeURIComponent(draftId)}`, {
      method: "DELETE",
      csrfToken,
    });
  },
  createBlog(
    body: {
      title: string;
      categorySlugOrId: string;
      bodyHtml: string;
      moodText?: string | null;
      coverMediaId?: string | null;
      visibility: SocialVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
      hashtags?: string[];
      scheduledPublishAt?: string | null;
      draftId?: string | null;
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ blog: BlogDetailDto; moderationState: string }>("/blogs", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  editBlog(
    id: string,
    body: {
      title?: string;
      categorySlugOrId?: string;
      bodyHtml?: string;
      moodText?: string | null;
      coverMediaId?: string | null;
      visibility?: SocialVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
      hashtags?: string[];
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ blog: BlogDetailDto; moderationState: string }>(
      `/blogs/${encodeURIComponent(id)}`,
      { method: "PATCH", body, csrfToken },
    );
  },
  deleteBlog(id: string, csrfToken: string | null) {
    return publicApiRequest(`/blogs/${encodeURIComponent(id)}`, {
      method: "DELETE",
      csrfToken,
    });
  },
  listBlogRevisions(id: string) {
    return publicApiRequest<{
      revisions: Array<{
        id: string;
        revisionNumber: number;
        title: string;
        excerpt: string;
        status: string;
        visibility: string;
        createdAt: string;
      }>;
    }>(`/blogs/${encodeURIComponent(id)}/revisions`);
  },
  restoreBlogRevision(id: string, revId: string, csrfToken: string | null) {
    return publicApiRequest<{ blog: BlogDetailDto }>(
      `/blogs/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revId)}/restore`,
      { method: "POST", csrfToken },
    );
  },
  cancelBlogSchedule(id: string, csrfToken: string | null) {
    return publicApiRequest(`/blogs/${encodeURIComponent(id)}/schedule`, {
      method: "DELETE",
      csrfToken,
    });
  },
  giveKudos(id: string, csrfToken: string | null) {
    return publicApiRequest<{ kudos: boolean; kudosCount: number }>(
      `/blogs/${encodeURIComponent(id)}/kudos`,
      { method: "POST", csrfToken },
    );
  },
  removeKudos(id: string, csrfToken: string | null) {
    return publicApiRequest<{ kudos: boolean; kudosCount: number }>(
      `/blogs/${encodeURIComponent(id)}/kudos`,
      { method: "DELETE", csrfToken },
    );
  },
  saveBlog(id: string, csrfToken: string | null) {
    return publicApiRequest(`/blogs/${encodeURIComponent(id)}/save`, {
      method: "POST",
      csrfToken,
    });
  },
  unsaveBlog(id: string, csrfToken: string | null) {
    return publicApiRequest(`/blogs/${encodeURIComponent(id)}/save`, {
      method: "DELETE",
      csrfToken,
    });
  },
  recordReadingSignal(
    id: string,
    completionBucket: "lt25" | "mid25_75" | "gt75",
    dwellSeconds: number,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/blogs/${encodeURIComponent(id)}/reading-signal`, {
      method: "POST",
      body: { completionBucket, dwellSeconds },
      csrfToken,
    });
  },
  reportBlog(id: string, reasonCategory: string, details: string, csrfToken: string | null) {
    return publicApiRequest(`/blogs/${encodeURIComponent(id)}/report`, {
      method: "POST",
      body: { reasonCategory, details },
      csrfToken,
    });
  },
  subscribeAuthor(userId: string, csrfToken: string | null) {
    return publicApiRequest(`/authors/${encodeURIComponent(userId)}/subscribe`, {
      method: "POST",
      csrfToken,
    });
  },
  unsubscribeAuthor(userId: string, csrfToken: string | null) {
    return publicApiRequest(`/authors/${encodeURIComponent(userId)}/subscribe`, {
      method: "DELETE",
      csrfToken,
    });
  },
  getBlogPreferences() {
    return publicApiRequest<BlogPreferencesDto>("/me/blog-preferences");
  },
  updateBlogPreferences(
    body: { personalizationOptOut?: boolean; excludedCategoryIds?: string[] },
    csrfToken: string | null,
  ) {
    return publicApiRequest<BlogPreferencesDto>("/me/blog-preferences", {
      method: "PATCH",
      body,
      csrfToken,
    });
  },

  // Bulletins
  listBulletins(scope: BulletinScope = "friends") {
    return publicApiRequest<{ scope: BulletinScope; items: BulletinItemDto[] }>(
      `/bulletins?scope=${encodeURIComponent(scope)}&limit=30`,
    );
  },
  createBulletin(
    body: {
      subject: string;
      bodyText: string;
      visibility: "public" | "friends_only";
      repliesEnabled?: boolean;
      durationHours?: BulletinDurationHours;
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest<{ bulletin: BulletinItemDto; moderationState: string }>("/bulletins", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  async getBulletin(id: string): Promise<PublicApiResult<BulletinItemDto>> {
    const res = await publicApiRequest<{ bulletin: BulletinItemDto }>(
      `/bulletins/${encodeURIComponent(id)}`,
    );
    return res.ok ? { ...res, data: res.data.bulletin } : res;
  },
  deleteBulletin(id: string, csrfToken: string | null) {
    return publicApiRequest(`/bulletins/${encodeURIComponent(id)}`, {
      method: "DELETE",
      csrfToken,
    });
  },
  markBulletinRead(id: string, csrfToken: string | null) {
    return publicApiRequest(`/bulletins/${encodeURIComponent(id)}/read`, {
      method: "POST",
      csrfToken,
    });
  },
  reportBulletin(id: string, reasonCategory: string, details: string, csrfToken: string | null) {
    return publicApiRequest(`/bulletins/${encodeURIComponent(id)}/report`, {
      method: "POST",
      body: { reasonCategory, details },
      csrfToken,
    });
  },

  // Notifications
  listNotifications() {
    return publicApiRequest<{ unreadCount: number; items: NotificationItemDto[] }>(
      "/notifications?limit=40",
    );
  },
  markNotificationsRead(
    body: { notificationIds?: string[]; markAll?: boolean },
    csrfToken: string | null,
  ) {
    return publicApiRequest("/notifications/read", { method: "POST", body, csrfToken });
  },
  getNotificationPreferences() {
    return publicApiRequest<NotificationPrefsDto>("/me/notification-preferences");
  },
  updateNotificationPreferences(body: Partial<NotificationPrefsDto>, csrfToken: string | null) {
    return publicApiRequest<NotificationPrefsDto>("/me/notification-preferences", {
      method: "PATCH",
      body,
      csrfToken,
    });
  },

  async uploadMediaFile(
    file: File,
    assetPurpose: "post_image" | "blog_cover" | "blog_inline" | "bulletin_image" | "general",
    visibilityScope: "public" | "friends_only" | "private",
    csrfToken: string | null,
  ): Promise<PublicApiResult<{ mediaId: string; url: string; moderationState: string }>> {
    const initRes = await publicApiRequest<{
      mediaId: string;
      uploadUrl: string;
      requiredHeaders?: Record<string, string>;
    }>("/media/uploads/initiate", {
      method: "POST",
      body: {
        declaredMime: file.type,
        declaredSizeBytes: file.size,
        visibilityScope,
        assetPurpose,
      },
      csrfToken,
    });
    if (!initRes.ok) return initRes;

    const putRes = await fetch(initRes.data.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": file.type,
        ...(initRes.data.requiredHeaders ?? {}),
      },
      body: file,
    });
    if (!putRes.ok) {
      return {
        ok: false,
        status: putRes.status,
        error: {
          code: "MEDIA_UPLOAD_FAILED",
          message: `Failed to upload image bytes (HTTP ${putRes.status}).`,
        },
      };
    }

    const compRes = await publicApiRequest<{
      mediaId: string;
      lifecycleState?: string;
      moderationState?: string;
    }>(`/media/uploads/${encodeURIComponent(initRes.data.mediaId)}/complete`, {
      method: "POST",
      body: {},
      csrfToken,
    });
    if (!compRes.ok) return compRes;

    return {
      ok: true,
      status: compRes.status,
      data: {
        mediaId: initRes.data.mediaId,
        url: `/api/media/${initRes.data.mediaId}/file`,
        moderationState:
          compRes.data.lifecycleState ?? compRes.data.moderationState ?? "pending_moderation",
      },
    };
  },

  // Admin APIs (Social Content, Bulletins, 13-View Blogs Portal)
  adminRequest<T>(
    path: string,
    options?: {
      method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
      body?: unknown;
      csrfToken?: string | null;
    },
  ): Promise<PublicApiResult<T>> {
    return publicApiRequest<T>(`/admin${path}`, options);
  },
  adminContentOverview() {
    return publicApiRequest<{
      counts: Record<string, Record<string, number>>;
      recentPosts: Array<{
        id: string;
        authorUsername: string;
        bodyPreview: string;
        visibility: string;
        status: string;
        createdAt: string;
      }>;
      recentComments: Array<{
        id: string;
        targetType: string;
        targetId: string;
        authorUsername: string;
        bodyPreview: string;
        status: string;
        createdAt: string;
      }>;
      hashtags: Array<{
        id: string;
        tag: string;
        displayTag: string;
        status: string;
        usageCount: number;
      }>;
    }>("/admin/content/overview");
  },
  adminModeratePost(
    postId: string,
    action: "remove" | "quarantine" | "restore",
    reason: string,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/content/posts/${encodeURIComponent(postId)}/moderate`, {
      method: "POST",
      body: { action, reason },
      csrfToken,
    });
  },
  adminModerateComment(
    commentId: string,
    action: "remove" | "quarantine" | "restore",
    reason: string,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/content/comments/${encodeURIComponent(commentId)}/moderate`, {
      method: "POST",
      body: { action, reason },
      csrfToken,
    });
  },
  adminUpdateHashtag(
    hashtagId: string,
    status: "active" | "restricted" | "blocked",
    reason: string,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/content/hashtags/${encodeURIComponent(hashtagId)}`, {
      method: "PATCH",
      body: { status, reason },
      csrfToken,
    });
  },
  adminListBulletins() {
    return publicApiRequest<{ items: Array<Record<string, unknown>> }>("/admin/bulletins");
  },
  adminModerateBulletin(
    bulletinId: string,
    action: "remove" | "quarantine" | "expire" | "restore",
    reason: string,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/bulletins/${encodeURIComponent(bulletinId)}/moderate`, {
      method: "POST",
      body: { action, reason },
      csrfToken,
    });
  },
  adminBlogsOverview() {
    return publicApiRequest<Record<string, unknown>>("/admin/blogs/overview");
  },
  adminListBlogs(filter: "all" | "review_queue" | "spam_queue" | "scheduled" | "official" = "all") {
    return publicApiRequest<{ items: Array<Record<string, unknown>> }>(
      `/admin/blogs/list?filter=${encodeURIComponent(filter)}`,
    );
  },
  adminOverrideBlog(
    blogId: string,
    decision:
      "approve_discoverable" | "limit_promotion" | "reject_spam" | "quarantine_safety" | "remove",
    reason: string,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/blogs/${encodeURIComponent(blogId)}/review`, {
      method: "POST",
      body: { decision, reason },
      csrfToken,
    });
  },
  adminListQualityAssessments(blogId?: string) {
    const qs = blogId ? `?blogId=${encodeURIComponent(blogId)}` : "";
    return publicApiRequest<{ assessments: Array<Record<string, unknown>> }>(
      `/admin/blogs/quality-assessments${qs}`,
    );
  },
  adminListQualityConfigs() {
    return publicApiRequest<{ configs: Array<Record<string, unknown>> }>(
      "/admin/blogs/quality-configs",
    );
  },
  adminCreateQualityConfig(
    body: {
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
    csrfToken: string | null,
  ) {
    return publicApiRequest("/admin/blogs/quality-configs", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  adminActivateQualityConfig(version: number, notes: string, csrfToken: string | null) {
    return publicApiRequest(`/admin/blogs/quality-configs/${version}/activate`, {
      method: "POST",
      body: { notes },
      csrfToken,
    });
  },
  adminListRankingConfigs() {
    return publicApiRequest<{ configs: Array<Record<string, unknown>> }>(
      "/admin/blogs/ranking-configs",
    );
  },
  adminCreateRankingConfig(
    body: {
      weightQuality: number;
      weightEngagement: number;
      weightReading: number;
      weightRecency: number;
      weightAuthorReliability: number;
      weightNewAuthorDiscovery: number;
      notes: string;
    },
    csrfToken: string | null,
  ) {
    return publicApiRequest("/admin/blogs/ranking-configs", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  adminActivateRankingConfig(version: number, notes: string, csrfToken: string | null) {
    return publicApiRequest(`/admin/blogs/ranking-configs/${version}/activate`, {
      method: "POST",
      body: { notes },
      csrfToken,
    });
  },
  adminListFraudSignals() {
    return publicApiRequest<{ signals: Array<Record<string, unknown>> }>(
      "/admin/blogs/fraud-signals",
    );
  },
  adminResolveFraudSignal(
    signalId: string,
    status: "confirmed_fraud" | "dismissed",
    notes: string,
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/blogs/fraud-signals/${encodeURIComponent(signalId)}/resolve`, {
      method: "POST",
      body: { status, notes },
      csrfToken,
    });
  },
  adminListFeaturedBlogs() {
    return publicApiRequest<{ featured: Array<Record<string, unknown>> }>("/admin/blogs/featured");
  },
  adminFeatureBlog(
    body: { blogId: string; badgeLabel?: string; priority?: number },
    csrfToken: string | null,
  ) {
    return publicApiRequest("/admin/blogs/featured", {
      method: "POST",
      body,
      csrfToken,
    });
  },
  adminUnfeatureBlog(blogId: string, csrfToken: string | null) {
    return publicApiRequest(`/admin/blogs/featured/${encodeURIComponent(blogId)}`, {
      method: "DELETE",
      csrfToken,
    });
  },
  adminListCategories() {
    return publicApiRequest<{ categories: Array<Record<string, unknown>> }>(
      "/admin/blogs/categories",
    );
  },
  adminUpdateCategory(
    categoryId: string,
    body: { description?: string; isActive?: boolean; qualityProfileKey?: string },
    csrfToken: string | null,
  ) {
    return publicApiRequest(`/admin/blogs/categories/${encodeURIComponent(categoryId)}`, {
      method: "PATCH",
      body,
      csrfToken,
    });
  },
  adminBlogsAnalytics() {
    return publicApiRequest<{
      readingAggregates: Array<Record<string, unknown>>;
      categoryVolumes: Array<Record<string, unknown>>;
      auditTrail: Array<Record<string, unknown>>;
    }>("/admin/blogs/analytics");
  },
};
