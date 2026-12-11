"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  fetchAchievementsDirectory,
  progressionArtworkSrc,
  type AchievementItemView,
} from "@/lib/phase9-api";

const TABS = [
  { key: "all", label: "All" },
  { key: "mine", label: "My Earned" },
  { key: "recent", label: "Recent" },
  { key: "in_progress", label: "In Progress" },
  { key: "locked", label: "Locked" },
  { key: "hidden", label: "Hidden / Secret" },
] as const;

const CATEGORIES = [
  { key: "", label: "All Categories" },
  { key: "social_community", label: "Social & Friends" },
  { key: "blogs", label: "Blogs & Writing" },
  { key: "forums", label: "Forums & Debates" },
  { key: "creative_layouts", label: "Profile Studio & Layouts" },
  { key: "communities", label: "Communities & Groups" },
  { key: "trust_account", label: "Trust & Standing" },
  { key: "secret", label: "Secret Milestones" },
] as const;

const RARITIES = [
  { key: "", label: "All Rarities" },
  { key: "common", label: "Common" },
  { key: "uncommon", label: "Uncommon" },
  { key: "rare", label: "Rare" },
  { key: "epic", label: "Epic" },
  { key: "legendary", label: "Legendary" },
  { key: "secret", label: "Secret" },
] as const;

const RARITY_BADGE: Record<string, { bg: string; fg: string }> = {
  common: { bg: "#edf1f7", fg: "#465162" },
  uncommon: { bg: "#e5f6eb", fg: "#1f6336" },
  rare: { bg: "#e4efff", fg: "#1a4d96" },
  epic: { bg: "#f1e8fb", fg: "#632a91" },
  legendary: { bg: "#fff2dc", fg: "#9a5000" },
  secret: { bg: "#e7e9ee", fg: "#2a3140" },
};

