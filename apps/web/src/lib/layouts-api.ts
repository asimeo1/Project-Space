import { publicApiRequest } from "./public-api";

export interface CommunityLayoutSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  layoutKind: "official" | "community";
  categorySlug: string;
  aesthetic: string;
  tags: string[];
  isFeatured: boolean;
  favoritesCount: number;
  qualifiedApplyCount: number;
  popularityScore: number;
  publishedAt: string | null;
  author: {
    username: string;
    displayName: string;
  };
  publishedRevisionNumber: number;
  previewTheme: Record<string, unknown> | null;
  isFavorited: boolean;
}

export interface CommunityLayoutDetail extends Omit<
  CommunityLayoutSummary,
  "previewTheme" | "publishedRevisionNumber"
> {
  publishedRevision: {
    id: string;
    revisionNumber: number;
    securityPolicyVersion: string;
    changeSummary: string;
    createdAt: string;
  };
  referencedAssets: Array<{
    slug: string;
    name: string;
    assetType: string;
    dominantColor: string;
  }>;
}

export interface MyLayoutSubmissionItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  categorySlug: string;
  aesthetic: string;
  tags: string[];
  status: string;
  isFeatured: boolean;
  favoritesCount: number;
  qualifiedApplyCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  latestRevisionNumber: number;
  latestRevisionStatus: string;
  latestReviewNotes: string | null;
}

export function fetchCommunityLayouts(params: {
  tab?: "featured" | "popular" | "newest" | "official" | "favorites";
  category?: string;
  aesthetic?: string;
  q?: string;
  page?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params.tab) qs.set("tab", params.tab);
  if (params.category) qs.set("category", params.category);
  if (params.aesthetic) qs.set("aesthetic", params.aesthetic);
  if (params.q) qs.set("q", params.q);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return publicApiRequest<{
    items: CommunityLayoutSummary[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>(`/layouts${suffix}`);
}

export function fetchLayoutCategories() {
  return publicApiRequest<{
    items: Array<{ id: string; slug: string; label: string; description: string }>;
  }>("/layouts/categories");
}

export function fetchCommunityLayoutDetail(slug: string) {
  return publicApiRequest<CommunityLayoutDetail>(`/layouts/${encodeURIComponent(slug)}`);
}

export function createCommunityLayoutPreview(slug: string) {
  return publicApiRequest<{
    sandboxRenderUrl: string;
    expiresAt: string;
    securityPolicyVersion: string;
    revisionNumber: number;
  }>(`/layouts/${encodeURIComponent(slug)}/preview`, {
    method: "POST",
    body: {},
  });
}

export function fetchCommunityLayoutSource(slug: string) {
  return publicApiRequest<{
    layoutId: string;
    slug: string;
    title: string;
    revisionNumber: number;
    securityPolicyVersion: string;
    htmlSource: string;
    cssSource: string;
    assetRefs: string[];
    sourceSha256: string;
  }>(`/layouts/${encodeURIComponent(slug)}/source`);
}

export function applyCommunityLayout(csrfToken: string, slug: string, publishNow = false) {
  return publicApiRequest<{
    applied: boolean;
    layoutId: string;
    layoutSlug: string;
    derivedFromRevisionId: string;
    draftVersion: number;
    backupRevisionId: string | null;
    publishResult: { published: boolean; revisionId: string; moderationState: string } | null;
  }>(`/layouts/${encodeURIComponent(slug)}/apply`, {
    method: "POST",
    csrfToken,
    body: { publishNow },
  });
}

export function toggleCommunityLayoutFavorite(csrfToken: string, slug: string, favorited: boolean) {
  return publicApiRequest<{
    layoutId: string;
    slug: string;
    isFavorited: boolean;
    favoritesCount: number;
  }>(`/layouts/${encodeURIComponent(slug)}/favorite`, {
    method: favorited ? "POST" : "DELETE",
    csrfToken,
    body: favorited ? {} : undefined,
  });
}

export function reportCommunityLayout(
  csrfToken: string,
  slug: string,
  payload: { reasonCategory: string; details: string },
) {
  return publicApiRequest<{
    reported: boolean;
    caseId: string;
    caseRef: string;
    layoutId: string;
    slug: string;
  }>(`/layouts/${encodeURIComponent(slug)}/report`, {
    method: "POST",
    csrfToken,
    body: payload,
  });
}

export function fetchMyLayoutSubmissions() {
  return publicApiRequest<{ items: MyLayoutSubmissionItem[] }>("/layouts/mine");
}

export function submitCommunityLayout(
  csrfToken: string,
  payload: {
    title: string;
    description: string;
    categorySlug: string;
    aesthetic: string;
    tags: string[];
    changeSummary?: string;
    fromActiveDraft?: boolean;
  },
) {
  return publicApiRequest<{
    layoutId: string;
    slug: string;
    status: string;
    revisionId: string;
    revisionNumber: number;
    moderationItemId: string;
    strippedPrivateMediaCount: number;
    securityPolicyVersion: string;
  }>("/layouts/submissions", {
    method: "POST",
    csrfToken,
    body: payload,
  });
}

export function withdrawOrRetireMyLayout(
  csrfToken: string,
  layoutId: string,
  mode: "withdraw" | "retire",
) {
  return publicApiRequest<{ layoutId: string; slug: string; status: string }>(
    `/layouts/submissions/${encodeURIComponent(layoutId)}/${mode}`,
    {
      method: "POST",
      csrfToken,
      body: {},
    },
  );
}
