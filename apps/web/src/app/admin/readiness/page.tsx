"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  fmtDateTime,
  hasPermission,
  type Feedback,
} from "../../../components/admin/phase11-ui";
import {
  fetchReadiness,
  isUnauthorizedError,
  type ReadinessItemDto,
  type ReadinessResponse,
  type ReadinessStatus,
} from "../../../lib/admin-api";

const STATUS_META: Record<ReadinessStatus, { label: string; badge: string; help: string }> = {
  implemented_local: {
    label: "implemented_local",
    badge: "admin-badge",
    help: "Implemented and verified locally/CI only. Not production evidence.",
  },
  partial_local: {
    label: "partial_local",
    badge: "admin-badge admin-badge-warn",
    help: "Partly implemented locally; gaps remain before staging/production.",
  },
  fail_closed: {
    label: "fail_closed",
    badge: "admin-badge admin-badge-warn",
    help: "Disabled by design outside local/test. Safe, but not activated.",
  },
  not_configured: {
    label: "not_configured",
    badge: "admin-badge admin-badge-danger",
    help: "No provider, environment, or process exists yet.",
  },
  owner_decision_required: {
    label: "owner_decision_required",
    badge: "admin-badge admin-badge-danger",
    help: "Blocked on an owner/legal decision in the Decision Register.",
  },
  external_pending: {
    label: "external_pending",
    badge: "admin-badge admin-badge-muted",
    help: "Needs external verification (vendor, drill, load test) not yet performed.",
  },
};

const STATUS_ORDER: ReadinessStatus[] = [
  "owner_decision_required",
  "not_configured",
  "external_pending",
  "fail_closed",
  "partial_local",
  "implemented_local",
];

function gateBadge(level: "blocker" | "non_blocker") {
  return level === "blocker" ? (
    <span className="admin-badge admin-badge-danger">blocker</span>
  ) : (
    <span className="admin-badge admin-badge-muted">non-blocker</span>
  );
}

function ReadinessRow({ item }: { item: ReadinessItemDto }) {
  const meta = STATUS_META[item.status];
  return (
    <tr data-testid={`readiness-item-${item.id}`}>
      <td className="admin-mono">#{item.id}</td>
      <td>
        <strong>{item.title}</strong>
        {item.decisionRefs.length > 0 && (
          <div className="admin-mono" style={{ fontSize: 10.5, color: "#4e607b" }}>
            {item.decisionRefs.join(", ")}
          </div>
        )}
      </td>
      <td>
        <span className={meta.badge} title={meta.help}>
          {meta.label}
        </span>
      </td>
      <td style={{ fontSize: 11.5 }}>{gateBadge(item.gates.staging)}</td>
      <td style={{ fontSize: 11.5 }}>{gateBadge(item.gates.production)}</td>
      <td style={{ fontSize: 11.5 }}>{gateBadge(item.gates.publicRegistration)}</td>
      <td style={{ fontSize: 12 }}>
        {item.evidence}
        {item.runtimeObservation && (
          <div className="admin-mono" style={{ fontSize: 11, color: "#4e607b", marginTop: 3 }}>
            runtime: {item.runtimeObservation}
          </div>
        )}
      </td>
    </tr>
  );
}

function ReadinessWorkspace() {
  const { rbac } = useAdminContext();
  const canRead = hasPermission(rbac, "ops.readiness.read");
  const [data, setData] = useState<ReadinessResponse | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [filter, setFilter] = useState<ReadinessStatus | "">("");

  const load = useCallback(async () => {
    setFeedback(null);
    try {
      setData(await fetchReadiness());
    } catch (err) {
      setData(null);
      setFeedback({
        kind: "error",
        text: isUnauthorizedError(err)
          ? "Your session is not authorised to read the readiness register."
          : err instanceof Error
            ? err.message
            : "Failed to load readiness register.",
      });
    }
  }, []);

  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  const items = useMemo(
    () => (data?.items ?? []).filter((i) => (filter ? i.status === filter : true)),
    [data, filter],
  );

  if (rbac && !canRead) {
    return (
      <AccessDeniedPanel
        testId="readiness-rbac-denied"
        title="Production Readiness Access Denied"
        required="ops.readiness.read"
        rbac={rbac}
      />
    );
  }

  return (
    <div
      data-testid="readiness-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Production Readiness Register (Items #1–#36)</h2>
          <span className="admin-badge admin-badge-danger" data-testid="readiness-not-ready">
            Not production ready
          </span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner" data-testid="readiness-disclaimer">
            {(
              data?.disclaimers ?? [
                "This view is derived from code constants and runtime configuration. It cannot mark any item as satisfied by external evidence.",
              ]
            ).map((d) => (
              <p key={d} style={{ margin: "0 0 4px" }}>
                {d}
              </p>
            ))}
          </div>
          <FeedbackBanner feedback={feedback} />

          {data && (
            <>
              <p className="admin-mono" style={{ fontSize: 11.5, margin: "0 0 8px" }}>
                Environment: {data.environment} · Source: {data.source} · Generated:{" "}
                {fmtDateTime(data.generatedAt)} · Reference: {data.registerReference}
              </p>
              <div className="admin-table-wrap" style={{ marginBottom: 10 }}>
                <table className="admin-table" data-testid="readiness-summary">
                  <thead>
                    <tr>
                      <th>Gate</th>
                      <th>Open blockers</th>
                      <th>Ready?</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Staging deployment</td>
                      <td className="admin-mono">{data.summary.blockers.staging}</td>
                      <td>
                        <span className="admin-badge admin-badge-danger">
                          {data.summary.stagingReady ? "yes" : "no"}
                        </span>
                      </td>
                    </tr>
                    <tr>
                      <td>Production deployment</td>
                      <td className="admin-mono">{data.summary.blockers.production}</td>
                      <td>
                        <span className="admin-badge admin-badge-danger">
                          {data.summary.productionReady ? "yes" : "no"}
                        </span>
                      </td>
                    </tr>
                    <tr>
                      <td>Public registration</td>
                      <td className="admin-mono">{data.summary.blockers.publicRegistration}</td>
                      <td>
                        <span className="admin-badge admin-badge-danger">
                          {data.summary.publicRegistrationReady ? "yes" : "no"}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                {STATUS_ORDER.map((s) => (
                  <span key={s} className={STATUS_META[s].badge} title={STATUS_META[s].help}>
                    {s}: {data.summary.byStatus[s]}
                  </span>
                ))}
              </div>
            </>
          )}

          <div className="admin-toolbar">
            <div className="admin-field">
              <label htmlFor="ready-filter">Filter by status</label>
              <select
                id="ready-filter"
                className="admin-select"
                value={filter}
                onChange={(e) => setFilter(e.target.value as ReadinessStatus | "")}
              >
                <option value="">All items</option>
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item</th>
                  <th>Status</th>
                  <th>Staging</th>
                  <th>Prod deploy</th>
                  <th>Public reg</th>
                  <th>Evidence (code / runtime)</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr>
                    <td colSpan={7}>Loading readiness register…</td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No items match this filter.</td>
                  </tr>
                ) : (
                  items.map((i) => <ReadinessRow key={i.id} item={i} />)
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminReadinessPage() {
  return (
    <AdminShell title="Production Readiness">
      <ReadinessWorkspace />
    </AdminShell>
  );
}
