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
  toggleFavoritePortfolioItem,
  type PublicPortfolioItem,
} from "../../lib/portfolio-api";
import { ModuleStyleWrapper, partStyleToCss } from "./ModuleStyleWrapper";

export function ArtGalleryModule({
  username,
  module,
  partStyles,
  decorations,
  activeLocale,
  csrfToken,
  isAuthenticated,
  highContrastMode,
}: {
  username: string;
  module: ProfileModuleInstance;
  partStyles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  decorations?: AnchoredProfileDecoration[];
  activeLocale: string;
  csrfToken: string | null;
  isAuthenticated: boolean;
  highContrastMode: string;
}) {
  const collectionSlug = String(module.config.collectionSlug ?? "");
  const inlineItems = useMemo(
    () =>
      Array.isArray(module.config.items) ? (module.config.items as PublicPortfolioItem[]) : [],
    [module.config.items],
  );
  const preset = String(module.preset ?? module.config.preset ?? "six_artwork_showcase");
  const enableFavorites = module.config.enableFavorites !== false;

  const [items, setItems] = useState<PublicPortfolioItem[]>(inlineItems);
  const [sortMode, setSortMode] = useState<"manual" | "newest" | "popular">(
    (module.config.sortMode as "manual" | "newest" | "popular") ?? "manual",
  );
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [wipToggleByItem, setWipToggleByItem] = useState<Record<string, "final" | "wip">>({});
  const [favoritedIds, setFavoritedIds] = useState<Record<string, boolean>>({});
  const [lightboxItem, setLightboxItem] = useState<PublicPortfolioItem | null>(null);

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

  useEffect(() => {
    if (!lightboxItem) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxItem(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxItem]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      const cat = String(it.metadataJsonb?.category ?? "").trim();
      if (cat) set.add(cat);
    }
    return Array.from(set);
  }, [items]);

  const visibleItems = useMemo(() => {
    let list = items.filter((it) => {
      if (selectedCategory === "all") return true;
      return String(it.metadataJsonb?.category ?? "") === selectedCategory;
    });
    if (sortMode === "newest") {
      list = [...list].sort((a, b) =>
        (b.createdYearMonth ?? b.createdAt).localeCompare(a.createdYearMonth ?? a.createdAt),
      );
    } else if (sortMode === "popular") {
      list = [...list].sort(
        (a, b) => b.favoriteCount - a.favoriteCount || b.viewCount - a.viewCount,
      );
    } else {
      list = [...list].sort((a, b) => a.displayOrder - b.displayOrder);
    }
    return list;
  }, [items, selectedCategory, sortMode]);

  const cardStyle = partStyleToCss(partStyles.card, highContrastMode);
  const thumbnailStyle = partStyleToCss(partStyles.thumb, highContrastMode);
  const captionStyle = partStyleToCss(partStyles.caption, highContrastMode);
  const filterBarStyle = partStyleToCss(partStyles.filters, highContrastMode);
  const modalStyle = partStyleToCss(partStyles.modal, highContrastMode);

  const aspectRatio =
    preset === "portrait_grid" ? "3 / 4" : preset === "landscape_grid" ? "16 / 10" : "1 / 1";

  const title = module.localizedTitles?.[activeLocale] ?? module.title ?? "Art Gallery";

  async function handleFavorite(item: PublicPortfolioItem) {
    if (!isAuthenticated || !csrfToken) return;
    const next = !favoritedIds[item.id];
    const res = await toggleFavoritePortfolioItem(item.id, next, csrfToken);
    if (res.ok) {
      setFavoritedIds((prev) => ({ ...prev, [item.id]: res.data.favorited }));
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, favoriteCount: res.data.favoriteCount } : it,
        ),
      );
    }
  }

  return (
    <ModuleStyleWrapper
      instanceId={module.instanceId}
      type="art_gallery"
      title={title}
      headerRight={
        <span style={{ fontSize: "11px", fontWeight: 400 }}>
          {visibleItems.length} artwork{visibleItems.length === 1 ? "" : "s"}
        </span>
      }
      partStyles={partStyles}
      decorations={decorations}
      highContrastMode={highContrastMode}
    >
      {/* Category & Sort Bar */}
      <div
        className="ps-part-filter_bar"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "6px",
          marginBottom: "10px",
          ...filterBarStyle,
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={`retro-btn${selectedCategory === "all" ? " retro-btn-primary" : ""}`}
            style={{ fontSize: "11px", padding: "2px 7px" }}
          >
            All
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`retro-btn${selectedCategory === cat ? " retro-btn-primary" : ""}`}
              style={{ fontSize: "11px", padding: "2px 7px" }}
            >
              {cat}
            </button>
          ))}
        </div>

        <label
          style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px" }}
        >
          <span>Sort:</span>
          <select
            aria-label={`Sort ${title}`}
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as "manual" | "newest" | "popular")}
            className="retro-input"
            style={{ padding: "2px 6px", fontSize: "11px" }}
          >
            <option value="manual">Manual Order</option>
            <option value="newest">Newest</option>
            <option value="popular">Most Popular</option>
          </select>
        </label>
      </div>

      {/* Art Gallery Grid (Default Six-Artwork Showcase 3x2) */}
      <div
        className={`ps-art-gallery-grid ps-art-preset-${preset}`}
        data-testid={`art-gallery-grid-${module.instanceId}`}
        data-gallery-preset={preset}
      >
        {visibleItems.map((item) => {
          const finalMedia =
            item.media.find((m) => m.role === "final") ??
            item.media.find((m) => m.role === "primary") ??
            item.media[0];
          const wipMedia = item.media.find((m) => m.role === "wip");
          const activeMode = wipToggleByItem[item.id] ?? "final";
          const displayMedia = activeMode === "wip" && wipMedia ? wipMedia : finalMedia;
          const imgUrl = displayMedia ? resolvePortfolioMediaUrl(displayMedia) : null;

          return (
            <article
              key={item.id}
              className="ps-part-card ps-art-card"
              data-testid={`artwork-card-${item.id}`}
              style={{
                border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                background: "var(--ps-owner-surface-alt, #f4f6f9)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                ...cardStyle,
              }}
            >
              <button
                type="button"
                className="ps-part-thumbnail"
                onClick={() => setLightboxItem(item)}
                aria-label={`Inspect artwork ${item.title}`}
                style={{
                  padding: 0,
                  border: "none",
                  background: "var(--ps-owner-surface, #ffffff)",
                  cursor: "pointer",
                  position: "relative",
                  aspectRatio: preset === "masonry" ? undefined : aspectRatio,
                  overflow: "hidden",
                  width: "100%",
                  ...thumbnailStyle,
                }}
              >
                {imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={displayMedia?.altText || item.title}
                    style={{
                      width: "100%",
                      height: preset === "masonry" ? "auto" : "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                ) : (
                  <div style={{ padding: "28px 10px", fontSize: "11px" }}>{item.title}</div>
                )}
                {item.isFeatured && (
                  <span
                    style={{
                      position: "absolute",
                      top: "6px",
                      left: "6px",
                      background: "var(--ps-owner-accent, #184682)",
                      color: "#ffffff",
                      fontSize: "10px",
                      fontWeight: 700,
                      padding: "1px 5px",
                    }}
                  >
                    FEATURED
                  </span>
                )}
              </button>

              <div
                className="ps-part-caption"
                style={{ padding: "7px 8px", fontSize: "11.5px", ...captionStyle }}
              >
                <div style={{ fontWeight: 700, marginBottom: "2px" }}>{item.title}</div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "4px",
                    fontSize: "10.5px",
                  }}
                >
                  <span>{item.createdYearMonth ?? ""}</span>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    {wipMedia && (
                      <button
                        type="button"
                        className="retro-btn"
                        style={{ fontSize: "10px", padding: "1px 4px" }}
                        onClick={() =>
                          setWipToggleByItem((prev) => ({
                            ...prev,
                            [item.id]: activeMode === "wip" ? "final" : "wip",
                          }))
                        }
                      >
                        {activeMode === "wip" ? "Final" : "WIP"}
                      </button>
                    )}
                    {enableFavorites && (
                      <button
                        type="button"
                        className="retro-btn"
                        style={{ fontSize: "10px", padding: "1px 5px" }}
                        disabled={!isAuthenticated}
                        title={isAuthenticated ? "Favorite artwork" : "Sign in to favorite"}
                        onClick={() => void handleFavorite(item)}
                      >
                        {favoritedIds[item.id] ? "★" : "☆"} {item.favoriteCount}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Full-Resolution Accessible Lightbox Detail Modal */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Artwork details for ${lightboxItem.title}`}
          data-testid="art-gallery-lightbox"
          onClick={() => setLightboxItem(null)}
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
              maxWidth: "820px",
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
              <h3 style={{ margin: 0, fontSize: "16px" }}>{lightboxItem.title}</h3>
              <button
                type="button"
                className="retro-btn"
                onClick={() => setLightboxItem(null)}
                data-testid="lightbox-close-btn"
              >
                Close
              </button>
            </div>

            {lightboxItem.media[0] && (
              <img
                src={resolvePortfolioMediaUrl(
                  wipToggleByItem[lightboxItem.id] === "wip"
                    ? (lightboxItem.media.find((m) => m.role === "wip") ?? lightboxItem.media[0])
                    : (lightboxItem.media.find((m) => m.role === "final") ?? lightboxItem.media[0]),
                )}
                alt={lightboxItem.title}
                style={{
                  width: "100%",
                  maxHeight: "480px",
                  objectFit: "contain",
                  background: "#111",
                  marginBottom: "10px",
                }}
              />
            )}

            <p style={{ margin: "0 0 8px", fontSize: "12.5px" }}>{lightboxItem.description}</p>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "11.5px" }}>
              {lightboxItem.createdYearMonth && (
                <span>
                  <strong>Date:</strong> {lightboxItem.createdYearMonth}
                </span>
              )}
              {lightboxItem.toolsTagsJson.length > 0 && (
                <span>
                  <strong>Tools:</strong> {lightboxItem.toolsTagsJson.join(", ")}
                </span>
              )}
              {lightboxItem.creditsText && (
                <span>
                  <strong>Credits:</strong> {lightboxItem.creditsText}
                </span>
              )}
              <span>
                <strong>Rights:</strong> {lightboxItem.rightsDeclaration}
              </span>
            </div>
          </div>
        </div>
      )}
    </ModuleStyleWrapper>
  );
}
