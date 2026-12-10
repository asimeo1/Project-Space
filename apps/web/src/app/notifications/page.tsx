"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import {
  socialApi,
  type NotificationItemDto,
  type NotificationPrefsDto,
} from "../../lib/social-api";

export default function NotificationsPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [items, setItems] = useState<NotificationItemDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPrefsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [nRes, pRes] = await Promise.all([
      socialApi.listNotifications(),
      socialApi.getNotificationPreferences(),
    ]);
    if (nRes.ok) {
      setItems(nRes.data.items);
      setUnreadCount(nRes.data.unreadCount);
    }
    if (pRes.ok) setPrefs(pRes.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setSession(res.data);
        if (res.data.authenticated) {
          void loadAll();
        } else {
          setLoading(false);
        }
      } else {
        setLoading(false);
      }
    });
  }, [loadAll]);

  async function handleMarkAllRead() {
    if (!session?.authenticated) return;
    const res = await socialApi.markNotificationsRead({ markAll: true }, session.csrfToken ?? null);
    if (res.ok) {
      setNotice("All notifications marked as read.");
      await loadAll();
    }
  }

  async function handleTogglePref(key: keyof NotificationPrefsDto, val: boolean) {
    if (!session?.authenticated) return;
    const res = await socialApi.updateNotificationPreferences(
      { [key]: val },
      session.csrfToken ?? null,
    );
    if (res.ok) {
      setPrefs(res.data);
      setNotice("Notification preferences updated.");
    }
  }

  return (
    <PublicShell activeNav="notifications" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <span>Notifications ({unreadCount} unread)</span>
          {session?.authenticated && unreadCount > 0 && (
            <button
              type="button"
              className="retro-btn"
              style={{ padding: "2px 8px", fontSize: "11px" }}
              onClick={() => void handleMarkAllRead()}
            >
              Mark All Read
            </button>
          )}
        </div>
        <div className="retro-panel-body">
          {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              Please <Link href="/login">sign in</Link> to view your notifications.
            </div>
          ) : loading ? (
            <p>Loading notifications...</p>
          ) : items.length === 0 ? (
            <p className="retro-help" style={{ margin: 0 }}>
              You have no notifications right now. Notifications automatically revalidate live
              visibility and blocks so deleted or blocked content is never leaked.
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {items.map((n) => (
                <li
                  key={n.id}
                  style={{
                    borderBottom: "1px dotted #c5d0df",
                    padding: "8px 6px",
                    background: n.isRead ? "transparent" : "#fffbe6",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <Link href={n.linkPath} style={{ fontWeight: n.isRead ? 400 : 700 }}>
                      {n.title}
                    </Link>
                    <div className="retro-help">{new Date(n.updatedAt).toLocaleString()}</div>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      className="retro-btn"
                      style={{ fontSize: "11px", padding: "2px 6px" }}
                      onClick={async () => {
                        await socialApi.markNotificationsRead(
                          { notificationIds: [n.id] },
                          session.csrfToken ?? null,
                        );
                        await loadAll();
                      }}
                    >
                      Mark Read
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {session?.authenticated && prefs && (
        <section className="retro-panel">
          <div className="retro-panel-header">Notification Preferences</div>
          <div className="retro-panel-body">
            <div style={{ display: "grid", gap: "6px", fontSize: "12px" }}>
              {(
                [
                  ["notifyComments", "Comments on my posts & blogs"],
                  ["notifyReactions", "Reactions & Kudos"],
                  ["notifyBlogSubscriptions", "New blogs from subscribed authors"],
                  ["notifyBulletins", "Replies on my bulletins"],
                  ["notifyFriendActivity", "Moderation & account status notices"],
                  ["notifyPrivateMail", "New Private Mail messages"],
                  ["notifyInstantMessages", "Instant Messages & Group Chats"],
                  ["notifyMessageRequests", "Incoming Message Requests"],
                  ["notifyGroupInvites", "Group Chat Invitations"],
                  ["notifyCommunityInvites", "Community Invitations"],
                  ["notifyCommunityAnnouncements", "Community Announcements"],
                  ["notifyProgression", "Level-ups, rank promotions & achievements"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[key])}
                    onChange={(e) => void handleTogglePref(key, e.target.checked)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </section>
      )}
    </PublicShell>
  );
}
