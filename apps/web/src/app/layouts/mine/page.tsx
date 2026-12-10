"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  fetchMyLayoutSubmissions,
  withdrawOrRetireMyLayout,
  type MyLayoutSubmissionItem,
} from "../../../lib/layouts-api";

export default function MyLayoutSubmissionsPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [items, setItems] = useState<MyLayoutSubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    setLoading(true);
    const sessRes = await authApiRequest<AuthSessionResponse>("/session");
    if (sessRes.ok) {
      setSession(sessRes.data);
      if (sessRes.data.authenticated) {
        const res = await fetchMyLayoutSubmissions();
        if (res.ok) setItems(res.data.items);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  const handleLifecycle = async (layoutId: string, mode: "withdraw" | "retire") => {
    if (!session?.csrfToken) return;
    const res = await withdrawOrRetireMyLayout(session.csrfToken, layoutId, mode);
    if (res.ok) {
      setNotice(`Layout status updated to "${res.data.status}".`);
      await loadMine();
    }
  };

  return (
    <PublicShell activeNav="layouts" sessionOverride={session} onSessionChange={setSession}>
      <div className="retro-panel">
        <div
          className="retro-panel-header"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>My Community Layout Submissions</span>
          <div style={{ display: "flex", gap: "6px" }}>
            <Link href="/layouts" className="retro-btn" style={{ textDecoration: "none" }}>
              Browse Library
            </Link>
            <Link
              href="/layouts/submit"
              className="retro-btn retro-btn-primary"
              style={{ textDecoration: "none" }}
            >
              + Submit New Layout
            </Link>
          </div>
        </div>
        <div className="retro-panel-body">
          {notice && <div className="retro-alert retro-alert-success">{notice}</div>}
          {loading ? (
            <p>Loading your submissions...</p>
          ) : !session?.authenticated ? (
            <p>
              Please <Link href="/login">sign in</Link> to manage your submitted community layouts.
            </p>
          ) : items.length === 0 ? (
            <p>
              You haven&apos;t submitted any community layouts yet. Design a theme in{" "}
              <Link href="/profile/studio">Profile Studio</Link> and click{" "}
              <Link href="/layouts/submit">Submit a Layout</Link>.
            </p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                  <th style={{ padding: "6px", border: "1px solid #b5c3d6" }}>Title</th>
                  <th style={{ padding: "6px", border: "1px solid #b5c3d6" }}>Status</th>
                  <th style={{ padding: "6px", border: "1px solid #b5c3d6" }}>Rev</th>
                  <th style={{ padding: "6px", border: "1px solid #b5c3d6" }}>Applies / ★</th>
                  <th style={{ padding: "6px", border: "1px solid #b5c3d6" }}>Reviewer Notes</th>
                  <th style={{ padding: "6px", border: "1px solid #b5c3d6" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td style={{ padding: "6px", border: "1px solid #b5c3d6" }}>
                      <strong>{item.title}</strong>
                      <div style={{ fontSize: "11px", color: "#555" }}>{item.slug}</div>
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #b5c3d6" }}>
                      <code>{item.status}</code>
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #b5c3d6" }}>
                      v{item.latestRevisionNumber} ({item.latestRevisionStatus})
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #b5c3d6" }}>
                      {item.qualifiedApplyCount} / {item.favoritesCount}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #b5c3d6" }}>
                      {item.latestReviewNotes ?? "Awaiting moderation review"}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #b5c3d6" }}>
                      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                        {item.status === "published" && (
                          <>
                            <Link
                              href={`/layouts/${encodeURIComponent(item.slug)}`}
                              className="retro-btn"
                              style={{ textDecoration: "none", fontSize: "11px" }}
                            >
                              View Live
                            </Link>
                            <button
                              type="button"
                              className="retro-btn"
                              style={{ fontSize: "11px" }}
                              onClick={() => void handleLifecycle(item.id, "retire")}
                            >
                              Retire
                            </button>
                          </>
                        )}
                        {item.status === "pending_human_review" && (
                          <button
                            type="button"
                            className="retro-btn"
                            style={{ fontSize: "11px" }}
                            onClick={() => void handleLifecycle(item.id, "withdraw")}
                          >
                            Withdraw
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
