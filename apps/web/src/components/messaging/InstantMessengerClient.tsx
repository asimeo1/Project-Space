"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  phase8Api,
  type ConversationListItem,
  type ConversationMessageItem,
  type GroupInvitationItem,
} from "@/lib/phase8-api";
import { publicApiRequest } from "@/lib/public-api";

const IM_EMOTICONS = [":)", ":(", ";)", ":D", ":P", "<3", "B)", ":wave:"];

interface InstantMessengerClientProps {
  initialConversationId?: string;
}

export function InstantMessengerClient({ initialConversationId }: InstantMessengerClientProps) {
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [filter, setFilter] = useState<"inbox" | "requests" | "archived">("inbox");
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [invitations, setInvitations] = useState<GroupInvitationItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialConversationId ?? null);
  const [activeDetail, setActiveDetail] = useState<ConversationListItem | null>(null);
  const [messages, setMessages] = useState<ConversationMessageItem[]>([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);

  const [wsState, setWsState] = useState<"disconnected" | "connecting" | "connected">(
    "disconnected",
  );
  const [presenceMode, setPresenceMode] = useState<"online" | "away" | "invisible">("online");
  const [typingPeers, setTypingPeers] = useState<Record<string, string>>({});
  const [peerPresence, setPeerPresence] = useState<Record<string, string>>({});

  const [draftText, setDraftText] = useState("");
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ConversationMessageItem[] | null>(null);

  const [showNewDirect, setShowNewDirect] = useState(false);
  const [newDirectUsername, setNewDirectUsername] = useState("");
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState("");
  const [newGroupInvites, setNewGroupInvites] = useState("");

  const [showGroupManage, setShowGroupManage] = useState(false);
  const [groupTitleEdit, setGroupTitleEdit] = useState("");
  const [groupInviteUser, setGroupInviteUser] = useState("");

  const [showDeleteCopy, setShowDeleteCopy] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportCategory, setReportCategory] = useState("harassment_or_abuse");
  const [reportReason, setReportReason] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const lastSeqRef = useRef<number>(0);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSidebar = useCallback(async (f: "inbox" | "requests" | "archived") => {
    const [convRes, invRes] = await Promise.all([
      phase8Api.listConversations(f, 50),
      phase8Api.listGroupInvitations(),
    ]);
    if (convRes.ok) {
      setConversations(convRes.data.items);
    }
    if (invRes.ok) {
      setInvitations(invRes.data.items);
    }
  }, []);

  const loadActiveThread = useCallback(async (convId: string, csrfToken: string | null) => {
    setSearchResults(null);
    setSearchQuery("");
    const [detailRes, msgsRes] = await Promise.all([
      phase8Api.getConversation(convId),
      phase8Api.getConversationMessages(convId, { limit: 50 }),
    ]);
    if (detailRes.ok) {
      setActiveDetail(detailRes.data);
      setGroupTitleEdit(detailRes.data.title ?? "");
    } else {
      setError(detailRes.error.message);
    }
    if (msgsRes.ok) {
      setMessages(msgsRes.data.messages);
      setHasMoreHistory(msgsRes.data.hasMore);
      const maxSeq = msgsRes.data.messages.reduce((m, item) => Math.max(m, item.seq), 0);
      lastSeqRef.current = maxSeq;
      if (csrfToken && maxSeq > 0) {
        void phase8Api.ackConversation(
          convId,
          { deliveredSeq: maxSeq, readSeq: maxSeq },
          csrfToken,
        );
      }
    }
  }, []);

  // Initial auth load
  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setSession(res.data);
        if (res.data.authenticated) {
          void loadSidebar(filter);
          if (initialConversationId) {
            setActiveId(initialConversationId);
            void loadActiveThread(initialConversationId, res.data.csrfToken ?? null);
          }
        }
      }
    });
  }, [filter, initialConversationId, loadSidebar, loadActiveThread]);

  // Connect Socket.IO with single-use WS ticket
  useEffect(() => {
    if (!session?.authenticated || !session.csrfToken) return;
    let cancelled = false;
    let heartbeat: ReturnType<typeof setInterval> | null = null;

    async function connectSocket(csrf: string) {
      setWsState("connecting");
      const ticketRes = await phase8Api.issueRealtimeTicket(csrf);
      if (cancelled || !ticketRes.ok) {
        setWsState("disconnected");
        return;
      }

      const sock = io(ticketRes.data.wsOrigin, {
        path: ticketRes.data.wsPath,
        transports: ["websocket"],
        auth: { ticket: ticketRes.data.ticket },
        reconnection: false,
      });
      socketRef.current = sock;

      sock.on("connect", () => {
        if (cancelled) return;
        setWsState("connected");
        sock.emit("presence.heartbeat", { mode: presenceMode });
        if (activeId) {
          sock.emit("conversation.subscribe", { conversationId: activeId });
          if (lastSeqRef.current > 0) {
            void phase8Api
              .getConversationMessages(activeId, { afterSeq: lastSeqRef.current })
              .then((replay) => {
                if (replay.ok && replay.data.messages.length > 0) {
                  setMessages((prev) => {
                    const seen = new Set(prev.map((m) => m.id));
                    const next = [...prev];
                    for (const m of replay.data.messages) {
                      if (!seen.has(m.id)) next.push(m);
                    }
                    lastSeqRef.current = next.reduce((acc, m) => Math.max(acc, m.seq), 0);
                    return next;
                  });
                }
              });
          }
        }
      });

      sock.on("disconnect", () => {
        if (!cancelled) setWsState("disconnected");
      });

      sock.on("message.new", (payload: { conversationId?: string }) => {
        void loadSidebar(filter);
        if (payload?.conversationId && payload.conversationId === activeId) {
          void phase8Api
            .getConversationMessages(payload.conversationId, {
              afterSeq: lastSeqRef.current || undefined,
            })
            .then((res) => {
              if (!res.ok) return;
              setMessages((prev) => {
                const byId = new Map(prev.map((m) => [m.id, m]));
                for (const m of res.data.messages) byId.set(m.id, m);
                const merged = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
                lastSeqRef.current = merged.reduce((acc, m) => Math.max(acc, m.seq), 0);
                return merged;
              });
            });
        }
      });

      sock.on("message.removed", (payload: { conversationId?: string; messageId?: string }) => {
        if (payload?.conversationId === activeId && payload?.messageId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === payload.messageId
                ? { ...m, bodyText: null, placeholder: "[Message removed]" }
                : m,
            ),
          );
        }
      });

      sock.on(
        "typing.update",
        (payload: {
          conversationId?: string;
          userId?: string;
          username?: string;
          active?: boolean;
        }) => {
          if (payload?.conversationId !== activeId || !payload.userId) return;
          setTypingPeers((prev) => {
            const copy = { ...prev };
            if (payload.active) {
              copy[payload.userId!] = payload.username || "Member";
            } else {
              delete copy[payload.userId!];
            }
            return copy;
          });
        },
      );

      sock.on("presence.update", (payload: { userId?: string; mode?: string }) => {
        if (!payload?.userId || !payload.mode) return;
        setPeerPresence((prev) => ({ ...prev, [payload.userId!]: payload.mode! }));
      });

      sock.on("conversation.kicked", (payload: { conversationId?: string }) => {
        void loadSidebar(filter);
        if (payload?.conversationId === activeId) {
          setActiveId(null);
          setActiveDetail(null);
          setMessages([]);
          setNotice("You were removed from that conversation.");
        }
      });

      heartbeat = setInterval(() => {
        if (sock.connected) {
          sock.emit("presence.heartbeat", { mode: presenceMode });
        }
      }, 25_000);
    }

    void connectSocket(session.csrfToken);

    return () => {
      cancelled = true;
      if (heartbeat) clearInterval(heartbeat);
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [session?.authenticated, session?.csrfToken, activeId, filter, loadSidebar, presenceMode]);

  function selectConversation(convId: string) {
    setActiveId(convId);
    setTypingPeers({});
    if (socketRef.current?.connected) {
      socketRef.current.emit("conversation.subscribe", { conversationId: convId });
    }
    void loadActiveThread(convId, session?.csrfToken ?? null);
    router.replace(`/messages/im/${encodeURIComponent(convId)}`);
  }

  async function handlePresenceChange(nextMode: "online" | "away" | "invisible") {
    setPresenceMode(nextMode);
    if (socketRef.current?.connected) {
      socketRef.current.emit("presence.heartbeat", { mode: nextMode });
    }
    if (session?.csrfToken) {
      await publicApiRequest("/me/privacy", {
        method: "PATCH",
        body: { imPresenceMode: nextMode },
        csrfToken: session.csrfToken,
      });
    }
  }

  function handleDraftInput(val: string) {
    setDraftText(val);
    if (!activeId || !socketRef.current?.connected) return;
    socketRef.current.emit("typing.start", { conversationId: activeId });
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      if (socketRef.current?.connected && activeId) {
        socketRef.current.emit("typing.stop", { conversationId: activeId });
      }
    }, 3000);
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !session?.csrfToken || !draftText.trim()) return;
    setSending(true);
    setError(null);
    const res = await phase8Api.sendConversationMessage(
      activeId,
      {
        body: draftText,
        attachmentMediaIds: attachmentIds.length > 0 ? attachmentIds : undefined,
        clientIdempotencyKey: `im-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
      session.csrfToken,
    );
    setSending(false);
    if (res.ok) {
      setDraftText("");
      setAttachmentIds([]);
      await loadActiveThread(activeId, session.csrfToken);
      await loadSidebar(filter);
    } else {
      setError(res.error.message);
    }
  }

  async function handleUploadImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !session?.csrfToken) return;
    setUploading(true);
    setError(null);
    const res = await phase8Api.uploadMessageImageAttachment(file, session.csrfToken);
    setUploading(false);
    if (res.ok) {
      setAttachmentIds((prev) => [...prev, res.data.mediaId]);
      setNotice("Image attached (pending safety scan).");
    } else {
      setError(res.error.message);
    }
    e.target.value = "";
  }

  async function handleLoadOlder() {
    if (!activeId || messages.length === 0) return;
    const oldestSeq = messages[0]!.seq;
    const res = await phase8Api.getConversationMessages(activeId, {
      beforeSeq: oldestSeq,
      limit: 50,
    });
    if (res.ok) {
      setMessages((prev) => [...res.data.messages, ...prev]);
      setHasMoreHistory(res.data.hasMore);
    }
  }

  async function handleStartDirect(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken || !newDirectUsername.trim()) return;
    const res = await phase8Api.openDirectConversation(
      { targetUsername: newDirectUsername.trim().replace(/^@/, "") },
      session.csrfToken,
    );
    if (res.ok) {
      setShowNewDirect(false);
      setNewDirectUsername("");
      await loadSidebar(filter);
      selectConversation(res.data.conversationId);
    } else {
      setError(res.error.message);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken || !newGroupTitle.trim()) return;
    const inviteUsernames = newGroupInvites
      .split(/[,\s]+/)
      .map((s) => s.trim().replace(/^@/, ""))
      .filter(Boolean);
    const res = await phase8Api.createGroupChat(
      { title: newGroupTitle.trim(), inviteUsernames },
      session.csrfToken,
    );
    if (res.ok) {
      setShowNewGroup(false);
      setNewGroupTitle("");
      setNewGroupInvites("");
      setNotice(`Group chat created (${res.data.invitationsSent} invitation(s) sent).`);
      await loadSidebar(filter);
      selectConversation(res.data.conversationId);
    } else {
      setError(res.error.message);
    }
  }

  async function handleRespondGroupInvite(invitationId: string, decision: "accept" | "decline") {
    if (!session?.csrfToken) return;
    const res = await phase8Api.respondGroupInvitation(invitationId, decision, session.csrfToken);
    if (res.ok) {
      setNotice(decision === "accept" ? "Joined group chat." : "Invitation declined.");
      await loadSidebar(filter);
      if (decision === "accept" && res.data.conversationId) {
        selectConversation(res.data.conversationId);
      }
    } else {
      setError(res.error.message);
    }
  }

  async function handleRenameGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !session?.csrfToken || !groupTitleEdit.trim()) return;
    const res = await phase8Api.updateGroupSettings(
      activeId,
      groupTitleEdit.trim(),
      session.csrfToken,
    );
    if (res.ok) {
      setNotice("Group title update submitted for moderation.");
      await loadActiveThread(activeId, session.csrfToken);
      await loadSidebar(filter);
    } else {
      setError(res.error.message);
    }
  }

  async function handleInviteToGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !session?.csrfToken || !groupInviteUser.trim()) return;
    const res = await phase8Api.inviteToGroup(
      activeId,
      { inviteeUsername: groupInviteUser.trim().replace(/^@/, "") },
      session.csrfToken,
    );
    if (res.ok) {
      setGroupInviteUser("");
      setNotice("Group chat invitation sent.");
    } else {
      setError(res.error.message);
    }
  }

  async function handleSearchInChat(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId) return;
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await phase8Api.searchConversationMessages(activeId, searchQuery.trim());
    if (res.ok) {
      setSearchResults(res.data.items);
    } else {
      setError(res.error.message);
    }
  }

  const displayedMessages = searchResults ?? messages;
  const typingNames = Object.values(typingPeers);

  return (
    <PublicShell activeNav="messages" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" data-testid="instant-messenger-shell">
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
          <span>
            Retro Instant Messenger &amp; Group Chats ·{" "}
            <span
              data-testid="ws-connection-status"
              style={{
                color:
                  wsState === "connected"
                    ? "#0c6b2d"
                    : wsState === "connecting"
                      ? "#8a5a00"
                      : "#8a1c1c",
              }}
            >
              [
              {wsState === "connected"
                ? "Live"
                : wsState === "connecting"
                  ? "Connecting..."
                  : "Offline"}
              ]
            </span>
          </span>
          <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
            <label htmlFor="im-presence-select" style={{ fontSize: "11.5px" }}>
              Status:
            </label>
            <select
              id="im-presence-select"
              className="retro-input"
              style={{ width: "auto", padding: "2px 6px" }}
              value={presenceMode}
              onChange={(e) =>
                void handlePresenceChange(e.target.value as "online" | "away" | "invisible")
              }
            >
              <option value="online">Online</option>
              <option value="away">Away</option>
              <option value="invisible">Invisible</option>
            </select>
            <Link href="/messages" className="retro-btn" style={{ textDecoration: "none" }}>
              Classic Private Mail
            </Link>
          </div>
        </div>

        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-info">
              Please <Link href="/login">sign in</Link> to use the Instant Messenger and Group
              Chats.
            </div>
          ) : (
            <>
              {error && <div className="retro-alert retro-alert-error">{error}</div>}
              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}

              {invitations.length > 0 && (
                <div className="retro-alert retro-alert-info" style={{ marginBottom: "10px" }}>
                  <strong>Pending Group Chat Invitations ({invitations.length})</strong>
                  <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
                    {invitations.map((inv) => (
                      <div
                        key={inv.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "6px",
                        }}
                      >
                        <span>
                          <strong>{inv.conversationTitle || "Group Chat"}</strong> — invited by @
                          {inv.inviterUsername}
                        </span>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className="retro-btn retro-btn-primary"
                            onClick={() => void handleRespondGroupInvite(inv.id, "accept")}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="retro-btn"
                            onClick={() => void handleRespondGroupInvite(inv.id, "decline")}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                  gap: "12px",
                  alignItems: "start",
                }}
              >
                {/* Left Buddy & Conversation List */}
                <aside
                  style={{
                    border: "1px solid #9db2ce",
                    background: "#f4f7fb",
                    padding: "8px",
                  }}
                >
                  <div
                    style={{ display: "flex", gap: "6px", marginBottom: "8px", flexWrap: "wrap" }}
                  >
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      onClick={() => setShowNewDirect((v) => !v)}
                    >
                      + Direct Chat
                    </button>
                    <button
                      type="button"
                      className="retro-btn"
                      onClick={() => setShowNewGroup((v) => !v)}
                    >
                      + New Group Chat
                    </button>
                  </div>

                  {showNewDirect && (
                    <form
                      onSubmit={(e) => void handleStartDirect(e)}
                      style={{
                        border: "1px solid #b8c7dc",
                        background: "#fff",
                        padding: "8px",
                        marginBottom: "8px",
                      }}
                    >
                      <label className="retro-label" htmlFor="im-new-direct-user">
                        Member Username
                      </label>
                      <input
                        id="im-new-direct-user"
                        type="text"
                        className="retro-input"
                        value={newDirectUsername}
                        onChange={(e) => setNewDirectUsername(e.target.value)}
                        placeholder="username"
                        required
                      />
                      <div style={{ display: "flex", gap: "6px", marginTop: "6px" }}>
                        <button type="submit" className="retro-btn retro-btn-primary">
                          Start Chat
                        </button>
                        <button
                          type="button"
                          className="retro-btn"
                          onClick={() => setShowNewDirect(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {showNewGroup && (
                    <form
                      onSubmit={(e) => void handleCreateGroup(e)}
                      style={{
                        border: "1px solid #b8c7dc",
                        background: "#fff",
                        padding: "8px",
                        marginBottom: "8px",
                      }}
                    >
                      <div className="retro-form-row">
                        <label className="retro-label" htmlFor="im-new-group-title">
                          Group Chat Name
                        </label>
                        <input
                          id="im-new-group-title"
                          type="text"
                          className="retro-input"
                          value={newGroupTitle}
                          onChange={(e) => setNewGroupTitle(e.target.value)}
                          placeholder="Retro Gamers Lounge"
                          required
                        />
                      </div>
                      <div className="retro-form-row">
                        <label className="retro-label" htmlFor="im-new-group-invites">
                          Invite Usernames (comma-separated)
                        </label>
                        <input
                          id="im-new-group-invites"
                          type="text"
                          className="retro-input"
                          value={newGroupInvites}
                          onChange={(e) => setNewGroupInvites(e.target.value)}
                          placeholder="alice, bob"
                        />
                      </div>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <button type="submit" className="retro-btn retro-btn-primary">
                          Create Group
                        </button>
                        <button
                          type="button"
                          className="retro-btn"
                          onClick={() => setShowNewGroup(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div style={{ display: "flex", gap: "4px", marginBottom: "8px" }}>
                    {(["inbox", "requests", "archived"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={`retro-btn${filter === f ? " retro-btn-primary" : ""}`}
                        style={{ flex: 1, fontSize: "11px" }}
                        onClick={() => setFilter(f)}
                      >
                        {f === "inbox" ? "Active" : f === "requests" ? "Requests" : "Archived"}
                      </button>
                    ))}
                  </div>

                  {conversations.length === 0 ? (
                    <p className="retro-help">No conversations in this list.</p>
                  ) : (
                    <ul
                      style={{
                        listStyle: "none",
                        margin: 0,
                        padding: 0,
                        display: "grid",
                        gap: "4px",
                      }}
                    >
                      {conversations.map((conv) => {
                        const peer = conv.participants.find(
                          (p) => p.username !== session.account?.username,
                        );
                        const label =
                          conv.kind === "group_chat" || conv.kind === "community_chat"
                            ? conv.title || "Group Chat"
                            : peer
                              ? `${peer.displayName} (@${peer.username})`
                              : "Direct Chat";
                        const onlineDot =
                          peer && (peerPresence[peer.userId] ?? peer.presence) === "online"
                            ? "● "
                            : "";
                        return (
                          <li key={conv.conversationId}>
                            <button
                              type="button"
                              onClick={() => selectConversation(conv.conversationId)}
                              style={{
                                width: "100%",
                                textAlign: "left",
                                padding: "6px 8px",
                                border: "1px solid #9db2ce",
                                background:
                                  activeId === conv.conversationId ? "#d8e6f8" : "#ffffff",
                                cursor: "pointer",
                                font: "inherit",
                                fontSize: "12px",
                              }}
                            >
                              <div style={{ display: "flex", justifyContent: "space-between" }}>
                                <strong>
                                  <span style={{ color: "#0c6b2d" }}>{onlineDot}</span>
                                  {label}
                                </strong>
                                {conv.unreadCount > 0 && (
                                  <span style={{ color: "#8a1c1c", fontWeight: 700 }}>
                                    ({conv.unreadCount})
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: "11px", color: "#4e637d" }}>
                                {conv.kind.replace("_", " ")} · seq #{conv.lastMessageSeq}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </aside>

                {/* Right Active Chat Pane */}
                <div
                  style={{
                    border: "1px solid #9db2ce",
                    background: "#ffffff",
                    padding: "10px",
                    minHeight: "420px",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  {!activeId || !activeDetail ? (
                    <p className="retro-help">
                      Select a buddy or group chat on the left, or start a new Direct or Group Chat.
                    </p>
                  ) : (
                    <>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          borderBottom: "1px solid #b8c7dc",
                          paddingBottom: "6px",
                          marginBottom: "8px",
                          flexWrap: "wrap",
                          gap: "6px",
                        }}
                      >
                        <div>
                          <strong>
                            {activeDetail.kind === "group_chat" ||
                            activeDetail.kind === "community_chat"
                              ? activeDetail.title || "Group Chat"
                              : activeDetail.participants
                                  .filter((p) => p.username !== session.account?.username)
                                  .map((p) => `${p.displayName} (@${p.username})`)
                                  .join(", ") || "Direct Chat"}
                          </strong>{" "}
                          <span className="retro-help">
                            ({activeDetail.participants.length} members)
                          </span>
                        </div>
                        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                          {activeDetail.requestState === "pending" && (
                            <>
                              <button
                                type="button"
                                className="retro-btn retro-btn-primary"
                                onClick={() =>
                                  session.csrfToken &&
                                  void phase8Api
                                    .updateConversationFolder(
                                      activeId,
                                      "accept_request",
                                      session.csrfToken,
                                    )
                                    .then(() => {
                                      void loadActiveThread(activeId, session.csrfToken);
                                      void loadSidebar(filter);
                                    })
                                }
                              >
                                Accept Request
                              </button>
                              <button
                                type="button"
                                className="retro-btn retro-btn-danger"
                                onClick={() =>
                                  session.csrfToken &&
                                  void phase8Api
                                    .updateConversationFolder(
                                      activeId,
                                      "decline_request",
                                      session.csrfToken,
                                    )
                                    .then(() => {
                                      setActiveId(null);
                                      void loadSidebar(filter);
                                    })
                                }
                              >
                                Decline
                              </button>
                            </>
                          )}
                          {activeDetail.kind === "group_chat" && (
                            <button
                              type="button"
                              className="retro-btn"
                              onClick={() => setShowGroupManage((v) => !v)}
                            >
                              Group Members &amp; Roles
                            </button>
                          )}
                          <button
                            type="button"
                            className="retro-btn"
                            onClick={() =>
                              session.csrfToken &&
                              void phase8Api
                                .updateConversationFolder(
                                  activeId,
                                  activeDetail.folder === "archived" ? "unarchive" : "archive",
                                  session.csrfToken,
                                )
                                .then(() => void loadSidebar(filter))
                            }
                          >
                            {activeDetail.folder === "archived" ? "Unarchive" : "Archive"}
                          </button>
                          <button
                            type="button"
                            className="retro-btn retro-btn-danger"
                            onClick={() => setShowDeleteCopy(true)}
                          >
                            Delete My Copy
                          </button>
                          <button
                            type="button"
                            className="retro-btn retro-btn-danger"
                            onClick={() => setShowReport(true)}
                          >
                            Report
                          </button>
                        </div>
                      </div>

                      {showGroupManage && activeDetail.kind === "group_chat" && (
                        <div
                          style={{
                            border: "1px solid #9db2ce",
                            background: "#f4f7fb",
                            padding: "8px",
                            marginBottom: "8px",
                            fontSize: "12px",
                          }}
                        >
                          <strong>Group Management (Your role: {activeDetail.myRole})</strong>
                          {(activeDetail.myRole === "owner" || activeDetail.myRole === "admin") && (
                            <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
                              <form
                                onSubmit={(e) => void handleRenameGroup(e)}
                                style={{ display: "flex", gap: "6px" }}
                              >
                                <input
                                  type="text"
                                  className="retro-input"
                                  value={groupTitleEdit}
                                  onChange={(e) => setGroupTitleEdit(e.target.value)}
                                  placeholder="Group title"
                                />
                                <button type="submit" className="retro-btn">
                                  Rename
                                </button>
                              </form>
                              <form
                                onSubmit={(e) => void handleInviteToGroup(e)}
                                style={{ display: "flex", gap: "6px" }}
                              >
                                <input
                                  type="text"
                                  className="retro-input"
                                  value={groupInviteUser}
                                  onChange={(e) => setGroupInviteUser(e.target.value)}
                                  placeholder="Invite username..."
                                />
                                <button type="submit" className="retro-btn retro-btn-primary">
                                  Invite
                                </button>
                              </form>
                            </div>
                          )}
                          <ul style={{ margin: "8px 0 0", paddingLeft: "16px" }}>
                            {activeDetail.participants.map((p) => (
                              <li key={p.userId} style={{ marginBottom: "4px" }}>
                                {p.displayName} (@{p.username}) — <em>{p.role}</em>{" "}
                                {activeDetail.myRole === "owner" &&
                                  p.username !== session.account?.username && (
                                    <>
                                      <button
                                        type="button"
                                        className="retro-btn"
                                        style={{ padding: "1px 5px", fontSize: "11px" }}
                                        onClick={() =>
                                          session.csrfToken &&
                                          void phase8Api
                                            .setGroupMemberRole(
                                              activeId,
                                              p.userId,
                                              p.role === "admin" ? "member" : "admin",
                                              session.csrfToken,
                                            )
                                            .then(
                                              () =>
                                                void loadActiveThread(activeId, session.csrfToken),
                                            )
                                        }
                                      >
                                        {p.role === "admin" ? "Demote" : "Make Admin"}
                                      </button>{" "}
                                      <button
                                        type="button"
                                        className="retro-btn"
                                        style={{ padding: "1px 5px", fontSize: "11px" }}
                                        onClick={() =>
                                          session.csrfToken &&
                                          void phase8Api
                                            .transferGroupOwnership(
                                              activeId,
                                              p.userId,
                                              session.csrfToken,
                                            )
                                            .then(
                                              () =>
                                                void loadActiveThread(activeId, session.csrfToken),
                                            )
                                        }
                                      >
                                        Transfer Ownership
                                      </button>{" "}
                                      <button
                                        type="button"
                                        className="retro-btn retro-btn-danger"
                                        style={{ padding: "1px 5px", fontSize: "11px" }}
                                        onClick={() =>
                                          session.csrfToken &&
                                          void phase8Api
                                            .removeOrLeaveGroup(
                                              activeId,
                                              p.userId,
                                              session.csrfToken,
                                            )
                                            .then(
                                              () =>
                                                void loadActiveThread(activeId, session.csrfToken),
                                            )
                                        }
                                      >
                                        Remove
                                      </button>
                                    </>
                                  )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <form
                        onSubmit={(e) => void handleSearchInChat(e)}
                        style={{ display: "flex", gap: "6px", marginBottom: "8px" }}
                      >
                        <input
                          type="search"
                          className="retro-input"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search approved chat messages..."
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

                      {hasMoreHistory && searchResults === null && (
                        <button
                          type="button"
                          className="retro-btn"
                          style={{ alignSelf: "center", marginBottom: "8px" }}
                          onClick={() => void handleLoadOlder()}
                        >
                          Load Older Messages
                        </button>
                      )}

                      <div
                        data-testid="im-message-list"
                        style={{
                          flex: 1,
                          overflowY: "auto",
                          maxHeight: "360px",
                          border: "1px solid #d3dfee",
                          background: "#fbfdff",
                          padding: "8px",
                          display: "grid",
                          gap: "8px",
                          marginBottom: "8px",
                        }}
                      >
                        {displayedMessages.length === 0 ? (
                          <p className="retro-help">No messages yet. Say hello!</p>
                        ) : (
                          displayedMessages.map((m) => (
                            <div
                              key={m.id}
                              style={{
                                borderBottom: "1px dashed #d8e2ef",
                                paddingBottom: "6px",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  fontSize: "11px",
                                  color: "#3f536e",
                                }}
                              >
                                <strong>
                                  {m.senderDisplayName || "Member"} (@{m.senderUsername || "member"}
                                  )
                                </strong>
                                <span>
                                  #{m.seq} · {new Date(m.createdAt).toLocaleTimeString()}
                                </span>
                              </div>
                              {m.placeholder ? (
                                <div className="retro-help" style={{ fontStyle: "italic" }}>
                                  {m.placeholder}
                                </div>
                              ) : (
                                <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                                  {m.bodyText}
                                </div>
                              )}
                              {m.attachments.map((att) =>
                                att.accessUrl ? (
                                  <img
                                    key={att.mediaId}
                                    src={att.accessUrl}
                                    alt="Chat attachment"
                                    style={{
                                      maxWidth: "200px",
                                      maxHeight: "140px",
                                      marginTop: "4px",
                                      border: "1px solid #7f9db9",
                                    }}
                                  />
                                ) : (
                                  <div key={att.mediaId} className="retro-help">
                                    [Attachment pending safety scan]
                                  </div>
                                ),
                              )}
                            </div>
                          ))
                        )}
                      </div>

                      {typingNames.length > 0 && (
                        <div className="retro-help" style={{ marginBottom: "6px" }}>
                          {typingNames.join(", ")} {typingNames.length === 1 ? "is" : "are"}{" "}
                          typing...
                        </div>
                      )}

                      <form onSubmit={(e) => void handleSendMessage(e)}>
                        <div
                          style={{
                            display: "flex",
                            gap: "4px",
                            flexWrap: "wrap",
                            marginBottom: "6px",
                          }}
                        >
                          {IM_EMOTICONS.map((emo) => (
                            <button
                              key={emo}
                              type="button"
                              className="retro-btn"
                              style={{ padding: "2px 6px", fontSize: "11px" }}
                              onClick={() =>
                                setDraftText((prev) => `${prev}${prev ? " " : ""}${emo} `)
                              }
                            >
                              {emo}
                            </button>
                          ))}
                          <label
                            className="retro-btn"
                            style={{ cursor: "pointer", fontSize: "11px" }}
                          >
                            {uploading ? "Uploading..." : "+ Image"}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/gif,image/webp"
                              style={{ display: "none" }}
                              onChange={(e) => void handleUploadImage(e)}
                              disabled={uploading}
                            />
                          </label>
                        </div>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <input
                            type="text"
                            className="retro-input"
                            data-testid="im-message-input"
                            value={draftText}
                            onChange={(e) => handleDraftInput(e.target.value)}
                            placeholder="Type an instant message..."
                            required
                          />
                          <button
                            type="submit"
                            className="retro-btn retro-btn-primary"
                            disabled={sending || uploading}
                          >
                            {sending ? "..." : "Send"}
                          </button>
                        </div>
                      </form>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {showDeleteCopy && activeId && (
            <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
              <div className="admin-modal">
                <h3 style={{ marginTop: 0 }}>Delete Your Copy of This Conversation?</h3>
                <p>
                  This hides <strong>your copy only</strong>. Other participants keep their copy,
                  and safety retention &amp; legal holds are unaffected.
                </p>
                <div className="retro-actions">
                  <button
                    type="button"
                    className="retro-btn retro-btn-danger"
                    onClick={() =>
                      session?.csrfToken &&
                      void phase8Api
                        .deleteMyConversationCopy(activeId, session.csrfToken)
                        .then(() => {
                          setShowDeleteCopy(false);
                          setActiveId(null);
                          setActiveDetail(null);
                          setMessages([]);
                          void loadSidebar(filter);
                        })
                    }
                  >
                    Confirm Delete My Copy
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => setShowDeleteCopy(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {showReport && activeId && (
            <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
              <div className="admin-modal">
                <h3 style={{ marginTop: 0 }}>Report Conversation</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!session?.csrfToken) return;
                    void phase8Api
                      .reportMessaging(
                        {
                          resourceType:
                            activeDetail?.kind === "group_chat" ? "group_chat" : "conversation",
                          conversationId: activeId,
                          category: reportCategory,
                          reasonText: reportReason.trim(),
                        },
                        session.csrfToken,
                      )
                      .then((res) => {
                        if (res.ok) {
                          setShowReport(false);
                          setReportReason("");
                          setNotice(`Confidential report submitted (${res.data.caseRef}).`);
                        } else {
                          setError(res.error.message);
                        }
                      });
                  }}
                >
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="im-report-cat">
                      Category
                    </label>
                    <select
                      id="im-report-cat"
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
                    <label className="retro-label" htmlFor="im-report-reason">
                      Details
                    </label>
                    <textarea
                      id="im-report-reason"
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
                      onClick={() => setShowReport(false)}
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
