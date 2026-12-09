"use client";

import { useCallback, useEffect, useState } from "react";
import {
  completeStudioMediaUpload,
  fetchStudioAssets,
  fetchStudioMedia,
  initiateStudioMediaUpload,
  recordStudioAssetUse,
  toggleStudioAssetFavorite,
  type StudioAssetItem,
  type StudioMediaItem,
} from "../../lib/studio-api";

export interface AssetBrowserModalProps {
  open: boolean;
  csrfToken: string;
  initialFilterType?: string;
  onClose: () => void;
  onSelectAsset: (asset: StudioAssetItem) => void;
  onSelectMedia: (media: StudioMediaItem) => void;
}

const ASSET_TABS = [
  { id: "", label: "All Starter" },
  { id: "recent", label: "Recently Used" },
  { id: "pattern", label: "Patterns" },
  { id: "pixel_background", label: "Scenes" },
  { id: "palette", label: "Palettes" },
  { id: "gradient", label: "Gradients" },
  { id: "divider", label: "Dividers" },
  { id: "stamp", label: "Stamps" },
  { id: "sticker", label: "Stickers" },
  { id: "uploads", label: "My Uploads" },
];

export function AssetBrowserModal({
  open,
  csrfToken,
  initialFilterType = "",
  onClose,
  onSelectAsset,
  onSelectMedia,
}: AssetBrowserModalProps) {
  const [tab, setTab] = useState(initialFilterType);
  const [aesthetic, setAesthetic] = useState("");
  const [search, setSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [assets, setAssets] = useState<StudioAssetItem[]>([]);
  const [mediaItems, setMediaItems] = useState<StudioMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialFilterType);
  }, [initialFilterType]);

  const loadAssets = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    if (tab === "uploads") {
      const res = await fetchStudioMedia();
      if (res.ok) setMediaItems(res.data.items);
    } else {
      const res = await fetchStudioAssets({
        assetType: tab && tab !== "recent" ? tab : undefined,
        aesthetic: aesthetic || undefined,
        q: search || undefined,
        favoritesOnly,
        recentOnly: tab === "recent",
      });
      if (res.ok) setAssets(res.data.items);
    }
    setLoading(false);
  }, [open, tab, aesthetic, search, favoritesOnly]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const handleToggleFavorite = async (asset: StudioAssetItem) => {
    const res = await toggleStudioAssetFavorite(csrfToken, asset.id, !asset.isFavorited);
    if (res.ok) {
      setAssets((prev) =>
        prev.map((a) => (a.id === asset.id ? { ...a, isFavorited: res.data.isFavorited } : a)),
      );
    }
  };

  const handleUploadFile = async (file: File) => {
    setUploading(true);
    setUploadNotice(null);
    const initRes = await initiateStudioMediaUpload(csrfToken, file.type, file.size);
    if (!initRes.ok) {
      setUploadNotice(`Upload failed: ${initRes.error.message}`);
      setUploading(false);
      return;
    }
    try {
      const putRes = await fetch(initRes.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type, ...(initRes.data.requiredHeaders ?? {}) },
        body: file,
      });
      if (!putRes.ok) {
        setUploadNotice(`Storage upload rejected (HTTP ${putRes.status}).`);
        setUploading(false);
        return;
      }
      const compRes = await completeStudioMediaUpload(csrfToken, initRes.data.mediaId);
      if (compRes.ok) {
        setUploadNotice(
          `Uploaded & queued for moderation (${compRes.data.moderationState}). Approved images appear below.`,
        );
        await loadAssets();
      } else {
        setUploadNotice(`Completion failed: ${compRes.error.message}`);
      }
    } catch {
      setUploadNotice("Network error while uploading image to quarantine storage.");
    }
    setUploading(false);
  };

  if (!open) return null;

  return (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Starter Asset Browser"
    >
      <div className="studio-modal retro-panel">
        <div className="retro-panel-header studio-modal-header">
          <span>Retro Asset Library (CC0-1.0 Starter Pack &amp; Moderated Uploads)</span>
          <button type="button" className="retro-btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="retro-panel-body">
          <div className="studio-asset-tabs">
            {ASSET_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`retro-btn ${tab === t.id ? "retro-btn-primary" : ""}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "uploads" ? (
            <div style={{ marginTop: "10px" }}>
              <p className="studio-help-text">
                Uploaded backgrounds &amp; decorations pass through Phase 2 quarantine, EXIF
                stripping, and automated moderation before publishing. Allowed: PNG, JPEG, WebP.
              </p>
              <label className="retro-btn retro-btn-primary" style={{ display: "inline-block" }}>
                {uploading ? "Uploading..." : "Upload Custom Image"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: "none" }}
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadFile(f);
                  }}
                />
              </label>
              {uploadNotice && (
                <div className="retro-alert retro-alert-warning" style={{ marginTop: "8px" }}>
                  {uploadNotice}
                </div>
              )}
              <div className="studio-asset-grid" style={{ marginTop: "10px" }}>
                {mediaItems.map((m) => (
                  <div key={m.mediaId} className="studio-asset-card">
                    <div className="studio-asset-swatch">
                      {m.thumbUrl ? (
                        <img
                          src={m.thumbUrl}
                          alt="Uploaded studio media"
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <span>{m.moderationState}</span>
                      )}
                    </div>
                    <div className="studio-asset-meta">
                      <strong>{m.mimeType}</strong>
                      <span>Status: {m.moderationState}</span>
                      <button
                        type="button"
                        className="retro-btn retro-btn-primary"
                        disabled={!m.approvedUrl}
                        onClick={() => {
                          onSelectMedia(m);
                          onClose();
                        }}
                      >
                        {m.approvedUrl ? "Use Image" : "Awaiting Approval"}
                      </button>
                    </div>
                  </div>
                ))}
                {!loading && mediaItems.length === 0 && (
                  <p className="studio-help-text">No uploaded studio images yet.</p>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="studio-asset-filters">
                <input
                  type="search"
                  className="retro-input"
                  placeholder="Search patterns, palettes, stamps..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  className="retro-input"
                  value={aesthetic}
                  onChange={(e) => setAesthetic(e.target.value)}
                  aria-label="Filter by aesthetic"
                >
                  <option value="">All Aesthetics</option>
                  <option value="classic_retro">Classic Retro</option>
                  <option value="y2k_cyber">Y2K / Cyber</option>
                  <option value="kawaii">Kawaii / Pastel</option>
                  <option value="gothic_emo">Gothic / Emo</option>
                  <option value="pixel_gaming">Pixel / Gaming</option>
                  <option value="vintage">Vintage</option>
                </select>
                <label className="studio-checkbox-label">
                  <input
                    type="checkbox"
                    checked={favoritesOnly}
                    onChange={(e) => setFavoritesOnly(e.target.checked)}
                  />
                  Favorites Only
                </label>
              </div>

              {loading ? (
                <p>Loading retro assets...</p>
              ) : (
                <div className="studio-asset-grid">
                  {assets.map((asset) => {
                    const spec = asset.previewSpec;
                    const bgCss =
                      typeof spec.cssBackground === "string"
                        ? spec.cssBackground
                        : typeof spec.cssGradient === "string"
                          ? spec.cssGradient
                          : undefined;
                    return (
                      <div
                        key={asset.id}
                        className="studio-asset-card"
                        data-asset-slug={asset.slug}
                      >
                        <div
                          className="studio-asset-swatch"
                          style={{
                            backgroundColor:
                              typeof spec.backgroundColor === "string"
                                ? spec.backgroundColor
                                : typeof spec.bgColor === "string"
                                  ? spec.bgColor
                                  : asset.dominantColor,
                            backgroundImage: bgCss,
                            backgroundSize:
                              typeof spec.backgroundSize === "string"
                                ? spec.backgroundSize
                                : undefined,
                            color: typeof spec.textColor === "string" ? spec.textColor : "#ffffff",
                          }}
                        >
                          {typeof spec.patternText === "string" ? (
                            <span>{spec.patternText}</span>
                          ) : typeof spec.label === "string" ? (
                            <span>
                              {typeof spec.glyph === "string" ? `${spec.glyph} ` : ""}
                              {spec.label}
                            </span>
                          ) : null}
                        </div>
                        <div className="studio-asset-meta">
                          <strong>{asset.name}</strong>
                          <span className="studio-asset-license">
                            {asset.assetType} &middot; {asset.licenseSpdx}
                          </span>
                          <div className="studio-asset-card-actions">
                            <button
                              type="button"
                              className="retro-btn retro-btn-primary"
                              onClick={() => {
                                void recordStudioAssetUse(csrfToken, asset.id);
                                onSelectAsset(asset);
                                onClose();
                              }}
                            >
                              Apply
                            </button>
                            <button
                              type="button"
                              className="retro-btn"
                              aria-label={
                                asset.isFavorited
                                  ? `Unfavorite ${asset.name}`
                                  : `Favorite ${asset.name}`
                              }
                              onClick={() => void handleToggleFavorite(asset)}
                            >
                              {asset.isFavorited ? "★" : "☆"}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
