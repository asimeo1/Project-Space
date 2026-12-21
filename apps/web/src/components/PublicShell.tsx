"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getBrandSlogan, getDisplayTitle } from "@retro-social/branding";
import { BrandMark } from "./BrandMark";
import type { DepartmentKey } from "@retro-social/themes";
import { authApiRequest, type AuthSessionResponse } from "../lib/auth-api";
import { phase8Api } from "../lib/phase8-api";
import { clearClientAppearanceCookie } from "../lib/themes-api";
import { RetroIcon } from "./RetroIcon";
import { useTheme } from "./themes/ThemeProvider";
import {
  ThemeBackdropStage,
  ThemeDepartmentBanner,
  ThemeHeaderArtwork,
  ThemeSectionDivider,
} from "./themes/ThemeStage";

export type PublicNavKey =
  | "home"
  | "feed"
  | "browse"
  | "search"
  | "messages"
  | "blog"
  | "bulletins"
  | "forum"
  | "groups"
  | "layouts"
  | "leaderboards"
  | "invite"
  | "supporters"
  | "favorites"
  | "about"
  | "profile"
  | "friends"
  | "notifications"
  | "progression"
  | "achievements"
  | "tags"
  | "login"
  | "register"
  | "verify"
  | "security"
  | "appearance";

function mapNavToDepartment(nav: PublicNavKey): DepartmentKey {
  switch (nav) {
    case "home":
    case "browse":
    case "search":
    case "about":
      return "home";
    case "feed":
    case "tags":
      return "feed";
    case "profile":
    case "friends":
    case "favorites":
    case "layouts":
      return "profile";
    case "forum":
      return "forum";
    case "messages":
      return "messages";
    case "blog":
      return "blog";
    case "bulletins":
      return "bulletins";
    case "groups":
      return "communities";
    case "leaderboards":
    case "progression":
    case "achievements":
    case "supporters":
      return "progression";
    case "appearance":
      return "settings";
    case "security":
    case "login":
    case "register":
    case "verify":
      return "auth";
    default:
      return "global";
  }
}

/**
 * Exact 14-item classic horizontal navigation per Phase 3 wireframe & design system.
 */
export const CLASSIC_PRIMARY_NAV: ReadonlyArray<{
  id: PublicNavKey;
  href: string;
  label: string;
}> = [
  { id: "home", href: "/", label: "Home" },
  { id: "browse", href: "/browse", label: "Browse" },
  { id: "search", href: "/search", label: "Search" },
  { id: "messages", href: "/messages", label: "Messages" },
  { id: "blog", href: "/blog", label: "Blog" },
  { id: "bulletins", href: "/bulletins", label: "Bulletins" },
  { id: "forum", href: "/forum", label: "Forum" },
  { id: "groups", href: "/groups", label: "Groups" },
  { id: "layouts", href: "/layouts", label: "Layouts" },
  { id: "leaderboards", href: "/leaderboards", label: "Leaderboards" },
  { id: "invite", href: "/invite", label: "Invite" },
  { id: "supporters", href: "/supporters", label: "Supporters" },
  { id: "favorites", href: "/favorites", label: "Favorites" },
  { id: "about", href: "/about", label: "About" },
];

interface PublicShellProps {
  activeNav: PublicNavKey;
  sessionOverride?: AuthSessionResponse | null;
  onSessionChange?: (session: AuthSessionResponse | null) => void;
  profileAreaStyle?: React.CSSProperties;
  children: React.ReactNode;
}

