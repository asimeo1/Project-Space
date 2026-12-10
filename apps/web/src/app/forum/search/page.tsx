"use client";

import Link from "next/link";
import { useState } from "react";
import { forumsApi, type ForumSearchReplyHit, type ForumTopicSummary } from "@/lib/forums-api";

export default function ForumSearchPage() {
  const [q, setQ] = useState("");
  const [topics, setTopics] = useState<ForumTopicSummary[]>([]);
  const [replies, setReplies] = useState<ForumSearchReplyHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setError(null);
    try {
      const res = await forumsApi.search({ q: q.trim() });
      setTopics(res.topics ?? []);
      setReplies(res.replies ?? []);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 font-mono text-xs text-[#111]">
      <div className="mb-3 flex items-center justify-between border-2 border-[#1d3a6d] bg-[#1d3a6d] px-3 py-2 text-white">
        <h1 className="text-base font-bold">SEARCH CLASSIC FORUMS</h1>
        <Link href="/forum" className="underline text-[11px]">
          &laquo; Back to Forums
        </Link>
      </div>

      <form
        onSubmit={handleSearch}
        className="mb-4 flex gap-2 border-2 border-[#7f9db9] bg-[#f4f7fb] p-3"
      >
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search topics and replies..."
          className="flex-1 border border-[#7f9db9] bg-white px-2 py-1 font-mono text-sm"
        />
        <button
          type="submit"
          className="border-2 border-[#1d3a6d] bg-[#1d3a6d] px-4 py-1 font-bold text-white"
        >
          Search
        </button>
      </form>

      {error && (
        <div className="mb-3 border border-[#b91c1c] bg-[#fef2f2] p-2 text-[#991b1b]">{error}</div>
      )}

      {searched && (
        <div className="border-2 border-[#7f9db9] bg-white divide-y divide-[#d8e2ee]">
          {topics.length === 0 && replies.length === 0 ? (
            <div className="p-4 text-[#555]">No matching forum posts found.</div>
          ) : (
            <>
              {topics.map((t) => (
                <div key={`topic-${t.id}`} className="p-3">
                  <div className="text-[11px] text-[#3b557a]">
                    [TOPIC] in {t.forumName ?? t.forumSlug ?? "forum"} by @
                    {t.author?.username ?? "member"}
                  </div>
                  <Link
                    href={`/forum/topics/${t.id}`}
                    className="text-sm font-bold text-[#1d3a6d] underline"
                  >
                    {t.title}
                  </Link>
                </div>
              ))}
              {replies.map((r) => (
                <div key={`reply-${r.id}`} className="p-3">
                  <div className="text-[11px] text-[#3b557a]">
                    [REPLY #{r.replyNumber}] in {r.forumSlug} by @{r.authorUsername}
                  </div>
                  <Link
                    href={`/forum/topics/${r.topicId}#reply-${r.replyNumber}`}
                    className="text-sm font-bold text-[#1d3a6d] underline"
                  >
                    {r.topicTitle}
                  </Link>
                  <p className="mt-1 text-[#333]">{r.excerpt}</p>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </main>
  );
}
