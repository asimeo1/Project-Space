"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForumAuth as useAuth } from "@/components/forums/useForumAuth";
import { forumsApi, type ForumBoardSummary, type ForumTopicSummary } from "@/lib/forums-api";

export default function ForumBoardPage() {
  const params = useParams<{ forumSlug: string }>();
  const searchParams = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const { user, csrfToken } = useAuth();

  const [forum, setForum] = useState<ForumBoardSummary | null>(null);
  const [groupName, setGroupName] = useState<string>("");
  const [topics, setTopics] = useState<ForumTopicSummary[]>([]);
  const [canCreateTopic, setCanCreateTopic] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    forumsApi
      .getBoard(params.forumSlug, page)
      .then((res) => {
        setForum(res.forum);
        setGroupName(res.group?.name ?? "");
        setTopics(res.topics);
        setCanCreateTopic(Boolean(res.forum.canCreateTopic));
        setIsSubscribed(Boolean(res.forum.isSubscribed));
        setTotalPages(res.pagination.totalPages);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load forum"))
      .finally(() => setLoading(false));
  }, [params.forumSlug, page]);

  async function toggleSubscribe() {
    if (!csrfToken || !forum) return;
    await forumsApi.toggleBoardSubscription(csrfToken, forum.slug, !isSubscribed);
    setIsSubscribed((s) => !s);
  }

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 font-mono text-xs text-[#111]">
      <div className="mb-2 text-[11px] text-[#3b557a]">
        <Link href="/forum" className="underline hover:text-[#1d3a6d]">
          Forums
        </Link>
        {groupName && <> &raquo; {groupName}</>}
        {forum && (
          <>
            {" "}
            &raquo; <strong>{forum.name}</strong>
          </>
        )}
      </div>

      {loading && <div className="border border-[#7f9db9] bg-white p-4">Loading board...</div>}
      {error && (
        <div className="border border-[#b91c1c] bg-[#fef2f2] p-3 text-[#991b1b]">{error}</div>
      )}

      {forum && (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-2 border-[#1d3a6d] bg-[#d9e5f5] p-3">
            <div>
              <h1 className="text-base font-bold text-[#1d3a6d]">{forum.name}</h1>
              <p className="text-[11px] text-[#333]">{forum.description}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {user && (
                <button
                  type="button"
                  onClick={toggleSubscribe}
                  className="border border-[#1d3a6d] bg-white px-3 py-1 font-bold text-[#1d3a6d] hover:bg-[#eef4fc]"
                >
                  {isSubscribed ? "Unsubscribe Board" : "Subscribe Board"}
                </button>
              )}
              {canCreateTopic && (
                <Link
                  href={`/forum/${forum.slug}/new`}
                  className="border-2 border-[#1d3a6d] bg-[#1d3a6d] px-3 py-1 font-bold text-white hover:bg-[#2a4f91]"
                >
                  + New Topic
                </Link>
              )}
            </div>
          </div>

          {forum.safetyNotice && (
            <div className="mb-3 border-2 border-[#b45309] bg-[#fffbeb] p-2.5 text-[#92400e]">
              <strong>Safety Notice:</strong> {forum.safetyNotice}
            </div>
          )}

          <div className="border-2 border-[#7f9db9] bg-white">
            <div className="hidden grid-cols-12 border-b-2 border-[#7f9db9] bg-[#eef3fa] px-3 py-1.5 font-bold uppercase text-[#1d3a6d] sm:grid">
              <div className="col-span-7">Topic</div>
              <div className="col-span-2 text-center">Replies / Views</div>
              <div className="col-span-3 text-right">Last Activity</div>
            </div>
            {topics.length === 0 ? (
              <div className="p-4 text-center text-[#555]">No topics in this board yet.</div>
            ) : (
              <div className="divide-y divide-[#d8e2ee]">
                {topics.map((t) => (
                  <div
                    key={t.id}
                    className="grid grid-cols-1 gap-1 px-3 py-2 hover:bg-[#f4f8ff] sm:grid-cols-12 sm:items-center"
                  >
                    <div className="sm:col-span-7">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {t.isAnnouncement && (
                          <span className="border border-[#991b1b] bg-[#fee2e2] px-1 text-[10px] font-bold uppercase text-[#991b1b]">
                            Announcement
                          </span>
                        )}
                        {t.isPinned && (
                          <span className="border border-[#1d3a6d] bg-[#e5eef9] px-1 text-[10px] font-bold uppercase text-[#1d3a6d]">
                            Pinned
                          </span>
                        )}
                        {t.hasPoll && (
                          <span className="border border-[#065f46] bg-[#d1fae5] px-1 text-[10px] font-bold uppercase text-[#065f46]">
                            Poll
                          </span>
                        )}
                        {t.isLocked && (
                          <span className="border border-[#555] bg-[#eee] px-1 text-[10px] font-bold uppercase text-[#333]">
                            Locked
                          </span>
                        )}
                        <Link
                          href={`/forum/topics/${t.id}`}
                          className="text-sm font-bold text-[#1d3a6d] underline hover:text-[#b45309]"
                        >
                          {t.title}
                        </Link>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#555]">
                        Started by{" "}
                        <strong>{t.author ? `@${t.author.username}` : "Deleted member"}</strong> on{" "}
                        {new Date(t.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="text-[11px] text-[#333] sm:col-span-2 sm:text-center">
                      <strong>{t.repliesCount}</strong> / {t.viewsCount}
                    </div>
                    <div className="text-[11px] text-[#555] sm:col-span-3 sm:text-right">
                      {new Date(t.lastActivityAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {totalPages > 1 && (
            <div className="mt-3 flex items-center justify-center gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <Link
                  key={p}
                  href={`/forum/${forum.slug}?page=${p}`}
                  className={`border px-2 py-0.5 ${
                    p === page
                      ? "border-[#1d3a6d] bg-[#1d3a6d] font-bold text-white"
                      : "border-[#7f9db9] bg-white text-[#1d3a6d]"
                  }`}
                >
                  {p}
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