export function PublicShell({
  activeNav,
  sessionOverride,
  onSessionChange,
  profileAreaStyle,
  children,
}: PublicShellProps) {
  const router = useRouter();
  const title = getDisplayTitle();
  const slogan = getBrandSlogan();
  const department = mapNavToDepartment(activeNav);
  const { effectivePreferences } = useTheme();
  const [internalSession, setInternalSession] = useState<AuthSessionResponse | null>(
    sessionOverride ?? null,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState<number>(0);

  const session = sessionOverride !== undefined ? sessionOverride : internalSession;

  useEffect(() => {
    if (!session?.authenticated) {
      setUnreadMessages(0);
      return;
    }
    let active = true;
    void phase8Api.getUnreadCounts().then((res) => {
      if (active && res.ok) {
        setUnreadMessages(res.data.totalUnread ?? 0);
      }
    });
    return () => {
      active = false;
    };
  }, [session?.authenticated]);

  useEffect(() => {
    if (sessionOverride !== undefined) return;
    let active = true;
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (!active) return;
      if (res.ok) {
        setInternalSession(res.data);
        onSessionChange?.(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [sessionOverride, onSessionChange]);

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = quickSearch.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  }

  async function handleSignOut() {
    setSigningOut(true);
    await authApiRequest("/logout", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
    });
    clearClientAppearanceCookie();
    setInternalSession(null);
    onSessionChange?.(null);
    setSigningOut(false);
    window.location.reload();
  }

  return (
    <div className="ps-public-shell" data-department={department}>
      <ThemeBackdropStage department={department} />

      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="retro-topbar-account">
        <div className="retro-topbar-account-inner">
          {session?.authenticated && session.account ? (
            <>
              <span>
                Signed in as{" "}
                <Link href={`/u/${encodeURIComponent(session.account.username)}`}>
                  {session.account.displayName} (@{session.account.username})
                </Link>
              </span>
              <div className="retro-topbar-links">
                <Link href="/feed">Feed</Link>
                <Link href="/progression">Progression</Link>
                <Link href="/achievements">Achievements</Link>
                <Link href="/notifications">Notifications</Link>
                <Link href={`/u/${encodeURIComponent(session.account.username)}`}>My Profile</Link>
                <Link href="/profile/edit">Edit Profile</Link>
                <Link href="/friends">Friends</Link>
                <Link href="/favorites">Favorites</Link>
                <Link href="/settings/appearance">Appearance</Link>
                <Link href="/account/billing">Billing</Link>
                <Link href="/account/security">Security</Link>
                {session.isStaff && <Link href="/admin">Admin</Link>}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="retro-topbar-signout"
                >
                  {signingOut ? "Signing out..." : "Sign Out"}
                </button>
              </div>
            </>
          ) : (
            <>
              <span>Welcome to {title} — Classic Social Community</span>
              <div className="retro-topbar-links">
                <Link href="/settings/appearance">Appearance</Link>
                <Link href="/login">Sign In</Link>
                <Link href="/register">Register</Link>
                <Link href="/about">Safety &amp; About</Link>
              </div>
            </>
          )}
        </div>
      </div>

      <header className="retro-header">
        <ThemeHeaderArtwork />
        <div className="retro-header-inner">
          <div>
            <h1 className="retro-brand-title">
              <Link href="/">
                <span className="ps-brand-desktop">
                  <BrandMark
                    themeKey={effectivePreferences.themeKey}
                    role="headerDesktop"
                    viewport="desktop"
                  />
                </span>
                <span className="ps-brand-compact">
                  <BrandMark
                    themeKey={effectivePreferences.themeKey}
                    role="headerCompact"
                    viewport="compact"
                  />
                </span>
              </Link>
            </h1>
            <p className="retro-brand-slogan">{slogan}</p>
          </div>

          <div className="retro-header-controls">
            <form
              className="retro-topbar-search"
              role="search"
              aria-label="Search members"
              onSubmit={handleQuickSearch}
            >
              <label htmlFor="topbar-member-search" className="skip-link">
                Search members
              </label>
              <input
                id="topbar-member-search"
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search members..."
                maxLength={64}
              />
              <button type="submit" className="retro-btn retro-btn-compact">
                <RetroIcon name="search" size={13} /> Go
              </button>
            </form>

            <button
              type="button"
              className="retro-mobile-menu-btn"
              aria-expanded={menuOpen}
              aria-controls="classic-primary-nav-list"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? "Close Menu" : "Menu"}
            </button>
          </div>
        </div>
      </header>

      <nav className="retro-nav-classic" aria-label="Primary">
        <ul
          id="classic-primary-nav-list"
          className={`retro-nav-classic-list${menuOpen ? " is-open" : ""}`}
        >
          {CLASSIC_PRIMARY_NAV.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="retro-nav-classic-link"
                aria-current={activeNav === item.id ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {item.id === "messages" && unreadMessages > 0
                  ? `${item.label} (${unreadMessages})`
                  : item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {profileAreaStyle ? (
        <div
          className="ps-profile-fullwidth-area"
          data-testid="profile-fullwidth-area"
          style={profileAreaStyle}
        >
          <main id="main-content" className="retro-container">
            <ThemeDepartmentBanner department={mapNavToDepartment(activeNav)} />
            {children}
          </main>
        </div>
      ) : (
        <main id="main-content" className="retro-container">
          <ThemeDepartmentBanner department={mapNavToDepartment(activeNav)} />
          {children}
        </main>
      )}

      <ThemeSectionDivider />

      <footer className="retro-footer">
        <div>
          <strong>{title}</strong> — Classic Social Community &middot;{" "}
          <Link href="/settings/appearance">Appearance</Link> &middot;{" "}
          <Link href="/about">About &amp; Safety</Link> &middot;{" "}
          <Link href="/browse">Browse Members</Link> &middot;{" "}
          <Link href="/account/security">Account Security</Link>
        </div>
        <div>Moderation-first UGC · Server-managed HttpOnly sessions · Zero ad tracking</div>
        {effectivePreferences.themeKey === "classic" && (
          <div
            className="ps-classic-badge-strip"
            style={{
              display: "flex",
              justifyContent: "center",
              gap: "6px",
              marginTop: "6px",
              flexWrap: "wrap",
            }}
          >
            <span
              className="ps-classic-brand-badge"
              style={{
                display: "inline-flex",
                width: 88,
                height: 31,
                alignItems: "center",
                justifyContent: "center",
                border: "1px solid #8aa0b8",
                fontSize: 10,
                fontWeight: 700,
              }}
            >
              <BrandMark themeKey="classic" role="badge88x31" />
            </span>
            <img
              src="/theme-assets/classic/classic-badge-csscustom-88x31.webp"
              alt="CSS Custom 88x31 badge"
              width={88}
              height={31}
              style={{ imageRendering: "pixelated" }}
            />
            <img
              src="/theme-assets/classic/classic-badge-retroweb-88x31.webp"
              alt="Retro Web 88x31 badge"
              width={88}
              height={31}
              style={{ imageRendering: "pixelated" }}
            />
            <img
              src="/theme-assets/classic/classic-badge-guestbook-88x31.webp"
              alt="Guestbook 88x31 badge"
              width={88}
              height={31}
              style={{ imageRendering: "pixelated" }}
            />
          </div>
        )}
      </footer>
    </div>
  );
}
