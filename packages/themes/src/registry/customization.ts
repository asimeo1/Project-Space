import { AppearancePreferencesSchema, ThemeKeySchema } from "../schemas.js";
import type {
  AppearancePreferences,
  AvailabilityStatus,
  CustomizationLayerOption,
  ResolvedAppearanceState,
  ThemeKey,
} from "../types.js";
import {
  getDefaultEnvironmentForTheme,
  getEnvironment,
  OFFICIAL_ENVIRONMENTS_BY_THEME,
} from "./environments.js";
import { OFFICIAL_THEMES, OFFICIAL_THEMES_BY_KEY } from "./themes.js";
import { THEME_FONTS_BY_KEY } from "./typography.js";

export const APPEARANCE_COOKIE_NAME = "ps_appearance";
export const APPEARANCE_COOKIE_MAX_BYTES = 1024;

function buildCustomizationOptionsForTheme(themeKey: ThemeKey): CustomizationLayerOption[] {
  const envs = OFFICIAL_ENVIRONMENTS_BY_THEME[themeKey];
  const theme = OFFICIAL_THEMES_BY_KEY[themeKey];
  const opts: CustomizationLayerOption[] = [];

  // 1. Compatible backgrounds (one per coordinated environment + neutral clean base)
  for (const e of envs) {
    opts.push({
      key: `${themeKey}-bg-${e.key}`,
      themeKey,
      slot: "background",
      label: `${e.name} Backdrop`,
      description: e.compositionSummary.backgroundComposition,
      polarity: e.polarity,
      compatibleEnvironments: "all",
    });
  }
  opts.push({
    key: `${themeKey}-bg-minimal`,
    themeKey,
    slot: "background",
    label: "Clean Solid Canvas",
    description: "Simplified solid theme surface for maximum reading focus.",
    polarity: "neutral",
    compatibleEnvironments: "all",
  });

  // 2. Compatible patterns
  opts.push(
    {
      key: `${themeKey}-pat-default`,
      themeKey,
      slot: "pattern",
      label: `${theme.workingName} Signature Pattern`,
      description: envs[0]!.compositionSummary.patternVocabulary,
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
    {
      key: `${themeKey}-pat-subtle`,
      themeKey,
      slot: "pattern",
      label: "Subtle Micro-Grid",
      description:
        "Low-density geometric background micro-pattern compatible with all environments.",
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
    {
      key: `${themeKey}-pat-none`,
      themeKey,
      slot: "pattern",
      label: "No Background Pattern",
      description: "Disable repeating background patterns.",
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
  );

  // 3. Compatible textures
  opts.push(
    {
      key: `${themeKey}-tex-default`,
      themeKey,
      slot: "texture",
      label: "Period Surface Material",
      description: envs[0]!.compositionSummary.textureVocabulary,
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
    {
      key: `${themeKey}-tex-smooth`,
      themeKey,
      slot: "texture",
      label: "Smooth Clean Surface",
      description: "Reduced surface texture for clean reading clarity.",
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
  );

  // 4. Compatible atmospheric overlays
  opts.push(
    {
      key: `${themeKey}-ovl-default`,
      themeKey,
      slot: "overlay",
      label: "Theme Atmospheric Overlay",
      description: envs[0]!.compositionSummary.atmosphericOverlay,
      polarity: theme.polarity,
      compatibleEnvironments: "all",
      hideInHighContrast: true,
    },
    {
      key: `${themeKey}-ovl-none`,
      themeKey,
      slot: "overlay",
      label: "No Atmospheric Overlay",
      description: "Disable atmospheric overlays for crisp unobstructed contrast.",
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
  );

  // 5. Compatible ornament packs
  opts.push(
    {
      key: `${themeKey}-orn-full`,
      themeKey,
      slot: "ornament_pack",
      label: "Full Coordinated Ornaments",
      description: envs[0]!.compositionSummary.foregroundOrnaments,
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
    {
      key: `${themeKey}-orn-framing-only`,
      themeKey,
      slot: "ornament_pack",
      label: "Framing & Dividers Only",
      description: "Keep period headers and dividers while hiding floating corner ornaments.",
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
    {
      key: `${themeKey}-orn-none`,
      themeKey,
      slot: "ornament_pack",
      label: "No Decorative Ornaments",
      description: "Keep colors, geometry, and typography with zero decorative props.",
      polarity: "neutral",
      compatibleEnvironments: "all",
    },
  );

  return opts;
}

export const CUSTOMIZATION_OPTIONS_BY_THEME: Readonly<
  Record<ThemeKey, readonly CustomizationLayerOption[]>
> = Object.freeze(
  OFFICIAL_THEMES.reduce(
    (acc, theme) => {
      acc[theme.key] = buildCustomizationOptionsForTheme(theme.key);
      return acc;
    },
    {} as Record<ThemeKey, CustomizationLayerOption[]>,
  ),
);

export function getCompatibleCustomizationOptions(
  themeKey: ThemeKey,
  environmentKey: string,
  slot: CustomizationLayerOption["slot"],
): readonly CustomizationLayerOption[] {
  const env = getEnvironment(themeKey, environmentKey) ?? getDefaultEnvironmentForTheme(themeKey);
  return CUSTOMIZATION_OPTIONS_BY_THEME[themeKey].filter((opt) => {
    if (opt.slot !== slot) return false;
    if (opt.compatibleEnvironments !== "all" && !opt.compatibleEnvironments.includes(env.key)) {
      return false;
    }
    // Block polarity-breaking combinations (e.g. dark-only overlay on light environment)
    if (opt.polarity !== "neutral" && opt.polarity !== env.polarity) {
      return false;
    }
    return true;
  });
}

export function getDefaultAppearancePreferences(
  themeKey: ThemeKey = "classic",
): AppearancePreferences {
  const theme = OFFICIAL_THEMES_BY_KEY[themeKey];
  const env = getDefaultEnvironmentForTheme(themeKey);
  return {
    themeKey,
    environmentKey: env.key,
    backgroundKey: env.defaultBackgroundKey,
    patternKey: env.defaultPatternKey,
    textureKey: env.defaultTextureKey,
    overlayKey: env.defaultOverlayKey,
    ornamentPackKey: env.defaultOrnamentPackKey,
    bodyFontKey: theme.defaultBodyFontKey,
    headingFontKey: theme.defaultHeadingFontKey,
    textScale: "100",
    decorationIntensity: "balanced",
    ambientAnimationsEnabled: true,
    interactionAnimationsEnabled: true,
    customCursorEnabled: false,
    soundEffectsEnabled: false, // STRICTLY disabled by default
    reducedMotionMode: "system",
    highContrastMode: "off",
  };
}

export interface ValidateAppearanceOptions {
  /**
   * Live availability map from the server DB (e.g., disabled/revoked themes).
   * Missing keys default to "active".
   */
  themeAvailability?: Partial<Record<ThemeKey, AvailabilityStatus>>;
  /**
   * Optional disabled environment keys (`<themeKey>:<envKey>`).
   */
  disabledEnvironments?: ReadonlySet<string>;
}

/**
 * Validates user/guest appearance input against compatibility & availability rules.
 *
 * Guarantees:
 * - Unknown, disabled, revoked, or unavailable themes deterministically fall back to
 *   `classic / portal-daylight`.
 * - User's independent accessibility preferences (`textScale`, `reducedMotionMode`,
 *   `highContrastMode`, and any accessibility font override) are ALWAYS preserved during fallback.
 * - Cross-theme or polarity-incompatible layers are replaced safely with the environment's default.
 */
export function validateAndResolveAppearance(
  rawInput: Partial<Record<string, unknown>> | Partial<AppearancePreferences> | null | undefined,
  options: ValidateAppearanceOptions = {},
): ResolvedAppearanceState {
  const input: Record<string, unknown> =
    rawInput && typeof rawInput === "object" ? { ...rawInput } : {};
  const requestedThemeKey = typeof input.themeKey === "string" ? input.themeKey : "classic";

  const parsedThemeKey = ThemeKeySchema.safeParse(requestedThemeKey);
  let effectiveThemeKey: ThemeKey = "classic";
  let fellBackToDefault = false;
  let fallbackReason: string | null = null;
  const adjustedFields: string[] = [];

  if (!parsedThemeKey.success) {
    fellBackToDefault = true;
    fallbackReason = `Unknown theme "${requestedThemeKey}"; fell back to Project Space Classic.`;
    adjustedFields.push("themeKey");
  } else {
    const status = options.themeAvailability?.[parsedThemeKey.data] ?? "active";
    if (status !== "active") {
      fellBackToDefault = true;
      fallbackReason = `Theme "${parsedThemeKey.data}" is currently ${status}; fell back to Project Space Classic.`;
      adjustedFields.push("themeKey");
    } else {
      effectiveThemeKey = parsedThemeKey.data;
    }
  }

  const baseDefaults = getDefaultAppearancePreferences(effectiveThemeKey);
  const candidateEnvKey =
    typeof input.environmentKey === "string" && !fellBackToDefault
      ? input.environmentKey
      : baseDefaults.environmentKey;

  const foundEnv = getEnvironment(effectiveThemeKey, candidateEnvKey);
  const envDisabled = foundEnv
    ? (options.disabledEnvironments?.has(`${effectiveThemeKey}:${foundEnv.key}`) ?? false)
    : false;
  const effectiveEnv =
    foundEnv && !envDisabled ? foundEnv : getDefaultEnvironmentForTheme(effectiveThemeKey);
  if (candidateEnvKey !== effectiveEnv.key && typeof input.environmentKey === "string") {
    adjustedFields.push("environmentKey");
  }

  const resolveSlot = (
    slot: CustomizationLayerOption["slot"],
    candidate: unknown,
    envDefault: string,
    fieldName: string,
  ): string => {
    const allowed = getCompatibleCustomizationOptions(effectiveThemeKey, effectiveEnv.key, slot);
    if (typeof candidate === "string" && !fellBackToDefault) {
      if (allowed.some((opt) => opt.key === candidate)) {
        return candidate;
      }
      adjustedFields.push(fieldName);
    }
    if (allowed.some((opt) => opt.key === envDefault)) {
      return envDefault;
    }
    return allowed[0]?.key ?? envDefault;
  };

  const resolveFont = (candidate: unknown, themeDefault: string, fieldName: string): string => {
    if (typeof candidate === "string" && THEME_FONTS_BY_KEY[candidate]) {
      // Preserve explicit accessibility fonts even when theme falls back!
      if (fellBackToDefault && !THEME_FONTS_BY_KEY[candidate]!.isAccessibilityAlternative) {
        return themeDefault;
      }
      return candidate;
    }
    if (typeof candidate === "string") {
      adjustedFields.push(fieldName);
    }
    return themeDefault;
  };

  const textScale =
    input.textScale === "90" ||
    input.textScale === "100" ||
    input.textScale === "110" ||
    input.textScale === "125" ||
    input.textScale === "150"
      ? input.textScale
      : baseDefaults.textScale;

  const decorationIntensity =
    input.decorationIntensity === "full" ||
    input.decorationIntensity === "balanced" ||
    input.decorationIntensity === "minimal" ||
    input.decorationIntensity === "off"
      ? input.decorationIntensity
      : baseDefaults.decorationIntensity;

  const reducedMotionMode =
    input.reducedMotionMode === "system" ||
    input.reducedMotionMode === "reduced" ||
    input.reducedMotionMode === "full"
      ? input.reducedMotionMode
      : baseDefaults.reducedMotionMode;

  const highContrastMode =
    input.highContrastMode === "off" || input.highContrastMode === "enhanced"
      ? input.highContrastMode
      : baseDefaults.highContrastMode;

  const resolved: AppearancePreferences = {
    themeKey: effectiveThemeKey,
    environmentKey: effectiveEnv.key,
    backgroundKey: resolveSlot(
      "background",
      input.backgroundKey,
      effectiveEnv.defaultBackgroundKey,
      "backgroundKey",
    ),
    patternKey: resolveSlot(
      "pattern",
      input.patternKey,
      effectiveEnv.defaultPatternKey,
      "patternKey",
    ),
    textureKey: resolveSlot(
      "texture",
      input.textureKey,
      effectiveEnv.defaultTextureKey,
      "textureKey",
    ),
    overlayKey: resolveSlot(
      "overlay",
      input.overlayKey,
      effectiveEnv.defaultOverlayKey,
      "overlayKey",
    ),
    ornamentPackKey: resolveSlot(
      "ornament_pack",
      input.ornamentPackKey,
      effectiveEnv.defaultOrnamentPackKey,
      "ornamentPackKey",
    ),
    bodyFontKey: resolveFont(input.bodyFontKey, baseDefaults.bodyFontKey, "bodyFontKey"),
    headingFontKey: resolveFont(
      input.headingFontKey,
      baseDefaults.headingFontKey,
      "headingFontKey",
    ),
    textScale,
    decorationIntensity,
    ambientAnimationsEnabled:
      typeof input.ambientAnimationsEnabled === "boolean"
        ? input.ambientAnimationsEnabled
        : baseDefaults.ambientAnimationsEnabled,
    interactionAnimationsEnabled:
      typeof input.interactionAnimationsEnabled === "boolean"
        ? input.interactionAnimationsEnabled
        : baseDefaults.interactionAnimationsEnabled,
    customCursorEnabled:
      typeof input.customCursorEnabled === "boolean"
        ? input.customCursorEnabled
        : baseDefaults.customCursorEnabled,
    soundEffectsEnabled:
      typeof input.soundEffectsEnabled === "boolean" ? input.soundEffectsEnabled : false,
    reducedMotionMode,
    highContrastMode,
  };

  return {
    effective: resolved,
    requestedThemeKey,
    fellBackToDefault,
    fallbackReason,
    accessibilityPreserved: true,
    adjustedFields,
  };
}

export interface PreferenceConflictResolution {
  winner: "account" | "guest_adopted" | "default";
  effective: AppearancePreferences;
  hasConflict: boolean;
  notice: string | null;
}

/**
 * Deterministic guest vs. authenticated appearance preference conflict resolution (Section 7 & 11).
 * - If account has explicitly saved preferences (`accountHasCustomSaved = true`), account DB wins
 *   across devices and sets `hasConflict = true` if guest cookie differed (allowing optional prompt).
 * - If account still has untouched default preferences and guest has customized preferences,
 *   safely adopt the validated guest selection on first login.
 */
export function resolveGuestVsAccountPreferences(params: {
  accountPreferences: AppearancePreferences | null;
  accountHasCustomSaved: boolean;
  guestPreferences: Partial<Record<string, unknown>> | null;
  validationOptions?: ValidateAppearanceOptions;
}): PreferenceConflictResolution {
  const defaultPrefs = getDefaultAppearancePreferences("classic");
  const resolvedGuest = params.guestPreferences
    ? validateAndResolveAppearance(params.guestPreferences, params.validationOptions).effective
    : null;

  if (params.accountPreferences && params.accountHasCustomSaved) {
    const resolvedAccount = validateAndResolveAppearance(
      params.accountPreferences,
      params.validationOptions,
    ).effective;
    const differs =
      resolvedGuest !== null &&
      (resolvedGuest.themeKey !== resolvedAccount.themeKey ||
        resolvedGuest.environmentKey !== resolvedAccount.environmentKey);
    return {
      winner: "account",
      effective: resolvedAccount,
      hasConflict: differs,
      notice: differs
        ? "Restored your saved account appearance. You can switch themes anytime in Appearance Settings."
        : null,
    };
  }

  if (resolvedGuest) {
    const guestDiffersFromDefault = JSON.stringify(resolvedGuest) !== JSON.stringify(defaultPrefs);
    if (guestDiffersFromDefault) {
      return {
        winner: "guest_adopted",
        effective: resolvedGuest,
        hasConflict: false,
        notice: "Applied your guest appearance choices to this session.",
      };
    }
  }

  return {
    winner: "default",
    effective: defaultPrefs,
    hasConflict: false,
    notice: null,
  };
}

/**
 * Compact URL-safe cookie encoder/decoder for SSR zero-FOUC first paint.
 */
export function serializeAppearanceCookie(prefs: AppearancePreferences): string {
  const validated = AppearancePreferencesSchema.parse(prefs);
  const compact = {
    t: validated.themeKey,
    e: validated.environmentKey,
    bg: validated.backgroundKey,
    p: validated.patternKey,
    tx: validated.textureKey,
    ov: validated.overlayKey,
    or: validated.ornamentPackKey,
    bf: validated.bodyFontKey,
    hf: validated.headingFontKey,
    ts: validated.textScale,
    di: validated.decorationIntensity,
    aa: validated.ambientAnimationsEnabled ? 1 : 0,
    ia: validated.interactionAnimationsEnabled ? 1 : 0,
    cc: validated.customCursorEnabled ? 1 : 0,
    se: validated.soundEffectsEnabled ? 1 : 0,
    rm: validated.reducedMotionMode,
    hc: validated.highContrastMode,
  };
  const encoded = encodeURIComponent(JSON.stringify(compact));
  if (encoded.length > APPEARANCE_COOKIE_MAX_BYTES) {
    throw new Error("Serialized appearance cookie exceeds maximum safe size");
  }
  return encoded;
}

export function parseAppearanceCookie(
  rawCookieValue: string | undefined | null,
  options?: ValidateAppearanceOptions,
): ResolvedAppearanceState {
  if (!rawCookieValue || rawCookieValue.length > APPEARANCE_COOKIE_MAX_BYTES * 2) {
    return validateAndResolveAppearance(null, options);
  }
  try {
    const decoded = JSON.parse(decodeURIComponent(rawCookieValue)) as Record<string, unknown>;
    if (!decoded || typeof decoded !== "object") {
      return validateAndResolveAppearance(null, options);
    }
    return validateAndResolveAppearance(
      {
        themeKey: decoded.t ?? decoded.themeKey,
        environmentKey: decoded.e ?? decoded.environmentKey,
        backgroundKey: decoded.bg ?? decoded.backgroundKey,
        patternKey: decoded.p ?? decoded.patternKey,
        textureKey: decoded.tx ?? decoded.textureKey,
        overlayKey: decoded.ov ?? decoded.overlayKey,
        ornamentPackKey: decoded.or ?? decoded.ornamentPackKey,
        bodyFontKey: decoded.bf ?? decoded.bodyFontKey,
        headingFontKey: decoded.hf ?? decoded.headingFontKey,
        textScale: decoded.ts ?? decoded.textScale,
        decorationIntensity: decoded.di ?? decoded.decorationIntensity,
        ambientAnimationsEnabled:
          decoded.aa === 1 || decoded.aa === true
            ? true
            : decoded.aa === 0 || decoded.aa === false
              ? false
              : undefined,
        interactionAnimationsEnabled:
          decoded.ia === 1 || decoded.ia === true
            ? true
            : decoded.ia === 0 || decoded.ia === false
              ? false
              : undefined,
        customCursorEnabled:
          decoded.cc === 1 || decoded.cc === true
            ? true
            : decoded.cc === 0 || decoded.cc === false
              ? false
              : undefined,
        soundEffectsEnabled:
          decoded.se === 1 || decoded.se === true
            ? true
            : decoded.se === 0 || decoded.se === false
              ? false
              : false,
        reducedMotionMode: decoded.rm ?? decoded.reducedMotionMode,
        highContrastMode: decoded.hc ?? decoded.highContrastMode,
      },
      options,
    );
  } catch {
    return validateAndResolveAppearance(null, options);
  }
}