export default function AchievementsDirectoryPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [tab, setTab] = useState<string>("all");
  const [category, setCategory] = useState<string>("");
  const [rarity, setRarity] = useState<string>("");
  const [q, setQ] = useState<string>("");
  const [items, setItems] = useState<AchievementItemView[]>([]);
  const [total, setTotal] = useState(0);
  const [unlockedCount, setUnlockedCount] = useState(0);
  const [totalCatalogCount, setTotalCatalogCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
  }, []);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchAchievementsDirectory({
      tab,
      category: category || undefined,
      rarity: rarity || undefined,
      q: q.trim() || undefined,
      limit: 120,
    });
    if (res.ok) {
      setItems(res.data.items);
      setTotal(res.data.total);
      setUnlockedCount(res.data.unlockedCount);
      setTotalCatalogCount(res.data.totalCatalogCount);
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }, [tab, category, rarity, q]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const anyBelowThreshold = items.some((i) => i.observedCompletionRatePercent === null);

  return (
    <PublicShell activeNav="achievements" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" aria-labelledby="heading-achievements">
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
          <h1 id="heading-achievements" style={{ margin: 0, fontSize: "13px" }}>
            Achievements Catalogue ({totalCatalogCount} Medals)
          </h1>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            {session?.authenticated && (
              <span style={{ fontSize: "11.5px" }}>
                Earned: <strong>{unlockedCount}</strong> / {totalCatalogCount}
              </span>
            )}
            <Link href="/progression" className="retro-btn" style={{ textDecoration: "none" }}>
              My Progression
            </Link>
            <Link href="/leaderboards" className="retro-btn" style={{ textDecoration: "none" }}>
              Leaderboards
            </Link>
          </div>
        </div>

        <div className="retro-panel-body">
          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Achievement views"
            style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "10px" }}
          >
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                data-testid={`achievements-tab-${t.key}`}
                className={`retro-btn ${tab === t.key ? "retro-btn-primary" : ""}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Filters */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              alignItems: "center",
              marginBottom: "10px",
              padding: "8px",
              background: "var(--ps-panel-muted)",
              border: "1px solid var(--ps-panel-border)",
            }}
          >
            <select
              aria-label="Filter by category"
              className="retro-input"
              style={{ width: "auto" }}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by rarity"
              className="retro-input"
              style={{ width: "auto" }}
              value={rarity}
              onChange={(e) => setRarity(e.target.value)}
            >
              {RARITIES.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>

            <input
              type="search"
              aria-label="Search achievements"
              className="retro-input"
              style={{ flex: "1 1 200px" }}
              placeholder="Search achievement title or description..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          {anyBelowThreshold && (
            <div className="retro-alert retro-alert-info" style={{ fontSize: "11.5px" }}>
              Observed community unlock percentages are published only once at least 100 active
              members exist, so rarity metrics are never fabricated.
            </div>
          )}

          {error && <div className="retro-alert retro-alert-error">{error}</div>}

          {loading ? (
            <p style={{ margin: 0 }}>Loading achievements...</p>
          ) : items.length === 0 ? (
            <p className="retro-help" style={{ margin: 0 }}>
              No achievements match the selected filters.
            </p>
          ) : (
            <>
              <div
                style={{ fontSize: "11.5px", color: "var(--ps-text-muted)", marginBottom: "8px" }}
              >
                Showing {items.length} of {total} achievements
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: "10px",
                }}
              >
                {items.map((ach) => {
                  const badgeStyle = RARITY_BADGE[ach.rarityTier] ?? {
                    bg: "var(--ps-badge-bg)",
                    fg: "var(--ps-badge-text)",
                  };
                  const artSrc = progressionArtworkSrc(ach.artworkUrl);
                  return (
                    <article
                      key={ach.id}
                      data-testid={`achievement-card-${ach.slug}`}
                      style={{
                        border: `1px solid ${ach.unlocked ? "var(--ps-status-success-border)" : "var(--ps-panel-border)"}`,
                        background: ach.unlocked
                          ? "var(--ps-status-success-bg)"
                          : "var(--ps-panel-bg)",
                        color: "var(--ps-text-primary)",
                        padding: "10px",
                        display: "flex",
                        gap: "10px",
                        alignItems: "flex-start",
                      }}
                    >
                      {artSrc && !ach.isMasked ? (
                        <img
                          src={artSrc}
                          alt={`${ach.name} medal`}
                          width={52}
                          height={52}
                          style={{
                            imageRendering: "pixelated",
                            border: "1px solid var(--ps-panel-border)",
                            background: "var(--ps-panel-muted)",
                            flexShrink: 0,
                            filter: ach.unlocked ? "none" : "grayscale(85%) opacity(0.75)",
                          }}
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          style={{
                            width: "52px",
                            height: "52px",
                            border: "1px dashed var(--ps-panel-border)",
                            background: "var(--ps-panel-muted)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "20px",
                            fontWeight: 700,
                            color: "var(--ps-text-muted)",
                            flexShrink: 0,
                          }}
                        >
                          ?
                        </div>
                      )}

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}
                        >
                          <Link
                            href={`/achievements/${encodeURIComponent(ach.slug)}`}
                            style={{ fontWeight: 700, fontSize: "12.5px" }}
                          >
                            {ach.name}
                          </Link>
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 700,
                              textTransform: "uppercase",
                              padding: "1px 5px",
                              background: badgeStyle.bg,
                              color: badgeStyle.fg,
                              border: `1px solid ${badgeStyle.fg}`,
                              flexShrink: 0,
                            }}
                          >
                            {ach.rarityTier}
                          </span>
                        </div>

                        <p
                          style={{
                            margin: "4px 0 6px",
                            fontSize: "11.5px",
                            color: "var(--ps-text-secondary)",
                          }}
                        >
                          {ach.description}
                        </p>

                        <div
                          style={{
                            fontSize: "11px",
                            color: "var(--ps-text-muted)",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "8px",
                          }}
                        >
                          {ach.xpBonus !== null && <span>+{ach.xpBonus} XP</span>}
                          {ach.unlocked ? (
                            <span
                              style={{ color: "var(--ps-status-success-text)", fontWeight: 700 }}
                            >
                              Unlocked{" "}
                              {ach.earnedAt ? new Date(ach.earnedAt).toLocaleDateString() : ""}
                            </span>
                          ) : (
                            <span>Locked</span>
                          )}
                          {ach.observedCompletionRatePercent !== null && (
                            <span>{ach.observedCompletionRatePercent}% of active members</span>
                          )}
                        </div>

                        {ach.progress && !ach.unlocked && !ach.isMasked && (
                          <div style={{ marginTop: "6px" }}>
                            <div
                              style={{
                                height: "8px",
                                border: "1px solid var(--ps-panel-border)",
                                background: "var(--ps-panel-muted)",
                              }}
                            >
                              <div
                                style={{
                                  height: "100%",
                                  width: `${Math.min(100, ach.progress.percent)}%`,
                                  background: "var(--ps-accent)",
                                }}
                              />
                            </div>
                            <div
                              style={{
                                fontSize: "10.5px",
                                color: "var(--ps-text-muted)",
                                marginTop: "2px",
                              }}
                            >
                              {ach.progress.currentValue} / {ach.progress.targetValue} (
                              {ach.progress.percent}%)
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
