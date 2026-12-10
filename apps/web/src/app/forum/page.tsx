"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { forumsApi, type ForumIndexGroup } from "@/lib/forums-api";

export default function ForumIndexPage() {
  const [groups, setGroups] = useState<ForumIndexGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    forumsApi
      .getIndex()
      .then((res) => setGroups(res.groups))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load forums"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 font-mono text-xs text-[#111]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-2 border-[#1d3a6d] bg-[#1d3a6d] px-3 py-2 text-white">
        <div>
          <h1 className="text-base font-bold tracking-wide">CLASSIC FORUMS</h1>
          <p className="text-[11px] text-[#dbe7ff]">
            Community discussion boards — clean early-2000s Courier New bulletin board
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-[11px]">
          <Link
            href="/forum/recent"
            className="border border-white/60 bg-white/10 px-2 py-1 hover:bg-white/20"
          >
            Recent Topics
          </Link>
          <Link
            href="/forum/unanswered"
            className="border border-white/60 bg-white/10 px-2 py-1 hover:bg-white/20"
          >
            Unanswered
          </Link>
          <Link
            href="/forum/search"
            className="border border-white/60 bg-white/10 px-2 py-1 hover:bg-white/20"
          >
            Search Forums
          </Link>
          <Link
            href="/forum/my-topics"
            className="border border-white/60 bg-white/10 px-2 py-1 hover:bg-white/20"
          >
            My Topics &amp; Signature
          </Link>
        </nav>
      </div>

      {loading && (
        <div className="border border-[#7f9db9] bg-white p-4">Loading forum boards...</div>
      )}
      {error && (
        <div className="border border-[#b91c1c] bg-[#fef2f2] p-3 text-[#991b1b]">{error}</div>
      )}

      {!loading &&
        groups.map((group) => (
          <section key={group.id} className="mb-4 border-2 border-[#7f9db9] bg-white">
            <header className="border-b-2 border-[#7f9db9] bg-[#d9e5f5] px-3 py-1.5">
              <h2 className="text-sm font-bold uppercase text-[#1d3a6d]">{group.name}</h2>
              {group.description && (
                <p className="text-[11px] text-[#3b557a]">{group.description}</p>
              )}
            </header>
            <div className="divide-y divide-[#d8e2ee]">
              {group.forums.map((board) => (
                <div
                  key={board.id}
                  className="grid grid-cols-1 gap-2 px-3 py-2 hover:bg-[#f4f8ff] sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-7">
                    <Link
                      href={`/forum/${board.slug}`}
                      className="text-sm font-bold text-[#1d3a6d] underline hover:text-[#b45309]"
                    >
                      {board.name}
                    </Link>
                    {board.isStaffOnlyTopics && (
                      <span className="ml-2 border border-[#1d3a6d] bg-[#e5eef9] px-1 text-[10px] font-bold uppercase text-[#1d3a6d]">
                        Staff Topics
                      </span>
                    )}
                    <p className="mt-0.5 text-[11px] text-[#444]">{board.description}</p>
                  </div>
                  <div className="flex gap-4 text-[11px] text-[#333] sm:col-span-2 sm:justify-center">
                    <span>
                      <strong>{board.topicsCount}</strong> topics
                    </span>
                    <span>
                      <strong>{board.repliesCount}</strong> replies
                    </span>
                  </div>
                  <div className="text-[11px] text-[#555] sm:col-span-3 sm:text-right">
                    {board.lastActivityAt
                      ? `Last post: ${new Date(board.lastActivityAt).toLocaleDateString()}`
                      : "No topics yet"}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
    </main>
  );
}
