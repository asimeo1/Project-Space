"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ProfileAvatar } from "../../../components/ProfileAvatar";
import { PublicShell } from "../../../components/PublicShell";
import { RetroIcon } from "../../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  fetchSupporterLeaderboard,
  formatUsdMinor,
  type SupporterLeaderboardResponse,
} from "../../../lib/payments-api";

export default function SupporterLeaderboardPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [board, setBoard] = useState<SupporterLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [sessRes, boardRes] = await Promise.all([
        authApiRequest<AuthSessionResponse>("/session"),
        fetchSupporterLeaderboard(100),
      ]);
      if (sessRes.ok) setSession(sessRes.data);
      if (boardRes.ok) setBoard(boardRes.data);
      setLoading(false);
    }
    void load();
  }, []);

  return (
    <PublicShell activeNav="leaderboards" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 style={{ margin: 0, fontSize: "14px" }}>
            <RetroIcon name="crown" size={16} /> Top Project Space Supporters Leaderboard
          </h1>
          <div style={{ display: "flex", gap: "10px", fontSize: "11.5px", fontWeight: 700 }}>
            <Link href="/support">Support Project Space</Link>
            <Link href="/account/billing">Recognition Privacy</Link>
          </div>
        </div>
        <div className="retro-panel-body">
          <p style={{ marginTop: 0, fontSize: "12px", color: "#3d4f69", lineHeight: 1.5 }}>
            Rankings are derived strictly from verified, settled net supporter contributions (never
            fees, refunds, disputes, complimentary Pro grants, or synthetic test records). Only
            verified adult members (18+) in good standing who explicitly opt in appear publicly.
          </p>

          {loading ? (
            <p style={{ fontSize: "12px" }}>Loading leaderboard...</p>
          ) : (board?.items.length ?? 0) === 0 ? (
            <div
              style={{
                border: "1px dashed #9eb2cc",
                padding: "14px",
                textAlign: "center",
                fontSize: "12px",
                color: "#4c5d78",
              }}
            >
              <p style={{ margin: "0 0 8px", fontWeight: 700 }}>
                No verified opt-in supporters ranked yet.
              </p>
              <p style={{ margin: "0 0 10px" }}>
                Zero fake supporters are displayed. Verified adult supporters can opt in anytime
                from their billing portal.
              </p>
              <Link href="/support" className="retro-button retro-button-primary">
                Support Project Space
              </Link>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table
                data-testid="supporter-leaderboard-table"
                style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
              >
                <thead>
                  <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Rank</th>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Member</th>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>
                      Highest Milestone
                    </th>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>
                      Verified Support
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {board!.items.map((item) => (
                    <tr key={`${item.rank}-${item.userId ?? "anon"}`}>
                      <td
                        style={{ padding: "6px 8px", border: "1px solid #d5dfec", fontWeight: 700 }}
                      >
                        {item.rank === 1
                          ? "Gold #1"
                          : item.rank === 2
                            ? "Silver #2"
                            : item.rank === 3
                              ? "Bronze #3"
                              : `#${item.rank}`}
                      </td>
                      <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <ProfileAvatar mediaId={null} displayName={item.displayName} size={28} />
                          {item.isAnonymous || !item.username ? (
                            <strong>{item.displayName}</strong>
                          ) : (
                            <Link
                              href={`/u/${encodeURIComponent(item.username)}`}
                              style={{ fontWeight: 700 }}
                            >
                              {item.displayName} (@{item.username})
                            </Link>
                          )}
                          {item.hasProBadge && (
                            <span
                              style={{
                                fontSize: "10.5px",
                                fontWeight: 700,
                                padding: "1px 5px",
                                border: "1px solid #1e4b8f",
                                background: "#e7f0fb",
                              }}
                            >
                              PRO
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                        {item.highestMilestoneName ?? "Supporter"}
                      </td>
                      <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                        {item.verifiedLifetimeSupportCents !== null
                          ? formatUsdMinor(item.verifiedLifetimeSupportCents)
                          : "Hidden"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
