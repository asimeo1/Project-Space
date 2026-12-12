"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  STAFF_INVITE_ROLE_OPTIONS,
  fetchAdminAccountDetail,
  fetchAdminAccounts,
  forceAccountMfaReenrol,
  inspectSensitiveAccount,
  requireAccountPasswordReset,
  revokeAccountSessions,
} from "../../../lib/admin-api";

type AccountsList = Awaited<ReturnType<typeof fetchAdminAccounts>>;
type AccountDetail = Awaited<ReturnType<typeof fetchAdminAccountDetail>>;
type SensitiveData = Awaited<ReturnType<typeof inspectSensitiveAccount>>;

function AccountsInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [list, setList] = useState<AccountsList | null>(null);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [sensitive, setSensitive] = useState<SensitiveData | null>(null);
  const [caseRef, setCaseRef] = useState("");
  const [accessReason, setAccessReason] = useState("");
  const [revokeReason, setRevokeReason] = useState("");
  const [credReason, setCredReason] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadAccounts = useCallback(async () => {
    setFeedback(null);
    try {
      const res = await fetchAdminAccounts({
        q: q.trim() || undefined,
        status: statusFilter || undefined,
        limit: 25,
        offset,
      });
      setList(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to search accounts.",
      });
    }
  }, [q, statusFilter, offset]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  async function selectAccount(userId: string) {
    setSensitive(null);
    setFeedback(null);
    try {
      const res = await fetchAdminAccountDetail(userId);
      setDetail(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load account detail.",
      });
    }
  }

  async function handleSensitiveInspect(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !rbac?.csrfToken) return;
    setFeedback(null);
    try {
      const res = await inspectSensitiveAccount(
        detail.account.id,
        { caseRef: caseRef.trim(), accessReason: accessReason.trim() },
        rbac.csrfToken,
      );
      setSensitive(res);
      setFeedback({ kind: "ok", text: "Case-scoped sensitive inspection recorded to audit log." });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sensitive inspection denied.";
      if (msg.toLowerCase().includes("step-up")) openStepUpDialog();
      setFeedback({ kind: "error", text: msg });
    }
  }

  async function handleRevokeSessions() {
    if (!detail || !rbac?.csrfToken) return;
    if (revokeReason.trim().length < 5) {
      setFeedback({ kind: "error", text: "Provide a documented reason (at least 5 characters)." });
      return;
    }
    if (!window.confirm(`Revoke ALL active sessions for @${detail.account.username}?`)) return;
    try {
      const res = await revokeAccountSessions(
        detail.account.id,
        revokeReason.trim(),
        rbac.csrfToken,
      );
      setRevokeReason("");
      setFeedback({
        kind: "ok",
        text: `Revoked ${res.revokedSessionsCount} session(s) for @${detail.account.username}.`,
      });
      await selectAccount(detail.account.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to revoke sessions.";
      if (msg.toLowerCase().includes("step-up")) openStepUpDialog();
      setFeedback({ kind: "error", text: msg });
    }
  }

  /** Phase 11 credential actions: both require fresh step-up and a documented reason. */
  async function handleCredentialAction(kind: "password" | "mfa") {
    if (!detail || !rbac?.csrfToken) return;
    if (credReason.trim().length < 5) {
      setFeedback({ kind: "error", text: "Provide a documented reason (at least 5 characters)." });
      return;
    }
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      setFeedback({ kind: "error", text: "Fresh step-up MFA is required for credential actions." });
      return;
    }
    const prompt =
      kind === "password"
        ? `Require a password reset for @${detail.account.username}? All sessions are revoked and a single-use recovery email is queued to the local outbox.`
        : `Force MFA re-enrolment for staff account @${detail.account.username}? All sessions, factors, recovery codes and investigation grants are revoked.`;
    if (!window.confirm(prompt)) return;
    try {
      if (kind === "password") {
        const res = await requireAccountPasswordReset(
          detail.account.id,
          credReason.trim(),
          rbac.csrfToken,
        );
        setFeedback({
          kind: "ok",
          text: `Password reset required for @${detail.account.username}: ${res.sessionsRevoked} session(s) revoked, recovery email queued (local outbox).`,
        });
      } else {
        const res = await forceAccountMfaReenrol(
          detail.account.id,
          credReason.trim(),
          rbac.csrfToken,
        );
        setFeedback({
          kind: "ok",
          text: `MFA re-enrolment forced for @${detail.account.username}: ${res.sessionsRevoked} session(s), ${res.factorsRevoked} factor(s) and ${res.recoveryCodesInvalidated} recovery code(s) revoked.`,
        });
      }
      setCredReason("");
      await selectAccount(detail.account.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Credential action failed.";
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
          <h2 className="admin-panel-title">Account Directory Search (Bounded &amp; Paginated)</h2>
          <span className="admin-mono">Total matching: {list?.total ?? 0}</span>
        </div>
        <div className="admin-panel-body">
          <form
            className="admin-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setOffset(0);
              void loadAccounts();
            }}
          >
            <div className="admin-field">
              <label htmlFor="acc-search">Username / Public ID / Display Name</label>
              <input
                id="acc-search"
                className="admin-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search..."
              />
            </div>
            <div className="admin-field">
              <label htmlFor="acc-status">Account Status</label>
              <select
                id="acc-status"
                className="admin-select"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">All statuses</option>
                <option value="active">active</option>
                <option value="restricted">restricted</option>
                <option value="suspended">suspended</option>
                <option value="terminated">terminated</option>
                <option value="pending_verification">pending_verification</option>
                <option value="age_restricted">age_restricted</option>
              </select>
            </div>
            <button type="submit" className="admin-btn">
              Search
            </button>
          </form>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Public ID</th>
                  <th>Username</th>
                  <th>Status</th>
                  <th>Verified</th>
                  <th>Active Restrictions</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {!list || list.items.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No matching accounts found.</td>
                  </tr>
                ) : (
                  list.items.map((u) => (
                    <tr key={u.id}>
                      <td className="admin-mono">{u.publicAccountId}</td>
                      <td>
                        <strong>@{u.username}</strong>
                        {u.isStaffAccount && (
                          <>
                            {" "}
                            <span className="admin-badge">STAFF</span>
                          </>
                        )}
                      </td>
                      <td>
                        <span className="admin-badge">{u.accountStatus}</span>
                      </td>
                      <td>{u.emailVerified ? "Yes" : "No"}</td>
                      <td>{u.activeEnforcementsCount}</td>
                      <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-secondary"
                          onClick={() => void selectAccount(u.id)}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {list && list.total > 25 && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - 25))}
              >
                Previous
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={offset + 25 >= list.total}
                onClick={() => setOffset(offset + 25)}
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>

      {detail && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">
              Account Detail: @{detail.account.username} ({detail.account.publicAccountId})
            </h2>
            <span className="admin-mono">UUID: {detail.account.id}</span>
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0 }}>
              <strong>Status:</strong>{" "}
              <span className="admin-badge">{detail.account.accountStatus}</span> ·{" "}
              <strong>Derived:</strong>{" "}
              <span className="admin-badge">
                {detail.effectiveRestrictions.derivedAccountStatus}
              </span>{" "}
              · <strong>MFA Enrolled:</strong> {detail.securitySummary.mfaEnrolled ? "Yes" : "No"} ·{" "}
              <strong>Active Sessions:</strong> {detail.securitySummary.activeSessionCount} ·{" "}
              <strong>Age Eligibility:</strong>{" "}
              {detail.ageSummary
                ? `${detail.ageSummary.ageEligibility} (DOB hidden)`
                : "Not recorded"}
            </p>
            <p style={{ fontSize: 12, color: "#4e607b" }}>{detail.sensitiveDataNote}</p>

            <div className="admin-toolbar">
              <div className="admin-field" style={{ flex: 1, minWidth: 220 }}>
                <label htmlFor="revoke-reason">
                  Revoke All Active Sessions (Documented Reason)
                </label>
                <input
                  id="revoke-reason"
                  className="admin-input"
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Security incident or account compromise reason..."
                />
              </div>
              <button
                type="button"
                className="admin-btn admin-btn-danger"
                onClick={() => void handleRevokeSessions()}
              >
                Revoke Sessions
              </button>
            </div>

            <h3 style={{ fontSize: 12.5, margin: "12px 0 6px" }}>
              Progression &amp; Entitlement Summary (Read-Only)
            </h3>
            <div className="admin-table-wrap" data-testid="account-phase11-summaries">
              <table className="admin-table">
                <tbody>
                  <tr>
                    <th style={{ width: 200 }}>Progression</th>
                    <td>
                      {detail.progressionSummary ? (
                        <>
                          Level {detail.progressionSummary.currentLevel} ·{" "}
                          {detail.progressionSummary.totalXp.toLocaleString("en-US")} XP · rank{" "}
                          {detail.progressionSummary.currentRankKey ?? "none"} ·{" "}
                          {detail.progressionSummary.achievementsEarnedCount} achievement(s) ·{" "}
                          {detail.progressionSummary.leaderboardExcluded
                            ? "excluded from leaderboards"
                            : "leaderboard eligible"}
                        </>
                      ) : (
                        <span className="admin-badge admin-badge-muted">
                          No progression record exists for this account
                        </span>
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th>Entitlements</th>
                    <td>
                      {!detail.entitlementSummary ? (
                        <span className="admin-badge admin-badge-muted">Unavailable</span>
                      ) : !detail.entitlementSummary.authorized ? (
                        <span className="admin-badge admin-badge-muted">
                          Restricted — requires billing / finance read access
                        </span>
                      ) : detail.entitlementSummary.grants.length === 0 ? (
                        <span>No entitlement grants recorded.</span>
                      ) : (
                        <>
                          <div>
                            <strong>Active:</strong>{" "}
                            {detail.entitlementSummary.activeEntitlementKeys.length === 0
                              ? "none"
                              : detail.entitlementSummary.activeEntitlementKeys.join(", ")}
                          </div>
                          <ul style={{ margin: "4px 0 0 16px", padding: 0, fontSize: 12 }}>
                            {detail.entitlementSummary.grants.map((g, i) => (
                              <li key={`${g.entitlementKey}-${g.grantedAt}-${i}`}>
                                {g.entitlementKey} · {g.grantCategory}
                                {g.isComplimentary ? " (complimentary)" : ""} · {g.status} ·{" "}
                                {new Date(g.grantedAt).toLocaleDateString()}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3 style={{ fontSize: 12.5, margin: "12px 0 6px" }}>
              Credential Actions (Step-Up MFA + Documented Reason)
            </h3>
            <div className="admin-toolbar" data-testid="account-credential-actions">
              <div className="admin-field" style={{ flex: 1, minWidth: 240 }}>
                <label htmlFor="cred-reason">Reason (recorded in audit log)</label>
                <input
                  id="cred-reason"
                  className="admin-input"
                  value={credReason}
                  onChange={(e) => setCredReason(e.target.value)}
                  placeholder="Why is a credential reset or MFA re-enrolment required..."
                />
              </div>
              {rbac?.permissions.includes("users.password.require_reset") && (
                <button
                  type="button"
                  className="admin-btn admin-btn-danger"
                  data-testid="require-password-reset-btn"
                  onClick={() => void handleCredentialAction("password")}
                >
                  Require Password Reset
                </button>
              )}
              {rbac?.permissions.includes("staff.roles.assign") &&
                detail.securitySummary.roles.some((r) =>
                  (STAFF_INVITE_ROLE_OPTIONS as readonly string[]).includes(r.roleKey),
                ) && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-danger"
                    data-testid="force-mfa-reenrol-btn"
                    onClick={() => void handleCredentialAction("mfa")}
                  >
                    Force MFA Re-Enrol (Staff)
                  </button>
                )}
            </div>
            <p style={{ fontSize: 11.5, color: "#4e607b", marginTop: 0 }}>
              Neither action reveals or sets a password. Password reset revokes all sessions and
              queues a single-use recovery email to the local outbox; MFA re-enrolment applies only
              to staff accounts of lower rank and blocks staff access until re-enrolled. The API
              refuses self-targeting.
            </p>

            <h3 style={{ fontSize: 12.5, margin: "12px 0 6px" }}>Enforcement History</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Decision Ref</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Category</th>
                    <th>Reason</th>
                    <th>Ends At</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.enforcementHistory.length === 0 ? (
                    <tr>
                      <td colSpan={6}>No enforcement actions recorded.</td>
                    </tr>
                  ) : (
                    detail.enforcementHistory.map((e) => (
                      <tr key={e.id}>
                        <td className="admin-mono">{e.decisionRef}</td>
                        <td>{e.enforcementType}</td>
                        <td>
                          <span className="admin-badge">{e.status}</span>
                        </td>
                        <td>{e.violationCategory}</td>
                        <td>{e.policyReason}</td>
                        <td>{e.endsAt ? new Date(e.endsAt).toLocaleString() : "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <h3 style={{ fontSize: 12.5, margin: "14px 0 6px" }}>
              Case-Scoped Sensitive Inspection (PII &amp; Age State — Step-Up + Active Grant
              Required)
            </h3>
            <form className="admin-toolbar" onSubmit={handleSensitiveInspect}>
              <div className="admin-field">
                <label htmlFor="sens-case">Case Reference</label>
                <input
                  id="sens-case"
                  className="admin-input"
                  value={caseRef}
                  onChange={(e) => setCaseRef(e.target.value)}
                  placeholder="CASE-2026-..."
                  required
                />
              </div>
              <div className="admin-field" style={{ flex: 1, minWidth: 240 }}>
                <label htmlFor="sens-reason">Documented Investigation Purpose (10+ chars)</label>
                <input
                  id="sens-reason"
                  className="admin-input"
                  value={accessReason}
                  onChange={(e) => setAccessReason(e.target.value)}
                  placeholder="Why PII/DOB verification is required for this case..."
                  required
                />
              </div>
              <button type="submit" className="admin-btn">
                Inspect Sensitive Data (Audited)
              </button>
            </form>

            {sensitive && (
              <div className="admin-banner">
                <strong>Audited Sensitive View ({sensitive.caseRef}):</strong> Email:{" "}
                <span className="admin-mono">{sensitive.account.primaryEmail ?? "—"}</span> · DOB:{" "}
                <span className="admin-mono">{sensitive.account.ageState?.dateOfBirth ?? "—"}</span>{" "}
                · Assurance: {sensitive.account.ageState?.ageAssuranceStatus ?? "—"}
                <div style={{ fontSize: 11.5, marginTop: 4, color: "#4e607b" }}>
                  {sensitive.excludedSecretsNotice}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export default function AdminAccountsPage() {
  return (
    <AdminShell title="Accounts Management">
      <AccountsInner />
    </AdminShell>
  );
}
