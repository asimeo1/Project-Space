"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell } from "../../../components/admin/AdminShell";
import { fetchAuditLogs } from "../../../lib/admin-api";

type AuditResp = Awaited<ReturnType<typeof fetchAuditLogs>>;

function AuditLogsInner() {
  const [category, setCategory] = useState("");
  const [outcome, setOutcome] = useState("");
  const [actorUserId, setActorUserId] = useState("");
  const [caseRef, setCaseRef] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<AuditResp | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetchAuditLogs({
        category: category.trim() || undefined,
        outcome: outcome || undefined,
        actorUserId: actorUserId.trim() || undefined,
        caseRef: caseRef.trim() || undefined,
        limit: 30,
        offset,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit logs.");
    }
  }, [category, outcome, actorUserId, caseRef, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="admin-panel">
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">
          Administrative Audit Logs (Read-Only · Append-Only DB Role)
        </h2>
        <span className="admin-mono">
          Total: {data?.total ?? 0} · Evidence Access Records:{" "}
          {data?.evidenceAccessEventsTotal ?? 0}
        </span>
      </div>
      <div className="admin-panel-body">
        <div className="admin-banner">
          Integrity model: <strong>Database append-only via runtime role separation</strong>{" "}
          (ordinary administrators cannot modify or delete records; not claimed cryptographically
          tamper-proof).
        </div>

        {error && <div className="admin-banner admin-banner-error">{error}</div>}

        <form
          className="admin-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setOffset(0);
            void load();
          }}
        >
          <div className="admin-field">
            <label htmlFor="aud-cat">Category</label>
            <input
              id="aud-cat"
              className="admin-input admin-mono"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="enforcement.applied"
            />
          </div>
          <div className="admin-field">
            <label htmlFor="aud-out">Outcome</label>
            <select
              id="aud-out"
              className="admin-select"
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All</option>
              <option value="success">success</option>
              <option value="denied">denied</option>
              <option value="failure">failure</option>
              <option value="error">error</option>
            </select>
          </div>
          <div className="admin-field" style={{ minWidth: 220 }}>
            <label htmlFor="aud-actor">Actor UUID</label>
            <input
              id="aud-actor"
              className="admin-input admin-mono"
              value={actorUserId}
              onChange={(e) => setActorUserId(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label htmlFor="aud-case">Case Ref</label>
            <input
              id="aud-case"
              className="admin-input admin-mono"
              value={caseRef}
              onChange={(e) => setCaseRef(e.target.value)}
              placeholder="CASE-2026-..."
            />
          </div>
          <button type="submit" className="admin-btn">
            Filter
          </button>
        </form>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Category</th>
                <th>Outcome</th>
                <th>Actor</th>
                <th>Target</th>
                <th>Metadata</th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={6}>No matching audit log records.</td>
                </tr>
              ) : (
                data.items.map((row) => (
                  <tr key={row.id}>
                    <td>{new Date(row.createdAt).toLocaleString()}</td>
                    <td className="admin-mono">{row.category}</td>
                    <td>
                      <span className="admin-badge">{row.outcome}</span>
                    </td>
                    <td className="admin-mono">{row.actorUserId ?? "system"}</td>
                    <td className="admin-mono">{row.targetUserId ?? "—"}</td>
                    <td className="admin-mono">{JSON.stringify(row.meta)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {data && data.total > 30 && (
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 30))}
            >
              Previous
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={offset + 30 >= data.total}
              onClick={() => setOffset(offset + 30)}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminAuditLogsPage() {
  return (
    <AdminShell title="Audit Logs">
      <AuditLogsInner />
    </AdminShell>
  );
}
