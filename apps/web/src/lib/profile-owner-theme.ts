import { CURATED_FONT_BY_ID, type CuratedStudioFontId } from "@retro-social/shared";
import type { CSSProperties } from "react";

export type ProfileModuleKey =
  "summary" | "blurbs" | "interests" | "friends" | "social_handles" | "custom_canvas";

export interface PublicProfileSectionStyle {
  backgroundColor?: string;
  headerBackgroundColor?: string;
  headerTextColor?: string;
  borderColor?: string;
  borderStyle?: "solid" | "dashed" | "dotted" | "double" | "ridge" | "groove" | "none";
  borderWidthPx?: number;
  borderRadiusPx?: number;
  paddingPx?: number;
  fontFamily?: CuratedStudioFontId;
  fontSizePx?: number;
}

export interface PublicProfileDecoration {
  zone: string;
  enabled: boolean;
  assetUrl: string | null;
  caption?: string;
  opacity?: number;
  repeat?: "no-repeat" | "repeat" | "repeat-x" | "repeat-y";
  size?: "auto" | "cover" | "contain" | "tile";
}

export interface PublicProfileAppearance {
  theme: {
    pageBackgroundColor: string;
    pageBackgroundGradient: string | null;
    pageBackgroundImageUrl?: string | null;
    pageBackgroundRepeat: "repeat" | "no-repeat" | "repeat-x" | "repeat-y";
    pageBackgroundSize: "auto" | "cover" | "contain";
    pageBackgroundPatternScalePx?: number;
    surfaceColor: string;
    surfaceAltColor: string;
    textColor: string;
    mutedTextColor: string;
    linkColor: string;
    accentColor: string;
    headerTextColor?: string;
    borderColor: string;
    borderStyle: "solid" | "dashed" | "dotted" | "double" | "ridge" | "groove";
    borderWidthPx: number;
    borderRadiusPx: number;
    headingFont: CuratedStudioFontId;
    bodyFont: CuratedStudioFontId;
    baseFontSizePx: number;
    lineHeight: number;
    layoutColumns: "two_column_classic" | "two_column_wide_right" | "single_column";
    sectionGapPx: number;
    cardPaddingPx: number;
    contentMaxWidthPx: number;
  };
  sectionStyles?: Partial<Record<ProfileModuleKey, PublicProfileSectionStyle>>;
  decorations?: PublicProfileDecoration[];
}

