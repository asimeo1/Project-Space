import type {
  BoundedPartStyle,
  CuratedStudioFont,
  DecorativePlacementZone,
  ModulePartKey,
  PortableLayoutExportV1,
  ProfileLayoutDocumentV1,
  ProfileLayoutDocumentV2,
  SanitizerDiagnostic,
  SpaceHeyImportReport,
} from "@retro-social/shared";
import type { PublicProfileAppearance } from "./profile-owner-theme";
import { publicApiRequest, type PublicApiResult } from "./public-api";

export interface StudioStateResponse {
  draft: {
    draftVersion: number;
    document: ProfileLayoutDocumentV1;
    documentV2?: ProfileLayoutDocumentV2 | null;
    htmlSource: string;
    cssSource: string;
    editorMode: "visual" | "hybrid" | "custom_code";
    syncTier: number;
    diagnostics: SanitizerDiagnostic[];
    lastSavedAt: string;
  };
  published: {
    isCustomLayoutActive: boolean;
    activeRevisionId: string | null;
    publishedRevisionNumber: number;
    lastPublishedAt: string | null;
    fallbackEnforcedReason: string | null;
  };
  pendingRevision: {
    id: string;
    revisionNumber: number;
    status: string;
    createdAt: string;
  } | null;
  securityPolicyVersion: string;
  budgets: {
    maxHtmlBytes: number;
    maxCssBytes: number;
    maxSections: number;
    maxBlocksTotal: number;
    maxCssSelectors: number;
    maxImages: number;
    maxUndoHistory: number;
  };
  curatedFonts: CuratedStudioFont[];
  decorativeZones: DecorativePlacementZone[];
  protectedHostSections: Array<{ id: string; label: string; reason: string }>;
}

export interface StudioAssetItem {
  id: string;
  slug: string;
  name: string;
  description?: string;
  assetType: string;
  category: string;
  aesthetic: string;
  dominantColor: string;
  tags: string[];
  previewSpec: Record<string, unknown>;
  storageKey?: string | null;
  thumbnailUrl?: string | null;
  displayUrl?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  isSeamless: boolean;
  sourceType: string;
  licenseSpdx: string;
  licenseEvidenceUrl?: string | null;
  creatorAttribution: string;
  attributionText: string;
  attributionRequired?: boolean;
  assetVersion?: number;
  sha256Hash?: string | null;
  entitlementTier: string;
  isFavorited: boolean;
  lastUsedAt?: string | null;
}

export interface StudioAssetCollection {
  id: string;
  slug: string;
  name: string;
  description: string;
  aesthetic: string;
  isFeatured: boolean;
  assetCount: number;
}

export interface StudioCreativeCategory {
  id: string;
  slug: string;
  label: string;
  scope: string;
  description: string;
  sortOrder: number;
}

export function toWebAssetFileUrl(apiPath: string | null | undefined): string | null {
  if (!apiPath) return null;
  if (apiPath.startsWith("/v1/")) return `/api/${apiPath.slice(4)}`;
  return apiPath;
}

export interface StudioMediaItem {
  mediaId: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  uploadState: string;
  moderationState: string;
  approvedUrl: string | null;
  thumbUrl: string | null;
  createdAt: string;
}

export interface StudioRevisionItem {
  id: string;
  revisionNumber: number;
  status: string;
  isActive: boolean;
  securityPolicyVersion: string;
  changeSummary: string;
  moderationItemId: string | null;
  publishedAt: string | null;
  createdAt: string;
}

export interface PublicUserLayoutResponse {
  hasCustomLayout: boolean;
  sandboxRenderUrl: string | null;
  revisionNumber: number | null;
  securityPolicyVersion: string;
  contentHash?: string;
  expiresAt?: string;
  canvasBackground?: {
    pageBackgroundColor: string;
    pageBackgroundGradient: string | null;
    pageBackgroundRepeat: "repeat" | "no-repeat" | "repeat-x" | "repeat-y";
    pageBackgroundSize: "auto" | "cover" | "contain";
  } | null;
  profileAppearance?: PublicProfileAppearance | null;
  layoutV2?: ProfileLayoutDocumentV2 | null;
  compiledModuleStyles?: Record<string, Partial<Record<ModulePartKey, BoundedPartStyle>>> | null;
}

export function fetchStudioState(): Promise<PublicApiResult<StudioStateResponse>> {
  return publicApiRequest<StudioStateResponse>("/profile/studio/state");
}

export function saveStudioDraft(
  csrfToken: string,
  payload: {
    expectedDraftVersion: number;
    document: ProfileLayoutDocumentV1;
    documentV2?: ProfileLayoutDocumentV2 | null;
    htmlSource?: string;
    cssSource?: string;
    syncMode?: "visual" | "code" | "split";
  },
) {
  return publicApiRequest<StudioStateResponse["draft"]>("/profile/studio/draft", {
    method: "PUT",
    csrfToken,
    body: payload,
  });
}

export function syncStudioWorkspace(
  csrfToken: string,
  payload: {
    direction: "visual_to_code" | "code_to_visual";
    document?: ProfileLayoutDocumentV1;
    htmlSource?: string;
    cssSource?: string;
  },
) {
  return publicApiRequest<{
    direction: string;
    document: ProfileLayoutDocumentV1;
    htmlSource: string;
    cssSource: string;
    sanitizedHtml: string;
    sanitizedCss: string;
    syncTier: number;
    preservedIslandsCount?: number;
    diagnostics: SanitizerDiagnostic[];
    rejected: boolean;
  }>("/profile/studio/sync", {
    method: "POST",
    csrfToken,
    body: payload,
  });
}

