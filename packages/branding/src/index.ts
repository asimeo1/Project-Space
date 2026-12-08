/**
 * Central branding configuration (public fields only).
 * Never place secrets here — this package may be imported by the browser bundle.
 */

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
  return brandingConfig.displayName || "Project Space";
}
