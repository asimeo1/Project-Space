"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ClassicPagination } from "../../components/ClassicPagination";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { publicApiRequest, type PaginatedMembersResponse } from "../../lib/public-api";

export default function BrowseMembersPage() {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"newest" | "recently_active">("newest");
  const [hasAvatar, setHasAvatar] = useState(false);
  const [data, setData] = useState<PaginatedMembersResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBrowse = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      limit: "20",
      sort,
      ...(hasAvatar ? { hasAvatar: "true" } : {}),
    });
    const res = await publicApiRequest<PaginatedMembersResponse>(
      `/browse/members?${params.toString()}`,
    );
    if (res.ok) setData(res.data);
    setLoading(false);
  }, [page, sort, hasAvatar]);

  useEffect(() => {
    void loadBrowse();
  }, [loadBrowse]);

  return (
    <PublicShell activeNav="browse">
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <span>
            <RetroIcon name="browse" size={14} /> Browse Member Directory
          </span>
          <span className="retro-help" style={{ color: "#18315c" }}>
            Chronological directory — zero algorithmic ranking
          </span>
        </div>
        <div className="retro-panel-body">
          <div className="retro-actions" style={{ marginBottom: "12px" }}>
            <label htmlFor="browse-sort" className="retro-label" style={{ margin: 0 }}>
              Sort by:
            </label>
            <select
              id="browse-sort"
              className="retro-input"
              style={{ width: "auto" }}
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as "newest" | "recently_active");
                setPage(1);
              }}
            >
              <option value="newest">Newest Members</option>
              <option value="recently_active">Recently Updated</option>
            </select>

            <label style={{ display: "flex", gap: "6px", alignItems: "center", fontSize: "12px" }}>
              <input
                type="checkbox"
                checked={hasAvatar}
                onChange={(e) => {
                  setHasAvatar(e.target.checked);
                  setPage(1);
                }}
              />
              <span>With approved avatar only</span>
            </label>
          </div>

          {loading ? (
            <p role="status" aria-live="polite" style={{ margin: 0 }}>
              Loading member directory...
            </p>
          ) : !data || data.items.length === 0 ? (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
              No discoverable members match your current filters.
            </div>
          ) : (
            <>
              <div className="retro-directory-grid" style={{ marginBottom: "12px" }}>
                {data.items.map((member) => (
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
                      <div className="retro-help">@{member.username}</div>
                      {member.headline && (
                        <p style={{ margin: "4px 0 0", fontSize: "11.5px" }}>{member.headline}</p>
                      )}
                      <div className="retro-help" style={{ marginTop: "4px" }}>
                        Joined {new Date(member.memberSince).toLocaleDateString()}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <ClassicPagination
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
