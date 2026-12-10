"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AuthSessionResponse } from "../../lib/auth-api";
import { socialApi, type CommentItemDto } from "../../lib/social-api";

interface CommentThreadPanelProps {
  targetType: "post" | "blog_entry" | "bulletin" | "community_layout";
  targetId: string;
  session: AuthSessionResponse | null;
  commentsEnabled?: boolean;
  disabledNotice?: string;
}

export function CommentThreadPanel({
  targetType,
  targetId,
  session,
  commentsEnabled = true,
  disabledNotice,
}: CommentThreadPanelProps) {
  const [items, setItems] = useState<CommentItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [newBody, setNewBody] = useState("");
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadComments = useCallback(async () => {
    setLoading(true);
    const res = await socialApi.listComments(targetType, targetId);
    if (res.ok) {
      setItems(res.data.items);
    }
    setLoading(false);
  }, [targetType, targetId]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  async function submitComment(parentCommentId: string | null, bodyText: string) {
    if (!session?.authenticated || !bodyText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await socialApi.createComment(
      { targetType, targetId, parentCommentId, bodyText: bodyText.trim() },
      session.csrfToken ?? null,
    );
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    if (parentCommentId) {
      setReplyBody("");
      setReplyingTo(null);
    } else {
      setNewBody("");
    }
    setStatusMsg(
      res.data.moderationState === "approved"
        ? "Comment posted."
        : `Comment submitted (${res.data.moderationState}).`,
    );
    await loadComments();
  }

  async function handleDelete(commentId: string) {
    if (!session?.authenticated) return;
    const res = await socialApi.deleteComment(commentId, session.csrfToken ?? null);
    if (res.ok) {
      await loadComments();
    } else {
      setErrorMsg(res.error.message);
    }
  }

  async function handleHide(commentId: string) {
    if (!session?.authenticated) return;
    const res = await socialApi.hideComment(commentId, session.csrfToken ?? null);
    if (res.ok) {
      await loadComments();
    } else {
      setErrorMsg(res.error.message);
    }
  }

  async function handleReact(commentId: string) {
    if (!session?.authenticated) return;
    await socialApi.reactComment(commentId, "like", session.csrfToken ?? null);
    await loadComments();
  }

  async function handleReport(commentId: string) {
    if (!session?.authenticated) return;
    const res = await socialApi.reportComment(
      commentId,
      "harassment",
      "Reported from comment thread",
      session.csrfToken ?? null,
    );
    if (res.ok) setStatusMsg("Comment reported to moderation.");
  }

  return (
    <div data-testid="comment-thread-panel">
      {errorMsg && (
        <div className="retro-alert retro-alert-error" role="alert">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="retro-alert retro-alert-info" role="status">
          {statusMsg}
        </div>
      )}

      {!commentsEnabled ? (
        <p className="retro-help">{disabledNotice ?? "Comments are disabled for this item."}</p>
      ) : session?.authenticated ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitComment(null, newBody);
          }}
          style={{ marginBottom: "10px" }}
        >
          <label htmlFor={`comment-input-${targetId}`} className="retro-label">
            Add a Comment
          </label>
          <textarea
            id={`comment-input-${targetId}`}
            className="retro-textarea"
            rows={2}
            maxLength={1500}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder="Write a respectful comment..."
          />
          <div className="retro-actions" style={{ marginTop: "6px" }}>
            <button type="submit" className="retro-btn retro-btn-primary" disabled={busy}>
              {busy ? "Posting..." : "Post Comment"}
            </button>
          </div>
        </form>
      ) : (
        <p className="retro-help">
          <Link href="/login">Sign in</Link> to post a comment.
        </p>
      )}

      {loading ? (
        <p className="retro-help">Loading comments...</p>
      ) : items.length === 0 ? (
        <p className="retro-help">No comments yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {items.map((c) => (
            <div
              key={c.id}
              style={{
                border: "1px solid #d4dce8",
                background: "#fbfcfe",
                padding: "7px 9px",
              }}
              data-comment-depth="0"
            >
              <div style={{ fontSize: "11.5px", marginBottom: "4px" }}>
                <Link
                  href={`/u/${encodeURIComponent(c.author.username)}`}
                  style={{ fontWeight: 700 }}
                >
                  {c.author.displayName}
                </Link>{" "}
                <span className="retro-help">
                  @{c.author.username} &middot; {new Date(c.createdAt).toLocaleString()}
                </span>
              </div>
              <p style={{ margin: "0 0 6px", fontSize: "12px", whiteSpace: "pre-wrap" }}>
                {c.bodyText}
              </p>
              <div className="retro-actions" style={{ fontSize: "11px" }}>
                {session?.authenticated && (
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ padding: "2px 6px", fontSize: "11px" }}
                    onClick={() => void handleReact(c.id)}
                  >
                    Like ({c.reactionsCount})
                  </button>
                )}
                {session?.authenticated && commentsEnabled && (
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ padding: "2px 6px", fontSize: "11px" }}
                    onClick={() => setReplyingTo(replyingTo === c.id ? null : c.id)}
                  >
                    Reply
                  </button>
                )}
                {c.isAuthor && (
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ padding: "2px 6px", fontSize: "11px" }}
                    onClick={() => void handleDelete(c.id)}
                  >
                    Delete
                  </button>
                )}
                {!c.isAuthor && c.canHide && (
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ padding: "2px 6px", fontSize: "11px" }}
                    onClick={() => void handleHide(c.id)}
                  >
                    Hide
                  </button>
                )}
                {session?.authenticated && !c.isAuthor && (
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ padding: "2px 6px", fontSize: "11px" }}
                    onClick={() => void handleReport(c.id)}
                  >
                    Report
                  </button>
                )}
              </div>

              {replyingTo === c.id && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitComment(c.id, replyBody);
                  }}
                  style={{ marginTop: "6px" }}
                >
                  <textarea
                    className="retro-textarea"
                    rows={2}
                    maxLength={1500}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder={`Reply to @${c.author.username}...`}
                  />
                  <div className="retro-actions" style={{ marginTop: "4px" }}>
                    <button
                      type="submit"
                      className="retro-btn retro-btn-primary"
                      style={{ padding: "2px 8px", fontSize: "11px" }}
                      disabled={busy}
                    >
                      Post Reply
                    </button>
                    <button
                      type="button"
                      className="retro-btn"
                      style={{ padding: "2px 8px", fontSize: "11px" }}
                      onClick={() => {
                        setReplyingTo(null);
                        setReplyBody("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Bounded 2-level replies (depth 1 ONLY — strictly no reply-to-reply button) */}
              {c.replies && c.replies.length > 0 && (
                <div className="retro-comment-reply" style={{ marginTop: "8px" }}>
                  {c.replies.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        borderTop: "1px dotted #d4dce8",
                        paddingTop: "6px",
                        marginTop: "6px",
                      }}
                      data-comment-depth="1"
                    >
                      <div style={{ fontSize: "11.5px", marginBottom: "3px" }}>
                        <Link
                          href={`/u/${encodeURIComponent(r.author.username)}`}
                          style={{ fontWeight: 700 }}
                        >
                          {r.author.displayName}
                        </Link>{" "}
                        <span className="retro-help">
                          @{r.author.username} &middot; {new Date(r.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p style={{ margin: "0 0 4px", fontSize: "12px", whiteSpace: "pre-wrap" }}>
                        {r.bodyText}
                      </p>
                      <div className="retro-actions" style={{ fontSize: "11px" }}>
                        {session?.authenticated && (
                          <button
                            type="button"
                            className="retro-btn"
                            style={{ padding: "1px 5px", fontSize: "10.5px" }}
                            onClick={() => void handleReact(r.id)}
                          >
                            Like ({r.reactionsCount})
                          </button>
                        )}
                        {r.isAuthor && (
                          <button
                            type="button"
                            className="retro-btn"
                            style={{ padding: "1px 5px", fontSize: "10.5px" }}
                            onClick={() => void handleDelete(r.id)}
                          >
                            Delete
                          </button>
                        )}
                        {!r.isAuthor && r.canHide && (
                          <button
                            type="button"
                            className="retro-btn"
                            style={{ padding: "1px 5px", fontSize: "10.5px" }}
                            onClick={() => void handleHide(r.id)}
                          >
                            Hide
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
