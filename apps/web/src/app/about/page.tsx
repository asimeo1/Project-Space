import Link from "next/link";
import { getDisplayTitle } from "@retro-social/branding";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";

export default function AboutPage() {
  const title = getDisplayTitle();

  return (
    <PublicShell activeNav="about">
      <section className="retro-panel">
        <div className="retro-panel-header">
          <RetroIcon name="shield" size={14} /> About {title} — Classic Web, Modern Safety
        </div>
        <div className="retro-panel-body">
          <h2 style={{ margin: "0 0 8px", fontSize: "15px" }}>What We Are Building</h2>
          <p style={{ margin: "0 0 10px" }}>
            {title} brings back the personal, human-scale early-2000s social web — structured
            profiles, Top Friends, curated interests, chronological member directories, and genuine
            creative expression — engineered from day one with modern security, privacy, and Trust
            &amp; Safety.
          </p>

          <h3 style={{ margin: "12px 0 6px", fontSize: "13px", color: "#18315c" }}>
            Safety &amp; Moderation Guarantees
          </h3>
          <ul style={{ margin: "0 0 12px", paddingLeft: "18px" }}>
            <li>
              <strong>Pre-Publication Safety Review:</strong> Profile text edits and uploaded
              avatars/banners pass through automated and human safety checks before appearing
              publicly.
            </li>
            <li>
              <strong>16+ with fail-closed minor protection:</strong> Registration requires a
              self-declared date of birth and server-side 16+ enforcement. Self-declaration is never
              treated as verified age. Public exposure, search indexing, and unsolicited adult
              friend requests stay restricted for minors and unverified accounts; adult-only
              features stay locked without verified assurance.
            </li>
            <li>
              <strong>Atomic Blocking &amp; Confidential Reporting:</strong> Blocking a member
              immediately severs friendships, pending requests, Top Friends, and Favorites in both
              directions. Safety reports protect reporter identity.
            </li>
            <li>
              <strong>Server-Managed Security:</strong> Opaque HttpOnly sessions, strict same-origin
              CSRF enforcement, and zero third-party ad tracking.
            </li>
          </ul>

          <div className="retro-actions">
            <Link href="/browse" className="retro-btn retro-btn-primary">
              Browse Members
            </Link>
            <Link href="/account/security" className="retro-btn">
              Account Security
            </Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