const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_GRADIENT_RE = /^(?:linear|radial)-gradient\([0-9a-zA-Z#%,.\s()-]+\)$/;
const SAFE_BORDER_STYLES = new Set([
  "solid",
  "dashed",
  "dotted",
  "double",
  "ridge",
  "groove",
  "none",
]);
const SAFE_REPEAT_VALUES = new Set(["repeat", "no-repeat", "repeat-x", "repeat-y"]);
const SAFE_SIZE_VALUES = new Set(["auto", "cover", "contain"]);
const SAFE_LAYOUT_COLUMNS = new Set([
  "two_column_classic",
  "two_column_wide_right",
  "single_column",
]);

function safeHex(val: string | undefined | null, fallback: string): string {
  return val && SAFE_HEX_RE.test(val) ? val : fallback;
}

function clamp(val: number | undefined | null, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function safeAssetUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  // Only allow safe same-origin static/API asset paths; reject external URLs, data:, javascript:, quotes, parens.
  if (
    /^\/(?:themes|theme-assets|api|assets|icons)\/[a-zA-Z0-9._/-]+\.(?:svg|png|webp|gif|jpg|jpeg)$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return null;
}

function resolveFontStack(fontId: CuratedStudioFontId | undefined): string {
  if (fontId && fontId in CURATED_FONT_BY_ID) {
    return CURATED_FONT_BY_ID[fontId].cssStack;
  }
  return '"Courier New", Courier, "Liberation Mono", monospace';
}

function pickContrastText(bgHex: string): string {
  if (!SAFE_HEX_RE.test(bgHex)) return "#ffffff";
  const r = Number.parseInt(bgHex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(bgHex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(bgHex.slice(5, 7), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  return lum > 0.38 ? "#111111" : "#ffffff";
}

export function buildFullWidthProfileAreaStyle(
  appearance: PublicProfileAppearance | null | undefined,
  canvasBackground:
    | {
        pageBackgroundColor: string;
        pageBackgroundGradient: string | null;
        pageBackgroundRepeat: "repeat" | "no-repeat" | "repeat-x" | "repeat-y";
        pageBackgroundSize: "auto" | "cover" | "contain";
      }
    | null
    | undefined,
  highContrastMode: string,
): CSSProperties {
  if (highContrastMode === "enhanced") {
    return { backgroundColor: "#ffffff" };
  }
  const src = appearance?.theme ?? canvasBackground;
  if (!src) {
    return { backgroundColor: "#e5e9ef" };
  }
  const bgLayers: string[] = [];
  const patternUrl = safeAssetUrl(appearance?.theme?.pageBackgroundImageUrl);
  if (patternUrl) {
    bgLayers.push(`url("${patternUrl}")`);
  }
  if (src.pageBackgroundGradient && SAFE_GRADIENT_RE.test(src.pageBackgroundGradient)) {
    bgLayers.push(src.pageBackgroundGradient);
  }
  const repeat = SAFE_REPEAT_VALUES.has(src.pageBackgroundRepeat)
    ? src.pageBackgroundRepeat
    : "repeat";
  const scalePx = appearance?.theme?.pageBackgroundPatternScalePx;
  const size =
    patternUrl && typeof scalePx === "number" && Number.isFinite(scalePx)
      ? `${clamp(scalePx, 16, 128, 48)}px`
      : SAFE_SIZE_VALUES.has(src.pageBackgroundSize)
        ? src.pageBackgroundSize
        : "auto";

  return {
    backgroundColor: safeHex(src.pageBackgroundColor, "#e5e9ef"),
    backgroundImage: bgLayers.length > 0 ? bgLayers.join(", ") : undefined,
    backgroundRepeat: repeat,
    backgroundSize: size,
  };
}

export function buildOwnerCanvasCssVars(
  appearance: PublicProfileAppearance | null | undefined,
  highContrastMode: string,
): CSSProperties | undefined {
  if (!appearance || highContrastMode === "enhanced") return undefined;
  const t = appearance.theme;
  const accent = safeHex(t.accentColor, "#184682");
  const headerText = t.headerTextColor
    ? safeHex(t.headerTextColor, pickContrastText(accent))
    : pickContrastText(accent);
  const borderStyle = SAFE_BORDER_STYLES.has(t.borderStyle) ? t.borderStyle : "solid";

  return {
    "--ps-owner-surface": safeHex(t.surfaceColor, "#ffffff"),
    "--ps-owner-surface-alt": safeHex(t.surfaceAltColor, "#f4f6f9"),
    "--ps-owner-text": safeHex(t.textColor, "#1a1a1a"),
    "--ps-owner-muted": safeHex(t.mutedTextColor, "#525c6b"),
    "--ps-owner-link": safeHex(t.linkColor, "#003399"),
    "--ps-owner-accent": accent,
    "--ps-owner-header-text": headerText,
    "--ps-owner-border-color": safeHex(t.borderColor, "#8b9bb4"),
    "--ps-owner-border-style": borderStyle,
    "--ps-owner-border-width": `${clamp(t.borderWidthPx, 1, 4, 1)}px`,
    "--ps-owner-border-radius": `${clamp(t.borderRadiusPx, 0, 12, 0)}px`,
    "--ps-owner-font-heading": resolveFontStack(t.headingFont),
    "--ps-owner-font-body": resolveFontStack(t.bodyFont),
    "--ps-owner-font-size": `${clamp(t.baseFontSizePx, 12, 18, 13)}px`,
    "--ps-owner-line-height": String(clamp(t.lineHeight, 1.2, 2.0, 1.45)),
    "--ps-owner-section-gap": `${clamp(t.sectionGapPx, 8, 28, 12)}px`,
    "--ps-owner-card-padding": `${clamp(t.cardPaddingPx, 8, 24, 10)}px`,
    "--ps-owner-max-width": `${clamp(t.contentMaxWidthPx, 680, 980, 960)}px`,
  } as CSSProperties;
}

export function getOwnerLayoutColumns(
  appearance: PublicProfileAppearance | null | undefined,
  highContrastMode: string,
): string | undefined {
  if (!appearance || highContrastMode === "enhanced") return undefined;
  return SAFE_LAYOUT_COLUMNS.has(appearance.theme.layoutColumns)
    ? appearance.theme.layoutColumns
    : "two_column_classic";
}

export function buildSectionPanelStyle(
  appearance: PublicProfileAppearance | null | undefined,
  moduleKey: ProfileModuleKey,
  highContrastMode: string,
): CSSProperties | undefined {
  if (!appearance || highContrastMode === "enhanced") return undefined;
  const s = appearance.sectionStyles?.[moduleKey];
  if (!s) return undefined;
  const style: CSSProperties = {};
  if (s.backgroundColor && SAFE_HEX_RE.test(s.backgroundColor)) {
    style.backgroundColor = s.backgroundColor;
  }
  if (s.borderColor && SAFE_HEX_RE.test(s.borderColor)) {
    style.borderColor = s.borderColor;
  }
  if (s.borderStyle && SAFE_BORDER_STYLES.has(s.borderStyle)) {
    style.borderStyle = s.borderStyle;
  }
  if (typeof s.borderWidthPx === "number" && Number.isFinite(s.borderWidthPx)) {
    style.borderWidth = `${clamp(s.borderWidthPx, 0, 6, 1)}px`;
  }
  if (typeof s.borderRadiusPx === "number" && Number.isFinite(s.borderRadiusPx)) {
    style.borderRadius = `${clamp(s.borderRadiusPx, 0, 16, 0)}px`;
  }
  if (s.fontFamily) {
    style.fontFamily = resolveFontStack(s.fontFamily);
  }
  if (typeof s.fontSizePx === "number" && Number.isFinite(s.fontSizePx)) {
    style.fontSize = `${clamp(s.fontSizePx, 11, 20, 13)}px`;
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

export function buildSectionBodyStyle(
  appearance: PublicProfileAppearance | null | undefined,
  moduleKey: ProfileModuleKey,
  highContrastMode: string,
): CSSProperties | undefined {
  if (!appearance || highContrastMode === "enhanced") return undefined;
  const s = appearance.sectionStyles?.[moduleKey];
  if (!s || typeof s.paddingPx !== "number" || !Number.isFinite(s.paddingPx)) return undefined;
  return { padding: `${clamp(s.paddingPx, 4, 32, 10)}px` };
}

export function buildSectionHeaderStyle(
  appearance: PublicProfileAppearance | null | undefined,
  moduleKey: ProfileModuleKey,
  highContrastMode: string,
): CSSProperties | undefined {
  if (!appearance || highContrastMode === "enhanced") return undefined;
  const s = appearance.sectionStyles?.[moduleKey];
  if (!s) return undefined;
  const style: CSSProperties = {};
  if (s.headerBackgroundColor && SAFE_HEX_RE.test(s.headerBackgroundColor)) {
    style.background = s.headerBackgroundColor;
    style.color =
      s.headerTextColor && SAFE_HEX_RE.test(s.headerTextColor)
        ? s.headerTextColor
        : pickContrastText(s.headerBackgroundColor);
  } else if (s.headerTextColor && SAFE_HEX_RE.test(s.headerTextColor)) {
    style.color = s.headerTextColor;
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

export function getActiveOwnerDecoration(
  appearance: PublicProfileAppearance | null | undefined,
  zone: string,
  highContrastMode: string,
): (PublicProfileDecoration & { safeUrl: string | null }) | null {
  if (!appearance || highContrastMode === "enhanced" || !Array.isArray(appearance.decorations)) {
    return null;
  }
  const found = appearance.decorations.find((d) => d.enabled && d.zone === zone);
  if (!found) return null;
  const safeUrl = safeAssetUrl(found.assetUrl);
  if (!safeUrl && !found.caption) return null;
  return {
    ...found,
    safeUrl,
    opacity: clamp(found.opacity, 0.1, 1.0, 1.0),
  };
}
