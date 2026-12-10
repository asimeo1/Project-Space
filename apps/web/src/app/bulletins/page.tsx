"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import { socialApi, type BulletinItemDto, type BulletinScope } from "../../lib/social-api";

export default function BulletinsBoardPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [scope, setScope] = useState<BulletinScope>("public");
  const [items, setItems] = useState<BulletinItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadBulletins = useCallback(async (nextScope: BulletinScope) => {
    setLoading(true);
    setErrorMsg(null);
    const res = await socialApi.listBulletins(nextScope);
    if (res.ok) {
      setItems(res.data.items);
    } else {
      setItems([]);
      setErrorMsg(res.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void authApiRequest<AuthSessionResponse>("/session").then(async (res) => {
      if (!active) return;
      if (res.ok) {
        setSession(res.data);
        const initial: BulletinScope = res.data.authenticated ? "friends" : "public";
        setScope(initial);
        await loadBulletins(initial);
      } else {
        await loadBulletins("public");
      }
    });
    return () => {
      active = false;
    };
  }, [loadBulletins]);

  function switchScope(next: BulletinScope) {
    setScope(next);
    void loadBulletins(next);
  }

  return (
    <PublicShell activeNav="bulletins" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <span>Classic Bulletin Board (Temporary 24h–7d Broadcasts)</span>
          <Link
            href="/bulletins/new"
            className="retro-btn"
            style={{ padding: "2px 8px", fontSize: "11px" }}
          >
            + Post Bulletin
          </Link>
        </div>
        <div className="retro-panel-body">
          <div className="retro-actions" style={{ marginBottom: "10px" }}>
            {session?.authenticated && (
              <button
                type="button"
                className={`retro-btn${scope === "friends" ? " retro-btn-primary" : ""}`}
                onClick={() => switchScope("friends")}
              >
                Friends Board
              </button>
            )}
            <button
              type="button"
              className={`retro-btn${scope === "public" ? " retro-btn-primary" : ""}`}
              onClick={() => switchScope("public")}
            >
              Public Bulletins
            </button>
            {session?.authenticated && (
              <button
                type="button"
                className={`retro-btn${scope === "mine" ? " retro-btn-primary" : ""}`}
                onClick={() => switchScope("mine")}
              >
                My Bulletins
              </button>
            )}
          </div>

          {errorMsg && <div className="retro-alert retro-alert-error">{errorMsg}</div>}

          {loading ? (
            <p>Loading bulletins...</p>
          ) : items.length === 0 ? (
            <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
              No active bulletins in this board right now.{" "}
              <Link href="/bulletins/new">Post a temporary bulletin</Link> for your friends!
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr
                  style={{
                    background: "#eef3fa",
                    borderBottom: "1px solid #9aaac2",
                    textAlign: "left",
                  }}
                >
                  <th style={{ padding: "6px" }}>From</th>
                  <th style={{ padding: "6px" }}>Subject</th>
                  <th style={{ padding: "6px" }}>Replies</th>
                  <th style={{ padding: "6px" }}>Expires</th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr
                    key={b.id}
                    style={{
                      borderBottom: "1px dotted #c5d0df",
                      background: b.isRead === false ? "#fffbe6" : "transparent",
                    }}
                  >
                    <td style={{ padding: "6px" }}>
                      <Link href={`/u/${encodeURIComponent(b.author.username)}`}>
                        {b.author.displayName}
                      </Link>
                    </td>
                    <td style={{ padding: "6px" }}>
                      <Link
                        href={`/bulletins/${encodeURIComponent(b.id)}`}
                        style={{ fontWeight: b.isRead === false ? 700 : 400 }}
                      >
                        {b.subject}
                      </Link>{" "}
                      <span className="retro-badge" style={{ fontSize: "10px" }}>
                        {b.visibility.replace("_", " ")}
                      </span>
                    </td>
                    <td style={{ padding: "6px" }}>{b.repliesCount}</td>
                    <td style={{ padding: "6px", fontSize: "11px" }}>
                      {b.expiresAt ? new Date(b.expiresAt).toLocaleString() : b.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
