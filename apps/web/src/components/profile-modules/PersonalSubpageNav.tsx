"use client";

import Link from "next/link";
import type { PersonalNavigationConfig, PersonalSubpageDefinition } from "@retro-social/shared";

const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;

const LOCALE_LABELS: Record<string, string> = {
  en: "English",
  ja: "日本語",
  es: "Español",
  fr: "Français",
  ko: "한국어",
  de: "Deutsch",
};

/**
 * Visually and structurally distinct owner personal website navigation bar.
 * Strictly rendered INSIDE the personal profile area beneath Project Space's
 * canonical Classic platform header/navigation so it can never spoof site chrome.
 */
export function PersonalSubpageNav({
  username,
  displayName,
  navigation,
  pages,
  activePageSlug,
  supportedLocales,
  activeLocale,
  onLocaleChange,
  highContrastMode,
}: {
  username: string;
  displayName: string;
  navigation: PersonalNavigationConfig;
  pages: PersonalSubpageDefinition[];
  activePageSlug: string;
  supportedLocales: string[];
  activeLocale: string;
  onLocaleChange: (locale: string) => void;
  highContrastMode: string;
}) {
  const visiblePages = pages.filter((p) => p.visible).sort((a, b) => a.order - b.order);
  const showNav = navigation.enabled && visiblePages.length > 1;
  const showLocale = supportedLocales.length > 1;
  if (!showNav && !showLocale) return null;

  const isEnhanced = highContrastMode === "enhanced";
  const barStyle = isEnhanced
    ? {
        background: "#ffffff",
        color: "#000000",
        border: "2px solid #000000",
      }
    : {
        background:
          navigation.backgroundColor && SAFE_HEX_RE.test(navigation.backgroundColor)
            ? navigation.backgroundColor
            : "var(--ps-owner-surface, #ffffff)",
        color:
          navigation.textColor && SAFE_HEX_RE.test(navigation.textColor)
            ? navigation.textColor
            : "var(--ps-owner-text, #1a1a1a)",
        border: `1px solid ${
          navigation.borderColor && SAFE_HEX_RE.test(navigation.borderColor)
            ? navigation.borderColor
            : "var(--ps-owner-border-color, #8b9bb4)"
        }`,
        borderRadius:
          typeof navigation.borderRadiusPx === "number"
            ? `${Math.max(0, Math.min(16, navigation.borderRadiusPx))}px`
            : "var(--ps-owner-border-radius, 0px)",
      };

  const activeBg =
    !isEnhanced &&
    navigation.activeBackgroundColor &&
    SAFE_HEX_RE.test(navigation.activeBackgroundColor)
      ? navigation.activeBackgroundColor
      : isEnhanced
        ? "#000000"
        : "var(--ps-owner-accent, #184682)";
  const activeText =
    !isEnhanced && navigation.activeTextColor && SAFE_HEX_RE.test(navigation.activeTextColor)
      ? navigation.activeTextColor
      : "#ffffff";

  return (
    <nav
      aria-label={`${displayName}'s Personal Pages`}
      data-testid="personal-subpage-nav"
      data-personal-nav-variant={navigation.styleVariant}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent:
          navigation.alignment === "center"
            ? "center"
            : navigation.alignment === "right"
              ? "flex-end"
              : "space-between",
        gap: "8px",
        padding: "7px 10px",
        marginBottom: "12px",
        ...barStyle,
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
        <span
          style={{
            fontSize: "10.5px",
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
            opacity: 0.78,
            marginRight: "4px",
          }}
        >
          {displayName}&apos;s Site:
        </span>
        {showNav &&
          visiblePages.map((pg) => {
            const isActive = pg.slug === activePageSlug;
            const href =
              pg.slug === "home"
                ? `/u/${encodeURIComponent(username)}`
                : `/u/${encodeURIComponent(username)}/p/${encodeURIComponent(pg.slug)}`;
            const label = pg.localizedLabels?.[activeLocale] ?? pg.label;
            return (
              <Link
                key={pg.pageId}
                href={href}
                aria-current={isActive ? "page" : undefined}
                data-testid={`personal-nav-link-${pg.slug}`}
                style={{
                  padding: navigation.styleVariant === "pills" ? "3px 10px" : "3px 8px",
                  borderRadius: navigation.styleVariant === "pills" ? "999px" : "2px",
                  border: `1px solid ${isActive ? activeBg : "var(--ps-owner-border-color, #8b9bb4)"}`,
                  background: isActive ? activeBg : "transparent",
                  color: isActive ? activeText : "inherit",
                  textDecoration:
                    navigation.styleVariant === "minimal_links" ? "underline" : "none",
                  fontWeight: isActive ? 700 : 500,
                  fontSize: "12px",
                }}
              >
                {label}
              </Link>
            );
          })}
      </div>

      {showLocale && (
        <div
          role="group"
          aria-label="Profile language switcher"
          data-testid="profile-locale-switcher"
          style={{ display: "inline-flex", alignItems: "center", gap: "4px", marginLeft: "auto" }}
        >
          {supportedLocales.map((loc) => {
            const isActive = loc === activeLocale;
            return (
              <button
                key={loc}
                type="button"
                onClick={() => onLocaleChange(loc)}
                data-testid={`locale-btn-${loc}`}
                aria-pressed={isActive}
                style={{
                  padding: "2px 7px",
                  fontSize: "11px",
                  fontWeight: isActive ? 700 : 400,
                  cursor: "pointer",
                  border: `1px solid ${isActive ? activeBg : "var(--ps-owner-border-color, #8b9bb4)"}`,
                  background: isActive ? activeBg : "transparent",
                  color: isActive ? activeText : "inherit",
                }}
              >
                {LOCALE_LABELS[loc] ?? loc.toUpperCase()}
              </button>
            );
          })}
        </div>
      )}
    </nav>
  );
}
