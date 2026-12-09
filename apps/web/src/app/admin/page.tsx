"use client";

import { useEffect, useState } from "react";
import { AdminShell } from "../../components/admin/AdminShell";
import { fetchAdminOverview } from "../../lib/admin-api";

type OverviewData = Awaited<ReturnType<typeof fetchAdminOverview>>;

function OverviewInner() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminOverview()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load overview.");
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) return <div className="admin-banner admin-banner-error">{error}</div>;
  if (!data)
    return (
      <div className="admin-panel">
        <div className="admin-panel-body">Loading live system overview...</div>
      </div>
    );

  const metricCard = (
    label: string,
    metric: { authorized: boolean; value: number | null },
    sub: string,
  ) => (
    <div className="admin-kpi-card">
      <div className="admin-kpi-label">{label}</div>
      <div className="admin-kpi-value">
        {metric.authorized ? String(metric.value ?? 0) : "Restricted"}
      </div>
      <div className="admin-kpi-sub">
        {metric.authorized ? sub : "Permission not granted for your role"}
      </div>
    </div>
  );

  return (
    <>
      <div className="admin-kpi-grid">
        {metricCard("Total Accounts", data.metrics.totalAccounts, "Live PostgreSQL user records")}
        {metricCard(
          "Active Enforcements",
          data.metrics.activeEnforcementsCount,
          "Currently active restrictions",
        )}
        {metricCard(
          "Open Moderation Cases",
          data.metrics.openModerationCasesCount,
          "Open / triaging / review / escalated",
        )}
        {metricCard(
          "Pending Appeals",
          data.metrics.pendingAppealsCount,
          "Submitted / under review",
        )}
        {metricCard(
          "Staff Accounts",
          data.metrics.staffAccountsCount,
          "Active non-revoked staff roles",
        )}
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Account Status Breakdown</h2>
          <span className="admin-mono" style={{ color: "#526582" }}>
            Snapshot: {new Date(data.generatedAt).toLocaleString()}
          </span>
        </div>
        <div className="admin-panel-body">
          {!data.metrics.accountStatusBreakdown.authorized ? (
            <div className="admin-banner">Restricted — requires `users.lookup.basic`.</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Account Status</th>
                    <th>Count</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.metrics.accountStatusBreakdown.value ?? {}).length === 0 ? (
                    <tr>
                      <td colSpan={2}>0 accounts recorded locally.</td>
                    </tr>
                  ) : (
                    Object.entries(data.metrics.accountStatusBreakdown.value ?? {}).map(
                      ([k, v]) => (
                        <tr key={k}>
                          <td>
                            <span className="admin-badge">{k}</span>
                          </td>
                          <td>{v}</td>
                        </tr>
                      ),
                    )
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">
            Security Events (Last 24 Hours) &amp; Runtime Health
          </h2>
        </div>
        <div className="admin-panel-body">
          {!data.metrics.securityEventsLast24h.authorized ? (
            <div className="admin-banner">Restricted — requires `audit.read`.</div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              <div>
                <strong>Security Event Outcomes (24h):</strong>{" "}
                {Object.entries(data.metrics.securityEventsLast24h.value ?? {}).length === 0
                  ? "0 events recorded"
                  : Object.entries(data.metrics.securityEventsLast24h.value ?? {})
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(" · ")}
              </div>
              {data.systemHealth.authorized && data.systemHealth.value && (
                <div>
                  <span
                    className={`admin-badge ${
                      data.systemHealth.value.database.status === "ok"
                        ? "admin-badge-ok"
                        : "admin-badge-danger"
                    }`}
                  >
                    PG: {data.systemHealth.value.database.status} (
                    {data.systemHealth.value.database.latencyMs}ms)
                  </span>{" "}
                  <span
                    className={`admin-badge ${
                      data.systemHealth.value.redis.status === "ok"
                        ? "admin-badge-ok"
                        : "admin-badge-danger"
                    }`}
                  >
                    Redis: {data.systemHealth.value.redis.status} (
                    {data.systemHealth.value.redis.latencyMs}ms)
                  </span>{" "}
                  <span className="admin-badge">
                    Outbox pending: {data.systemHealth.value.outbox.pending} · failed:{" "}
                    {data.systemHealth.value.outbox.failed}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">
            Metrics Not Yet Implemented (Explicitly Unavailable)
          </h2>
          <span className="admin-badge admin-badge-muted">No fabricated metrics</span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Metric Category</th>
                  <th>Status</th>
                  <th>Explanation</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(data.unavailableMetrics).map(([k, info]) => (
                  <tr key={k}>
                    <td>
                      <strong>{k}</strong>
                    </td>
                    <td>
                      <span className="admin-badge admin-badge-muted">{info.status}</span>
                    </td>
                    <td>{info.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}

export default function AdminOverviewPage() {
  return (
    <AdminShell title="Administration Overview">
      <OverviewInner />
    </AdminShell>
  );
}
