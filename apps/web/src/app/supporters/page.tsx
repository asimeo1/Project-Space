"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import {
  fetchPaymentCatalog,
  fetchSupporterLeaderboard,
  formatUsdMinor,
  type PaymentCatalogResponse,
  type SupporterLeaderboardResponse,
} from "../../lib/payments-api";

export default function SupportersPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [catalog, setCatalog] = useState<PaymentCatalogResponse | null>(null);
  const [board, setBoard] = useState<SupporterLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [sessRes, catRes, boardRes] = await Promise.all([
        authApiRequest<AuthSessionResponse>("/session"),
        fetchPaymentCatalog(),
        fetchSupporterLeaderboard(15),
      ]);
      if (sessRes.ok) setSession(sessRes.data);
      if (catRes.ok) setCatalog(catRes.data);
      if (boardRes.ok) setBoard(boardRes.data);
      setLoading(false);
    }
    void load();
  }, []);

  return (
    <PublicShell activeNav="supporters" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" style={{ marginBottom: "14px" }}>
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 style={{ margin: 0, fontSize: "14px" }}>
            <RetroIcon name="crown" size={16} /> Project Space Supporter Ecosystem
          </h1>
          <div style={{ display: "flex", gap: "10px", fontSize: "11.5px", fontWeight: 700 }}>
            <Link href="/pro">Lifetime Pro ($5)</Link>
            <Link href="/support">Support Project Space</Link>
            <Link href="/leaderboards/supporters">Full Leaderboard</Link>
          </div>
        </div>
        <div className="retro-panel-body">
          <p style={{ marginTop: 0, fontSize: "12.5px", lineHeight: 1.55 }}>
            Project Space is supported by members who believe in expressive, ad-free classic web
            communities. Supporters can unlock one-time{" "}
            <Link href="/pro" style={{ fontWeight: 700 }}>
              Lifetime Project Space Pro
            </Link>{" "}
            or make{" "}
            <Link href="/support" style={{ fontWeight: 700 }}>
              voluntary supporter contributions
            </Link>
            . All 12 Global Themes remain permanently free for everyone, and supporter milestones
            carry <strong>0 XP</strong> so progression stays 100% earned.
          </p>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" }}>
            <Link href="/pro" className="retro-button retro-button-primary">
              Explore Lifetime Pro
            </Link>
            <Link href="/support" className="retro-button">
              Make a Supporter Contribution
            </Link>
            <Link href="/account/billing" className="retro-button">
              My Billing &amp; Recognition Privacy
            </Link>
            <Link href="/payments/help" className="retro-button">
              Payment FAQ &amp; Safety
            </Link>
          </div>
        </div>
      </section>

      <section className="retro-panel" style={{ marginBottom: "14px" }}>
        <div className="retro-panel-header retro-panel-header-flex">
          <h2 style={{ margin: 0, fontSize: "12.5px" }}>
            Verified Opt-In Supporters Spotlight (Adult-Only · Live Standing Filtered)
          </h2>
          <Link href="/leaderboards/supporters" style={{ fontSize: "11.5px", fontWeight: 700 }}>
            View All &raquo;
          </Link>
        </div>
        <div className="retro-panel-body">
          {loading ? (
            <p style={{ fontSize: "12px" }}>Loading verified supporter recognition...</p>
          ) : (board?.items.length ?? 0) === 0 ? (
            <p style={{ margin: 0, fontSize: "12px", color: "#4c5d78" }}>
              No opt-in verified adult supporters have published public recognition yet. Project
              Space never displays fabricated supporters or placeholder spend totals.
            </p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Rank</th>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Supporter</th>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Milestone</th>
                    <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>
                      Recognized Support
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {board!.items.map((row) => (
                    <tr key={`${row.rank}-${row.userId ?? "anon"}`}>
                      <td
                        style={{ padding: "6px 8px", border: "1px solid #d5dfec", fontWeight: 700 }}
                      >
                        #{row.rank}
                      </td>
                      <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                        {row.isAnonymous || !row.username ? (
                          <span>{row.displayName}</span>
                        ) : (
                          <Link
                            href={`/u/${encodeURIComponent(row.username)}`}
                            style={{ fontWeight: 700 }}
                          >
                            {row.displayName} (@{row.username})
                          </Link>
                        )}
                        {row.hasProBadge && (
                          <span
                            style={{
                              marginLeft: "6px",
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
                      </td>
                      <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                        {row.highestMilestoneName ?? "Supporter"}
                      </td>
                      <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                        {row.verifiedLifetimeSupportCents !== null
                          ? formatUsdMinor(row.verifiedLifetimeSupportCents)
                          : "Amount hidden by member"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="retro-panel">
        <div className="retro-panel-header">
          <h2 style={{ margin: 0, fontSize: "12.5px" }}>
            10-Tier Supporter Milestone Ladder (Provisional Artwork &amp; Thresholds)
          </h2>
        </div>
        <div className="retro-panel-body">
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "8px",
            }}
          >
            {(catalog?.milestones ?? []).map((m) => (
              <div
                key={m.slug}
                style={{
                  border: "1px solid #b8c7dc",
                  padding: "8px 10px",
                  background: "#fafcff",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: "12px", color: "#1e4b8f" }}>
                  {formatUsdMinor(m.thresholdUsdCents)} — {m.name}
                </div>
                <div style={{ fontSize: "11.5px", marginTop: "4px", lineHeight: 1.45 }}>
                  {m.rewardSummary}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
