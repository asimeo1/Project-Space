import { getDefaultAppearancePreferences, type AppearancePreferences } from "@retro-social/themes";

/**
 * Matches personal user profile routes (`/u/[username]`), where the visitor's
 * global website theme must be temporarily suspended in favor of canonical
 * Project Space Classic host chrome + the profile owner's published appearance.
 */
export function isPersonalProfilePathname(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return /^\/u\/[^/]+(?:\/.*)?$/.test(pathname);
}

/**
 * Produces the canonical Project Space Classic appearance used while a visitor
 * views a personal profile route (`/u/[username]`).
 *
 * - Suspends visitor theme, environment, background, patterns, textures,
 *   overlays, ornaments, custom cursor, ambient/interaction animations, and
 *   sound effects.
 * - Preserves the visitor's explicit accessibility overrides (`highContrastMode`,
 *   `reducedMotionMode`, `textScale`).
 * - Never mutates or overwrites the visitor's saved preferences.
 */
export function buildSuspendedProfilePreferences(
  visitorPrefs: AppearancePreferences,
): AppearancePreferences {
  const classic = getDefaultAppearancePreferences("classic");
  return {
    ...classic,
    themeKey: "classic",
    environmentKey: "portal-daylight",
    backgroundKey: "classic-bg-portal-daylight",
    patternKey: "classic-pat-none",
    textureKey: "classic-tex-none",
    overlayKey: "classic-ovr-none",
    ornamentPackKey: "classic-orn-none",
    decorationIntensity: "off",
    ambientAnimationsEnabled: false,
    interactionAnimationsEnabled: false,
    customCursorEnabled: false,
    soundEffectsEnabled: false,
    bodyFontKey: "courier-new",
    headingFontKey: "courier-new",
    // Preserve explicit visitor accessibility overrides
    highContrastMode: visitorPrefs.highContrastMode,
    reducedMotionMode: visitorPrefs.reducedMotionMode,
    textScale: visitorPrefs.textScale,
  };
}