export function createStudioPreview(
  csrfToken: string,
  payload: {
    document?: ProfileLayoutDocumentV1;
    htmlSource?: string;
    cssSource?: string;
  },
) {
  return publicApiRequest<{
    sandboxRenderUrl: string;
    expiresAt: string;
    securityPolicyVersion: string;
    contentHash: string;
    diagnostics: SanitizerDiagnostic[];
    unapprovedMediaIds: string[];
  }>("/profile/studio/preview", {
    method: "POST",
    csrfToken,
    body: payload,
  });
}

export function publishStudioLayout(
  csrfToken: string,
  payload: {
    document?: ProfileLayoutDocumentV1;
    documentV2?: ProfileLayoutDocumentV2 | null;
    htmlSource?: string;
    cssSource?: string;
    changeSummary?: string;
  },
) {
  return publicApiRequest<{
    revisionId: string;
    revisionNumber: number;
    moderationItemId: string;
    moderationState: string;
    published: boolean;
    securityPolicyVersion: string;
    diagnostics: SanitizerDiagnostic[];
  }>("/profile/studio/publish", {
    method: "POST",
    csrfToken,
    body: payload,
  });
}

export function fetchStudioRevisions() {
  return publicApiRequest<{ activeRevisionId: string | null; items: StudioRevisionItem[] }>(
    "/profile/studio/revisions",
  );
}

export function restoreStudioRevision(csrfToken: string, revisionId: string) {
  return publicApiRequest<{
    revisionId: string;
    revisionNumber: number;
    moderationState: string;
    published: boolean;
  }>(`/profile/studio/revisions/${encodeURIComponent(revisionId)}/restore`, {
    method: "POST",
    csrfToken,
    body: {},
  });
}

export function resetStudioLayoutToDefault(csrfToken: string, resetDraft = true) {
  return publicApiRequest<{
    isCustomLayoutActive: boolean;
    resetDraft: boolean;
    draftVersion: number | null;
  }>("/profile/studio/reset-default", {
    method: "POST",
    csrfToken,
    body: { resetDraft },
  });
}

export function importStudioLayout(
  csrfToken: string,
  payload: { rawInput: string; applyToDraft?: boolean; expectedDraftVersion?: number },
) {
  return publicApiRequest<{
    importId: string;
    document: ProfileLayoutDocumentV1;
    htmlSource: string;
    cssSource: string;
    report: SpaceHeyImportReport;
    appliedDraft: StudioStateResponse["draft"] | null;
  }>("/profile/studio/import", {
    method: "POST",
    csrfToken,
    body: payload,
  });
}

export function exportStudioLayout() {
  return publicApiRequest<PortableLayoutExportV1>("/profile/studio/export");
}

export function fetchStudioAssets(params: {
  assetType?: string;
  category?: string;
  aesthetic?: string;
  collection?: string;
  q?: string;
  freeOnly?: boolean;
  favoritesOnly?: boolean;
  recentOnly?: boolean;
  sort?: "featured" | "name" | "recent";
  page?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params.assetType) qs.set("assetType", params.assetType);
  if (params.category) qs.set("category", params.category);
  if (params.aesthetic) qs.set("aesthetic", params.aesthetic);
  if (params.collection) qs.set("collection", params.collection);
  if (params.q) qs.set("q", params.q);
  if (params.freeOnly) qs.set("freeOnly", "true");
  if (params.favoritesOnly) qs.set("favoritesOnly", "true");
  if (params.recentOnly) qs.set("recentOnly", "true");
  if (params.sort) qs.set("sort", params.sort);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return publicApiRequest<{
    items: StudioAssetItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>(`/profile/studio/assets${suffix}`);
}

export function fetchStudioAssetCollections() {
  return publicApiRequest<{ items: StudioAssetCollection[] }>("/studio/asset-collections");
}

export function fetchStudioAssetCategories(scope?: "asset" | "layout" | "both") {
  const suffix = scope ? `?scope=${encodeURIComponent(scope)}` : "";
  return publicApiRequest<{ items: StudioCreativeCategory[] }>(`/studio/asset-categories${suffix}`);
}

export function recordStudioAssetUse(csrfToken: string, assetId: string) {
  return publicApiRequest<{ assetId: string; lastUsedAt: string }>(
    `/profile/studio/assets/${encodeURIComponent(assetId)}/use`,
    {
      method: "POST",
      csrfToken,
      body: {},
    },
  );
}

export function toggleStudioAssetFavorite(csrfToken: string, assetId: string, favorited: boolean) {
  return publicApiRequest<{ assetId: string; isFavorited: boolean }>(
    `/profile/studio/assets/${encodeURIComponent(assetId)}/favorite`,
    {
      method: favorited ? "POST" : "DELETE",
      csrfToken,
      body: favorited ? {} : undefined,
    },
  );
}

export function fetchStudioMedia() {
  return publicApiRequest<{ items: StudioMediaItem[] }>("/profile/studio/media");
}

export function initiateStudioMediaUpload(
  csrfToken: string,
  declaredMime: string,
  declaredSizeBytes: number,
) {
  return publicApiRequest<{
    mediaId: string;
    uploadUrl: string;
    requiredHeaders?: Record<string, string>;
  }>("/profile/studio/media/uploads/initiate", {
    method: "POST",
    csrfToken,
    body: { declaredMime, declaredSizeBytes },
  });
}

export function completeStudioMediaUpload(csrfToken: string, mediaId: string) {
  return publicApiRequest<{
    mediaId: string;
    moderationState: string;
  }>(`/profile/studio/media/uploads/${encodeURIComponent(mediaId)}/complete`, {
    method: "POST",
    csrfToken,
    body: {},
  });
}

export function fetchPublicUserLayout(username: string) {
  return publicApiRequest<PublicUserLayoutResponse>(
    `/users/${encodeURIComponent(username)}/layout`,
  );
}
