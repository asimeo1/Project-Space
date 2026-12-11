"use client";

import React, { useId } from "react";
import type { ThemeKey } from "@retro-social/themes";
import { useTheme } from "./themes/ThemeProvider";

export type RetroIconName =
  | "home"
  | "browse"
  | "search"
  | "mail"
  | "chat"
  | "user"
  | "friend-add"
  | "friend-ok"
  | "star"
  | "share"
  | "group"
  | "block"
  | "flag"
  | "crown"
  | "music"
  | "palette"
  | "shield"
  | "edit"
  | "lock"
  | "sparkle"
  | "forum"
  | "blog"
  | "bell"
  | "settings"
  | "trophy"
  | "alert";

interface RetroIconProps {
  name: RetroIconName;
  size?: number;
  className?: string;
  themeOverride?: ThemeKey;
}

interface IconThemePalette {
  primary: string;
  secondary: string;
  accent: string;
  danger: string;
  success: string;
  stroke: string;
  strokeWidth: number;
  pixel: boolean;
  glossy: boolean;
  chrome: boolean;
  wireframe: boolean;
  hardwareLed: boolean;
}

const ICON_PALETTES: Record<ThemeKey, IconThemePalette> = {
  classic: {
    primary: "#ffd966",
    secondary: "#7eb6ff",
    accent: "#fff5cc",
    danger: "#ff6b6b",
    success: "#167a36",
    stroke: "#1e3a6e",
    strokeWidth: 1.2,
    pixel: true,
    glossy: false,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  cyberwave: {
    primary: "#bfe6ff",
    secondary: "#5ea8e6",
    accent: "#eaf6ff",
    danger: "#ff5c7a",
    success: "#00c8a0",
    stroke: "#1b4475",
    strokeWidth: 1.25,
    pixel: false,
    glossy: false,
    chrome: true,
    wireframe: false,
    hardwareLed: false,
  },
  "aero-paradise": {
    primary: "#58d5f7",
    secondary: "#6ee05a",
    accent: "#e3fbff",
    danger: "#ff6e6e",
    success: "#1ca347",
    stroke: "#0d5d82",
    strokeWidth: 1.15,
    pixel: false,
    glossy: true,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "metro-pulse": {
    primary: "#4ad66d",
    secondary: "#1e6b34",
    accent: "#b5ffc5",
    danger: "#d9534f",
    success: "#6ef289",
    stroke: "#09170d",
    strokeWidth: 1.35,
    pixel: false,
    glossy: false,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "sugar-exe": {
    primary: "#ffb8d9",
    secondary: "#d9c2ff",
    accent: "#fff0f7",
    danger: "#ff5c8d",
    success: "#ff7db4",
    stroke: "#8f2d61",
    strokeWidth: 1.2,
    pixel: false,
    glossy: true,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "soft-club-99": {
    primary: "#dce6e0",
    secondary: "#9db4ab",
    accent: "#f4f7f5",
    danger: "#a64b4b",
    success: "#3d7a64",
    stroke: "#2d3b38",
    strokeWidth: 0.95,
    pixel: false,
    glossy: false,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "midnight-scene": {
    primary: "#e11d48",
    secondary: "#f4f4f8",
    accent: "#ff85a2",
    danger: "#ff1e42",
    success: "#a855f7",
    stroke: "#111116",
    strokeWidth: 1.35,
    pixel: false,
    glossy: false,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "liquid-chrome": {
    primary: "#d7e0eb",
    secondary: "#8fa6c4",
    accent: "#ffffff",
    danger: "#ff4d6d",
    success: "#38bdf8",
    stroke: "#1c2430",
    strokeWidth: 1.25,
    pixel: false,
    glossy: false,
    chrome: true,
    wireframe: false,
    hardwareLed: false,
  },
  "virtual-sunset": {
    primary: "#00c8c8",
    secondary: "#ff66cc",
    accent: "#fff080",
    danger: "#e03050",
    success: "#008080",
    stroke: "#000080",
    strokeWidth: 1.2,
    pixel: true,
    glossy: false,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "terminal-86": {
    primary: "none",
    secondary: "none",
    accent: "#59c973",
    danger: "#d49b35",
    success: "#59c973",
    stroke: "#59c973",
    strokeWidth: 1.2,
    pixel: true,
    glossy: false,
    chrome: false,
    wireframe: true,
    hardwareLed: false,
  },
  "tokyo-pocket": {
    primary: "#ff6699",
    secondary: "#55ccff",
    accent: "#ffee55",
    danger: "#ff3355",
    success: "#33cc77",
    stroke: "#2b1e3e",
    strokeWidth: 1.2,
    pixel: true,
    glossy: false,
    chrome: false,
    wireframe: false,
    hardwareLed: false,
  },
  "jelly-hardware": {
    primary: "#22d3ee",
    secondary: "#a78bfa",
    accent: "#fef08a",
    danger: "#fb7185",
    success: "#34d399",
    stroke: "#164e63",
    strokeWidth: 1.25,
    pixel: false,
    glossy: true,
    chrome: false,
    wireframe: false,
    hardwareLed: true,
  },
};

/**
 * 12-Theme Functional Icon System — distinct aesthetic treatments per theme
 * (pixel-grid Classic/Tokyo Pocket/Win95, phosphor wireframe Terminal 86,
 * glossy Aero/Sugar/Jelly, metallic Cyberwave/Liquid Chrome, editorial Soft Club 99,
 * punk Midnight Scene, bold geometric Metro Pulse).
 */
export function RetroIcon({ name, size = 16, className, themeOverride }: RetroIconProps) {
  const { effectivePreferences } = useTheme();
  const themeKey: ThemeKey = themeOverride ?? effectivePreferences.themeKey ?? "classic";
  const p = ICON_PALETTES[themeKey] ?? ICON_PALETTES.classic;
  const uid = useId().replace(/:/g, "");

  const fillPrimary = p.wireframe
    ? "none"
    : p.chrome
      ? `url(#ps-ico-chrome-${uid})`
      : p.glossy
        ? `url(#ps-ico-gloss-${uid})`
        : p.primary;

  const fillSecondary = p.wireframe ? "none" : p.secondary;
  const fillAccent = p.wireframe ? "none" : p.accent;

  const common = {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    fill: "none",
    xmlns: "http://www.w3.org/2000/svg",
    shapeRendering: p.pixel ? ("crispEdges" as const) : ("geometricPrecision" as const),
    "aria-hidden": true as const,
    "data-icon-theme": themeKey,
    className: className
      ? `retro-icon retro-icon--${themeKey} ${className}`
      : `retro-icon retro-icon--${themeKey}`,
  };

  const renderDefs = () => {
    if (!p.chrome && !p.glossy) return null;
    return (
      <defs>
        {p.chrome && (
          <linearGradient id={`ps-ico-chrome-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="42%" stopColor={p.primary} />
            <stop offset="55%" stopColor={p.secondary} />
            <stop offset="100%" stopColor="#eef6ff" />
          </linearGradient>
        )}
        {p.glossy && (
          <linearGradient id={`ps-ico-gloss-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="48%" stopColor={p.primary} />
            <stop offset="100%" stopColor={p.secondary} />
          </linearGradient>
        )}
      </defs>
    );
  };

  const glossOverlay =
    p.glossy && !p.wireframe ? (
      <path d="M3 3.5H13V6.5C10 7.6 6 7.6 3 6.5V3.5Z" fill="#ffffff" fillOpacity="0.38" />
    ) : null;

  const hardwarePip = p.hardwareLed ? (
    <rect x="12.2" y="2" width="2" height="2" fill="#34d399" stroke="#064e3b" strokeWidth="0.5" />
  ) : null;

  const renderShape = () => {
    switch (name) {
      case "home":
        return (
          <>
            <path
              d="M2 8L8 2.5L14 8V14H10V10H6V14H2V8Z"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path
              d="M1.5 8.5L8 2L14.5 8.5"
              stroke={themeKey === "classic" ? "#b03a2e" : p.stroke}
              strokeWidth={p.strokeWidth + 0.2}
              strokeLinecap="square"
            />
            {themeKey === "sugar-exe" && <circle cx="8" cy="6.8" r="1.1" fill="#ffffff" />}
          </>
        );
      case "browse":
        return (
          <>
            <circle
              cx="8"
              cy="8"
              r="6"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path
              d="M2.5 8H13.5M8 2V14M4.5 3.8C6 5.2 6 10.8 4.5 12.2M11.5 3.8C10 5.2 10 10.8 11.5 12.2"
              stroke={p.stroke}
              strokeWidth={Math.max(0.85, p.strokeWidth - 0.2)}
            />
          </>
        );
      case "search":
        return (
          <>
            <circle
              cx="7"
              cy="7"
              r="4.5"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth + 0.15}
            />
            <path
              d="M10.5 10.5L14 14"
              stroke={themeKey === "classic" ? "#b35900" : p.stroke}
              strokeWidth={p.strokeWidth + 0.6}
              strokeLinecap="square"
            />
          </>
        );
      case "mail":
        return (
          <>
            <rect
              x="1.5"
              y="3.5"
              width="13"
              height="9"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path d="M2 4L8 9L14 4" stroke={p.stroke} strokeWidth={p.strokeWidth} />
            {(themeKey === "sugar-exe" || themeKey === "tokyo-pocket") && (
              <rect x="7" y="7.5" width="2" height="2" fill={p.danger} />
            )}
          </>
        );
      case "chat":
        return (
          <>
            <path
              d="M2 3H14V11H7L3.5 14V11H2V3Z"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <circle cx="5.5" cy="7" r="1" fill={p.stroke} />
            <circle cx="8" cy="7" r="1" fill={p.stroke} />
            <circle cx="10.5" cy="7" r="1" fill={p.stroke} />
          </>
        );
      case "user":
        return (
          <>
            <circle
              cx="8"
              cy="5.2"
              r="2.8"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path
              d="M3 14C3 10.8 5.2 9.2 8 9.2C10.8 9.2 13 10.8 13 14H3Z"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
          </>
        );
      case "friend-add":
        return (
          <>
            <circle
              cx="6.2"
              cy="5.2"
              r="2.6"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <path
              d="M1.8 13.8C1.8 11 3.7 9.4 6.2 9.4C8.7 9.4 10.6 11 10.6 13.8H1.8Z"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <path d="M12.5 4.5V9.5M10 7H15" stroke={p.success} strokeWidth={1.7} />
          </>
        );
      case "friend-ok":
        return (
          <>
            <circle
              cx="6.2"
              cy="5.2"
              r="2.6"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <path
              d="M1.8 13.8C1.8 11 3.7 9.4 6.2 9.4C8.7 9.4 10.6 11 10.6 13.8H1.8Z"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <path d="M10.2 7.2L12 9L15 5.5" stroke={p.success} strokeWidth={1.7} />
          </>
        );
      case "star":
        return (
          <path
            d="M8 1.5L10 5.6L14.5 6.2L11.2 9.4L12 14L8 11.8L4 14L4.8 9.4L1.5 6.2L6 5.6L8 1.5Z"
            fill={fillPrimary}
            stroke={p.stroke}
            strokeWidth={p.strokeWidth}
          />
        );
      case "share":
        return (
          <path
            d="M9 3L14 7.5L9 12V9.2C5.2 9.2 3.2 10.5 2 13C2.5 8.5 5 6.2 9 6V3Z"
            fill={fillSecondary}
            stroke={p.stroke}
            strokeWidth={p.strokeWidth}
          />
        );
      case "group":
        return (
          <>
            <circle
              cx="5.2"
              cy="5.5"
              r="2.2"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <circle
              cx="10.8"
              cy="5.5"
              r="2.2"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <path
              d="M1.5 13.5C1.5 11.2 3.1 9.8 5.2 9.8C7.3 9.8 8.9 11.2 8.9 13.5H1.5Z"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
            <path
              d="M7.1 13.5C7.1 11.2 8.7 9.8 10.8 9.8C12.9 9.8 14.5 11.2 14.5 13.5H7.1Z"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
          </>
        );
      case "block":
        return (
          <>
            <circle
              cx="8"
              cy="8"
              r="6"
              fill={p.wireframe ? "none" : "#ffd9d9"}
              stroke={p.danger}
              strokeWidth={1.4}
            />
            <path d="M4 4L12 12" stroke={p.danger} strokeWidth={1.6} />
          </>
        );
      case "flag":
        return (
          <>
            <path d="M3.5 2V14.5" stroke={p.stroke} strokeWidth={1.3} />
            <path
              d="M4 2.5H13L11.2 6L13 9.5H4V2.5Z"
              fill={p.wireframe ? "none" : p.danger}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
          </>
        );
      case "crown":
        if (themeKey === "cyberwave" || themeKey === "liquid-chrome") {
          // Segmented metallic HUD crest
          return (
            <>
              <path
                d="M1.5 11.5L4 4L8 7L12 4L14.5 11.5H1.5Z"
                fill={fillPrimary}
                stroke={p.stroke}
                strokeWidth={p.strokeWidth}
              />
              <path d="M5 11.5L8 8.5L11 11.5" stroke={p.stroke} strokeWidth={1} />
            </>
          );
        }
        if (themeKey === "sugar-exe") {
          // Kawaii pearl tiara with heart jewel
          return (
            <>
              <path
                d="M2 12.5C2.5 8 4 5.5 5.5 7.5L8 3.5L10.5 7.5C12 5.5 13.5 8 14 12.5H2Z"
                fill={fillPrimary}
                stroke={p.stroke}
                strokeWidth={p.strokeWidth}
              />
              <circle cx="8" cy="3" r="1.2" fill="#ffffff" stroke={p.stroke} strokeWidth={0.8} />
              <circle cx="4.5" cy="5.5" r="0.9" fill="#ffffff" />
              <circle cx="11.5" cy="5.5" r="0.9" fill="#ffffff" />
            </>
          );
        }
        if (themeKey === "metro-pulse") {
          // Bold emerald equalizer crown emblem
          return (
            <>
              <rect
                x="2"
                y="8"
                width="2.5"
                height="5"
                fill={fillPrimary}
                stroke={p.stroke}
                strokeWidth={1}
              />
              <rect
                x="6.75"
                y="3"
                width="2.5"
                height="10"
                fill={fillAccent}
                stroke={p.stroke}
                strokeWidth={1}
              />
              <rect
                x="11.5"
                y="6"
                width="2.5"
                height="7"
                fill={fillPrimary}
                stroke={p.stroke}
                strokeWidth={1}
              />
            </>
          );
        }
        if (themeKey === "jelly-hardware") {
          // Translucent hardware microchip crown with pins
          return (
            <>
              <rect
                x="3.5"
                y="4"
                width="9"
                height="8"
                fill={fillPrimary}
                stroke={p.stroke}
                strokeWidth={p.strokeWidth}
              />
              <path
                d="M5.5 2V4M8 2V4M10.5 2V4M5.5 12V14M8 12V14M10.5 12V14"
                stroke={p.stroke}
                strokeWidth={1.1}
              />
              <rect x="6" y="6.5" width="4" height="3" fill={fillSecondary} />
            </>
          );
        }
        if (themeKey === "soft-club-99") {
          // Swiss architectural minimal geometric chevron emblem
          return (
            <>
              <rect
                x="2.5"
                y="4"
                width="11"
                height="8.5"
                fill={fillAccent}
                stroke={p.stroke}
                strokeWidth={0.95}
              />
              <path d="M4.5 10L8 6L11.5 10" stroke={p.stroke} strokeWidth={1.1} />
            </>
          );
        }
        return (
          <path
            d="M2 12L3 5L6.5 8L8 3.5L9.5 8L13 5L14 12H2Z"
            fill={fillPrimary}
            stroke={p.stroke}
            strokeWidth={p.strokeWidth}
          />
        );
      case "music":
        return (
          <>
            <path d="M6 12V4L13 2.5V10.5" stroke={p.stroke} strokeWidth={p.strokeWidth + 0.15} />
            <circle
              cx="4.5"
              cy="12"
              r="2"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <circle
              cx="11.5"
              cy="10.5"
              r="2"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
          </>
        );
      case "palette":
        return (
          <>
            <path
              d="M8 2C4.5 2 2 4.6 2 8C2 11.3 4.5 14 8 14C9.4 14 10.2 13.1 10.2 12.1C10.2 11.3 9.7 10.8 10.6 10.4C11.3 10.1 14 10.2 14 7.7C14 4.3 11.3 2 8 2Z"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <circle cx="5.5" cy="6.5" r="1" fill={p.danger} />
            <circle cx="8" cy="5" r="1" fill={p.secondary} />
            <circle cx="10.8" cy="6.5" r="1" fill={p.success} />
          </>
        );
      case "shield":
        return (
          <>
            <path
              d="M8 1.8L13.5 4V8.2C13.5 11.4 11.1 13.5 8 14.5C4.9 13.5 2.5 11.4 2.5 8.2V4L8 1.8Z"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path d="M5.5 8.2L7.3 10L10.8 6.2" stroke={p.success} strokeWidth={1.5} />
          </>
        );
      case "edit":
        return (
          <path
            d="M2.5 13.5L4 9.5L11 2.5L13.5 5L6.5 12L2.5 13.5Z"
            fill={fillPrimary}
            stroke={p.stroke}
            strokeWidth={p.strokeWidth}
          />
        );
      case "lock":
        return (
          <>
            <path
              d="M5 7V5C5 3.3 6.3 2 8 2C9.7 2 11 3.3 11 5V7"
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <rect
              x="3.2"
              y="7"
              width="9.6"
              height="7"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
          </>
        );
      case "sparkle":
        return (
          <path
            d="M8 1.5L9.5 6.5L14.5 8L9.5 9.5L8 14.5L6.5 9.5L1.5 8L6.5 6.5L8 1.5Z"
            fill={fillPrimary}
            stroke={p.stroke}
            strokeWidth={Math.max(0.9, p.strokeWidth - 0.15)}
          />
        );
      case "forum":
        return (
          <>
            <rect
              x="2"
              y="2.5"
              width="12"
              height="11"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path
              d="M4.5 5.5H11.5M4.5 8H11.5M4.5 10.5H9"
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
          </>
        );
      case "blog":
        return (
          <>
            <rect
              x="2.5"
              y="2"
              width="11"
              height="12"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <rect
              x="4.5"
              y="4"
              width="7"
              height="3"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={0.8}
            />
            <path
              d="M4.5 9.2H11.5M4.5 11.5H9.5"
              stroke={p.stroke}
              strokeWidth={p.strokeWidth - 0.1}
            />
          </>
        );
      case "bell":
        return (
          <>
            <path
              d="M8 2.2C5.6 2.2 4 4.1 4 6.5V10L2.5 11.8H13.5L12 10V6.5C12 4.1 10.4 2.2 8 2.2Z"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <circle cx="8" cy="13.2" r="1.2" fill={p.stroke} />
          </>
        );
      case "settings":
        return (
          <>
            <rect
              x="3"
              y="3"
              width="10"
              height="10"
              fill={fillSecondary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <circle
              cx="8"
              cy="8"
              r="2.5"
              fill={fillAccent}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
          </>
        );
      case "trophy":
        return (
          <>
            <path
              d="M4 2.5H12V6.8C12 9 10.2 10.5 8 10.5C5.8 10.5 4 9 4 6.8V2.5Z"
              fill={fillPrimary}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path d="M8 10.5V13.5M5 13.5H11" stroke={p.stroke} strokeWidth={p.strokeWidth + 0.2} />
          </>
        );
      case "alert":
        return (
          <>
            <path
              d="M8 2L14.2 13.5H1.8L8 2Z"
              fill={p.wireframe ? "none" : p.danger}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
            />
            <path
              d="M8 6V9.6M8 11.2V12.2"
              stroke={p.wireframe ? p.danger : "#ffffff"}
              strokeWidth={1.4}
            />
          </>
        );
    }
  };

  return (
    <svg {...common}>
      {renderDefs()}
      {renderShape()}
      {glossOverlay}
      {hardwarePip}
    </svg>
  );
}
