"use client";

import {
  CURATED_FONT_BY_ID,
  type AnchoredProfileDecoration,
  type BoundedPartStyle,
  type CuratedStudioFontId,
  type ModulePartKey,
  type ProfileModuleType,
} from "@retro-social/shared";
import type { CSSProperties, ReactNode } from "react";

const SAFE_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,6}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;
const SAFE_GRADIENT_RE = /^(?:linear|radial)-gradient\([0-9a-zA-Z#%,.\s()-]+\)$/;
const SAFE_ASSET_PATH_RE =
  /^\/(?:(?:themes|theme-assets|assets|icons)\/[a-zA-Z0-9._/-]+\.(?:svg|png|webp|gif|jpg|jpeg)|api\/(?:v1\/)?(?:media|assets|studio\/assets)\/[a-zA-Z0-9._/?=&-]+)$/i;

export function partStyleToCss(
  style: BoundedPartStyle | undefined,
  highContrastMode: string,
): CSSProperties | undefined {
  if (!style || highContrastMode === "enhanced") return undefined;
  const out: CSSProperties = {};
  if (style.backgroundColor && SAFE_COLOR_RE.test(style.backgroundColor)) {
    out.backgroundColor = style.backgroundColor;
  }
  if (style.backgroundGradient && SAFE_GRADIENT_RE.test(style.backgroundGradient)) {
    out.backgroundImage = style.backgroundGradient;
  }
  if (style.color && SAFE_COLOR_RE.test(style.color)) {
    out.color = style.color;
  }
  if (style.borderColor && SAFE_COLOR_RE.test(style.borderColor)) {
    out.borderColor = style.borderColor;
  }
  if (style.borderStyle) {
    out.borderStyle = style.borderStyle;
  }
  if (typeof style.borderWidthPx === "number" && Number.isFinite(style.borderWidthPx)) {
    out.borderWidth = `${Math.max(0, Math.min(6, style.borderWidthPx))}px`;
  }
  if (typeof style.borderRadiusPx === "number" && Number.isFinite(style.borderRadiusPx)) {
    out.borderRadius = `${Math.max(0, Math.min(20, style.borderRadiusPx))}px`;
  }
  if (typeof style.paddingPx === "number" && Number.isFinite(style.paddingPx)) {
    out.padding = `${Math.max(0, Math.min(36, style.paddingPx))}px`;
  }
  if (typeof style.gapPx === "number" && Number.isFinite(style.gapPx)) {
    out.gap = `${Math.max(0, Math.min(32, style.gapPx))}px`;
  }
  if (style.fontFamily && style.fontFamily in CURATED_FONT_BY_ID) {
    out.fontFamily = CURATED_FONT_BY_ID[style.fontFamily as CuratedStudioFontId].cssStack;
  }
  if (typeof style.fontSizePx === "number" && Number.isFinite(style.fontSizePx)) {
    out.fontSize = `${Math.max(11, Math.min(24, style.fontSizePx))}px`;
  }
  if (typeof style.opacity === "number" && Number.isFinite(style.opacity)) {
    out.opacity = Math.max(0.2, Math.min(1, style.opacity));
  }
  if (style.boxShadow) {
    out.boxShadow = style.boxShadow;
  }
  const cssVars = out as Record<string, unknown>;
  if (style.accentColor && SAFE_COLOR_RE.test(style.accentColor)) {
    cssVars["--ps-m-accent"] = style.accentColor;
  }
  if (style.linkColor && SAFE_COLOR_RE.test(style.linkColor)) {
    cssVars["--ps-m-link"] = style.linkColor;
  }
  if (style.hoverBorderColor && SAFE_COLOR_RE.test(style.hoverBorderColor)) {
    cssVars["--ps-m-hover-border"] = style.hoverBorderColor;
  }
  if (style.hoverBackgroundColor && SAFE_COLOR_RE.test(style.hoverBackgroundColor)) {
    cssVars["--ps-m-hover-bg"] = style.hoverBackgroundColor;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function mergeModulePartStyles(
  base: Partial<Record<ModulePartKey, BoundedPartStyle>> | undefined,
  compiled: Partial<Record<ModulePartKey, BoundedPartStyle>> | undefined,
): Partial<Record<ModulePartKey, BoundedPartStyle>> {
  const out: Partial<Record<ModulePartKey, BoundedPartStyle>> = { ...(base ?? {}) };
  if (!compiled) return out;
  for (const [k, v] of Object.entries(compiled)) {
    const key = k as ModulePartKey;
    out[key] = { ...(out[key] ?? {}), ...(v ?? {}) };
  }
  return out;
}

function anchorPositionStyle(dec: AnchoredProfileDecoration): CSSProperties {
  const ox = Math.max(-24, Math.min(24, dec.offsetXPx ?? 0));
  const oy = Math.max(-24, Math.min(24, dec.offsetYPx ?? 0));
  const scale = Math.max(0.5, Math.min(1.6, dec.scale ?? 1));
  const rot = Math.max(-30, Math.min(30, dec.rotationDeg ?? 0));
  const base: CSSProperties = {
    position: "absolute",
    pointerEvents: "none",
    zIndex: dec.layer === "behind" ? 0 : 4,
    opacity: Math.max(0.1, Math.min(1, dec.opacity ?? 1)),
    transform: `scale(${scale}) rotate(${rot}deg)`,
  };
  switch (dec.edgeAnchor) {
    case "top_left":
    case "header_left":
      return { ...base, top: `${-13 + oy}px`, left: `${8 + ox}px` };
    case "top_right":
    case "header_right":
    case "card_corner":
      return { ...base, top: `${-13 + oy}px`, right: `${8 - ox}px` };
    case "top_center":
    case "divider_center":
      return {
        ...base,
        top: `${-10 + oy}px`,
        left: "50%",
        transform: `translateX(-50%) scale(${scale}) rotate(${rot}deg)`,
      };
    case "bottom_left":
      return { ...base, bottom: `${-10 - oy}px`, left: `${6 + ox}px` };
    case "bottom_center":
      return {
        ...base,
        bottom: `${-10 - oy}px`,
        left: "50%",
        transform: `translateX(-50%) scale(${scale}) rotate(${rot}deg)`,
      };
    case "bottom_right":
    default:
      return { ...base, bottom: `${-10 - oy}px`, right: `${6 - ox}px` };
  }
}

export function ModuleStyleWrapper({
  instanceId,
  type,
  title,
  headerRight,
  partStyles,
  decorations,
  highContrastMode,
  children,
}: {
  instanceId: string;
  type: ProfileModuleType;
  title?: string;
  headerRight?: ReactNode;
  partStyles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  decorations?: AnchoredProfileDecoration[];
  highContrastMode: string;
  children: ReactNode;
}) {
  const rootStyle = partStyleToCss(partStyles.root, highContrastMode);
  const headerStyle = partStyleToCss(partStyles.header, highContrastMode);
  const bodyStyle = partStyleToCss(partStyles.body, highContrastMode);
  const animClass =
    highContrastMode !== "enhanced" &&
    partStyles.root?.animationPreset &&
    partStyles.root.animationPreset !== "none"
      ? ` ${partStyles.root.animationPreset}`
      : "";

  const activeDecorations =
    highContrastMode === "enhanced"
      ? []
      : (decorations ?? []).filter((d) => d.enabled && d.targetInstanceId === instanceId);

  return (
    <section
      className={`retro-panel ps-mod-shell ps-mod-${type}${animClass}`}
      data-ps-module={instanceId}
      data-ps-module-type={type}
      style={{ position: "relative", overflow: "visible", ...rootStyle }}
    >
      {activeDecorations.map((dec) => {
        const safeUrl = dec.assetUrl && SAFE_ASSET_PATH_RE.test(dec.assetUrl) ? dec.assetUrl : null;
        if (!safeUrl && !dec.caption) return null;
        return (
          <span
            key={dec.id}
            className={`ps-anchored-decoration${dec.hideOnMobile ? " ps-hide-mobile" : ""}`}
            data-testid={`anchored-deco-${dec.id}`}
            data-deco-anchor={dec.edgeAnchor}
            aria-hidden="true"
            style={anchorPositionStyle(dec)}
          >
            {safeUrl && (
              <img
                src={safeUrl}
                alt=""
                style={{
                  height: "24px",
                  width: "auto",
                  display: "block",
                  imageRendering: "pixelated",
                }}
              />
            )}
            {dec.caption && (
              <span
                style={{
                  background: "var(--ps-owner-surface, #ffffff)",
                  border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                  padding: "1px 5px",
                  fontSize: "10px",
                  fontWeight: 700,
                  color: "var(--ps-owner-accent, #184682)",
                }}
              >
                {dec.caption}
              </span>
            )}
          </span>
        );
      })}

      {title && (
        <div
          className="retro-panel-header retro-panel-header-flex ps-part-header"
          style={headerStyle}
        >
          <span>{title}</span>
          {headerRight}
        </div>
      )}

      <div className="retro-panel-body ps-part-body" style={bodyStyle}>
        {children}
      </div>
    </section>
  );
}
