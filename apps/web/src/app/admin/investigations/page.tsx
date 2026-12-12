"use client";

import { useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  StepUpNotice,
  UUID_RE,
  fmtDateTime,
  hasPermission,
  useAdminAction,
} from "../../../components/admin/phase11-ui";
import {
  createInvestigationGrant,
  inspectInvestigationConversation,
  revokeInvestigationGrant,
  type InvestigationContextResponse,
} from "../../../lib/admin-api";

const CASE_REF_RE = /^[A-Za-z0-9._:-]{3,64}$/;

interface GrantContext {
  grantId: string;
  caseRef: string;
  conversationId: string;
  purpose: string;
}

function InvestigationsWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, setFeedback, run, busy } = useAdminAction();

  // Required grant context — nothing can be loaded until this is complete and valid.
  const [grantId, setGrantId] = useState("");
  const [caseRef, setCaseRef] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [anchorMessageId, setAnchorMessageId] = useState("");
  const [context, setContext] = useState<GrantContext | null>(null);
  const [loaded, setLoaded] = useState<InvestigationContextResponse | null>(null);

  // Approver-only grant issuance / revocation
  const [gGrantee, setGGrantee] = useState("");
  const [gTarget, setGTarget] = useState("");
  const [gCaseRef, setGCaseRef] = useState("");
  const [gConversation, setGConversation] = useState("");
  const [gPurpose, setGPurpose] = useState("");
  const [gTtl, setGTtl] = useState("60");
  const [revokeId, setRevokeId] = useState("");
  const [issued, setIssued] = useState<{ id: string; expiresAt: string } | null>(null);

  const canInspect = hasPermission(rbac, "investigations.conversation");
  const canManageGrants = hasPermission(rbac, "incidents.manage");

  function handleSetContext(e: React.FormEvent) {
    e.preventDefault();
    setLoaded(null);
    const next: GrantContext = {
      grantId: grantId.trim(),
      caseRef: caseRef.trim(),
      conversationId: conversationId.trim(),
      purpose: purpose.trim(),
    };
    if (!UUID_RE.test(next.grantId)) {
      return setFeedback({ kind: "error", text: "Grant ID must be a valid UUID." });
    }
    if (!CASE_REF_RE.test(next.caseRef)) {
      return setFeedback({
        kind: "error",
        text: "Case reference must be 3–64 characters of letters, digits, . _ : -",
      });
    }
    if (!UUID_RE.test(next.conversationId)) {
      return setFeedback({ kind: "error", text: "Conversation ID must be a valid UUID." });
    }
    if (next.purpose.length < 10) {
      return setFeedback({
        kind: "error",
        text: "A documented investigation purpose of at least 10 characters is required.",
      });
    }
    if (anchorMessageId.trim() && !UUID_RE.test(anchorMessageId.trim())) {
      return setFeedback({ kind: "error", text: "Anchor message ID must be a valid UUID." });
    }
    setContext(next);
    setFeedback({
      kind: "ok",
      text: "Grant context set locally. Nothing has been read yet — loading requires fresh step-up MFA and an active grant.",
    });
  }

  function handleClear() {
    setContext(null);
    setLoaded(null);
    setFeedback(null);
  }

  async function handleLoad() {
    if (!context) return;
    if (!rbac?.stepUpFresh) {
      openStepUpDialog();
      setFeedback({
        kind: "error",
        text: "Fresh step-up MFA is required before conversation context can be read.",
      });
      return;
    }
    setLoaded(null);
    const res = await run(
      (csrf) =>
        inspectInvestigationConversation(
          context.conversationId,
          {
            grantId: context.grantId,
            anchorMessageId: anchorMessageId.trim() || undefined,
            reason: context.purpose,
          },
          csrf,
        ),
      "Scoped context loaded. This read was recorded in immutable evidence access history.",
    );
    if (res) {
      setLoaded(res);
      if (res.grant.caseRef !== context.caseRef) {
        setFeedback({
          kind: "error",
          text: `Warning: the grant is bound to case ${res.grant.caseRef}, which differs from the case reference you entered (${context.caseRef}). Confirm you are working under the correct case.`,
        });
      }
    }
  }

  async function handleIssueGrant(e: React.FormEvent) {
    e.preventDefault();
    for (const [label, v] of [
      ["Grantee", gGrantee],
      ["Target user", gTarget],
      ["Conversation", gConversation],
    ] as const) {
      if (!UUID_RE.test(v.trim())) {
        return setFeedback({ kind: "error", text: `${label} must be a valid UUID.` });
      }
    }
    if (!CASE_REF_RE.test(gCaseRef.trim())) {
      return setFeedback({ kind: "error", text: "Case reference format is invalid." });
    }
    const res = await run(
      (csrf) =>
        createInvestigationGrant(
          {
            caseRef: gCaseRef.trim(),
            granteeUserId: gGrantee.trim(),
            targetUserId: gTarget.trim(),
            targetConversationId: gConversation.trim(),
            resourceScope: "private_messages",
            purpose: gPurpose.trim(),
            ttlMinutes: Number(gTtl),
          },
          csrf,
        ),
      (r) =>
        `Grant ${r.id} issued, expiring ${fmtDateTime(r.expiresAt)}. The grantee (not you) must use it.`,
    );
    if (res) {
      setIssued(res);
      setGPurpose("");
    }
  }

  async function handleRevokeGrant(e: React.FormEvent) {
    e.preventDefault();
    if (!UUID_RE.test(revokeId.trim())) {
      return setFeedback({ kind: "error", text: "Grant ID must be a valid UUID." });
    }
    if (!window.confirm("Revoke this investigation grant immediately?")) return;
    const ok = await run(
      (csrf) => revokeInvestigationGrant(revokeId.trim(), csrf),
      "Investigation grant revoked.",
    );
    if (ok) setRevokeId("");
  }

  if (rbac && !canInspect && !canManageGrants) {
    return (
      <AccessDeniedPanel
        testId="investigations-rbac-denied"
        title="Conversation Investigations Access Denied"
        required="investigations.conversation or incidents.manage"
        rbac={rbac}
      />
    );
  }

  return (
    <div
      data-testid="investigations-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Conversation Investigation Workspace</h2>
          <StepUpNotice fresh={Boolean(rbac?.stepUpFresh)} onVerify={openStepUpDialog} />
        </div>
        <div className="admin-panel-body">
          <div
            className="admin-banner admin-banner-error"
            data-testid="investigations-policy-notice"
          >
            <strong>Staff status alone is never enough</strong> — not even for an Owner. Reading any
            private conversation requires <em>all</em> of: the{" "}
            <code>investigations.conversation</code> permission, fresh step-up MFA, an active{" "}
            <code>private_messages</code> investigation grant bound to <em>this</em> conversation
            and issued by an independent approver, and an active moderation case.
          </div>
          <ul style={{ fontSize: 12.5, margin: "8px 0 0 18px", padding: 0 }}>
            <li>
              <strong>Access history notice:</strong> every successful or failed read is written to
              immutable <code>evidence_access_history</code> and the audit log with your identity,
              grant, case and stated purpose. Reads are visible to auditors.
            </li>
            <li>
              Only a bounded window (anchor ±10, at most ~21 messages) is returned per request.
            </li>
            <li>There is no bulk export, download, or full-inbox browsing in this workspace.</li>
          </ul>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      {canInspect && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">1. Investigation Grant Context (required)</h3>
            {context ? (
              <span className="admin-badge admin-badge-ok">Context set</span>
            ) : (
              <span className="admin-badge admin-badge-warn">Context required</span>
            )}
          </div>
          <div className="admin-panel-body">
            <form onSubmit={handleSetContext} style={{ display: "grid", gap: 8, maxWidth: 760 }}>
              <div className="admin-field">
                <label htmlFor="inv-grant">Investigation Grant ID</label>
                <input
                  id="inv-grant"
                  className="admin-input admin-mono"
                  value={grantId}
                  onChange={(e) => setGrantId(e.target.value)}
                  placeholder="Grant UUID issued to you by an approver"
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="inv-case">Case Reference</label>
                <input
                  id="inv-case"
                  className="admin-input admin-mono"
                  value={caseRef}
                  onChange={(e) => setCaseRef(e.target.value)}
                  placeholder="CASE-2026-..."
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="inv-conv">Conversation ID</label>
                <input
                  id="inv-conv"
                  className="admin-input admin-mono"
                  value={conversationId}
                  onChange={(e) => setConversationId(e.target.value)}
                  placeholder="Conversation UUID bound to the grant"
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="inv-purpose">
                  Documented Purpose (10+ chars; stored in the access audit)
                </label>
                <textarea
                  id="inv-purpose"
                  className="admin-textarea"
                  rows={3}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  minLength={10}
                  required
                />
              </div>
              <div className="admin-field">
                <label htmlFor="inv-anchor">Anchor Message ID (optional)</label>
                <input
                  id="inv-anchor"
                  className="admin-input admin-mono"
                  value={anchorMessageId}
                  onChange={(e) => setAnchorMessageId(e.target.value)}
                  placeholder="Message UUID to center the ±10 window"
                />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="submit"
                  className="admin-btn admin-btn-secondary"
                  data-testid="investigation-set-context"
                >
                  Set Grant Context
                </button>
                {context && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    onClick={handleClear}
                  >
                    Clear Context &amp; Loaded Data
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {canInspect && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">2. Load Scoped Conversation Context (audited)</h3>
          </div>
          <div className="admin-panel-body">
            {!context ? (
              <p style={{ margin: 0 }}>Set a complete grant context above to enable loading.</p>
            ) : (
              <>
                <p style={{ marginTop: 0, fontSize: 12.5 }}>
                  Case <code>{context.caseRef}</code> · Grant <code>{context.grantId}</code> ·
                  Conversation <code>{context.conversationId}</code>. Loading will be logged under
                  your account.
                </p>
                <button
                  type="button"
                  className="admin-btn"
                  data-testid="investigation-load-context"
                  disabled={busy}
                  onClick={() => void handleLoad()}
                >
                  Load Scoped Context (Step-Up + Audit)
                </button>
              </>
            )}

            {loaded && (
              <div style={{ marginTop: 12 }} data-testid="investigation-loaded-context">
                <div className="admin-banner">
                  Conversation <span className="admin-mono">{loaded.conversation.id}</span> (
                  {loaded.conversation.type}, {loaded.conversation.status}) · window seq{" "}
                  {loaded.window.minSeq}–{loaded.window.maxSeq} · grant expires{" "}
                  {fmtDateTime(loaded.grant.expiresAt)}
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Seq</th>
                        <th>Sender</th>
                        <th>Status</th>
                        <th>Hold</th>
                        <th>Sent</th>
                        <th>Body (plain text)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(loaded.messages ?? []).length === 0 ? (
                        <tr>
                          <td colSpan={6}>No messages in the permitted window.</td>
                        </tr>
                      ) : (
                        (loaded.messages ?? []).map((m) => (
                          <tr key={m.id}>
                            <td>{m.seq}</td>
                            <td>{m.senderUsername ? `@${m.senderUsername}` : m.senderUserId}</td>
                            <td>
                              <span className="admin-badge">{m.status}</span>
                            </td>
                            <td>{m.legalHold ? "Yes" : "No"}</td>
                            <td>{fmtDateTime(m.createdAt)}</td>
                            <td style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                              {m.body ?? "[no body available]"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <p style={{ fontSize: 11.5, color: "#4e607b" }}>
                  This view is not exportable. Data is held only in this page&apos;s memory — clear
                  it when finished.
                </p>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => setLoaded(null)}
                >
                  Discard Loaded Messages
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {canManageGrants && (
        <div className="admin-panel" data-testid="investigation-grant-admin">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Approver: Issue / Revoke Investigation Grants</h3>
            <span className="admin-badge">incidents.manage · Step-Up</span>
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0, fontSize: 12.5 }}>
              Separation of duties: the grantee must be a <strong>different</strong> staff member
              than you, and the case must be active. Grants are short-lived and bound to one
              conversation.
            </p>
            <form
              onSubmit={(e) => void handleIssueGrant(e)}
              style={{ display: "grid", gap: 8, maxWidth: 760 }}
            >
              <input
                className="admin-input admin-mono"
                placeholder="Grantee staff user UUID"
                value={gGrantee}
                onChange={(e) => setGGrantee(e.target.value)}
                required
              />
              <input
                className="admin-input admin-mono"
                placeholder="Target (subject) user UUID"
                value={gTarget}
                onChange={(e) => setGTarget(e.target.value)}
                required
              />
              <input
                className="admin-input admin-mono"
                placeholder="Case reference"
                value={gCaseRef}
                onChange={(e) => setGCaseRef(e.target.value)}
                required
              />
              <input
                className="admin-input admin-mono"
                placeholder="Conversation UUID"
                value={gConversation}
                onChange={(e) => setGConversation(e.target.value)}
                required
              />
              <textarea
                className="admin-textarea"
                rows={2}
                placeholder="Purpose (10+ chars)"
                value={gPurpose}
                onChange={(e) => setGPurpose(e.target.value)}
                minLength={10}
                required
              />
              <div className="admin-field" style={{ maxWidth: 200 }}>
                <label htmlFor="g-ttl">TTL minutes (5–1440)</label>
                <input
                  id="g-ttl"
                  className="admin-input"
                  type="number"
                  min={5}
                  max={1440}
                  value={gTtl}
                  onChange={(e) => setGTtl(e.target.value)}
                  required
                />
              </div>
              <div>
                <button type="submit" className="admin-btn" disabled={busy}>
                  Issue Grant
                </button>
              </div>
            </form>
            {issued && (
              <div className="admin-banner" style={{ marginTop: 8 }}>
                Issued grant <span className="admin-mono">{issued.id}</span> · expires{" "}
                {fmtDateTime(issued.expiresAt)}
              </div>
            )}
            <form
              onSubmit={(e) => void handleRevokeGrant(e)}
              className="admin-toolbar"
              style={{ marginTop: 12 }}
            >
              <div className="admin-field" style={{ minWidth: 320 }}>
                <label htmlFor="rv-grant">Revoke grant ID</label>
                <input
                  id="rv-grant"
                  className="admin-input admin-mono"
                  value={revokeId}
                  onChange={(e) => setRevokeId(e.target.value)}
                  placeholder="Grant UUID"
                />
              </div>
              <button type="submit" className="admin-btn admin-btn-danger" disabled={busy}>
                Revoke Grant
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminInvestigationsPage() {
  return (
    <AdminShell title="Conversation Investigations">
      <InvestigationsWorkspace />
    </AdminShell>
  );
}
