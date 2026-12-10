import type { DepartmentKey, ThemeKey } from "../types.js";

export interface DepartmentCompositionRule {
  department: DepartmentKey;
  label: string;
  readingFocusLevel: "high" | "medium" | "editorial";
  allowHeroHeaderArt: boolean;
  allowCornerOrnaments: boolean;
  allowAmbientOverlay: boolean;
  allowCelebrationEffects: boolean;
  recommendReadableFontToggle: boolean;
  notes: string;
}

export const DEPARTMENT_COMPOSITION_RULES: Readonly<
  Record<DepartmentKey, DepartmentCompositionRule>
> = Object.freeze({
  global: {
    department: "global",
    label: "Global Navigation & Chrome",
    readingFocusLevel: "high",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: true,
    recommendReadableFontToggle: false,
    notes:
      "Primary header, navigation bar, and footer chrome shared across all public/member routes.",
  },
  home: {
    department: "home",
    label: "Homepage Portal",
    readingFocusLevel: "medium",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: true,
    recommendReadableFontToggle: false,
    notes: "Full 15-layer showcase composition introducing the active aesthetic and environment.",
  },
  profile: {
    department: "profile",
    label: "Public Member Profile",
    readingFocusLevel: "medium",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: true,
    recommendReadableFontToggle: false,
    notes:
      "Host chrome uses visitor's active global theme; Profile Studio sandboxed custom CSS stays isolated in its cross-origin iframe.",
  },
  forum: {
    department: "forum",
    label: "Classic Forums",
    readingFocusLevel: "high",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: false,
    allowCelebrationEffects: false,
    recommendReadableFontToggle: true,
    notes:
      "High-density thread tables require clean opaque inner surfaces and unobscured tabular alignment.",
  },
  messages: {
    department: "messages",
    label: "Private Mail & Instant Messenger",
    readingFocusLevel: "high",
    allowHeroHeaderArt: false,
    allowCornerOrnaments: true,
    allowAmbientOverlay: false,
    allowCelebrationEffects: false,
    recommendReadableFontToggle: true,
    notes:
      "Message composer, unread indicators, and chat panes prioritize clarity and fast keyboard focus.",
  },
  feed: {
    department: "feed",
    label: "Social Feed",
    readingFocusLevel: "high",
    allowHeroHeaderArt: false,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: true,
    recommendReadableFontToggle: true,
    notes:
      "Stream cards receive theme-authentic framing while keeping user text strictly high-contrast.",
  },
  blog: {
    department: "blog",
    label: "Blogs Portal",
    readingFocusLevel: "editorial",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: false,
    allowCelebrationEffects: false,
    recommendReadableFontToggle: true,
    notes:
      "Long-form reading surfaces offer a 1-click Readable Font override and restrained inner framing.",
  },
  bulletins: {
    department: "bulletins",
    label: "Bulletins Board",
    readingFocusLevel: "medium",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: false,
    recommendReadableFontToggle: false,
    notes: "Supports torn-paper/pinned-note/bulletin styling tailored to the active theme.",
  },
  communities: {
    department: "communities",
    label: "Communities & Groups",
    readingFocusLevel: "medium",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: true,
    recommendReadableFontToggle: false,
    notes:
      "Group banners and discussion panels adapt cleanly without overriding community safety notices.",
  },
  progression: {
    department: "progression",
    label: "Progression, Achievements & Leaderboards",
    readingFocusLevel: "medium",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: true,
    recommendReadableFontToggle: false,
    notes:
      "Hosts authoritative domain-confirmed achievement unlock and rank advancement celebrations.",
  },
  settings: {
    department: "settings",
    label: "Appearance & Account Settings",
    readingFocusLevel: "high",
    allowHeroHeaderArt: true,
    allowCornerOrnaments: true,
    allowAmbientOverlay: true,
    allowCelebrationEffects: false,
    recommendReadableFontToggle: true,
    notes:
      "Live theme preview and granular appearance controls with accessible contrast and clear reset.",
  },
  auth: {
    department: "auth",
    label: "Authentication, Security & Appeals",
    readingFocusLevel: "high",
    allowHeroHeaderArt: false,
    allowCornerOrnaments: false,
    allowAmbientOverlay: false,
    allowCelebrationEffects: false,
    recommendReadableFontToggle: true,
    notes:
      "Security, MFA, login, and appeals keep ornaments suppressed so critical safety prompts remain crystal-clear.",
  },
});

export function resolveDepartmentFromPathname(pathname: string): DepartmentKey {
  if (
    pathname === "/" ||
    pathname === "/browse" ||
    pathname === "/search" ||
    pathname === "/about"
  ) {
    return "home";
  }
  if (
    pathname.startsWith("/u/") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/friends") ||
    pathname.startsWith("/favorites") ||
    pathname.startsWith("/layouts")
  ) {
    return "profile";
  }
  if (pathname.startsWith("/forum")) return "forum";
  if (pathname.startsWith("/messages")) return "messages";
  if (pathname.startsWith("/feed") || pathname.startsWith("/posts") || pathname.startsWith("/tags"))
    return "feed";
  if (pathname.startsWith("/blog")) return "blog";
  if (pathname.startsWith("/bulletins")) return "bulletins";
  if (pathname.startsWith("/groups")) return "communities";
  if (
    pathname.startsWith("/progression") ||
    pathname.startsWith("/achievements") ||
    pathname.startsWith("/leaderboards") ||
    pathname.startsWith("/supporters")
  ) {
    return "progression";
  }
  if (pathname.startsWith("/settings")) return "settings";
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/verify-email") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/mfa") ||
    pathname.startsWith("/account") ||
    pathname.startsWith("/appeals")
  ) {
    return "auth";
  }
  return "global";
}

export function getDepartmentThemeHeaderSubtitle(
  themeKey: ThemeKey,
  department: DepartmentKey,
): string {
  const deptLabel = DEPARTMENT_COMPOSITION_RULES[department].label;
  switch (themeKey) {
    case "cyberwave":
      return `SYS.MODULE // ${deptLabel.toUpperCase()}`;
    case "terminal-86":
      return `[TTY0:${department.toUpperCase()}]`;
    case "tokyo-pocket":
      return `i-MENU ▸ ${deptLabel}`;
    case "sugar-exe":
      return `✿ ${deptLabel}.exe ✿`;
    case "metro-pulse":
      return `PULSE // ${deptLabel}`;
    default:
      return deptLabel;
  }
}
