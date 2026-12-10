"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  completeStudioMediaUpload,
  fetchStudioAssetCollections,
  fetchStudioAssets,
  fetchStudioMedia,
  initiateStudioMediaUpload,
  recordStudioAssetUse,
  toggleStudioAssetFavorite,
  toWebAssetFileUrl,
  type StudioAssetCollection,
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
  { id: "", label: "All (1,200+)" },
  { id: "collections", label: "Collections" },
  { id: "recent", label: "Recently Used" },
  { id: "pattern", label: "Patterns" },
  { id: "pixel_background", label: "Scenes" },
  { id: "texture", label: "Textures" },
  { id: "gradient", label: "Gradients" },
  { id: "palette", label: "Palettes" },
  { id: "border", label: "Borders" },
  { id: "divider", label: "Dividers" },
  { id: "stamp", label: "Stamps" },
  { id: "sticker", label: "Stickers" },
  { id: "font", label: "Fonts" },
  { id: "uploads", label: "My Uploads" },
];

const PAGE_SIZE = 24;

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
  const [collectionSlug, setCollectionSlug] = useState("");
  const [search, setSearch] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [assets, setAssets] = useState<StudioAssetItem[]>([]);
  const [collections, setCollections] = useState<StudioAssetCollection[]>([]);
  const [selectedAsset, setSelectedAsset] = useState<StudioAssetItem | null>(null);
  const [mediaItems, setMediaItems] = useState<StudioMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setTab(initialFilterType);
    setPage(1);
    setCollectionSlug("");
    setSearch("");
  }, [initialFilterType, open]);

  useEffect(() => {
    if (!open) return;
    void fetchStudioAssetCollections().then((res) => {
      if (res.ok) setCollections(res.data.items);
    });
  }, [open]);

  const loadAssets = useCallback(async () => {
    if (!open) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    if (tab === "uploads") {
      const res = await fetchStudioMedia();
      if (seq !== requestSeqRef.current) return;
      if (res.ok) setMediaItems(res.data.items);
    } else if (tab === "collections" && !collectionSlug) {
      setLoading(false);
      return;
    } else {
      const res = await fetchStudioAssets({
        assetType: tab && tab !== "recent" && tab !== "collections" ? tab : undefined,
        collection: collectionSlug || undefined,
        aesthetic: aesthetic || undefined,
        q: search || undefined,
        freeOnly,
        favoritesOnly,
        recentOnly: tab === "recent",
        page,
        limit: PAGE_SIZE,
      });
      if (seq !== requestSeqRef.current) return;
      if (res.ok) {
        setAssets(res.data.items);
        setTotal(res.data.total);
        setTotalPages(Math.max(1, res.data.totalPages));
        if (res.data.items.length > 0) {
          setSelectedAsset((prev) =>
            prev && res.data.items.some((i) => i.id === prev.id) ? prev : res.data.items[0]!,
          );
        } else {
          setSelectedAsset(null);
        }
      }
    }
    if (seq === requestSeqRef.current) {
      setLoading(false);
    }
  }, [open, tab, collectionSlug, aesthetic, search, freeOnly, favoritesOnly, page]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const handleToggleFavorite = async (asset: StudioAssetItem) => {
    const res = await toggleStudioAssetFavorite(csrfToken, asset.id, !asset.isFavorited);
    if (res.ok) {
      setAssets((prev) =>
        prev.map((a) => (a.id === asset.id ? { ...a, isFavorited: res.data.isFavorited } : a)),
      );
      setSelectedAsset((prev) =>
        prev && prev.id === asset.id ? { ...prev, isFavorited: res.data.isFavorited } : prev,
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
      aria-label="Retro Asset Library Browser"
    >
      <div className="studio-modal retro-panel" style={{ maxWidth: "1080px", width: "96vw" }}>
        <div className="retro-panel-header studio-modal-header">
          <span>Retro Asset Library (1,200+ CC0-1.0 Curated Assets &amp; Moderated Uploads)</span>
          <button type="button" className="retro-btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="retro-panel-body">
          <div className="studio-asset-tabs" style={{ flexWrap: "wrap", gap: "4px" }}>
            {ASSET_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`retro-btn ${tab === t.id ? "retro-btn-primary" : ""}`}
                onClick={() => {
                  setTab(t.id);
                  setCollectionSlug("");
                  setPage(1);
                }}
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
                          src={toWebAssetFileUrl(m.thumbUrl) ?? m.thumbUrl}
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
          ) : tab === "collections" && !collectionSlug ? (
            <div style={{ marginTop: "10px" }}>
              <p className="studio-help-text">
                Browse curated early-2000s creative packs. Select a collection to filter its assets.
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                  gap: "10px",
                }}
              >
                {collections.map((c) => (
                  <div key={c.id} className="retro-panel" style={{ margin: 0 }}>
                    <div className="retro-panel-header">
                      <span>{c.name}</span>
                    </div>
                    <div className="retro-panel-body">
                      <p style={{ margin: "0 0 8px", fontSize: "12px" }}>{c.description}</p>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span style={{ fontSize: "11px" }}>{c.assetCount} assets</span>
                        <button
                          type="button"
                          className="retro-btn retro-btn-primary"
                          onClick={() => {
                            setCollectionSlug(c.slug);
                            setPage(1);
                          }}
                        >
                          Open Pack
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="studio-asset-filters" style={{ flexWrap: "wrap", gap: "6px" }}>
                {collectionSlug && (
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => {
                      setCollectionSlug("");
                      setPage(1);
                    }}
                  >
                    &larr; All Collections
                  </button>
                )}
                <input
                  type="search"
                  className="retro-input"
                  placeholder="Search 1,200+ patterns, scenes, stamps, fonts..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
                <select
                  className="retro-input"
                  value={aesthetic}
                  onChange={(e) => {
                    setAesthetic(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by aesthetic"
                >
                  <option value="">All Aesthetics</option>
                  <option value="classic_internet">Classic Early Internet</option>
                  <option value="myspace_era">MySpace-Era</option>
                  <option value="y2k">Y2K</option>
                  <option value="pixel_art">Pixel Art</option>
                  <option value="retro_computing">Retro Computing</option>
                  <option value="retro_gaming">Retro Gaming</option>
                  <option value="kawaii">Kawaii</option>
                  <option value="pastel">Pastel</option>
                  <option value="gothic">Gothic</option>
                  <option value="emo">Emo</option>
                  <option value="grunge">Grunge</option>
                  <option value="cyber">Cyber</option>
                  <option value="neon">Neon</option>
                  <option value="vintage">Vintage</option>
                  <option value="botanical">Botanical</option>
                  <option value="celestial">Celestial</option>
                </select>
                <label className="studio-checkbox-label">
                  <input
                    type="checkbox"
                    checked={freeOnly}
                    onChange={(e) => {
                      setFreeOnly(e.target.checked);
                      setPage(1);
                    }}
                  />
                  Free Only
                </label>
                <label className="studio-checkbox-label">
                  <input
                    type="checkbox"
                    checked={favoritesOnly}
                    onChange={(e) => {
                      setFavoritesOnly(e.target.checked);
                      setPage(1);
                    }}
                  />
                  Favorites
                </label>
                <span style={{ fontSize: "12px", marginLeft: "auto" }}>
                  {total} matching assets
                </span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: selectedAsset ? "1fr 270px" : "1fr",
                  gap: "12px",
                  marginTop: "8px",
                }}
              >
                <div>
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
                        const thumbUrl = toWebAssetFileUrl(asset.thumbnailUrl);
                        const isSelected = selectedAsset?.id === asset.id;
                        return (
                          <div
                            key={asset.id}
                            className="studio-asset-card"
                            data-asset-slug={asset.slug}
                            style={{
                              outline: isSelected ? "2px solid #2f5aa0" : undefined,
                              cursor: "pointer",
                            }}
                            onClick={() => setSelectedAsset(asset)}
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
                                backgroundImage: thumbUrl ? undefined : bgCss,
                                backgroundSize:
                                  typeof spec.backgroundSize === "string"
                                    ? spec.backgroundSize
                                    : undefined,
                                color:
                                  typeof spec.textColor === "string" ? spec.textColor : "#ffffff",
                                overflow: "hidden",
                              }}
                            >
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={asset.name}
                                  loading="lazy"
                                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                                />
                              ) : typeof spec.patternText === "string" ? (
                                <span>{spec.patternText}</span>
                              ) : typeof spec.label === "string" ? (
                                <span>
                                  {typeof spec.glyph === "string" ? `${spec.glyph} ` : ""}
                                  {spec.label}
                                </span>
                              ) : typeof spec.cssStack === "string" ? (
                                <span style={{ fontFamily: spec.cssStack, fontSize: "13px" }}>
                                  Aa Bb 04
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
                                  onClick={(e) => {
                                    e.stopPropagation();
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
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleFavorite(asset);
                                  }}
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

                  {!loading && totalPages > 1 && (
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
                        className="retro-btn"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        &larr; Previous
                      </button>
                      <span style={{ fontSize: "12px" }}>
                        Page {page} of {totalPages} ({total} assets)
                      </span>
                      <button
                        type="button"
                        className="retro-btn"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next &rarr;
                      </button>
                    </div>
                  )}
                </div>

                {selectedAsset && (
                  <aside
                    aria-label="Asset Inspector"
                    style={{
                      border: "1px solid #9aa9be",
                      background: "#f8fafd",
                      padding: "10px",
                      fontSize: "12px",
                    }}
                  >
                    <h4 style={{ margin: "0 0 6px" }}>{selectedAsset.name}</h4>
                    <div
                      style={{
                        height: "110px",
                        border: "1px solid #7f8fa6",
                        marginBottom: "8px",
                        backgroundColor: selectedAsset.dominantColor,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        overflow: "hidden",
                      }}
                    >
                      {toWebAssetFileUrl(selectedAsset.displayUrl) ? (
                        <img
                          src={toWebAssetFileUrl(selectedAsset.displayUrl)!}
                          alt={selectedAsset.name}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <span style={{ color: "#ffffff", fontSize: "11px" }}>
                          {selectedAsset.assetType}
                        </span>
                      )}
                    </div>
                    {selectedAsset.description && (
                      <p style={{ margin: "0 0 6px" }}>{selectedAsset.description}</p>
                    )}
                    <div>
                      <strong>Slug:</strong> <code>{selectedAsset.slug}</code>
                    </div>
                    <div>
                      <strong>Aesthetic:</strong> {selectedAsset.aesthetic}
                    </div>
                    <div>
                      <strong>License:</strong> {selectedAsset.licenseSpdx} (
                      {selectedAsset.sourceType})
                    </div>
                    <div>
                      <strong>Creator:</strong> {selectedAsset.creatorAttribution}
                    </div>
                    <div>
                      <strong>Tier:</strong> {selectedAsset.entitlementTier}
                    </div>
                    {selectedAsset.width && selectedAsset.height && (
                      <div>
                        <strong>Size:</strong> {selectedAsset.width}&times;{selectedAsset.height}px
                        {selectedAsset.isSeamless ? " (seamless)" : ""}
                      </div>
                    )}
                    <div style={{ marginTop: "8px", display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        className="retro-btn retro-btn-primary"
                        onClick={() => {
                          void recordStudioAssetUse(csrfToken, selectedAsset.id);
                          onSelectAsset(selectedAsset);
                          onClose();
                        }}
                      >
                        Apply Asset
                      </button>
                      <button
                        type="button"
                        className="retro-btn"
                        onClick={() => void handleToggleFavorite(selectedAsset)}
                      >
                        {selectedAsset.isFavorited ? "★ Saved" : "☆ Favorite"}
                      </button>
                    </div>
                  </aside>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
