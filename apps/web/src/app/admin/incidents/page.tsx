"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  StepUpNotice,
  UUID_RE,
  fmtDateTime,
  hasPermission,
  severityBadgeClass,
  shortId,
  statusBadgeClass,
  useAdminAction,
} from "../../../components/admin/phase11-ui";
import {
  INCIDENT_CLASSIFICATION_OPTIONS,
  INCIDENT_DETECTION_SOURCE_OPTIONS,
  INCIDENT_LEGAL_STATUS_OPTIONS,
  INCIDENT_LINK_TYPE_OPTIONS,
  INCIDENT_SEVERITY_OPTIONS,
  INCIDENT_STATUS_OPTIONS,
  addCriticalIncidentLink,
  addCriticalIncidentNote,
  assignCriticalIncident,
  createCriticalIncident,
  escalateCriticalIncident,
  fetchCriticalIncidentDetail,
  fetchCriticalIncidents,
  reopenCriticalIncident,
  resolveCriticalIncident,
  updateCriticalIncidentLegalStatus,
  type CriticalIncidentDetail,
  type IncidentClassification,
  type IncidentLegalStatus,
  type IncidentLinkType,
  type IncidentSeverity,
} from "../../../lib/admin-api";

type IncidentList = Awaited<ReturnType<typeof fetchCriticalIncidents>>;
type View = "queue" | "create";

const PAGE_SIZE = 25;

function IncidentsWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, setFeedback, run, busy } = useAdminAction();

  const [view, setView] = useState<View>("queue");
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [classification, setClassification] = useState("");
  const [unassigned, setUnassigned] = useState(false);
  const [q, setQ] = useState("");
  const [qApplied, setQApplied] = useState("");
  const [offset, setOffset] = useState(0);
  const [list, setList] = useState<IncidentList | null>(null);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<CriticalIncidentDetail | null>(null);

  // create form
  const [cSeverity, setCSeverity] = useState<IncidentSeverity>("high");
  const [cClass, setCClass] = useState<IncidentClassification>("platform_abuse");
  const [cSource, setCSource] = useState("staff_manual");
  const [cTitle, setCTitle] = useState("");
  const [cSummary, setCSummary] = useState("");
  const [cAssignee, setCAssignee] = useState("");

  // detail action forms
  const [noteBody, setNoteBody] = useState("");
  const [linkType, setLinkType] = useState<IncidentLinkType>("moderation_case");
  const [linkRef, setLinkRef] = useState("");
  const [linkUserId, setLinkUserId] = useState("");
  const [linkNotes, setLinkNotes] = useState("");
  const [assignee, setAssignee] = useState("");
  const [assignReason, setAssignReason] = useState("");
  const [escReason, setEscReason] = useState("");
  const [escSeverity, setEscSeverity] = useState<"" | IncidentSeverity>("");
  const [resolveSummary, setResolveSummary] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [legalStatus, setLegalStatus] = useState<IncidentLegalStatus>("under_review");
  const [legalNotes, setLegalNotes] = useState("");

  const canRead = hasPermission(rbac, "incidents.read");
  const canCreate = hasPermission(rbac, "incidents.create");
  const canAssign = hasPermission(rbac, "incidents.assign");
  const canEscalate = hasPermission(rbac, "incidents.escalate");
  const canResolve = hasPermission(rbac, "incidents.resolve");
  const canLegal = hasPermission(rbac, "incidents.legal_status");

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchCriticalIncidents({
        status: status || undefined,
        severity: severity || undefined,
        classification: classification || undefined,
        unassigned,
        q: qApplied || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      setList(res);
    } catch (err) {
      setList(null);
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load incidents.",
      });
    } finally {
      setLoading(false);
    }
  }, [status, severity, classification, unassigned, qApplied, offset, setFeedback]);

  useEffect(() => {
    if (canRead) void loadList();
  }, [canRead, loadList]);

  async function openDetail(id: string) {
    try {
      setDetail(await fetchCriticalIncidentDetail(id));
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load incident detail.",
      });
    }
  }

  async function refreshAfterWrite(incidentId: string) {
    await Promise.all([openDetail(incidentId), loadList()]);
  }

  /** Consequential writes ask for fresh step-up first (the legal-status route enforces it server-side). */
  function ensureStepUp(): boolean {
    if (rbac?.stepUpFresh) return true;
    openStepUpDialog();
    setFeedback({
      kind: "error",
      text: "Fresh step-up MFA is required for this consequential action. Verify, then retry.",
    });
    return false;
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (cAssignee.trim() && !UUID_RE.test(cAssignee.trim())) {
      setFeedback({ kind: "error", text: "Assignee must be a valid user UUID." });
      return;
    }
    const created = await run(
      (csrf) =>
        createCriticalIncident(
          {
            severity: cSeverity,
            classification: cClass,
            title: cTitle.trim(),
            summary: cSummary.trim(),
            detectionSource: cSource,
            assignedToUserId: cAssignee.trim() || null,
          },
          csrf,
        ),
      (r) => `Incident ${r.incidentRef} created. Staff alert queued to the local outbox only.`,
    );
    if (created) {
      setCTitle("");
      setCSummary("");
      setCAssignee("");
      setView("queue");
      await loadList();
      await openDetail(created.id);
    }
  }

  async function handleNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    const id = detail.incident.id;
    const ok = await run(
      (csrf) => addCriticalIncidentNote(id, noteBody.trim(), csrf),
      "Note added.",
    );
    if (ok) {
      setNoteBody("");
      await refreshAfterWrite(id);
    }
  }

  async function handleLink(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    if (linkUserId.trim() && !UUID_RE.test(linkUserId.trim())) {
      setFeedback({ kind: "error", text: "Linked user id must be a valid UUID." });
      return;
    }
    const id = detail.incident.id;
    const ok = await run(
      (csrf) =>
        addCriticalIncidentLink(
          id,
          {
            linkType,
            targetRef: linkRef.trim(),
            targetUserId: linkUserId.trim() || null,
            notes: linkNotes.trim() || null,
          },
          csrf,
        ),
      "Reference link added. Links grant no access to private message content.",
    );
    if (ok) {
      setLinkRef("");
      setLinkUserId("");
      setLinkNotes("");
      await refreshAfterWrite(id);
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    if (!UUID_RE.test(assignee.trim())) {
      setFeedback({ kind: "error", text: "Assignee must be a valid staff user UUID." });
      return;
    }
    const id = detail.incident.id;
    const ok = await run(
      (csrf) =>
        assignCriticalIncident(
          id,
          { assigneeUserId: assignee.trim(), reason: assignReason.trim() },
          csrf,
        ),
      "Incident assignment recorded.",
    );
    if (ok) {
      setAssignee("");
      setAssignReason("");
      await refreshAfterWrite(id);
    }
  }

  async function handleEscalate(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !ensureStepUp()) return;
    const id = detail.incident.id;
    const ok = await run(
      (csrf) =>
        escalateCriticalIncident(
          id,
          { reason: escReason.trim(), newSeverity: escSeverity || undefined },
          csrf,
        ),
      "Incident escalated and timeline updated.",
    );
    if (ok) {
      setEscReason("");
      setEscSeverity("");
      await refreshAfterWrite(id);
    }
  }

  async function handleResolve(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !ensureStepUp()) return;
    if (!window.confirm(`Resolve ${detail.incident.incidentRef}? This is recorded permanently.`)) {
      return;
    }
    const id = detail.incident.id;
    const ok = await run(
      (csrf) => resolveCriticalIncident(id, resolveSummary.trim(), csrf),
      "Incident resolved.",
    );
    if (ok) {
      setResolveSummary("");
      await refreshAfterWrite(id);
    }
  }

  async function handleReopen(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !ensureStepUp()) return;
    const id = detail.incident.id;
    const ok = await run(
      (csrf) => reopenCriticalIncident(id, reopenReason.trim(), csrf),
      "Incident reopened.",
    );
    if (ok) {
      setReopenReason("");
      await refreshAfterWrite(id);
    }
  }

  async function handleLegal(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !ensureStepUp()) return;
    const id = detail.incident.id;
    const ok = await run(
      (csrf) =>
        updateCriticalIncidentLegalStatus(
          id,
          { status: legalStatus, notes: legalNotes.trim() },
          csrf,
        ),
      "Legal reporting status RECORDED. Nothing was submitted to any external party.",
    );
    if (ok) {
      setLegalNotes("");
      await refreshAfterWrite(id);
    }
  }

  if (rbac && !canRead) {
    return (
      <AccessDeniedPanel
        testId="incidents-rbac-denied"
        title="Critical Incidents Access Denied"
        required="incidents.read"
        rbac={rbac}
      />
    );
  }

  const inc = detail?.incident;
  const isResolved = inc?.status === "resolved";

  return (
    <div
      data-testid="incidents-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Critical Safety Incidents</h2>
          <StepUpNotice fresh={Boolean(rbac?.stepUpFresh)} onVerify={openStepUpDialog} />
        </div>
        <div className="admin-panel-body">
          <p style={{ marginTop: 0, fontSize: 12.5 }}>
            Timeline entries are append-only. Legal / external-reporting status is{" "}
            <strong>record-only</strong>: this platform never submits a report to any external
            authority automatically. Linking a conversation grants <strong>no</strong> message
            access — private content still requires an investigation grant (see{" "}
            <a href="/admin/investigations">Conversation Investigations</a>).
          </p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              data-testid="incidents-view-queue"
              className={`admin-btn${view === "queue" ? "" : " admin-btn-secondary"}`}
              onClick={() => setView("queue")}
            >
              Incident Queue
            </button>
            <button
              type="button"
              data-testid="incidents-view-create"
              className={`admin-btn${view === "create" ? "" : " admin-btn-secondary"}`}
              onClick={() => setView("create")}
              disabled={!canCreate}
              title={canCreate ? undefined : "Requires incidents.create"}
            >
              Create Incident
            </button>
          </div>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      {view === "create" && canCreate && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Create Critical Incident</h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={(e) => void handleCreate(e)}
              style={{ display: "grid", gap: 8, maxWidth: 760 }}
            >
              <div className="admin-toolbar">
                <div className="admin-field">
                  <label htmlFor="inc-sev">Severity</label>
                  <select
                    id="inc-sev"
                    className="admin-select"
                    value={cSeverity}
                    onChange={(e) => setCSeverity(e.target.value as IncidentSeverity)}
                  >
                    {INCIDENT_SEVERITY_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="admin-field">
                  <label htmlFor="inc-class">Classification</label>
                  <select
                    id="inc-class"
                    className="admin-select"
                    value={cClass}
                    onChange={(e) => setCClass(e.target.value as IncidentClassification)}
                  >
                    {INCIDENT_CLASSIFICATION_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="admin-field">
                  <label htmlFor="inc-src">Detection Source</label>
                  <select
                    id="inc-src"
                    className="admin-select"
                    value={cSource}
                    onChange={(e) => setCSource(e.target.value)}
                  >
                    {INCIDENT_DETECTION_SOURCE_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="admin-field">
                <label htmlFor="inc-title">Title (3–200 chars)</label>
                <input
                  id="inc-title"
                  className="admin-input"
                  value={cTitle}
                  onChange={(e) => setCTitle(e.target.value)}
                  minLength={3}
                  maxLength={200}
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="inc-summary">
                  Summary (10–4000 chars — no raw private message content)
                </label>
                <textarea
                  id="inc-summary"
                  className="admin-textarea"
                  rows={5}
                  value={cSummary}
                  onChange={(e) => setCSummary(e.target.value)}
                  minLength={10}
                  maxLength={4000}
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="inc-assignee">Assign to staff user UUID (optional)</label>
                <input
                  id="inc-assignee"
                  className="admin-input admin-mono"
                  value={cAssignee}
                  onChange={(e) => setCAssignee(e.target.value)}
                  placeholder="00000000-0000-4000-8000-..."
                />
              </div>
              <div>
                <button type="submit" className="admin-btn" disabled={busy}>
                  Create Incident
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {view === "queue" && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Incident Queue</h3>
            <span className="admin-mono">Total matching: {list?.total ?? "—"}</span>
          </div>
          <div className="admin-panel-body">
            <form
              className="admin-toolbar"
              onSubmit={(e) => {
                e.preventDefault();
                setOffset(0);
                setQApplied(q.trim());
              }}
            >
              <div className="admin-field">
                <label htmlFor="f-status">Status</label>
                <select
                  id="f-status"
                  className="admin-select"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setOffset(0);
                  }}
                >
                  <option value="">All</option>
                  {INCIDENT_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-field">
                <label htmlFor="f-sev">Severity</label>
                <select
                  id="f-sev"
                  className="admin-select"
                  value={severity}
                  onChange={(e) => {
                    setSeverity(e.target.value);
                    setOffset(0);
                  }}
                >
                  <option value="">All</option>
                  {INCIDENT_SEVERITY_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-field">
                <label htmlFor="f-class">Classification</label>
                <select
                  id="f-class"
                  className="admin-select"
                  value={classification}
                  onChange={(e) => {
                    setClassification(e.target.value);
                    setOffset(0);
                  }}
                >
                  <option value="">All</option>
                  {INCIDENT_CLASSIFICATION_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-field">
                <label htmlFor="f-q">Reference / title</label>
                <input
                  id="f-q"
                  className="admin-input"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  maxLength={64}
                  placeholder="INC-2026-..."
                />
              </div>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={unassigned}
                  onChange={(e) => {
                    setUnassigned(e.target.checked);
                    setOffset(0);
                  }}
                />
                Unassigned only
              </label>
              <button type="submit" className="admin-btn">
                Apply
              </button>
            </form>

            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Classification</th>
                    <th>Title</th>
                    <th>Assignee</th>
                    <th>Legal (recorded)</th>
                    <th>Created</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={9}>Loading incidents...</td>
                    </tr>
                  ) : !list || list.items.length === 0 ? (
                    <tr>
                      <td colSpan={9}>No incidents match the current filters.</td>
                    </tr>
                  ) : (
                    list.items.map((i) => (
                      <tr key={i.id}>
                        <td className="admin-mono">{i.incidentRef}</td>
                        <td>
                          <span className={severityBadgeClass(i.severity)}>{i.severity}</span>
                        </td>
                        <td>
                          <span className={statusBadgeClass(i.status)}>{i.status}</span>
                        </td>
                        <td>{i.classification}</td>
                        <td>{i.title}</td>
                        <td className="admin-mono">{shortId(i.assignedToUserId)}</td>
                        <td>
                          <span className="admin-badge admin-badge-muted">
                            {i.legalReporting.status}
                          </span>
                        </td>
                        <td>{fmtDateTime(i.createdAt)}</td>
                        <td>
                          <button
                            type="button"
                            className="admin-btn admin-btn-secondary"
                            onClick={() => void openDetail(i.id)}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {list && list.total > PAGE_SIZE && (
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={offset + PAGE_SIZE >= list.total}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {detail && inc && (
        <div className="admin-panel" data-testid="incident-detail">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              {inc.incidentRef} — {inc.title}
            </h3>
            <span>
              <span className={severityBadgeClass(inc.severity)}>{inc.severity}</span>{" "}
              <span className={statusBadgeClass(inc.status)}>{inc.status}</span>{" "}
              <span className="admin-badge">escalation L{inc.escalationLevel}</span>
            </span>
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0 }}>
              <strong>Classification:</strong> {inc.classification} · <strong>Source:</strong>{" "}
              {inc.detectionSource} · <strong>Assignee:</strong>{" "}
              <span className="admin-mono">{inc.assignedToUserId ?? "unassigned"}</span> ·{" "}
              <strong>Created:</strong> {fmtDateTime(inc.createdAt)}
            </p>
            <p style={{ whiteSpace: "pre-wrap" }}>{inc.summary}</p>
            {inc.resolutionSummary && (
              <div className="admin-banner admin-banner-ok">
                <strong>Resolution ({fmtDateTime(inc.resolvedAt)}):</strong> {inc.resolutionSummary}
              </div>
            )}
            <div className="admin-banner" data-testid="incident-legal-record">
              <strong>Legal / external reporting (record-only):</strong>{" "}
              <span className="admin-badge">{inc.legalReporting.status}</span>{" "}
              <span className="admin-badge admin-badge-muted">
                external submission: {inc.legalReporting.externalSubmission}
              </span>
              {inc.legalReporting.notes && (
                <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>
                  {inc.legalReporting.notes}
                </div>
              )}
            </div>
            <p style={{ fontSize: 12, color: "#4e607b" }}>{detail.investigationAccessNote}</p>

            <h4 style={{ fontSize: 12.5, margin: "12px 0 6px" }}>Timeline (append-only)</h4>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.timeline.length === 0 ? (
                    <tr>
                      <td colSpan={4}>No timeline events.</td>
                    </tr>
                  ) : (
                    detail.timeline.map((t) => (
                      <tr key={t.id}>
                        <td>{fmtDateTime(t.createdAt)}</td>
                        <td>
                          <span className="admin-badge">{t.eventType}</span>
                        </td>
                        <td className="admin-mono">{shortId(t.actorUserId)}</td>
                        <td>
                          {t.body}
                          {t.metadata && Object.keys(t.metadata as object).length > 0 ? (
                            <div className="admin-mono" style={{ fontSize: 11, color: "#4e607b" }}>
                              {JSON.stringify(t.metadata)}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <h4 style={{ fontSize: 12.5, margin: "12px 0 6px" }}>Linked References</h4>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Target Ref</th>
                    <th>User</th>
                    <th>Notes</th>
                    <th>Added</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.links.length === 0 ? (
                    <tr>
                      <td colSpan={5}>No linked references.</td>
                    </tr>
                  ) : (
                    detail.links.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <span className="admin-badge">{l.linkType}</span>
                        </td>
                        <td className="admin-mono">{l.targetRef}</td>
                        <td className="admin-mono">{shortId(l.targetUserId)}</td>
                        <td>{l.notes ?? "—"}</td>
                        <td>{fmtDateTime(l.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <h4 style={{ fontSize: 12.5, margin: "14px 0 6px" }}>Actions</h4>
            <div
              style={{
                display: "grid",
                gap: 14,
                gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              }}
            >
              {canCreate && (
                <form onSubmit={(e) => void handleNote(e)} style={{ display: "grid", gap: 6 }}>
                  <strong style={{ fontSize: 12 }}>Add note</strong>
                  <textarea
                    className="admin-textarea"
                    rows={3}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    maxLength={4000}
                    required
                    placeholder="Operational note (no raw private content)"
                  />
                  <div>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Add Note
                    </button>
                  </div>
                </form>
              )}
              {canCreate && (
                <form onSubmit={(e) => void handleLink(e)} style={{ display: "grid", gap: 6 }}>
                  <strong style={{ fontSize: 12 }}>Link reference</strong>
                  <select
                    className="admin-select"
                    value={linkType}
                    onChange={(e) => setLinkType(e.target.value as IncidentLinkType)}
                  >
                    {INCIDENT_LINK_TYPE_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    className="admin-input admin-mono"
                    value={linkRef}
                    onChange={(e) => setLinkRef(e.target.value)}
                    placeholder="Target reference (case ref, id…)"
                    maxLength={128}
                    required
                  />
                  <input
                    className="admin-input admin-mono"
                    value={linkUserId}
                    onChange={(e) => setLinkUserId(e.target.value)}
                    placeholder="Related user UUID (optional)"
                  />
                  <input
                    className="admin-input"
                    value={linkNotes}
                    onChange={(e) => setLinkNotes(e.target.value)}
                    placeholder="Notes (optional)"
                    maxLength={1000}
                  />
                  <div>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Add Link
                    </button>
                  </div>
                </form>
              )}
              {canAssign && !isResolved && (
                <form onSubmit={(e) => void handleAssign(e)} style={{ display: "grid", gap: 6 }}>
                  <strong style={{ fontSize: 12 }}>Assign / reassign</strong>
                  <input
                    className="admin-input admin-mono"
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                    placeholder="Staff user UUID"
                    required
                  />
                  <input
                    className="admin-input"
                    value={assignReason}
                    onChange={(e) => setAssignReason(e.target.value)}
                    placeholder="Reason (3+ chars)"
                    minLength={3}
                    required
                  />
                  <div>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Assign
                    </button>
                  </div>
                </form>
              )}
              {canEscalate && !isResolved && (
                <form onSubmit={(e) => void handleEscalate(e)} style={{ display: "grid", gap: 6 }}>
                  <strong style={{ fontSize: 12 }}>Escalate (step-up)</strong>
                  <select
                    className="admin-select"
                    value={escSeverity}
                    onChange={(e) => setEscSeverity(e.target.value as "" | IncidentSeverity)}
                  >
                    <option value="">Keep current severity</option>
                    {INCIDENT_SEVERITY_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    className="admin-input"
                    value={escReason}
                    onChange={(e) => setEscReason(e.target.value)}
                    placeholder="Escalation reason (5+ chars)"
                    minLength={5}
                    required
                  />
                  <div>
                    <button type="submit" className="admin-btn admin-btn-danger" disabled={busy}>
                      Escalate
                    </button>
                  </div>
                </form>
              )}
              {canResolve && !isResolved && (
                <form onSubmit={(e) => void handleResolve(e)} style={{ display: "grid", gap: 6 }}>
                  <strong style={{ fontSize: 12 }}>Resolve (step-up)</strong>
                  <textarea
                    className="admin-textarea"
                    rows={3}
                    value={resolveSummary}
                    onChange={(e) => setResolveSummary(e.target.value)}
                    placeholder="Resolution summary (10+ chars)"
                    minLength={10}
                    required
                  />
                  <div>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Resolve Incident
                    </button>
                  </div>
                </form>
              )}
              {canResolve && isResolved && (
                <form onSubmit={(e) => void handleReopen(e)} style={{ display: "grid", gap: 6 }}>
                  <strong style={{ fontSize: 12 }}>Reopen (step-up)</strong>
                  <input
                    className="admin-input"
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Reopen reason (5+ chars)"
                    minLength={5}
                    required
                  />
                  <div>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Reopen Incident
                    </button>
                  </div>
                </form>
              )}
              {canLegal && (
                <form
                  onSubmit={(e) => void handleLegal(e)}
                  style={{ display: "grid", gap: 6 }}
                  data-testid="incident-legal-form"
                >
                  <strong style={{ fontSize: 12 }}>
                    Record legal reporting status (step-up, record-only)
                  </strong>
                  <select
                    className="admin-select"
                    value={legalStatus}
                    onChange={(e) => setLegalStatus(e.target.value as IncidentLegalStatus)}
                  >
                    {INCIDENT_LEGAL_STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <textarea
                    className="admin-textarea"
                    rows={3}
                    value={legalNotes}
                    onChange={(e) => setLegalNotes(e.target.value)}
                    placeholder="Rationale / reference of any report made OUTSIDE this system (10+ chars)"
                    minLength={10}
                    required
                  />
                  <div style={{ fontSize: 11.5, color: "#4e607b" }}>
                    This only records a decision. It never contacts or files with any external body.
                  </div>
                  <div>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Record Legal Status
                    </button>
                  </div>
                </form>
              )}
            </div>
            {!canCreate && !canAssign && !canEscalate && !canResolve && !canLegal && (
              <p style={{ fontSize: 12, color: "#4e607b" }}>
                Your role has read-only access to incidents. Mutations require incidents.create /
                assign / escalate / resolve / legal_status permissions.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminIncidentsPage() {
  return (
    <AdminShell title="Critical Incidents">
      <IncidentsWorkspace />
    </AdminShell>
  );
}
