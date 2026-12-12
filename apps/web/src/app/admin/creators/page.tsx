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
  shortId,
  statusBadgeClass,
  useAdminAction,
} from "../../../components/admin/phase11-ui";
import {
  designateOfficialCreator,
  fetchAdminAccounts,
  fetchOfficialCreators,
  revokeOfficialCreator,
  type OfficialCreatorRow,
} from "../../../lib/admin-api";

const PAGE_SIZE = 25;

function CreatorsWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, setFeedback, run, busy } = useAdminAction();

  const [statusFilter, setStatusFilter] = useState<"" | "active" | "revoked">("");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<OfficialCreatorRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const [target, setTarget] = useState("");
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [revokeReasons, setRevokeReasons] = useState<Record<string, string>>({});

  const canManage = hasPermission(rbac, "creators.designate");
  const stepUpFresh = Boolean(rbac?.stepUpFresh);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchOfficialCreators({
        status: statusFilter || undefined,
        offset,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setItems(null);
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load creator designations.",
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, offset, setFeedback]);

  // The listing endpoint itself requires fresh step-up, so do not call it until verified.
  useEffect(() => {
    if (canManage && stepUpFresh) void load();
  }, [canManage, stepUpFresh, load]);

  /** Accepts a user UUID, or resolves an exact username through the audited account directory. */
  async function resolveTargetUserId(raw: string): Promise<string | null> {
    const value = raw.trim().replace(/^@/, "");
    if (UUID_RE.test(value)) return value;
    if (!value) return null;
    try {
      const res = await fetchAdminAccounts({ q: value, limit: 10 });
      const exact = res.items.find((a) => a.username.toLowerCase() === value.toLowerCase());
      if (exact) return exact.id;
      setFeedback({
        kind: "error",
        text: `No account with the exact username "${value}" was found.`,
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Username lookup is unavailable for your role (needs account directory access). Enter the user UUID instead.",
      });
    }
    return null;
  }

  async function handleDesignate(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const userId = await resolveTargetUserId(target);
    if (!userId) {
      if (!target.trim()) setFeedback({ kind: "error", text: "Enter a username or user UUID." });
      return;
    }
    if (
      !window.confirm(
        "Designate this account as an Official Creator? This is a promotional badge only and grants NO staff, moderation, PII or finance access.",
      )
    ) {
      return;
    }
    const res = await run(
      (csrf) =>
        designateOfficialCreator(
          { targetUserId: userId, promotionalNotes: notes.trim() || null, reason: reason.trim() },
          csrf,
        ),
      "Official Creator badge designated (promotional only; zero permissions granted).",
    );
    if (res) {
      setTarget("");
      setNotes("");
      setReason("");
      await load();
    }
  }

  async function handleRevoke(row: OfficialCreatorRow) {
    const r = (revokeReasons[row.userId] ?? "").trim();
    if (r.length < 5) {
      setFeedback({ kind: "error", text: "Provide a documented revoke reason (5+ characters)." });
      return;
    }
    if (!window.confirm(`Revoke Official Creator designation for @${row.username}?`)) return;
    const res = await run(
      (csrf) => revokeOfficialCreator(row.userId, r, csrf),
      `Designation revoked for @${row.username}.`,
    );
    if (res) {
      setRevokeReasons((prev) => ({ ...prev, [row.userId]: "" }));
      await load();
    }
  }

  if (rbac && !canManage) {
    return (
      <AccessDeniedPanel
        testId="creators-rbac-denied"
        title="Official Creators Access Denied"
        required="creators.designate"
        rbac={rbac}
      />
    );
  }

  return (
    <div
      data-testid="creators-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Official Creator Designations</h2>
          <StepUpNotice fresh={stepUpFresh} onVerify={openStepUpDialog} />
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner" data-testid="creators-no-access-notice">
            <strong>Official Creators receive NO administrative access.</strong> The designation is
            a promotional badge only: no moderation tools, no PII or account lookup, no finance
            data, no incident or investigation rights. The badge label and slug are
            platform-controlled and cannot be edited here. Only verified adult, active accounts are
            eligible; you cannot designate yourself.
          </div>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h3 className="admin-panel-title">Designate Official Creator (Step-Up Required)</h3>
        </div>
        <div className="admin-panel-body">
          <form
            onSubmit={(e) => void handleDesignate(e)}
            style={{ display: "grid", gap: 8, maxWidth: 720 }}
          >
            <div className="admin-field">
              <label htmlFor="cr-target">Username or User UUID</label>
              <input
                id="cr-target"
                className="admin-input"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="exact_username or 00000000-0000-4000-8000-..."
                required
              />
            </div>
            <div className="admin-field">
              <label htmlFor="cr-notes">Promotional notes (optional, internal, max 1000)</label>
              <input
                id="cr-notes"
                className="admin-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
              />
            </div>
            <div className="admin-field">
              <label htmlFor="cr-reason">Documented reason (5–500 chars)</label>
              <input
                id="cr-reason"
                className="admin-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                minLength={5}
                maxLength={500}
                required
              />
            </div>
            <div>
              <button
                type="submit"
                className="admin-btn"
                disabled={busy || !stepUpFresh}
                title={stepUpFresh ? undefined : "Verify step-up MFA first"}
              >
                Designate Official Creator
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h3 className="admin-panel-title">Designations</h3>
          <span className="admin-mono">Total: {stepUpFresh ? total : "—"}</span>
        </div>
        <div className="admin-panel-body">
          {!stepUpFresh ? (
            <div className="admin-banner admin-banner-error">
              Listing designations requires fresh step-up MFA.{" "}
              <button type="button" className="admin-btn" onClick={openStepUpDialog}>
                Verify Step-Up MFA
              </button>
            </div>
          ) : (
            <>
              <div className="admin-toolbar">
                <div className="admin-field">
                  <label htmlFor="cr-status">Status</label>
                  <select
                    id="cr-status"
                    className="admin-select"
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as "" | "active" | "revoked");
                      setOffset(0);
                    }}
                  >
                    <option value="">All</option>
                    <option value="active">active</option>
                    <option value="revoked">revoked</option>
                  </select>
                </div>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Public ID</th>
                      <th>Badge</th>
                      <th>Status</th>
                      <th>Designated</th>
                      <th>By</th>
                      <th>Notes</th>
                      <th>Revoke</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={8}>Loading...</td>
                      </tr>
                    ) : !items || items.length === 0 ? (
                      <tr>
                        <td colSpan={8}>No designations recorded.</td>
                      </tr>
                    ) : (
                      items.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <strong>@{c.username}</strong>
                            <div className="admin-mono" style={{ fontSize: 11 }}>
                              {c.userId}
                            </div>
                          </td>
                          <td className="admin-mono">{c.publicAccountId}</td>
                          <td>{c.displayLabel}</td>
                          <td>
                            <span className={statusBadgeClass(c.status)}>{c.status}</span>
                          </td>
                          <td>
                            {fmtDateTime(c.designatedAt)}
                            {c.revokedAt && <div>Revoked {fmtDateTime(c.revokedAt)}</div>}
                          </td>
                          <td className="admin-mono">{shortId(c.designatedByUserId)}</td>
                          <td>{c.promotionalNotes ?? "—"}</td>
                          <td>
                            {c.status === "active" ? (
                              <div style={{ display: "flex", gap: 4 }}>
                                <input
                                  className="admin-input"
                                  style={{ minWidth: 140 }}
                                  placeholder="Reason (5+)"
                                  value={revokeReasons[c.userId] ?? ""}
                                  onChange={(e) =>
                                    setRevokeReasons((p) => ({ ...p, [c.userId]: e.target.value }))
                                  }
                                />
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-danger"
                                  disabled={busy}
                                  onClick={() => void handleRevoke(c)}
                                >
                                  Revoke
                                </button>
                              </div>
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
              {total > PAGE_SIZE && (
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
                    disabled={offset + PAGE_SIZE >= total}
                    onClick={() => setOffset(offset + PAGE_SIZE)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminCreatorsPage() {
  return (
    <AdminShell title="Official Creators">
      <CreatorsWorkspace />
    </AdminShell>
  );
}
