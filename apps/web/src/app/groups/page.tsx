"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  phase8Api,
  type CommunityCategoryItem,
  type CommunityInvitationItem,
  type CommunitySummary,
} from "@/lib/phase8-api";

export default function CommunitiesDirectoryPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [categories, setCategories] = useState<CommunityCategoryItem[]>([]);
  const [communities, setCommunities] = useState<CommunitySummary[]>([]);
  const [myCommunities, setMyCommunities] = useState<Array<CommunitySummary & { myRole: string }>>(
    [],
  );
  const [invitations, setInvitations] = useState<CommunityInvitationItem[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<"newest" | "members" | "active">("newest");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDirectory = useCallback(
    async (query: string, cat: string, sortBy: "newest" | "members" | "active", p: number) => {
      setLoading(true);
      setError(null);
      const [catsRes, listRes] = await Promise.all([
        phase8Api.listCommunityCategories(),
        phase8Api.listCommunities({
          q: query.trim() || undefined,
          category: cat || undefined,
          sort: sortBy,
          page: p,
          pageSize: 20,
        }),
      ]);
      if (catsRes.ok) setCategories(catsRes.data.items);
      if (listRes.ok) {
        setCommunities(listRes.data.items);
        setTotal(listRes.data.total);
      } else {
        setError(listRes.error.message);
      }
      setLoading(false);
    },
    [],
  );

  const loadAuthenticatedExtras = useCallback(async () => {
    const [mineRes, invRes] = await Promise.all([
      phase8Api.listMyCommunities(),
      phase8Api.listMyCommunityInvitations(),
    ]);
    if (mineRes.ok) setMyCommunities(mineRes.data.items);
    if (invRes.ok) setInvitations(invRes.data.items);
  }, []);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setSession(res.data);
        if (res.data.authenticated) {
          void loadAuthenticatedExtras();
        }
      }
    });
  }, [loadAuthenticatedExtras]);

  useEffect(() => {
    void loadDirectory(q, category, sort, page);
  }, [q, category, sort, page, loadDirectory]);

  async function handleRespondInvitation(invitationId: string, decision: "accept" | "decline") {
    if (!session?.csrfToken) return;
    const res = await phase8Api.respondCommunityInvitation(
      invitationId,
      decision,
      session.csrfToken,
    );
    if (res.ok) {
      setNotice(decision === "accept" ? "Joined community!" : "Community invitation declined.");
      await loadAuthenticatedExtras();
      await loadDirectory(q, category, sort, page);
    } else {
      setError(res.error.message);
    }
  }

  return (
    <PublicShell activeNav="groups" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" data-testid="communities-directory">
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
          <span>Communities &amp; Classic Interest Groups</span>
          {session?.authenticated && (
            <Link
              href="/groups/new"
              className="retro-btn retro-btn-primary"
              style={{ textDecoration: "none" }}
            >
              + Create Community
            </Link>
          )}
        </div>

        <div className="retro-panel-body">
          {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
          {error && <div className="retro-alert retro-alert-error">{error}</div>}

          {invitations.length > 0 && (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: "12px" }}>
              <strong>Pending Community Invitations ({invitations.length})</strong>
              <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "6px",
                    }}
                  >
                    <span>
                      <strong>{inv.communityName}</strong> — invited by @{inv.inviterUsername}
                    </span>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        className="retro-btn retro-btn-primary"
                        onClick={() => void handleRespondInvitation(inv.id, "accept")}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="retro-btn"
                        onClick={() => void handleRespondInvitation(inv.id, "decline")}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {myCommunities.length > 0 && (
            <div
              style={{
                border: "1px solid #9db2ce",
                background: "#f4f7fb",
                padding: "8px",
                marginBottom: "12px",
              }}
            >
              <strong style={{ fontSize: "12px" }}>My Communities ({myCommunities.length}):</strong>{" "}
              <span style={{ display: "inline-flex", gap: "8px", flexWrap: "wrap" }}>
                {myCommunities.map((c) => (
                  <Link key={c.id} href={`/groups/${encodeURIComponent(c.slug)}`}>
                    {c.name} ({c.myRole})
                  </Link>
                ))}
              </span>
            </div>
          )}

          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              marginBottom: "12px",
              alignItems: "center",
            }}
          >
            <input
              type="search"
              className="retro-input"
              style={{ maxWidth: "240px" }}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search public communities..."
            />
            <select
              aria-label="Filter by category"
              className="retro-input"
              style={{ width: "auto" }}
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort communities"
              className="retro-input"
              style={{ width: "auto" }}
              value={sort}
              onChange={(e) => setSort(e.target.value as "newest" | "members" | "active")}
            >
              <option value="newest">Newest</option>
              <option value="members">Most Members</option>
              <option value="active">Most Discussions</option>
            </select>
          </div>

          {loading ? (
            <p className="retro-help">Loading communities directory...</p>
          ) : communities.length === 0 ? (
            <p className="retro-help">
              No public communities found matching your filter. Private invite-only communities do
              not appear in public search or directory listings.
            </p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                gap: "10px",
              }}
            >
              {communities.map((c) => (
                <article
                  key={c.id}
                  style={{
                    border: `2px ${c.themeConfig?.borderStyle ?? "solid"} ${
                      c.themeConfig?.accentColor || "#6b8bb8"
                    }`,
                    background: "#ffffff",
                  }}
                >
                  <div
                    style={{
                      background: c.themeConfig?.headerColor || "#dce7f6",
                      padding: "8px 10px",
                      borderBottom: "1px solid #9db2ce",
                    }}
                  >
                    <Link
                      href={`/groups/${encodeURIComponent(c.slug)}`}
                      style={{ fontWeight: 700, fontSize: "13px" }}
                    >
                      {c.name}
                    </Link>
                    <div style={{ fontSize: "11px", color: "#3d516d" }}>
                      {c.categoryName || "General"} ·{" "}
                      {c.membershipModel === "public_open"
                        ? "Open"
                        : c.membershipModel === "approval_required"
                          ? "Approval Required"
                          : "Invite Only"}
                    </div>
                  </div>
                  <div style={{ padding: "8px 10px", fontSize: "12px" }}>
                    <p style={{ margin: "0 0 8px" }}>{c.description}</p>
                    <div style={{ fontSize: "11px", color: "#4e637d" }}>
                      {c.memberCount} member(s) · {c.discussionCount} discussion(s)
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {total > 20 && (
            <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
              <button
                type="button"
                className="retro-btn"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <span className="retro-help">
                Page {page} of {Math.ceil(total / 20)}
              </span>
              <button
                type="button"
                className="retro-btn"
                disabled={page * 20 >= total}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
