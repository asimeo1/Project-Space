"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  createModerationCase,
  fetchModerationCases,
  updateModerationCaseStatus,
} from "../../../lib/admin-api";

type CasesResp = Awaited<ReturnType<typeof fetchModerationCases>>;

function CasesInner() {
  const { rbac } = useAdminContext();
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [cases, setCases] = useState<CasesResp | null>(null);
  const [subjectUserId, setSubjectUserId] = useState("");
  const [violationCategory, setViolationCategory] = useState("harassment");
  const [summary, setSummary] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadCases = useCallback(async () => {
    try {
      const res = await fetchModerationCases({
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
      });
      setCases(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load moderation cases.",
      });
    }
  }, [statusFilter, priorityFilter]);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  async function handleCreateCase(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setFeedback(null);
    try {
      await createModerationCase(
        {
          subjectUserId: subjectUserId.trim(),
          source: "staff_escalation",
          violationCategory,
          summary: summary.trim(),
        },
        rbac.csrfToken,
      );
      setSubjectUserId("");
      setSummary("");
      setFeedback({ kind: "ok", text: "Moderation case created." });
      await loadCases();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to create moderation case.",
      });
    }
  }

  async function handleStatusTransition(caseId: string, nextStatus: string) {
    if (!rbac?.csrfToken) return;
    const reason = window.prompt(`Documented reason for changing case status to "${nextStatus}":`);
    if (!reason || reason.trim().length < 5) return;
    try {
      await updateModerationCaseStatus(
        caseId,
        { status: nextStatus, reason: reason.trim() },
        rbac.csrfToken,
      );
      setFeedback({ kind: "ok", text: `Updated case status to "${nextStatus}".` });
      await loadCases();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to update case status.",
      });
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
          <h2 className="admin-panel-title">Open Moderation Case</h2>
        </div>
        <div className="admin-panel-body">
          <form className="admin-toolbar" onSubmit={handleCreateCase}>
            <div className="admin-field" style={{ minWidth: 250 }}>
              <label htmlFor="case-uid">Subject User UUID</label>
              <input
                id="case-uid"
                className="admin-input admin-mono"
                value={subjectUserId}
                onChange={(e) => setSubjectUserId(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label htmlFor="case-cat">Violation Category</label>
              <select
                id="case-cat"
                className="admin-select"
                value={violationCategory}
                onChange={(e) => setViolationCategory(e.target.value)}
              >
                <option value="harassment">harassment</option>
                <option value="targeted_abuse">targeted_abuse</option>
                <option value="bullying">bullying</option>
                <option value="hate_speech_discrimination">
                  hate_speech_discrimination (critical)
                </option>
                <option value="doxxing">doxxing (critical)</option>
                <option value="threats">threats (critical)</option>
                <option value="sexual_harassment">sexual_harassment (critical)</option>
                <option value="child_exploitation">child_exploitation (critical)</option>
                <option value="underage_account">underage_account (high — human review)</option>
                <option value="other_policy">other_policy</option>
              </select>
            </div>
            <div className="admin-field" style={{ flex: 1, minWidth: 220 }}>
              <label htmlFor="case-sum">Case Summary (No Raw Sensitive Evidence)</label>
              <input
                id="case-sum"
                className="admin-input"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="admin-btn">
              Create Case
            </button>
          </form>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Moderation Case Queue</h2>
          <div style={{ display: "flex", gap: 6 }}>
            <select
              aria-label="Filter by status"
              className="admin-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="open">open</option>
              <option value="triaging">triaging</option>
              <option value="under_review">under_review</option>
              <option value="escalated">escalated</option>
              <option value="resolved">resolved</option>
              <option value="closed">closed</option>
            </select>
            <select
              aria-label="Filter by priority"
              className="admin-select"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="">All priorities</option>
              <option value="critical">critical</option>
              <option value="high">high</option>
              <option value="normal">normal</option>
              <option value="low">low</option>
            </select>
          </div>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Case Ref</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Category</th>
                  <th>Subject User</th>
                  <th>Summary</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!cases || cases.items.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No moderation cases match current filters.</td>
                  </tr>
                ) : (
                  cases.items.map((c) => (
                    <tr key={c.id}>
                      <td className="admin-mono">{c.caseRef}</td>
                      <td>
                        <span
                          className={`admin-badge ${
                            c.priority === "critical" ? "admin-badge-danger" : "admin-badge-warn"
                          }`}
                        >
                          {c.priority}
                        </span>
                      </td>
                      <td>
                        <span className="admin-badge">{c.status}</span>
                      </td>
                      <td className="admin-mono">{c.violationCategory}</td>
                      <td className="admin-mono">{c.subjectUserId}</td>
                      <td>{c.summary}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-secondary"
                          style={{ marginRight: 4 }}
                          onClick={() => void handleStatusTransition(c.id, "under_review")}
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-secondary"
                          onClick={() => void handleStatusTransition(c.id, "resolved")}
                        >
                          Resolve
                        </button>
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

export default function AdminCasesPage() {
  return (
    <AdminShell title="Moderation Cases">
      <CasesInner />
    </AdminShell>
  );
}
