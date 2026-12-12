"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  STAFF_INVITE_ROLE_OPTIONS,
  assignStaffRole,
  createStaffInvite,
  fetchAdminStaff,
  fetchRbacCatalogue,
  fetchStaffInvites,
  fetchStaffRoleHistory,
  isStepUpRequiredError,
  revokeStaffInvite,
  revokeStaffRole,
  type StaffInviteRow,
} from "../../../lib/admin-api";

type StaffList = Awaited<ReturnType<typeof fetchAdminStaff>>;
type Catalogue = Awaited<ReturnType<typeof fetchRbacCatalogue>>;
type RoleHistory = Awaited<ReturnType<typeof fetchStaffRoleHistory>>;

function StaffInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [staff, setStaff] = useState<StaffList | null>(null);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [history, setHistory] = useState<RoleHistory | null>(null);
  const [targetUserId, setTargetUserId] = useState("");
  const [roleKey, setRoleKey] = useState("moderator");
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // Phase 11 staff invitations
  const [invites, setInvites] = useState<StaffInviteRow[] | null>(null);
  const [invStatus, setInvStatus] = useState<"pending" | "all">("pending");
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState<string>("moderator");
  const [invTtl, setInvTtl] = useState("24");
  const [invReason, setInvReason] = useState("");
  const [issuedToken, setIssuedToken] = useState<{
    email: string;
    roleKey: string;
    expiresAt: string;
    token: string;
  } | null>(null);
  const canInvite = rbac?.permissions.includes("staff.invite") ?? false;
  const stepUpFresh = Boolean(rbac?.stepUpFresh);

  const loadAll = useCallback(async () => {
    try {
      const [s, c, h] = await Promise.all([
        fetchAdminStaff(),
        fetchRbacCatalogue(),
        fetchStaffRoleHistory(),
      ]);
      setStaff(s);
      setCatalogue(c);
      setHistory(h);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load staff & RBAC data.",
      });
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Listing invites requires step-up server-side, so only request it once verified.
  const loadInvites = useCallback(async () => {
    try {
      setInvites((await fetchStaffInvites(invStatus)).items);
    } catch (err) {
      setInvites(null);
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load staff invitations.",
      });
    }
  }, [invStatus]);

  useEffect(() => {
    if (canInvite && stepUpFresh) void loadInvites();
  }, [canInvite, stepUpFresh, loadInvites]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setFeedback(null);
    setIssuedToken(null);
    try {
      const res = await createStaffInvite(
        {
          email: invEmail.trim(),
          roleKey: invRole,
          ttlHours: Number(invTtl) || undefined,
          reason: invReason.trim(),
        },
        rbac.csrfToken,
      );
      setIssuedToken({
        email: res.emailNormalized,
        roleKey: res.roleKey,
        expiresAt: res.expiresAt,
        token: res.inviteToken,
      });
      setInvEmail("");
      setInvReason("");
      setFeedback({
        kind: "ok",
        text: "Invitation created. Copy the one-time token now; it cannot be shown again.",
      });
      await loadInvites();
    } catch (err) {
      if (isStepUpRequiredError(err)) openStepUpDialog();
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Invitation could not be created.",
      });
    }
  }

  async function handleRevokeInvite(inv: StaffInviteRow) {
    if (!rbac?.csrfToken) return;
    const why = window.prompt(
      `Documented reason for revoking the invitation to ${inv.emailNormalized} (min 5 chars):`,
    );
    if (!why || why.trim().length < 5) return;
    setFeedback(null);
    try {
      await revokeStaffInvite(inv.id, why.trim(), rbac.csrfToken);
      setFeedback({ kind: "ok", text: "Invitation revoked." });
      await loadInvites();
    } catch (err) {
      if (isStepUpRequiredError(err)) openStepUpDialog();
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Invitation could not be revoked.",
      });
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    if (!window.confirm(`Assign role "${roleKey}" to user ${targetUserId}?`)) return;
    setFeedback(null);
    try {
      await assignStaffRole(
        { targetUserId: targetUserId.trim(), roleKey, reason: reason.trim() },
        rbac.csrfToken,
      );
      setReason("");
      setFeedback({ kind: "ok", text: `Assigned role "${roleKey}" and recorded audit trail.` });
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Role assignment denied.";
      if (msg.toLowerCase().includes("step-up")) openStepUpDialog();
      setFeedback({ kind: "error", text: msg });
    }
  }

  async function handleRevoke(uid: string, rKey: string) {
    if (!rbac?.csrfToken) return;
    const revReason = window.prompt(
      `Documented reason for revoking role "${rKey}" from user ${uid} (min 5 chars):`,
    );
    if (!revReason || revReason.trim().length < 5) return;
    if (
      !window.confirm(`Confirm revoking "${rKey}"? Active staff sessions & grants will be revoked.`)
    ) {
      return;
    }
    setFeedback(null);
    try {
      await revokeStaffRole(
        { targetUserId: uid, roleKey: rKey, reason: revReason.trim() },
        rbac.csrfToken,
      );
      setFeedback({
        kind: "ok",
        text: `Revoked role "${rKey}" and invalidated active staff sessions.`,
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Role revocation denied.";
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
          <h2 className="admin-panel-title">Active Staff Accounts (MFA Secrets Never Exposed)</h2>
          <span className="admin-mono">Total staff: {staff?.total ?? 0}</span>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>User UUID</th>
                  <th>Active Staff Roles</th>
                  <th>MFA Verified</th>
                  <th>Active Sessions</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!staff || staff.items.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No active staff records loaded.</td>
                  </tr>
                ) : (
                  staff.items.map((s) => (
                    <tr key={s.userId}>
                      <td>
                        <strong>@{s.username}</strong>
                      </td>
                      <td className="admin-mono">{s.userId}</td>
                      <td>
                        {s.roles.map((r) => (
                          <span key={r.roleKey} className="admin-badge" style={{ marginRight: 4 }}>
                            {r.roleKey}
                          </span>
                        ))}
                      </td>
                      <td>
                        <span
                          className={`admin-badge ${
                            s.mfaVerified ? "admin-badge-ok" : "admin-badge-danger"
                          }`}
                        >
                          {s.mfaVerified ? "Verified" : "Unverified"}
                        </span>
                      </td>
                      <td>{s.activeSessionsCount}</td>
                      <td>
                        {s.roles.map((r) => (
                          <button
                            key={r.roleKey}
                            type="button"
                            className="admin-btn admin-btn-danger"
                            style={{ marginRight: 4 }}
                            onClick={() => void handleRevoke(s.userId, r.roleKey)}
                          >
                            Revoke {r.roleKey}
                          </button>
                        ))}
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
          <h2 className="admin-panel-title">
            Assign Staff Role (Step-Up MFA &amp; Hierarchy Enforced)
          </h2>
        </div>
        <div className="admin-panel-body">
          <form className="admin-toolbar" onSubmit={handleAssign}>
            <div className="admin-field" style={{ minWidth: 260 }}>
              <label htmlFor="role-uid">Target User UUID</label>
              <input
                id="role-uid"
                className="admin-input admin-mono"
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                placeholder="00000000-0000-4000-8000-..."
                required
              />
            </div>
            <div className="admin-field">
              <label htmlFor="role-key">Role</label>
              <select
                id="role-key"
                className="admin-select"
                value={roleKey}
                onChange={(e) => setRoleKey(e.target.value)}
              >
                {(catalogue?.roles ?? []).map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name} ({r.key})
                  </option>
                ))}
              </select>
            </div>
            <div className="admin-field" style={{ flex: 1, minWidth: 220 }}>
              <label htmlFor="role-reason">Documented Reason</label>
              <input
                id="role-reason"
                className="admin-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Operational justification..."
                required
              />
            </div>
            <button type="submit" className="admin-btn">
              Assign Role
            </button>
          </form>
        </div>
      </div>

      {canInvite && (
        <div className="admin-panel" data-testid="staff-invites-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">Staff Invitations (Step-Up Required)</h2>
            <span className={`admin-badge ${stepUpFresh ? "admin-badge-ok" : "admin-badge-warn"}`}>
              Step-Up MFA: {stepUpFresh ? "Fresh" : "Needed"}
            </span>
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0, fontSize: 12.5 }}>
              Invitations are single-use, expire within 72 hours, and are bound by role hierarchy
              (you cannot invite an equal or higher role). The token is shown <strong>once</strong>{" "}
              for manual hand-off and is stored only as a hash. Accepting an invitation never grants
              a role or sets a password — the invitee must enrol MFA, then an authorised staff
              member assigns the role above.
            </p>

            {!stepUpFresh ? (
              <div className="admin-banner admin-banner-error">
                Invitation actions require fresh step-up MFA.{" "}
                <button type="button" className="admin-btn" onClick={openStepUpDialog}>
                  Verify Step-Up MFA
                </button>
              </div>
            ) : (
              <>
                <form className="admin-toolbar" onSubmit={(e) => void handleCreateInvite(e)}>
                  <div className="admin-field" style={{ minWidth: 240 }}>
                    <label htmlFor="inv-email">Invitee Email</label>
                    <input
                      id="inv-email"
                      type="email"
                      className="admin-input"
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="admin-field">
                    <label htmlFor="inv-role">Role</label>
                    <select
                      id="inv-role"
                      className="admin-select"
                      value={invRole}
                      onChange={(e) => setInvRole(e.target.value)}
                    >
                      {STAFF_INVITE_ROLE_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field">
                    <label htmlFor="inv-ttl">TTL hours (1–72)</label>
                    <input
                      id="inv-ttl"
                      type="number"
                      min={1}
                      max={72}
                      className="admin-input"
                      style={{ width: 90 }}
                      value={invTtl}
                      onChange={(e) => setInvTtl(e.target.value)}
                    />
                  </div>
                  <div className="admin-field" style={{ flex: 1, minWidth: 220 }}>
                    <label htmlFor="inv-reason">Documented Reason</label>
                    <input
                      id="inv-reason"
                      className="admin-input"
                      value={invReason}
                      onChange={(e) => setInvReason(e.target.value)}
                      minLength={5}
                      maxLength={500}
                      required
                    />
                  </div>
                  <button type="submit" className="admin-btn">
                    Create Invitation
                  </button>
                </form>

                {issuedToken && (
                  <div className="admin-banner admin-banner-ok" data-testid="staff-invite-token">
                    <strong>
                      One-time token for {issuedToken.email} ({issuedToken.roleKey}), expires{" "}
                      {new Date(issuedToken.expiresAt).toLocaleString()}:
                    </strong>
                    <div className="admin-mono" style={{ wordBreak: "break-all", margin: "4px 0" }}>
                      {issuedToken.token}
                    </div>
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      onClick={() => setIssuedToken(null)}
                    >
                      I have handed it off — hide token
                    </button>
                  </div>
                )}

                <div className="admin-toolbar" style={{ marginTop: 10 }}>
                  <div className="admin-field">
                    <label htmlFor="inv-status">Show</label>
                    <select
                      id="inv-status"
                      className="admin-select"
                      value={invStatus}
                      onChange={(e) => setInvStatus(e.target.value as "pending" | "all")}
                    >
                      <option value="pending">Pending only</option>
                      <option value="all">All (incl. used / revoked / expired)</option>
                    </select>
                  </div>
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th>Expires</th>
                        <th>Created</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!invites || invites.length === 0 ? (
                        <tr>
                          <td colSpan={6}>No invitations to show.</td>
                        </tr>
                      ) : (
                        invites.map((inv) => (
                          <tr key={inv.id}>
                            <td>{inv.emailNormalized}</td>
                            <td className="admin-mono">{inv.roleKey}</td>
                            <td>
                              <span
                                className={`admin-badge ${
                                  inv.status === "pending"
                                    ? "admin-badge-warn"
                                    : inv.status === "accepted"
                                      ? "admin-badge-ok"
                                      : "admin-badge-muted"
                                }`}
                              >
                                {inv.status}
                              </span>
                            </td>
                            <td>{new Date(inv.expiresAt).toLocaleString()}</td>
                            <td>{new Date(inv.createdAt).toLocaleString()}</td>
                            <td>
                              {inv.status === "pending" ? (
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-danger"
                                  onClick={() => void handleRevokeInvite(inv)}
                                >
                                  Revoke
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
              </>
            )}
          </div>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Role &amp; Permission Catalogue (Proposed Defaults)</h2>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Role Key</th>
                  <th>Name</th>
                  <th>Permissions Count</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                {(catalogue?.roles ?? []).map((r) => (
                  <tr key={r.key}>
                    <td className="admin-mono">{r.key}</td>
                    <td>
                      <strong>{r.name}</strong>
                    </td>
                    <td>{r.permissions.length}</td>
                    <td>{r.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Recent Role Assignment Audit History</h2>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Role</th>
                  <th>Target User</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {!history || history.items.length === 0 ? (
                  <tr>
                    <td colSpan={5}>No role assignment history yet.</td>
                  </tr>
                ) : (
                  history.items.map((h) => (
                    <tr key={h.id}>
                      <td>{new Date(h.createdAt).toLocaleString()}</td>
                      <td>
                        <span className="admin-badge">{h.action}</span>
                      </td>
                      <td className="admin-mono">{h.roleKey}</td>
                      <td className="admin-mono">{h.targetUserId}</td>
                      <td>{h.reason ?? "—"}</td>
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

export default function AdminStaffPage() {
  return (
    <AdminShell title="Staff & Roles">
      <StaffInner />
    </AdminShell>
  );
}
