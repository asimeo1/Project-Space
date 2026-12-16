/**
 * Typed Weblune brand-asset registry.
 *
 * Final logos and production-approved wordmarks are NOT present. Resolution is
 * deterministic and fails closed to an accessible text fallback. Theme IDs match
 * `@retro-social/themes` and must not be renamed.
 */

export const BRAND_THEME_KEYS = [
  "classic",
  "cyberwave",
  "aero-paradise",
  "metro-pulse",
  "soft-club-99",
  "sugar-exe",
  "midnight-scene",
  "liquid-chrome",
  "virtual-sunset",
  "terminal-86",
  "tokyo-pocket",
  "jelly-hardware",
] as const;

export type BrandThemeKey = (typeof BRAND_THEME_KEYS)[number];

export const BRAND_ASSET_ROLES = [
  "wordmark",
  "compactMark",
  "headerDesktop",
  "headerCompact",
  "decorative",
  "badge88x31",
] as const;

export type BrandAssetRole = (typeof BRAND_ASSET_ROLES)[number];

export const BRAND_CONTRASTS = ["light", "dark", "auto"] as const;
export type BrandContrast = (typeof BRAND_CONTRASTS)[number];

export const BRAND_VIEWPORTS = ["desktop", "compact"] as const;
export type BrandViewport = (typeof BRAND_VIEWPORTS)[number];

export type BrandAssetRecord = {
  themeKey: BrandThemeKey | "shared";
  role: BrandAssetRole;
  contrast: BrandContrast;
  viewport: BrandViewport;
  /** Public URL when a reviewed asset exists; otherwise null. */
  src: string | null;
  width: number;
  height: number;
  approvedForProduction: boolean;
};

export type ResolveBrandAssetInput = {
  themeKey: string;
  role: BrandAssetRole;
  contrast?: BrandContrast;
  viewport?: BrandViewport;
  brandName?: string;
};

export type BrandAssetResolution =
  | {
      kind: "asset";
      src: string;
      width: number;
      height: number;
      alt: string;
      themeKey: BrandThemeKey | "shared";
      role: BrandAssetRole;
      contrast: BrandContrast;
      viewport: BrandViewport;
    }
  | {
      kind: "text";
      text: string;
      alt: string;
      themeKey: BrandThemeKey | "shared";
      role: BrandAssetRole;
      contrast: BrandContrast;
      viewport: BrandViewport;
      reason: "missing_asset" | "unapproved_asset" | "unknown_theme";
    };

const DEFAULT_DIMENSIONS: Record<BrandAssetRole, { width: number; height: number }> = {
  wordmark: { width: 240, height: 48 },
  compactMark: { width: 32, height: 32 },
  headerDesktop: { width: 320, height: 64 },
  headerCompact: { width: 160, height: 40 },
  decorative: { width: 88, height: 31 },
  badge88x31: { width: 88, height: 31 },
};

/**
 * Intentionally empty of production artwork. Entries may be added later without
 * changing theme IDs. Until then every lookup returns the text fallback.
 */
export const BRAND_ASSET_REGISTRY: readonly BrandAssetRecord[] = [];

function isBrandThemeKey(value: string): value is BrandThemeKey {
  return (BRAND_THEME_KEYS as readonly string[]).includes(value);
}

function contrastScore(requested: BrandContrast, candidate: BrandContrast): number {
  if (candidate === requested) return 3;
  if (candidate === "auto" || requested === "auto") return 2;
  return 0;
}

function viewportScore(requested: BrandViewport, candidate: BrandViewport): number {
  return candidate === requested ? 2 : 0;
}

export function resolveBrandAsset(input: ResolveBrandAssetInput): BrandAssetResolution {
  const contrast = input.contrast ?? "auto";
  const viewport = input.viewport ?? "desktop";
  const brandName = (input.brandName ?? "Weblune").trim() || "Weblune";
  const themeKey = isBrandThemeKey(input.themeKey) ? input.themeKey : "shared";
  const unknownTheme = !isBrandThemeKey(input.themeKey);

  const candidates = BRAND_ASSET_REGISTRY.filter(
    (row) =>
      row.role === input.role &&
      (row.themeKey === themeKey || row.themeKey === "shared") &&
      contrastScore(contrast, row.contrast) > 0,
  ).sort((a, b) => {
    const themeRank = (row: BrandAssetRecord) => (row.themeKey === themeKey ? 1 : 0);
    return (
      themeRank(b) - themeRank(a) ||
      contrastScore(contrast, b.contrast) - contrastScore(contrast, a.contrast) ||
      viewportScore(viewport, b.viewport) - viewportScore(viewport, a.viewport)
    );
  });

  const chosen = candidates[0];
  const dims = DEFAULT_DIMENSIONS[input.role];
  const alt = `${brandName} ${input.role}`;

  if (!chosen || !chosen.src) {
    return {
      kind: "text",
      text: brandName,
      alt,
      themeKey,
      role: input.role,
      contrast,
      viewport,
      reason: unknownTheme ? "unknown_theme" : "missing_asset",
    };
  }

  if (!chosen.approvedForProduction) {
    return {
      kind: "text",
      text: brandName,
      alt,
      themeKey,
      role: input.role,
      contrast,
      viewport,
      reason: "unapproved_asset",
    };
  }

  return {
    kind: "asset",
    src: chosen.src,
    width: chosen.width || dims.width,
    height: chosen.height || dims.height,
    alt,
    themeKey: chosen.themeKey,
    role: chosen.role,
    contrast: chosen.contrast,
    viewport: chosen.viewport,
  };
}
