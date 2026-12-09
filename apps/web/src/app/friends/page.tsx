"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import { publicApiRequest, type FriendsOverviewResponse } from "../../lib/public-api";

interface BlocksResponse {
  items: Array<{
    userId: string;
    username: string;
    displayName: string;
    blockedAt: string;
  }>;
}

export default function FriendsPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [overview, setOverview] = useState<FriendsOverviewResponse | null>(null);
  const [blocks, setBlocks] = useState<BlocksResponse["items"]>([]);
  const [topOrder, setTopOrder] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const sessRes = await authApiRequest<AuthSessionResponse>("/session");
    if (!sessRes.ok || !sessRes.data.authenticated) {
      setSession(sessRes.ok ? sessRes.data : null);
      setOverview(null);
      setLoading(false);
      return;
    }
    setSession(sessRes.data);

    const [friendsRes, blocksRes] = await Promise.all([
      publicApiRequest<FriendsOverviewResponse>("/friends"),
      publicApiRequest<BlocksResponse>("/blocks"),
    ]);

    if (friendsRes.ok) {
      setOverview(friendsRes.data);
      setTopOrder(friendsRes.data.topFriends.map((t) => t.userId));
    }
    if (blocksRes.ok) {
      setBlocks(blocksRes.data.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function respondRequest(requestId: string, action: "accept" | "reject" | "cancel") {
    setBusy(true);
    setNotice(null);
    const res = await publicApiRequest(
      `/friends/requests/${encodeURIComponent(requestId)}/${action}`,
      { method: "POST", csrfToken: session?.csrfToken ?? null },
    );
    setBusy(false);
    if (res.ok) {
      setNotice({ kind: "ok", text: `Friend request ${action}ed.` });
      await loadAll();
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  }

  async function handleRemoveFriend(friendUserId: string) {
    setBusy(true);
    setNotice(null);
    const res = await publicApiRequest(`/friends/${encodeURIComponent(friendUserId)}`, {
      method: "DELETE",
      csrfToken: session?.csrfToken ?? null,
    });
    setBusy(false);
    if (res.ok) {
      setNotice({ kind: "ok", text: "Friend removed." });
      await loadAll();
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  }

  function toggleTopFriend(userId: string) {
    setTopOrder((prev) => {
      if (prev.includes(userId)) {
        return prev.filter((id) => id !== userId);
      }
      if (prev.length >= 8) return prev;
      return [...prev, userId];
    });
  }

  function moveTopFriend(index: number, delta: -1 | 1) {
    setTopOrder((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved!);
      return copy;
    });
  }

  async function saveTopFriends() {
    setBusy(true);
    setNotice(null);
    const res = await publicApiRequest("/me/top-friends", {
      method: "PUT",
      csrfToken: session?.csrfToken ?? null,
      body: { friendUserIds: topOrder },
    });
    setBusy(false);
    if (res.ok) {
      setNotice({ kind: "ok", text: "Top Friends order saved." });
      await loadAll();
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  }

  async function handleUnblock(userId: string) {
    setBusy(true);
    setNotice(null);
    const res = await publicApiRequest(`/blocks/${encodeURIComponent(userId)}`, {
      method: "DELETE",
      csrfToken: session?.csrfToken ?? null,
    });
    setBusy(false);
    if (res.ok) {
      setNotice({ kind: "ok", text: "Member unblocked." });
      await loadAll();
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  }

  const friendMap = new Map((overview?.friends ?? []).map((f) => [f.userId, f]));

  return (
    <PublicShell activeNav="friends" sessionOverride={session} onSessionChange={setSession}>
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body" role="status" aria-live="polite">
            Loading Friends &amp; Requests...
          </div>
        </section>
      ) : !session?.authenticated || !overview ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Sign In Required</div>
          <div className="retro-panel-body">
            <p style={{ margin: "0 0 10px" }}>
              Sign in to manage your Friends, Friend Requests, Top Friends, and Blocked Users.
            </p>
            <Link href="/login" className="retro-btn retro-btn-primary">
              Sign In
            </Link>
          </div>
        </section>
      ) : (
        <>
          {notice && (
            <div
              className={`retro-alert ${
                notice.kind === "ok" ? "retro-alert-success" : "retro-alert-error"
              }`}
              role="status"
              aria-live="polite"
            >
              {notice.text}
            </div>
          )}

          {/* Incoming & Outgoing Requests */}
          <div className="retro-directory-grid">
            <section className="retro-panel">
              <div className="retro-panel-header">
                <RetroIcon name="friend-add" size={14} /> Incoming Friend Requests (
                {overview.incomingRequests.length})
              </div>
              <div className="retro-panel-body">
                {overview.incomingRequests.length === 0 ? (
                  <p className="retro-help" style={{ margin: 0 }}>
                    No incoming friend requests.
                  </p>
                ) : (
                  overview.incomingRequests.map((req) => (
                    <div
                      key={req.requestId}
                      className="retro-member-card"
                      style={{ marginBottom: "8px" }}
                    >
                      <ProfileAvatar
                        mediaId={req.avatarMediaId}
                        displayName={req.displayName}
                        size={48}
                      />
                      <div style={{ flex: 1 }}>
                        <Link
                          href={`/u/${encodeURIComponent(req.username)}`}
                          style={{ fontWeight: 700 }}
                        >
                          {req.displayName}
                        </Link>{" "}
                        <span className="retro-help">@{req.username}</span>
                        <div className="retro-actions" style={{ marginTop: "6px" }}>
                          <button
                            type="button"
                            className="retro-btn retro-btn-primary"
                            disabled={busy}
                            onClick={() => void respondRequest(req.requestId, "accept")}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="retro-btn"
                            disabled={busy}
                            onClick={() => void respondRequest(req.requestId, "reject")}
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="retro-panel">
              <div className="retro-panel-header">
                Outgoing Friend Requests ({overview.outgoingRequests.length})
              </div>
              <div className="retro-panel-body">
                {overview.outgoingRequests.length === 0 ? (
                  <p className="retro-help" style={{ margin: 0 }}>
                    No outgoing friend requests.
                  </p>
                ) : (
                  overview.outgoingRequests.map((req) => (
                    <div
                      key={req.requestId}
                      className="retro-member-card"
                      style={{ marginBottom: "8px" }}
                    >
                      <ProfileAvatar
                        mediaId={req.avatarMediaId}
                        displayName={req.displayName}
                        size={48}
                      />
                      <div style={{ flex: 1 }}>
                        <Link
                          href={`/u/${encodeURIComponent(req.username)}`}
                          style={{ fontWeight: 700 }}
                        >
                          {req.displayName}
                        </Link>{" "}
                        <span className="retro-help">@{req.username}</span>
                        <div className="retro-actions" style={{ marginTop: "6px" }}>
                          <button
                            type="button"
                            className="retro-btn"
                            disabled={busy}
                            onClick={() => void respondRequest(req.requestId, "cancel")}
                          >
                            Cancel Request
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Top Friends Ordering (Up to 8) */}
          <section className="retro-panel">
            <div className="retro-panel-header retro-panel-header-flex">
              <span>
                <RetroIcon name="star" size={14} /> Top Friends Order ({topOrder.length}/8)
              </span>
              <button
                type="button"
                className="retro-btn retro-btn-primary"
                disabled={busy}
                onClick={() => void saveTopFriends()}
              >
                Save Top Friends
              </button>
            </div>
            <div className="retro-panel-body">
              {topOrder.length === 0 ? (
                <p className="retro-help" style={{ margin: 0 }}>
                  Select up to 8 friends from your Friends list below to feature them on your
                  profile.
                </p>
              ) : (
                <ol style={{ margin: 0, paddingLeft: "20px" }}>
                  {topOrder.map((fid, idx) => {
                    const f = friendMap.get(fid);
                    if (!f) return null;
                    return (
                      <li key={fid} style={{ marginBottom: "6px" }}>
                        <strong>{f.displayName}</strong> (@{f.username}){" "}
                        <button
                          type="button"
                          className="retro-btn"
                          style={{ padding: "2px 6px", fontSize: "11px" }}
                          disabled={idx === 0}
                          onClick={() => moveTopFriend(idx, -1)}
                        >
                          Up
                        </button>{" "}
                        <button
                          type="button"
                          className="retro-btn"
                          style={{ padding: "2px 6px", fontSize: "11px" }}
                          disabled={idx === topOrder.length - 1}
                          onClick={() => moveTopFriend(idx, 1)}
                        >
                          Down
                        </button>{" "}
                        <button
                          type="button"
                          className="retro-btn"
                          style={{ padding: "2px 6px", fontSize: "11px" }}
                          onClick={() => toggleTopFriend(fid)}
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </section>

          {/* All Friends */}
          <section className="retro-panel">
            <div className="retro-panel-header">
              <RetroIcon name="friend-ok" size={14} /> My Friends ({overview.friends.length})
            </div>
            <div className="retro-panel-body">
              {overview.friends.length === 0 ? (
                <p style={{ margin: 0 }}>
                  You haven&apos;t added any friends yet. <Link href="/browse">Browse members</Link>{" "}
                  to connect!
                </p>
              ) : (
                <div className="retro-directory-grid">
                  {overview.friends.map((f) => {
                    const inTop = topOrder.includes(f.userId);
                    return (
                      <div key={f.userId} className="retro-member-card">
                        <ProfileAvatar
                          mediaId={f.avatarMediaId}
                          displayName={f.displayName}
                          size={58}
                        />
                        <div style={{ flex: 1 }}>
                          <Link
                            href={`/u/${encodeURIComponent(f.username)}`}
                            style={{ fontWeight: 700 }}
                          >
                            {f.displayName}
                          </Link>
                          <div className="retro-help">@{f.username}</div>
                          <div className="retro-actions" style={{ marginTop: "6px" }}>
                            <button
                              type="button"
                              className="retro-btn"
                              disabled={!inTop && topOrder.length >= 8}
                              onClick={() => toggleTopFriend(f.userId)}
                            >
                              {inTop ? "In Top Friends" : "Add to Top 8"}
                            </button>
                            <button
                              type="button"
                              className="retro-btn retro-btn-danger"
                              disabled={busy}
                              onClick={() => void handleRemoveFriend(f.userId)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Blocked Users */}
          <section className="retro-panel">
            <div className="retro-panel-header">
              <RetroIcon name="block" size={14} /> Blocked Users ({blocks.length})
            </div>
            <div className="retro-panel-body">
              {blocks.length === 0 ? (
                <p className="retro-help" style={{ margin: 0 }}>
                  You have not blocked any members.
                </p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: "18px" }}>
                  {blocks.map((b) => (
                    <li key={b.userId} style={{ marginBottom: "6px" }}>
                      <strong>{b.displayName}</strong> (@{b.username}) — blocked{" "}
                      {new Date(b.blockedAt).toLocaleDateString()}{" "}
                      <button
                        type="button"
                        className="retro-btn"
                        style={{ padding: "2px 8px", fontSize: "11px" }}
                        disabled={busy}
                        onClick={() => void handleUnblock(b.userId)}
                      >
                        Unblock
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </PublicShell>
  );
}
