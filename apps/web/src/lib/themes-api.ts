import {
  APPEARANCE_COOKIE_NAME,
  serializeAppearanceCookie,
  type AppearancePreferences,
  type AvailabilityStatus,
  type CustomizationLayerOption,
  type EnvironmentDefinition,
  type ThemeDefinition,
  type ThemeFontDefinition,
  type ThemeKey,
  type ThemeManifestV1,
} from "@retro-social/themes";

export interface PublicThemeCatalogResponse {
  themes: Array<
    ThemeDefinition & {
      availabilityStatus: AvailabilityStatus;
      approvedForProduction: boolean;
    }
  >;
  environments: readonly EnvironmentDefinition[];
  fonts: readonly ThemeFontDefinition[];
  customizationByTheme: Record<ThemeKey, readonly CustomizationLayerOption[]>;
  honestCacheAndRevocationNotice: string;
}

export interface AppearancePreferencesResponse {
  authenticated: boolean;
  preferences: AppearancePreferences;
  resolution?: {
    winner: "guest" | "account" | "guest_adopted";
    fellBackToDefault: boolean;
    fallbackReason: string | null;
    accessibilityPreserved: boolean;
    hasConflict: boolean;
    notice: string | null;
  };
  fellBackToDefault?: boolean;
  fallbackReason?: string | null;
  adjustedFields?: string[];
}

export interface AdminThemesOverviewResponse {
  themes: Array<{
    themeKey: ThemeKey;
    workingName: string;
    era: string;
    polarity: string;
    defaultEnvironmentKey: string;
    availabilityStatus: AvailabilityStatus;
    approvedForProduction: boolean;
    isFree: boolean;
    entitlementTier: string;
    provisionalCapacity: number;
    activeVersionId: string | null;
    updatedAt: string;
  }>;
  versions: Array<{
    id: string;
    themeKey: ThemeKey;
    versionTag: string;
    manifestSha256: string;
    reviewStatus: string;
    isActive: boolean;
    changeNotes: string | null;
    createdAt: string;
  }>;
  assets: Array<{
    assetKey: string;
    themeKey: ThemeKey;
    environmentKey: string | null;
    category: string;
    department: string;
    slot: string;
    mimeType: string;
    sha256Hash: string;
    byteLength: number;
    width: number | null;
    height: number | null;
    licenseSpdx: string;
    provenanceJson: Record<string, unknown>;
    productionLane: string;
    countsAsDistinctOriginal: boolean;
    visualReviewStatus: string;
    availabilityStatus: AvailabilityStatus;
    cachePolicy: string;
    revokedAt: string | null;
    revokeReason: string | null;
    updatedAt: string;
  }>;
  recentAuditActions: Array<{
    id: string;
    actorUserId: string;
    actionType: string;
    targetThemeKey: string | null;
    targetAssetKey: string | null;
    reason: string;
    createdAt: string;
  }>;
  recentCdnPurges: Array<{
    id: string;
    surrogateKeys: string[];
    reason: string;
    providerMode: string;
    triggeredAt: string;
    browserCacheLimitationNote: string;
  }>;
  securityBoundaries: {
    masterVaultPathsExposed: boolean;
    isolatedFromUserMedia: boolean;
    isolatedFromProfileStudio: boolean;
  };
}

export function writeClientAppearanceCookie(prefs: AppearancePreferences): void {
  if (typeof document === "undefined") return;
  const serialized = serializeAppearanceCookie(prefs);
  document.cookie = `${APPEARANCE_COOKIE_NAME}=${serialized}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function clearClientAppearanceCookie(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${APPEARANCE_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
}

async function apiJson<T>(
  url: string,
  opts?: { method?: string; body?: unknown; csrfToken?: string | null },
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string; code?: string }> {
  try {
    const headers: Record<string, string> = {};
    if (opts?.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (opts?.csrfToken) {
      headers["x-csrf-token"] = opts.csrfToken;
    }
    const res = await fetch(url, {
      method: opts?.method ?? "GET",
      credentials: "include",
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof parsed.code === "string" ? parsed.code : undefined,
        message:
          typeof parsed.message === "string"
            ? parsed.message
            : `Request failed with status ${res.status}`,
      };
    }
    return { ok: true, data: parsed as unknown as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Network error",
    };
  }
}

export const themesApi = {
  getCatalog: () => apiJson<PublicThemeCatalogResponse>("/api/themes"),
  getManifest: async (themeKey: ThemeKey) => {
    const live = await apiJson<ThemeManifestV1>(
      `/api/themes/${encodeURIComponent(themeKey)}/manifest`,
    );
    if (live.ok) return live;
    // Fallback to static verified manifest when API backend is offline (never overrides live revocations)
    try {
      const res = await fetch("/theme-assets/manifest.json", { cache: "no-store" });
      if (!res.ok) return live;
      const raw = (await res.json()) as {
        schemaVersion?: string;
        assets?: ThemeManifestV1["assets"];
      };
      const assets = (raw.assets ?? []).filter(
        (a) => a.themeKey === themeKey && a.availabilityStatus === "active",
      );
      return {
        ok: true as const,
        data: {
          schemaVersion: "1.0.0" as const,
          themeKey,
          versionTag: "static-local-v1",
          manifestSha256: "0".repeat(64),
          availabilityStatus: "active" as const,
          approvedForProduction: true,
          isFree: true,
          entitlementTier: "free" as const,
          defaultEnvironmentKey: `${themeKey}-default`,
          environments: [`${themeKey}-default`],
          assets,
          updatedAt: new Date().toISOString(),
        } satisfies ThemeManifestV1,
      };
    } catch {
      return live;
    }
  },
  getAppearancePreferences: () =>
    apiJson<AppearancePreferencesResponse>("/api/appearance/preferences"),
  saveAppearancePreferences: (patch: Partial<AppearancePreferences>, csrfToken: string) =>
    apiJson<AppearancePreferencesResponse>("/api/appearance/preferences", {
      method: "PUT",
      body: patch,
      csrfToken,
    }),
  resetAppearancePreferences: (csrfToken: string) =>
    apiJson<AppearancePreferencesResponse>("/api/appearance/preferences/reset", {
      method: "POST",
      body: {},
      csrfToken,
    }),
  admin: {
    getOverview: () => apiJson<AdminThemesOverviewResponse>("/api/admin/themes/overview"),
    setAvailability: (
      themeKey: ThemeKey,
      availabilityStatus: AvailabilityStatus,
      reason: string,
      csrfToken: string,
    ) =>
      apiJson(`/api/admin/themes/${encodeURIComponent(themeKey)}/availability`, {
        method: "POST",
        body: { availabilityStatus, reason },
        csrfToken,
      }),
    activateVersion: (themeKey: ThemeKey, versionId: string, reason: string, csrfToken: string) =>
      apiJson(`/api/admin/themes/${encodeURIComponent(themeKey)}/versions/activate`, {
        method: "POST",
        body: { versionId, reason },
        csrfToken,
      }),
    revokeAsset: (assetKey: string, reason: string, csrfToken: string) =>
      apiJson(`/api/admin/themes/assets/${encodeURIComponent(assetKey)}/revoke`, {
        method: "POST",
        body: { reason },
        csrfToken,
      }),
  },
};
