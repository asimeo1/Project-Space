"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  fetchLeaderboardBoard,
  fetchLeaderboardsList,
  progressionArtworkSrc,
  type LeaderboardDetailResponse,
  type LeaderboardEntryView,
  type LeaderboardSummaryItem,
} from "@/lib/phase9-api";

const MEDAL_STYLES: Record<
  "gold" | "silver" | "bronze",
  { border: string; bg: string; label: string; fg: string }
> = {
  gold: { border: "#d4a017", bg: "#fff9e6", label: "#1 GOLD", fg: "#8f6400" },
  silver: { border: "#8b96a8", bg: "#f4f6fa", label: "#2 SILVER", fg: "#475366" },
  bronze: { border: "#b06d38", bg: "#fdf4ec", label: "#3 BRONZE", fg: "#7c4519" },
};

export default function LeaderboardsPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [boards, setBoards] = useState<LeaderboardSummaryItem[]>([]);
  const [activeBoardKey, setActiveBoardKey] = useState<string>("general_overall");
  const [detail, setDetail] = useState<LeaderboardDetailResponse | null>(null);
  const [snapshotId, setSnapshotId] = useState<string>("");
  const [q, setQ] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
    void fetchLeaderboardsList().then((res) => {
      if (res.ok && res.data.items.length > 0) {
        setBoards(res.data.items);
      }
    });
  }, []);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchLeaderboardBoard(activeBoardKey, {
      q: q.trim() || undefined,
      page,
      limit: 25,
      snapshotId: snapshotId || undefined,
    });
    if (res.ok) {
      setDetail(res.data);
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }, [activeBoardKey, q, page, snapshotId]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  function selectBoard(boardKey: string) {
    setActiveBoardKey(boardKey);
    setSnapshotId("");
    setPage(1);
  }

  function renderPodiumCard(entry: LeaderboardEntryView) {
    const medal =
      entry.medal ??
      (entry.rankPosition === 1 ? "gold" : entry.rankPosition === 2 ? "silver" : "bronze");
    const style = MEDAL_STYLES[medal];
    const artSrc = progressionArtworkSrc(entry.rankArtworkUrl);
    return (
      <div
        key={entry.userId}
        data-testid={`leaderboard-podium-${medal}`}
        style={{
          border: `2px solid ${style.border}`,
          background: style.bg,
          padding: "10px",
          display: "flex",
          gap: "10px",
          alignItems: "center",
        }}
      >
        {artSrc && (
          <img
            src={artSrc}
            alt={`${entry.rankName} emblem`}
            width={48}
            height={48}
            style={{
              imageRendering: "pixelated",
              border: "1px solid #9aa9bf",
              background: "#ffffff",
            }}
          />
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: "11px", fontWeight: 700, color: style.fg }}>{style.label}</div>
          <div style={{ fontSize: "13px", fontWeight: 700 }}>
            <Link href={`/u/${encodeURIComponent(entry.username)}`}>{entry.displayName}</Link>
          </div>
          <div style={{ fontSize: "11px", color: "#4e5c72" }}>
            @{entry.username} &middot; Level {entry.currentLevel} ({entry.rankName})
          </div>
          <div style={{ fontSize: "12px", fontWeight: 700, marginTop: "3px" }}>
            {entry.scoreXp.toLocaleString()} XP &middot; {entry.achievementsEarnedCount} medals
          </div>
        </div>
      </div>
    );
  }

  return (
    <PublicShell activeNav="leaderboards" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" aria-labelledby="heading-leaderboards">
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
          <h1 id="heading-leaderboards" style={{ margin: 0, fontSize: "13px" }}>
            Community Leaderboards (Opt-In Only)
          </h1>
          <div style={{ display: "flex", gap: "8px" }}>
            <Link href="/progression" className="retro-btn" style={{ textDecoration: "none" }}>
              Opt-In Settings &amp; My XP
            </Link>
            <Link href="/achievements" className="retro-btn" style={{ textDecoration: "none" }}>
              Achievements
            </Link>
            <Link
              href="/leaderboards/supporters"
              className="retro-btn"
              style={{ textDecoration: "none" }}
            >
              Pro Supporters (Coming Soon)
            </Link>
          </div>
        </div>

        <div className="retro-panel-body">
          {/* Board tabs */}
          <div
            role="tablist"
            aria-label="Leaderboard boards"
            style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "10px" }}
          >
            {boards.map((b) => (
              <button
                key={b.boardKey}
                type="button"
                role="tab"
                aria-selected={activeBoardKey === b.boardKey}
                data-testid={`leaderboard-tab-${b.boardKey}`}
                className={`retro-btn ${activeBoardKey === b.boardKey ? "retro-btn-primary" : ""}`}
                onClick={() => selectBoard(b.boardKey)}
              >
                {b.name}
              </button>
            ))}
          </div>

          <div className="retro-alert retro-alert-info" style={{ fontSize: "11.5px" }}>
            Leaderboards include only verified adult members in good standing who explicitly opt in
            with public progression visibility. Blocked users are automatically filtered out. Paid
            supporter tiers never boost leaderboard rankings.
          </div>

          {/* Search & Historical Snapshot Controls */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              alignItems: "center",
              marginBottom: "12px",
              padding: "8px",
              background: "#f4f7fc",
              border: "1px solid #c8d5e8",
            }}
          >
            <input
              type="search"
              aria-label="Search ranked members"
              className="retro-input"
              style={{ flex: "1 1 220px" }}
              placeholder="Search username or display name..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />

            {detail && detail.snapshots.length > 0 && (
              <select
                aria-label="Select snapshot period"
                className="retro-input"
                style={{ width: "auto" }}
                value={snapshotId}
                onChange={(e) => {
                  setSnapshotId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Latest Snapshot</option>
                {detail.snapshots.map((snap) => (
                  <option key={snap.id} value={snap.id}>
                    {snap.periodKey} ({snap.totalEntries} ranked)
                    {snap.isCurrent ? " - Current" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          {error && <div className="retro-alert retro-alert-error">{error}</div>}

          {loading ? (
            <p style={{ margin: 0 }}>Loading leaderboard snapshot...</p>
          ) : detail ? (
            <>
              <div style={{ marginBottom: "10px", fontSize: "12px" }}>
                <strong>{detail.leaderboard.name}:</strong> {detail.leaderboard.description}
                {detail.snapshot && (
                  <span className="retro-help" style={{ marginLeft: "8px" }}>
                    (Period: {detail.snapshot.periodKey}, generated{" "}
                    {new Date(detail.snapshot.generatedAt).toLocaleString()})
                  </span>
                )}
              </div>

              {detail.viewerEntry && (
                <div className="retro-alert retro-alert-success" style={{ fontSize: "12px" }}>
                  Your standing on this board:{" "}
                  <strong>Rank #{detail.viewerEntry.rankPosition}</strong> with{" "}
                  <strong>{detail.viewerEntry.scoreXp.toLocaleString()} XP</strong> (Level{" "}
                  {detail.viewerEntry.currentLevel} &middot; {detail.viewerEntry.rankName})
                </div>
              )}

              {/* Classic Gold / Silver / Bronze Top 3 Showcase */}
              {detail.topThree.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "10px",
                    marginBottom: "14px",
                  }}
                >
                  {detail.topThree.map((entry) => renderPodiumCard(entry))}
                </div>
              )}

              {detail.entries.length === 0 ? (
                <div className="retro-alert retro-alert-info" data-testid="leaderboard-empty-state">
                  No eligible opted-in members appear in this leaderboard snapshot yet. Visit{" "}
                  <Link href="/progression">My Progression</Link> to opt in.
                </div>
              ) : (
                <>
                  <div style={{ overflowX: "auto" }}>
                    <table
                      data-testid="leaderboard-table"
                      style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
                    >
                      <thead>
                        <tr style={{ background: "#eaf0f9", textAlign: "left" }}>
                          <th
                            style={{ padding: "6px", border: "1px solid #c5d1e3", width: "60px" }}
                          >
                            Rank
                          </th>
                          <th style={{ padding: "6px", border: "1px solid #c5d1e3" }}>Member</th>
                          <th style={{ padding: "6px", border: "1px solid #c5d1e3" }}>
                            Level &amp; Rank
                          </th>
                          <th style={{ padding: "6px", border: "1px solid #c5d1e3" }}>Board XP</th>
                          <th style={{ padding: "6px", border: "1px solid #c5d1e3" }}>
                            Achievements
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.entries.map((row) => (
                          <tr key={row.userId}>
                            <td
                              style={{
                                padding: "6px",
                                border: "1px solid #dce4f0",
                                fontWeight: 700,
                              }}
                            >
                              #{row.rankPosition}
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #dce4f0" }}>
                              <Link href={`/u/${encodeURIComponent(row.username)}`}>
                                <strong>{row.displayName}</strong>
                              </Link>{" "}
                              <span className="retro-help">@{row.username}</span>
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #dce4f0" }}>
                              Level {row.currentLevel} &middot; {row.rankName}
                            </td>
                            <td
                              style={{
                                padding: "6px",
                                border: "1px solid #dce4f0",
                                fontWeight: 700,
                              }}
                            >
                              {row.scoreXp.toLocaleString()} XP
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #dce4f0" }}>
                              {row.achievementsEarnedCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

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
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      &laquo; Previous
                    </button>
                    <span>
                      Page {detail.page} &middot; {detail.total} ranked members
                    </span>
                    <button
                      type="button"
                      className="retro-btn"
                      disabled={detail.page * detail.limit >= detail.total}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next &raquo;
                    </button>
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>
      </section>
    </PublicShell>
  );
}
