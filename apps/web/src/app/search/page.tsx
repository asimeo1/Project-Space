"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ClassicPagination } from "../../components/ClassicPagination";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { publicApiRequest, type PaginatedMembersResponse } from "../../lib/public-api";

function SearchMembersContent() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const [inputQuery, setInputQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedMembersResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const runSearch = useCallback(async (q: string, p: number) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setData(null);
      return;
    }
    setLoading(true);
    const params = new URLSearchParams({ q: trimmed, page: String(p), limit: "20" });
    const res = await publicApiRequest<PaginatedMembersResponse>(
      `/search/members?${params.toString()}`,
    );
    if (res.ok) setData(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    setInputQuery(initialQuery);
    setSubmittedQuery(initialQuery);
    setPage(1);
  }, [initialQuery]);

  useEffect(() => {
    if (submittedQuery.trim()) {
      void runSearch(submittedQuery, page);
    } else {
      setData(null);
    }
  }, [submittedQuery, page, runSearch]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSubmittedQuery(inputQuery.trim());
  }

  return (
    <section className="retro-panel">
      <div className="retro-panel-header">
        <RetroIcon name="search" size={14} /> Search Members
      </div>
      <div className="retro-panel-body">
        <form onSubmit={handleSubmit} className="retro-actions" style={{ marginBottom: "12px" }}>
          <label htmlFor="member-search-input" className="retro-label" style={{ margin: 0 }}>
            Username or Display Name:
          </label>
          <input
            id="member-search-input"
            type="search"
            className="retro-input"
            style={{ maxWidth: "300px" }}
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            placeholder="e.g., retro_fan"
            maxLength={64}
          />
          <button type="submit" className="retro-btn retro-btn-primary">
            Search
          </button>
        </form>

        <p className="retro-help" style={{ marginBottom: "12px" }}>
          Searches discoverable public/member usernames and display names only. Private, blocked,
          and suspended accounts are never returned.
        </p>

        {loading ? (
          <p role="status" aria-live="polite" style={{ margin: 0 }}>
            Searching members...
          </p>
        ) : !submittedQuery.trim() ? (
          <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
            Enter a username or display name above to find members, or{" "}
            <Link href="/browse">browse the full member directory</Link>.
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
            No discoverable members matched <strong>&ldquo;{submittedQuery}&rdquo;</strong>.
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
  );
}

export default function SearchMembersPage() {
  return (
    <PublicShell activeNav="search">
      <Suspense
        fallback={
          <section className="retro-panel">
            <div className="retro-panel-body">Loading search...</div>
          </section>
        }
      >
        <SearchMembersContent />
      </Suspense>
    </PublicShell>
  );
}
