"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { forumsApi, type ForumTopicSummary } from "@/lib/forums-api";

export default function RecentForumTopicsPage() {
  const [topics, setTopics] = useState<ForumTopicSummary[]>([]);

  useEffect(() => {
    forumsApi
      .getRecent(1)
      .then((r) => setTopics(r.topics))
      .catch(() => {});
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 font-mono text-xs text-[#111]">
      <div className="mb-3 flex items-center justify-between border-2 border-[#1d3a6d] bg-[#1d3a6d] px-3 py-2 text-white">
        <h1 className="text-base font-bold">RECENT FORUM TOPICS</h1>
        <Link href="/forum" className="underline text-[11px]">
          &laquo; Back to Forums
        </Link>
      </div>
      <div className="border-2 border-[#7f9db9] bg-white divide-y divide-[#d8e2ee]">
        {topics.length === 0 ? (
          <div className="p-4 text-[#555]">No recent topics yet.</div>
        ) : (
          topics.map((t) => (
            <div key={t.id} className="flex items-center justify-between p-3">
              <div>
                <Link href={`/forum/topics/${t.id}`} className="font-bold text-[#1d3a6d] underline">
                  {t.title}
                </Link>
                <div className="text-[11px] text-[#555]">
                  in {t.forumName ?? t.forumSlug} by @{t.author?.username ?? "member"}
                </div>
              </div>
              <span className="text-[11px]">{t.repliesCount} replies</span>
            </div>
          ))
        )}
      </div>
    </main>
  );
}
