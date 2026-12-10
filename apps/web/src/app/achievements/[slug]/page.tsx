"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  fetchAchievementDetail,
  progressionArtworkSrc,
  type AchievementDetailView,
} from "@/lib/phase9-api";

export default function AchievementDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [item, setItem] = useState<AchievementDetailView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
  }, []);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    void fetchAchievementDetail(slug).then((res) => {
      if (res.ok) {
        setItem(res.data);
      } else {
        setError(res.error.message);
      }
      setLoading(false);
    });
  }, [slug]);

  const artSrc = progressionArtworkSrc(item?.artworkUrl);

  return (
    <PublicShell activeNav="achievements" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" aria-label="Achievement Detail">
        <div
          className="retro-panel-header"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>Achievement Medal Details</span>
          <Link href="/achievements" className="retro-btn" style={{ textDecoration: "none" }}>
            &laquo; Back to Catalogue
          </Link>
        </div>

        <div className="retro-panel-body">
          {loading ? (
            <p style={{ margin: 0 }}>Loading achievement...</p>
          ) : error ? (
            <div className="retro-alert retro-alert-error">{error}</div>
          ) : item ? (
            <>
              <div
                style={{ display: "flex", gap: "16px", alignItems: "flex-start", flexWrap: "wrap" }}
              >
                {artSrc && !item.isMasked ? (
                  <img
                    src={artSrc}
                    alt={`${item.name} medal`}
                    width={96}
                    height={96}
                    style={{
                      imageRendering: "pixelated",
                      border: "2px solid #5c76a0",
                      background: "#ffffff",
                      filter: item.unlocked ? "none" : "grayscale(85%) opacity(0.75)",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: "96px",
                      height: "96px",
                      border: "2px dashed #6b7b94",
                      background: "#eef1f6",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "34px",
                      fontWeight: 700,
                      color: "#55647c",
                    }}
                  >
                    ?
                  </div>
                )}

                <div style={{ flex: 1, minWidth: "240px" }}>
                  <h1 style={{ margin: "0 0 6px", fontSize: "16px" }}>{item.name}</h1>
                  <p style={{ margin: "0 0 10px", fontSize: "12.5px" }}>{item.description}</p>

                  <div
                    style={{
                      fontSize: "12px",
                      display: "grid",
                      gridTemplateColumns: "160px 1fr",
                      gap: "4px 10px",
                    }}
                  >
                    <span>Rarity Tier:</span>
                    <strong style={{ textTransform: "uppercase" }}>{item.rarityTier}</strong>
                    <span>Category:</span>
                    <span>{item.category}</span>
                    <span>XP Bonus:</span>
                    <strong>
                      {item.xpBonus !== null ? `+${item.xpBonus} XP` : "Hidden until earned"}
                    </strong>
                    <span>Your Status:</span>
                    <strong>
                      {item.unlocked
                        ? `Unlocked on ${item.earnedAt ? new Date(item.earnedAt).toLocaleString() : "earned"}`
                        : "Locked"}
                    </strong>
                    <span>Community Unlock Rate:</span>
                    <span>
                      {item.observedCompletionRatePercent !== null
                        ? `${item.observedCompletionRatePercent}% of ${item.observedActivePopulation} active members`
                        : `Unpublished (fewer than 100 active members observed)`}
                    </span>
                    {item.rewardCosmeticSlug && (
                      <>
                        <span>Studio Cosmetic Unlock:</span>
                        <code>{item.rewardCosmeticSlug}</code>
                      </>
                    )}
                  </div>

                  {item.progress && !item.isMasked && (
                    <div style={{ marginTop: "12px", maxWidth: "360px" }}>
                      <div style={{ fontSize: "11.5px", marginBottom: "4px" }}>
                        Progress: {item.progress.currentValue} / {item.progress.targetValue} (
                        {item.progress.percent}%)
                      </div>
                      <div
                        style={{
                          height: "12px",
                          border: "1px solid #5c76a0",
                          background: "#ffffff",
                        }}
                      >
                        <div
                          style={{
                            height: "100%",
                            width: `${Math.min(100, item.progress.percent)}%`,
                            background: "#2f5aa0",
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {item.series.length > 1 && (
                <section className="retro-panel" style={{ marginTop: "14px" }}>
                  <div className="retro-panel-header">Progressive Milestone Series</div>
                  <div className="retro-panel-body">
                    <ol style={{ margin: 0, paddingLeft: "20px", fontSize: "12px" }}>
                      {item.series.map((step) => (
                        <li key={step.slug} style={{ marginBottom: "4px" }}>
                          {step.slug === item.slug ? (
                            <strong>
                              {step.name} ({step.rarityTier}) &larr; Current
                            </strong>
                          ) : (
                            <Link href={`/achievements/${encodeURIComponent(step.slug)}`}>
                              {step.name} ({step.rarityTier})
                            </Link>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>
              )}
            </>
          ) : null}
        </div>
      </section>
    </PublicShell>
  );
}
