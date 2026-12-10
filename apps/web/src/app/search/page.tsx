"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ClassicPagination } from "../../components/ClassicPagination";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { PostCard } from "../../components/social/PostCard";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import { publicApiRequest, type PaginatedMembersResponse } from "../../lib/public-api";
import { socialApi, type BlogSummaryDto, type PostItemDto } from "../../lib/social-api";

type SearchTab = "members" | "posts" | "blogs" | "hashtags";

function SearchDirectoryContent() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const initialTab = (searchParams.get("tab") as SearchTab | null) ?? "members";

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [tab, setTab] = useState<SearchTab>(
    ["members", "posts", "blogs", "hashtags"].includes(initialTab) ? initialTab : "members",
  );
  const [inputQuery, setInputQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [memberData, setMemberData] = useState<PaginatedMembersResponse | null>(null);
  const [postItems, setPostItems] = useState<PostItemDto[]>([]);
  const [blogItems, setBlogItems] = useState<BlogSummaryDto[]>([]);
  const [hashtagItems, setHashtagItems] = useState<
    Array<{ tag: string; displayTag: string; usageCount: number }>
  >([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
  }, []);

  const runSearch = useCallback(async (activeTab: SearchTab, q: string, p: number) => {
    const trimmed = q.trim();
    if (!trimmed && activeTab !== "hashtags") {
      setMemberData(null);
      setPostItems([]);
      setBlogItems([]);
      return;
    }
    setLoading(true);
    if (activeTab === "members") {
      const params = new URLSearchParams({ q: trimmed, page: String(p), limit: "20" });
      const res = await publicApiRequest<PaginatedMembersResponse>(
        `/search/members?${params.toString()}`,
      );
      if (res.ok) setMemberData(res.data);
    } else if (activeTab === "posts") {
      const res = await socialApi.searchPosts(trimmed);
      if (res.ok) setPostItems(res.data.items);
    } else if (activeTab === "blogs") {
      const res = await socialApi.searchBlogs(trimmed);
      if (res.ok) setBlogItems(res.data.items);
    } else {
      const res = await socialApi.searchHashtags(trimmed);
      if (res.ok) setHashtagItems(res.data.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    setInputQuery(initialQuery);
    setSubmittedQuery(initialQuery);
    setPage(1);
  }, [initialQuery]);

  useEffect(() => {
    if (submittedQuery.trim() || tab === "hashtags") {
      void runSearch(tab, submittedQuery, page);
    } else {
      setMemberData(null);
      setPostItems([]);
      setBlogItems([]);
    }
  }, [tab, submittedQuery, page, runSearch]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSubmittedQuery(inputQuery.trim());
  }

  return (
    <section className="retro-panel">
      <div className="retro-panel-header">
        <RetroIcon name="search" size={14} /> Search Directory
      </div>
      <div className="retro-panel-body">
        <div className="retro-actions" style={{ marginBottom: "10px" }}>
          {(
            [
              ["members", "Members"],
              ["posts", "Posts"],
              ["blogs", "Blogs"],
              ["hashtags", "Hashtags"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`retro-btn${tab === key ? " retro-btn-primary" : ""}`}
              onClick={() => {
                setTab(key);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
          <Link href="/forum/search" className="retro-btn">
            Forums
          </Link>
        </div>

        <form onSubmit={handleSubmit} className="retro-actions" style={{ marginBottom: "12px" }}>
          <label htmlFor="member-search-input" className="retro-label" style={{ margin: 0 }}>
            Search Query:
          </label>
          <input
            id="member-search-input"
            type="search"
            className="retro-input"
            style={{ maxWidth: "300px" }}
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            placeholder={tab === "members" ? "e.g., retro_fan" : "Search posts, blogs, or #tags..."}
            maxLength={64}
          />
          <button type="submit" className="retro-btn retro-btn-primary">
            Search
          </button>
        </form>

        <p className="retro-help" style={{ marginBottom: "12px" }}>
          Searches discoverable public/permitted members, posts, blogs, and active hashtags.
          Private, blocked, and suspended content is strictly excluded.
        </p>

        {loading ? (
          <p role="status" aria-live="polite" style={{ margin: 0 }}>
            Searching {tab}...
          </p>
        ) : tab === "members" ? (
          !submittedQuery.trim() ? (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
              Enter a username or display name above to find members, or{" "}
              <Link href="/browse">browse the full member directory</Link>.
            </div>
          ) : !memberData || memberData.items.length === 0 ? (
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              No discoverable members matched <strong>&ldquo;{submittedQuery}&rdquo;</strong>.
            </div>
          ) : (
            <>
              <div className="retro-directory-grid" style={{ marginBottom: "12px" }}>
                {memberData.items.map((member) => (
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
                    </div>
                  </article>
                ))}
              </div>
              <ClassicPagination
                page={memberData.page}
                totalPages={memberData.totalPages}
                total={memberData.total}
                onPageChange={(next) => setPage(next)}
              />
            </>
          )
        ) : tab === "posts" ? (
          postItems.length === 0 ? (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
              {submittedQuery.trim()
                ? `No visible posts matched "${submittedQuery}".`
                : "Enter keywords above to search posts."}
            </div>
          ) : (
            <div>
              {postItems.map((p) => (
                <PostCard key={p.id} post={p} session={session} />
              ))}
            </div>
          )
        ) : tab === "blogs" ? (
          blogItems.length === 0 ? (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
              {submittedQuery.trim()
                ? `No discoverable blogs matched "${submittedQuery}".`
                : "Enter keywords above to search blogs."}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {blogItems.map((b) => (
                <div
                  key={b.id}
                  style={{ border: "1px solid #c5d0df", padding: "8px", background: "#fcfdff" }}
                >
                  <Link href={`/blog/${encodeURIComponent(b.slug)}`} style={{ fontWeight: 700 }}>
                    {b.title}
                  </Link>
                  <div className="retro-help">
                    by @{b.author.username} in {b.category.name} &middot; {b.estimatedReadMinutes}{" "}
                    min read
                  </div>
                  <p style={{ margin: "4px 0 0", fontSize: "12px" }}>{b.excerpt}</p>
                </div>
              ))}
            </div>
          )
        ) : hashtagItems.length === 0 ? (
          <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
            No active hashtags matched.
          </div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {hashtagItems.map((h) => (
              <Link
                key={h.tag}
                href={`/tags/${encodeURIComponent(h.tag)}`}
                className="retro-hashtag-chip"
              >
                #{h.tag} ({h.usageCount})
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default function SearchPage() {
  return (
    <PublicShell activeNav="search">
      <Suspense
        fallback={
          <section className="retro-panel">
            <div className="retro-panel-body">Loading search...</div>
          </section>
        }
      >
        <SearchDirectoryContent />
      </Suspense>
    </PublicShell>
  );
}
