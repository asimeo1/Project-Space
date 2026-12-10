"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  phase8Api,
  type CommunityActivityItem,
  type CommunityAnnouncementItem,
  type CommunityDetailResponse,
  type CommunityDiscussionReply,
  type CommunityDiscussionTopic,
  type CommunityMemberItem,
} from "@/lib/phase8-api";

type CommunityTab =
  | "overview"
  | "announcements"
  | "discussions"
  | "chat"
  | "members"
  | "rules"
  | "activity"
  | "settings";

const TABS: ReadonlyArray<{ key: CommunityTab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "announcements", label: "Announcements" },
  { key: "discussions", label: "Discussions" },
  { key: "chat", label: "Group Chat" },
  { key: "members", label: "Members" },
  { key: "rules", label: "Rules" },
  { key: "activity", label: "Activity" },
  { key: "settings", label: "Settings" },
];

export default function CommunityDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [detail, setDetail] = useState<CommunityDetailResponse | null>(null);
  const [tab, setTab] = useState<CommunityTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [announcements, setAnnouncements] = useState<CommunityAnnouncementItem[]>([]);
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");

  const [topics, setTopics] = useState<CommunityDiscussionTopic[]>([]);
  const [activeTopic, setActiveTopic] = useState<CommunityDiscussionTopic | null>(null);
  const [topicReplies, setTopicReplies] = useState<CommunityDiscussionReply[]>([]);
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [newTopicBody, setNewTopicBody] = useState("");
  const [replyText, setReplyText] = useState("");

  const [members, setMembers] = useState<CommunityMemberItem[]>([]);
  const [joinRequests, setJoinRequests] = useState<
    Array<{ id: string; username: string; displayName: string; note: string | null }>
  >([]);
  const [inviteUsername, setInviteUsername] = useState("");
  const [activity, setActivity] = useState<CommunityActivityItem[]>([]);

  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editRules, setEditRules] = useState("");
  const [editWelcome, setEditWelcome] = useState("");

  const [showReport, setShowReport] = useState(false);
  const [reportCategory, setReportCategory] = useState("harassment_or_abuse");
  const [reportReason, setReportReason] = useState("");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await phase8Api.getCommunityDetail(slug);
    if (res.ok) {
      setDetail(res.data);
      setEditName(res.data.community.name);
      setEditDesc(res.data.community.description);
      setEditRules(res.data.community.rulesText);
      setEditWelcome(res.data.community.welcomeText);
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!detail) return;
    if (tab === "announcements" || tab === "overview") {
      void phase8Api.listCommunityAnnouncements(slug).then((r) => {
        if (r.ok) setAnnouncements(r.data.items);
      });
    }
    if (tab === "discussions") {
      void phase8Api.listCommunityDiscussions(slug, 1).then((r) => {
        if (r.ok) setTopics(r.data.items);
      });
    }
    if (tab === "members") {
      void phase8Api.listCommunityMembers(slug).then((r) => {
        if (r.ok) setMembers(r.data.items);
      });
      if (detail.viewerMembership.canModerate) {
        void phase8Api.listCommunityJoinRequests(slug).then((r) => {
          if (r.ok) setJoinRequests(r.data.items);
        });
      }
    }
    if (tab === "activity") {
      void phase8Api.listCommunityActivity(slug).then((r) => {
        if (r.ok) setActivity(r.data.items);
      });
    }
  }, [tab, detail, slug]);

  async function handleJoin() {
    if (!session?.csrfToken) return;
    const res = await phase8Api.joinCommunity(slug, session.csrfToken);
    if (res.ok) {
      setNotice(
        res.data.status === "pending_request"
          ? "Join request submitted for community moderator approval."
          : "Welcome! You joined this community.",
      );
      await loadDetail();
    } else {
      setError(res.error.message);
    }
  }

  async function handleLeave() {
    if (!session?.csrfToken) return;
    const res = await phase8Api.leaveCommunity(slug, session.csrfToken);
    if (res.ok) {
      setNotice("You left this community.");
      await loadDetail();
    } else {
      setError(res.error.message);
    }
  }

  async function handleCreateAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    const res = await phase8Api.createCommunityAnnouncement(
      slug,
      { title: annTitle.trim(), bodyText: annBody.trim() },
      session.csrfToken,
    );
    if (res.ok) {
      setAnnTitle("");
      setAnnBody("");
      setNotice(`Announcement submitted (${res.data.status}).`);
      const list = await phase8Api.listCommunityAnnouncements(slug);
      if (list.ok) setAnnouncements(list.data.items);
    } else {
      setError(res.error.message);
    }
  }

  async function handleCreateTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    const res = await phase8Api.createCommunityDiscussion(
      slug,
      { title: newTopicTitle.trim(), body: newTopicBody.trim() },
      session.csrfToken,
    );
    if (res.ok) {
      setNewTopicTitle("");
      setNewTopicBody("");
      setNotice(`Discussion topic created (${res.data.status}).`);
      const list = await phase8Api.listCommunityDiscussions(slug, 1);
      if (list.ok) setTopics(list.data.items);
    } else {
      setError(res.error.message);
    }
  }

  async function openTopic(topicId: string) {
    const res = await phase8Api.getCommunityDiscussion(slug, topicId);
    if (res.ok) {
      setActiveTopic(res.data.topic);
      setTopicReplies(res.data.replies);
    } else {
      setError(res.error.message);
    }
  }

  async function handleReplyTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTopic || !session?.csrfToken || !replyText.trim()) return;
    const res = await phase8Api.replyCommunityDiscussion(
      slug,
      activeTopic.id,
      replyText.trim(),
      session.csrfToken,
    );
    if (res.ok) {
      setReplyText("");
      await openTopic(activeTopic.id);
    } else {
      setError(res.error.message);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    const res = await phase8Api.updateCommunity(
      slug,
      {
        name: editName.trim(),
        description: editDesc.trim(),
        rulesText: editRules.trim(),
        welcomeText: editWelcome.trim(),
      },
      session.csrfToken,
    );
    if (res.ok) {
      setNotice(`Community revision submitted (${res.data.status}).`);
      await loadDetail();
    } else {
      setError(res.error.message);
    }
  }

  async function handleInviteMember(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken || !inviteUsername.trim()) return;
    const res = await phase8Api.inviteToCommunity(
      slug,
      { inviteeUsername: inviteUsername.trim().replace(/^@/, "") },
      session.csrfToken,
    );
    if (res.ok) {
      setInviteUsername("");
      setNotice("Community invitation sent.");
    } else {
      setError(res.error.message);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    const res = await phase8Api.reportCommunityResource(
      {
        resourceType: "community",
        communitySlug: slug,
        category: reportCategory,
        reasonText: reportReason.trim(),
      },
      session.csrfToken,
    );
    if (res.ok) {
      setShowReport(false);
      setReportReason("");
      setNotice(`Confidential report submitted (${res.data.caseRef}).`);
    } else {
      setError(res.error.message);
    }
  }

  return (
    <PublicShell activeNav="groups" sessionOverride={session} onSessionChange={setSession}>
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading community...</div>
        </section>
      ) : !detail ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Community Unavailable</div>
          <div className="retro-panel-body">
            <p className="retro-help">{error || "This community was not found."}</p>
            <Link href="/groups" className="retro-btn" style={{ textDecoration: "none" }}>
              &laquo; Back to Communities Directory
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Protected Host Chrome — NEVER overridable by community theme */}
          <section
            className="retro-panel"
            data-protected-panel="community-chrome"
            aria-label="Protected Community Controls"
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
              <span>
                Community Controls ·{" "}
                {detail.community.membershipModel.replaceAll("_", " ").toUpperCase()}
              </span>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <Link href="/groups" className="retro-btn" style={{ textDecoration: "none" }}>
                  Directory
                </Link>
                {session?.authenticated && detail.viewerMembership.status === "none" && (
                  <button
                    type="button"
                    className="retro-btn retro-btn-primary"
                    onClick={() => void handleJoin()}
                  >
                    {detail.community.membershipModel === "approval_required"
                      ? "Request to Join"
                      : "Join Community"}
                  </button>
                )}
                {detail.viewerMembership.status === "pending_request" && (
                  <span className="retro-btn" style={{ opacity: 0.8 }}>
                    Join Request Pending
                  </span>
                )}
                {detail.viewerMembership.status === "active" &&
                  detail.viewerMembership.role !== "owner" && (
                    <button type="button" className="retro-btn" onClick={() => void handleLeave()}>
                      Leave Community
                    </button>
                  )}
                {session?.authenticated && (
                  <button
                    type="button"
                    className="retro-btn retro-btn-danger"
                    onClick={() => setShowReport(true)}
                  >
                    Report Community
                  </button>
                )}
              </div>
            </div>
            <div className="retro-panel-body" style={{ padding: "8px 10px" }}>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }} role="tablist">
                {TABS.filter((t) => t.key !== "settings" || detail.viewerMembership.canManage).map(
                  (t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={tab === t.key}
                      className={`retro-btn${tab === t.key ? " retro-btn-primary" : ""}`}
                      onClick={() => {
                        setTab(t.key);
                        setActiveTopic(null);
                      }}
                    >
                      {t.label}
                    </button>
                  ),
                )}
              </div>
            </div>
          </section>

          {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
          {error && <div className="retro-alert retro-alert-error">{error}</div>}

          {/* Declarative Validated Theme Banner (Zero raw CSS/HTML) */}
          <section
            style={{
              border: `2px ${detail.community.themeConfig?.borderStyle ?? "solid"} ${
                detail.community.themeConfig?.accentColor || "#2f5c99"
              }`,
              background: detail.community.themeConfig?.headerColor || "#dce7f6",
              padding: "12px 14px",
              marginBottom: "12px",
            }}
          >
            <h2 style={{ margin: "0 0 4px", fontSize: "17px" }}>{detail.community.name}</h2>
            <p style={{ margin: "0 0 6px", fontSize: "12.5px" }}>{detail.community.description}</p>
            <div style={{ fontSize: "11.5px", color: "#2d4059" }}>
              {detail.community.memberCount} member(s) · {detail.community.discussionCount}{" "}
              discussion(s) · Category: {detail.community.categoryName || "General"}
              {detail.viewerMembership.role && ` · Your role: ${detail.viewerMembership.role}`}
            </div>
          </section>

          {/* Tab Bodies */}
          <section className="retro-panel">
            <div className="retro-panel-body">
              {tab === "overview" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Welcome</h3>
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {detail.community.welcomeText || "Welcome to this community!"}
                  </p>
                  {announcements.length > 0 && (
                    <>
                      <h4>Latest Announcements</h4>
                      <ul style={{ paddingLeft: "18px" }}>
                        {announcements.slice(0, 3).map((a) => (
                          <li key={a.id}>
                            <strong>{a.title}</strong> — {a.plainText.slice(0, 120)}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {tab === "announcements" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Community Announcements</h3>
                  {detail.viewerMembership.canModerate && (
                    <form
                      onSubmit={(e) => void handleCreateAnnouncement(e)}
                      style={{
                        border: "1px solid #9db2ce",
                        background: "#f4f7fb",
                        padding: "10px",
                        marginBottom: "12px",
                      }}
                    >
                      <div className="retro-form-row">
                        <label className="retro-label" htmlFor="ann-title">
                          Announcement Title
                        </label>
                        <input
                          id="ann-title"
                          type="text"
                          className="retro-input"
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          required
                        />
                      </div>
                      <div className="retro-form-row">
                        <label className="retro-label" htmlFor="ann-body">
                          Announcement Text (BBCode supported)
                        </label>
                        <textarea
                          id="ann-body"
                          className="retro-textarea"
                          rows={3}
                          value={annBody}
                          onChange={(e) => setAnnBody(e.target.value)}
                          required
                        />
                      </div>
                      <button type="submit" className="retro-btn retro-btn-primary">
                        Post Announcement
                      </button>
                    </form>
                  )}
                  {announcements.length === 0 ? (
                    <p className="retro-help">No announcements published yet.</p>
                  ) : (
                    <div style={{ display: "grid", gap: "10px" }}>
                      {announcements.map((a) => (
                        <article
                          key={a.id}
                          style={{
                            border: "1px solid #9db2ce",
                            padding: "10px",
                            background: "#fff",
                          }}
                        >
                          <strong>
                            {a.isPinned ? "[Pinned] " : ""}
                            {a.title}
                          </strong>
                          <div className="retro-help">
                            By @{a.authorUsername} ·{" "}
                            {new Date(a.publishedAt || a.createdAt).toLocaleString()}
                          </div>
                          <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{a.plainText}</p>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "discussions" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Community Discussions (Isolated Board)</h3>
                  {activeTopic ? (
                    <div>
                      <button
                        type="button"
                        className="retro-btn"
                        style={{ marginBottom: "10px" }}
                        onClick={() => setActiveTopic(null)}
                      >
                        &laquo; Back to Community Topics
                      </button>
                      <article
                        style={{
                          border: "1px solid #9db2ce",
                          padding: "10px",
                          background: "#ffffff",
                          marginBottom: "10px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: "6px",
                          }}
                        >
                          <strong>
                            {activeTopic.isPinned ? "[Pinned] " : ""}
                            {activeTopic.isLocked ? "[Locked] " : ""}
                            {activeTopic.title}
                          </strong>
                          {detail.viewerMembership.canModerate && session?.csrfToken && (
                            <div style={{ display: "flex", gap: "4px" }}>
                              <button
                                type="button"
                                className="retro-btn"
                                onClick={() =>
                                  void phase8Api
                                    .moderateCommunityDiscussion(
                                      slug,
                                      activeTopic.id,
                                      activeTopic.isPinned ? "unpin" : "pin",
                                      session.csrfToken!,
                                    )
                                    .then(() => void openTopic(activeTopic.id))
                                }
                              >
                                {activeTopic.isPinned ? "Unpin" : "Pin"}
                              </button>
                              <button
                                type="button"
                                className="retro-btn"
                                onClick={() =>
                                  void phase8Api
                                    .moderateCommunityDiscussion(
                                      slug,
                                      activeTopic.id,
                                      activeTopic.isLocked ? "unlock" : "lock",
                                      session.csrfToken!,
                                    )
                                    .then(() => void openTopic(activeTopic.id))
                                }
                              >
                                {activeTopic.isLocked ? "Unlock" : "Lock"}
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="retro-help">
                          Started by @{activeTopic.authorUsername} ·{" "}
                          {new Date(activeTopic.createdAt).toLocaleString()}
                        </div>
                        <p style={{ whiteSpace: "pre-wrap", marginTop: "8px" }}>
                          {activeTopic.plainText}
                        </p>
                      </article>

                      <div style={{ display: "grid", gap: "8px", marginBottom: "12px" }}>
                        {topicReplies.map((rep) => (
                          <div
                            key={rep.id}
                            style={{
                              border: "1px solid #c3d2e6",
                              padding: "8px",
                              background: "#fbfdff",
                            }}
                          >
                            <div className="retro-help">
                              #{rep.replyNumber} · @{rep.authorUsername} ·{" "}
                              {new Date(rep.createdAt).toLocaleString()}
                            </div>
                            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
                              {rep.plainText}
                            </p>
                          </div>
                        ))}
                      </div>

                      {detail.viewerMembership.canPost && !activeTopic.isLocked && (
                        <form onSubmit={(e) => void handleReplyTopic(e)}>
                          <label className="retro-label" htmlFor="comm-topic-reply">
                            Post Reply
                          </label>
                          <textarea
                            id="comm-topic-reply"
                            className="retro-textarea"
                            rows={3}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            required
                          />
                          <button
                            type="submit"
                            className="retro-btn retro-btn-primary"
                            style={{ marginTop: "6px" }}
                          >
                            Reply
                          </button>
                        </form>
                      )}
                    </div>
                  ) : (
                    <>
                      {detail.viewerMembership.canPost && (
                        <form
                          onSubmit={(e) => void handleCreateTopic(e)}
                          style={{
                            border: "1px solid #9db2ce",
                            background: "#f4f7fb",
                            padding: "10px",
                            marginBottom: "12px",
                          }}
                        >
                          <div className="retro-form-row">
                            <label className="retro-label" htmlFor="comm-new-topic-title">
                              New Discussion Topic Title
                            </label>
                            <input
                              id="comm-new-topic-title"
                              type="text"
                              className="retro-input"
                              value={newTopicTitle}
                              onChange={(e) => setNewTopicTitle(e.target.value)}
                              required
                            />
                          </div>
                          <div className="retro-form-row">
                            <label className="retro-label" htmlFor="comm-new-topic-body">
                              Body (BBCode supported)
                            </label>
                            <textarea
                              id="comm-new-topic-body"
                              className="retro-textarea"
                              rows={3}
                              value={newTopicBody}
                              onChange={(e) => setNewTopicBody(e.target.value)}
                              required
                            />
                          </div>
                          <button type="submit" className="retro-btn retro-btn-primary">
                            Create Discussion Topic
                          </button>
                        </form>
                      )}

                      {topics.length === 0 ? (
                        <p className="retro-help">No discussion topics in this community yet.</p>
                      ) : (
                        <div className="retro-table-wrap">
                          <table className="retro-table">
                            <thead>
                              <tr>
                                <th>Topic</th>
                                <th>Author</th>
                                <th>Replies</th>
                                <th>Last Activity</th>
                              </tr>
                            </thead>
                            <tbody>
                              {topics.map((tp) => (
                                <tr key={tp.id}>
                                  <td>
                                    <button
                                      type="button"
                                      onClick={() => void openTopic(tp.id)}
                                      style={{
                                        background: "none",
                                        border: "none",
                                        color: "#1a4d8f",
                                        textDecoration: "underline",
                                        cursor: "pointer",
                                        font: "inherit",
                                        padding: 0,
                                      }}
                                    >
                                      {tp.isPinned ? "[Pinned] " : ""}
                                      {tp.isLocked ? "[Locked] " : ""}
                                      {tp.title}
                                    </button>
                                  </td>
                                  <td>@{tp.authorUsername}</td>
                                  <td>{tp.repliesCount}</td>
                                  <td>{new Date(tp.lastActivityAt).toLocaleString()}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {tab === "chat" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Community Group Chat</h3>
                  {detail.community.chatConversationId &&
                  detail.viewerMembership.status === "active" ? (
                    <Link
                      href={`/messages/im/${encodeURIComponent(
                        detail.community.chatConversationId,
                      )}`}
                      className="retro-btn retro-btn-primary"
                      style={{ textDecoration: "none" }}
                    >
                      Open Community Live Chat in Instant Messenger
                    </Link>
                  ) : (
                    <p className="retro-help">
                      {detail.community.chatConversationId
                        ? "Join this community to participate in its linked live chat."
                        : "Community live chat is disabled for this community."}
                    </p>
                  )}
                </div>
              )}

              {tab === "members" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Community Members ({members.length})</h3>
                  {detail.viewerMembership.canModerate && (
                    <form
                      onSubmit={(e) => void handleInviteMember(e)}
                      style={{ display: "flex", gap: "6px", marginBottom: "12px" }}
                    >
                      <input
                        type="text"
                        className="retro-input"
                        style={{ maxWidth: "240px" }}
                        value={inviteUsername}
                        onChange={(e) => setInviteUsername(e.target.value)}
                        placeholder="Invite member by username..."
                        required
                      />
                      <button type="submit" className="retro-btn retro-btn-primary">
                        Send Native Invite
                      </button>
                    </form>
                  )}

                  {joinRequests.length > 0 && (
                    <div className="retro-alert retro-alert-info" style={{ marginBottom: "12px" }}>
                      <strong>Pending Join Requests ({joinRequests.length})</strong>
                      {joinRequests.map((jr) => (
                        <div
                          key={jr.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginTop: "6px",
                          }}
                        >
                          <span>
                            {jr.displayName} (@{jr.username}) {jr.note ? `— "${jr.note}"` : ""}
                          </span>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="retro-btn retro-btn-primary"
                              onClick={() =>
                                session?.csrfToken &&
                                void phase8Api
                                  .decideCommunityJoinRequest(
                                    slug,
                                    jr.id,
                                    "approve",
                                    session.csrfToken,
                                  )
                                  .then(() => {
                                    setJoinRequests((prev) => prev.filter((x) => x.id !== jr.id));
                                    void loadDetail();
                                  })
                              }
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="retro-btn"
                              onClick={() =>
                                session?.csrfToken &&
                                void phase8Api
                                  .decideCommunityJoinRequest(
                                    slug,
                                    jr.id,
                                    "decline",
                                    session.csrfToken,
                                  )
                                  .then(() =>
                                    setJoinRequests((prev) => prev.filter((x) => x.id !== jr.id)),
                                  )
                              }
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="retro-table-wrap">
                    <table className="retro-table">
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Role</th>
                          <th>Joined</th>
                          {detail.viewerMembership.canManage && <th>Manage</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.userId}>
                            <td>
                              <Link href={`/u/${encodeURIComponent(m.username)}`}>
                                {m.displayName} (@{m.username})
                              </Link>
                            </td>
                            <td>{m.role}</td>
                            <td>{new Date(m.joinedAt).toLocaleDateString()}</td>
                            {detail.viewerMembership.canManage && (
                              <td style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                                {m.role !== "owner" && session?.csrfToken && (
                                  <>
                                    <button
                                      type="button"
                                      className="retro-btn"
                                      onClick={() =>
                                        void phase8Api
                                          .setCommunityMemberRole(
                                            slug,
                                            m.userId,
                                            m.role === "moderator" ? "member" : "moderator",
                                            session.csrfToken!,
                                          )
                                          .then(() =>
                                            phase8Api
                                              .listCommunityMembers(slug)
                                              .then((r) => r.ok && setMembers(r.data.items)),
                                          )
                                      }
                                    >
                                      {m.role === "moderator" ? "Demote" : "Make Mod"}
                                    </button>
                                    {detail.viewerMembership.role === "owner" && (
                                      <button
                                        type="button"
                                        className="retro-btn"
                                        onClick={() =>
                                          void phase8Api
                                            .transferCommunityOwnership(
                                              slug,
                                              m.userId,
                                              session.csrfToken!,
                                            )
                                            .then(() => void loadDetail())
                                        }
                                      >
                                        Transfer Ownership
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="retro-btn retro-btn-danger"
                                      onClick={() =>
                                        void phase8Api
                                          .removeOrBanCommunityMember(
                                            slug,
                                            m.userId,
                                            "remove",
                                            session.csrfToken!,
                                          )
                                          .then(() =>
                                            phase8Api
                                              .listCommunityMembers(slug)
                                              .then((r) => r.ok && setMembers(r.data.items)),
                                          )
                                      }
                                    >
                                      Remove
                                    </button>
                                  </>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === "rules" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Community Rules &amp; Platform Safety</h3>
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {detail.community.rulesText ||
                      "Standard platform rules and mutual respect apply to all discussions and chats."}
                  </p>
                </div>
              )}

              {tab === "activity" && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Recent Community Activity</h3>
                  {activity.length === 0 ? (
                    <p className="retro-help">No recent activity recorded.</p>
                  ) : (
                    <ul style={{ paddingLeft: "18px" }}>
                      {activity.map((ev) => (
                        <li key={ev.id} style={{ marginBottom: "6px" }}>
                          <strong>{ev.summaryText}</strong>{" "}
                          <span className="retro-help">
                            ({new Date(ev.createdAt).toLocaleString()})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {tab === "settings" && detail.viewerMembership.canManage && (
                <form onSubmit={(e) => void handleSaveSettings(e)}>
                  <h3 style={{ marginTop: 0 }}>Community Settings (Moderated Revision)</h3>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="edit-comm-name">
                      Name
                    </label>
                    <input
                      id="edit-comm-name"
                      type="text"
                      className="retro-input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="edit-comm-desc">
                      Description
                    </label>
                    <textarea
                      id="edit-comm-desc"
                      className="retro-textarea"
                      rows={3}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      required
                    />
                  </div>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="edit-comm-welcome">
                      Welcome Text
                    </label>
                    <textarea
                      id="edit-comm-welcome"
                      className="retro-textarea"
                      rows={2}
                      value={editWelcome}
                      onChange={(e) => setEditWelcome(e.target.value)}
                    />
                  </div>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="edit-comm-rules">
                      Rules
                    </label>
                    <textarea
                      id="edit-comm-rules"
                      className="retro-textarea"
                      rows={3}
                      value={editRules}
                      onChange={(e) => setEditRules(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="retro-btn retro-btn-primary">
                    Submit Community Update
                  </button>
                </form>
              )}
            </div>
          </section>

          {showReport && (
            <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
              <div className="admin-modal">
                <h3 style={{ marginTop: 0 }}>Report Community: {detail.community.name}</h3>
                <form onSubmit={(e) => void handleSubmitReport(e)}>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="comm-report-cat">
                      Safety Category
                    </label>
                    <select
                      id="comm-report-cat"
                      className="retro-input"
                      value={reportCategory}
                      onChange={(e) => setReportCategory(e.target.value)}
                    >
                      <option value="harassment_or_abuse">Harassment or abuse</option>
                      <option value="hate_speech">Hate speech</option>
                      <option value="minor_safety_concern">Minor safety concern (Urgent)</option>
                      <option value="spam_or_scam">Spam or scam</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="comm-report-reason">
                      Details
                    </label>
                    <textarea
                      id="comm-report-reason"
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
                      Submit Report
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
        </>
      )}
    </PublicShell>
  );
}
