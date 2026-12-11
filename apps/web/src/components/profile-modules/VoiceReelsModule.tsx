"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  AnchoredProfileDecoration,
  BoundedPartStyle,
  ModulePartKey,
  ProfileModuleInstance,
} from "@retro-social/shared";
import {
  fetchPublicPortfolioCollectionItems,
  resolvePortfolioMediaUrl,
  type PublicPortfolioItem,
} from "../../lib/portfolio-api";
import { ModuleStyleWrapper, partStyleToCss } from "./ModuleStyleWrapper";
import { NativeWaveformPlayer } from "./NativeWaveformPlayer";

const LANG_LABEL: Record<string, string> = {
  en: "English",
  ja: "日本語 (Japanese)",
  es: "Español",
  fr: "Français",
  ko: "한국어",
  de: "Deutsch",
};

export function VoiceReelsModule({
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
  const collectionSlug = String(module.config.collectionSlug ?? "");
  const inlineItems = useMemo(
    () =>
      Array.isArray(module.config.items) ? (module.config.items as PublicPortfolioItem[]) : [],
    [module.config.items],
  );

  const [items, setItems] = useState<PublicPortfolioItem[]>(inlineItems);
  const [selectedLang, setSelectedLang] = useState<string>("all");
  const [selectedStyle, setSelectedStyle] = useState<string>("all");
  const [selectedTone, setSelectedTone] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortMode, setSortMode] = useState<"manual" | "newest" | "popular" | "duration">("manual");
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [detailItem, setDetailItem] = useState<PublicPortfolioItem | null>(null);

  useEffect(() => {
    if (!collectionSlug || inlineItems.length > 0) {
      setItems(inlineItems);
      return;
    }
    let active = true;
    void fetchPublicPortfolioCollectionItems(username, collectionSlug, { sort: sortMode }).then(
      (res) => {
        if (active && res.ok) setItems(res.data.items);
      },
    );
    return () => {
      active = false;
    };
  }, [username, collectionSlug, sortMode, inlineItems]);

  const facets = useMemo(() => {
    const languages = new Set<string>();
    const styles = new Set<string>();
    const tones = new Set<string>();
    for (const it of items) {
      const lang = String(it.metadataJsonb?.language ?? it.locale ?? "en");
      if (lang) languages.add(lang);
      const st = String(it.metadataJsonb?.performanceStyle ?? "");
      if (st) styles.add(st);
      const tn = String(it.metadataJsonb?.tone ?? "");
      if (tn) tones.add(tn);
    }
    return {
      languages: Array.from(languages),
      styles: Array.from(styles),
      tones: Array.from(tones),
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = items.filter((it) => {
      const m = it.metadataJsonb ?? {};
      const lang = String(m.language ?? it.locale ?? "en");
      if (selectedLang !== "all" && lang !== selectedLang) return false;
      if (selectedStyle !== "all" && String(m.performanceStyle ?? "") !== selectedStyle)
        return false;
      if (selectedTone !== "all" && String(m.tone ?? "") !== selectedTone) return false;
      if (q) {
        const hay = [
          it.title,
          it.description,
          String(m.character ?? ""),
          String(m.accent ?? ""),
          String(m.emotion ?? ""),
          String(m.vocalTexture ?? ""),
          String(m.performanceStyle ?? ""),
          String(m.tone ?? ""),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === "newest") {
      list = [...list].sort((a, b) =>
        (b.createdYearMonth ?? b.createdAt).localeCompare(a.createdYearMonth ?? a.createdAt),
      );
    } else if (sortMode === "popular") {
      list = [...list].sort(
        (a, b) => b.favoriteCount - a.favoriteCount || b.viewCount - a.viewCount,
      );
    } else if (sortMode === "duration") {
      list = [...list].sort(
        (a, b) => (a.media[0]?.durationMs ?? 0) - (b.media[0]?.durationMs ?? 0),
      );
    } else {
      list = [...list].sort((a, b) => a.displayOrder - b.displayOrder);
    }
    return list;
  }, [items, selectedLang, selectedStyle, selectedTone, searchQuery, sortMode]);

  const activeItem = filteredItems[activeIndex] ?? filteredItems[0] ?? null;
  const activeMedia =
    activeItem?.media.find((m) => m.role === "audio_track" || m.role === "video_clip") ??
    activeItem?.media[0] ??
    null;

  const filterBarStyle = partStyleToCss(partStyles.filters, highContrastMode);
  const cardStyle = partStyleToCss(partStyles.card, highContrastMode);
  const modalStyle = partStyleToCss(partStyles.modal, highContrastMode);
  const title = module.localizedTitles?.[activeLocale] ?? module.title ?? "Voice Reels & Demos";

  return (
    <ModuleStyleWrapper
      instanceId={module.instanceId}
      type="voice_reels"
      title={title}
      headerRight={
        <span style={{ fontSize: "11px", fontWeight: 400 }}>
          {filteredItems.length} reel{filteredItems.length === 1 ? "" : "s"}
        </span>
      }
      partStyles={partStyles}
      decorations={decorations}
      highContrastMode={highContrastMode}
    >
      {/* Language Tabs + Multi-Facet Voice Filters */}
      <div
        className="ps-part-filter_bar"
        data-testid={`voice-filter-bar-${module.instanceId}`}
        style={{
          display: "grid",
          gap: "8px",
          marginBottom: "10px",
          ...filterBarStyle,
        }}
      >
        {facets.languages.length > 1 && (
          <div
            role="tablist"
            aria-label="Voice reel languages"
            style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedLang === "all"}
              onClick={() => {
                setSelectedLang("all");
                setActiveIndex(0);
              }}
              className={`retro-btn${selectedLang === "all" ? " retro-btn-primary" : ""}`}
              style={{ fontSize: "11px", padding: "2px 8px" }}
            >
              All Languages ({items.length})
            </button>
            {facets.languages.map((lang) => (
              <button
                key={lang}
                type="button"
                role="tab"
                aria-selected={selectedLang === lang}
                data-testid={`voice-lang-tab-${lang}`}
                onClick={() => {
                  setSelectedLang(lang);
                  setActiveIndex(0);
                }}
                className={`retro-btn${selectedLang === lang ? " retro-btn-primary" : ""}`}
                style={{ fontSize: "11px", padding: "2px 8px" }}
              >
                {LANG_LABEL[lang] ?? lang.toUpperCase()}
              </button>
            ))}
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search tone, character, accent, emotion..."
            aria-label={`Search ${title}`}
            className="retro-input"
            style={{ flex: "1 1 160px", fontSize: "11.5px", padding: "3px 6px" }}
          />
          {facets.styles.length > 0 && (
            <select
              aria-label="Filter by performance style"
              value={selectedStyle}
              onChange={(e) => {
                setSelectedStyle(e.target.value);
                setActiveIndex(0);
              }}
              className="retro-input"
              style={{ fontSize: "11px", padding: "3px 6px" }}
            >
              <option value="all">Style: All</option>
              {facets.styles.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          {facets.tones.length > 0 && (
            <select
              aria-label="Filter by tone"
              value={selectedTone}
              onChange={(e) => {
                setSelectedTone(e.target.value);
                setActiveIndex(0);
              }}
              className="retro-input"
              style={{ fontSize: "11px", padding: "3px 6px" }}
            >
              <option value="all">Tone: All</option>
              {facets.tones.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Sort voice reels"
            value={sortMode}
            onChange={(e) =>
              setSortMode(e.target.value as "manual" | "newest" | "popular" | "duration")
            }
            className="retro-input"
            style={{ fontSize: "11px", padding: "3px 6px" }}
          >
            <option value="manual">Manual Order</option>
            <option value="newest">Newest</option>
            <option value="popular">Popular</option>
            <option value="duration">Shortest First</option>
          </select>
        </div>
      </div>

      {/* Active Reel Native Waveform Player */}
      {activeItem && activeMedia && (
        <div style={{ marginBottom: "10px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "5px",
              gap: "8px",
            }}
          >
            <strong style={{ fontSize: "12.5px" }}>Now Selected: {activeItem.title}</strong>
            <button
              type="button"
              className="retro-btn"
              style={{ fontSize: "11px" }}
              data-testid={`voice-detail-open-${activeItem.id}`}
              onClick={() => setDetailItem(activeItem)}
            >
              Open Detail Sheet
            </button>
          </div>
          <NativeWaveformPlayer
            mediaKind={activeMedia.mediaKind === "video" ? "video" : "audio"}
            src={activeMedia.url ? resolvePortfolioMediaUrl(activeMedia) : null}
            posterUrl={
              activeItem.media.find((m) => m.role === "poster")
                ? resolvePortfolioMediaUrl(activeItem.media.find((m) => m.role === "poster")!)
                : null
            }
            title={activeItem.title}
            durationMs={activeMedia.durationMs}
            waveformPeaks={activeMedia.waveformPeaksJsonb}
            partStyles={partStyles}
            highContrastMode={highContrastMode}
            hasPlaylist={filteredItems.length > 1}
            onPrev={() =>
              setActiveIndex((idx) => (idx - 1 + filteredItems.length) % filteredItems.length)
            }
            onNext={() => setActiveIndex((idx) => (idx + 1) % filteredItems.length)}
          />
        </div>
      )}

      {/* Voice Reel List with Rich Vocal Metadata Chips */}
      <div style={{ display: "grid", gap: "7px" }}>
        {filteredItems.map((it, idx) => {
          const m = it.metadataJsonb ?? {};
          const isSelected = activeItem?.id === it.id;
          const chips = [
            m.language ? (LANG_LABEL[String(m.language)] ?? String(m.language)) : null,
            m.performanceStyle ? String(m.performanceStyle) : null,
            m.tone ? `Tone: ${String(m.tone)}` : null,
            m.accent ? `Accent: ${String(m.accent)}` : null,
            m.emotion ? `Emotion: ${String(m.emotion)}` : null,
            m.vocalTexture ? `Texture: ${String(m.vocalTexture)}` : null,
            m.character ? `Character: ${String(m.character)}` : null,
          ].filter(Boolean) as string[];

          return (
            <div
              key={it.id}
              className="ps-part-card"
              data-testid={`voice-reel-row-${it.id}`}
              style={{
                border: isSelected
                  ? "2px solid var(--ps-owner-accent, #184682)"
                  : "1px solid var(--ps-owner-border-color, #8b9bb4)",
                background: "var(--ps-owner-surface-alt, #f4f6f9)",
                padding: "8px 10px",
                ...cardStyle,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "4px",
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    fontWeight: 700,
                    color: "var(--ps-owner-link, #184682)",
                    textAlign: "left",
                    fontSize: "12.5px",
                  }}
                >
                  {isSelected ? "▶ " : ""}
                  {it.title}
                </button>
                <div style={{ display: "inline-flex", gap: "5px", alignItems: "center" }}>
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ fontSize: "10.5px", padding: "2px 6px" }}
                    onClick={() => {
                      setActiveIndex(idx);
                      setDetailItem(it);
                    }}
                  >
                    Details
                  </button>
                </div>
              </div>

              {it.description && (
                <p style={{ margin: "0 0 5px", fontSize: "11.5px" }}>{it.description}</p>
              )}

              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                {chips.map((ch) => (
                  <span
                    key={ch}
                    style={{
                      fontSize: "10.5px",
                      padding: "1px 6px",
                      border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                      background: "var(--ps-owner-surface, #ffffff)",
                    }}
                  >
                    {ch}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Connected Media-and-Description Detail Modal (Audio & Video Layouts) */}
      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Voice reel detail window for ${detailItem.title}`}
          data-testid="voice-detail-modal"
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

            {detailItem.media[0] && (
              <div style={{ marginBottom: "10px" }}>
                <NativeWaveformPlayer
                  mediaKind={detailItem.media[0].mediaKind === "video" ? "video" : "audio"}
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

            <p style={{ margin: "0 0 8px", fontSize: "12.5px" }}>{detailItem.description}</p>
            {typeof detailItem.metadataJsonb?.transcript === "string" && (
              <div
                style={{
                  border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                  background: "var(--ps-owner-surface-alt, #f4f6f9)",
                  padding: "8px 10px",
                  marginBottom: "8px",
                  fontSize: "11.5px",
                }}
              >
                <strong>Script / Transcript:</strong>
                <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
                  {String(detailItem.metadataJsonb.transcript)}
                </p>
              </div>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", fontSize: "11.5px" }}>
              {detailItem.creditsText && (
                <span>
                  <strong>Credits:</strong> {detailItem.creditsText}
                </span>
              )}
              {detailItem.toolsTagsJson.length > 0 && (
                <span>
                  <strong>Studio / Mic Chain:</strong> {detailItem.toolsTagsJson.join(", ")}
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
