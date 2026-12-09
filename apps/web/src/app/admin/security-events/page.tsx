"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell } from "../../../components/admin/AdminShell";
import { fetchSecurityEvents } from "../../../lib/admin-api";

type EventsResp = Awaited<ReturnType<typeof fetchSecurityEvents>>;

function SecurityEventsInner() {
  const [category, setCategory] = useState("");
  const [outcome, setOutcome] = useState("");
  const [userId, setUserId] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<EventsResp | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetchSecurityEvents({
        category: category.trim() || undefined,
        outcome: outcome || undefined,
        userId: userId.trim() || undefined,
        limit: 30,
        offset,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load security events.");
    }
  }, [category, outcome, userId, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="admin-panel">
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">Security Events (Read-Only · Allowlisted Metadata)</h2>
        <span className="admin-mono">Total: {data?.total ?? 0}</span>
      </div>
      <div className="admin-panel-body">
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
            <label htmlFor="sec-cat">Event Category</label>
            <input
              id="sec-cat"
              className="admin-input admin-mono"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="auth.login.succeeded"
            />
          </div>
          <div className="admin-field">
            <label htmlFor="sec-out">Outcome</label>
            <select
              id="sec-out"
              className="admin-select"
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All</option>
              <option value="success">success</option>
              <option value="failure">failure</option>
              <option value="denied">denied</option>
              <option value="error">error</option>
            </select>
          </div>
          <div className="admin-field" style={{ minWidth: 240 }}>
            <label htmlFor="sec-uid">User UUID</label>
            <input
              id="sec-uid"
              className="admin-input admin-mono"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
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
                <th>User UUID</th>
                <th>Request ID</th>
                <th>Metadata</th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={6}>No matching security events.</td>
                </tr>
              ) : (
                data.items.map((ev) => (
                  <tr key={ev.id}>
                    <td>{new Date(ev.createdAt).toLocaleString()}</td>
                    <td className="admin-mono">{ev.category}</td>
                    <td>
                      <span className="admin-badge">{ev.outcome}</span>
                    </td>
                    <td className="admin-mono">{ev.userId ?? "—"}</td>
                    <td className="admin-mono">{ev.requestId ?? "—"}</td>
                    <td className="admin-mono">{JSON.stringify(ev.meta)}</td>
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

export default function AdminSecurityEventsPage() {
  return (
    <AdminShell title="Security Events">
      <SecurityEventsInner />
    </AdminShell>
  );
}
