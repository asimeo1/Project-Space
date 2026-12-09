import Link from "next/link";
import { brandingConfig, getDisplayTitle } from "@retro-social/branding";

export type RetroNavSection = "home" | "login" | "register" | "verify" | "security";

interface RetroChromeProps {
  activeSection: RetroNavSection;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: RetroNavSection; href: string; label: string }> = [
  { id: "home", href: "/", label: "Home" },
  { id: "login", href: "/login", label: "Sign In" },
  { id: "register", href: "/register", label: "Register" },
  { id: "verify", href: "/verify-email", label: "Verify Email" },
  { id: "security", href: "/account/security", label: "Account Security" },
];

export function RetroChrome({ activeSection, children }: RetroChromeProps) {
  const title = getDisplayTitle();
  const slogan = brandingConfig.slogan || "Classic community web — Phase 1C authentication";

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="retro-header">
        <div className="retro-header-inner">
          <div>
            <h1 className="retro-brand-title">
              <Link href="/">{title}</Link>
            </h1>
            <p className="retro-brand-slogan">{slogan}</p>
          </div>
          <div style={{ fontSize: "11px", color: "#dbe6f8" }}>
            Controlled local development build
          </div>
        </div>
      </header>

      <nav className="retro-nav" aria-label="Primary">
        <ul className="retro-nav-list">
          {NAV_ITEMS.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="retro-nav-link"
                aria-current={activeSection === item.id ? "page" : undefined}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <main id="main-content" className="retro-container">
        {children}
      </main>

      <footer className="retro-footer">
        <span>{title} — Authentication &amp; Account Security</span>
        <span>Server-managed HttpOnly sessions · Zero browser token storage</span>
      </footer>
    </>
  );
}
