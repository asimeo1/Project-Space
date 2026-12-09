"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import { publicApiRequest } from "../../lib/public-api";

interface FavoritesResponse {
  items: Array<{
    userId: string;
    username: string;
    displayName: string;
    avatarMediaId: string | null;
    avatarUrl: string | null;
    headline: string | null;
    savedAt: string;
  }>;
}

export default function FavoritesPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [items, setItems] = useState<FavoritesResponse["items"]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFavorites = useCallback(async () => {
    setLoading(true);
    const sessRes = await authApiRequest<AuthSessionResponse>("/session");
    if (!sessRes.ok || !sessRes.data.authenticated) {
      setSession(sessRes.ok ? sessRes.data : null);
      setItems([]);
      setLoading(false);
      return;
    }
    setSession(sessRes.data);
    const res = await publicApiRequest<FavoritesResponse>("/favorites");
    if (res.ok) setItems(res.data.items);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadFavorites();
  }, [loadFavorites]);

  async function handleRemove(targetUserId: string) {
    setBusyId(targetUserId);
    await publicApiRequest(`/favorites/${encodeURIComponent(targetUserId)}`, {
      method: "DELETE",
      csrfToken: session?.csrfToken ?? null,
    });
    setBusyId(null);
    await loadFavorites();
  }

  return (
    <PublicShell activeNav="favorites" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header">
          <RetroIcon name="star" size={14} /> Saved Favorite Profiles
        </div>
        <div className="retro-panel-body">
          {loading ? (
            <p style={{ margin: 0 }} role="status" aria-live="polite">
              Loading Favorites...
            </p>
          ) : !session?.authenticated ? (
            <div>
              <p style={{ margin: "0 0 10px" }}>
                Sign in to save and organize your favorite member profiles.
              </p>
              <Link href="/login" className="retro-btn retro-btn-primary">
                Sign In
              </Link>
            </div>
          ) : items.length === 0 ? (
            <p style={{ margin: 0 }}>
              You haven&apos;t saved any Favorite profiles yet. Visit any member profile and click{" "}
              <strong>Add to Favorites</strong> in their Contact Panel, or{" "}
              <Link href="/browse">browse the member directory</Link>.
            </p>
          ) : (
            <div className="retro-directory-grid">
              {items.map((item) => (
                <article key={item.userId} className="retro-member-card">
                  <ProfileAvatar
                    mediaId={item.avatarMediaId}
                    displayName={item.displayName}
                    size={58}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link
                      href={`/u/${encodeURIComponent(item.username)}`}
                      style={{ fontWeight: 700 }}
                    >
                      {item.displayName}
                    </Link>
                    <div className="retro-help">@{item.username}</div>
                    {item.headline && (
                      <p style={{ margin: "4px 0 6px", fontSize: "11.5px" }}>{item.headline}</p>
                    )}
                    <button
                      type="button"
                      className="retro-btn"
                      disabled={busyId === item.userId}
                      onClick={() => void handleRemove(item.userId)}
                    >
                      {busyId === item.userId ? "Removing..." : "Remove Favorite"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
