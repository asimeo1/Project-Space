"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  phase8Api,
  type ConversationListItem,
  type ConversationMessageItem,
} from "@/lib/phase8-api";

const RETRO_EMOTICONS = [":)", ":(", ";)", ":D", ":P", "<3", "B)", ":wave:"];

export default function MailThreadPage() {
  const params = useParams<{ conversationId: string }>();
  const router = useRouter();
  const conversationId = params.conversationId;

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [conversation, setConversation] = useState<ConversationListItem | null>(null);
  const [messages, setMessages] = useState<ConversationMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyBody, setReplyBody] = useState("");
  const [sending, setSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ConversationMessageItem[] | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] = useState("harassment_or_abuse");
  const [reportReason, setReportReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadThread = useCallback(
    async (csrfToken: string | null) => {
      setLoading(true);
      setError(null);
      const res = await phase8Api.getMailThread(conversationId);
      if (res.ok) {
        setConversation(res.data.conversation);
        setMessages(res.data.messages);
        const maxSeq = res.data.messages.reduce((m, item) => Math.max(m, item.seq), 0);
        if (csrfToken && maxSeq > 0) {
          void phase8Api.markMailRead(conversationId, { readSeq: maxSeq }, csrfToken);
        }
      } else {
        setError(res.error.message);
      }
      setLoading(false);
    },
    [conversationId],
  );

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setSession(res.data);
        if (res.data.authenticated) {
          void loadThread(res.data.csrfToken ?? null);
        } else {
          setLoading(false);
        }
      } else {
        setLoading(false);
      }
    });
  }, [loadThread]);

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken || !replyBody.trim()) return;
    setSending(true);
    setError(null);
    const res = await phase8Api.replyMail(
      conversationId,
      {
        body: replyBody,
        clientIdempotencyKey: `reply-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
      session.csrfToken,
    );
    setSending(false);
    if (res.ok) {
      setReplyBody("");
      setNotice(
        res.data.moderationStatus === "approved"
          ? "Reply sent."
          : "Reply received — pending safety check before recipient delivery.",
      );
      await loadThread(session.csrfToken);
    } else {
      setError(res.error.message);
    }
  }

  async function handleFolderAction(
    action: "archive" | "unarchive" | "accept_request" | "decline_request",
  ) {
    if (!session?.csrfToken) return;
    const res = await phase8Api.updateMailFolder(conversationId, action, session.csrfToken);
    if (res.ok) {
      setNotice(`Thread updated (${action.replace("_", " ")}).`);
      await loadThread(session.csrfToken);
    } else {
      setError(res.error.message);
    }
  }

  async function handleMarkUnread() {
    if (!session?.csrfToken) return;
    const res = await phase8Api.markMailRead(
      conversationId,
      { markUnread: true },
      session.csrfToken,
    );
    if (res.ok) {
      setNotice("Marked thread as unread.");
    }
  }

  async function handleDeleteMyCopy() {
    if (!session?.csrfToken) return;
    const res = await phase8Api.deleteMyMailCopy(conversationId, session.csrfToken);
    setShowDeleteConfirm(false);
    if (res.ok) {
      router.push("/messages");
    } else {
      setError(res.error.message);
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await phase8Api.searchConversationMessages(conversationId, searchQuery.trim());
    if (res.ok) {
      setSearchResults(res.data.items);
    } else {
      setError(res.error.message);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    const res = await phase8Api.reportMessaging(
      {
        resourceType: "conversation",
        conversationId,
        category: reportCategory,
        reasonText: reportReason.trim(),
      },
      session.csrfToken,
    );
    if (res.ok) {
      setShowReportModal(false);
      setReportReason("");
      setNotice(`Confidential report submitted (Case ${res.data.caseRef}).`);
    } else {
      setError(res.error.message);
    }
  }

  const displayedMessages = searchResults ?? messages;

  return (
    <PublicShell activeNav="messages" sessionOverride={session} onSessionChange={setSession}>
      <section
        className="retro-panel"
        style={{ fontFamily: "'Courier New', Courier, monospace" }}
        aria-label="Private Mail Thread"
      >
        <div
          className="retro-panel-header"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <span>Private Mail: {conversation?.subject || "Thread"}</span>
          <Link href="/messages" className="retro-btn" style={{ textDecoration: "none" }}>
            &laquo; Back to Mail Center
          </Link>
        </div>

        <div className="retro-panel-body">
          {error && <div className="retro-alert retro-alert-error">{error}</div>}
          {notice && <div className="retro-alert retro-alert-info">{notice}</div>}

          {loading ? (
            <p className="retro-help">Loading private mail thread...</p>
          ) : !conversation ? (
            <p className="retro-help">Thread not available.</p>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  gap: "6px",
                  flexWrap: "wrap",
                  marginBottom: "10px",
                  alignItems: "center",
                }}
              >
                {conversation.requestState === "pending" && (
                  <>
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      onClick={() => void handleFolderAction("accept_request")}
                    >
                      Accept Message Request
                    </button>
                    <button
                      type="button"
                      className="retro-btn retro-btn-danger"
                      onClick={() => void handleFolderAction("decline_request")}
                    >
                      Decline Request
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="retro-btn"
                  onClick={() =>
                    void handleFolderAction(
                      conversation.folder === "archived" ? "unarchive" : "archive",
                    )
                  }
                >
                  {conversation.folder === "archived" ? "Unarchive" : "Archive"}
                </button>
                <button type="button" className="retro-btn" onClick={() => void handleMarkUnread()}>
                  Mark Unread
                </button>
                <button
                  type="button"
                  className="retro-btn retro-btn-danger"
                  onClick={() => setShowDeleteConfirm(true)}
                >
                  Delete My Copy
                </button>
                <button
                  type="button"
                  className="retro-btn retro-btn-danger"
                  onClick={() => setShowReportModal(true)}
                >
                  Report Thread
                </button>
              </div>

              <form
                onSubmit={(e) => void handleSearch(e)}
                style={{ display: "flex", gap: "6px", marginBottom: "10px" }}
              >
                <input
                  type="search"
                  className="retro-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search approved messages in this thread..."
                />
                <button type="submit" className="retro-btn">
                  Search
                </button>
                {searchResults !== null && (
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResults(null);
                    }}
                  >
                    Clear
                  </button>
                )}
              </form>

              <div style={{ display: "grid", gap: "10px", marginBottom: "14px" }}>
                {displayedMessages.map((msg) => (
                  <article
                    key={msg.id}
                    style={{
                      border: "1px solid #9db2ce",
                      background: "var(--ps-panel-bg)",
                      padding: "10px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "11.5px",
                        borderBottom: "1px dashed #c8d6e8",
                        paddingBottom: "4px",
                        marginBottom: "6px",
                      }}
                    >
                      <strong>
                        {msg.senderDisplayName || "Member"} (@{msg.senderUsername || "member"}) · #
                        {msg.seq}
                      </strong>
                      <span>{new Date(msg.createdAt).toLocaleString()}</span>
                    </div>
                    {msg.placeholder ? (
                      <p className="retro-help" style={{ margin: 0, fontStyle: "italic" }}>
                        {msg.placeholder}
                      </p>
                    ) : (
                      <p style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {msg.bodyText}
                      </p>
                    )}
                    {msg.attachments.length > 0 && (
                      <div
                        style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}
                      >
                        {msg.attachments.map((att) =>
                          att.accessUrl ? (
                            <img
                              key={att.mediaId}
                              src={att.accessUrl}
                              alt="Approved message attachment"
                              style={{
                                maxWidth: "220px",
                                maxHeight: "160px",
                                border: "1px solid #7f9db9",
                              }}
                            />
                          ) : (
                            <span key={att.mediaId} className="retro-help">
                              [Attachment pending safety scan]
                            </span>
                          ),
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>

              <form onSubmit={(e) => void handleReply(e)}>
                <label className="retro-label" htmlFor="mail-reply-body">
                  Reply
                </label>
                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "6px" }}>
                  {RETRO_EMOTICONS.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      className="retro-btn"
                      style={{ padding: "2px 6px", fontSize: "11px" }}
                      onClick={() => setReplyBody((prev) => `${prev}${prev ? " " : ""}${emo} `)}
                    >
                      {emo}
                    </button>
                  ))}
                </div>
                <textarea
                  id="mail-reply-body"
                  className="retro-textarea"
                  rows={4}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write your reply..."
                  required
                />
                <div className="retro-actions" style={{ marginTop: "8px" }}>
                  <button type="submit" className="retro-btn retro-btn-primary" disabled={sending}>
                    {sending ? "Sending..." : "Send Reply"}
                  </button>
                </div>
              </form>
            </>
          )}

          {showDeleteConfirm && (
            <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
              <div className="admin-modal">
                <h3 style={{ marginTop: 0 }}>Delete Your Copy of This Thread?</h3>
                <p>
                  This deletes <strong>your copy only</strong>. Other participants retain their own
                  copy, and messages remain subject to Trust &amp; Safety retention &amp; legal
                  holds.
                </p>
                <div className="retro-actions">
                  <button
                    type="button"
                    className="retro-btn retro-btn-danger"
                    onClick={() => void handleDeleteMyCopy()}
                  >
                    Confirm Delete My Copy
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => setShowDeleteConfirm(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {showReportModal && (
            <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
              <div className="admin-modal">
                <h3 style={{ marginTop: 0 }}>Report Private Mail Thread</h3>
                <p className="retro-help">
                  Reports are confidential. Only authorized Trust &amp; Safety staff with a scoped
                  investigation grant can review conversation context.
                </p>
                <form onSubmit={(e) => void handleSubmitReport(e)}>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="mail-report-cat">
                      Category
                    </label>
                    <select
                      id="mail-report-cat"
                      className="retro-input"
                      value={reportCategory}
                      onChange={(e) => setReportCategory(e.target.value)}
                    >
                      <option value="harassment_or_abuse">Harassment or abuse</option>
                      <option value="minor_safety_concern">Minor safety concern (Urgent)</option>
                      <option value="spam_or_scam">Spam or scam</option>
                      <option value="threats_or_violence">Threats or violence</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="mail-report-reason">
                      Details
                    </label>
                    <textarea
                      id="mail-report-reason"
                      className="retro-textarea"
                      rows={4}
                      minLength={10}
                      required
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                    />
                  </div>
                  <div className="retro-actions">
                    <button type="submit" className="retro-btn retro-btn-danger">
                      Submit Confidential Report
                    </button>
                    <button
                      type="button"
                      className="retro-btn"
                      onClick={() => setShowReportModal(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
