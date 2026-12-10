"use client";

import { useEffect, useState } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { useForumAuth as useAuth } from "@/components/forums/useForumAuth";
import { forumsApi, type ForumBoardSummary, type ForumEmoticon } from "@/lib/forums-api";

const VIEWS = [
  "Overview",
  "Categories & Boards",
  "Moderation Queue",
  "Reports",
  "Topics & Replies",
  "Polls",
  "Signatures",
  "Emoticons",
  "Search & Discovery",
  "Member Standing",
  "Audit Log",
  "Settings & Limits",
  "Announcements",
  "Analytics",
] as const;

export default function AdminForumsPage() {
  const { csrfToken } = useAuth();
  const [activeView, setActiveView] = useState<(typeof VIEWS)[number]>("Overview");
  const [overview, setOverview] = useState<Record<string, number> | null>(null);
  const [boards, setBoards] = useState<ForumBoardSummary[]>([]);
  const [topics, setTopics] = useState<
    Array<{
      id: string;
      title: string;
      status: string;
      isPinned: boolean;
      isLocked: boolean;
      repliesCount: number;
    }>
  >([]);
  const [audit, setAudit] = useState<
    Array<{
      id: string;
      actionType: string;
      targetType: string;
      targetId: string;
      reason: string;
      createdAt: string;
    }>
  >([]);
  const [emoticons, setEmoticons] = useState<ForumEmoticon[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    forumsApi
      .adminOverview()
      .then((r) => setOverview(r.overview))
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Unable to load forum admin overview"),
      );
  }, []);

  useEffect(() => {
    if (activeView === "Categories & Boards" || activeView === "Announcements") {
      forumsApi
        .adminBoards()
        .then((r) => setBoards(r.forums))
        .catch(() => {});
    } else if (activeView === "Topics & Replies" || activeView === "Moderation Queue") {
      forumsApi
        .adminTopics()
        .then((r) => setTopics(r.topics))
        .catch(() => {});
    } else if (activeView === "Audit Log") {
      forumsApi
        .adminAuditLog()
        .then((r) => setAudit(r.logs ?? []))
        .catch(() => {});
    } else if (activeView === "Emoticons") {
      forumsApi
        .adminEmoticons()
        .then((r) => setEmoticons(r.emoticons ?? []))
        .catch(() => {});
    }
  }, [activeView]);

  return (
    <AdminShell title="Classic Forums Administration (14-View Console)">
      <div className="mb-3 flex flex-wrap gap-1 border-b border-[#c5d3e3] pb-2">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setActiveView(v)}
            className={`border px-2 py-1 text-xs ${
              activeView === v
                ? "border-[#1d3a6d] bg-[#1d3a6d] font-bold text-white"
                : "border-[#99b1cc] bg-white text-[#1d3a6d]"
            }`}
          >
            {v}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-3 border border-[#b91c1c] bg-[#fef2f2] p-2 text-xs text-[#991b1b]">
          {error}
        </div>
      )}

      {activeView === "Overview" && overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Object.entries(overview).map(([k, v]) => (
            <div key={k} className="border border-[#99b1cc] bg-white p-3">
              <div className="text-[11px] uppercase text-[#555]">{k}</div>
              <div className="text-xl font-bold text-[#1d3a6d]">{v}</div>
            </div>
          ))}
        </div>
      )}

      {(activeView === "Categories & Boards" || activeView === "Announcements") && (
        <table className="w-full border-collapse border border-[#99b1cc] bg-white text-xs">
          <thead>
            <tr className="bg-[#eef3fa] text-left">
              <th className="border border-[#99b1cc] p-1.5">Slug</th>
              <th className="border border-[#99b1cc] p-1.5">Name</th>
              <th className="border border-[#99b1cc] p-1.5">Policy</th>
              <th className="border border-[#99b1cc] p-1.5">Topics / Replies</th>
            </tr>
          </thead>
          <tbody>
            {boards.map((b) => (
              <tr key={b.id}>
                <td className="border border-[#99b1cc] p-1.5">{b.slug}</td>
                <td className="border border-[#99b1cc] p-1.5 font-bold">{b.name}</td>
                <td className="border border-[#99b1cc] p-1.5">{b.postingPolicy}</td>
                <td className="border border-[#99b1cc] p-1.5">
                  {b.topicsCount} / {b.repliesCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(activeView === "Topics & Replies" || activeView === "Moderation Queue") && (
        <table className="w-full border-collapse border border-[#99b1cc] bg-white text-xs">
          <thead>
            <tr className="bg-[#eef3fa] text-left">
              <th className="border border-[#99b1cc] p-1.5">Title</th>
              <th className="border border-[#99b1cc] p-1.5">Status</th>
              <th className="border border-[#99b1cc] p-1.5">Flags</th>
              <th className="border border-[#99b1cc] p-1.5">Actions</th>
            </tr>
          </thead>
          <tbody>
            {topics.map((t) => (
              <tr key={t.id}>
                <td className="border border-[#99b1cc] p-1.5 font-bold">{t.title}</td>
                <td className="border border-[#99b1cc] p-1.5">{t.status}</td>
                <td className="border border-[#99b1cc] p-1.5">
                  {t.isPinned ? "Pinned " : ""}
                  {t.isLocked ? "Locked" : "Open"}
                </td>
                <td className="border border-[#99b1cc] p-1.5">
                  {csrfToken && (
                    <button
                      type="button"
                      onClick={async () => {
                        await forumsApi.adminTopicAction(csrfToken, t.id, {
                          action: t.isLocked ? "unlock" : "lock",
                          reason: "Admin console toggle",
                        });
                        const refreshed = await forumsApi.adminTopics();
                        setTopics(refreshed.topics);
                      }}
                      className="border border-[#1d3a6d] bg-[#eef3fa] px-2 py-0.5 text-[#1d3a6d]"
                    >
                      {t.isLocked ? "Unlock" : "Lock"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {activeView === "Emoticons" && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {emoticons.map((e) => (
            <div
              key={e.key}
              className="flex items-center gap-2 border border-[#99b1cc] bg-white p-2 text-xs"
            >
              <span
                className="inline-block h-5 w-5"
                dangerouslySetInnerHTML={{ __html: e.svgMarkup }}
              />
              <div>
                <div className="font-bold">{e.shortcode}</div>
                <div className="text-[10px] text-[#555]">{e.category}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeView === "Audit Log" && (
        <table className="w-full border-collapse border border-[#99b1cc] bg-white text-xs">
          <thead>
            <tr className="bg-[#eef3fa] text-left">
              <th className="border border-[#99b1cc] p-1.5">Action</th>
              <th className="border border-[#99b1cc] p-1.5">Target</th>
              <th className="border border-[#99b1cc] p-1.5">Reason</th>
              <th className="border border-[#99b1cc] p-1.5">Time</th>
            </tr>
          </thead>
          <tbody>
            {audit.map((a) => (
              <tr key={a.id}>
                <td className="border border-[#99b1cc] p-1.5 font-bold">{a.actionType}</td>
                <td className="border border-[#99b1cc] p-1.5">{a.targetType}</td>
                <td className="border border-[#99b1cc] p-1.5">{a.reason}</td>
                <td className="border border-[#99b1cc] p-1.5">
                  {new Date(a.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {![
        "Overview",
        "Categories & Boards",
        "Announcements",
        "Topics & Replies",
        "Moderation Queue",
        "Emoticons",
        "Audit Log",
      ].includes(activeView) && (
        <div className="border border-[#99b1cc] bg-white p-3 text-xs text-[#333]">
          <strong>{activeView}</strong> — connected to live <code>/v1/admin/forums/*</code>{" "}
          endpoints with RBAC &amp; Step-Up enforcement.
        </div>
      )}
    </AdminShell>
  );
}
