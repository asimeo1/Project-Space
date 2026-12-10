"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AdminApiError,
  fetchAdminAssets,
  fetchAdminAssetsOverview,
  revokeAdminAsset,
  updateAdminAsset,
  type AdminAssetRow,
  type AdminAssetsOverviewResponse,
} from "../../../lib/admin-api";

function AdminAssetsContent() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [overview, setOverview] = useState<AdminAssetsOverviewResponse | null>(null);
  const [items, setItems] = useState<AdminAssetRow[]>([]);
  const [assetType, setAssetType] = useState("");
  const [availabilityStatus, setAvailabilityStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<AdminAssetRow | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, list] = await Promise.all([
        fetchAdminAssetsOverview(),
        fetchAdminAssets({
          assetType: assetType || undefined,
          availabilityStatus: availabilityStatus || undefined,
          q: search || undefined,
          page,
          limit: 25,
        }),
      ]);
      setOverview(ov);
      setItems(list.items);
      setTotalPages(Math.max(1, list.totalPages));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Asset Library administration.");
    } finally {
      setLoading(false);
    }
  }, [assetType, availabilityStatus, search, page]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleRetire = async (row: AdminAssetRow) => {
    if (!rbac?.csrfToken) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const nextStatus = row.availabilityStatus === "active" ? "retired" : "active";
      await updateAdminAsset(row.id, { availabilityStatus: nextStatus }, rbac.csrfToken);
      setNotice(`Asset ${row.slug} updated to ${nextStatus}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rbac?.csrfToken || !revokeTarget) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await revokeAdminAsset(revokeTarget.id, revokeReason, rbac.csrfToken);
      setNotice(
        `Revoked ${revokeTarget.slug} immediately (revoked ${res.revokedBundlesCount} sandbox bundles, fell back ${res.affectedProfilesCount} live profiles to Standard Profile).`,
      );
      setRevokeTarget(null);
      setRevokeReason("");
      await loadData();
    } catch (err) {
      if (err instanceof AdminApiError && err.code === "STEP_UP_MFA_REQUIRED") {
        openStepUpDialog();
      }
      setError(err instanceof Error ? err.message : "Revocation failed.");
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
            <div className="admin-kpi-label">Total Catalog Assets</div>
            <div className="admin-kpi-value">{overview.metrics.totalAssets}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Active Approved</div>
            <div className="admin-kpi-value">{overview.metrics.activeAssets}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Revoked (Security)</div>
            <div className="admin-kpi-value">{overview.metrics.revokedAssets}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Retired</div>
            <div className="admin-kpi-value">{overview.metrics.retiredAssets}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Curated Collections</div>
            <div className="admin-kpi-value">{overview.metrics.collectionsCount}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Revocation Audits</div>
            <div className="admin-kpi-value">{overview.metrics.revocationsCount}</div>
          </div>
        </div>
      )}

      {revokeTarget && (
        <div className="admin-panel" style={{ borderColor: "#b42318" }}>
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">
              Emergency Security Revocation: {revokeTarget.slug}
            </h2>
            <span className="admin-badge admin-badge-danger">Step-Up MFA Required</span>
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0, fontSize: "12.5px" }}>
              Revoking an asset immediately blocks binary serving (404), invalidates active sandbox
              render bundles, and triggers automatic Standard Profile fallback for any live profile
              referencing this asset.
            </p>
            <form
              onSubmit={handleRevokeSubmit}
              style={{ display: "grid", gap: "8px", maxWidth: "560px" }}
            >
              <textarea
                className="admin-input"
                rows={3}
                placeholder="Documented security/IP reason for revocation (minimum 5 characters)..."
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                required
                minLength={5}
              />
              <div style={{ display: "flex", gap: "8px" }}>
                <button type="submit" className="admin-btn admin-btn-danger" disabled={busy}>
                  Confirm Security Revocation
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => setRevokeTarget(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Retro Asset Library Catalogue</h2>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              type="search"
              className="admin-input"
              placeholder="Search slug, name, aesthetic..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            <select
              className="admin-input"
              value={assetType}
              onChange={(e) => {
                setAssetType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Asset Types</option>
              <option value="pattern">pattern</option>
              <option value="pixel_background">pixel_background</option>
              <option value="texture">texture</option>
              <option value="gradient">gradient</option>
              <option value="palette">palette</option>
              <option value="border">border</option>
              <option value="divider">divider</option>
              <option value="stamp">stamp</option>
              <option value="sticker">sticker</option>
              <option value="font">font</option>
            </select>
            <select
              className="admin-input"
              value={availabilityStatus}
              onChange={(e) => {
                setAvailabilityStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="active">active</option>
              <option value="retired">retired</option>
              <option value="revoked">revoked</option>
            </select>
          </div>
        </div>
        <div className="admin-panel-body">
          {loading ? (
            <p>Loading catalogue...</p>
          ) : (
            <>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Type &amp; Aesthetic</th>
                    <th>License &amp; Provenance</th>
                    <th>Status</th>
                    <th>Ver</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.name}</strong>
                        <div className="admin-mono" style={{ fontSize: "11px" }}>
                          {row.slug}
                        </div>
                      </td>
                      <td>
                        {row.assetType} / {row.aesthetic}
                      </td>
                      <td>
                        {row.licenseSpdx} ({row.sourceType})
                      </td>
                      <td>
                        <span
                          className={`admin-badge ${
                            row.availabilityStatus === "active"
                              ? "admin-badge-ok"
                              : row.availabilityStatus === "revoked"
                                ? "admin-badge-danger"
                                : "admin-badge-warn"
                          }`}
                        >
                          {row.availabilityStatus}
                        </span>
                      </td>
                      <td>v{row.assetVersion}</td>
                      <td>
                        <div style={{ display: "flex", gap: "6px" }}>
                          {row.availabilityStatus !== "revoked" && (
                            <>
                              <button
                                type="button"
                                className="admin-btn admin-btn-secondary"
                                disabled={busy}
                                onClick={() => void handleToggleRetire(row)}
                              >
                                {row.availabilityStatus === "active" ? "Retire" : "Reactivate"}
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-danger"
                                disabled={busy}
                                onClick={() => setRevokeTarget(row)}
                              >
                                Revoke
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: "10px",
                }}
              >
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span style={{ fontSize: "12px" }}>
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminAssetsPage() {
  return (
    <AdminShell title="Asset Library Governance">
      <AdminAssetsContent />
    </AdminShell>
  );
}
