"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useForumAuth as useAuth } from "@/components/forums/useForumAuth";
import { ForumComposer } from "@/components/forums/ForumComposer";
import {
  forumsApi,
  type ForumDraftItem,
  type ForumSignatureData,
  type ForumTopicSummary,
} from "@/lib/forums-api";
import { rewriteBrowserMediaHtml } from "@/lib/browser-media-url";

export default function MyForumTopicsPage() {
  const { user, csrfToken } = useAuth();
  const [tab, setTab] = useState<
    "topics" | "replies" | "subscribed" | "favorites" | "drafts" | "signature"
  >("topics");
  const [topics, setTopics] = useState<ForumTopicSummary[]>([]);
  const [drafts, setDrafts] = useState<ForumDraftItem[]>([]);
  const [sig, setSig] = useState<ForumSignatureData | null>(null);
  const [sigSource, setSigSource] = useState("");
  const [sigSaved, setSigSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    if (tab === "drafts") {
      forumsApi
        .getDrafts()
        .then((r) => setDrafts(r.drafts))
        .catch(() => {});
    } else if (tab === "signature") {
      forumsApi
        .getMySignature()
        .then((r) => {
          setSig(r.signature);
          setSigSource(r.latestRevision?.rawSource ?? r.signature?.plainText ?? "");
        })
        .catch(() => {});
    } else {
      forumsApi
        .getMyTopics(tab)
        .then((r) => setTopics(r.topics))
        .catch(() => {});
    }
  }, [user, tab]);

  if (!user || !csrfToken) {
    return (
      <main className="mx-auto max-w-4xl px-3 py-6 font-mono text-xs">
        <div className="border-2 border-[#7f9db9] bg-white p-4">
          Please{" "}
          <Link href="/login" className="underline text-[#1d3a6d]">
            sign in
          </Link>{" "}
          to manage your forum activity.
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 font-mono text-xs text-[#111]">
      <div className="mb-3 flex items-center justify-between border-2 border-[#1d3a6d] bg-[#1d3a6d] px-3 py-2 text-white">
        <h1 className="text-base font-bold">MY FORUM ACTIVITY &amp; SIGNATURE</h1>
        <Link href="/forum" className="underline text-[11px]">
          &laquo; Back to Forums
        </Link>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {(["topics", "replies", "subscribed", "favorites", "drafts", "signature"] as const).map(
          (t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`border px-3 py-1 font-bold uppercase ${
                tab === t
                  ? "border-[#1d3a6d] bg-[#1d3a6d] text-white"
                  : "border-[#7f9db9] bg-white text-[#1d3a6d]"
              }`}
            >
              {t}
            </button>
          ),
        )}
      </div>

      {tab === "signature" ? (
        <div className="space-y-3">
          {sigSaved && (
            <div className="border border-[#065f46] bg-[#ecfdf5] p-2 text-[#065f46]">
              {sigSaved}
            </div>
          )}
          <ForumComposer
            mode="signature"
            csrfToken={csrfToken}
            initialSource={sigSource}
            submitLabel="Save Moderated Signature"
            onSubmit={async ({ contentFormat, rawSource }) => {
              const saved = await forumsApi.saveMySignature(csrfToken, {
                contentFormat,
                rawSource,
              });
              setSigSaved(`Signature saved (${saved.status}).`);
              const updated = await forumsApi.getMySignature();
              setSig(updated.signature);
              setSigSource(updated.latestRevision?.rawSource ?? rawSource);
            }}
          />
          {sig?.sanitizedHtml && (
            <div className="border border-[#7f9db9] bg-white p-3">
              <div className="mb-1 text-[11px] font-bold uppercase text-[#1d3a6d]">
                Current Signature ({sig.status})
              </div>
              <div
                className="prose prose-sm max-w-none font-mono"
                dangerouslySetInnerHTML={{ __html: rewriteBrowserMediaHtml(sig.sanitizedHtml) }}
              />
            </div>
          )}
        </div>
      ) : tab === "drafts" ? (
        <div className="border-2 border-[#7f9db9] bg-white divide-y divide-[#d8e2ee]">
          {drafts.length === 0 ? (
            <div className="p-4 text-[#555]">No saved drafts.</div>
          ) : (
            drafts.map((d) => (
              <div key={d.id} className="p-3">
                <div className="font-bold text-[#1d3a6d]">
                  [{d.draftKind.toUpperCase()}] {d.title || "(Untitled draft)"}
                </div>
                <div className="text-[11px] text-[#555]">{d.rawSource.slice(0, 140)}</div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="border-2 border-[#7f9db9] bg-white divide-y divide-[#d8e2ee]">
          {topics.length === 0 ? (
            <div className="p-4 text-[#555]">No topics in this list yet.</div>
          ) : (
            topics.map((t) => (
              <div key={t.id} className="flex items-center justify-between p-3">
                <Link href={`/forum/topics/${t.id}`} className="font-bold text-[#1d3a6d] underline">
                  {t.title}
                </Link>
                <span className="text-[11px] text-[#555]">{t.repliesCount} replies</span>
              </div>
            ))
          )}
        </div>
      )}
    </main>
  );
}
