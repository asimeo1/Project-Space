"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useForumAuth as useAuth } from "@/components/forums/useForumAuth";
import { ForumComposer } from "@/components/forums/ForumComposer";
import { forumsApi, type ForumReplyItem, type ForumThreadResponse } from "@/lib/forums-api";
import { rewriteBrowserMediaHtml } from "@/lib/browser-media-url";

export default function ForumTopicPage() {
  const params = useParams<{ topicId: string }>();
  const searchParams = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const { user, csrfToken } = useAuth();

  const [thread, setThread] = useState<ForumThreadResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPollOpts, setSelectedPollOpts] = useState<string[]>([]);
  const [replyDraft, setReplyDraft] = useState("");
  const [pendingQuotes, setPendingQuotes] = useState<
    Array<{
      sourceType: "topic" | "reply";
      sourceId: string;
      excerptText: string;
      quoteDepth?: number;
    }>
  >([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadThread = useCallback(() => {
    setLoading(true);
    forumsApi
      .getTopic(params.topicId, page)
      .then((res) => setThread(res))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load topic"))
      .finally(() => setLoading(false));
  }, [params.topicId, page]);

  useEffect(() => {
    loadThread();
  }, [loadThread]);

  function quoteReply(reply: ForumReplyItem) {
    const author = reply.author?.username ?? "member";
    const snippet = (reply.plainText ?? "").slice(0, 220);
    setPendingQuotes((prev) => [
      ...prev,
      { sourceType: "reply", sourceId: reply.id, excerptText: snippet, quoteDepth: 1 },
    ]);
    setReplyDraft((prev) => `${prev}[quote="${author}" reply="${reply.id}"]${snippet}[/quote]\n`);
  }

  async function handleVotePoll() {
    if (!csrfToken || !thread || selectedPollOpts.length === 0) return;
    setActionError(null);
    try {
      await forumsApi.votePoll(csrfToken, thread.topic.id, selectedPollOpts);
      setStatusMsg("Your vote has been recorded.");
      loadThread();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Failed to cast vote");
    }
  }

  async function handleDeleteReply(replyId: string) {
    if (!csrfToken) return;
    setActionError(null);
    try {
      await forumsApi.deleteReply(csrfToken, replyId);
      loadThread();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Failed to delete reply");
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 font-mono text-xs text-[#111]">
      {loading && <div className="border border-[#7f9db9] bg-white p-4">Loading topic...</div>}
      {error && (
        <div className="border border-[#b91c1c] bg-[#fef2f2] p-3 text-[#991b1b]">{error}</div>
      )}

      {thread && (
        <>
          <div className="mb-2 text-[11px] text-[#3b557a]">
            <Link href="/forum" className="underline">
              Forums
            </Link>{" "}
            &raquo;{" "}
            <Link href={`/forum/${thread.forum.slug}`} className="underline">
              {thread.forum.name}
            </Link>{" "}
            &raquo; <strong>{thread.topic.title}</strong>
          </div>

          <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-2 border-[#1d3a6d] bg-[#1d3a6d] px-3 py-2 text-white">
            <div>
              <h1 className="text-base font-bold">{thread.topic.title}</h1>
              <div className="text-[11px] text-[#dbe7ff]">
                {thread.topic.isLocked ? "LOCKED THREAD | " : ""}
                {thread.topic.repliesCount} replies | {thread.topic.viewsCount} views
              </div>
            </div>
            {user && csrfToken && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={async () => {
                    await forumsApi.toggleTopicSubscription(
                      csrfToken,
                      thread.topic.id,
                      !thread.topic.isSubscribed,
                    );
                    loadThread();
                  }}
                  className="border border-white/60 bg-white/10 px-2 py-0.5 hover:bg-white/20"
                >
                  {thread.topic.isSubscribed ? "Unsubscribe" : "Subscribe"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await forumsApi.toggleTopicFavorite(
                      csrfToken,
                      thread.topic.id,
                      !thread.topic.isFavorited,
                    );
                    loadThread();
                  }}
                  className="border border-white/60 bg-white/10 px-2 py-0.5 hover:bg-white/20"
                >
                  {thread.topic.isFavorited ? "Unfavorite" : "Favorite"}
                </button>
              </div>
            )}
          </header>

          {statusMsg && (
            <div className="mb-3 border border-[#065f46] bg-[#ecfdf5] p-2 text-[#065f46]">
              {statusMsg}
            </div>
          )}
          {actionError && (
            <div className="mb-3 border border-[#b91c1c] bg-[#fef2f2] p-2 text-[#991b1b]">
              {actionError}
            </div>
          )}

          {thread.poll && (
            <section className="mb-3 border-2 border-[#7f9db9] bg-[#f8fbff] p-3">
              <h2 className="mb-2 text-sm font-bold text-[#1d3a6d]">
                POLL: {thread.poll.question} ({thread.poll.totalVotes} votes)
              </h2>
              <div className="space-y-1.5">
                {thread.poll.options.map((opt) => {
                  const pct =
                    thread.poll!.totalVotes > 0
                      ? Math.round((opt.votesCount / thread.poll!.totalVotes) * 100)
                      : 0;
                  const checked = selectedPollOpts.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className="flex items-center justify-between gap-2 border border-[#d8e2ee] bg-white px-2 py-1"
                    >
                      <span className="flex items-center gap-2">
                        {user &&
                          !thread.poll!.isClosed &&
                          thread.poll!.viewerVotedOptionIds.length === 0 && (
                            <input
                              type={thread.poll!.allowMultiple ? "checkbox" : "radio"}
                              name="forum-poll-vote"
                              checked={checked}
                              onChange={() =>
                                setSelectedPollOpts((prev) =>
                                  thread.poll!.allowMultiple
                                    ? checked
                                      ? prev.filter((id) => id !== opt.id)
                                      : [...prev, opt.id]
                                    : [opt.id],
                                )
                              }
                            />
                          )}
                        <span>{opt.label}</span>
                      </span>
                      <span className="text-[11px] font-bold text-[#1d3a6d]">
                        {opt.votesCount} ({pct}%)
                      </span>
                    </label>
                  );
                })}
              </div>
              {user && !thread.poll.isClosed && thread.poll.viewerVotedOptionIds.length === 0 && (
                <button
                  type="button"
                  onClick={handleVotePoll}
                  className="mt-2 border border-[#1d3a6d] bg-[#1d3a6d] px-3 py-1 font-bold text-white"
                >
                  Cast Vote
                </button>
              )}
            </section>
          )}

          {/* Original Post */}
          {page === 1 && (
            <article className="mb-3 grid grid-cols-1 border-2 border-[#7f9db9] bg-white sm:grid-cols-12">
              <aside className="border-b border-[#d8e2ee] bg-[#eef3fa] p-3 sm:col-span-3 sm:border-b-0 sm:border-r">
                <div className="font-bold text-[#1d3a6d]">
                  {thread.topic.author ? thread.topic.author.displayName : "Deleted member"}
                </div>
                {thread.topic.author && (
                  <div className="text-[11px] text-[#555]">
                    @{thread.topic.author.username}
                    {thread.topic.author.staffBadge && (
                      <span className="ml-1 border border-[#1d3a6d] bg-white px-1 text-[10px] font-bold text-[#1d3a6d]">
                        {thread.topic.author.staffBadge}
                      </span>
                    )}
                    <div>Posts: {thread.topic.author.forumPostCount}</div>
                  </div>
                )}
              </aside>
              <div className="p-3 sm:col-span-9">
                <div className="mb-2 border-b border-[#e2e8f0] pb-1 text-[11px] text-[#666]">
                  Posted {new Date(thread.topic.createdAt).toLocaleString()} | #OP
                </div>
                <div
                  className="prose prose-sm max-w-none font-mono"
                  dangerouslySetInnerHTML={{
                    __html: rewriteBrowserMediaHtml(thread.topic.sanitizedHtml),
                  }}
                />
                {thread.topic.author?.signatureHtml && (
                  <div
                    className="mt-3 border-t border-dashed border-[#c5d3e3] pt-2 text-[11px] text-[#444]"
                    dangerouslySetInnerHTML={{
                      __html: rewriteBrowserMediaHtml(thread.topic.author.signatureHtml),
                    }}
                  />
                )}
              </div>
            </article>
          )}

          {/* Replies */}
          <div className="space-y-3">
            {thread.replies.map((reply) => (
              <article
                key={reply.id}
                id={`reply-${reply.replyNumber}`}
                className="grid grid-cols-1 border-2 border-[#7f9db9] bg-white sm:grid-cols-12"
              >
                <aside className="border-b border-[#d8e2ee] bg-[#eef3fa] p-3 sm:col-span-3 sm:border-b-0 sm:border-r">
                  <div className="font-bold text-[#1d3a6d]">
                    {reply.author ? reply.author.displayName : "Hidden / Deleted"}
                  </div>
                  {reply.author && (
                    <div className="text-[11px] text-[#555]">
                      @{reply.author.username}
                      <div>Posts: {reply.author.forumPostCount}</div>
                    </div>
                  )}
                </aside>
                <div className="p-3 sm:col-span-9">
                  <div className="mb-2 flex items-center justify-between border-b border-[#e2e8f0] pb-1 text-[11px] text-[#666]">
                    <span>
                      #{reply.replyNumber} | {new Date(reply.createdAt).toLocaleString()}
                    </span>
                    <div className="flex gap-2">
                      {user && !thread.topic.isLocked && reply.status === "published" && (
                        <button
                          type="button"
                          onClick={() => quoteReply(reply)}
                          className="underline text-[#1d3a6d]"
                        >
                          Quote
                        </button>
                      )}
                      {reply.canDelete && reply.status === "published" && (
                        <button
                          type="button"
                          onClick={() => handleDeleteReply(reply.id)}
                          className="underline text-[#991b1b]"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {reply.hiddenPlaceholder ? (
                    <div className="italic text-[#666]">{reply.hiddenPlaceholder}</div>
                  ) : (
                    <div
                      className="prose prose-sm max-w-none font-mono"
                      dangerouslySetInnerHTML={{
                        __html: rewriteBrowserMediaHtml(reply.sanitizedHtml ?? ""),
                      }}
                    />
                  )}
                  {reply.author?.signatureHtml && (
                    <div
                      className="mt-3 border-t border-dashed border-[#c5d3e3] pt-2 text-[11px] text-[#444]"
                      dangerouslySetInnerHTML={{
                        __html: rewriteBrowserMediaHtml(reply.author.signatureHtml),
                      }}
                    />
                  )}
                </div>
              </article>
            ))}
          </div>

          {/* Pagination */}
          {thread.pagination.totalPages > 1 && (
            <div className="my-3 flex items-center justify-center gap-1">
              {Array.from({ length: thread.pagination.totalPages }, (_, i) => i + 1).map((p) => (
                <Link
                  key={p}
                  href={`/forum/topics/${thread.topic.id}?page=${p}`}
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

          {/* Quick Reply */}
          <section className="mt-4">
            {thread.topic.isLocked ? (
              <div className="border-2 border-[#7f9db9] bg-[#f3f4f6] p-3 text-center font-bold text-[#444]">
                This topic is locked. New replies are disabled.
              </div>
            ) : user && csrfToken ? (
              <>
                <h2 className="mb-2 text-sm font-bold uppercase text-[#1d3a6d]">Quick Reply</h2>
                <ForumComposer
                  mode="reply"
                  csrfToken={csrfToken}
                  initialSource={replyDraft}
                  submitLabel="Post Reply"
                  onSubmit={async ({ contentFormat, rawSource }) => {
                    await forumsApi.createReply(csrfToken, thread.topic.id, {
                      contentFormat,
                      rawSource,
                      quotes: pendingQuotes.length > 0 ? pendingQuotes : undefined,
                    });
                    setReplyDraft("");
                    setPendingQuotes([]);
                    loadThread();
                  }}
                />
              </>
            ) : (
              <div className="border border-[#7f9db9] bg-white p-3 text-center">
                <Link href="/login" className="font-bold text-[#1d3a6d] underline">
                  Sign in to post a reply
                </Link>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
