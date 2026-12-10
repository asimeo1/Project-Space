"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { socialApi } from "../../../lib/social-api";

function AdminBulletinsInner() {
  const { rbac } = useAdminContext();
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [reason, setReason] = useState("Bulletin moderation action verified by Trust & Safety.");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await socialApi.adminListBulletins();
    if (res.ok) setItems(res.data.items);
    else setError(res.error.message);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function moderate(
    bulletinId: string,
    action: "remove" | "quarantine" | "expire" | "restore",
  ) {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminModerateBulletin(bulletinId, action, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Bulletin ${bulletinId.slice(0, 8)} updated (${action}).`);
      await loadAll();
    } else {
      setError(res.error.message);
    }
  }

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {notice && <div className="admin-alert admin-alert-success">{notice}</div>}
      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <div className="admin-panel">
        <div className="admin-panel-header">Bulletins Moderation Queue ({items.length})</div>
        <div className="admin-panel-body" style={{ overflowX: "auto" }}>
          <div style={{ marginBottom: "10px" }}>
            <label
              style={{ fontSize: "12px", fontWeight: 700, display: "block", marginBottom: "4px" }}
            >
              Mandatory Audit Reason
            </label>
            <input
              type="text"
              className="admin-input"
              style={{ width: "100%" }}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {loading ? (
            <p>Loading bulletins...</p>
          ) : (
            <table
              className="admin-table"
              style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
            >
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                  <th style={{ padding: "6px" }}>Subject</th>
                  <th style={{ padding: "6px" }}>Visibility</th>
                  <th style={{ padding: "6px" }}>Status</th>
                  <th style={{ padding: "6px" }}>Expires</th>
                  <th style={{ padding: "6px" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr key={String(b.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "6px" }}>{String(b.subject)}</td>
                    <td style={{ padding: "6px" }}>{String(b.visibility)}</td>
                    <td style={{ padding: "6px" }}>{String(b.status)}</td>
                    <td style={{ padding: "6px" }}>
                      {b.expiresAt ? new Date(String(b.expiresAt)).toLocaleString() : "-"}
                    </td>
                    <td style={{ padding: "6px", display: "flex", gap: "4px" }}>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void moderate(String(b.id), "quarantine")}
                      >
                        Quarantine
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void moderate(String(b.id), "expire")}
                      >
                        Expire
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void moderate(String(b.id), "remove")}
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void moderate(String(b.id), "restore")}
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminBulletinsPage() {
  return (
    <AdminShell title="Bulletins Governance">
      <AdminBulletinsInner />
    </AdminShell>
  );
}
