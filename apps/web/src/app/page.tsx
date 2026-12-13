"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getDisplayTitle } from "@retro-social/branding";
import { LoginForm } from "../components/LoginForm";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { PublicShell } from "../components/PublicShell";
import { RetroIcon } from "../components/RetroIcon";
import { useTheme } from "../components/themes/ThemeProvider";
import { ThemePanelOrnaments, buildNineSliceStyle } from "../components/themes/ThemeStage";
import { authApiRequest, type AuthSessionResponse } from "../lib/auth-api";
import { publicApiRequest, type LandingShowcasesResponse } from "../lib/public-api";

const SUPPORTER_SLOT_LABELS = [
  {
    rank: 1,
    metal: "Gold #1",
    slotClass: "retro-supporter-slot-1",
    pillClass: "retro-rank-pill-1",
  },
  {
    rank: 2,
    metal: "Silver #2",
    slotClass: "retro-supporter-slot-2",
    pillClass: "retro-rank-pill-2",
  },
  {
    rank: 3,
    metal: "Bronze #3",
    slotClass: "retro-supporter-slot-3",
    pillClass: "retro-rank-pill-3",
  },
  { rank: 4, metal: "Rank #4", slotClass: "", pillClass: "" },
  { rank: 5, metal: "Rank #5", slotClass: "", pillClass: "" },
] as const;

/**
 * Phase 3 Public Homepage (`REQ-LAND-001`..`REQ-LAND-009`):
 * Exact 6-section vertical order:
 * 1. Header + 14-item Nav (PublicShell)
 * 2. Top Pro Supporters 5-slot showcase (honest Phase 10 slot, View More -> /leaderboards/supporters)
 * 3. Welcome + Member Sign-In / Signed-In Card
 * 4. New Members 3-slot grid (STRICTLY NO View More button!)
 * 5. Platform Info & Safety Pillars
 * 6. Footer (PublicShell)
 */
