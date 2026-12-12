"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  fmtDateTime,
  hasPermission,
  StepUpNotice,
  useAdminAction,
  type Feedback,
} from "../../../components/admin/phase11-ui";
import {
  fetchInfrastructure,
  fetchMaintenanceState,
  isUnauthorizedError,
  updateMaintenanceState,
  type InfraState,
  type InfrastructureResponse,
  type MaintenanceFlags,
  type MaintenanceStateResponse,
} from "../../../lib/admin-api";

const STATE_HELP: Record<InfraState, string> = {
  healthy: "A live probe or fresh evidence confirms this component is working.",
  degraded: "Working, but slow, failing partially, or reporting problems.",
  unavailable: "A probe failed; the component is not usable.",
  not_configured: "The capability does not exist or is not configured yet. Not healthy.",
  unknown: "No probe was run or evidence is missing. Not healthy.",
  stale: "Evidence exists but is too old to trust.",
};

function stateBadge(state: InfraState): string {
  if (state === "healthy") return "admin-badge admin-badge-ok";
  if (state === "degraded" || state === "stale") return "admin-badge admin-badge-warn";
  if (state === "unavailable") return "admin-badge admin-badge-danger";
  return "admin-badge admin-badge-muted";
}

const FLAG_LABELS: Array<{ key: keyof MaintenanceFlags; label: string; help: string }> = [
  {
    key: "maintenanceMode",
    label: "Maintenance mode",
    help: "Marks the platform as under maintenance.",
  },
  {
    key: "registrationDisabled",
    label: "Registration disabled (lock)",
    help: "Restrictive lock. Public registration itself stays owner-gated by configuration.",
  },
  { key: "uploadsDisabled", label: "Uploads disabled", help: "Marks media uploads as paused." },
  {
    key: "financeInvoicesDisabled",
    label: "Finance invoices disabled (lock)",
    help: "Restrictive lock. Payment activation stays owner-gated and fail-closed.",
  },
  { key: "readOnlyMode", label: "Read-only mode", help: "Marks the platform as read-only." },
];

