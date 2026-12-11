"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { RetroIcon } from "@/components/RetroIcon";
import { ThemePanelOrnaments } from "@/components/themes/ThemeStage";
import { forumsApi, type ForumIndexGroup } from "@/lib/forums-api";

export default function ForumIndexPage() {
  const [groups, setGroups] = useState<ForumIndexGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    forumsApi
      .getIndex()
      .then((res) => setGroups(res.groups))
      .catch(() =>
        setError("Forum boards are temporarily unavailable. Please try refreshing in a moment."),
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <PublicShell activeNav="forum">
      <div className="retro-panel" role="region" aria-labelledby="heading-classic-forums">
        <ThemePanelOrnaments />
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 id="heading-classic-forums" style={{ margin: 0, fontSize: "13px" }}>
            <RetroIcon name="forum" size={15} /> Classic Forums
          </h1>
          <nav
            aria-label="Forum quick links"
            style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}
          >
            <Link href="/forum/recent" className="retro-btn retro-btn-compact">
              Recent Topics
            </Link>
            <Link href="/forum/unanswered" className="retro-btn retro-btn-compact">
              Unanswered
            </Link>
            <Link href="/forum/search" className="retro-btn retro-btn-compact">
              Search Forums
            </Link>
            <Link href="/forum/my-topics" className="retro-btn retro-btn-compact">
              My Topics &amp; Signature
            </Link>
          </nav>
        </div>
        <div className="retro-panel-body">
          <p className="retro-help" style={{ marginTop: 0 }}>
            Community discussion boards — chronological early-2000s bulletin board with full
            moderation and safety protections.
          </p>

          {loading && (
            <div className="retro-notice" role="status" aria-live="polite">
              Loading forum boards...
            </div>
          )}

          {error && (
            <div className="retro-notice retro-notice-error" role="alert">
              <RetroIcon name="alert" size={14} /> {error}
            </div>
          )}

          {!loading && !error && groups.length === 0 && (
            <div className="retro-notice">No public forum boards are currently available.</div>
          )}
        </div>
      </div>

      {!loading &&
        !error &&
        groups.map((group) => (
          <section key={group.id} className="retro-panel" style={{ marginTop: "12px" }}>
            <header className="retro-panel-header">
              <h2 style={{ margin: 0, fontSize: "12.5px" }}>{group.name}</h2>
              {group.description && (
                <p style={{ margin: "2px 0 0", fontSize: "11px", opacity: 0.9 }}>
                  {group.description}
                </p>
              )}
            </header>
            <div className="retro-panel-body" style={{ padding: 0 }}>
              <table className="retro-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left", padding: "6px 10px" }}>Board</th>
                    <th style={{ textAlign: "center", padding: "6px 10px", width: "90px" }}>
                      Topics
                    </th>
                    <th style={{ textAlign: "center", padding: "6px 10px", width: "90px" }}>
                      Replies
                    </th>
                    <th style={{ textAlign: "right", padding: "6px 10px", width: "150px" }}>
                      Last Activity
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {group.forums.map((board) => (
                    <tr key={board.id}>
                      <td style={{ padding: "8px 10px" }}>
                        <Link
                          href={`/forum/${board.slug}`}
                          style={{ fontWeight: 700, fontSize: "12.5px" }}
                        >
                          {board.name}
                        </Link>
                        {board.isStaffOnlyTopics && (
                          <span className="retro-badge" style={{ marginLeft: "6px" }}>
                            Staff Topics
                          </span>
                        )}
                        {board.description && (
                          <div className="retro-help" style={{ marginTop: "2px" }}>
                            {board.description}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 10px", fontWeight: 700 }}>
                        {board.topicsCount}
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 10px", fontWeight: 700 }}>
                        {board.repliesCount}
                      </td>
                      <td style={{ textAlign: "right", padding: "8px 10px", fontSize: "11px" }}>
                        {board.lastActivityAt
                          ? new Date(board.lastActivityAt).toLocaleDateString()
                          : "No topics yet"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
    </PublicShell>
  );
}
