"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  getDefaultAppearancePreferences,
  playOptionalThemeSound,
  THEME_FONTS_BY_KEY,
  validateAndResolveAppearance,
  type AppearancePreferences,
  type AvailabilityStatus,
  type SoundCueType,
  type ThemeAssetRecord,
  type ThemeKey,
  type ThemeManifestV1,
} from "@retro-social/themes";
import {
  buildSuspendedProfilePreferences,
  isPersonalProfilePathname,
} from "../../lib/profile-theme-suspension";
import { themesApi, writeClientAppearanceCookie } from "../../lib/themes-api";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface ThemeContextValue {
  preferences: AppearancePreferences;
  previewPreferences: AppearancePreferences | null;
  effectivePreferences: AppearancePreferences;
  isProfileRouteSuspended: boolean;
  activeManifest: ThemeManifestV1 | null;
  availabilityMap: Partial<Record<ThemeKey, AvailabilityStatus>>;
  fallbackNotice: string | null;
  conflictNotice: string | null;
  authenticated: boolean;
  syncing: boolean;
  playSound: (cue: SoundCueType) => void;
  applyGuestPreferences: (patch: Partial<AppearancePreferences>) => AppearancePreferences;
  saveAuthenticatedPreferences: (
    patch: Partial<AppearancePreferences>,
    csrfToken: string,
  ) => Promise<{ ok: boolean; message?: string; preferences?: AppearancePreferences }>;
  resetPreferences: (
    authenticated: boolean,
    csrfToken?: string | null,
  ) => Promise<{ ok: boolean; message?: string }>;
  setPreviewPreferences: (patch: Partial<AppearancePreferences>) => void;
  clearPreview: () => void;
  getSlotAsset: (slot: string) => ThemeAssetRecord | null;
}

const defaultPrefs = getDefaultAppearancePreferences("classic");

const ThemeContext = createContext<ThemeContextValue>({
  preferences: defaultPrefs,
  previewPreferences: null,
  effectivePreferences: defaultPrefs,
  isProfileRouteSuspended: false,
  activeManifest: null,
  availabilityMap: {},
  fallbackNotice: null,
  conflictNotice: null,
  authenticated: false,
  syncing: false,
  playSound: () => {},
  applyGuestPreferences: () => defaultPrefs,
  saveAuthenticatedPreferences: async () => ({ ok: false }),
  resetPreferences: async () => ({ ok: false }),
  setPreviewPreferences: () => {},
  clearPreview: () => {},
  getSlotAsset: () => null,
});

export function applyPreferencesToDocumentRoot(
  prefs: AppearancePreferences,
  isProfileRouteSuspended = false,
): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.setAttribute("data-theme", prefs.themeKey);
  el.setAttribute("data-env", prefs.environmentKey);
  el.setAttribute("data-bg", prefs.backgroundKey);
  el.setAttribute("data-pattern", prefs.patternKey);
  el.setAttribute("data-texture", prefs.textureKey);
  el.setAttribute("data-overlay", prefs.overlayKey);
  el.setAttribute("data-ornament", prefs.ornamentPackKey);
  el.setAttribute("data-text-scale", prefs.textScale);
  el.setAttribute("data-deco", prefs.decorationIntensity);
  el.setAttribute("data-motion", prefs.reducedMotionMode);
  el.setAttribute("data-ambient-motion", prefs.ambientAnimationsEnabled ? "on" : "off");
  el.setAttribute("data-interaction-motion", prefs.interactionAnimationsEnabled ? "on" : "off");
  el.setAttribute("data-cursor", prefs.customCursorEnabled ? "custom" : "system");
  el.setAttribute("data-contrast", prefs.highContrastMode);
  if (isProfileRouteSuspended) {
    el.setAttribute("data-profile-route", "true");
  } else {
    el.removeAttribute("data-profile-route");
  }
  el.style.setProperty(
    "--ps-font-body",
    THEME_FONTS_BY_KEY[prefs.bodyFontKey]?.cssFamily ??
      '"Courier New", Courier, "Liberation Mono", monospace',
  );
  el.style.setProperty(
    "--ps-font-heading",
    THEME_FONTS_BY_KEY[prefs.headingFontKey]?.cssFamily ??
      '"Courier New", Courier, "Liberation Mono", monospace',
  );
}

