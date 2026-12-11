export const THEME_KEYS = [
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

export type ThemeKey = (typeof THEME_KEYS)[number];

export const FEASIBILITY_SLICE_THEME_KEYS = [
  "classic",
  "cyberwave",
  "aero-paradise",
  "metro-pulse",
  "sugar-exe",
] as const;

export type FeasibilitySliceThemeKey = (typeof FEASIBILITY_SLICE_THEME_KEYS)[number];

export const DEPARTMENT_KEYS = [
  "global",
  "home",
  "profile",
  "forum",
  "messages",
  "feed",
  "blog",
  "bulletins",
  "communities",
  "progression",
  "settings",
  "auth",
] as const;

export type DepartmentKey = (typeof DEPARTMENT_KEYS)[number];

export const ASSET_CATEGORIES = [
  "background",
  "pattern",
  "texture",
  "overlay",
  "header",
  "footer",
  "frame",
  "ornament",
  "icon",
  "character",
  "sprite_sheet",
  "divider",
  "badge",
  "cursor",
  "celebration",
  "sound",
] as const;

export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const PRODUCTION_LANES = [
  "lane_a_3d_pbr",
  "lane_b_reference_ai",
  "lane_c_vector",
  "lane_d_pixel_sprite",
  "lane_e_cc0_archive",
] as const;

export type ProductionLane = (typeof PRODUCTION_LANES)[number];

export const ORNAMENT_ANCHORS = [
  "header_integrated",
  "panel_top_left",
  "panel_top_right",
  "panel_bottom_corner",
  "hanging_charm",
  "panel_crest_overflow",
  "frame_wrap",
  "cross_section_backdrop",
  "section_divider",
  "panel_edge_repeat",
  "foreground_micro_detail",
] as const;

export type OrnamentAnchor = (typeof ORNAMENT_ANCHORS)[number];

export type TransparencyMode = "opaque" | "alpha_8bit" | "alpha_1bit" | "vector_transparent";

export interface NineSliceSpec {
  top: number;
  right: number;
  bottom: number;
  left: number;
  fill?: boolean;
  repeat?: "stretch" | "repeat" | "round";
}

export interface SpriteSheetSpec {
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  columns: number;
  fps: number;
  pixelArt?: boolean;
  staticFallbackFrame?: number;
}

export type SurfacePolarity = "light" | "dark" | "neutral";

export type VisualReviewStatus =
  "draft" | "pending_owner_review" | "approved" | "rejected" | "revoked";

export type AvailabilityStatus = "active" | "disabled" | "revoked" | "draft";

export type DecorationIntensity = "full" | "balanced" | "minimal" | "off";

export type ReducedMotionMode = "system" | "reduced" | "full";

export type HighContrastMode = "off" | "enhanced";

export type TextScaleOption = "90" | "100" | "110" | "125" | "150";

export type EntitlementTier =
  "free" | "supporter_future" | "achievement_future" | "seasonal_future";

export interface ThemeFontDefinition {
  key: string;
  label: string;
  category:
    | "historical_sans"
    | "historical_mono"
    | "historical_display"
    | "historical_rounded"
    | "pixel_bitmap"
    | "accessibility";
  cssFamily: string;
  sourceKind: "system_stack" | "self_hosted_woff2";
  packageName: string | null;
  licenseSpdx: string;
  upstreamAttribution: string;
  commercialUseVerified: boolean;
  recommendedForThemes: readonly ThemeKey[];
  isAccessibilityAlternative: boolean;
}

export interface CustomizationLayerOption {
  key: string;
  themeKey: ThemeKey;
  slot: "background" | "pattern" | "texture" | "overlay" | "ornament_pack";
  label: string;
  description: string;
  polarity: SurfacePolarity;
  compatibleEnvironments: readonly string[] | "all";
  hideInHighContrast?: boolean;
  cssClass?: string;
  assetKeys?: readonly string[];
}

export interface EnvironmentDefinition {
  key: string;
  themeKey: ThemeKey;
  name: string;
  eraAnchor: string;
  description: string;
  polarity: "light" | "dark";
  isDefault: boolean;
  defaultBackgroundKey: string;
  defaultPatternKey: string;
  defaultTextureKey: string;
  defaultOverlayKey: string;
  defaultOrnamentPackKey: string;
  previewSwatches: readonly [string, string, string, string];
  compositionSummary: {
    backgroundComposition: string;
    patternVocabulary: string;
    textureVocabulary: string;
    atmosphericOverlay: string;
    foregroundOrnaments: string;
    headerArtwork: string;
    footerArtwork: string;
    interfaceMaterials: string;
    iconography: string;
    motionIdentity: string;
  };
}

export interface ThemeMotionLanguage {
  name: string;
  easing: string;
  durationFastMs: number;
  durationBaseMs: number;
  durationSlowMs: number;
  maxFlashHz: number;
  ambientStyle:
    | "none"
    | "mechanical_drift"
    | "buoyant_float"
    | "vector_unfold"
    | "sprite_step"
    | "specular_sheen"
    | "phosphor_decay"
    | "hardware_pulse";
  description: string;
}

export interface ThemeSoundPackMeta {
  packKey: string;
  label: string;
  enabledByDefault: false;
  description: string;
  waveformHint: "sine" | "triangle" | "square" | "sawtooth";
  baseFreqHz: number;
}

export interface ThemeDefinition {
  key: ThemeKey;
  workingName: string;
  provisionalName: true;
  era: string;
  tagline: string;
  summary: string;
  defaultEnvironmentKey: string;
  defaultBodyFontKey: string;
  defaultHeadingFontKey: string;
  polarity: "light" | "dark";
  provisionalAssetCapacity: number;
  isFree: true;
  entitlementTier: EntitlementTier;
  approvedForProduction: false;
  inFeasibilitySlice: boolean;
  referencePrefix: string;
  referenceCount: 35;
  motionLanguage: ThemeMotionLanguage;
  soundPack: ThemeSoundPackMeta;
  explicitExclusions: readonly string[];
  previewSwatches: readonly [string, string, string, string];
}

export interface AppearancePreferences {
  themeKey: ThemeKey;
  environmentKey: string;
  backgroundKey: string;
  patternKey: string;
  textureKey: string;
  overlayKey: string;
  ornamentPackKey: string;
  bodyFontKey: string;
  headingFontKey: string;
  textScale: TextScaleOption;
  decorationIntensity: DecorationIntensity;
  ambientAnimationsEnabled: boolean;
  interactionAnimationsEnabled: boolean;
  customCursorEnabled: boolean;
  soundEffectsEnabled: boolean;
  reducedMotionMode: ReducedMotionMode;
  highContrastMode: HighContrastMode;
}

export interface ResolvedAppearanceState {
  effective: AppearancePreferences;
  requestedThemeKey: string;
  fellBackToDefault: boolean;
  fallbackReason: string | null;
  accessibilityPreserved: boolean;
  adjustedFields: readonly string[];
}
