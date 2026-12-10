"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AdminApiError,
  createAdminLayoutPreview,
  decideAdminLayout,
  fetchAdminLayoutDetail,
  fetchAdminLayouts,
  fetchAdminLayoutsOverview,
  revokeAdminLayout,
  setAdminLayoutFeatured,
  type AdminLayoutDetailResponse,
  type AdminLayoutRow,
  type AdminLayoutsOverviewResponse,
} from "../../../lib/admin-api";

function AdminLayoutsContent() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [overview, setOverview] = useState<AdminLayoutsOverviewResponse | null>(null);
  const [items, setItems] = useState<AdminLayoutRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [selectedDetail, setSelectedDetail] = useState<AdminLayoutDetailResponse | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState("");
  const [revokeReason, setRevokeReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, list] = await Promise.all([
        fetchAdminLayoutsOverview(),
        fetchAdminLayouts({
          status: statusFilter || undefined,
          layoutKind: kindFilter || undefined,
          q: search || undefined,
          limit: 30,
        }),
      ]);
      setOverview(ov);
      setItems(list.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load layouts governance queue.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, kindFilter, search]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleInspect = async (layoutId: string) => {
    if (!rbac?.csrfToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setPreviewUrl(null);
    try {
      const [det, prev] = await Promise.all([
        fetchAdminLayoutDetail(layoutId),
        createAdminLayoutPreview(layoutId, rbac.csrfToken),
      ]);
      setSelectedDetail(det);
      setPreviewUrl(prev.sandboxRenderUrl);
      setDecisionNotes("");
      setRevokeReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open layout review inspector.");
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (
    decision: "approve" | "reject" | "request_changes" | "quarantine" | "retire" | "restore",
  ) => {
    if (!rbac?.csrfToken || !selectedDetail) return;
    if (decisionNotes.trim().length < 5) {
      setError("Enter at least 5 characters of reviewer notes before submitting a decision.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await decideAdminLayout(
        selectedDetail.layout.id,
        { decision, notes: decisionNotes.trim() },
        rbac.csrfToken,
      );
      setNotice(`Decision "${decision}" recorded for ${res.slug} -> status: ${res.status}.`);
      await loadList();
      await handleInspect(selectedDetail.layout.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Moderation decision failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFeatured = async (row: AdminLayoutRow) => {
    if (!rbac?.csrfToken) return;
    setBusy(true);
    setError(null);
    try {
      await setAdminLayoutFeatured(row.id, !row.isFeatured, rbac.csrfToken);
      setNotice(`Updated featured status for ${row.slug}.`);
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Feature toggle failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (!rbac?.csrfToken || !selectedDetail) return;
    if (revokeReason.trim().length < 5) {
      setError("Enter a documented revocation reason (at least 5 characters).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await revokeAdminLayout(
        selectedDetail.layout.id,
        revokeReason.trim(),
        rbac.csrfToken,
      );
      setNotice(
        `Emergency revocation completed for ${selectedDetail.layout.slug}: revoked ${res.revokedBundlesCount} preview/profile bundles and fell back ${res.affectedProfilesCount} live profile(s) to Standard Profile.`,
      );
      await loadList();
      await handleInspect(selectedDetail.layout.id);
    } catch (err) {
      if (err instanceof AdminApiError && err.code === "STEP_UP_MFA_REQUIRED") {
        openStepUpDialog();
      }
      setError(err instanceof Error ? err.message : "Security revocation failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {notice && <div className="admin-banner admin-banner-success">{notice}</div>}
      {error && <div className="admin-banner admin-banner-error">{error}</div>}

      {overview && (
        <div className="admin-kpi-grid">
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Pending Human Review</div>
            <div className="admin-kpi-value">{overview.metrics.pendingHumanReview}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Published Layouts</div>
            <div className="admin-kpi-value">{overview.metrics.publishedLayouts}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Official Launch Themes</div>
            <div className="admin-kpi-value">{overview.metrics.officialLayouts}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Featured</div>
            <div className="admin-kpi-value">{overview.metrics.featuredLayouts}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Quarantined / Removed</div>
            <div className="admin-kpi-value">{overview.metrics.quarantinedOrRemoved}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Total Qualified Applies</div>
            <div className="admin-kpi-value">{overview.metrics.totalQualifiedApplies}</div>
          </div>
        </div>
      )}

      {selectedDetail && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">
              Isolated Staff Review Inspector: {selectedDetail.layout.title} (
              {selectedDetail.layout.slug})
            </h2>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => setSelectedDetail(null)}
            >
              Close Inspector
            </button>
          </div>
          <div className="admin-panel-body" style={{ display: "grid", gap: "12px" }}>
            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "12.5px" }}>
              <span>
                Status: <strong>{selectedDetail.layout.status}</strong>
              </span>
              <span>
                Kind: <strong>{selectedDetail.layout.layoutKind}</strong>
              </span>
              <span>
                Live Affected Profiles Blast Radius:{" "}
                <strong>{selectedDetail.affectedProfilesCount}</strong>
              </span>
            </div>

            <div>
              <div style={{ fontSize: "12px", fontWeight: "bold", marginBottom: "6px" }}>
                Isolated Cross-Origin Sandbox Preview (staff browser never renders raw user HTML in
                admin DOM):
              </div>
              {previewUrl ? (
                <iframe
                  title={`Admin isolated preview of ${selectedDetail.layout.slug}`}
                  src={previewUrl}
                  sandbox=""
                  referrerPolicy="no-referrer"
                  style={{
                    width: "100%",
                    height: "360px",
                    border: "1px solid #9aa9be",
                    background: "#ffffff",
                  }}
                />
              ) : (
                <p>No preview token available.</p>
              )}
            </div>

            {selectedDetail.revisions[0] && (
              <details>
                <summary style={{ cursor: "pointer", fontSize: "12.5px", fontWeight: "bold" }}>
                  Inspect Latest Revision (#{selectedDetail.revisions[0].revisionNumber}) Sanitized
                  HTML/CSS (Policy {selectedDetail.revisions[0].securityPolicyVersion})
                </summary>
                <pre
                  style={{
                    background: "#0f172a",
                    color: "#e2e8f0",
                    padding: "10px",
                    overflowX: "auto",
                    fontSize: "11px",
                    maxHeight: "200px",
                  }}
                >
                  {selectedDetail.revisions[0].sanitizedHtml}
                  {"\n\n/* CSS */\n"}
                  {selectedDetail.revisions[0].sanitizedCss}
                </pre>
              </details>
            )}

            <div style={{ display: "grid", gap: "8px" }}>
              <label style={{ fontSize: "12px", fontWeight: "bold" }}>
                Mandatory Reviewer Notes (audit-logged)
              </label>
              <textarea
                className="admin-input"
                rows={2}
                placeholder="Document your moderation review findings (min 5 chars)..."
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
              />
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={busy}
                  onClick={() => void handleDecision("approve")}
                >
                  Approve &amp; Publish
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={busy}
                  onClick={() => void handleDecision("request_changes")}
                >
                  Request Changes
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={busy}
                  onClick={() => void handleDecision("reject")}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={busy}
                  onClick={() => void handleDecision("quarantine")}
                >
                  Quarantine
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={busy}
                  onClick={() => void handleDecision("retire")}
                >
                  Retire
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={busy}
                  onClick={() => void handleDecision("restore")}
                >
                  Restore
                </button>
              </div>
            </div>

            <div
              style={{
                borderTop: "1px solid #d5dce6",
                paddingTop: "10px",
                display: "grid",
                gap: "8px",
              }}
            >
              <strong style={{ color: "#b42318", fontSize: "12.5px" }}>
                Emergency Security Revocation &amp; Fallback Propagation (Step-Up MFA Required)
              </strong>
              <input
                type="text"
                className="admin-input"
                placeholder="Documented security reason for immediate revocation & Standard Profile fallback..."
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
              />
              <div>
                <button
                  type="button"
                  className="admin-btn admin-btn-danger"
                  disabled={busy}
                  onClick={() => void handleRevoke()}
                >
                  Emergency Revoke &amp; Fall Back Affected Profiles
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Community &amp; Official Layouts Moderation Queue</h2>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              type="search"
              className="admin-input"
              placeholder="Search title, slug, creator..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="admin-input"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="pending_human_review">pending_human_review</option>
              <option value="published">published</option>
              <option value="rejected">rejected</option>
              <option value="quarantined">quarantined</option>
              <option value="removed">removed</option>
              <option value="retired">retired</option>
            </select>
            <select
              className="admin-input"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
            >
              <option value="">All Kinds</option>
              <option value="community">community</option>
              <option value="official">official</option>
            </select>
          </div>
        </div>
        <div className="admin-panel-body">
          {loading ? (
            <p>Loading layouts queue...</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Layout</th>
                  <th>Author / Kind</th>
                  <th>Status</th>
                  <th>Applies / ★</th>
                  <th>Featured</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.title}</strong>
                      <div className="admin-mono" style={{ fontSize: "11px" }}>
                        {row.slug} (v{row.latestRevisionNumber})
                      </div>
                    </td>
                    <td>
                      {row.authorUsername} ({row.layoutKind})
                    </td>
                    <td>
                      <span
                        className={`admin-badge ${
                          row.status === "published"
                            ? "admin-badge-ok"
                            : row.status === "pending_human_review"
                              ? "admin-badge-warn"
                              : "admin-badge-danger"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td>
                      {row.qualifiedApplyCount} / {row.favoritesCount}
                    </td>
                    <td>{row.isFeatured ? "★ Featured" : "—"}</td>
                    <td>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={busy}
                          onClick={() => void handleInspect(row.id)}
                        >
                          Inspect &amp; Review
                        </button>
                        {row.status === "published" && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-secondary"
                            disabled={busy}
                            onClick={() => void handleToggleFeatured(row)}
                          >
                            {row.isFeatured ? "Unfeature" : "Feature"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminLayoutsPage() {
  return (
    <AdminShell title="Community Layouts Moderation & Governance">
      <AdminLayoutsContent />
    </AdminShell>
  );
}
