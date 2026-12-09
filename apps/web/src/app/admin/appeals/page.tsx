"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { decideAdminAppeal, fetchAdminAppeals } from "../../../lib/admin-api";

type AppealsResp = Awaited<ReturnType<typeof fetchAdminAppeals>>;

function AppealsInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [statusFilter, setStatusFilter] = useState("");
  const [appeals, setAppeals] = useState<AppealsResp | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadAppeals = useCallback(async () => {
    try {
      const res = await fetchAdminAppeals({ status: statusFilter || undefined });
      setAppeals(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load appeals queue.",
      });
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadAppeals();
  }, [loadAppeals]);

  async function handleDecision(appealId: string, decision: "accepted" | "rejected") {
    if (!rbac?.csrfToken) return;
    const reason = window.prompt(
      `Documented decision reason for ${decision.toUpperCase()} appeal ${appealId} (min 5 chars):`,
    );
    if (!reason || reason.trim().length < 5) return;
    if (
      !window.confirm(
        decision === "accepted"
          ? "Accept this appeal? ONLY the linked enforcement action will be reversed; other active punishments remain intact."
          : "Reject this appeal? The enforcement action will remain in effect.",
      )
    ) {
      return;
    }
    setFeedback(null);
    try {
      await decideAdminAppeal(
        appealId,
        { decision, decisionReason: reason.trim() },
        rbac.csrfToken,
      );
      setFeedback({ kind: "ok", text: `Appeal ${decision} and decision notification queued.` });
      await loadAppeals();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Appeal decision denied.";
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
          <h2 className="admin-panel-title">Account Appeals Queue (Independent Review Enforced)</h2>
          <select
            aria-label="Filter appeals by status"
            className="admin-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="submitted">submitted</option>
            <option value="under_review">under_review</option>
            <option value="accepted">accepted</option>
            <option value="rejected">rejected</option>
          </select>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th>User UUID</th>
                  <th>Enforcement UUID</th>
                  <th>User Statement</th>
                  <th>Decision Reason</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!appeals || appeals.items.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No appeals match current filters.</td>
                  </tr>
                ) : (
                  appeals.items.map((a) => {
                    const isOpen = a.status === "submitted" || a.status === "under_review";
                    return (
                      <tr key={a.id}>
                        <td>{new Date(a.createdAt).toLocaleString()}</td>
                        <td>
                          <span className="admin-badge">{a.status}</span>
                        </td>
                        <td className="admin-mono">{a.userId}</td>
                        <td className="admin-mono">{a.enforcementId}</td>
                        <td>{a.statement}</td>
                        <td>{a.decisionReason ?? "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {isOpen ? (
                            <>
                              <button
                                type="button"
                                className="admin-btn"
                                style={{ marginRight: 4 }}
                                onClick={() => void handleDecision(a.id, "accepted")}
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-danger"
                                onClick={() => void handleDecision(a.id, "rejected")}
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            "—"
                          )}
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
    </>
  );
}

export default function AdminAppealsPage() {
  return (
    <AdminShell title="Appeals">
      <AppealsInner />
    </AdminShell>
  );
}
