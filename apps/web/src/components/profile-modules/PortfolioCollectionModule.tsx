"use client";

import { useEffect, useMemo, useState } from "react";
import {
  PORTFOLIO_DISCIPLINE_LABELS,
  type AnchoredProfileDecoration,
  type BoundedPartStyle,
  type ModulePartKey,
  type PortfolioDiscipline,
  type ProfileModuleInstance,
} from "@retro-social/shared";
import {
  fetchPublicPortfolioCollectionItems,
  resolvePortfolioMediaUrl,
  type PublicPortfolioItem,
} from "../../lib/portfolio-api";
import { ModuleStyleWrapper, partStyleToCss } from "./ModuleStyleWrapper";
import { NativeWaveformPlayer } from "./NativeWaveformPlayer";

/**
 * Reusable multi-discipline Creative Portfolio module supporting Demo Reels, Video & Film,
 * Animation, Photography, Music & Audio, Sound Design, 3D Artwork (turntable/static),
 * Engineering & Hardware, Software & Game Development, Writing & Scripts, Graphic Design,
 * and Custom Creative Projects.
 */
export function PortfolioCollectionModule({
  username,
  module,
  partStyles,
  decorations,
  activeLocale,
  highContrastMode,
}: {
  username: string;
  module: ProfileModuleInstance;
  partStyles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  decorations?: AnchoredProfileDecoration[];
  activeLocale: string;
  highContrastMode: string;
}) {
  const discipline = String(module.config.discipline ?? "custom_creative") as PortfolioDiscipline;
  const collectionSlug = String(module.config.collectionSlug ?? "");
  const inlineItems = useMemo(
    () =>
      Array.isArray(module.config.items) ? (module.config.items as PublicPortfolioItem[]) : [],
    [module.config.items],
  );
  const [items, setItems] = useState<PublicPortfolioItem[]>(inlineItems);
  const [selectedTag, setSelectedTag] = useState<string>("all");
  const [activeAudioId, setActiveAudioId] = useState<string | null>(inlineItems[0]?.id ?? null);
  const [detailItem, setDetailItem] = useState<PublicPortfolioItem | null>(null);

  useEffect(() => {
    if (!collectionSlug || inlineItems.length > 0) {
      setItems(inlineItems);
      return;
    }
    let active = true;
    void fetchPublicPortfolioCollectionItems(username, collectionSlug).then((res) => {
      if (active && res.ok) {
        setItems(res.data.items);
        setActiveAudioId(res.data.items[0]?.id ?? null);
      }
    });
    return () => {
      active = false;
    };
  }, [username, collectionSlug, inlineItems]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const it of items) {
      for (const t of it.toolsTagsJson ?? []) s.add(t);
    }
    return Array.from(s).slice(0, 8);
  }, [items]);

  const filtered = useMemo(
    () =>
      selectedTag === "all"
        ? items
        : items.filter((it) => (it.toolsTagsJson ?? []).includes(selectedTag)),
    [items, selectedTag],
  );

  const isAudioDiscipline = discipline === "music_audio" || discipline === "sound_design";
  const cardStyle = partStyleToCss(partStyles.card, highContrastMode);
  const captionStyle = partStyleToCss(partStyles.caption, highContrastMode);
  const modalStyle = partStyleToCss(partStyles.modal, highContrastMode);
  const title =
    module.localizedTitles?.[activeLocale] ??
    module.title ??
    PORTFOLIO_DISCIPLINE_LABELS[discipline] ??
    "Creative Portfolio";

  const selectedAudioItem = filtered.find((i) => i.id === activeAudioId) ?? filtered[0] ?? null;

  return (
    <ModuleStyleWrapper
      instanceId={module.instanceId}
      type="portfolio_collection"
      title={title}
      headerRight={
        <span style={{ fontSize: "11px", fontWeight: 400 }}>
          {PORTFOLIO_DISCIPLINE_LABELS[discipline]} &middot; {filtered.length}
        </span>
      }
      partStyles={partStyles}
      decorations={decorations}
      highContrastMode={highContrastMode}
    >
      {allTags.length > 0 && (
        <div
          className="ps-part-filter_bar"
          style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginBottom: "9px" }}
        >
          <button
            type="button"
            onClick={() => setSelectedTag("all")}
            className={`retro-btn${selectedTag === "all" ? " retro-btn-primary" : ""}`}
            style={{ fontSize: "10.5px", padding: "2px 6px" }}
          >
            All
          </button>
          {allTags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSelectedTag(t)}
              className={`retro-btn${selectedTag === t ? " retro-btn-primary" : ""}`}
              style={{ fontSize: "10.5px", padding: "2px 6px" }}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {isAudioDiscipline && selectedAudioItem && selectedAudioItem.media[0] && (
        <div style={{ marginBottom: "10px" }}>
          <div style={{ fontWeight: 700, fontSize: "12px", marginBottom: "4px" }}>
            Track: {selectedAudioItem.title}
          </div>
          <NativeWaveformPlayer
            mediaKind="audio"
            src={
              selectedAudioItem.media[0].url
                ? resolvePortfolioMediaUrl(selectedAudioItem.media[0])
                : null
            }
            title={selectedAudioItem.title}
            durationMs={selectedAudioItem.media[0].durationMs}
            waveformPeaks={selectedAudioItem.media[0].waveformPeaksJsonb}
            partStyles={partStyles}
            highContrastMode={highContrastMode}
            hasPlaylist={filtered.length > 1}
            onPrev={() => {
              const i = filtered.findIndex((x) => x.id === selectedAudioItem.id);
              const prev = filtered[(i - 1 + filtered.length) % filtered.length];
              if (prev) setActiveAudioId(prev.id);
            }}
            onNext={() => {
              const i = filtered.findIndex((x) => x.id === selectedAudioItem.id);
              const next = filtered[(i + 1) % filtered.length];
              if (next) setActiveAudioId(next.id);
            }}
          />
        </div>
      )}

      <div
        className="ps-portfolio-grid"
        data-testid={`portfolio-grid-${module.instanceId}`}
        data-portfolio-discipline={discipline}
        style={{
          display: "grid",
          gridTemplateColumns:
            discipline === "photography" ||
            discipline === "graphic_design" ||
            discipline === "artwork_3d"
              ? "repeat(auto-fill, minmax(175px, 1fr))"
              : "repeat(auto-fill, minmax(220px, 1fr))",
          gap: "10px",
        }}
      >
        {filtered.map((item) => {
          const primary = item.media[0];
          const isImg = Boolean(
            primary && (primary.mediaKind === "image" || primary.mediaKind === "animated_image"),
          );
          const imgUrl = isImg && primary ? resolvePortfolioMediaUrl(primary) : null;
          const m = item.metadataJsonb ?? {};

          return (
            <article
              key={item.id}
              className="ps-part-card"
              data-testid={`portfolio-card-${item.id}`}
              style={{
                border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                background: "var(--ps-owner-surface-alt, #f4f6f9)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                ...cardStyle,
              }}
            >
              {imgUrl && (
                <button
                  type="button"
                  onClick={() => setDetailItem(item)}
                  style={{
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                  }}
                >
                  <img
                    src={imgUrl}
                    alt={primary?.altText || item.title}
                    style={{ width: "100%", height: "140px", objectFit: "cover", display: "block" }}
                  />
                </button>
              )}

              <div
                className="ps-part-caption"
                style={{ padding: "8px 9px", fontSize: "11.5px", ...captionStyle }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: "6px",
                    marginBottom: "3px",
                  }}
                >
                  <strong>{item.title}</strong>
                  {item.createdYearMonth && (
                    <span className="retro-help" style={{ fontSize: "10.5px" }}>
                      {item.createdYearMonth}
                    </span>
                  )}
                </div>
                <p style={{ margin: "0 0 6px", fontSize: "11.5px" }}>{item.description}</p>

                {/* Discipline-specific metadata badges (EXIF, BPM, Tech Stack, Specs) */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginBottom: "6px" }}>
                  {typeof m.camera === "string" && <span className="ps-meta-chip">{m.camera}</span>}
                  {typeof m.lens === "string" && <span className="ps-meta-chip">{m.lens}</span>}
                  {typeof m.bpm === "number" && <span className="ps-meta-chip">{m.bpm} BPM</span>}
                  {typeof m.musicalKey === "string" && (
                    <span className="ps-meta-chip">Key: {m.musicalKey}</span>
                  )}
                  {typeof m.repoLanguage === "string" && (
                    <span className="ps-meta-chip">{m.repoLanguage}</span>
                  )}
                  {typeof m.architecture === "string" && (
                    <span className="ps-meta-chip">{m.architecture}</span>
                  )}
                  {(item.toolsTagsJson ?? []).slice(0, 3).map((t) => (
                    <span key={t} className="ps-meta-chip">
                      {t}
                    </span>
                  ))}
                </div>

                <div style={{ display: "flex", gap: "6px" }}>
                  {isAudioDiscipline && (
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      style={{ fontSize: "10.5px", padding: "2px 7px" }}
                      onClick={() => setActiveAudioId(item.id)}
                    >
                      Load Track
                    </button>
                  )}
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ fontSize: "10.5px", padding: "2px 7px" }}
                    onClick={() => setDetailItem(item)}
                  >
                    Inspect
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Project details for ${detailItem.title}`}
          data-testid="portfolio-detail-modal"
          onClick={() => setDetailItem(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.72)",
            zIndex: 60,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            className="ps-part-modal"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "var(--ps-owner-surface, #ffffff)",
              color: "var(--ps-owner-text, #1a1a1a)",
              border: "2px solid var(--ps-owner-border-color, #184682)",
              maxWidth: "760px",
              width: "100%",
              maxHeight: "90vh",
              overflow: "auto",
              padding: "14px",
              ...modalStyle,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "10px",
              }}
            >
              <h3 style={{ margin: 0, fontSize: "16px" }}>{detailItem.title}</h3>
              <button type="button" className="retro-btn" onClick={() => setDetailItem(null)}>
                Close
              </button>
            </div>
            {detailItem.media[0] &&
              (detailItem.media[0].mediaKind === "image" ||
                detailItem.media[0].mediaKind === "animated_image") && (
                <img
                  src={resolvePortfolioMediaUrl(detailItem.media[0])}
                  alt={detailItem.title}
                  style={{
                    width: "100%",
                    maxHeight: "400px",
                    objectFit: "contain",
                    background: "#111",
                    marginBottom: "10px",
                  }}
                />
              )}
            {detailItem.media[0] &&
              (detailItem.media[0].mediaKind === "audio" ||
                detailItem.media[0].mediaKind === "video") && (
                <div style={{ marginBottom: "10px" }}>
                  <NativeWaveformPlayer
                    mediaKind={detailItem.media[0].mediaKind}
                    src={
                      detailItem.media[0].url ? resolvePortfolioMediaUrl(detailItem.media[0]) : null
                    }
                    title={detailItem.title}
                    durationMs={detailItem.media[0].durationMs}
                    waveformPeaks={detailItem.media[0].waveformPeaksJsonb}
                    partStyles={partStyles}
                    highContrastMode={highContrastMode}
                  />
                </div>
              )}
            <p style={{ margin: "0 0 8px", fontSize: "12.5px", whiteSpace: "pre-wrap" }}>
              {detailItem.description}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", fontSize: "11.5px" }}>
              {detailItem.toolsTagsJson.length > 0 && (
                <span>
                  <strong>Stack / Tools:</strong> {detailItem.toolsTagsJson.join(", ")}
                </span>
              )}
              {detailItem.creditsText && (
                <span>
                  <strong>Credits:</strong> {detailItem.creditsText}
                </span>
              )}
              <span>
                <strong>Rights:</strong> {detailItem.rightsDeclaration}
              </span>
            </div>
          </div>
        </div>
      )}
    </ModuleStyleWrapper>
  );
}