export function ThemeProvider({
  initialPreferences,
  children,
}: {
  initialPreferences: AppearancePreferences;
  children: ReactNode;
}) {
  const [preferences, setPreferences] = useState<AppearancePreferences>(initialPreferences);
  const [previewPreferences, setPreviewState] = useState<AppearancePreferences | null>(null);
  const [activeManifest, setActiveManifest] = useState<ThemeManifestV1 | null>(null);
  const [availabilityMap, setAvailabilityMap] = useState<
    Partial<Record<ThemeKey, AvailabilityStatus>>
  >({});
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const pathname = usePathname();
  const isProfileRouteSuspended = isPersonalProfilePathname(pathname);
  const basePreferences = previewPreferences ?? preferences;
  const effectivePreferences = useMemo(
    () =>
      isProfileRouteSuspended ? buildSuspendedProfilePreferences(basePreferences) : basePreferences,
    [isProfileRouteSuspended, basePreferences],
  );

  const playSound = useCallback(
    (cue: SoundCueType) => {
      if (isProfileRouteSuspended) return;
      playOptionalThemeSound(effectivePreferences.themeKey, cue, effectivePreferences);
    },
    [effectivePreferences, isProfileRouteSuspended],
  );

  // Apply DOM attributes synchronously before paint so navigating into or out of
  // `/u/[username]` never flashes the visitor's global theme and immediately restores it.
  useIsomorphicLayoutEffect(() => {
    applyPreferencesToDocumentRoot(effectivePreferences, isProfileRouteSuspended);
  }, [effectivePreferences, isProfileRouteSuspended]);

  // Hydrate live theme availability + server appearance preferences without blocking first paint
  useEffect(() => {
    let active = true;
    setSyncing(true);
    void Promise.all([themesApi.getCatalog(), themesApi.getAppearancePreferences()]).then(
      ([catRes, prefRes]) => {
        if (!active) return;
        if (catRes.ok && Array.isArray(catRes.data?.themes)) {
          const map: Partial<Record<ThemeKey, AvailabilityStatus>> = {};
          for (const t of catRes.data.themes) {
            map[t.key] = t.availabilityStatus;
          }
          setAvailabilityMap(map);
        }
        if (prefRes.ok && prefRes.data?.preferences) {
          setAuthenticated(prefRes.data.authenticated);
          setPreferences(prefRes.data.preferences);
          writeClientAppearanceCookie(prefRes.data.preferences);
          if (prefRes.data.resolution?.fellBackToDefault) {
            setFallbackNotice(
              prefRes.data.resolution.fallbackReason ?? "Theme fell back to Classic.",
            );
          } else {
            setFallbackNotice(null);
          }
          if (prefRes.data.resolution?.hasConflict && prefRes.data.resolution.notice) {
            setConflictNotice(prefRes.data.resolution.notice);
          } else {
            setConflictNotice(null);
          }
        }
        setSyncing(false);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // Load live versioned manifest for the effective theme (drops revoked assets cleanly)
  useEffect(() => {
    let active = true;
    void themesApi.getManifest(effectivePreferences.themeKey).then((res) => {
      if (!active) return;
      if (res.ok && res.data && typeof res.data.availabilityStatus === "string") {
        if (
          res.data.availabilityStatus !== "active" &&
          effectivePreferences.themeKey !== "classic"
        ) {
          const fallback = validateAndResolveAppearance(
            { ...effectivePreferences, themeKey: "classic" },
            { themeAvailability: { [effectivePreferences.themeKey]: res.data.availabilityStatus } },
          );
          setPreferences(fallback.effective);
          setPreviewState(null);
          writeClientAppearanceCookie(fallback.effective);
          setFallbackNotice(
            `Theme "${effectivePreferences.themeKey}" is currently ${res.data.availabilityStatus}. Reverted safely to Weblune Classic while preserving accessibility preferences.`,
          );
          return;
        }
        setActiveManifest(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [effectivePreferences]);

  const applyGuestPreferences = useCallback(
    (patch: Partial<AppearancePreferences>): AppearancePreferences => {
      const resolved = validateAndResolveAppearance(
        { ...preferences, ...patch },
        { themeAvailability: availabilityMap },
      );
      setPreferences(resolved.effective);
      setPreviewState(null);
      writeClientAppearanceCookie(resolved.effective);
      if (resolved.fellBackToDefault) {
        setFallbackNotice(resolved.fallbackReason);
      } else {
        setFallbackNotice(null);
      }
      return resolved.effective;
    },
    [preferences, availabilityMap],
  );

  const saveAuthenticatedPreferences = useCallback(
    async (patch: Partial<AppearancePreferences>, csrfToken: string) => {
      const merged = validateAndResolveAppearance(
        { ...preferences, ...patch },
        { themeAvailability: availabilityMap },
      ).effective;
      const res = await themesApi.saveAppearancePreferences(merged, csrfToken);
      if (!res.ok) {
        return { ok: false, message: res.message };
      }
      setPreferences(res.data.preferences);
      setPreviewState(null);
      writeClientAppearanceCookie(res.data.preferences);
      if (res.data.fellBackToDefault && res.data.fallbackReason) {
        setFallbackNotice(res.data.fallbackReason);
      } else {
        setFallbackNotice(null);
      }
      return { ok: true, preferences: res.data.preferences };
    },
    [preferences, availabilityMap],
  );

  const resetPreferences = useCallback(async (isAuth: boolean, csrfToken?: string | null) => {
    const defaults = getDefaultAppearancePreferences("classic");
    if (isAuth && csrfToken) {
      const res = await themesApi.resetAppearancePreferences(csrfToken);
      if (!res.ok) {
        return { ok: false, message: res.message };
      }
      setPreferences(res.data.preferences);
      setPreviewState(null);
      writeClientAppearanceCookie(res.data.preferences);
      setFallbackNotice(null);
      setConflictNotice(null);
      return { ok: true };
    }
    setPreferences(defaults);
    setPreviewState(null);
    writeClientAppearanceCookie(defaults);
    setFallbackNotice(null);
    setConflictNotice(null);
    return { ok: true };
  }, []);

  const setPreviewPreferences = useCallback(
    (patch: Partial<AppearancePreferences>) => {
      setPreviewState((prev) => {
        const base = prev ?? preferences;
        const resolved = validateAndResolveAppearance(
          { ...base, ...patch },
          { themeAvailability: availabilityMap },
        );
        return resolved.effective;
      });
    },
    [preferences, availabilityMap],
  );

  const clearPreview = useCallback(() => {
    setPreviewState(null);
  }, []);

  const getSlotAsset = useCallback(
    (slot: string): ThemeAssetRecord | null => {
      if (!activeManifest || activeManifest.themeKey !== effectivePreferences.themeKey) {
        return null;
      }
      const envMatch = activeManifest.assets.find(
        (a) =>
          a.slot === slot &&
          a.availabilityStatus === "active" &&
          a.environmentKey === effectivePreferences.environmentKey,
      );
      if (envMatch) return envMatch;
      return (
        activeManifest.assets.find((a) => a.slot === slot && a.availabilityStatus === "active") ??
        null
      );
    },
    [activeManifest, effectivePreferences.themeKey, effectivePreferences.environmentKey],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      preferences,
      previewPreferences,
      effectivePreferences,
      isProfileRouteSuspended,
      activeManifest,
      availabilityMap,
      fallbackNotice,
      conflictNotice,
      authenticated,
      syncing,
      playSound,
      applyGuestPreferences,
      saveAuthenticatedPreferences,
      resetPreferences,
      setPreviewPreferences,
      clearPreview,
      getSlotAsset,
    }),
    [
      preferences,
      previewPreferences,
      effectivePreferences,
      isProfileRouteSuspended,
      activeManifest,
      availabilityMap,
      fallbackNotice,
      conflictNotice,
      authenticated,
      syncing,
      playSound,
      applyGuestPreferences,
      saveAuthenticatedPreferences,
      resetPreferences,
      setPreviewPreferences,
      clearPreview,
      getSlotAsset,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
