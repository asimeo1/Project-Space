"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import {
  fetchCommunityLayouts,
  fetchLayoutCategories,
  type CommunityLayoutSummary,
} from "../../lib/layouts-api";

type LayoutTab = "featured" | "official" | "popular" | "newest" | "favorites";

const TABS: Array<{ id: LayoutTab; label: string }> = [
  { id: "featured", label: "Featured" },
  { id: "official", label: "Official Launch (12)" },
  { id: "popular", label: "Popular" },
  { id: "newest", label: "Newest" },
  { id: "favorites", label: "My Favorites" },
];

export default function LayoutsLibraryPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [tab, setTab] = useState<LayoutTab>("featured");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [items, setItems] = useState<CommunityLayoutSummary[]>([]);
  const [categories, setCategories] = useState<Array<{ slug: string; label: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
    void fetchLayoutCategories().then((res) => {
      if (res.ok) setCategories(res.data.items);
    });
  }, []);

  const loadLayouts = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchCommunityLayouts({
      tab,
      category: category || undefined,
      q: search || undefined,
      page,
      limit: 18,
    });
    if (res.ok) {
      setItems(res.data.items);
      setTotal(res.data.total);
      setTotalPages(Math.max(1, res.data.totalPages));
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }, [tab, category, search, page]);

  useEffect(() => {
    void loadLayouts();
  }, [loadLayouts]);

  return (
    <PublicShell activeNav="layouts" sessionOverride={session} onSessionChange={setSession}>
      <div className="retro-panel">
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
          <span>Community Profile Layouts &amp; Official Retro Themes</span>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            <Link href="/profile/studio" className="retro-btn" style={{ textDecoration: "none" }}>
              Open Profile Studio
            </Link>
            <Link href="/layouts/mine" className="retro-btn" style={{ textDecoration: "none" }}>
              My Submissions
            </Link>
            <Link
              href="/layouts/submit"
              className="retro-btn retro-btn-primary"
              style={{ textDecoration: "none" }}
            >
              + Submit a Layout
            </Link>
          </div>
        </div>
        <div className="retro-panel-body">
          <p style={{ marginTop: 0, fontSize: "13px" }}>
            Browse vetted early-2000s profile themes, inspect sandboxed previews &amp; sanitized
            HTML/CSS source, and apply any layout in one click without losing your personal bio or
            friends list.
          </p>

          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`retro-btn ${tab === t.id ? "retro-btn-primary" : ""}`}
                onClick={() => {
                  setTab(t.id);
                  setPage(1);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              alignItems: "center",
              marginBottom: "12px",
            }}
          >
            <input
              type="search"
              className="retro-input"
              placeholder="Search layouts by title, aesthetic, or tag..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              style={{ minWidth: "240px", flex: "1 1 240px" }}
            />
            <select
              className="retro-input"
              aria-label="Filter layouts by category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>
            <span style={{ fontSize: "12px" }}>{total} layouts</span>
          </div>

          {error && <div className="retro-alert retro-alert-error">{error}</div>}

          {tab === "favorites" && !session?.authenticated ? (
            <div className="retro-alert retro-alert-warning">
              <Link href="/login">Sign in</Link> to view your favorited layouts.
            </div>
          ) : loading ? (
            <p>Loading layouts library...</p>
          ) : items.length === 0 ? (
            <p>No published layouts match your current filter.</p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                gap: "12px",
              }}
            >
              {items.map((layout) => {
                const theme = (layout.previewTheme ?? {}) as Record<string, unknown>;
                const bg =
                  typeof theme.pageBackgroundColor === "string"
                    ? theme.pageBackgroundColor
                    : "#e8eef7";
                const surface =
                  typeof theme.surfaceColor === "string" ? theme.surfaceColor : "#ffffff";
                const accent =
                  typeof theme.accentColor === "string" ? theme.accentColor : "#2f5aa0";
                const text = typeof theme.textColor === "string" ? theme.textColor : "#1a1a1a";
                const border =
                  typeof theme.borderColor === "string" ? theme.borderColor : "#8b9bb4";

                return (
                  <article
                    key={layout.id}
                    data-layout-slug={layout.slug}
                    style={{
                      border: "1px solid #8b9bb4",
                      background: "#ffffff",
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <div
                      style={{
                        backgroundColor: bg,
                        padding: "10px",
                        borderBottom: "1px solid #8b9bb4",
                      }}
                    >
                      <div
                        style={{
                          backgroundColor: surface,
                          border: `2px solid ${border}`,
                          color: text,
                          fontSize: "11px",
                        }}
                      >
                        <div
                          style={{
                            backgroundColor: accent,
                            color: "#ffffff",
                            padding: "4px 6px",
                            fontWeight: "bold",
                            display: "flex",
                            justifyContent: "space-between",
                          }}
                        >
                          <span>{layout.title}</span>
                          {layout.layoutKind === "official" && <span>[OFFICIAL]</span>}
                        </div>
                        <div style={{ padding: "6px" }}>
                          <div style={{ marginBottom: "4px" }}>
                            Aesthetic: <strong>{layout.aesthetic}</strong>
                          </div>
                          <div style={{ opacity: 0.85 }}>
                            Clean sandboxed HTML/CSS &middot; Rev #{layout.publishedRevisionNumber}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        padding: "10px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        flex: 1,
                      }}
                    >
                      <div style={{ fontSize: "13px", fontWeight: "bold" }}>
                        <Link href={`/layouts/${encodeURIComponent(layout.slug)}`}>
                          {layout.title}
                        </Link>
                      </div>
                      <p style={{ margin: 0, fontSize: "12px", color: "#333" }}>
                        {layout.description}
                      </p>
                      <div style={{ fontSize: "11px", color: "#555" }}>
                        By{" "}
                        {layout.author.username === "official" ? (
                          <strong>{layout.author.displayName}</strong>
                        ) : (
                          <Link href={`/u/${encodeURIComponent(layout.author.username)}`}>
                            @{layout.author.username}
                          </Link>
                        )}
                      </div>
                      <div
                        style={{
                          marginTop: "auto",
                          paddingTop: "6px",
                          borderTop: "1px solid #d5dce6",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: "11px",
                        }}
                      >
                        <span>
                          Applies: <strong>{layout.qualifiedApplyCount}</strong> &middot; ★{" "}
                          <strong>{layout.favoritesCount}</strong>
                        </span>
                        <Link
                          href={`/layouts/${encodeURIComponent(layout.slug)}`}
                          className="retro-btn retro-btn-primary"
                          style={{ textDecoration: "none", fontSize: "11px", padding: "3px 8px" }}
                        >
                          Preview &amp; Apply
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!loading && totalPages > 1 && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginTop: "14px",
              }}
            >
              <button
                type="button"
                className="retro-btn"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                &larr; Previous
              </button>
              <span style={{ fontSize: "12px" }}>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                className="retro-btn"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next &rarr;
              </button>
            </div>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
