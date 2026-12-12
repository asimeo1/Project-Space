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
  fetchOpsLogs,
  isUnauthorizedError,
  type OpsLogEntry,
  type OpsLogSeverity,
  type OpsLogSource,
  type OpsLogSourceStatus,
  type OpsLogsResponse,
} from "../../../lib/admin-api";

const PAGE_SIZE = 50;

function severityBadge(sev: OpsLogSeverity): string {
  if (sev === "critical" || sev === "error") return "admin-badge admin-badge-danger";
  if (sev === "warning") return "admin-badge admin-badge-warn";
  if (sev === "debug") return "admin-badge admin-badge-muted";
  return "admin-badge";
}

function sourceStatusBadge(status: OpsLogSourceStatus): string {
  if (status === "ok") return "admin-badge admin-badge-ok";
  if (status === "unavailable") return "admin-badge admin-badge-danger";
  return "admin-badge admin-badge-muted";
}

const SOURCE_SHORT: Record<OpsLogSource, string> = {
  ops_structured_events: "ops events",
  security_events: "security events",
  audit_logs: "audit log",
};

function LogRow({ row }: { row: OpsLogEntry }) {
  const hasMeta = Object.keys(row.metadata).length > 0;
  return (
    <tr data-testid="logs-row">
      <td className="admin-mono" style={{ whiteSpace: "nowrap" }}>
        {fmtDateTime(row.createdAt)}
      </td>
      <td>
        <span className="admin-badge admin-badge-muted" title={row.sourceLabel}>
          {SOURCE_SHORT[row.source]}
        </span>
      </td>
      <td>
        <span className={severityBadge(row.severity)}>{row.severity}</span>
        {row.severityDerived && (
          <span
            className="admin-mono"
            style={{ fontSize: 10.5, marginLeft: 4 }}
            title="Derived from outcome; this source stores no severity."
          >
            (derived)
          </span>
        )}
      </td>
      <td className="admin-mono">{row.service ?? "—"}</td>
      <td className="admin-mono">{row.category}</td>
      <td>{row.message}</td>
      <td className="admin-mono">{row.requestId ?? row.correlationId ?? "—"}</td>
      <td>
        {hasMeta ? (
          <details>
            <summary style={{ cursor: "pointer", fontSize: 11.5 }}>redacted metadata</summary>
            <pre className="admin-mono" style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
              {JSON.stringify(row.metadata, null, 2)}
            </pre>
          </details>
        ) : (
          <span className="admin-mono">—</span>
        )}
      </td>
    </tr>
  );
}

