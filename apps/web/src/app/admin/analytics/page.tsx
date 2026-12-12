"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  fmtDateTime,
  hasPermission,
  type Feedback,
} from "../../../components/admin/phase11-ui";
import {
  fetchAdminAnalytics,
  isUnauthorizedError,
  type AnalyticsMetricDto,
  type AnalyticsMetricStatus,
  type AnalyticsResponse,
} from "../../../lib/admin-api";

const STATUS_META: Record<AnalyticsMetricStatus, { label: string; badge: string; help: string }> = {
  ok: {
    label: "ok",
    badge: "admin-badge admin-badge-ok",
    help: "Measured value above the privacy threshold.",
  },
  zero: { label: "zero", badge: "admin-badge", help: "Measured and genuinely zero in this range." },
  unavailable: {
    label: "unavailable",
    badge: "admin-badge admin-badge-muted",
    help: "Not measured (or intentionally excluded); no number is shown.",
  },
  unauthorized: {
    label: "unauthorized",
    badge: "admin-badge admin-badge-danger",
    help: "Your role may not read this metric.",
  },
  insufficient_data: {
    label: "insufficient_data",
    badge: "admin-badge admin-badge-warn",
    help: "Not enough history to compute honestly.",
  },
  suppressed_small_cohort: {
    label: "suppressed",
    badge: "admin-badge admin-badge-warn",
    help: "Cohort below the minimum size; value withheld for privacy.",
  },
};

const METRIC_LABELS: Record<string, string> = {
  "registrations.new_accounts": "New accounts",
  "registrations.email_verified": "Email verifications completed",
  "users.active_approx": "Active accounts (approximate)",
  "subscriptions.new_entitlement_grants": "New entitlement grants",
  "subscriptions.active_entitlement_grants": "Active entitlement grants",
  "content.blogs_published": "Blogs published",
  "content.forum_topics_created": "Forum topics created",
  "messaging.private_activity": "Private messaging activity",
};

function utcDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function StatusBadge({ status }: { status: AnalyticsMetricStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.unavailable;
  return (
    <span className={meta.badge} data-testid={`metric-status-${meta.label}`} title={meta.help}>
      {meta.label}
    </span>
  );
}

function metricValue(m: AnalyticsMetricDto): string {
  // Only render a number when the server marked it measured. Never coerce null → 0.
  if ((m.status === "ok" || m.status === "zero") && m.value !== null) {
    return m.value.toLocaleString("en-US");
  }
  return "—";
}

function AnalyticsWorkspace() {
  const { rbac } = useAdminContext();
  const [from, setFrom] = useState(utcDate(-29));
  const [to, setTo] = useState(utcDate(0));
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loading, setLoading] = useState(false);

  const canRead = hasPermission(rbac, "analytics.aggregated");

  const load = useCallback(async (f: string, t: string) => {
    setLoading(true);
    setFeedback(null);
    setUnauthorized(false);
    try {
      setData(await fetchAdminAnalytics(f, t));
    } catch (err) {
      setData(null);
      if (isUnauthorizedError(err)) setUnauthorized(true);
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load analytics.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canRead) void load(utcDate(-29), utcDate(0));
  }, [canRead, load]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (from > to) {
      setFeedback({ kind: "error", text: "`From` must not be after `To`." });
      return;
    }
    void load(from, to);
  }

  if (rbac && !canRead) {
    return (
      <AccessDeniedPanel
        testId="analytics-rbac-denied"
        title="Business Analytics Access Denied"
        required="analytics.aggregated"
        rbac={rbac}
      />
    );
  }

  return (
    <div
      data-testid="analytics-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Business Analytics — Aggregated, Non-PII</h2>
          <span className="admin-badge">All dates are UTC calendar days</span>
        </div>
        <div className="admin-panel-body">
          <p style={{ marginTop: 0, fontSize: 12.5 }}>
            Every figure is a live aggregate or a persisted snapshot. Nothing is estimated,
            backfilled or invented: if a number cannot be produced honestly it is shown with an
            explicit status and <strong>no value</strong>. Cohorts smaller than{" "}
            {data?.minimumCohortSize ?? 5} are suppressed. Private messaging is never analysed.
          </p>
          <form className="admin-toolbar" onSubmit={handleSubmit}>
            <div className="admin-field">
              <label htmlFor="an-from">From (UTC)</label>
              <input
                id="an-from"
                type="date"
                className="admin-input"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label htmlFor="an-to">To (UTC, inclusive)</label>
              <input
                id="an-to"
                type="date"
                className="admin-input"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="admin-btn" disabled={loading}>
              {loading ? "Loading..." : "Apply Range"}
            </button>
            <span style={{ fontSize: 11.5, color: "#4e607b" }}>Maximum range: 366 days</span>
          </form>
          <div
            style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}
            aria-label="Status legend"
          >
            {(Object.keys(STATUS_META) as AnalyticsMetricStatus[]).map((s) => (
              <span key={s} className={STATUS_META[s].badge} title={STATUS_META[s].help}>
                {STATUS_META[s].label}
              </span>
            ))}
          </div>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      {unauthorized && (
        <div className="admin-banner admin-banner-error" data-testid="analytics-unauthorized">
          <span className="admin-badge admin-badge-danger">unauthorized</span> The server refused
          this request for your session. No metrics are shown (and none are assumed to be zero).
        </div>
      )}

      {data && (
        <>
          <div className="admin-panel" data-testid="analytics-metrics">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">
                Metrics {data.range.from} → {data.range.to} (UTC)
              </h3>
              <span className="admin-mono">
                {data.definitionVersion} · generated {fmtDateTime(data.generatedAt)}
              </span>
            </div>
            <div className="admin-panel-body">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th>Status</th>
                      <th>Value</th>
                      <th>Definition</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(data.metrics).map(([key, m]) => (
                      <tr key={key}>
                        <td>
                          <strong>{METRIC_LABELS[key] ?? key}</strong>
                          <div className="admin-mono" style={{ fontSize: 11 }}>
                            {key}
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={m.status} />
                        </td>
                        <td className="admin-mono">{metricValue(m)}</td>
                        <td style={{ fontSize: 12 }}>{m.definition}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="admin-panel">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">Active Entitlement Grants by Key (end of range)</h3>
            </div>
            <div className="admin-panel-body">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Entitlement</th>
                      <th>Status</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.breakdowns["subscriptions.active_by_entitlement"].length === 0 ? (
                      <tr>
                        <td colSpan={3}>
                          No entitlement grants were active at the end of this range.
                        </td>
                      </tr>
                    ) : (
                      data.breakdowns["subscriptions.active_by_entitlement"].map((b) => (
                        <tr key={b.entitlementKey}>
                          <td className="admin-mono">{b.entitlementKey}</td>
                          <td>
                            <StatusBadge status={b.metric.status} />
                          </td>
                          <td className="admin-mono">{metricValue(b.metric)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="admin-panel" data-testid="analytics-snapshots">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">Persisted Daily Snapshots</h3>
              <span
                className={
                  data.snapshots.status === "ok"
                    ? "admin-badge admin-badge-ok"
                    : "admin-badge admin-badge-muted"
                }
              >
                {data.snapshots.status}
              </span>
            </div>
            <div className="admin-panel-body">
              <p style={{ marginTop: 0, fontSize: 12.5 }}>{data.snapshots.note}</p>
              {Object.keys(data.snapshots.series).length > 0 && (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Metric key</th>
                        <th>Date (UTC)</th>
                        <th>Status</th>
                        <th>Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(data.snapshots.series).flatMap(([metricKey, points]) =>
                        points.map((p) => (
                          <tr key={`${metricKey}-${p.date}`}>
                            <td className="admin-mono">{metricKey}</td>
                            <td className="admin-mono">{p.date}</td>
                            <td>
                              <StatusBadge status={p.status} />
                            </td>
                            <td className="admin-mono">
                              {(p.status === "ok" || p.status === "zero") && p.value !== null
                                ? p.value.toLocaleString("en-US")
                                : "—"}
                            </td>
                          </tr>
                        )),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <p style={{ marginBottom: 0, fontSize: 11.5, color: "#4e607b" }}>
                Charts are intentionally omitted until a verified time-series source exists; this
                table lists only recorded snapshot points.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminAnalyticsPage() {
  return (
    <AdminShell title="Business Analytics">
      <AnalyticsWorkspace />
    </AdminShell>
  );
}
