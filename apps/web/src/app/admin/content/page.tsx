"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { socialApi } from "../../../lib/social-api";

function AdminContentInner() {
  const { rbac } = useAdminContext();
  const [counts, setCounts] = useState<Record<string, Record<string, number>>>({});
  const [posts, setPosts] = useState<
    Array<{
      id: string;
      authorUsername: string;
      bodyPreview: string;
      visibility: string;
      status: string;
      createdAt: string;
    }>
  >([]);
  const [comments, setComments] = useState<
    Array<{
      id: string;
      targetType: string;
      targetId: string;
      authorUsername: string;
      bodyPreview: string;
      status: string;
      createdAt: string;
    }>
  >([]);
  const [hashtags, setHashtags] = useState<
    Array<{
      id: string;
      tag: string;
      displayTag: string;
      status: string;
      usageCount: number;
    }>
  >([]);
  const [reason, setReason] = useState("Policy violation verified by Trust & Safety review.");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await socialApi.adminContentOverview();
    if (res.ok) {
      setCounts(res.data.counts ?? {});
      setPosts(res.data.recentPosts ?? []);
      setComments(res.data.recentComments ?? []);
      setHashtags(res.data.hashtags ?? []);
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function moderatePost(postId: string, action: "remove" | "quarantine" | "restore") {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminModeratePost(postId, action, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Post ${postId.slice(0, 8)} updated (${action}).`);
      await loadAll();
    } else {
      setError(res.error.message);
    }
  }

  async function moderateComment(commentId: string, action: "remove" | "quarantine" | "restore") {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminModerateComment(commentId, action, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Comment ${commentId.slice(0, 8)} updated (${action}).`);
      await loadAll();
    } else {
      setError(res.error.message);
    }
  }

  async function updateHashtag(hashtagId: string, status: "active" | "restricted" | "blocked") {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminUpdateHashtag(hashtagId, status, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Hashtag updated to ${status}.`);
      await loadAll();
    } else {
      setError(res.error.message);
    }
  }

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {notice && <div className="admin-alert admin-alert-success">{notice}</div>}
      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <div className="admin-panel">
        <div className="admin-panel-header">Social Content Overview (Live DB Counts)</div>
        <div className="admin-panel-body">
          {loading ? (
            <p>Loading overview...</p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: "10px",
              }}
            >
              {Object.entries(counts).map(([group, breakdown]) => (
                <div
                  key={group}
                  style={{ border: "1px solid #cbd5e1", padding: "10px", background: "#f8fafc" }}
                >
                  <div style={{ fontSize: "11px", color: "#475569", textTransform: "uppercase" }}>
                    {group}
                  </div>
                  <div style={{ fontSize: "12px", marginTop: "4px" }}>
                    {Object.entries(breakdown ?? {}).map(([st, cnt]) => (
                      <div key={st}>
                        <strong>{st}:</strong> {cnt}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: "12px" }}>
            <label
              style={{ fontSize: "12px", fontWeight: 700, display: "block", marginBottom: "4px" }}
            >
              Mandatory Audit Reason for Moderation Actions
            </label>
            <input
              type="text"
              className="admin-input"
              style={{ width: "100%" }}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-header">Recent Posts ({posts.length})</div>
        <div className="admin-panel-body" style={{ overflowX: "auto" }}>
          <table
            className="admin-table"
            style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
          >
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                <th style={{ padding: "6px" }}>Author</th>
                <th style={{ padding: "6px" }}>Status</th>
                <th style={{ padding: "6px" }}>Visibility</th>
                <th style={{ padding: "6px" }}>Excerpt</th>
                <th style={{ padding: "6px" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "6px" }}>@{p.authorUsername}</td>
                  <td style={{ padding: "6px" }}>{p.status}</td>
                  <td style={{ padding: "6px" }}>{p.visibility}</td>
                  <td style={{ padding: "6px" }}>{(p.bodyPreview ?? "").slice(0, 90)}</td>
                  <td style={{ padding: "6px", display: "flex", gap: "4px" }}>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void moderatePost(p.id, "quarantine")}
                    >
                      Quarantine
                    </button>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void moderatePost(p.id, "remove")}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void moderatePost(p.id, "restore")}
                    >
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-header">Recent Comments ({comments.length})</div>
        <div className="admin-panel-body" style={{ overflowX: "auto" }}>
          <table
            className="admin-table"
            style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
          >
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                <th style={{ padding: "6px" }}>Author</th>
                <th style={{ padding: "6px" }}>Target</th>
                <th style={{ padding: "6px" }}>Status</th>
                <th style={{ padding: "6px" }}>Excerpt</th>
                <th style={{ padding: "6px" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {comments.map((c) => (
                <tr key={c.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "6px" }}>@{c.authorUsername}</td>
                  <td style={{ padding: "6px" }}>{c.targetType}</td>
                  <td style={{ padding: "6px" }}>{c.status}</td>
                  <td style={{ padding: "6px" }}>{(c.bodyPreview ?? "").slice(0, 80)}</td>
                  <td style={{ padding: "6px", display: "flex", gap: "4px" }}>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void moderateComment(c.id, "remove")}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void moderateComment(c.id, "restore")}
                    >
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-header">Hashtag Governance ({hashtags.length})</div>
        <div className="admin-panel-body" style={{ overflowX: "auto" }}>
          <table
            className="admin-table"
            style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
          >
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                <th style={{ padding: "6px" }}>Tag</th>
                <th style={{ padding: "6px" }}>Status</th>
                <th style={{ padding: "6px" }}>Usage</th>
                <th style={{ padding: "6px" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {hashtags.map((h) => (
                <tr key={h.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "6px" }}>#{h.displayTag}</td>
                  <td style={{ padding: "6px" }}>{h.status}</td>
                  <td style={{ padding: "6px" }}>{h.usageCount}</td>
                  <td style={{ padding: "6px", display: "flex", gap: "4px" }}>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void updateHashtag(h.id, "active")}
                    >
                      Active
                    </button>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void updateHashtag(h.id, "restricted")}
                    >
                      Restrict
                    </button>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void updateHashtag(h.id, "blocked")}
                    >
                      Block
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function AdminContentPage() {
  return (
    <AdminShell title="Social Content & Hashtags">
      <AdminContentInner />
    </AdminShell>
  );
}
