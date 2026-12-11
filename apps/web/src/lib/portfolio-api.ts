import type {
  BoundedPartStyle,
  ModulePartKey,
  PortfolioDiscipline,
  ProfileModuleDefinition,
  SanitizerDiagnostic,
} from "@retro-social/shared";
import { publicApiRequest } from "./public-api";

export interface PublicPortfolioMediaItem {
  mediaObjectId: string;
  role:
    | "primary"
    | "wip"
    | "final"
    | "poster"
    | "audio_track"
    | "video_clip"
    | "gallery_frame"
    | "turnaround_frame";
  displayOrder: number;
  caption: string;
  altText: string;
  mediaKind: "image" | "animated_image" | "audio" | "video";
  durationMs: number | null;
  waveformPeaksJsonb: number[] | null;
  /** Optional local static asset URL override for demo/curated items */
  url?: string;
}

export interface PublicPortfolioItem {
  id: string;
  collectionId: string;
  discipline: PortfolioDiscipline;
  title: string;
  description: string;
  locale: string;
  isFeatured: boolean;
  displayOrder: number;
  createdYearMonth: string | null;
  toolsTagsJson: string[];
  creditsText: string;
  rightsDeclaration: string;
  metadataJsonb: Record<string, unknown>;
  viewCount: number;
  favoriteCount: number;
  createdAt: string;
  media: PublicPortfolioMediaItem[];
}

export interface PublicPortfolioCollection {
  id: string;
  slug: string;
  discipline: PortfolioDiscipline;
  title: string;
  description: string;
  locale: string;
  defaultPreset: string;
  sortMode: "manual" | "newest" | "popular" | "duration";
  displayOrder: number;
}

export interface GuestbookEntryItem {
  id: string;
  bodyText: string;
  status: string;
  ownerHidden: boolean;
  createdAt: string;
  authorUserId: string;
  authorUsername: string;
  authorDisplayName: string;
}

export interface ProfileTranslationItem {
  locale: string;
  headline: string;
  aboutMe: string;
  whoIdLikeToMeet: string;
  customNavLabelsJson: Record<string, string>;
}

export function fetchPublicPortfolioCollections(username: string) {
  return publicApiRequest<{ items: PublicPortfolioCollection[] }>(
    `/users/${encodeURIComponent(username)}/portfolio/collections`,
  );
}

export function fetchPublicPortfolioCollectionItems(
  username: string,
  collectionSlug: string,
  params?: Record<string, string>,
) {
  const qs = params ? new URLSearchParams(params).toString() : "";
  return publicApiRequest<{ collection: PublicPortfolioCollection; items: PublicPortfolioItem[] }>(
    `/users/${encodeURIComponent(username)}/portfolio/collections/${encodeURIComponent(collectionSlug)}/items${qs ? `?${qs}` : ""}`,
  );
}

export function toggleFavoritePortfolioItem(itemId: string, favorite: boolean, csrfToken: string) {
  return publicApiRequest<{ itemId: string; favorited: boolean; favoriteCount: number }>(
    `/portfolio/items/${encodeURIComponent(itemId)}/favorite`,
    {
      method: favorite ? "POST" : "DELETE",
      csrfToken,
      body: favorite ? {} : undefined,
    },
  );
}

export function fetchProfileGuestbook(username: string) {
  return publicApiRequest<{ items: GuestbookEntryItem[] }>(
    `/users/${encodeURIComponent(username)}/guestbook`,
  );
}

export function postProfileGuestbookEntry(username: string, bodyText: string, csrfToken: string) {
  return publicApiRequest<{ entry: GuestbookEntryItem; moderationStatus: string }>(
    `/users/${encodeURIComponent(username)}/guestbook`,
    {
      method: "POST",
      csrfToken,
      body: { bodyText },
    },
  );
}

export function fetchProfileTranslations(username: string) {
  return publicApiRequest<{ items: ProfileTranslationItem[] }>(
    `/users/${encodeURIComponent(username)}/translations`,
  );
}

export function fetchStudioModuleCatalog(q?: string, category?: string) {
  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  if (category && category !== "all") qs.set("category", category);
  const s = qs.toString();
  return publicApiRequest<{
    items: ProfileModuleDefinition[];
    disciplines: Record<PortfolioDiscipline, string>;
  }>(`/profile/studio/modules/catalog${s ? `?${s}` : ""}`);
}

export function compileStudioModuleCss(
  cssSource: string,
  instanceIds: string[],
  csrfToken: string,
) {
  return publicApiRequest<{
    compiledStylesByInstance: Record<string, Partial<Record<ModulePartKey, BoundedPartStyle>>>;
    sandboxFallbackRules: string[];
    diagnostics: SanitizerDiagnostic[];
    syncedRuleCount: number;
    rejectedDeclarationCount: number;
  }>("/profile/studio/modules/compile-css", {
    method: "POST",
    csrfToken,
    body: { cssSource, instanceIds },
  });
}

export function resolvePortfolioMediaUrl(media: PublicPortfolioMediaItem): string {
  if (media.url && /^\/(?:theme-assets|api|assets|icons)\/[a-zA-Z0-9._/-]+$/i.test(media.url)) {
    return media.url;
  }
  return `/api/media/${encodeURIComponent(media.mediaObjectId)}/file?variant=display`;
}
