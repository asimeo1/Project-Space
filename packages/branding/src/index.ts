/**
 * Central branding configuration.
 * Platform name/domain/logo are unset — never hardcode placeholders in UI.
 * Values should ultimately load from branding_config / env in Phase 1+.
 */

export type BrandingConfig = {
  /** Public product name. Empty until Decision Register BRAND-NAME is accepted. */
  displayName: string;
  slogan: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  supportEmail: string | null;
  /** Origins used for absolute links / Open Graph once domain is set */
  publicOrigin: string | null;
  sandboxOrigin: string | null;
};

export const brandingConfig: BrandingConfig = {
  displayName: process.env.BRAND_DISPLAY_NAME ?? "",
  slogan: process.env.BRAND_SLOGAN ?? "",
  logoUrl: process.env.BRAND_LOGO_URL ?? null,
  faviconUrl: process.env.BRAND_FAVICON_URL ?? null,
  supportEmail: process.env.BRAND_SUPPORT_EMAIL ?? null,
  publicOrigin: process.env.PUBLIC_ORIGIN ?? null,
  sandboxOrigin: process.env.SANDBOX_ORIGIN ?? null,
};

export function requireBrandDisplayName(): string {
  if (!brandingConfig.displayName) {
    throw new Error(
      "BRAND_DISPLAY_NAME is not configured. Set branding via env/branding_config (Decision Register BRAND-NAME).",
    );
  }
  return brandingConfig.displayName;
}
