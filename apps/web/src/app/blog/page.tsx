"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import {
  socialApi,
  type BlogCategoryDto,
  type BlogDraftDto,
  type BlogPreferencesDto,
  type BlogSummaryDto,
  type BlogTab,
  type BlogTimeframe,
} from "../../lib/social-api";

export default function BlogDirectoryPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [tab, setTab] = useState<BlogTab>("top");
  const [timeframe, setTimeframe] = useState<BlogTimeframe>("7d");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [searchQ, setSearchQ] = useState("");
  const [submittedQ, setSubmittedQ] = useState("");
  const [showPrefs, setShowPrefs] = useState(false);

  const [groups, setGroups] = useState<
    Array<{ groupKey: string; groupLabel: string; categories: BlogCategoryDto[] }>
  >([]);
  const [allCategories, setAllCategories] = useState<BlogCategoryDto[]>([]);
  const [items, setItems] = useState<BlogSummaryDto[]>([]);
  const [drafts, setDrafts] = useState<BlogDraftDto[]>([]);
  const [prefs, setPrefs] = useState<BlogPreferencesDto>({
    personalizationOptOut: false,
    excludedCategoryIds: [],
  });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDirectory = useCallback(
    async (nextTab: BlogTab, nextTf: BlogTimeframe, nextCat: string, nextQ: string) => {
      setLoading(true);
      setErrorMsg(null);
      const res = await socialApi.listBlogs({
        tab: nextTab,
        timeframe: nextTf,
        category: nextCat || undefined,
        q: nextQ || undefined,
      });
      if (res.ok) {
        setItems(res.data.items);
        setDrafts(res.data.drafts ?? []);
      } else {
        setItems([]);
        setDrafts([]);
        setErrorMsg(res.error.message);
      }
      setLoading(false);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getBlogCategories(),
    ]).then(async ([sessRes, catRes]) => {
      if (!active) return;
      if (sessRes.ok) {
        setSession(sessRes.data);
        if (sessRes.data.authenticated) {
          const pRes = await socialApi.getBlogPreferences();
          if (pRes.ok && active) setPrefs(pRes.data);
        }
      }
      if (catRes.ok) {
        setGroups(catRes.data.groups);
        setAllCategories(catRes.data.categories);
      }
      await loadDirectory("top", "7d", "", "");
    });
    return () => {
      active = false;
    };
  }, [loadDirectory]);

  function switchTab(nextTab: BlogTab) {
    setShowPrefs(false);
    setTab(nextTab);
    void loadDirectory(nextTab, timeframe, selectedCategory, submittedQ);
  }

  function switchTimeframe(nextTf: BlogTimeframe) {
    setTimeframe(nextTf);
    void loadDirectory(tab, nextTf, selectedCategory, submittedQ);
  }

  function switchCategory(slug: string) {
    const next = selectedCategory === slug ? "" : slug;
    setSelectedCategory(next);
    setShowPrefs(false);
    void loadDirectory(tab, timeframe, next, submittedQ);
  }

  async function savePreferences(nextOptOut: boolean, nextExcluded: string[]) {
    if (!session?.authenticated) return;
    const res = await socialApi.updateBlogPreferences(
      { personalizationOptOut: nextOptOut, excludedCategoryIds: nextExcluded },
      session.csrfToken ?? null,
    );
    if (res.ok) {
      setPrefs(res.data);
      setNotice("Blog discovery preferences saved.");
    } else {
      setErrorMsg(res.error.message);
    }
  }

  const SIDEBAR_TABS: ReadonlyArray<{ key: BlogTab; label: string; requiresAuth?: boolean }> = [
    { key: "top", label: "1. Top Blogs" },
    { key: "recent", label: "2. Recent Entries" },
    { key: "rising", label: "3. Rising Voices" },
    { key: "featured", label: "4. Editorial Featured" },
    { key: "for_you", label: "5. For You" },
    { key: "subscriptions", label: "6. Subscriptions", requiresAuth: true },
    { key: "my_blogs", label: "7. My Blogs", requiresAuth: true },
    { key: "saved", label: "8. Saved Reading", requiresAuth: true },
    { key: "drafts", label: "9. My Drafts", requiresAuth: true },
  ];

  return (
    <PublicShell activeNav="blog" sessionOverride={session} onSessionChange={setSession}>
      <div className="retro-blog-layout" data-testid="blog-directory-layout">
        {/* Left Sidebar: 11-item navigation + 41 Categories across 6 Groups */}
        <aside aria-label="Blog navigation and categories">
          <div className="retro-panel">
            <div className="retro-panel-header">Blog Directory</div>
            <div className="retro-panel-body" style={{ padding: "6px" }}>
              <ul className="retro-blog-sidebar-list" data-testid="blog-sidebar-nav">
                {SIDEBAR_TABS.map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={`retro-blog-sidebar-btn${!showPrefs && tab === item.key ? " is-active" : ""}`}
                      onClick={() => switchTab(item.key)}
                    >
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
                <li>
                  <Link
                    href="/blog/new"
                    className="retro-blog-sidebar-btn"
                    style={{ textDecoration: "none", fontWeight: 700, color: "#0b5c2b" }}
                  >
                    10. + Write a Blog
                  </Link>
                </li>
                <li>
                  <button
                    type="button"
                    className={`retro-blog-sidebar-btn${showPrefs ? " is-active" : ""}`}
                    onClick={() => setShowPrefs((v) => !v)}
                  >
                    11. Blog Preferences
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="retro-panel" data-testid="blog-categories-sidebar">
            <div className="retro-panel-header">
              Categories ({allCategories.length})
              {selectedCategory && (
                <button
                  type="button"
                  onClick={() => switchCategory("")}
                  style={{
                    float: "right",
                    background: "none",
                    border: "none",
                    color: "#ffd966",
                    cursor: "pointer",
                    fontSize: "10.5px",
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <div className="retro-panel-body" style={{ padding: "6px" }}>
              {groups.map((grp) => (
                <details key={grp.groupKey} open style={{ marginBottom: "6px" }}>
                  <summary
                    style={{
                      fontWeight: 700,
                      fontSize: "11.5px",
                      color: "#18315c",
                      cursor: "pointer",
                      padding: "2px 0",
                    }}
                  >
                    {grp.groupLabel} ({grp.categories.length})
                  </summary>
                  <ul className="retro-blog-sidebar-list" style={{ marginTop: "2px" }}>
                    {grp.categories.map((cat) => (
                      <li key={cat.id}>
                        <button
                          type="button"
                          className={`retro-blog-sidebar-btn${selectedCategory === cat.slug ? " is-active" : ""}`}
                          onClick={() => switchCategory(cat.slug)}
                        >
                          <span>{cat.name}</span>
                          {cat.isStaffOnly && (
                            <span className="retro-badge" style={{ fontSize: "9.5px" }}>
                              Staff
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </div>
        </aside>

        {/* Main Column */}
        <div>
          <section className="retro-panel">
            <div className="retro-panel-header retro-panel-header-flex">
              <span>
                Community Blogs — {showPrefs ? "Preferences" : tab.replace("_", " ").toUpperCase()}
                {selectedCategory ? ` · Category: ${selectedCategory}` : ""}
              </span>
              <Link
                href="/blog/new"
                className="retro-btn"
                style={{ padding: "2px 8px", fontSize: "11px" }}
              >
                + New Blog Entry
              </Link>
            </div>
            <div className="retro-panel-body">
              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
              {errorMsg && <div className="retro-alert retro-alert-error">{errorMsg}</div>}

              {showPrefs ? (
                <div>
                  <h2 style={{ margin: "0 0 8px", fontSize: "14px" }}>
                    Blog Discovery Preferences
                  </h2>
                  {!session?.authenticated ? (
                    <p className="retro-help">
                      <Link href="/login">Sign in</Link> to customize your For You preferences.
                    </p>
                  ) : (
                    <div>
                      <label
                        style={{
                          display: "flex",
                          gap: "8px",
                          marginBottom: "10px",
                          fontSize: "12px",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={prefs.personalizationOptOut}
                          onChange={(e) =>
                            void savePreferences(e.target.checked, prefs.excludedCategoryIds)
                          }
                        />
                        <span>
                          <strong>Opt out of personalized &ldquo;For You&rdquo; ranking</strong>{" "}
                          (strictly organic community Top ranking only)
                        </span>
                      </label>
                      <p className="retro-help" style={{ marginBottom: "8px" }}>
                        Mute specific categories from your For You tab:
                      </p>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        {allCategories.map((c) => {
                          const muted = prefs.excludedCategoryIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className={`retro-btn${muted ? " retro-btn-primary" : ""}`}
                              style={{ fontSize: "11px", padding: "2px 6px" }}
                              onClick={() => {
                                const next = muted
                                  ? prefs.excludedCategoryIds.filter((id) => id !== c.id)
                                  : [...prefs.excludedCategoryIds, c.id];
                                void savePreferences(prefs.personalizationOptOut, next);
                              }}
                            >
                              {muted ? "Muted: " : ""}
                              {c.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "8px",
                      marginBottom: "10px",
                    }}
                  >
                    <div className="retro-actions">
                      {(["24h", "7d", "30d", "all"] as const).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          className={`retro-btn${timeframe === tf ? " retro-btn-primary" : ""}`}
                          style={{ padding: "2px 8px", fontSize: "11px" }}
                          onClick={() => switchTimeframe(tf)}
                        >
                          {tf === "all" ? "All Time" : tf.toUpperCase()}
                        </button>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setSubmittedQ(searchQ.trim());
                        void loadDirectory(tab, timeframe, selectedCategory, searchQ.trim());
                      }}
                      className="retro-actions"
                    >
                      <input
                        type="search"
                        className="retro-input"
                        style={{ width: "200px" }}
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        placeholder="Filter blogs..."
                      />
                      <button type="submit" className="retro-btn">
                        Filter
                      </button>
                    </form>
                  </div>

                  {loading ? (
                    <p>Loading blog entries...</p>
                  ) : tab === "drafts" ? (
                    drafts.length === 0 ? (
                      <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
                        You have no saved blog drafts yet.{" "}
                        <Link href="/blog/new">Start writing a new blog entry</Link>.
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        {drafts.map((d) => (
                          <div
                            key={d.id}
                            style={{
                              border: "1px solid #c5d0df",
                              padding: "8px",
                              background: "#fcfdff",
                            }}
                          >
                            <div style={{ fontWeight: 700 }}>{d.title || "(Untitled Draft)"}</div>
                            <div className="retro-help">
                              Last saved {new Date(d.updatedAt).toLocaleString()}
                            </div>
                            <div className="retro-actions" style={{ marginTop: "6px" }}>
                              <Link
                                href={`/blog/new?draftId=${encodeURIComponent(d.id)}`}
                                className="retro-btn retro-btn-primary"
                                style={{ fontSize: "11px", padding: "2px 8px" }}
                              >
                                Resume Draft
                              </Link>
                              <button
                                type="button"
                                className="retro-btn"
                                style={{ fontSize: "11px", padding: "2px 8px" }}
                                onClick={async () => {
                                  await socialApi.deleteBlogDraft(d.id, session?.csrfToken ?? null);
                                  await loadDirectory(
                                    "drafts",
                                    timeframe,
                                    selectedCategory,
                                    submittedQ,
                                  );
                                }}
                              >
                                Delete Draft
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  ) : items.length === 0 ? (
                    <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
                      No blog entries match this view yet.{" "}
                      <Link href="/blog/new">Be the first to write an entry!</Link>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      {items.map((b) => (
                        <article
                          key={b.id}
                          style={{
                            border: "1px solid #b8c6db",
                            background: "#ffffff",
                            padding: "10px",
                          }}
                          data-blog-slug={b.slug}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              flexWrap: "wrap",
                              gap: "6px",
                              marginBottom: "4px",
                            }}
                          >
                            <div>
                              {b.isOfficial && (
                                <span
                                  className="retro-badge"
                                  style={{
                                    background: "#18315c",
                                    color: "#fff",
                                    marginRight: "6px",
                                  }}
                                >
                                  Official Announcement
                                </span>
                              )}
                              {b.isFeatured && (
                                <span
                                  className="retro-badge"
                                  style={{
                                    background: "#fff0b3",
                                    color: "#5c4200",
                                    marginRight: "6px",
                                  }}
                                >
                                  {b.featuredBadge ?? "Editorial Pick"}
                                </span>
                              )}
                              <Link
                                href={`/blog/${encodeURIComponent(b.slug)}`}
                                style={{ fontWeight: 700, fontSize: "14px" }}
                              >
                                {b.title}
                              </Link>
                            </div>
                            <span className="retro-badge">{b.category.name}</span>
                          </div>

                          <div className="retro-help" style={{ marginBottom: "6px" }}>
                            by{" "}
                            <Link href={`/u/${encodeURIComponent(b.author.username)}`}>
                              {b.author.displayName} (@{b.author.username})
                            </Link>{" "}
                            &middot; {b.estimatedReadMinutes} min read &middot;{" "}
                            {b.publishedAt
                              ? new Date(b.publishedAt).toLocaleDateString()
                              : b.status}
                            {b.moodText ? ` · Mood: ${b.moodText}` : ""}
                          </div>

                          <p style={{ margin: "0 0 8px", fontSize: "12.5px" }}>{b.excerpt}</p>

                          <div
                            className="retro-help"
                            style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}
                          >
                            <span>Kudos: {b.kudosCount}</span>
                            <span>Comments: {b.commentsCount}</span>
                            <span>Saves: {b.savesCount}</span>
                            {b.status === "scheduled" && b.scheduledPublishAt && (
                              <span>
                                Scheduled for: {new Date(b.scheduledPublishAt).toLocaleString()}
                              </span>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </PublicShell>
  );
}
