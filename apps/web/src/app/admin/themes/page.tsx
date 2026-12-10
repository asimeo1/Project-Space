"use client";

import { useCallback, useEffect, useState } from "react";
import type { AvailabilityStatus, ThemeKey } from "@retro-social/themes";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { themesApi, type AdminThemesOverviewResponse } from "../../../lib/themes-api";

function AdminThemesContent() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [data, setData] = useState<AdminThemesOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [reason, setReason] = useState("Phase 9.5 administrative theme verification");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await themesApi.admin.getOverview();
    if (res.ok) {
      setData(res.data);
    } else {
      setError(res.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAvailability(themeKey: ThemeKey, availabilityStatus: AvailabilityStatus) {
    if (!rbac?.csrfToken) return;
    setBusyKey(`theme:${themeKey}`);
    setActionMsg(null);
    const res = await themesApi.admin.setAvailability(
      themeKey,
      availabilityStatus,
      reason,
      rbac.csrfToken,
    );
    setBusyKey(null);
    if (!res.ok) {
      if (res.code === "STEP_UP_MFA_REQUIRED" || res.status === 403) {
        openStepUpDialog();
      }
      setError(res.message);
      return;
    }
    setActionMsg(
      `Theme "${themeKey}" updated to "${availabilityStatus}" and manifest surrogate key purged.`,
    );
    await load();
  }

  async function handleRevokeAsset(assetKey: string) {
    if (!rbac?.csrfToken) return;
    setBusyKey(`asset:${assetKey}`);
    setActionMsg(null);
    const res = await themesApi.admin.revokeAsset(assetKey, reason, rbac.csrfToken);
    setBusyKey(null);
    if (!res.ok) {
      if (res.code === "STEP_UP_MFA_REQUIRED" || res.status === 403) {
        openStepUpDialog();
      }
      setError(res.message);
      return;
    }
    setActionMsg(
      `Asset "${assetKey}" revoked (origin now returns 410 Gone + excluded from active manifest).`,
    );
    await load();
  }

  async function handleActivateVersion(themeKey: ThemeKey, versionId: string) {
    if (!rbac?.csrfToken) return;
    setBusyKey(`ver:${versionId}`);
    setActionMsg(null);
    const res = await themesApi.admin.activateVersion(themeKey, versionId, reason, rbac.csrfToken);
    setBusyKey(null);
    if (!res.ok) {
      if (res.code === "STEP_UP_MFA_REQUIRED" || res.status === 403) {
        openStepUpDialog();
      }
      setError(res.message);
      return;
    }
    setActionMsg(`Activated version ${versionId} for "${themeKey}".`);
    await load();
  }

  if (loading) {
    return <p>Loading global theme registry, asset provenance, and audit log...</p>;
  }

  return (
    <div>
      <div className="admin-card">
        <h2 style={{ marginTop: 0 }}>Global Themes Governance &amp; Provenance</h2>
        <p style={{ marginBottom: 8 }}>
          Staff portal remains visually isolated in neutral Verdana. All theme mutations require
          RBAC permissions (<code>themes.manage</code> / <code>themes.assets.revoke</code>) and
          fresh step-up MFA. Master artwork storage paths are never exposed.
        </p>

        <div
          style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}
        >
          <label htmlFor="admin-theme-reason">
            <strong>Audit Reason:</strong>
          </label>
          <input
            id="admin-theme-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{ minWidth: 320, padding: "4px 6px" }}
          />
          <button type="button" onClick={openStepUpDialog}>
            Verify Step-Up MFA
          </button>
          <button type="button" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {error && (
          <div
            style={{
              marginTop: 10,
              padding: 8,
              border: "1px solid #b02a37",
              background: "#fff5f5",
              color: "#842029",
            }}
          >
            {error}
          </div>
        )}
        {actionMsg && (
          <div
            style={{
              marginTop: 10,
              padding: 8,
              border: "1px solid #198754",
              background: "#f0fff4",
              color: "#0f5132",
            }}
          >
            {actionMsg}
          </div>
        )}
      </div>

      {data && (
        <>
          <div className="admin-card">
            <h3 style={{ marginTop: 0 }}>Official Themes ({data.themes.length})</h3>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Theme Key</th>
                  <th>Working Name</th>
                  <th>Era</th>
                  <th>Availability</th>
                  <th>Production Review</th>
                  <th>Actions (Step-Up MFA)</th>
                </tr>
              </thead>
              <tbody>
                {data.themes.map((t) => (
                  <tr key={t.themeKey}>
                    <td>
                      <code>{t.themeKey}</code>
                    </td>
                    <td>{t.workingName}</td>
                    <td>{t.era}</td>
                    <td>
                      <strong>{t.availabilityStatus}</strong>
                    </td>
                    <td>{t.approvedForProduction ? "Approved" : "Pending Owner Review"}</td>
                    <td>
                      {t.themeKey === "classic" ? (
                        <span>Protected Baseline</span>
                      ) : (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            disabled={
                              busyKey === `theme:${t.themeKey}` || t.availabilityStatus === "active"
                            }
                            onClick={() => void handleAvailability(t.themeKey, "active")}
                          >
                            Enable
                          </button>
                          <button
                            type="button"
                            disabled={
                              busyKey === `theme:${t.themeKey}` ||
                              t.availabilityStatus === "disabled"
                            }
                            onClick={() => void handleAvailability(t.themeKey, "disabled")}
                          >
                            Disable
                          </button>
                          <button
                            type="button"
                            disabled={
                              busyKey === `theme:${t.themeKey}` ||
                              t.availabilityStatus === "revoked"
                            }
                            onClick={() => void handleAvailability(t.themeKey, "revoked")}
                          >
                            Revoke
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="admin-card">
            <h3 style={{ marginTop: 0 }}>Theme Manifest Versions ({data.versions.length})</h3>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Theme</th>
                  <th>Version</th>
                  <th>Manifest SHA-256</th>
                  <th>Review Status</th>
                  <th>Active</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.versions.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <code>{v.themeKey}</code>
                    </td>
                    <td>{v.versionTag}</td>
                    <td>
                      <code>{v.manifestSha256.slice(0, 14)}…</code>
                    </td>
                    <td>{v.reviewStatus}</td>
                    <td>{v.isActive ? "Active" : "Inactive"}</td>
                    <td>
                      <button
                        type="button"
                        disabled={v.isActive || busyKey === `ver:${v.id}`}
                        onClick={() => void handleActivateVersion(v.themeKey, v.id)}
                      >
                        {v.isActive ? "Active" : "Activate / Rollback"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="admin-card">
            <h3 style={{ marginTop: 0 }}>
              First-Party Theme Assets &amp; Provenance ({data.assets.length})
            </h3>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Asset Key</th>
                  <th>Theme / Slot</th>
                  <th>Lane / License</th>
                  <th>SHA-256 / Size</th>
                  <th>Review / Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.assets.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No theme derivative assets synced yet.</td>
                  </tr>
                ) : (
                  data.assets.map((a) => (
                    <tr key={a.assetKey}>
                      <td>
                        <code>{a.assetKey}</code>
                      </td>
                      <td>
                        {a.themeKey} / <code>{a.slot}</code>
                      </td>
                      <td>
                        {a.productionLane} · <code>{a.licenseSpdx}</code>
                      </td>
                      <td>
                        <code>{a.sha256Hash.slice(0, 12)}…</code> ({a.byteLength} B)
                      </td>
                      <td>
                        {a.visualReviewStatus} / <strong>{a.availabilityStatus}</strong>
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={
                            a.availabilityStatus === "revoked" || busyKey === `asset:${a.assetKey}`
                          }
                          onClick={() => void handleRevokeAsset(a.assetKey)}
                        >
                          {a.availabilityStatus === "revoked" ? "Revoked (410)" : "Revoke Asset"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="admin-card">
            <h3 style={{ marginTop: 0 }}>CDN Purge Log &amp; Append-Only Audit History</h3>
            <p style={{ fontSize: 12 }}>
              Note: Edge/CDN surrogate-key purging clears CDN caches only and cannot remotely delete
              already-cached files from end-user browser disk caches; revocable assets therefore use
              short revalidated <code>Cache-Control</code> + active manifest exclusion.
            </p>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Theme / Asset</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {data.recentAuditActions.length === 0 ? (
                  <tr>
                    <td colSpan={4}>No theme admin actions recorded yet.</td>
                  </tr>
                ) : (
                  data.recentAuditActions.map((act) => (
                    <tr key={act.id}>
                      <td>{new Date(act.createdAt).toLocaleString()}</td>
                      <td>
                        <code>{act.actionType}</code>
                      </td>
                      <td>
                        {act.targetThemeKey ?? "—"}{" "}
                        {act.targetAssetKey ? `/ ${act.targetAssetKey}` : ""}
                      </td>
                      <td>{act.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminThemesPage() {
  return (
    <AdminShell title="Global Themes & Asset Provenance">
      <AdminThemesContent />
    </AdminShell>
  );
}
