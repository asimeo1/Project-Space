"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  fetchAchievementsDirectory,
  fetchMyProgression,
  fetchMyXpLedger,
  progressionArtworkSrc,
  saveMyFeaturedAchievements,
  updateMyProgressionPrivacy,
  type AchievementItemView,
  type MyProgressionDashboardResponse,
  type XpLedgerItemView,
} from "@/lib/phase9-api";

const RARITY_COLOR: Record<string, string> = {
  common: "#5b6574",
  uncommon: "#256d3d",
  rare: "#1e56a0",
  epic: "#6b3299",
  legendary: "#a65a00",
  secret: "#2d3442",
};

export default function ProgressionDashboardPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [dashboard, setDashboard] = useState<MyProgressionDashboardResponse | null>(null);
  const [ledger, setLedger] = useState<XpLedgerItemView[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerOffset, setLedgerOffset] = useState(0);
  const [earnedAchievements, setEarnedAchievements] = useState<AchievementItemView[]>([]);
  const [selectedFeaturedIds, setSelectedFeaturedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [savingFeatured, setSavingFeatured] = useState(false);

  const [progVisibility, setProgVisibility] = useState<
    "public" | "members_only" | "friends_only" | "private"
  >("public");
  const [leaderboardOptIn, setLeaderboardOptIn] = useState(false);
  const [showAchievementsOnProfile, setShowAchievementsOnProfile] = useState(true);

  const loadAll = useCallback(async (offset = 0) => {
    setLoading(true);
    setError(null);
    const sessRes = await authApiRequest<AuthSessionResponse>("/session");
    if (!sessRes.ok) {
      setError("Could not load session.");
      setLoading(false);
      return;
    }
    setSession(sessRes.data);
    if (!sessRes.data.authenticated) {
      setLoading(false);
      return;
    }

    const [dashRes, ledgerRes, earnedRes] = await Promise.all([
      fetchMyProgression(),
      fetchMyXpLedger(25, offset),
      fetchAchievementsDirectory({ tab: "mine", limit: 100 }),
    ]);

    if (!dashRes.ok) {
      setError(dashRes.error.message);
      setLoading(false);
      return;
    }

    setDashboard(dashRes.data);
    setProgVisibility(dashRes.data.privacy.progressionVisibility);
    setLeaderboardOptIn(dashRes.data.privacy.leaderboardOptIn);
    setShowAchievementsOnProfile(dashRes.data.privacy.showAchievementsOnProfile);
    setSelectedFeaturedIds(dashRes.data.featuredAchievements.map((f) => f.id));

    if (ledgerRes.ok) {
      setLedger(ledgerRes.data.items);
      setLedgerTotal(ledgerRes.data.total);
      setLedgerOffset(offset);
    }
    if (earnedRes.ok) {
      setEarnedAchievements(earnedRes.data.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll(0);
  }, [loadAll]);

  async function handleSavePrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    setSavingPrivacy(true);
    setNotice(null);
    const res = await updateMyProgressionPrivacy(
      {
        progressionVisibility: progVisibility,
        leaderboardOptIn,
        showAchievementsOnProfile,
      },
      session.csrfToken,
    );
    setSavingPrivacy(false);
    if (res.ok) {
      setNotice({ kind: "ok", text: "Progression privacy & leaderboard preferences saved." });
      void loadAll(ledgerOffset);
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  }

  function toggleFeatured(achievementId: string) {
    const maxSlots = dashboard?.rank?.featuredBadgeSlots ?? 3;
    setSelectedFeaturedIds((prev) => {
      if (prev.includes(achievementId)) {
        return prev.filter((id) => id !== achievementId);
      }
      if (prev.length >= maxSlots) {
        return prev;
      }
      return [...prev, achievementId];
    });
  }

  async function handleSaveFeatured() {
    if (!session?.csrfToken) return;
    setSavingFeatured(true);
    setNotice(null);
    const res = await saveMyFeaturedAchievements(selectedFeaturedIds, session.csrfToken);
    setSavingFeatured(false);
    if (res.ok) {
      setNotice({ kind: "ok", text: "Featured profile badges updated." });
      void loadAll(ledgerOffset);
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  }

  const maxSlots = dashboard?.rank?.featuredBadgeSlots ?? 3;

  return (
    <PublicShell activeNav="progression" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" aria-labelledby="heading-progression">
        <div
          className="retro-panel-header"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <h1 id="heading-progression" style={{ margin: 0, fontSize: "13px" }}>
            Trust, XP, Level &amp; Progression Dashboard
          </h1>
          <div style={{ display: "flex", gap: "8px" }}>
            <Link href="/achievements" className="retro-btn" style={{ textDecoration: "none" }}>
              Achievements Catalogue
            </Link>
            <Link href="/leaderboards" className="retro-btn" style={{ textDecoration: "none" }}>
              Leaderboards
            </Link>
          </div>
        </div>

        <div className="retro-panel-body">
          {loading ? (
            <p style={{ margin: 0 }}>Loading your progression ledger...</p>
          ) : !session?.authenticated ? (
            <div className="retro-alert retro-alert-info">
              Please <Link href="/login">sign in</Link> to inspect your XP ledger, rank, unlocked
              achievements, and feature eligibility checklists.
            </div>
          ) : error ? (
            <div className="retro-alert retro-alert-error">{error}</div>
          ) : dashboard ? (
            <>
              {notice && (
                <div
                  className={`retro-alert ${
                    notice.kind === "ok" ? "retro-alert-success" : "retro-alert-error"
                  }`}
                >
                  {notice.text}
                </div>
              )}

              {dashboard.fraudRestricted && (
                <div
                  className="retro-alert retro-alert-warning"
                  data-testid="progression-fraud-banner"
                >
                  <strong>Progression Hold Active:</strong> Some automated progression rewards or
                  feature unlocks are temporarily paused pending moderation review.
                </div>
              )}

              {/* Rank, Level & XP Overview */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  gap: "12px",
                  marginBottom: "14px",
                }}
              >
                <div
                  style={{
                    border: "1px solid var(--ps-panel-border)",
                    background: "var(--ps-panel-muted)",
                    color: "var(--ps-text-primary)",
                    padding: "12px",
                    display: "flex",
                    gap: "12px",
                    alignItems: "center",
                  }}
                >
                  {dashboard.rank?.artworkUrl && (
                    <img
                      src={progressionArtworkSrc(dashboard.rank.artworkUrl) ?? ""}
                      alt={`${dashboard.rank.name} emblem`}
                      width={64}
                      height={64}
                      style={{
                        imageRendering: "pixelated",
                        border: "1px solid var(--ps-panel-border)",
                        background: "var(--ps-panel-bg)",
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "var(--ps-text-primary)",
                      }}
                      data-testid="progression-rank-name"
                    >
                      Level {dashboard.currentLevel} &middot; {dashboard.rank?.name ?? "Newcomer"}
                    </div>
                    <div
                      style={{ fontSize: "12px", marginTop: "3px" }}
                      data-testid="progression-xp-summary"
                    >
                      <strong>{dashboard.totalXp.toLocaleString()} XP</strong> confirmed
                      {dashboard.pendingXp > 0 && (
                        <span>
                          {" "}
                          (+<strong>{dashboard.pendingXp.toLocaleString()} XP</strong> in 48h hold)
                        </span>
                      )}
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={dashboard.progressPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Progress to next level"
                      style={{
                        marginTop: "6px",
                        height: "12px",
                        border: "1px solid var(--ps-panel-border)",
                        background: "var(--ps-panel-bg)",
                      }}
                    >
                      <div
                        style={{
                          height: "100%",
                          width: `${Math.min(100, Math.max(0, dashboard.progressPercent))}%`,
                          background: "var(--ps-accent)",
                        }}
                      />
                    </div>
                    <div
                      style={{ fontSize: "11px", color: "var(--ps-text-muted)", marginTop: "4px" }}
                    >
                      {dashboard.remainingXp.toLocaleString()} XP to Level{" "}
                      {dashboard.currentLevel + 1} ({dashboard.progressPercent}%)
                      {dashboard.nextRank && (
                        <>
                          {" "}
                          &middot; Next Rank: <strong>{dashboard.nextRank.name}</strong> at Level{" "}
                          {dashboard.nextRank.minLevel}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    border: "1px solid var(--ps-panel-border)",
                    background: "var(--ps-panel-bg)",
                    color: "var(--ps-text-primary)",
                    padding: "12px",
                    fontSize: "12px",
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: "6px" }}>
                    Ledger &amp; Fairness Summary
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 10px" }}>
                    <span>Lifetime Earned:</span>
                    <strong>{dashboard.lifetimeEarnedXp.toLocaleString()} XP</strong>
                    <span>Reversed / Voided:</span>
                    <strong>{dashboard.lifetimeReversedXp.toLocaleString()} XP</strong>
                    <span>Achievements Earned:</span>
                    <strong>{dashboard.achievementsEarnedCount}</strong>
                    <span>Featured Badge Slots:</span>
                    <strong>{maxSlots}</strong>
                    <span>Paid XP / Trust Boosts:</span>
                    <strong>None (1x equal curve)</strong>
                  </div>
                  <p className="retro-help" style={{ margin: "8px 0 0" }}>
                    XP is strictly server-awarded from verified public contributions. Private
                    messages and moderation reports never award XP, and Pro Supporter tiers never
                    buy XP, trust, or leaderboard boosts.
                  </p>
                </div>
              </div>

              {/* Feature Unlock Eligibility Checklists */}
              <section
                className="retro-panel"
                aria-labelledby="heading-unlocks"
                style={{ marginBottom: "14px" }}
              >
                <div className="retro-panel-header retro-panel-header-warm">
                  <h2 id="heading-unlocks" style={{ margin: 0, fontSize: "12.5px" }}>
                    Feature Unlock Eligibility Checklists
                  </h2>
                </div>
                <div className="retro-panel-body">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                      gap: "10px",
                    }}
                  >
                    {dashboard.eligibility.map((rule) => (
                      <div
                        key={rule.unlockKey}
                        data-testid={`eligibility-card-${rule.unlockKey}`}
                        style={{
                          border: `1px solid ${rule.eligible ? "#6ca37b" : "#c7b28a"}`,
                          background: rule.eligible ? "#f3fbf5" : "#fffaf0",
                          padding: "10px",
                          fontSize: "12px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "6px",
                            marginBottom: "4px",
                          }}
                        >
                          <strong>{rule.name}</strong>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "1px 6px",
                              border: "1px solid currentColor",
                              color: rule.eligible ? "#1f6a34" : "#8b5200",
                            }}
                          >
                            {rule.eligible ? "ELIGIBLE" : "LOCKED"}
                          </span>
                        </div>
                        <p style={{ margin: "0 0 8px", fontSize: "11.5px", color: "#445063" }}>
                          {rule.description}
                        </p>
                        <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "11.5px" }}>
                          {rule.checks.map((chk) => (
                            <li
                              key={chk.code}
                              style={{
                                marginBottom: "3px",
                                color: chk.passed ? "#1e5c2f" : "#8a2b1d",
                              }}
                            >
                              <strong>{chk.passed ? "[OK]" : "[--]"}</strong> {chk.label}:{" "}
                              {chk.message}
                            </li>
                          ))}
                        </ul>
                        {rule.unlockKey === "community.create" && (
                          <div style={{ marginTop: "8px" }}>
                            <Link
                              href="/groups/new"
                              className="retro-btn"
                              style={{ textDecoration: "none" }}
                            >
                              Open Community Creator &raquo;
                            </Link>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* Featured Achievements Showcase Editor & Privacy Controls */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                  gap: "12px",
                  marginBottom: "14px",
                }}
              >
                <section className="retro-panel" aria-labelledby="heading-featured-editor">
                  <div className="retro-panel-header">
                    <h2 id="heading-featured-editor" style={{ margin: 0, fontSize: "12.5px" }}>
                      Featured Profile Badges ({selectedFeaturedIds.length} / {maxSlots})
                    </h2>
                  </div>
                  <div className="retro-panel-body" style={{ fontSize: "12px" }}>
                    <p className="retro-help" style={{ margin: "0 0 8px" }}>
                      Select up to {maxSlots} earned achievement badges to display in the
                      host-protected progression showcase on your public profile.
                    </p>
                    {earnedAchievements.length === 0 ? (
                      <p style={{ margin: 0 }}>
                        You haven&apos;t unlocked any achievements yet. Visit the{" "}
                        <Link href="/achievements">Achievements Catalogue</Link> to see available
                        milestones.
                      </p>
                    ) : (
                      <>
                        <div
                          style={{
                            maxHeight: "220px",
                            overflowY: "auto",
                            border: "1px solid #c5d1e3",
                            padding: "6px",
                            background: "#fcfdff",
                            marginBottom: "8px",
                          }}
                        >
                          {earnedAchievements.map((ach) => {
                            const checked = selectedFeaturedIds.includes(ach.id);
                            const disableNew = !checked && selectedFeaturedIds.length >= maxSlots;
                            return (
                              <label
                                key={ach.id}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "8px",
                                  padding: "4px",
                                  borderBottom: "1px solid #eef2f8",
                                  cursor: disableNew ? "not-allowed" : "pointer",
                                  opacity: disableNew ? 0.55 : 1,
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={disableNew}
                                  onChange={() => toggleFeatured(ach.id)}
                                />
                                {ach.artworkUrl && (
                                  <img
                                    src={progressionArtworkSrc(ach.artworkUrl) ?? ""}
                                    alt=""
                                    width={24}
                                    height={24}
                                    style={{ imageRendering: "pixelated" }}
                                  />
                                )}
                                <span style={{ flex: 1 }}>
                                  <strong>{ach.name}</strong>{" "}
                                  <span
                                    style={{
                                      fontSize: "10.5px",
                                      textTransform: "uppercase",
                                      color: RARITY_COLOR[ach.rarityTier] ?? "#444",
                                    }}
                                  >
                                    ({ach.rarityTier})
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          className="retro-btn retro-btn-primary"
                          disabled={savingFeatured}
                          onClick={() => void handleSaveFeatured()}
                        >
                          {savingFeatured ? "Saving..." : "Save Featured Badges"}
                        </button>
                      </>
                    )}
                  </div>
                </section>

                <section className="retro-panel" aria-labelledby="heading-prog-privacy">
                  <div className="retro-panel-header">
                    <h2 id="heading-prog-privacy" style={{ margin: 0, fontSize: "12.5px" }}>
                      Progression Privacy &amp; Leaderboard Opt-In
                    </h2>
                  </div>
                  <div className="retro-panel-body" style={{ fontSize: "12px" }}>
                    <form onSubmit={(e) => void handleSavePrivacy(e)}>
                      <div className="retro-form-row">
                        <label className="retro-label" htmlFor="prog-visibility">
                          Who can see my level, rank, and progression panel?
                        </label>
                        <select
                          id="prog-visibility"
                          className="retro-input"
                          value={progVisibility}
                          onChange={(e) =>
                            setProgVisibility(
                              e.target.value as
                                "public" | "members_only" | "friends_only" | "private",
                            )
                          }
                        >
                          <option value="public">Public (everyone)</option>
                          <option value="members_only">Signed-in members only</option>
                          <option value="friends_only">Friends only</option>
                          <option value="private">Private (only me)</option>
                        </select>
                      </div>

                      <div className="retro-form-row">
                        <label style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                          <input
                            type="checkbox"
                            checked={showAchievementsOnProfile}
                            onChange={(e) => setShowAchievementsOnProfile(e.target.checked)}
                          />
                          <span>Show my featured achievements on my public profile</span>
                        </label>
                      </div>

                      <div className="retro-form-row">
                        <label style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                          <input
                            type="checkbox"
                            data-testid="leaderboard-opt-in-checkbox"
                            checked={leaderboardOptIn}
                            disabled={!dashboard.privacy.canOptInLeaderboards}
                            onChange={(e) => setLeaderboardOptIn(e.target.checked)}
                          />
                          <span>
                            <strong>Opt in to public Community Leaderboards</strong>
                            {!dashboard.privacy.canOptInLeaderboards && (
                              <span className="retro-help" style={{ display: "block" }}>
                                Adult age verification is required before appearing on public
                                leaderboards.
                              </span>
                            )}
                          </span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        className="retro-btn retro-btn-primary"
                        data-testid="save-progression-privacy-btn"
                        disabled={savingPrivacy}
                      >
                        {savingPrivacy ? "Saving..." : "Save Progression Preferences"}
                      </button>
                    </form>
                  </div>
                </section>
              </div>

              {/* Append-Only XP Ledger Activity Log */}
              <section className="retro-panel" aria-labelledby="heading-xp-ledger">
                <div className="retro-panel-header">
                  <h2 id="heading-xp-ledger" style={{ margin: 0, fontSize: "12.5px" }}>
                    XP Ledger Activity Log ({ledgerTotal} entries)
                  </h2>
                </div>
                <div className="retro-panel-body" style={{ overflowX: "auto" }}>
                  {ledger.length === 0 ? (
                    <p className="retro-help" style={{ margin: 0 }}>
                      No XP ledger entries recorded yet.
                    </p>
                  ) : (
                    <>
                      <table
                        style={{
                          width: "100%",
                          borderCollapse: "collapse",
                          fontSize: "11.5px",
                        }}
                      >
                        <thead>
                          <tr style={{ background: "#eaf0f9", textAlign: "left" }}>
                            <th style={{ padding: "5px 6px", border: "1px solid #c5d1e3" }}>
                              Date
                            </th>
                            <th style={{ padding: "5px 6px", border: "1px solid #c5d1e3" }}>
                              Event
                            </th>
                            <th style={{ padding: "5px 6px", border: "1px solid #c5d1e3" }}>
                              Type / State
                            </th>
                            <th style={{ padding: "5px 6px", border: "1px solid #c5d1e3" }}>XP</th>
                            <th style={{ padding: "5px 6px", border: "1px solid #c5d1e3" }}>
                              Explanation
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {ledger.map((row) => (
                            <tr key={row.id}>
                              <td
                                style={{
                                  padding: "5px 6px",
                                  border: "1px solid #dce4f0",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {new Date(row.createdAt).toLocaleString()}
                              </td>
                              <td style={{ padding: "5px 6px", border: "1px solid #dce4f0" }}>
                                <code>{row.sourceEventType}</code>
                              </td>
                              <td style={{ padding: "5px 6px", border: "1px solid #dce4f0" }}>
                                {row.entryType} ({row.awardState})
                              </td>
                              <td
                                style={{
                                  padding: "5px 6px",
                                  border: "1px solid #dce4f0",
                                  fontWeight: 700,
                                  color:
                                    row.xpDelta > 0
                                      ? "#1e6633"
                                      : row.xpDelta < 0
                                        ? "#9e2318"
                                        : "#805500",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {row.xpDelta !== 0
                                  ? `${row.xpDelta > 0 ? "+" : ""}${row.xpDelta} XP`
                                  : row.pendingXpDelta !== 0
                                    ? `${row.pendingXpDelta > 0 ? "+" : ""}${row.pendingXpDelta} pending`
                                    : "0 XP"}
                              </td>
                              <td style={{ padding: "5px 6px", border: "1px solid #dce4f0" }}>
                                {row.reasonText}
                                {row.holdReleasesAt && row.awardState === "pending_hold" && (
                                  <div className="retro-help">
                                    Releases after {new Date(row.holdReleasesAt).toLocaleString()}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: "8px",
                          fontSize: "12px",
                        }}
                      >
                        <button
                          type="button"
                          className="retro-btn"
                          disabled={ledgerOffset <= 0}
                          onClick={() => void loadAll(Math.max(0, ledgerOffset - 25))}
                        >
                          &laquo; Newer Entries
                        </button>
                        <span>
                          Showing {ledgerOffset + 1}&ndash;
                          {Math.min(ledgerTotal, ledgerOffset + ledger.length)} of {ledgerTotal}
                        </span>
                        <button
                          type="button"
                          className="retro-btn"
                          disabled={ledgerOffset + ledger.length >= ledgerTotal}
                          onClick={() => void loadAll(ledgerOffset + 25)}
                        >
                          Older Entries &raquo;
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </section>
            </>
          ) : null}
        </div>
      </section>
    </PublicShell>
  );
}
