"use client";

import Link from "next/link";
import { useState } from "react";
import { forumsApi } from "@/lib/forums-api";

export default function ForumSearchPage() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<
    Array<{
      resultType: "topic" | "reply";
      topicId: string;
      replyNumber: number | null;
      forumName: string;
      title: string;
      excerpt: string;
      authorUsername: string;
    }>
  >([]);
  const [searched, setSearched] = useState(false);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    const res = await forumsApi.search({ q: q.trim() });
    setResults(res.results);
    setSearched(true);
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

      {searched && (
        <div className="border-2 border-[#7f9db9] bg-white divide-y divide-[#d8e2ee]">
          {results.length === 0 ? (
            <div className="p-4 text-[#555]">No matching forum posts found.</div>
          ) : (
            results.map((r, i) => (
              <div key={`${r.topicId}-${i}`} className="p-3">
                <div className="text-[11px] text-[#3b557a]">
                  [{r.resultType.toUpperCase()}] in {r.forumName} by @{r.authorUsername}
                </div>
                <Link
                  href={`/forum/topics/${r.topicId}${r.replyNumber ? `#reply-${r.replyNumber}` : ""}`}
                  className="text-sm font-bold text-[#1d3a6d] underline"
                >
                  {r.title}
                </Link>
                <p className="mt-1 text-[#333]">{r.excerpt}</p>
              </div>
            ))
          )}
        </div>
      )}
    </main>
  );
}
