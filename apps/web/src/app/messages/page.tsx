"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  phase8Api,
  type MailFolderItem,
  type MessageDraftItem,
  type UnreadCountsResponse,
} from "@/lib/phase8-api";

type MailFolder = "inbox" | "sent" | "requests" | "drafts" | "archived";

const FOLDER_TABS: ReadonlyArray<{ key: MailFolder; label: string }> = [
  { key: "inbox", label: "Inbox" },
  { key: "sent", label: "Sent" },
  { key: "requests", label: "Requests" },
  { key: "drafts", label: "Drafts" },
  { key: "archived", label: "Archived" },
];

export default function MessagesMailCenterPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [folder, setFolder] = useState<MailFolder>("inbox");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<MailFolderItem[]>([]);
  const [drafts, setDrafts] = useState<MessageDraftItem[]>([]);
  const [unread, setUnread] = useState<UnreadCountsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFolder = useCallback(async (targetFolder: MailFolder, targetPage: number) => {
    setLoading(true);
    setError(null);
    const [countsRes, dataRes] = await Promise.all([
      phase8Api.getUnreadCounts(),
      targetFolder === "drafts"
        ? phase8Api.listDrafts()
        : phase8Api.listMail(targetFolder, targetPage, 20),
    ]);
    if (countsRes.ok) setUnread(countsRes.data);
    if (targetFolder === "drafts") {
      if (dataRes.ok && "items" in dataRes.data) {
        setDrafts(dataRes.data.items as MessageDraftItem[]);
        setItems([]);
        setTotal((dataRes.data.items as MessageDraftItem[]).length);
      } else if (!dataRes.ok) {
        setError(dataRes.error.message);
      }
    } else if (dataRes.ok && "items" in dataRes.data) {
      const d = dataRes.data as { items: MailFolderItem[]; total: number };
      setItems(d.items);
      setTotal(d.total);
    } else if (!dataRes.ok) {
      setError(dataRes.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setSession(res.data);
        if (res.data.authenticated) {
          void loadFolder(folder, page);
        } else {
          setLoading(false);
        }
      } else {
        setLoading(false);
      }
    });
  }, [folder, page, loadFolder]);

  async function handleDeleteDraft(draftId: string) {
    if (!session?.csrfToken) return;
    const res = await phase8Api.deleteDraft(draftId, session.csrfToken);
    if (res.ok) {
      setNotice("Draft deleted.");
      await loadFolder("drafts", 1);
    } else {
      setError(res.error.message);
    }
  }

  return (
    <PublicShell activeNav="messages" sessionOverride={session} onSessionChange={setSession}>
      <div
        className="retro-panel"
        style={{ fontFamily: "'Courier New', Courier, monospace" }}
        data-testid="messages-mail-center"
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
          <span>Classic Mail Center &amp; Instant Messenger</span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Link
              href="/messages/compose"
              className="retro-btn retro-btn-primary"
              style={{ textDecoration: "none" }}
            >
              + Compose Private Mail
            </Link>
            <Link href="/messages/im" className="retro-btn" style={{ textDecoration: "none" }}>
              Open Instant Messenger
              {unread && unread.instantMessageUnread > 0 ? ` (${unread.instantMessageUnread})` : ""}
            </Link>
          </div>
        </div>

        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-info">
              Please <Link href="/login">sign in</Link> to read and send Private Mail or use the
              Instant Messenger.
            </div>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  gap: "6px",
                  flexWrap: "wrap",
                  marginBottom: "12px",
                  borderBottom: "1px solid #9db2ce",
                  paddingBottom: "8px",
                }}
                role="tablist"
                aria-label="Mail Folders"
              >
                {FOLDER_TABS.map((tab) => {
                  const badge =
                    tab.key === "inbox" && unread && unread.privateMailUnread > 0
                      ? ` (${unread.privateMailUnread})`
                      : tab.key === "requests" && unread && unread.messageRequestsCount > 0
                        ? ` (${unread.messageRequestsCount})`
                        : "";
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={folder === tab.key}
                      className={`retro-btn${folder === tab.key ? " retro-btn-primary" : ""}`}
                      onClick={() => {
                        setFolder(tab.key);
                        setPage(1);
                      }}
                    >
                      {tab.label}
                      {badge}
                    </button>
                  );
                })}
              </div>

              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
              {error && <div className="retro-alert retro-alert-error">{error}</div>}

              {loading ? (
                <p className="retro-help">Loading mail folder...</p>
              ) : folder === "drafts" ? (
                drafts.length === 0 ? (
                  <p className="retro-help">No saved drafts.</p>
                ) : (
                  <div className="retro-table-wrap">
                    <table className="retro-table">
                      <thead>
                        <tr>
                          <th>Subject</th>
                          <th>Preview</th>
                          <th>Updated</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drafts.map((d) => (
                          <tr key={d.id}>
                            <td>{d.subject || "(No subject)"}</td>
                            <td>{d.bodyText.slice(0, 80)}</td>
                            <td>{new Date(d.updatedAt).toLocaleString()}</td>
                            <td style={{ display: "flex", gap: "6px" }}>
                              <Link
                                href={`/messages/compose?draftId=${encodeURIComponent(d.id)}`}
                                className="retro-btn"
                                style={{ textDecoration: "none" }}
                              >
                                Resume
                              </Link>
                              <button
                                type="button"
                                className="retro-btn retro-btn-danger"
                                onClick={() => void handleDeleteDraft(d.id)}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : items.length === 0 ? (
                <p className="retro-help">
                  Your {folder} folder is empty.{" "}
                  <Link href="/messages/compose">Compose a new Private Mail</Link> or open{" "}
                  <Link href="/messages/im">Instant Messenger</Link>.
                </p>
              ) : (
                <div className="retro-table-wrap">
                  <table className="retro-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>From / With</th>
                        <th>Subject</th>
                        <th>Messages</th>
                        <th>Last Activity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => {
                        const peerNames = item.participants
                          .map((p) => `${p.displayName} (@${p.username})`)
                          .join(", ");
                        return (
                          <tr
                            key={item.conversationId}
                            style={{ fontWeight: item.unreadCount > 0 ? 700 : 400 }}
                          >
                            <td>
                              {item.unreadCount > 0 ? (
                                <span style={{ color: "#8a1c1c" }}>NEW ({item.unreadCount})</span>
                              ) : (
                                "Read"
                              )}
                              {item.requestState === "pending" && " · Request"}
                            </td>
                            <td>{peerNames || "Member"}</td>
                            <td>
                              <Link
                                href={`/messages/mail/${encodeURIComponent(item.conversationId)}`}
                              >
                                {item.subject || "(No subject)"}
                              </Link>
                            </td>
                            <td>{item.messageCount}</td>
                            <td>
                              {item.lastMessageAt
                                ? new Date(item.lastMessageAt).toLocaleString()
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {folder !== "drafts" && total > 20 && (
                <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                  <button
                    type="button"
                    className="retro-btn"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="retro-help">
                    Page {page} of {Math.ceil(total / 20)}
                  </span>
                  <button
                    type="button"
                    className="retro-btn"
                    disabled={page * 20 >= total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              )}

              <p className="retro-help" style={{ marginTop: "12px" }}>
                All Private Mail is encrypted at rest and checked by automated safety scanning
                before delivery. Recipients will never see unapproved messages or attachments.
              </p>
            </>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