function MaintenancePanel({ canManage }: { canManage: boolean }) {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, run, busy } = useAdminAction();
  const [state, setState] = useState<MaintenanceStateResponse | null>(null);
  const [loadFeedback, setLoadFeedback] = useState<Feedback>(null);
  const [draft, setDraft] = useState<MaintenanceFlags | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      const s = await fetchMaintenanceState();
      setState(s);
      setDraft(s.flags);
      setLoadFeedback(null);
    } catch (err) {
      setState(null);
      setLoadFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load maintenance state.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!state || !draft) return;
    const changed = FLAG_LABELS.filter((f) => draft[f.key] !== state.flags[f.key]);
    if (changed.length === 0) return;
    const payload: Partial<MaintenanceFlags> & { reason: string } = { reason: reason.trim() };
    for (const f of changed) payload[f.key] = draft[f.key];
    const result = await run(
      (csrf) => updateMaintenanceState(payload, csrf),
      (r) => (r.changed ? "Maintenance flags updated and audited." : "No change."),
    );
    if (result) {
      setState(result);
      setDraft(result.flags);
      setReason("");
    }
  }

  return (
    <div className="admin-panel" data-testid="maintenance-panel">
      <div className="admin-panel-head">
        <h3 className="admin-panel-title">Platform Maintenance Flags</h3>
        <StepUpNotice fresh={Boolean(rbac?.stepUpFresh)} onVerify={openStepUpDialog} />
      </div>
      <div className="admin-panel-body">
        <div className="admin-banner" data-testid="maintenance-safeguard-notice">
          {state?.safeguards.note ??
            "These flags are restrictive locks only. Public registration and payment/finance activation are owner-gated and cannot be enabled here."}
        </div>
        {state && (
          <div
            className="admin-banner admin-banner-error"
            style={{ background: "#fff7e0", borderColor: "#d8b24a", color: "#5a4300" }}
            data-testid="maintenance-enforcement-notice"
          >
            Enforcement: <strong>{state.enforcement.status}</strong> — {state.enforcement.note}
          </div>
        )}
        <FeedbackBanner feedback={loadFeedback} />
        <FeedbackBanner feedback={feedback} />

        {!state || !draft ? (
          <p>{loadFeedback ? "Maintenance state unavailable." : "Loading maintenance state…"}</p>
        ) : (
          <form onSubmit={submit} data-testid="maintenance-form">
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Flag</th>
                    <th>Current</th>
                    <th>Set to</th>
                  </tr>
                </thead>
                <tbody>
                  {FLAG_LABELS.map((f) => (
                    <tr key={f.key}>
                      <td>
                        <strong>{f.label}</strong>
                        <div style={{ fontSize: 11.5, color: "#4e607b" }}>{f.help}</div>
                      </td>
                      <td>
                        <span
                          className={
                            state.flags[f.key]
                              ? "admin-badge admin-badge-warn"
                              : "admin-badge admin-badge-muted"
                          }
                        >
                          {state.flags[f.key] ? "on" : "off"}
                        </span>
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${f.label} target value`}
                          data-testid={`maintenance-flag-${f.key}`}
                          checked={draft[f.key]}
                          disabled={!canManage || busy}
                          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.checked })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ fontSize: 11.5, margin: "6px 0" }}>
              {state.persisted
                ? `Last updated ${fmtDateTime(state.updatedAt)}.`
                : "No maintenance row has been written yet; values shown are fail-closed defaults."}{" "}
              Registration open (config gate AND lock cleared):{" "}
              <strong>{state.effective.publicRegistrationOpen ? "yes" : "no"}</strong>.
            </p>
            {canManage ? (
              <div className="admin-toolbar">
                <div className="admin-field" style={{ minWidth: 280 }}>
                  <label htmlFor="maint-reason">Reason (audited)</label>
                  <input
                    id="maint-reason"
                    className="admin-input"
                    value={reason}
                    minLength={5}
                    maxLength={500}
                    onChange={(e) => setReason(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" className="admin-btn" disabled={busy}>
                  {busy ? "Saving…" : "Apply flags (step-up required)"}
                </button>
              </div>
            ) : (
              <p style={{ fontSize: 12 }} data-testid="maintenance-readonly-notice">
                Read-only: your roles do not include <code>ops.maintenance.manage</code>.
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

function InfrastructureWorkspace() {
  const { rbac } = useAdminContext();
  const canRead = hasPermission(rbac, "ops.infrastructure.read");
  const canManage = hasPermission(rbac, "ops.maintenance.manage");

  const [data, setData] = useState<InfrastructureResponse | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      setData(await fetchInfrastructure());
    } catch (err) {
      setData(null);
      setFeedback({
        kind: "error",
        text: isUnauthorizedError(err)
          ? "Your session is not authorised to read infrastructure health."
          : err instanceof Error
            ? err.message
            : "Failed to load infrastructure health.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  if (rbac && !canRead) {
    return (
      <AccessDeniedPanel
        testId="infra-rbac-denied"
        title="Infrastructure Access Denied"
        required="ops.infrastructure.read"
        rbac={rbac}
      />
    );
  }

  return (
    <div
      data-testid="infra-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Infrastructure Health</h2>
          <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
            {data && (
              <span
                className={stateBadge(data.overall)}
                data-testid="infra-overall"
                title={STATE_HELP[data.overall]}
              >
                overall: {data.overall}
              </span>
            )}
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? "Checking…" : "Re-check"}
            </button>
          </span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner" data-testid="infra-honesty-notice">
            {data?.notice ??
              "States reflect what this API process could verify. “unknown” means no probe was run; “not_configured” means the capability does not exist yet. Neither is healthy."}
          </div>
          <FeedbackBanner feedback={feedback} />
          {data && (
            <p style={{ margin: "0 0 8px", fontSize: 12 }} className="admin-mono">
              Environment: {data.environment} · Checked: {fmtDateTime(data.checkedAt)} ·{" "}
              {(Object.keys(data.counts) as InfraState[])
                .filter((s) => data.counts[s] > 0)
                .map((s) => `${s}: ${data.counts[s]}`)
                .join(" · ")}
            </p>
          )}
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Component</th>
                  <th>State</th>
                  <th>Evidence</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr>
                    <td colSpan={4}>{loading ? "Probing infrastructure…" : "No data loaded."}</td>
                  </tr>
                ) : (
                  data.components.map((c) => (
                    <tr key={c.key} data-testid={`infra-component-${c.key}`}>
                      <td>
                        <strong>{c.label}</strong>
                      </td>
                      <td>
                        <span className={stateBadge(c.state)} title={STATE_HELP[c.state]}>
                          {c.state}
                        </span>
                      </td>
                      <td className="admin-mono">{c.evidence}</td>
                      <td>
                        {c.detail}
                        {c.metrics && (
                          <div className="admin-mono" style={{ fontSize: 11, color: "#4e607b" }}>
                            {Object.entries(c.metrics)
                              .map(([k, v]) => `${k}=${v === null ? "—" : String(v)}`)
                              .join(" · ")}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {canRead && <MaintenancePanel canManage={canManage} />}
    </div>
  );
}

export default function AdminInfrastructurePage() {
  return (
    <AdminShell title="Infrastructure">
      <InfrastructureWorkspace />
    </AdminShell>
  );
}
