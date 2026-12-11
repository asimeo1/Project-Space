"use client";

import { type CSSProperties, useState } from "react";
import { DEPARTMENT_COMPOSITION_RULES, type DepartmentKey } from "@retro-social/themes";
import { useTheme } from "./ThemeProvider";

/**
 * 15-Layer Global Theme Compositional Stage (Layers L1–L6 Backdrop + L11 Non-Obstructing Ornaments).
 *
 * Guarantees:
 * - Strictly `pointer-events: none` and `aria-hidden="true"` on all decorative layers.
 * - Never intercepts clicks, never covers text or form controls, automatically hidden on narrow mobile widths.
 * - Respects `decorationIntensity`, `reducedMotionMode`, and `department` composition rules (e.g., calm messaging).
 * - Gracefully degrades to pure CSS tokens if any image asset is revoked or unavailable.
 */
export function ThemeBackdropStage({ department = "home" }: { department?: DepartmentKey }) {
  const { effectivePreferences, getSlotAsset } = useTheme();
  const [failedAssets, setFailedAssets] = useState<Record<string, boolean>>({});
  const rule = DEPARTMENT_COMPOSITION_RULES[department];

  const showOrnaments =
    rule.allowCornerOrnaments &&
    effectivePreferences.decorationIntensity !== "off" &&
    !effectivePreferences.ornamentPackKey.endsWith("-none");

  const bgAsset = getSlotAsset("environment_backdrop");
  const patternAsset = getSlotAsset("surface_pattern");
  const ornamentLeft = showOrnaments ? getSlotAsset("ornament_margin_left") : null;
  const ornamentRight = showOrnaments ? getSlotAsset("ornament_margin_right") : null;
  const mascotAsset =
    showOrnaments && rule.allowAmbientOverlay ? getSlotAsset("ornament_mascot_corner") : null;

  const markFailed = (key: string) => {
    setFailedAssets((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <div
      className="ps-theme-stage"
      data-department={department}
      data-reading-focus={rule.readingFocusLevel}
      aria-hidden="true"
    >
      {/* L1-L3: Environment Backdrop Artwork (behind content, never interactive) */}
      {bgAsset &&
        !failedAssets[bgAsset.assetKey] &&
        effectivePreferences.decorationIntensity !== "off" && (
          <div className="ps-stage-layer ps-stage-backdrop-art">
            <img
              src={bgAsset.publicUrl}
              alt=""
              className="ps-stage-backdrop-img"
              loading="eager"
              decoding="async"
              onError={() => markFailed(bgAsset.assetKey)}
            />
          </div>
        )}

      {/* L4: Seamless Pattern Layer */}
      <div
        className="ps-stage-layer ps-stage-pattern"
        style={
          patternAsset && effectivePreferences.decorationIntensity !== "off"
            ? { backgroundImage: `url("${patternAsset.publicUrl}")`, backgroundRepeat: "repeat" }
            : undefined
        }
      />

      {/* L5: Surface Texture Grain / Brushed Metal / Lace Layer */}
      <div className="ps-stage-layer ps-stage-texture" />

      {/* L6: Atmospheric Overlay (Scanlines / Sunbeam / Caustics / Bokeh / Glitter) */}
      <div className="ps-stage-layer ps-stage-overlay" />

      {/* L11: Non-Obstructing Viewport-Margin Ornaments (desktop safe margins only) */}
      {showOrnaments && (
        <div
          className="ps-stage-layer ps-ornament-layer"
          data-ornament-pack={effectivePreferences.ornamentPackKey}
        >
          {ornamentLeft && !failedAssets[ornamentLeft.assetKey] && (
            <img
              src={ornamentLeft.publicUrl}
              alt=""
              className="ps-ornament-margin ps-ornament-margin-left"
              loading="lazy"
              decoding="async"
              onError={() => markFailed(ornamentLeft.assetKey)}
            />
          )}
          {ornamentRight && !failedAssets[ornamentRight.assetKey] && (
            <img
              src={ornamentRight.publicUrl}
              alt=""
              className="ps-ornament-margin ps-ornament-margin-right"
              loading="lazy"
              decoding="async"
              onError={() => markFailed(ornamentRight.assetKey)}
            />
          )}
          {mascotAsset && !failedAssets[mascotAsset.assetKey] && (
            <img
              src={mascotAsset.publicUrl}
              alt=""
              className="ps-ornament-mascot"
              loading="lazy"
              decoding="async"
              onError={() => markFailed(mascotAsset.assetKey)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * L7 Header Artwork Strip — renders verified theme header banner + integrated header overlay art
 * cleanly behind the brand header without intercepting pointer events.
 */
export function ThemeHeaderArtwork() {
  const { effectivePreferences, getSlotAsset } = useTheme();
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const banner = getSlotAsset("header_banner");
  const integrated = getSlotAsset("header_integrated");

  if (effectivePreferences.decorationIntensity === "off") {
    return null;
  }

  const hasBanner = banner && !failed[banner.assetKey];
  const hasIntegrated = integrated && !failed[integrated.assetKey];
  if (!hasBanner && !hasIntegrated) {
    return null;
  }

  return (
    <div className="ps-header-artwork" aria-hidden="true">
      {hasBanner && (
        <img
          src={banner.publicUrl}
          alt=""
          className="ps-header-artwork-img"
          loading="eager"
          decoding="async"
          onError={() => setFailed((prev) => ({ ...prev, [banner.assetKey]: true }))}
        />
      )}
      {hasIntegrated && (
        <img
          src={integrated.publicUrl}
          alt=""
          className="ps-header-integrated-img"
          loading="eager"
          decoding="async"
          onError={() => setFailed((prev) => ({ ...prev, [integrated.assetKey]: true }))}
        />
      )}
    </div>
  );
}

/**
 * Multi-anchor integrated panel ornaments (panel_top_left, panel_top_right, panel_bottom_corner,
 * panel_crest_overflow, hanging_charm). Strictly pointer-events: none and aria-hidden.
 */
export function ThemePanelOrnaments() {
  const { effectivePreferences, getSlotAsset } = useTheme();
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  if (
    effectivePreferences.decorationIntensity === "off" ||
    effectivePreferences.ornamentPackKey.endsWith("-none")
  ) {
    return null;
  }

  const anchors = [
    "panel_top_left",
    "panel_top_right",
    "panel_bottom_corner",
    "panel_crest_overflow",
    "hanging_charm",
  ] as const;

  const active = anchors
    .map((anchor) => ({ anchor, asset: getSlotAsset(anchor) }))
    .filter(
      (item): item is { anchor: (typeof anchors)[number]; asset: NonNullable<typeof item.asset> } =>
        Boolean(item.asset && !failed[item.asset.assetKey]),
    );

  if (active.length === 0) return null;

  return (
    <>
      {active.map(({ anchor, asset }) => (
        <img
          key={anchor}
          src={asset.publicUrl}
          alt=""
          aria-hidden="true"
          className={`ps-panel-ornament ps-ornament-${anchor.replaceAll("_", "-")}`}
          loading="eager"
          decoding="async"
          onError={() => setFailed((prev) => ({ ...prev, [asset.assetKey]: true }))}
        />
      ))}
    </>
  );
}

/**
 * Computes inline CSS border-image properties from a verified 9-slice ThemeAssetRecord.
 */
export function buildNineSliceStyle(
  asset: ReturnType<ReturnType<typeof useTheme>["getSlotAsset"]>,
): CSSProperties | undefined {
  if (!asset?.nineSlice) return undefined;
  const { top, right, bottom, left, fill, repeat } = asset.nineSlice;
  return {
    borderWidth: "8px",
    borderStyle: "solid",
    borderImageSource: `url("${asset.publicUrl}")`,
    borderImageSlice: `${top} ${right} ${bottom} ${left}${fill ? " fill" : ""}`,
    borderImageRepeat: repeat ?? "stretch",
  };
}
