"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../../components/admin/AdminShell";
import {
  fetchAdminMediaQueue,
  setMediaLegalHold,
  type AdminMediaQueueItem,
} from "../../../../lib/admin-api";

function MediaQuarantineInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [uploadState, setUploadState] = useState("");
  const [items, setItems] = useState<AdminMediaQueueItem[]>([]);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadMedia = useCallback(async () => {
    try {
      const res = await fetchAdminMediaQueue({
        uploadState: uploadState || undefined,
        limit: 50,
      });
      setItems(res.items);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load media quarantine queue.",
      });
    }
  }, [uploadState]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  async function handleLegalHoldToggle(item: AdminMediaQueueItem) {
    if (!rbac?.csrfToken) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    const nextHold = !item.legalHold;
    const reason = window.prompt(
      `Documented reason to ${nextHold ? "PLACE" : "RELEASE"} legal preservation hold on media ${item.id.slice(0, 8)}:`,
    );
    if (!reason || reason.trim().length < 5) return;
    try {
      await setMediaLegalHold(
        item.id,
        { legalHold: nextHold, reason: reason.trim() },
        rbac.csrfToken,
      );
      setFeedback({
        kind: "ok",
        text: `Legal hold ${nextHold ? "enabled" : "released"} for media ${item.id.slice(0, 8)}.`,
      });
      await loadMedia();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to update legal preservation hold.",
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
          <h2 className="admin-panel-title">Media Quarantine &amp; Retention Queue</h2>
          <div className="admin-toolbar">
            <select
              className="admin-input"
              value={uploadState}
              onChange={(e) => setUploadState(e.target.value)}
            >
              <option value="">All Upload States</option>
              <option value="quarantined">quarantined</option>
              <option value="sanitized_pending_review">sanitized_pending_review</option>
              <option value="initiated">initiated</option>
              <option value="rejected">rejected</option>
              <option value="approved">approved</option>
              <option value="removed">removed</option>
              <option value="purged">purged</option>
            </select>
            <button type="button" className="admin-btn" onClick={() => void loadMedia()}>
              Refresh
            </button>
          </div>
        </div>
        <div className="admin-panel-body">
          <p className="admin-muted" style={{ marginTop: 0 }}>
            <strong>Safety Isolation Policy:</strong> Quarantined, unassessed, and prohibited media
            are NEVER rendered as thumbnails or inline previews in the administration portal. Only
            structural metadata, cryptographic digests, and retention/legal-hold controls are shown.
          </p>

          <table className="admin-table">
            <thead>
              <tr>
                <th>Media ID</th>
                <th>State &amp; Visibility</th>
                <th>Format &amp; Dimensions</th>
                <th>EXIF Stripped</th>
                <th>Preview Policy</th>
                <th>Legal Hold &amp; Retention</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="admin-muted">
                    No media objects match the selected filter.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td className="admin-mono">{item.id.slice(0, 8)}…</td>
                    <td>
                      <span className="admin-badge">{item.uploadState}</span>
                      <div className="admin-muted">{item.visibilityScope}</div>
                    </td>
                    <td>
                      <div>{item.detectedMime ?? item.declaredMime}</div>
                      <div className="admin-muted">
                        {item.originalWidth && item.originalHeight
                          ? `${item.originalWidth}×${item.originalHeight}`
                          : "—"}{" "}
                        · {item.actualSizeBytes !== null ? `${item.actualSizeBytes} B` : "pending"}
                      </div>
                    </td>
                    <td>{item.metadataStripped ? "Yes" : "No"}</td>
                    <td className="admin-muted">
                      {item.previewBlockedReason ?? "Approved derivative only"}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <span className="admin-badge">
                          {item.legalHold ? "LEGAL HOLD" : "standard"}
                        </span>
                        <button
                          type="button"
                          className="admin-btn"
                          onClick={() => void handleLegalHoldToggle(item)}
                        >
                          {item.legalHold ? "Release Hold" : "Place Hold"}
                        </button>
                      </div>
                      {item.retentionExpiresAt && (
                        <div className="admin-muted">
                          exp: {new Date(item.retentionExpiresAt).toLocaleDateString()}
                        </div>
                      )}
                    </td>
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

export default function ModerationMediaPage() {
  return (
    <AdminShell title="Media Quarantine">
      <MediaQuarantineInner />
    </AdminShell>
  );
}
