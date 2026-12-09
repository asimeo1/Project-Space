"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  assignModerationReviewer,
  fetchModerationAuditLogs,
  fetchModerationDecisions,
  fetchModerationItems,
  fetchModerationJobs,
  fetchModerationOverview,
  retryModerationJob,
  setEmergencyPublishRestriction,
  submitModerationReview,
  type ModerationDecisionItem,
  type ModerationJobItem,
  type ModerationOverviewResponse,
  type ModerationQueueItem,
} from "../../../lib/admin-api";

type QueueFilter = "all" | "assessment" | "human_review" | "quarantined" | "critical";

function ModerationInfrastructureInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [overview, setOverview] = useState<ModerationOverviewResponse | null>(null);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("human_review");
  const [items, setItems] = useState<ModerationQueueItem[]>([]);
  const [jobs, setJobs] = useState<ModerationJobItem[]>([]);
  const [decisions, setDecisions] = useState<ModerationDecisionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      category: string;
      outcome: string;
      actorUserId: string | null;
      sourceContext: string | null;
      createdAt: string;
    }>
  >([]);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [ov, qItems, jRes, dRes, aRes] = await Promise.all([
        fetchModerationOverview(),
        fetchModerationItems({ queue: queueFilter, limit: 50 }),
        fetchModerationJobs({ limit: 30 }),
        fetchModerationDecisions({ limit: 30 }),
        fetchModerationAuditLogs(25),
      ]);
      setOverview(ov);
      setItems(qItems.items);
      setJobs(jRes.items);
      setDecisions(dRes.items);
      setAuditLogs(aRes.items);
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          err instanceof Error ? err.message : "Failed to load moderation infrastructure state.",
      });
    }
  }, [queueFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleReviewAction(
    itemId: string,
    action:
      | "approve"
      | "reject"
      | "quarantine"
      | "remove"
      | "escalate"
      | "mark_eligible_for_restoration"
      | "reassess",
  ) {
    if (!rbac?.csrfToken) return;
    const reason = window.prompt(`Documented reason for moderation review decision "${action}":`);
    if (!reason || reason.trim().length < 5) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await submitModerationReview(
        itemId,
        {
          action,
          reason: reason.trim(),
          falsePositiveCorrection:
            action === "approve" || action === "mark_eligible_for_restoration",
        },
        rbac.csrfToken,
      );
      setFeedback({
        kind: "ok",
        text: `Item ${res.itemId.slice(0, 8)} transitioned ${res.previousState} -> ${res.resultingState}.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to submit review decision.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignToSelf(itemId: string) {
    if (!rbac?.csrfToken || !rbac.userId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await assignModerationReviewer(itemId, rbac.userId, rbac.csrfToken);
      setFeedback({ kind: "ok", text: `Assigned item ${itemId.slice(0, 8)} to current reviewer.` });
      await loadAll();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to assign reviewer.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryJob(jobId: string) {
    if (!rbac?.csrfToken) return;
    setBusy(true);
    setFeedback(null);
    try {
      await retryModerationJob(jobId, rbac.csrfToken);
      setFeedback({ kind: "ok", text: `Job ${jobId.slice(0, 8)} requeued for worker processing.` });
      await loadAll();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to retry moderation job.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleEmergencyPublish() {
    if (!rbac?.csrfToken || !overview) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    const nextState = !overview.activePolicy.emergencyPublishRestrictionActive;
    const reason = window.prompt(
      `Documented reason to ${nextState ? "ENABLE" : "DISABLE"} emergency publish restriction:`,
    );
    if (!reason || reason.trim().length < 5) return;
    setBusy(true);
    setFeedback(null);
    try {
      await setEmergencyPublishRestriction(
        { active: nextState, reason: reason.trim() },
        rbac.csrfToken,
      );
      setFeedback({
        kind: "ok",
        text: `Emergency publish restriction ${nextState ? "ENABLED" : "DISABLED"}.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to update emergency publish control.",
      });
    } finally {
      setBusy(false);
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

      {/* Quick Sub-Department Navigation */}
      <div className="admin-toolbar" style={{ marginBottom: 14 }}>
        <Link href="/admin/moderation/filters" className="admin-btn">
          Text Filters, Dictionaries &amp; Link Allowlist →
        </Link>
        <Link href="/admin/moderation/media" className="admin-btn">
          Media Quarantine &amp; Legal Holds →
        </Link>
        <button type="button" className="admin-btn" disabled={busy} onClick={() => void loadAll()}>
          Refresh Live Data
        </button>
        {overview && (
          <button
            type="button"
            className="admin-btn"
            disabled={busy}
            onClick={() => void handleToggleEmergencyPublish()}
          >
            {overview.activePolicy.emergencyPublishRestrictionActive
              ? "Disable Emergency Publish Restriction"
              : "Enable Emergency Publish Restriction"}
          </button>
        )}
      </div>

      {/* Section 16: Moderation Overview & Live Performance Metrics */}
      <div className="admin-kpi-grid">
        <div className="admin-kpi">
          <div className="admin-kpi-label">Pending Assessment</div>
          <div className="admin-kpi-value">
            {(overview?.itemCounts.received ?? 0) +
              (overview?.itemCounts.pending_automated_assessment ?? 0)}
          </div>
        </div>
        <div className="admin-kpi">
          <div className="admin-kpi-label">Pending Human Review</div>
          <div className="admin-kpi-value">{overview?.itemCounts.pending_human_review ?? 0}</div>
        </div>
        <div className="admin-kpi">
          <div className="admin-kpi-label">Quarantined Items</div>
          <div className="admin-kpi-value">{overview?.itemCounts.quarantined ?? 0}</div>
        </div>
        <div className="admin-kpi">
          <div className="admin-kpi-label">Open Critical Safety Cases</div>
          <div className="admin-kpi-value">{overview?.openCriticalSafetyCases ?? 0}</div>
        </div>
        <div className="admin-kpi">
          <div className="admin-kpi-label">Dead-Letter / Failed Jobs</div>
          <div className="admin-kpi-value">{overview?.jobCounts.dead_letter ?? 0}</div>
        </div>
        <div className="admin-kpi">
          <div className="admin-kpi-label">Completed Job Latency (Avg / P95)</div>
          <div className="admin-kpi-value" style={{ fontSize: 16 }}>
            {overview?.performanceMetrics.avgJobLatencyMs ?? 0} ms /{" "}
            {overview?.performanceMetrics.p95JobLatencyMs ?? 0} ms
          </div>
        </div>
      </div>

      {/* Provider Configuration Status — strictly distinguishes local test adapters vs unavailable external providers */}
      {overview && (
        <div className="admin-panel" style={{ marginTop: 14 }}>
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Provider Configuration &amp; Active Policy Status</h2>
            <span className="admin-badge">Mode: {overview.providerStatus.providerMode}</span>
          </div>
          <div className="admin-panel-body">
            <p className="admin-muted" style={{ marginTop: 0 }}>
              Active Policy:{" "}
              <strong className="admin-mono">{overview.activePolicy.policyVersion}</strong> (
              {overview.activePolicy.activeRuleCount} active text rules,{" "}
              {overview.activePolicy.activeAllowlistHosts} allowlisted link hosts, emergency publish
              restriction:{" "}
              <strong>
                {overview.activePolicy.emergencyPublishRestrictionActive ? "ACTIVE" : "inactive"}
              </strong>
              ). External production AI providers configured:{" "}
              <strong>
                {overview.providerStatus.externalProductionProvidersConfigured
                  ? "YES"
                  : "NO (fail-closed outside local test mode)"}
              </strong>
              .
            </p>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Subsystem</th>
                  <th>Provider Name</th>
                  <th>Runtime Status</th>
                  <th>Simulated Adapter</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { label: "Secondary AI Moderation", p: overview.providerStatus.secondaryAi },
                  { label: "OCR Text Extraction", p: overview.providerStatus.ocr },
                  { label: "Image Classification", p: overview.providerStatus.imageModeration },
                  { label: "Malware Scanner", p: overview.providerStatus.malwareScanner },
                ].map(({ label, p }) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className="admin-mono">{p.name}</td>
                    <td>
                      <span className="admin-badge">{p.status}</span>
                    </td>
                    <td>{p.isSimulated ? "Yes (Local Synthetic Test Adapter)" : "No"}</td>
                  </tr>
                ))}
                <tr>
                  <td>S3 Media Storage (Quarantine &amp; Approved)</td>
                  <td className="admin-mono">
                    {overview.providerStatus.objectStorage.endpoint} (
                    {overview.providerStatus.objectStorage.quarantineBucket} /{" "}
                    {overview.providerStatus.objectStorage.approvedBucket})
                  </td>
                  <td>
                    <span className="admin-badge">
                      {overview.providerStatus.objectStorage.status}
                    </span>
                  </td>
                  <td>Local S3Mock / S3-compatible</td>
                </tr>
              </tbody>
            </table>
            <p className="admin-muted" style={{ marginBottom: 0, fontSize: 12 }}>
              {overview.performanceMetrics.measurementNote}
            </p>
          </div>
        </div>
      )}

      {/* Queues: Assessment, Human Review, Quarantined, Critical Safety */}
      <div className="admin-panel" style={{ marginTop: 14 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Moderation Queues &amp; Human Review Workflow</h2>
          <div className="admin-toolbar">
            {(
              [
                { id: "human_review", label: "Human Review" },
                { id: "quarantined", label: "Quarantined" },
                { id: "critical", label: "Critical Safety" },
                { id: "assessment", label: "Assessment Queue" },
                { id: "all", label: "All Items" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="admin-btn"
                style={{
                  fontWeight: queueFilter === tab.id ? 700 : 400,
                }}
                onClick={() => setQueueFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="admin-panel-body">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Item / Type</th>
                <th>State &amp; Rev</th>
                <th>Severity / Priority</th>
                <th>Categories</th>
                <th>Flags</th>
                <th>Reviewer Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="admin-muted">
                    No moderation items currently in this queue.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="admin-mono">{item.id.slice(0, 8)}…</div>
                      <div className="admin-muted">{item.contentType}</div>
                    </td>
                    <td>
                      <span className="admin-badge">{item.lifecycleState}</span>
                      <div className="admin-muted">rev #{item.currentRevisionNumber}</div>
                    </td>
                    <td>
                      <div>{item.highestSeverity}</div>
                      <div className="admin-muted">priority: {item.priority}</div>
                    </td>
                    <td className="admin-mono">
                      {item.categories.length > 0 ? item.categories.join(", ") : "—"}
                    </td>
                    <td>
                      {item.specialistCsamEscalation && (
                        <span className="admin-badge">CSAM ESCALATION</span>
                      )}{" "}
                      {item.lastInfrastructureFailure && (
                        <span className="admin-badge">INFRA FAIL-CLOSED</span>
                      )}{" "}
                      {item.assignedReviewerUserId && <span className="admin-muted">assigned</span>}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleAssignToSelf(item.id)}
                        >
                          Claim
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleReviewAction(item.id, "approve")}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleReviewAction(item.id, "reject")}
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleReviewAction(item.id, "quarantine")}
                        >
                          Quarantine
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleReviewAction(item.id, "remove")}
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleReviewAction(item.id, "reassess")}
                        >
                          Reassess
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Asynchronous Moderation Jobs & Dead-Letter Retry */}
      <div className="admin-panel" style={{ marginTop: 14 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Moderation Worker Jobs &amp; Failed Queue</h2>
        </div>
        <div className="admin-panel-body">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Job / Item</th>
                <th>Type</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Last Error</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="admin-muted">
                    No moderation jobs recorded yet.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id}>
                    <td className="admin-mono">
                      {job.id.slice(0, 8)}… (item {job.itemId.slice(0, 8)}… r{job.revisionNumber})
                    </td>
                    <td>{job.jobType}</td>
                    <td>
                      <span className="admin-badge">{job.status}</span>
                    </td>
                    <td>
                      {job.attemptCount}/{job.maxAttempts}
                    </td>
                    <td className="admin-muted">
                      {job.lastErrorCode
                        ? `${job.lastErrorCode}: ${job.lastErrorMessage ?? ""}`
                        : "—"}
                    </td>
                    <td>
                      {(job.status === "dead_letter" || job.status === "failed") && (
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleRetryJob(job.id)}
                        >
                          Retry Job
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Append-Only Moderation Decision History */}
      <div className="admin-panel" style={{ marginTop: 14 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Moderation Decision History (Append-Only Ledger)</h2>
        </div>
        <div className="admin-panel-body">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Source</th>
                <th>Transition</th>
                <th>Categories</th>
                <th>Confidence / Reason</th>
                <th>Policy Version</th>
              </tr>
            </thead>
            <tbody>
              {decisions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="admin-muted">
                    No moderation decisions recorded yet.
                  </td>
                </tr>
              ) : (
                decisions.map((dec) => (
                  <tr key={dec.id}>
                    <td className="admin-mono">{new Date(dec.createdAt).toLocaleString()}</td>
                    <td>
                      {dec.decisionSource}
                      {dec.isSimulated && " (sim)"}
                      {dec.isInfrastructureFailure && " (infra)"}
                    </td>
                    <td>
                      {dec.previousState} → <strong>{dec.resultingState}</strong>
                    </td>
                    <td className="admin-mono">{dec.categories.join(", ") || "—"}</td>
                    <td>
                      {dec.confidencePct !== null ? `${dec.confidencePct}%` : "—"}
                      {dec.reviewerReason ? ` · ${dec.reviewerReason}` : ""}
                    </td>
                    <td className="admin-mono">{dec.policyVersion}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Moderation Audit Logs */}
      <div className="admin-panel" style={{ marginTop: 14 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Moderation Infrastructure Audit Logs</h2>
        </div>
        <div className="admin-panel-body">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Category</th>
                <th>Outcome</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="admin-muted">
                    No moderation audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="admin-mono">{new Date(log.createdAt).toLocaleString()}</td>
                    <td className="admin-mono">{log.category}</td>
                    <td>{log.outcome}</td>
                    <td>{log.sourceContext ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export default function ModerationInfrastructurePage() {
  return (
    <AdminShell title="Moderation Infrastructure">
      <ModerationInfrastructureInner />
    </AdminShell>
  );
}
