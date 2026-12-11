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
    effectivePreferences.decorationIntensity !== "minimal" &&
    !effectivePreferences.ornamentPackKey.endsWith("-none");

  const showFullMotion =
    effectivePreferences.decorationIntensity === "full" &&
    effectivePreferences.reducedMotionMode !== "reduced";

  const bgAsset = getSlotAsset("environment_backdrop");
  const patternAsset = getSlotAsset("surface_pattern");
  const textureAsset = getSlotAsset("surface_texture");
  const overlayAsset =
    rule.allowAmbientOverlay && effectivePreferences.decorationIntensity !== "off"
      ? getSlotAsset("atmospheric_overlay")
      : null;
  const ornamentLeft = showOrnaments ? getSlotAsset("ornament_margin_left") : null;
  const ornamentRight = showOrnaments ? getSlotAsset("ornament_margin_right") : null;
  const mascotAsset =
    showOrnaments && rule.allowAmbientOverlay ? getSlotAsset("ornament_mascot_corner") : null;
  const cursorAsset =
    showFullMotion && effectivePreferences.highContrastMode !== "enhanced"
      ? getSlotAsset("cursor_default")
      : null;

  const markFailed = (key: string) => {
    setFailedAssets((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <div
      className="ps-theme-stage"
      data-department={department}
      data-reading-focus={rule.readingFocusLevel}
      data-cursor-asset={cursorAsset?.publicUrl ?? undefined}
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
      <div
        className="ps-stage-layer ps-stage-texture"
        style={
          textureAsset && effectivePreferences.decorationIntensity !== "off"
            ? { backgroundImage: `url("${textureAsset.publicUrl}")`, backgroundRepeat: "repeat" }
            : undefined
        }
      />

      {/* L6: Atmospheric Overlay (Scanlines / Sunbeam / Caustics / Bokeh / Glitter) */}
      <div
        className="ps-stage-layer ps-stage-overlay"
        style={
          overlayAsset && !failedAssets[overlayAsset.assetKey]
            ? {
                backgroundImage: `url("${overlayAsset.publicUrl}")`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
            : undefined
        }
      />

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
 * Graphical Section Divider — renders the active theme's bespoke divider artwork on demand.
 */
export function ThemeSectionDivider() {
  const { effectivePreferences, getSlotAsset } = useTheme();
  const [failed, setFailed] = useState(false);
  const divider = getSlotAsset("section_divider");

  if (
    effectivePreferences.decorationIntensity === "off" ||
    effectivePreferences.decorationIntensity === "minimal"
  ) {
    return null;
  }

  // Cyberwave 2000 controlled proof: authentic 2000 micro-tick hairline divider (0px, pure CSS)
  if (effectivePreferences.themeKey === "cyberwave" && !divider) {
    return (
      <div
        className="ps-theme-divider ps-theme-divider-cyberwave"
        aria-hidden="true"
        style={{
          width: "100%",
          height: "11px",
          margin: "8px 0",
          pointerEvents: "none",
        }}
      />
    );
  }

  if (!divider || failed) {
    return null;
  }

  // Classic & Sugar.exe pixel-accurate repeating section dividers
  if (
    divider.assetKey === "sugar-proof-divider-tile" ||
    divider.assetKey === "classic-divider-portal-tile"
  ) {
    return (
      <div
        className={`ps-theme-divider ${
          divider.assetKey === "classic-divider-portal-tile"
            ? "ps-theme-divider-classic-portal"
            : "ps-theme-divider-sugar-pixel"
        }`}
        aria-hidden="true"
        style={{
          width: "100%",
          height: divider.assetKey === "classic-divider-portal-tile" ? "9px" : "11px",
          margin: "8px 0",
          backgroundImage: `url("${divider.publicUrl}")`,
          backgroundRepeat: "repeat-x",
          backgroundPosition: "center",
          imageRendering: "pixelated",
          pointerEvents: "none",
        }}
      />
    );
  }

  return (
    <div
      className="ps-theme-divider"
      aria-hidden="true"
      style={{
        width: "100%",
        display: "flex",
        justifyContent: "center",
        margin: "8px 0",
        pointerEvents: "none",
      }}
    >
      <img
        src={divider.publicUrl}
        alt=""
        loading="lazy"
        decoding="async"
        style={{ maxWidth: "100%", height: "14px", objectFit: "contain" }}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

/**
 * Department-Specific Artwork Banner — loads ONLY the active department's illustration on demand.
 * Never rendered on home so homepage preserves its exact 6-section order.
 */
export function ThemeDepartmentBanner({ department }: { department: DepartmentKey }) {
  const { effectivePreferences, getSlotAsset } = useTheme();
  const [failed, setFailed] = useState(false);

  if (
    department === "home" ||
    department === "global" ||
    effectivePreferences.decorationIntensity === "off" ||
    effectivePreferences.decorationIntensity === "minimal"
  ) {
    return null;
  }

  const deptArt = getSlotAsset(`dept_${department}_banner`);
  if (!deptArt || failed) return null;

  return (
    <div
      className="ps-department-banner"
      data-department-art={department}
      aria-hidden="true"
      style={{
        marginBottom: "10px",
        border: "1px solid var(--ps-panel-border)",
        overflow: "hidden",
        maxHeight: "96px",
        pointerEvents: "none",
      }}
    >
      <img
        src={deptArt.publicUrl}
        alt=""
        loading="lazy"
        decoding="async"
        style={{ width: "100%", height: "96px", objectFit: "cover", display: "block" }}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

/**
 * Reusable Trusted Graphical Chrome for future supporter/payment interfaces (no Phase 10 logic).
 */
export function ThemeTrustedSupporterFrame({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { getSlotAsset } = useTheme();
  const frameStyle = buildNineSliceStyle(getSlotAsset("panel_frame_9slice"));
  const badge = getSlotAsset("supporter_emblem") ?? getSlotAsset("badge_88x31");

  return (
    <div className="retro-panel" style={frameStyle}>
      <div className="retro-panel-header retro-panel-header-flex">
        <span>{title}</span>
        {badge && (
          <img
            src={badge.publicUrl}
            alt=""
            aria-hidden="true"
            height={22}
            loading="lazy"
            style={{ verticalAlign: "middle" }}
          />
        )}
      </div>
      <div className="retro-panel-body">{children}</div>
    </div>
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
