"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  StepUpNotice,
  fmtDateTime,
  hasPermission,
  shortId,
  statusBadgeClass,
  useAdminAction,
} from "../../../components/admin/phase11-ui";
import {
  activateConfigRevision,
  approveConfigRevision,
  fetchActiveConfig,
  fetchConfigRevisions,
  proposeConfigRevision,
  rejectConfigRevision,
  rollbackConfigKey,
  type PlatformConfigRevision,
} from "../../../lib/admin-api";

const STATUS_FILTERS = ["", "proposed", "approved", "active", "retired", "rejected"] as const;

/**
 * Early-warning hint only. The API is the authority and re-checks key + payload on propose,
 * approve, activate and rollback. Mirrors the token rules loosely so staff get fast feedback.
 */
function looksBlocked(raw: string): boolean {
  const tokens = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const has = (t: string) => tokens.includes(t);
  const payScope = [
    "payment",
    "payments",
    "finance",
    "financial",
    "crypto",
    "checkout",
    "billing",
    "stripe",
    "paypal",
    "wallet",
    "treasury",
  ];
  const hasPay = tokens.some((t) => payScope.includes(t));
  return (
    has("bypass") ||
    (has("live") && hasPay) ||
    (has("production") && hasPay) ||
    (has("activation") && (hasPay || has("gate") || has("production"))) ||
    (has("gate") && (has("activation") || has("finance") || has("production"))) ||
    (has("public") && has("registration"))
  );
}

function scanPayloadHint(value: unknown, depth = 0): boolean {
  if (depth > 8) return true;
  if (typeof value === "string") return value.length <= 160 && looksBlocked(value);
  if (Array.isArray(value)) return value.some((v) => scanPayloadHint(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).some(
      ([k, v]) => looksBlocked(k) || scanPayloadHint(v, depth + 1),
    );
  }
  return false;
}

function ConfigWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, setFeedback, run, busy } = useAdminAction();

  const [revisions, setRevisions] = useState<PlatformConfigRevision[]>([]);
  const [active, setActive] = useState<PlatformConfigRevision[]>([]);
  const [keyFilter, setKeyFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>("");
  const [note, setNote] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const [pKey, setPKey] = useState("");
  const [pPayload, setPPayload] = useState('{\n  "example_setting": 10\n}');
  const [pSummary, setPSummary] = useState("");

  const canPropose = hasPermission(rbac, "config.revisions.propose");
  const canApprove = hasPermission(rbac, "config.revisions.approve");

  const load = useCallback(async () => {
    try {
      const [rev, act] = await Promise.all([
        fetchConfigRevisions({
          configKey: keyFilter.trim() || undefined,
          status: statusFilter || undefined,
        }),
        fetchActiveConfig(),
      ]);
      setRevisions(rev.items);
      setActive(act.items);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load configuration revisions.",
      });
    }
  }, [keyFilter, statusFilter, setFeedback]);

  useEffect(() => {
    if (canPropose || canApprove) void load();
  }, [canPropose, canApprove, load]);

  function requireNote(min = 4): string | null {
    const n = note.trim();
    if (n.length < min) {
      setFeedback({
        kind: "error",
        text: `Enter a decision note / reason (${min}+ characters) first.`,
      });
      return null;
    }
    return n;
  }

  function requireStepUp(): boolean {
    if (rbac?.stepUpFresh) return true;
    openStepUpDialog();
    setFeedback({
      kind: "error",
      text: "Fresh step-up MFA is required for approval, activation and rollback.",
    });
    return false;
  }

  async function handlePropose(e: React.FormEvent) {
    e.preventDefault();
    let payload: unknown;
    try {
      payload = JSON.parse(pPayload);
    } catch {
      setFeedback({ kind: "error", text: "Payload must be valid JSON." });
      return;
    }
    if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
      setFeedback({ kind: "error", text: "Payload must be a non-empty JSON object." });
      return;
    }
    const res = await run(
      (csrf) =>
        proposeConfigRevision(
          {
            configKey: pKey.trim(),
            payload: payload as Record<string, unknown>,
            changeSummary: pSummary.trim(),
          },
          csrf,
        ),
      (r) =>
        `Revision #${r.revision} for ${r.configKey} proposed. A DIFFERENT approver must approve it.`,
    );
    if (res) {
      setPSummary("");
      await load();
    }
  }

  async function handleApprove(r: PlatformConfigRevision) {
    const n = requireNote();
    if (!n || !requireStepUp()) return;
    const res = await run(
      (csrf) => approveConfigRevision(r.id, n, csrf),
      "Revision approved (not yet active).",
    );
    if (res) await load();
  }

  async function handleReject(r: PlatformConfigRevision) {
    const n = requireNote();
    if (!n || !requireStepUp()) return;
    const res = await run((csrf) => rejectConfigRevision(r.id, n, csrf), "Revision rejected.");
    if (res) await load();
  }

  async function handleActivate(r: PlatformConfigRevision) {
    const n = requireNote();
    if (!n || !requireStepUp()) return;
    if (
      !window.confirm(
        `Activate ${r.configKey} revision #${r.revision}? The current active revision will be retired.`,
      )
    )
      return;
    const res = await run((csrf) => activateConfigRevision(r.id, n, csrf), "Revision activated.");
    if (res) await load();
  }

  async function handleRollback(configKey: string, targetRevisionId?: string) {
    const n = requireNote();
    if (!n || !requireStepUp()) return;
    if (
      !window.confirm(
        `Roll back ${configKey}${targetRevisionId ? " to the selected revision" : " to the previous revision"}?`,
      )
    )
      return;
    const res = await run(
      (csrf) => rollbackConfigKey(configKey, { targetRevisionId, reason: n }, csrf),
      `Rollback of ${configKey} completed.`,
    );
    if (res) await load();
  }

  if (rbac && !canPropose && !canApprove) {
    return (
      <AccessDeniedPanel
        testId="config-rbac-denied"
        title="Platform Configuration Access Denied"
        required="config.revisions.propose or config.revisions.approve"
        rbac={rbac}
      />
    );
  }

  let payloadBlocked = false;
  try {
    payloadBlocked = looksBlocked(pKey) || scanPayloadHint(JSON.parse(pPayload));
  } catch {
    payloadBlocked = looksBlocked(pKey);
  }

  return (
    <div
      data-testid="config-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Platform Configuration Revisions (Dual Control)</h2>
          <StepUpNotice fresh={Boolean(rbac?.stepUpFresh)} onVerify={openStepUpDialog} />
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner" data-testid="config-dual-control-notice">
            <strong>Dual approval:</strong> the person who proposes a revision can <em>never</em>{" "}
            approve it (enforced by the API and a database constraint). Flow:{" "}
            <code>proposed → approved (different approver) → active</code>; rollback restores a
            previously retired revision. Approve, reject, activate and rollback each need fresh
            step-up MFA and a documented note.
          </div>
          <div
            className="admin-banner admin-banner-error"
            data-testid="config-blocklist-notice"
            style={{ marginTop: 8 }}
          >
            <strong>Blocked keys:</strong> this workspace cannot manage anything that could enable{" "}
            <strong>live / production payments</strong>, bypass the{" "}
            <strong>finance production activation gate</strong>, or open{" "}
            <strong>public registration</strong>. Any key or nested key/value that matches (
            <code>payment.live_*</code>, <code>finance.activation</code>, <code>bypass_*</code>,{" "}
            <code>public_registration_*</code>, …) is refused at propose, approve, activate and
            rollback. Secret-like fields are also refused.
          </div>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h3 className="admin-panel-title">Currently Active Configuration</h3>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Revision</th>
                  <th>Activated</th>
                  <th>Approved by</th>
                  <th>Payload</th>
                  <th>Rollback</th>
                </tr>
              </thead>
              <tbody>
                {active.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No active revisions. Platform defaults apply.</td>
                  </tr>
                ) : (
                  active.map((r) => (
                    <tr key={r.id}>
                      <td className="admin-mono">{r.configKey}</td>
                      <td>#{r.revision}</td>
                      <td>{fmtDateTime(r.activatedAt)}</td>
                      <td className="admin-mono">{shortId(r.approvedByUserId)}</td>
                      <td>
                        <pre className="admin-mono" style={{ margin: 0, fontSize: 11 }}>
                          {JSON.stringify(r.payload, null, 1)}
                        </pre>
                      </td>
                      <td>
                        {canApprove ? (
                          <button
                            type="button"
                            className="admin-btn admin-btn-danger"
                            disabled={busy}
                            onClick={() => void handleRollback(r.configKey)}
                          >
                            Roll back
                          </button>
                        ) : (
                          "—"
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

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h3 className="admin-panel-title">Revisions</h3>
        </div>
        <div className="admin-panel-body">
          <div className="admin-toolbar">
            <div className="admin-field">
              <label htmlFor="cfg-key">Config key</label>
              <input
                id="cfg-key"
                className="admin-input admin-mono"
                value={keyFilter}
                onChange={(e) => setKeyFilter(e.target.value)}
                placeholder="any"
              />
            </div>
            <div className="admin-field">
              <label htmlFor="cfg-status">Status</label>
              <select
                id="cfg-status"
                className="admin-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as (typeof STATUS_FILTERS)[number])}
              >
                {STATUS_FILTERS.map((s) => (
                  <option key={s} value={s}>
                    {s || "All"}
                  </option>
                ))}
              </select>
            </div>
            {canApprove && (
              <div className="admin-field" style={{ flex: 1, minWidth: 260 }}>
                <label htmlFor="cfg-note">
                  Decision note / reason (used by approve, reject, activate, rollback)
                </label>
                <input
                  id="cfg-note"
                  className="admin-input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Documented decision..."
                  maxLength={500}
                />
              </div>
            )}
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Rev</th>
                  <th>Status</th>
                  <th>Proposer</th>
                  <th>Approver</th>
                  <th>Summary</th>
                  <th>Proposed</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {revisions.length === 0 ? (
                  <tr>
                    <td colSpan={8}>No revisions match.</td>
                  </tr>
                ) : (
                  revisions.map((r) => {
                    const mine = r.proposedByUserId === rbac?.userId;
                    return (
                      <tr key={r.id}>
                        <td className="admin-mono">{r.configKey}</td>
                        <td>#{r.revision}</td>
                        <td>
                          <span className={statusBadgeClass(r.status)}>{r.status}</span>
                        </td>
                        <td className="admin-mono">{mine ? "you" : shortId(r.proposedByUserId)}</td>
                        <td className="admin-mono">{shortId(r.approvedByUserId)}</td>
                        <td>
                          {r.changeSummary}
                          {expanded === r.id && (
                            <pre className="admin-mono" style={{ fontSize: 11, margin: "4px 0 0" }}>
                              {JSON.stringify(r.payload, null, 1)}
                            </pre>
                          )}
                        </td>
                        <td>{fmtDateTime(r.proposedAt)}</td>
                        <td>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-secondary"
                              onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                            >
                              {expanded === r.id ? "Hide" : "Payload"}
                            </button>
                            {canApprove &&
                              r.status === "proposed" &&
                              (mine ? (
                                <span className="admin-badge admin-badge-warn" title="Dual control">
                                  Needs another approver
                                </span>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="admin-btn"
                                    disabled={busy}
                                    onClick={() => void handleApprove(r)}
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-btn admin-btn-danger"
                                    disabled={busy}
                                    onClick={() => void handleReject(r)}
                                  >
                                    Reject
                                  </button>
                                </>
                              ))}
                            {canApprove && r.status === "approved" && (
                              <button
                                type="button"
                                className="admin-btn"
                                disabled={busy}
                                onClick={() => void handleActivate(r)}
                              >
                                Activate
                              </button>
                            )}
                            {canApprove && r.status === "retired" && (
                              <button
                                type="button"
                                className="admin-btn admin-btn-secondary"
                                disabled={busy}
                                onClick={() => void handleRollback(r.configKey, r.id)}
                              >
                                Roll back to this
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {canPropose && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Propose Revision</h3>
          </div>
          <div className="admin-panel-body">
            {payloadBlocked && (
              <div className="admin-banner admin-banner-error" data-testid="config-blocked-hint">
                This key or payload looks like a blocked category (live payments, finance activation
                gate, or public registration). The server will refuse it.
              </div>
            )}
            <form
              onSubmit={(e) => void handlePropose(e)}
              style={{ display: "grid", gap: 8, maxWidth: 760 }}
            >
              <div className="admin-field">
                <label htmlFor="cfg-pkey">Config key (3–64 chars: a-z 0-9 . _ -)</label>
                <input
                  id="cfg-pkey"
                  className="admin-input admin-mono"
                  value={pKey}
                  onChange={(e) => setPKey(e.target.value)}
                  pattern="[a-z0-9._-]{3,64}"
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="cfg-payload">Payload (JSON object, ≤16 KB, no secrets)</label>
                <textarea
                  id="cfg-payload"
                  className="admin-textarea admin-mono"
                  rows={7}
                  value={pPayload}
                  onChange={(e) => setPPayload(e.target.value)}
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="cfg-summary">Change summary (10–1000 chars)</label>
                <input
                  id="cfg-summary"
                  className="admin-input"
                  value={pSummary}
                  onChange={(e) => setPSummary(e.target.value)}
                  minLength={10}
                  maxLength={1000}
                  required
                />
              </div>
              <div>
                <button type="submit" className="admin-btn" disabled={busy || payloadBlocked}>
                  Propose Revision
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminConfigPage() {
  return (
    <AdminShell title="Platform Configuration">
      <ConfigWorkspace />
    </AdminShell>
  );
}
