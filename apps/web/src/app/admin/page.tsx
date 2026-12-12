"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminShell } from "../../components/admin/AdminShell";
import {
  fetchAdminLayoutsOverview,
  fetchAdminOverview,
  fetchCriticalIncidents,
  isUnauthorizedError,
} from "../../lib/admin-api";

type OverviewData = Awaited<ReturnType<typeof fetchAdminOverview>>;

/** Honest tri-state: a metric is either measured, restricted for this role, or unavailable. */
type Signal =
  | { state: "loading" }
  | { state: "ok"; value: number }
  | { state: "unauthorized" }
  | { state: "unavailable"; reason: string };

const OPEN_INCIDENT_STATUSES = [
  "open",
  "triaging",
  "investigating",
  "escalated",
  "reopened",
] as const;

async function loadSignal(fn: () => Promise<number>): Promise<Signal> {
  try {
    return { state: "ok", value: await fn() };
  } catch (err) {
    if (isUnauthorizedError(err)) return { state: "unauthorized" };
    return {
      state: "unavailable",
      reason: err instanceof Error ? err.message : "Request failed.",
    };
  }
}

function SignalCard({
  label,
  signal,
  sub,
  href,
  hrefLabel,
  testId,
}: {
  label: string;
  signal: Signal;
  sub: string;
  href: string;
  hrefLabel: string;
  testId: string;
}) {
  let value = "…";
  let note = sub;
  if (signal.state === "ok") value = signal.value.toLocaleString("en-US");
  else if (signal.state === "unauthorized") {
    value = "Restricted";
    note = "Permission not granted for your role";
  } else if (signal.state === "unavailable") {
    value = "Unavailable";
    note = signal.reason;
  }
  return (
    <div className="admin-kpi-card" data-testid={testId}>
      <div className="admin-kpi-label">{label}</div>
      <div className="admin-kpi-value">{value}</div>
      <div className="admin-kpi-sub">{note}</div>
      <div className="admin-kpi-sub">
        <Link href={href}>{hrefLabel}</Link>
      </div>
    </div>
  );
}

function OverviewInner() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openIncidents, setOpenIncidents] = useState<Signal>({ state: "loading" });
  const [pendingLayouts, setPendingLayouts] = useState<Signal>({ state: "loading" });

  useEffect(() => {
    let active = true;
    void loadSignal(async () => {
      let total = 0;
      for (const status of OPEN_INCIDENT_STATUSES) {
        total += (await fetchCriticalIncidents({ status, limit: 1 })).total;
      }
      return total;
    }).then((s) => {
      if (active) setOpenIncidents(s);
    });
    void loadSignal(
      async () => (await fetchAdminLayoutsOverview()).metrics.pendingHumanReview,
    ).then((s) => {
      if (active) setPendingLayouts(s);
    });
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
        {metric.authorized
          ? metric.value === null
            ? "Unavailable"
            : String(metric.value)
          : "Restricted"}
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

      <div className="admin-panel" data-testid="overview-phase11-signals">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Operational Signals (Live, Permission-Scoped)</h2>
          <span className="admin-badge admin-badge-muted">No fabricated zeros</span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-kpi-grid">
            <SignalCard
              testId="signal-open-incidents"
              label="Open Critical Incidents"
              signal={openIncidents}
              sub="Open / triaging / investigating / escalated / reopened"
              href="/admin/incidents"
              hrefLabel="Open incident queue →"
            />
            <SignalCard
              testId="signal-pending-layouts"
              label="Layouts Pending Human Review"
              signal={pendingLayouts}
              sub="Community layouts awaiting a decision"
              href="/admin/layouts"
              hrefLabel="Review layouts →"
            />
            <SignalCard
              testId="signal-outbox-failed"
              label="Outbox Failures"
              signal={
                !data.systemHealth.authorized || !data.systemHealth.value
                  ? { state: "unauthorized" }
                  : { state: "ok", value: data.systemHealth.value.outbox.failed }
              }
              sub={
                data.systemHealth.value
                  ? `${data.systemHealth.value.outbox.pending} pending right now`
                  : ""
              }
              href="/admin/notifications"
              hrefLabel="Delivery diagnostics →"
            />
            <SignalCard
              testId="signal-security-events"
              label="Security Events (24h)"
              signal={
                !data.metrics.securityEventsLast24h.authorized ||
                !data.metrics.securityEventsLast24h.value
                  ? { state: "unauthorized" }
                  : {
                      state: "ok",
                      value: Object.values(data.metrics.securityEventsLast24h.value).reduce(
                        (a, b) => a + b,
                        0,
                      ),
                    }
              }
              sub="All outcomes in the last 24 hours"
              href="/admin/security-events"
              hrefLabel="Security events →"
            />
          </div>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Business Metrics Live In Dedicated Workspaces</h2>
          <span className="admin-badge admin-badge-muted">Not duplicated on this page</span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Area</th>
                  <th>Where</th>
                  <th>Access</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>Revenue &amp; ledger</strong>
                  </td>
                  <td>
                    <Link href="/admin/finance">Finance — Revenue Summary (read-only)</Link>
                  </td>
                  <td>Requires finance.* permissions</td>
                </tr>
                <tr>
                  <td>
                    <strong>Registrations, subscriptions, content activity</strong>
                  </td>
                  <td>
                    <Link href="/admin/analytics">Business Analytics</Link>
                  </td>
                  <td>
                    Requires analytics.aggregated; each metric shows an explicit status (ok / zero /
                    unavailable / suppressed)
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Growth charts</strong>
                  </td>
                  <td>
                    <Link href="/admin/analytics">Business Analytics — snapshot table</Link>
                  </td>
                  <td>
                    Charts are not drawn without a verified time-series source; only recorded
                    snapshots are listed
                  </td>
                </tr>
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
