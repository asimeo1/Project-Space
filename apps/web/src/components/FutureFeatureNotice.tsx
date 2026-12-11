import Link from "next/link";
import { PublicShell, type PublicNavKey } from "./PublicShell";
import { RetroIcon, type RetroIconName } from "./RetroIcon";

interface FutureFeatureNoticeProps {
  activeNav: PublicNavKey;
  title: string;
  plannedPhase: string;
  icon: RetroIconName;
  summary: string;
  availableNowLinks?: Array<{ href: string; label: string }>;
}

/**
 * Honest roadmap destination page for future phases (Phases 4–10).
 * Never renders fake messages, fabricated supporters, or non-functional interactive forms.
 */
export function FutureFeatureNotice({
  activeNav,
  title,
  plannedPhase,
  icon,
  summary,
  availableNowLinks = [
    { href: "/browse", label: "Browse Members" },
    { href: "/search", label: "Search Members" },
    { href: "/friends", label: "Manage Friends" },
    { href: "/profile/edit", label: "Edit Profile" },
  ],
}: FutureFeatureNoticeProps) {
  return (
    <PublicShell activeNav={activeNav}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <span>
            <RetroIcon name={icon} size={15} /> {title}
          </span>
          <span className="retro-badge">Coming Soon · {plannedPhase}</span>
        </div>
        <div className="retro-panel-body">
          <h2 style={{ margin: "0 0 8px", fontSize: "15px" }}>{title} — Coming Soon</h2>
          <p style={{ margin: "0 0 12px" }}>{summary}</p>
          <div className="retro-alert retro-alert-info">
            <strong>Not Open Yet:</strong> This feature is not available yet. No placeholder content
            or simulated activity is shown here.
          </div>
          <p style={{ margin: "0 0 6px", fontWeight: 700, fontSize: "12px" }}>
            Available right now:
          </p>
          <div className="retro-actions">
            {availableNowLinks.map((item) => (
              <Link key={item.href} href={item.href} className="retro-btn">
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
