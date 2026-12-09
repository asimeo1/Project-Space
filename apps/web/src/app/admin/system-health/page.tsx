"use client";

import { useEffect, useState } from "react";
import { AdminShell } from "../../../components/admin/AdminShell";
import { fetchSystemHealth } from "../../../lib/admin-api";

type HealthResp = Awaited<ReturnType<typeof fetchSystemHealth>>;

function SystemHealthInner() {
  const [data, setData] = useState<HealthResp | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchSystemHealth()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load system health.");
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) return <div className="admin-banner admin-banner-error">{error}</div>;
  if (!data)
    return (
      <div className="admin-panel">
        <div className="admin-panel-body">
          Checking live PostgreSQL, Redis, and worker outbox health...
        </div>
      </div>
    );

  return (
    <div className="admin-panel">
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">Live Infrastructure &amp; Worker Health</h2>
        <span className="admin-mono">Checked: {new Date(data.checkedAt).toLocaleString()}</span>
      </div>
      <div className="admin-panel-body">
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Subsystem</th>
                <th>Status</th>
                <th>Live Details</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>Environment &amp; Registration Gate</strong>
                </td>
                <td>
                  <span className="admin-badge">{data.environment}</span>
                </td>
                <td>
                  Public Registration:{" "}
                  <strong>
                    {data.publicRegistrationEnabled ? "Enabled" : "Disabled (Default)"}
                  </strong>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>PostgreSQL</strong>
                </td>
                <td>
                  <span
                    className={`admin-badge ${
                      data.database.status === "ok" ? "admin-badge-ok" : "admin-badge-danger"
                    }`}
                  >
                    {data.database.status}
                  </span>
                </td>
                <td>
                  Latency: {data.database.latencyMs}ms · Runtime Role:{" "}
                  <span className="admin-mono">{data.database.runtimeRole}</span> · Applied
                  Migrations: {data.database.appliedMigrations}
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Redis (Rate Limiting &amp; Ephemeral State)</strong>
                </td>
                <td>
                  <span
                    className={`admin-badge ${
                      data.redis.status === "ok" ? "admin-badge-ok" : "admin-badge-danger"
                    }`}
                  >
                    {data.redis.status}
                  </span>
                </td>
                <td>Latency: {data.redis.latencyMs}ms</td>
              </tr>
              <tr>
                <td>
                  <strong>Encrypted Email Outbox (Worker)</strong>
                </td>
                <td>
                  <span
                    className={`admin-badge ${
                      data.outbox.failed === 0 ? "admin-badge-ok" : "admin-badge-warn"
                    }`}
                  >
                    {data.emailDeliveryMode}
                  </span>
                </td>
                <td>
                  Pending: {data.outbox.pending} · Processing: {data.outbox.processing} · Delivered:{" "}
                  {data.outbox.delivered} · Failed: {data.outbox.failed}
                </td>
              </tr>
              <tr>
                <td>
                  <strong>MFA Encryption Key Ring</strong>
                </td>
                <td>
                  <span className="admin-badge admin-badge-ok">
                    {data.mfaEncryption.providerName}
                  </span>
                </td>
                <td>
                  Active Key Version:{" "}
                  <span className="admin-mono">{data.mfaEncryption.activeKeyVersion}</span> (key
                  material never exposed)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function AdminSystemHealthPage() {
  return (
    <AdminShell title="System Health">
      <SystemHealthInner />
    </AdminShell>
  );
}