function LogsWorkspace() {
  const { rbac } = useAdminContext();
  const canRead = hasPermission(rbac, "ops.logs.read");

  const [source, setSource] = useState<OpsLogSource | "">("");
  const [severity, setSeverity] = useState<OpsLogSeverity | "">("");
  const [service, setService] = useState("");
  const [category, setCategory] = useState("");
  const [outcome, setOutcome] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<OpsLogsResponse | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loading, setLoading] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);

  const load = useCallback(
    async (nextOffset: number) => {
      setLoading(true);
      setFeedback(null);
      setUnauthorized(false);
      try {
        setData(
          await fetchOpsLogs({
            source: source || undefined,
            severity: severity || undefined,
            service: service.trim() || undefined,
            category: category.trim() || undefined,
            outcome: outcome || undefined,
            q: q.trim() || undefined,
            from: from ? new Date(from).toISOString() : undefined,
            to: to ? new Date(to).toISOString() : undefined,
            limit: PAGE_SIZE,
            offset: nextOffset,
          }),
        );
      } catch (err) {
        setData(null);
        if (isUnauthorizedError(err)) setUnauthorized(true);
        setFeedback({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to load central logs.",
        });
      } finally {
        setLoading(false);
      }
    },
    [source, severity, service, category, outcome, q, from, to],
  );

  useEffect(() => {
    if (canRead) void load(0);
    // Initial load only; filters apply on submit.
  }, [canRead]);

  if (rbac && !canRead) {
    return (
      <AccessDeniedPanel
        testId="logs-rbac-denied"
        title="Central Logs Access Denied"
        required="ops.logs.read"
        rbac={rbac}
      />
    );
  }

  const total = data?.total ?? null;
  const hasPrev = offset > 0;
  const hasNext = total !== null && offset + PAGE_SIZE < total;

  return (
    <div
      data-testid="logs-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Central Logs — Read-Only, Redacted</h2>
          <span className="admin-badge admin-badge-warn">Not tamper-proof · Not WORM</span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner" data-testid="logs-integrity-notice">
            {data?.integrity.note ??
              "These are ordinary PostgreSQL tables. Runtime roles are database-grant append-only, which is NOT tamper-proof and NOT WORM archival. No hash chain or external immutable log sink exists yet."}
          </div>
          <p style={{ margin: "0 0 8px", fontSize: 12 }}>
            Rows from three separate tables are shown side by side and labelled by source. Secrets,
            tokens, emails, IP addresses, user agents and user identifiers are never displayed.{" "}
            {data?.severityMapping.note}
          </p>

          <FeedbackBanner feedback={feedback} />
          {unauthorized && (
            <div className="admin-banner admin-banner-error">
              Your session is not authorised to read central logs.
            </div>
          )}

          <form
            className="admin-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setOffset(0);
              void load(0);
            }}
          >
            <div className="admin-field">
              <label htmlFor="log-source">Source</label>
              <select
                id="log-source"
                className="admin-select"
                value={source}
                onChange={(e) => setSource(e.target.value as OpsLogSource | "")}
              >
                <option value="">All sources</option>
                <option value="ops_structured_events">ops_structured_events</option>
                <option value="security_events">security_events</option>
                <option value="audit_logs">audit_logs</option>
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="log-sev">Severity</label>
              <select
                id="log-sev"
                className="admin-select"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as OpsLogSeverity | "")}
              >
                <option value="">Any</option>
                {(["debug", "info", "warning", "error", "critical"] as const).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="log-outcome">Outcome</label>
              <select
                id="log-outcome"
                className="admin-select"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
              >
                <option value="">Any</option>
                <option value="success">success</option>
                <option value="denied">denied</option>
                <option value="failure">failure</option>
                <option value="error">error</option>
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="log-service">Service</label>
              <input
                id="log-service"
                className="admin-input admin-mono"
                value={service}
                onChange={(e) => setService(e.target.value)}
                placeholder="api / worker"
              />
            </div>
            <div className="admin-field">
              <label htmlFor="log-category">Category</label>
              <input
                id="log-category"
                className="admin-input admin-mono"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="admin.ops"
              />
            </div>
            <div className="admin-field">
              <label htmlFor="log-q">Search</label>
              <input
                id="log-q"
                className="admin-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label htmlFor="log-from">From</label>
              <input
                id="log-from"
                type="datetime-local"
                className="admin-input"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label htmlFor="log-to">To</label>
              <input
                id="log-to"
                type="datetime-local"
                className="admin-input"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
            <button type="submit" className="admin-btn" disabled={loading}>
              {loading ? "Loading…" : "Apply filters"}
            </button>
          </form>
        </div>
      </div>

      {data && (
        <div className="admin-panel" style={{ marginBottom: 12 }} data-testid="logs-sources">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Source status</h3>
            {data.partial && (
              <span className="admin-badge admin-badge-danger" data-testid="logs-partial-badge">
                partial — at least one source unavailable
              </span>
            )}
          </div>
          <div className="admin-panel-body">
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Matching rows</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((s) => (
                    <tr key={s.source}>
                      <td>{s.label}</td>
                      <td>
                        <span className={sourceStatusBadge(s.status)}>{s.status}</span>
                      </td>
                      <td className="admin-mono">
                        {/* unavailable ≠ zero: never render a number we do not have. */}
                        {s.total === null ? "—" : s.total.toLocaleString("en-US")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 11.5, color: "#4e607b" }}>
              “zero” means the source was queried and is empty; “unavailable” means it could not be
              read; “excluded_by_filter” means your filters do not apply to that source.
            </p>
          </div>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h3 className="admin-panel-title">Log entries</h3>
          <span className="admin-mono">
            {total === null ? "total unavailable" : `${total.toLocaleString("en-US")} matching`}
            {data ? ` · generated ${fmtDateTime(data.generatedAt)}` : ""}
          </span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Source</th>
                  <th>Severity</th>
                  <th>Service</th>
                  <th>Category</th>
                  <th>Message</th>
                  <th>Request / correlation</th>
                  <th>Metadata</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr>
                    <td colSpan={8}>{loading ? "Loading central logs…" : "No data loaded."}</td>
                  </tr>
                ) : data.items.length === 0 ? (
                  <tr>
                    <td colSpan={8} data-testid="logs-empty">
                      No matching log entries in the queryable sources.
                    </td>
                  </tr>
                ) : (
                  data.items.map((row) => <LogRow key={row.id} row={row} />)
                )}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={!hasPrev || loading}
              onClick={() => {
                const next = Math.max(0, offset - PAGE_SIZE);
                setOffset(next);
                void load(next);
              }}
            >
              Previous
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={!hasNext || loading}
              onClick={() => {
                const next = offset + PAGE_SIZE;
                setOffset(next);
                void load(next);
              }}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminCentralLogsPage() {
  return (
    <AdminShell title="Central Logs">
      <LogsWorkspace />
    </AdminShell>
  );
}