export default function HomePage() {
  const title = getDisplayTitle();
  const { getSlotAsset } = useTheme();
  const panelFrameStyle = buildNineSliceStyle(getSlotAsset("panel_frame_9slice"));
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [showcases, setShowcases] = useState<LandingShowcasesResponse | null>(null);
  const [loadingShowcases, setLoadingShowcases] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  async function refreshAll() {
    setLoadingSession(true);
    setLoadingShowcases(true);
    const [sessRes, showRes] = await Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      publicApiRequest<LandingShowcasesResponse>("/landing/showcases"),
    ]);
    if (sessRes.ok) setSession(sessRes.data);
    if (showRes.ok) setShowcases(showRes.data);
    setLoadingSession(false);
    setLoadingShowcases(false);
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  async function handleSignOut() {
    setLoggingOut(true);
    await authApiRequest("/logout", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
    });
    setLoggingOut(false);
    await refreshAll();
  }

  const newMembers = showcases?.newMembers.items ?? [];

  return (
    <PublicShell activeNav="home" sessionOverride={session} onSessionChange={setSession}>
      {/* SECTION 2: Top Pro Supporters (5 slots, Gold/Silver/Bronze 1..3, View More -> /leaderboards/supporters) */}
      <section
        className="retro-panel"
        aria-labelledby="heading-top-supporters"
        data-section="top-pro-supporters"
        style={panelFrameStyle}
      >
        <ThemePanelOrnaments />
        <div className="retro-panel-header retro-panel-header-flex">
          <h2 id="heading-top-supporters" style={{ margin: 0, fontSize: "12.5px" }}>
            <RetroIcon name="crown" size={15} /> Top Project Space Supporters
          </h2>
          <Link href="/leaderboards/supporters" style={{ fontSize: "11.5px", fontWeight: 700 }}>
            View More &raquo;
          </Link>
        </div>
        <div className="retro-panel-body">
          <div className="retro-supporters-grid">
            {SUPPORTER_SLOT_LABELS.map((slot) => {
              const member = showcases?.topProSupporters.items.find((i) => i.rank === slot.rank);
              return (
                <div
                  key={slot.rank}
                  className={`retro-supporter-slot ${slot.slotClass}`.trim()}
                  data-supporter-rank={slot.rank}
                >
                  <div className={`retro-rank-pill ${slot.pillClass}`.trim()}>{slot.metal}</div>
                  {member ? (
                    <div>
                      <div
                        style={{ display: "flex", justifyContent: "center", marginBottom: "5px" }}
                      >
                        <ProfileAvatar mediaId={null} displayName={member.displayName} size={58} />
                      </div>
                      {member.isAnonymous || !member.username ? (
                        <span style={{ fontWeight: 700, fontSize: "11.5px" }}>
                          {member.displayName}
                        </span>
                      ) : (
                        <Link
                          href={`/u/${encodeURIComponent(member.username)}`}
                          style={{ fontWeight: 700, fontSize: "11.5px" }}
                        >
                          {member.displayName}
                        </Link>
                      )}
                      {member.highestMilestoneName && (
                        <div style={{ fontSize: "10.5px", color: "var(--color-text-muted)" }}>
                          {member.highestMilestoneName}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "8px 4px",
                        fontSize: "11px",
                        color: "var(--color-text-muted)",
                      }}
                    >
                      <div style={{ fontWeight: 700, marginBottom: "3px" }}>Open Slot</div>
                      <div>Verified opt-in supporters appear here</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="retro-help" style={{ marginTop: "8px" }}>
            {showcases?.topProSupporters.statusLabel ??
              "Only verified adult supporters who opt in appear here. Zero fake supporters are displayed."}{" "}
            <Link href="/pro">Lifetime Pro</Link> &middot;{" "}
            <Link href="/support">Support Project Space</Link>
          </p>
        </div>
      </section>

      {/* SECTION 3: Welcome + Member Sign-In / Signed-In Card */}
      <section
        className="retro-two-col"
        aria-label="Welcome and Member Sign In"
        data-section="welcome-and-auth"
      >
        <aside>
          <div className="retro-panel" style={panelFrameStyle}>
            <div className="retro-panel-header">
              <RetroIcon name="lock" size={14} />{" "}
              {session?.authenticated ? "Signed-In Member" : "Member Sign In"}
            </div>
            <div className="retro-panel-body">
              {loadingSession ? (
                <p style={{ margin: 0 }} role="status" aria-live="polite">
                  Checking session status...
                </p>
              ) : session?.authenticated && session.account ? (
                <div>
                  <p style={{ margin: "0 0 6px" }}>
                    Signed in as <strong>{session.account.displayName}</strong> (
                    <code>@{session.account.username}</code>)
                  </p>
                  <p
                    style={{
                      margin: "0 0 10px",
                      fontSize: "11px",
                      color: "var(--color-text-muted)",
                    }}
                  >
                    Status: <span className="retro-badge">{session.account.accountStatus}</span>
                  </p>
                  <div className="retro-actions">
                    <Link
                      href={`/u/${encodeURIComponent(session.account.username)}`}
                      className="retro-btn retro-btn-primary"
                    >
                      My Profile
                    </Link>
                    <Link href="/profile/edit" className="retro-btn">
                      Edit Profile
                    </Link>
                    <Link href="/friends" className="retro-btn">
                      Friends
                    </Link>
                    <Link href="/account/security" className="retro-btn">
                      Security
                    </Link>
                    <button
                      type="button"
                      className="retro-btn"
                      onClick={() => void handleSignOut()}
                      disabled={loggingOut}
                    >
                      {loggingOut ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <LoginForm compact onSuccess={(nextSession) => setSession(nextSession)} />
                  <hr style={{ border: 0, borderTop: "1px solid #d4d4d4", margin: "10px 0 8px" }} />
                  <p style={{ margin: 0, fontSize: "11px" }}>
                    New here?{" "}
                    <Link href="/register">
                      {session?.publicRegistrationEnabled
                        ? "Create an account"
                        : "Check registration status"}
                    </Link>{" "}
                    &middot; <Link href="/forgot-password">Forgot password?</Link>
                  </p>
                </>
              )}
            </div>
          </div>
        </aside>

        <div>
          <div className="retro-panel" style={panelFrameStyle}>
            <div className="retro-panel-header retro-panel-header-warm">
              <RetroIcon name="sparkle" size={14} /> Welcome to {title}
            </div>
            <div className="retro-panel-body">
              <h2 style={{ margin: "0 0 8px", fontSize: "15px" }}>
                Your Classic Social Profile &amp; Community — Built Safely for the Modern Web
              </h2>
              <p style={{ margin: "0 0 10px" }}>
                Rediscover early-2000s personal profiles, Top Friends, curated interests, and
                chronological member discovery without algorithmic feeds or surveillance ads.
              </p>
              <div className="retro-actions" style={{ marginBottom: "10px" }}>
                <Link href="/browse" className="retro-btn retro-btn-primary">
                  <RetroIcon name="browse" size={14} /> Browse Members
                </Link>
                <Link href="/search" className="retro-btn">
                  <RetroIcon name="search" size={14} /> Search Directory
                </Link>
                <Link href="/about" className="retro-btn">
                  <RetroIcon name="shield" size={14} /> Read Safety Charter
                </Link>
              </div>
              <p className="retro-help" style={{ margin: 0 }}>
                Customize your profile, connect with Friends and Top Friends, share blogs and
                bulletins, and explore community forums with built-in privacy and safety tools. This
                community is 16+; date of birth at sign-up is self-declared and does not verify
                adult status.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: Authenticated Member Community Hub (ONLY shown when signed in; unauthenticated homepage untouched!) */}
      {session?.authenticated && (
        <section
          className="retro-panel"
          aria-labelledby="heading-member-hub"
          data-section="authenticated-social-hub"
        >
          <div className="retro-panel-header retro-panel-header-flex">
            <h2 id="heading-member-hub" style={{ margin: 0, fontSize: "12.5px" }}>
              <RetroIcon name="sparkle" size={14} /> Your Social Hub (Feed, Blogs &amp; Bulletins)
            </h2>
            <Link
              href="/notifications"
              style={{ fontSize: "11.5px", fontWeight: 700, color: "#ffffff" }}
            >
              Notifications &raquo;
            </Link>
          </div>
          <div className="retro-panel-body">
            <div className="retro-actions">
              <Link href="/feed" className="retro-btn retro-btn-primary">
                Open Social Feed
              </Link>
              <Link href="/blog" className="retro-btn">
                Browse Blogs (41 Categories)
              </Link>
              <Link href="/blog/new" className="retro-btn">
                Write a Blog Entry
              </Link>
              <Link href="/bulletins" className="retro-btn">
                Bulletin Board
              </Link>
              <Link href="/bulletins/new" className="retro-btn">
                Post a Bulletin
              </Link>
              <Link href="/profile/studio" className="retro-btn">
                Profile Studio
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 4: New Members (3 slots, STRICTLY NO View More button per REQ-LAND-008) */}
      <section
        className="retro-panel"
        aria-labelledby="heading-new-members"
        data-section="new-members"
      >
        <div className="retro-panel-header">
          <h2 id="heading-new-members" style={{ margin: 0, fontSize: "12.5px" }}>
            <RetroIcon name="user" size={15} /> New Members
          </h2>
        </div>
        <div className="retro-panel-body">
          {loadingShowcases ? (
            <p style={{ margin: 0 }} role="status" aria-live="polite">
              Loading eligible new member profiles...
            </p>
          ) : newMembers.length === 0 ? (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
              No recently completed public profiles meet the New Members showcase criteria yet.
              Eligible members must have a verified email, approved avatar, About Me bio, at least
              one interest section, public showcase opt-in, and verified adult age assurance.
            </div>
          ) : (
            <div className="retro-new-members-grid">
              {newMembers.slice(0, 3).map((member) => (
                <article key={member.userId} className="retro-member-card">
                  <ProfileAvatar
                    mediaId={member.avatarMediaId}
                    displayName={member.displayName}
                    size={64}
                  />
                  <div style={{ minWidth: 0 }}>
                    <Link
                      href={`/u/${encodeURIComponent(member.username)}`}
                      style={{ fontWeight: 700, fontSize: "12.5px" }}
                    >
                      {member.displayName}
                    </Link>
                    <div style={{ fontSize: "11px", color: "var(--color-text-muted)" }}>
                      @{member.username}
                    </div>
                    {member.headline && (
                      <p style={{ margin: "4px 0 0", fontSize: "11.5px" }}>{member.headline}</p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SECTION 5: Platform Info & Safety Pillars */}
      <section
        className="retro-panel"
        aria-labelledby="heading-platform-pillars"
        data-section="platform-info"
      >
        <div className="retro-panel-header">
          <h2 id="heading-platform-pillars" style={{ margin: 0, fontSize: "12.5px" }}>
            <RetroIcon name="shield" size={15} /> How {title} Works
          </h2>
        </div>
        <div className="retro-panel-body">
          <div className="retro-pillars-grid">
            <div className="retro-pillar-box">
              <h3
                style={{
                  margin: "0 0 6px",
                  fontSize: "12.5px",
                  color: "var(--ps-text-primary)",
                }}
              >
                <RetroIcon name="palette" size={14} /> Classic Personal Profiles
              </h3>
              <p style={{ margin: 0, fontSize: "11.5px" }}>
                Build your personal profile with About Me, Who I&apos;d Like to Meet, Interests,
                Music, Movies, Gaming, Top Friends, and custom HTML/CSS layouts in Profile Studio.
              </p>
            </div>
            <div className="retro-pillar-box">
              <h3
                style={{
                  margin: "0 0 6px",
                  fontSize: "12.5px",
                  color: "var(--ps-text-primary)",
                }}
              >
                <RetroIcon name="shield" size={14} /> Safety &amp; Moderation First
              </h3>
              <p style={{ margin: 0, fontSize: "11.5px" }}>
                Every profile update and uploaded avatar is checked by our safety filters before
                becoming publicly visible. Blocking immediately severs all social connections.
              </p>
            </div>
            <div className="retro-pillar-box">
              <h3
                style={{
                  margin: "0 0 6px",
                  fontSize: "12.5px",
                  color: "var(--ps-text-primary)",
                }}
              >
                <RetroIcon name="lock" size={14} /> Privacy &amp; Minor Protection
              </h3>
              <p style={{ margin: 0, fontSize: "11.5px" }}>
                Granular profile visibility, browse/search opt-out, and fail-closed age assurance
                safeguards protect minors and respect your boundaries at every endpoint.
              </p>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
