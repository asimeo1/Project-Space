"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  applyEnforcementAction,
  fetchEnforcements,
  reverseEnforcementAction,
} from "../../../lib/admin-api";

type EnforcementList = Awaited<ReturnType<typeof fetchEnforcements>>;

function EnforcementsInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [statusFilter, setStatusFilter] = useState("");
  const [items, setItems] = useState<EnforcementList>([]);
  const [targetUserId, setTargetUserId] = useState("");
  const [enforcementType, setEnforcementType] = useState("temporary_mute");
  const [violationCategory, setViolationCategory] = useState("harassment");
  const [durationMinutes, setDurationMinutes] = useState("60");
  const [policyReason, setPolicyReason] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadEnforcements = useCallback(async () => {
    try {
      const res = await fetchEnforcements({ status: statusFilter || undefined });
      setItems(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load enforcement actions.",
      });
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadEnforcements();
  }, [loadEnforcements]);

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    if (
      !window.confirm(
        `Confirm applying "${enforcementType}" to user ${targetUserId}? Suspensions and terminations immediately revoke active sessions.`,
      )
    ) {
      return;
    }
    setFeedback(null);
    const needsDuration =
      enforcementType === "temporary_mute" ||
      enforcementType === "extended_mute" ||
      enforcementType === "temporary_suspension" ||
      enforcementType === "emergency_restriction";

    try {
      await applyEnforcementAction(
        {
          targetUserId: targetUserId.trim(),
          enforcementType,
          violationCategory,
          policyReason: policyReason.trim(),
          durationMinutes: needsDuration && durationMinutes ? Number(durationMinutes) : null,
        },
        rbac.csrfToken,
      );
      setPolicyReason("");
      setFeedback({ kind: "ok", text: `Enforcement "${enforcementType}" applied and audited.` });
      await loadEnforcements();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Enforcement action denied.";
      if (msg.toLowerCase().includes("step-up")) openStepUpDialog();
      setFeedback({ kind: "error", text: msg });
    }
  }

  async function handleReverse(id: string, decisionRef: string) {
    if (!rbac?.csrfToken) return;
    const reason = window.prompt(
      `Documented reason for independently reversing enforcement ${decisionRef} (min 5 chars):`,
    );
    if (!reason || reason.trim().length < 5) return;
    if (
      !window.confirm(
        `Confirm reversing ONLY ${decisionRef}? Other concurrent active punishments on this account will remain active.`,
      )
    ) {
      return;
    }
    setFeedback(null);
    try {
      await reverseEnforcementAction(id, reason.trim(), rbac.csrfToken);
      setFeedback({ kind: "ok", text: `Reversed enforcement ${decisionRef}.` });
      await loadEnforcements();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Enforcement reversal denied.";
      if (msg.toLowerCase().includes("step-up")) openStepUpDialog();
      setFeedback({ kind: "error", text: msg });
    }
  }

  return (
    <>
      {feedback && (
        <div
          className={`admin-banner ${
            feedback.kind === "error" ? "admin-banner-error" : "admin-banner-ok"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Apply Account Enforcement Action</h2>
          <span className="admin-badge">Supports concurrent overlapping punishments</span>
        </div>
        <div className="admin-panel-body">
          <form className="admin-toolbar" onSubmit={handleApply}>
            <div className="admin-field" style={{ minWidth: 240 }}>
              <label htmlFor="enf-uid">Target User UUID</label>
              <input
                id="enf-uid"
                className="admin-input admin-mono"
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label htmlFor="enf-type">Enforcement Type</label>
              <select
                id="enf-type"
                className="admin-select"
                value={enforcementType}
                onChange={(e) => setEnforcementType(e.target.value)}
              >
                <option value="warning">warning</option>
                <option value="temporary_mute">temporary_mute</option>
                <option value="extended_mute">extended_mute</option>
                <option value="emergency_restriction">emergency_restriction (step-up)</option>
                <option value="temporary_suspension">temporary_suspension (step-up)</option>
                <option value="indefinite_suspension">indefinite_suspension (step-up)</option>
                <option value="account_termination">account_termination (step-up)</option>
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="enf-cat">Violation Category</label>
              <select
                id="enf-cat"
                className="admin-select"
                value={violationCategory}
                onChange={(e) => setViolationCategory(e.target.value)}
              >
                <option value="harassment">harassment</option>
                <option value="targeted_abuse">targeted_abuse</option>
                <option value="bullying">bullying</option>
                <option value="hate_speech_discrimination">hate_speech_discrimination</option>
                <option value="doxxing">doxxing</option>
                <option value="threats">threats</option>
                <option value="sexual_harassment">sexual_harassment</option>
              </select>
            </div>
            <div className="admin-field" style={{ width: 110 }}>
              <label htmlFor="enf-dur">Duration (min)</label>
              <input
                id="enf-dur"
                type="number"
                className="admin-input"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
              />
            </div>
            <div className="admin-field" style={{ flex: 1, minWidth: 220 }}>
              <label htmlFor="enf-reason">Documented Policy Reason</label>
              <input
                id="enf-reason"
                className="admin-input"
                value={policyReason}
                onChange={(e) => setPolicyReason(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="admin-btn admin-btn-danger">
              Apply Enforcement
            </button>
          </form>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Enforcement History &amp; Active Restrictions</h2>
          <select
            aria-label="Filter enforcements by status"
            className="admin-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="active">active</option>
            <option value="expired">expired</option>
            <option value="reversed">reversed</option>
          </select>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Decision Ref</th>
                  <th>User UUID</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Category</th>
                  <th>Policy Reason</th>
                  <th>Ends At</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8}>No enforcement records found.</td>
                  </tr>
                ) : (
                  items.map((e) => (
                    <tr key={e.id}>
                      <td className="admin-mono">{e.decisionRef}</td>
                      <td className="admin-mono">{e.userId}</td>
                      <td>
                        <strong>{e.enforcementType}</strong>
                      </td>
                      <td>
                        <span
                          className={`admin-badge ${
                            e.status === "active"
                              ? "admin-badge-danger"
                              : e.status === "reversed"
                                ? "admin-badge-ok"
                                : "admin-badge-muted"
                          }`}
                        >
                          {e.status}
                        </span>
                      </td>
                      <td className="admin-mono">{e.violationCategory}</td>
                      <td>{e.policyReason}</td>
                      <td>{e.endsAt ? new Date(e.endsAt).toLocaleString() : "—"}</td>
                      <td>
                        {e.status === "active" ? (
                          <button
                            type="button"
                            className="admin-btn admin-btn-secondary"
                            onClick={() => void handleReverse(e.id, e.decisionRef)}
                          >
                            Reverse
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
    </>
  );
}

export default function AdminEnforcementsPage() {
  return (
    <AdminShell title="Enforcement Actions">
      <EnforcementsInner />
    </AdminShell>
  );
}
