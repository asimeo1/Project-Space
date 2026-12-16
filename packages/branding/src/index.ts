/**
 * Central branding configuration (public fields only).
 * Never place secrets here — this package may be imported by the browser bundle.
 *
 * Canonical public name: Weblune. Internal codename remains Project Space.
 * Env overrides (`BRAND_DISPLAY_NAME` / `NEXT_PUBLIC_BRAND_DISPLAY_NAME`) win when set.
 */

export {
  BRAND_ASSET_ROLES,
  BRAND_CONTRASTS,
  BRAND_VIEWPORTS,
  resolveBrandAsset,
  type BrandAssetResolution,
  type BrandAssetRole,
  type BrandContrast,
  type BrandViewport,
  type ResolveBrandAssetInput,
} from "./assets.js";

export const CANONICAL_PUBLIC_BRAND_NAME = "Weblune";
export const CANONICAL_INTERNAL_PROJECT_NAME = "Project Space";
export const CANONICAL_DEFAULT_SLOGAN = "Your corner of the classic web";
export const CANONICAL_METADATA_DESCRIPTION =
  "Nostalgic, customizable early-2000s social networking.";

export type BrandingConfig = {
  displayName: string;
  slogan: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  supportEmail: string | null;
  publicOrigin: string | null;
  sandboxOrigin: string | null;
};

function readPublic(name: string): string {
  if (typeof process === "undefined") return "";
  return process.env[name] ?? "";
}

export const brandingConfig: BrandingConfig = {
  displayName: readPublic("BRAND_DISPLAY_NAME") || readPublic("NEXT_PUBLIC_BRAND_DISPLAY_NAME"),
  slogan: readPublic("BRAND_SLOGAN") || readPublic("NEXT_PUBLIC_BRAND_SLOGAN"),
  logoUrl: readPublic("BRAND_LOGO_URL") || readPublic("NEXT_PUBLIC_BRAND_LOGO_URL") || null,
  faviconUrl:
    readPublic("BRAND_FAVICON_URL") || readPublic("NEXT_PUBLIC_BRAND_FAVICON_URL") || null,
  supportEmail: readPublic("BRAND_SUPPORT_EMAIL") || null,
  publicOrigin: readPublic("PUBLIC_ORIGIN") || readPublic("NEXT_PUBLIC_PUBLIC_ORIGIN") || null,
  sandboxOrigin: readPublic("SANDBOX_ORIGIN") || readPublic("NEXT_PUBLIC_SANDBOX_ORIGIN") || null,
};

export function getDisplayTitle(): string {
  return brandingConfig.displayName.trim() || CANONICAL_PUBLIC_BRAND_NAME;
}

export function getBrandSlogan(): string {
  return brandingConfig.slogan.trim() || CANONICAL_DEFAULT_SLOGAN;
}

export function getMetadataDescription(): string {
  return brandingConfig.slogan.trim() || CANONICAL_METADATA_DESCRIPTION;
}

/** Interpolate `{brand}` in a public-facing template. */
export function formatBrandCopy(template: string, brand = getDisplayTitle()): string {
  return template.replaceAll("{brand}", brand);
}
