"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CURATED_STUDIO_FONTS,
  PORTFOLIO_DISCIPLINES,
  PORTFOLIO_DISCIPLINE_LABELS,
  PROFILE_MODULE_REGISTRY,
  type AnchoredProfileDecoration,
  type BoundedAnimationPreset,
  type BoundedPartStyle,
  type CuratedStudioFontId,
  type DecorationEdgeAnchor,
  type ModulePartKey,
  type PersonalNavigationConfig,
  type PortfolioDiscipline,
  type ProfileLayoutDocumentV2,
  type ProfileLayoutRowKind,
  type ProfileModuleCategory,
  type ProfileModuleDefinition,
  type ProfileModuleInstance,
  type SanitizerDiagnostic,
} from "@retro-social/shared";
import {
  compileStudioModuleCss,
  createPortfolioCollection,
  createPortfolioItem,
  deletePortfolioCollection,
  fetchMyApprovedMedia,
  fetchMyPortfolioCollections,
  upsertProfileTranslation,
  type OwnerApprovedMediaItem,
  type OwnerPortfolioCollection,
} from "../../lib/portfolio-api";

const ROW_KINDS: Array<{ id: ProfileLayoutRowKind; label: string }> = [
  { id: "full_width", label: "Full Width (1 col)" },
  { id: "two_column_classic", label: "Two Column Classic" },
  { id: "two_column_wide_right", label: "Sidebar + Wide Right" },
  { id: "two_column_equal", label: "Two Equal Columns" },
  { id: "three_column", label: "Three Columns" },
  { id: "nested_group", label: "Nested Boxed Group" },
];

const EDGE_ANCHORS: DecorationEdgeAnchor[] = [
  "top_left",
  "top_center",
  "top_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
  "header_left",
  "header_right",
  "divider_center",
  "card_corner",
];

const CATEGORIES: Array<{ id: ProfileModuleCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "personal_social", label: "Personal & Social" },
  { id: "visual_art", label: "Art & Visuals" },
  { id: "audio_voice", label: "Voice & Audio" },
  { id: "video_motion", label: "Video & Motion" },
  { id: "interactive_tech", label: "Tech & Engineering" },
  { id: "website_chrome", label: "Website Chrome" },
];

function generateClientCanonicalCss(doc: ProfileLayoutDocumentV2): string {
  const blocks: string[] = [];
  for (const mod of doc.modules) {
    for (const [part, style] of Object.entries(mod.styles ?? {})) {
      if (!style) continue;
      const decls: string[] = [];
      if (style.backgroundColor) decls.push(`  background-color: ${style.backgroundColor};`);
      if (style.backgroundGradient) decls.push(`  background-image: ${style.backgroundGradient};`);
      if (style.color) decls.push(`  color: ${style.color};`);
      if (style.borderColor) decls.push(`  border-color: ${style.borderColor};`);
      if (style.borderStyle) decls.push(`  border-style: ${style.borderStyle};`);
      if (typeof style.borderWidthPx === "number") {
        decls.push(`  border-width: ${style.borderWidthPx}px;`);
      }
      if (typeof style.borderRadiusPx === "number") {
        decls.push(`  border-radius: ${style.borderRadiusPx}px;`);
      }
      if (typeof style.paddingPx === "number") decls.push(`  padding: ${style.paddingPx}px;`);
      if (typeof style.gapPx === "number") decls.push(`  gap: ${style.gapPx}px;`);
      if (style.fontFamily) decls.push(`  font-family: "${style.fontFamily}";`);
      if (typeof style.fontSizePx === "number") decls.push(`  font-size: ${style.fontSizePx}px;`);
      if (typeof style.opacity === "number") decls.push(`  opacity: ${style.opacity};`);
      if (style.animationPreset && style.animationPreset !== "none") {
        decls.push(`  animation-name: ${style.animationPreset};`);
      }
      const sel =
        part === "root"
          ? `[data-ps-module="${mod.instanceId}"]`
          : `[data-ps-module="${mod.instanceId}"] .ps-part-${part}`;
      if (decls.length > 0) {
        blocks.push(`${sel} {\n${decls.join("\n")}\n}`);
      }
      const hoverDecls: string[] = [];
      if (style.hoverBorderColor) hoverDecls.push(`  border-color: ${style.hoverBorderColor};`);
      if (style.hoverBackgroundColor) {
        hoverDecls.push(`  background-color: ${style.hoverBackgroundColor};`);
      }
      if (style.hoverTransform === "lift") hoverDecls.push(`  transform: translateY(-2px);`);
      else if (style.hoverTransform === "scale") hoverDecls.push(`  transform: scale(1.02);`);
      if (hoverDecls.length > 0) {
        blocks.push(`${sel}:hover {\n${hoverDecls.join("\n")}\n}`);
      }
    }
  }
  return blocks.join("\n\n");
}

type DrawerTab = "layout" | "canvas" | "portfolios" | "translations";

export function ModularStudioDrawer({
  docV2,
  csrfToken,
  username,
  onChangeDocV2,
  onClose,
}: {
  docV2: ProfileLayoutDocumentV2;
  csrfToken: string;
  username?: string;
  onChangeDocV2: (next: ProfileLayoutDocumentV2) => void;
  onClose: () => void;
}) {
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("layout");
  const [activePageId, setActivePageId] = useState<string>(docV2.pages[0]?.pageId ?? "home");
  const [selectedModuleId, setSelectedModuleId] = useState<string>(
    docV2.modules[0]?.instanceId ?? "",
  );
  const [selectedPart, setSelectedPart] = useState<ModulePartKey>("root");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogCategory, setCatalogCategory] = useState<ProfileModuleCategory | "all">("all");
  const [newPageTitle, setNewPageTitle] = useState("");
  const [cssDraft, setCssDraft] = useState<string>(
    docV2.customCss || generateClientCanonicalCss(docV2),
  );
  const [cssDiagnostics, setCssDiagnostics] = useState<SanitizerDiagnostic[]>([]);
  const [cssStatus, setCssStatus] = useState<string | null>(null);

  // Decoration placer state
  const [decoAnchor, setDecoAnchor] = useState<DecorationEdgeAnchor>("top_right");
  const [decoCaption, setDecoCaption] = useState("★");
  const [decoMediaId, setDecoMediaId] = useState<string>("");
  const [decoScale, setDecoScale] = useState<number>(1);
  const [decoRotation, setDecoRotation] = useState<number>(0);
  const [decoOffsetX, setDecoOffsetX] = useState<number>(0);
  const [decoOffsetY, setDecoOffsetY] = useState<number>(0);
  const [decoLayer, setDecoLayer] = useState<"front" | "behind">("front");

  // Live portfolio & media state (real API, zero fixtures)
  const [collections, setCollections] = useState<OwnerPortfolioCollection[]>([]);
  const [approvedMedia, setApprovedMedia] = useState<OwnerApprovedMediaItem[]>([]);
  const [portfolioMsg, setPortfolioMsg] = useState<string | null>(null);
  const [newColSlug, setNewColSlug] = useState("");
  const [newColTitle, setNewColTitle] = useState("");
  const [newColDiscipline, setNewColDiscipline] = useState<PortfolioDiscipline>("art_gallery");
  const [newColLocale, setNewColLocale] = useState("en");
  const [newColVisibility, setNewColVisibility] = useState<"public" | "friends_only" | "private">(
    "public",
  );
  const [itemTargetColId, setItemTargetColId] = useState("");
  const [itemTitle, setItemTitle] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemMediaId, setItemMediaId] = useState("");
  const [itemMediaRole, setItemMediaRole] = useState<"primary" | "final" | "wip" | "audio_track">(
    "primary",
  );
  const [itemSpokenLang, setItemSpokenLang] = useState("English");
  const [itemPerfStyle, setItemPerfStyle] = useState("Anime / Character");
  const [itemTone, setItemTone] = useState("Warm");

  // Multilingual profile translation editor state
  const [transLocale, setTransLocale] = useState<"en" | "ja">("ja");
  const [transHeadline, setTransHeadline] = useState("");
  const [transAbout, setTransAbout] = useState("");
  const [transMeet, setTransMeet] = useState("");
  const [transStatus, setTransStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [colRes, mediaRes] = await Promise.all([
        fetchMyPortfolioCollections(),
        fetchMyApprovedMedia(),
      ]);
      if (!active) return;
      if (colRes.ok) {
        setCollections(colRes.data.items);
        if (colRes.data.items[0] && !itemTargetColId) {
          setItemTargetColId(colRes.data.items[0].id);
        }
      }
      if (mediaRes.ok) {
        setApprovedMedia(mediaRes.data.items);
      }
    })();
    return () => {
      active = false;
    };
  }, [itemTargetColId]);

  const catalogItems = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return PROFILE_MODULE_REGISTRY.filter((def) => {
      if (catalogCategory !== "all" && def.category !== catalogCategory) return false;
      if (!q) return true;
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.type.toLowerCase().includes(q)
      );
    });
  }, [catalogQuery, catalogCategory]);

  const selectedModule: ProfileModuleInstance | null =
    docV2.modules.find((m) => m.instanceId === selectedModuleId) ?? docV2.modules[0] ?? null;

  const selectedModuleDef: ProfileModuleDefinition | null = selectedModule
    ? (PROFILE_MODULE_REGISTRY.find((d) => d.type === selectedModule.type) ?? null)
    : null;

  const pageRows = docV2.layoutRows
    .filter((r) => r.pageId === activePageId)
    .sort((a, b) => a.order - b.order);

  function addSubpage() {
    const clean = newPageTitle.trim();
    if (!clean) return;
    const slug = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32);
    if (!slug || docV2.pages.some((p) => p.slug === slug)) return;
    const pageId = `pg_${slug}`;
    const next: ProfileLayoutDocumentV2 = {
      ...docV2,
      navigation: { ...docV2.navigation, enabled: true },
      pages: [
        ...docV2.pages,
        { pageId, slug, label: clean, visible: true, order: docV2.pages.length },
      ],
      layoutRows: [
        ...docV2.layoutRows,
        {
          rowId: `row_${pageId}_1`,
          pageId,
          kind: "full_width",
          order: 0,
        },
      ],
    };
    onChangeDocV2(next);
    setActivePageId(pageId);
    setNewPageTitle("");
  }

  function removeSubpage(pageId: string) {
    if (pageId === "home") return;
    const nextPages = docV2.pages.filter((p) => p.pageId !== pageId);
    const nextRows = docV2.layoutRows.filter((r) => r.pageId !== pageId);
    const nextMods = docV2.modules.filter((m) => m.pageId !== pageId);
    onChangeDocV2({ ...docV2, pages: nextPages, layoutRows: nextRows, modules: nextMods });
    setActivePageId("home");
  }

  function addRow(kind: ProfileLayoutRowKind) {
    const rowId = `row_${Date.now().toString(36)}`;
    onChangeDocV2({
      ...docV2,
      layoutRows: [
        ...docV2.layoutRows,
        { rowId, pageId: activePageId, kind, order: pageRows.length },
      ],
    });
  }

  function addModuleFromCatalog(def: ProfileModuleDefinition, discipline?: PortfolioDiscipline) {
    const existingCount = docV2.modules.filter((m) => m.type === def.type).length;
    if (existingCount >= def.maxInstancesPerProfile) return;

    const targetRow = pageRows[pageRows.length - 1];
    const rowId = targetRow ? targetRow.rowId : `row_${activePageId}_auto`;
    const nextRows = targetRow
      ? docV2.layoutRows
      : [
          ...docV2.layoutRows,
          { rowId, pageId: activePageId, kind: "full_width" as const, order: 0 },
        ];

    const instanceId = `${def.type}_${existingCount + 1}_${Date.now().toString(36).slice(-3)}`;
    const newMod: ProfileModuleInstance = {
      instanceId,
      type: def.type,
      pageId: activePageId,
      rowId,
      slotIndex: 0,
      order: docV2.modules.filter((m) => m.pageId === activePageId && m.rowId === rowId).length,
      title:
        def.type === "portfolio_collection" && discipline
          ? PORTFOLIO_DISCIPLINE_LABELS[discipline]
          : def.label,
      preset: def.defaultPreset,
      visible: true,
      widthSpan: "auto",
      config:
        def.type === "portfolio_collection" && discipline
          ? { discipline }
          : { preset: def.defaultPreset },
      styles: {},
    };

    onChangeDocV2({
      ...docV2,
      modules: [...docV2.modules, newMod],
      layoutRows: nextRows,
    });
    setSelectedModuleId(instanceId);
    setSelectedPart("root");
    setCatalogOpen(false);
  }

  function removeSelectedModule() {
    if (!selectedModule || selectedModuleDef?.protectedCore) return;
    const remaining = docV2.modules.filter((m) => m.instanceId !== selectedModule.instanceId);
    const remainingDecs = docV2.decorations.filter(
      (d) => d.targetInstanceId !== selectedModule.instanceId,
    );
    const nextDoc: ProfileLayoutDocumentV2 = {
      ...docV2,
      modules: remaining,
      decorations: remainingDecs,
    };
    const nextCss = generateClientCanonicalCss(nextDoc);
    setCssDraft(nextCss);
    onChangeDocV2({ ...nextDoc, customCss: nextCss });
    setSelectedModuleId(remaining[0]?.instanceId ?? "");
  }

  function duplicateSelectedModule() {
    if (!selectedModule || !selectedModuleDef) return;
    const existingCount = docV2.modules.filter((m) => m.type === selectedModule.type).length;
    if (existingCount >= selectedModuleDef.maxInstancesPerProfile) return;
    const copyId = `${selectedModule.type}_${existingCount + 1}_${Date.now().toString(36).slice(-3)}`;
    const clone: ProfileModuleInstance = {
      ...structuredClone(selectedModule),
      instanceId: copyId,
      title: `${selectedModule.title ?? selectedModuleDef.label} (Copy)`,
      order: selectedModule.order + 1,
    };
    const nextDoc: ProfileLayoutDocumentV2 = {
      ...docV2,
      modules: [...docV2.modules, clone],
    };
    const nextCss = generateClientCanonicalCss(nextDoc);
    setCssDraft(nextCss);
    onChangeDocV2({ ...nextDoc, customCss: nextCss });
    setSelectedModuleId(copyId);
  }

  function reorderSelectedModule(direction: -1 | 1) {
    if (!selectedModule) return;
    const siblings = docV2.modules
      .filter((m) => m.pageId === selectedModule.pageId && m.rowId === selectedModule.rowId)
      .sort((a, b) => a.order - b.order);
    const idx = siblings.findIndex((m) => m.instanceId === selectedModule.instanceId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
    const swapped = [...siblings];
    const tmp = swapped[idx]!;
    swapped[idx] = swapped[swapIdx]!;
    swapped[swapIdx] = tmp;
    const orderMap = new Map(swapped.map((m, i) => [m.instanceId, i]));
    onChangeDocV2({
      ...docV2,
      modules: docV2.modules.map((m) =>
        orderMap.has(m.instanceId) ? { ...m, order: orderMap.get(m.instanceId)! } : m,
      ),
    });
  }

  function patchSelectedModule(patch: Partial<ProfileModuleInstance>) {
    if (!selectedModule) return;
    onChangeDocV2({
      ...docV2,
      modules: docV2.modules.map((m) =>
        m.instanceId === selectedModule.instanceId ? { ...m, ...patch } : m,
      ),
    });
  }

  function updatePartStyle(patch: Partial<BoundedPartStyle>) {
    if (!selectedModule) return;
    const nextModules = docV2.modules.map((m) => {
      if (m.instanceId !== selectedModule.instanceId) return m;
      return {
        ...m,
        styles: {
          ...m.styles,
          [selectedPart]: {
            ...(m.styles[selectedPart] ?? {}),
            ...patch,
          },
        },
      };
    });
    const nextDoc: ProfileLayoutDocumentV2 = { ...docV2, modules: nextModules };
    const regenerated = generateClientCanonicalCss(nextDoc);
    setCssDraft(regenerated);
    onChangeDocV2({ ...nextDoc, customCss: regenerated });
  }

  async function syncCssToVisualInspector() {
    const res = await compileStudioModuleCss(
      cssDraft,
      docV2.modules.map((m) => m.instanceId),
      csrfToken,
    );
    if (!res.ok) {
      setCssStatus(res.error?.message || "CSS compile failed");
      return;
    }
    setCssDiagnostics(res.data.diagnostics);
    const nextModules = docV2.modules.map((m) => {
      const compiled = res.data.compiledStylesByInstance[m.instanceId];
      if (!compiled) return m;
      return { ...m, styles: { ...m.styles, ...compiled } };
    });
    onChangeDocV2({ ...docV2, modules: nextModules, customCss: cssDraft });
    setCssStatus(
      `Synced ${res.data.syncedRuleCount} canonical rule(s); ${res.data.rejectedDeclarationCount} unsafe declaration(s) blocked.`,
    );
  }

  function attachDecoration() {
    if (!selectedModule) return;
    const dec: AnchoredProfileDecoration = {
      id: `dec_${Date.now().toString(36)}`,
      targetInstanceId: selectedModule.instanceId,
      targetPart: selectedPart,
      edgeAnchor: decoAnchor,
      assetSlug: null,
      mediaId: decoMediaId || null,
      assetUrl: decoMediaId
        ? `/api/media/${encodeURIComponent(decoMediaId)}/file?variant=display`
        : null,
      offsetXPx: Math.max(-24, Math.min(24, decoOffsetX)),
      offsetYPx: Math.max(-24, Math.min(24, decoOffsetY)),
      scale: Math.max(0.5, Math.min(1.6, decoScale)),
      rotationDeg: Math.max(-30, Math.min(30, decoRotation)),
      layer: decoLayer,
      opacity: 1,
      caption: decoCaption.trim().slice(0, 60) || (decoMediaId ? undefined : "★"),
      hideOnMobile: false,
      enabled: true,
    };
    onChangeDocV2({ ...docV2, decorations: [...docV2.decorations, dec] });
  }

  function removeDecoration(id: string) {
    onChangeDocV2({
      ...docV2,
      decorations: docV2.decorations.filter((d) => d.id !== id),
    });
  }

  async function handleCreateCollection() {
    setPortfolioMsg(null);
    const slug = newColSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-|-$/g, "");
    if (!slug || !newColTitle.trim()) {
      setPortfolioMsg("Collection slug and title are required.");
      return;
    }
    const res = await createPortfolioCollection(csrfToken, {
      slug,
      title: newColTitle.trim(),
      discipline: newColDiscipline,
      locale: newColLocale,
      visibility: newColVisibility,
      defaultPreset: newColDiscipline === "art_gallery" ? "six_artwork_showcase" : "project_cards",
    });
    if (!res.ok) {
      setPortfolioMsg(res.error.message);
      return;
    }
    setNewColSlug("");
    setNewColTitle("");
    setPortfolioMsg(
      `Created collection "${res.data.collection.title}" (${res.data.moderationStatus}).`,
    );
    const refreshed = await fetchMyPortfolioCollections();
    if (refreshed.ok) {
      setCollections(refreshed.data.items);
      setItemTargetColId(res.data.collection.id);
    }
  }

  async function handleCreatePortfolioItem() {
    setPortfolioMsg(null);
    if (!itemTargetColId || !itemTitle.trim()) {
      setPortfolioMsg("Select a collection and enter an item title.");
      return;
    }
    const targetCol = collections.find((c) => c.id === itemTargetColId);
    const metadata: Record<string, unknown> =
      targetCol?.discipline === "voice_reels"
        ? {
            spokenLanguage: itemSpokenLang,
            performanceStyle: itemPerfStyle,
            tone: itemTone,
            category: itemPerfStyle,
          }
        : {};
    const res = await createPortfolioItem(csrfToken, {
      collectionId: itemTargetColId,
      title: itemTitle.trim(),
      description: itemDesc.trim(),
      locale: targetCol?.locale ?? "en",
      metadata,
      mediaAttachments: itemMediaId
        ? [
            {
              mediaObjectId: itemMediaId,
              role: itemMediaRole,
              caption: itemTitle.trim(),
              altText: itemTitle.trim(),
            },
          ]
        : [],
    });
    if (!res.ok) {
      setPortfolioMsg(res.error.message);
      return;
    }
    setItemTitle("");
    setItemDesc("");
    setPortfolioMsg(`Added item "${res.data.item.title}" (${res.data.moderationStatus}).`);
    const refreshed = await fetchMyPortfolioCollections();
    if (refreshed.ok) setCollections(refreshed.data.items);
  }

  async function handleDeleteCollection(id: string) {
    const res = await deletePortfolioCollection(csrfToken, id);
    if (res.ok) {
      setCollections((prev) => prev.filter((c) => c.id !== id));
      setPortfolioMsg("Collection removed.");
    }
  }

  async function handleSaveTranslation() {
    setTransStatus(null);
    const res = await upsertProfileTranslation(csrfToken, transLocale, {
      headline: transHeadline,
      aboutMe: transAbout,
      whoIdLikeToMeet: transMeet,
    });
    if (res.ok) {
      setTransStatus(`Saved "${transLocale}" translation (${res.data.moderationStatus}).`);
    } else {
      setTransStatus(res.error.message);
    }
  }

  const currentStyle: BoundedPartStyle = selectedModule?.styles?.[selectedPart] ?? {};
  const moduleDecorations = selectedModule
    ? docV2.decorations.filter((d) => d.targetInstanceId === selectedModule.instanceId)
    : [];

  return (
    <section
      className="retro-panel"
      data-testid="modular-studio-drawer"
      aria-label="Modular Personal Website Builder"
      style={{ marginBottom: "12px" }}
    >
      <div className="retro-panel-header retro-panel-header-flex">
        <span>
          Modular Personal Website &amp; Portfolio Builder (Schema v2
          {username ? ` · /u/${username}` : ""})
        </span>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`retro-btn${drawerTab === "layout" ? " retro-btn-primary" : ""}`}
            data-testid="drawer-tab-layout"
            onClick={() => setDrawerTab("layout")}
          >
            Modules &amp; CSS
          </button>
          <button
            type="button"
            className={`retro-btn${drawerTab === "canvas" ? " retro-btn-primary" : ""}`}
            data-testid="drawer-tab-canvas"
            onClick={() => setDrawerTab("canvas")}
          >
            Canvas &amp; Nav
          </button>
          <button
            type="button"
            className={`retro-btn${drawerTab === "portfolios" ? " retro-btn-primary" : ""}`}
            data-testid="drawer-tab-portfolios"
            onClick={() => setDrawerTab("portfolios")}
          >
            Portfolios ({collections.length})
          </button>
          <button
            type="button"
            className={`retro-btn${drawerTab === "translations" ? " retro-btn-primary" : ""}`}
            data-testid="drawer-tab-translations"
            onClick={() => setDrawerTab("translations")}
          >
            Multilingual
          </button>
          <button
            type="button"
            className="retro-btn retro-btn-primary"
            data-testid="open-module-catalog-btn"
            onClick={() => {
              setDrawerTab("layout");
              setCatalogOpen((v) => !v);
            }}
          >
            + Add Module
          </button>
          <button type="button" className="retro-btn" onClick={onClose}>
            Close Builder
          </button>
        </div>
      </div>

      <div className="retro-panel-body" style={{ display: "grid", gap: "12px" }}>
        {/* Subpage & Multilingual Locale Bar */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            alignItems: "center",
            borderBottom: "1px solid var(--ps-panel-border)",
            paddingBottom: "8px",
          }}
        >
          <strong style={{ fontSize: "12px" }}>Personal Pages:</strong>
          {docV2.pages.map((pg) => (
            <span key={pg.pageId} style={{ display: "inline-flex", gap: "2px" }}>
              <button
                type="button"
                data-testid={`subpage-tab-${pg.slug}`}
                onClick={() => setActivePageId(pg.pageId)}
                className={`retro-btn${pg.pageId === activePageId ? " retro-btn-primary" : ""}`}
                style={{ fontSize: "11px" }}
              >
                {pg.label} (/{pg.slug})
              </button>
              {pg.pageId !== "home" && (
                <button
                  type="button"
                  className="retro-btn"
                  title={`Remove subpage ${pg.label}`}
                  onClick={() => removeSubpage(pg.pageId)}
                  style={{ fontSize: "10px", padding: "2px 5px" }}
                >
                  ×
                </button>
              )}
            </span>
          ))}
          <input
            type="text"
            value={newPageTitle}
            onChange={(e) => setNewPageTitle(e.target.value)}
            placeholder="New subpage (e.g. Gallery)"
            data-testid="new-subpage-input"
            className="retro-input"
            style={{ width: "160px", fontSize: "11px", padding: "3px 6px" }}
          />
          <button
            type="button"
            className="retro-btn"
            data-testid="add-subpage-btn"
            onClick={addSubpage}
            style={{ fontSize: "11px" }}
          >
            + Add Subpage
          </button>

          <label
            style={{
              marginLeft: "auto",
              fontSize: "11px",
              display: "inline-flex",
              gap: "4px",
              alignItems: "center",
            }}
          >
            <input
              type="checkbox"
              data-testid="toggle-bilingual-ja"
              checked={docV2.supportedLocales.includes("ja")}
              onChange={(e) => {
                const locales = e.target.checked
                  ? Array.from(new Set([...docV2.supportedLocales, "en", "ja"]))
                  : ["en"];
                onChangeDocV2({ ...docV2, supportedLocales: locales });
              }}
            />
            Bilingual EN / 日本語 Switcher
          </label>
        </div>

        {/* TAB: CANVAS & PERSONAL NAVIGATION */}
        {drawerTab === "canvas" && (
          <div
            data-testid="drawer-canvas-panel"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "10px",
              fontSize: "11.5px",
            }}
          >
            <label>
              Full-Width Page Background Color
              <input
                type="color"
                data-testid="v2-canvas-bg-color"
                value={docV2.theme.pageBackgroundColor ?? "#e8ecf2"}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    theme: { ...docV2.theme, pageBackgroundColor: e.target.value },
                  })
                }
                style={{ display: "block", width: "100%", height: "28px" }}
              />
            </label>
            <label>
              Full-Width Page Gradient (optional)
              <input
                type="text"
                data-testid="v2-canvas-bg-gradient"
                placeholder="linear-gradient(135deg, #1b113a, #3c1e5a)"
                value={docV2.theme.pageBackgroundGradient ?? ""}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    theme: {
                      ...docV2.theme,
                      pageBackgroundGradient: e.target.value.trim() || null,
                    },
                  })
                }
                className="retro-input"
                style={{ width: "100%", fontSize: "11px" }}
              />
            </label>
            <label>
              Background Repeat / Tiling
              <select
                value={docV2.theme.pageBackgroundRepeat ?? "repeat"}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    theme: {
                      ...docV2.theme,
                      pageBackgroundRepeat: e.target.value as
                        "repeat" | "no-repeat" | "repeat-x" | "repeat-y",
                    },
                  })
                }
                className="retro-input"
                style={{ width: "100%", fontSize: "11px" }}
              >
                <option value="repeat">Repeat Tile</option>
                <option value="no-repeat">No Repeat</option>
                <option value="repeat-x">Repeat X</option>
                <option value="repeat-y">Repeat Y</option>
              </select>
            </label>
            <label>
              Canvas Max Width ({docV2.theme.canvasMaxWidthPx ?? 1080}px)
              <input
                type="range"
                min={760}
                max={1360}
                step={20}
                value={docV2.theme.canvasMaxWidthPx ?? 1080}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    theme: { ...docV2.theme, canvasMaxWidthPx: Number(e.target.value) },
                  })
                }
                style={{ width: "100%" }}
              />
            </label>
            <label>
              Module Row Gap ({docV2.theme.canvasGapPx ?? 14}px)
              <input
                type="range"
                min={8}
                max={32}
                value={docV2.theme.canvasGapPx ?? 14}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    theme: { ...docV2.theme, canvasGapPx: Number(e.target.value) },
                  })
                }
                style={{ width: "100%" }}
              />
            </label>
            <label>
              Personal Navigation Variant
              <select
                data-testid="v2-nav-variant"
                value={docV2.navigation.styleVariant}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    navigation: {
                      ...docV2.navigation,
                      styleVariant: e.target.value as PersonalNavigationConfig["styleVariant"],
                    },
                  })
                }
                className="retro-input"
                style={{ width: "100%", fontSize: "11px" }}
              >
                <option value="tabs">Classic Tabs</option>
                <option value="pills">Rounded Pills</option>
                <option value="classic_bar">Classic Bar</option>
                <option value="minimal_links">Minimal Links</option>
              </select>
            </label>
            <label>
              Navigation Alignment
              <select
                value={docV2.navigation.alignment}
                onChange={(e) =>
                  onChangeDocV2({
                    ...docV2,
                    navigation: {
                      ...docV2.navigation,
                      alignment: e.target.value as PersonalNavigationConfig["alignment"],
                    },
                  })
                }
                className="retro-input"
                style={{ width: "100%", fontSize: "11px" }}
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
          </div>
        )}

        {/* TAB: CREATIVE PORTFOLIO COLLECTIONS & ITEMS (REAL API) */}
        {drawerTab === "portfolios" && (
          <div data-testid="drawer-portfolios-panel" style={{ display: "grid", gap: "10px" }}>
            {portfolioMsg && (
              <div className="retro-alert retro-alert-info" style={{ fontSize: "11.5px" }}>
                {portfolioMsg}
              </div>
            )}

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: "10px",
              }}
            >
              {/* Create Collection */}
              <div
                style={{
                  border: "1px solid var(--ps-panel-border)",
                  padding: "8px",
                  display: "grid",
                  gap: "6px",
                  fontSize: "11.5px",
                }}
              >
                <strong>1. Create Portfolio Collection</strong>
                <input
                  type="text"
                  data-testid="portfolio-col-slug"
                  placeholder="slug (e.g. illustrations or voice-reels)"
                  value={newColSlug}
                  onChange={(e) => setNewColSlug(e.target.value)}
                  className="retro-input"
                />
                <input
                  type="text"
                  data-testid="portfolio-col-title"
                  placeholder="Collection Title (e.g. Six Artwork Showcase)"
                  value={newColTitle}
                  onChange={(e) => setNewColTitle(e.target.value)}
                  className="retro-input"
                />
                <div style={{ display: "flex", gap: "6px" }}>
                  <select
                    data-testid="portfolio-col-discipline"
                    value={newColDiscipline}
                    onChange={(e) => setNewColDiscipline(e.target.value as PortfolioDiscipline)}
                    className="retro-input"
                    style={{ flex: 1 }}
                  >
                    {PORTFOLIO_DISCIPLINES.map((d) => (
                      <option key={d} value={d}>
                        {PORTFOLIO_DISCIPLINE_LABELS[d]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newColLocale}
                    onChange={(e) => setNewColLocale(e.target.value)}
                    className="retro-input"
                  >
                    <option value="en">EN</option>
                    <option value="ja">JA</option>
                  </select>
                  <select
                    value={newColVisibility}
                    onChange={(e) =>
                      setNewColVisibility(e.target.value as "public" | "friends_only" | "private")
                    }
                    className="retro-input"
                  >
                    <option value="public">Public</option>
                    <option value="friends_only">Friends Only</option>
                    <option value="private">Private</option>
                  </select>
                </div>
                <button
                  type="button"
                  data-testid="create-portfolio-col-btn"
                  className="retro-btn retro-btn-primary"
                  onClick={() => void handleCreateCollection()}
                >
                  + Create Collection
                </button>
              </div>

              {/* Add Item to Collection */}
              <div
                style={{
                  border: "1px solid var(--ps-panel-border)",
                  padding: "8px",
                  display: "grid",
                  gap: "6px",
                  fontSize: "11.5px",
                }}
              >
                <strong>2. Add Artwork / Voice Reel Item</strong>
                <select
                  data-testid="portfolio-item-col"
                  value={itemTargetColId}
                  onChange={(e) => setItemTargetColId(e.target.value)}
                  className="retro-input"
                >
                  <option value="">Select collection…</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.slug} · {c.discipline})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  data-testid="portfolio-item-title"
                  placeholder="Item title (e.g. Moonlight Sketch #1)"
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  className="retro-input"
                />
                <input
                  type="text"
                  data-testid="portfolio-item-desc"
                  placeholder="Short description / credits"
                  value={itemDesc}
                  onChange={(e) => setItemDesc(e.target.value)}
                  className="retro-input"
                />
                <div style={{ display: "flex", gap: "6px" }}>
                  <select
                    data-testid="portfolio-item-media"
                    value={itemMediaId}
                    onChange={(e) => setItemMediaId(e.target.value)}
                    className="retro-input"
                    style={{ flex: 1 }}
                  >
                    <option value="">No uploaded media attached</option>
                    {approvedMedia.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.originalFilename} ({m.mediaKind})
                      </option>
                    ))}
                  </select>
                  <select
                    value={itemMediaRole}
                    onChange={(e) =>
                      setItemMediaRole(
                        e.target.value as "primary" | "final" | "wip" | "audio_track",
                      )
                    }
                    className="retro-input"
                  >
                    <option value="primary">Primary</option>
                    <option value="final">Final</option>
                    <option value="wip">WIP</option>
                    <option value="audio_track">Audio Track</option>
                  </select>
                </div>
                {collections.find((c) => c.id === itemTargetColId)?.discipline ===
                  "voice_reels" && (
                  <div style={{ display: "flex", gap: "4px" }}>
                    <input
                      type="text"
                      value={itemSpokenLang}
                      onChange={(e) => setItemSpokenLang(e.target.value)}
                      placeholder="Language (English / Japanese)"
                      className="retro-input"
                      style={{ flex: 1, fontSize: "11px" }}
                    />
                    <input
                      type="text"
                      value={itemPerfStyle}
                      onChange={(e) => setItemPerfStyle(e.target.value)}
                      placeholder="Performance style"
                      className="retro-input"
                      style={{ flex: 1, fontSize: "11px" }}
                    />
                    <input
                      type="text"
                      value={itemTone}
                      onChange={(e) => setItemTone(e.target.value)}
                      placeholder="Tone"
                      className="retro-input"
                      style={{ width: "80px", fontSize: "11px" }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  data-testid="create-portfolio-item-btn"
                  className="retro-btn retro-btn-primary"
                  onClick={() => void handleCreatePortfolioItem()}
                >
                  + Add Item to Collection
                </button>
              </div>
            </div>

            {collections.length > 0 && (
              <div style={{ display: "grid", gap: "4px", fontSize: "11.5px" }}>
                <strong>Your Collections:</strong>
                {collections.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      border: "1px solid var(--ps-panel-border)",
                      padding: "4px 8px",
                    }}
                  >
                    <span>
                      <strong>{c.title}</strong> (<code>{c.slug}</code> · {c.discipline} ·{" "}
                      {c.items.length} item(s) · {c.visibility})
                    </span>
                    <button
                      type="button"
                      className="retro-btn"
                      style={{ fontSize: "10.5px" }}
                      onClick={() => void handleDeleteCollection(c.id)}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: MULTILINGUAL PROFILE TRANSLATIONS */}
        {drawerTab === "translations" && (
          <div
            data-testid="drawer-translations-panel"
            style={{ display: "grid", gap: "8px", fontSize: "11.5px" }}
          >
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <strong>Edit Profile Translation Locale:</strong>
              <select
                data-testid="translation-locale-select"
                value={transLocale}
                onChange={(e) => setTransLocale(e.target.value as "en" | "ja")}
                className="retro-input"
              >
                <option value="en">English (en)</option>
                <option value="ja">日本語 (ja)</option>
              </select>
            </div>
            <input
              type="text"
              data-testid="translation-headline-input"
              placeholder="Localized headline"
              value={transHeadline}
              onChange={(e) => setTransHeadline(e.target.value)}
              className="retro-input"
            />
            <textarea
              rows={3}
              data-testid="translation-about-input"
              placeholder="Localized About Me bio"
              value={transAbout}
              onChange={(e) => setTransAbout(e.target.value)}
              className="retro-input"
            />
            <input
              type="text"
              data-testid="translation-meet-input"
              placeholder="Localized Who I'd Like to Meet"
              value={transMeet}
              onChange={(e) => setTransMeet(e.target.value)}
              className="retro-input"
            />
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <button
                type="button"
                data-testid="save-translation-btn"
                className="retro-btn retro-btn-primary"
                onClick={() => void handleSaveTranslation()}
              >
                Save Translation ({transLocale})
              </button>
              {transStatus && <span>{transStatus}</span>}
            </div>
          </div>
        )}

        {/* Searchable Add Section / Module Catalog Modal */}
        {catalogOpen && drawerTab === "layout" && (
          <div
            data-testid="module-catalog-modal"
            style={{
              border: "2px solid var(--ps-accent)",
              background: "var(--ps-panel-muted)",
              padding: "10px",
              display: "grid",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
              <input
                type="search"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search modules (Art Gallery, Voice Reels, Guestbook, Music...)"
                aria-label="Search profile modules"
                data-testid="module-catalog-search"
                className="retro-input"
                style={{ flex: "1 1 220px", fontSize: "12px" }}
              />
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCatalogCategory(cat.id)}
                  className={`retro-btn${catalogCategory === cat.id ? " retro-btn-primary" : ""}`}
                  style={{ fontSize: "11px" }}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: "8px",
                maxHeight: "260px",
                overflowY: "auto",
              }}
            >
              {catalogItems.map((def) => {
                const count = docV2.modules.filter((m) => m.type === def.type).length;
                const atLimit = count >= def.maxInstancesPerProfile;
                return (
                  <div
                    key={def.type}
                    style={{
                      border: "1px solid var(--ps-panel-border)",
                      background: "var(--ps-panel-bg)",
                      padding: "8px",
                      display: "grid",
                      gap: "4px",
                    }}
                  >
                    <div
                      style={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}
                    >
                      <strong>{def.label}</strong>
                      <span className="retro-help">
                        {count}/{def.maxInstancesPerProfile}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: "11px" }}>{def.description}</p>
                    <button
                      type="button"
                      disabled={atLimit}
                      data-testid={`add-module-${def.type}`}
                      className="retro-btn retro-btn-primary"
                      style={{ fontSize: "11px", marginTop: "4px" }}
                      onClick={() => addModuleFromCatalog(def)}
                    >
                      {atLimit ? "Limit Reached" : `+ Add ${def.label}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB: TWO-PANE GRID COMPOSER + UNIFIED PART INSPECTOR / CANONICAL CSS */}
        {drawerTab === "layout" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(240px, 1fr) minmax(320px, 1.5fr)",
              gap: "12px",
            }}
          >
            {/* Left: Multi-Column Row Composer */}
            <div style={{ display: "grid", gap: "8px", alignContent: "start" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", alignItems: "center" }}>
                <strong style={{ fontSize: "12px" }}>Rows on Page:</strong>
                {ROW_KINDS.map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => addRow(rt.id)}
                    className="retro-btn"
                    style={{ fontSize: "10.5px", padding: "2px 6px" }}
                  >
                    + {rt.label}
                  </button>
                ))}
              </div>

              {pageRows.map((row) => {
                const rowMods = docV2.modules
                  .filter((m) => m.pageId === activePageId && m.rowId === row.rowId)
                  .sort((a, b) => a.order - b.order);
                return (
                  <div
                    key={row.rowId}
                    style={{
                      border: "1px solid var(--ps-panel-border)",
                      background: "var(--ps-panel-muted)",
                      padding: "6px",
                    }}
                  >
                    <div style={{ fontSize: "11px", fontWeight: 700, marginBottom: "4px" }}>
                      Row: {row.kind}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                      {rowMods.map((m) => {
                        const active = m.instanceId === selectedModule?.instanceId;
                        return (
                          <button
                            key={m.instanceId}
                            type="button"
                            data-testid={`select-module-${m.instanceId}`}
                            onClick={() => {
                              setSelectedModuleId(m.instanceId);
                              setSelectedPart("root");
                            }}
                            className={`retro-btn${active ? " retro-btn-primary" : ""}`}
                            style={{ fontSize: "11px" }}
                          >
                            {m.title ?? m.type} ({m.type})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Unified Component Part Inspector <-> Canonical CSS */}
            {selectedModule && selectedModuleDef && (
              <div style={{ display: "grid", gap: "8px", alignContent: "start" }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                  }}
                >
                  <strong>
                    Inspector: <code>[data-ps-module=&quot;{selectedModule.instanceId}&quot;]</code>
                  </strong>
                  <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      data-testid="move-module-up-btn"
                      className="retro-btn"
                      style={{ fontSize: "10.5px", padding: "2px 6px" }}
                      onClick={() => reorderSelectedModule(-1)}
                    >
                      ↑ Up
                    </button>
                    <button
                      type="button"
                      data-testid="move-module-down-btn"
                      className="retro-btn"
                      style={{ fontSize: "10.5px", padding: "2px 6px" }}
                      onClick={() => reorderSelectedModule(1)}
                    >
                      ↓ Down
                    </button>
                    <button
                      type="button"
                      data-testid="duplicate-module-btn"
                      className="retro-btn"
                      style={{ fontSize: "10.5px", padding: "2px 6px" }}
                      onClick={duplicateSelectedModule}
                    >
                      Duplicate
                    </button>
                    {!selectedModuleDef.protectedCore && (
                      <button
                        type="button"
                        data-testid="remove-module-btn"
                        className="retro-btn"
                        style={{ fontSize: "10.5px", padding: "2px 6px" }}
                        onClick={removeSelectedModule}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {/* Module Title, Slot/Size & Collection Binding */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.4fr 1fr 1fr",
                    gap: "6px",
                    fontSize: "11px",
                  }}
                >
                  <label>
                    Module Title
                    <input
                      type="text"
                      data-testid="module-title-input"
                      value={selectedModule.title ?? ""}
                      onChange={(e) => patchSelectedModule({ title: e.target.value })}
                      className="retro-input"
                      style={{ width: "100%", fontSize: "11px" }}
                    />
                  </label>
                  <label>
                    Width / Resize
                    <select
                      data-testid="module-width-select"
                      value={selectedModule.widthSpan ?? "auto"}
                      onChange={(e) =>
                        patchSelectedModule({
                          widthSpan: e.target.value as "auto" | "half" | "full",
                        })
                      }
                      className="retro-input"
                      style={{ width: "100%", fontSize: "11px" }}
                    >
                      <option value="auto">Auto Slot</option>
                      <option value="half">Half Width</option>
                      <option value="full">Full Row Span</option>
                    </select>
                  </label>
                  <label>
                    Column Slot
                    <select
                      value={selectedModule.slotIndex}
                      onChange={(e) => patchSelectedModule({ slotIndex: Number(e.target.value) })}
                      className="retro-input"
                      style={{ width: "100%", fontSize: "11px" }}
                    >
                      <option value={0}>Slot 0 (Left / Full)</option>
                      <option value={1}>Slot 1 (Right / Mid)</option>
                      <option value={2}>Slot 2 (3rd Col)</option>
                    </select>
                  </label>
                </div>

                {/* Collection Binding for Portfolio Modules */}
                {(selectedModule.type === "art_gallery" ||
                  selectedModule.type === "voice_reels" ||
                  selectedModule.type === "portfolio_collection") && (
                  <div
                    style={{ display: "flex", gap: "6px", alignItems: "center", fontSize: "11px" }}
                  >
                    <label style={{ flex: 1 }}>
                      Bound Collection Slug
                      <input
                        type="text"
                        data-testid="module-collection-slug-input"
                        placeholder="e.g. illustrations or voice-reels"
                        value={String(selectedModule.config?.collectionSlug ?? "")}
                        onChange={(e) =>
                          patchSelectedModule({
                            config: {
                              ...selectedModule.config,
                              collectionSlug: e.target.value.trim(),
                            },
                          })
                        }
                        className="retro-input"
                        style={{ width: "100%", fontSize: "11px" }}
                      />
                    </label>
                    {collections.length > 0 && (
                      <label style={{ flex: 1 }}>
                        Or Pick Your Collection
                        <select
                          value={String(selectedModule.config?.collectionSlug ?? "")}
                          onChange={(e) =>
                            patchSelectedModule({
                              config: {
                                ...selectedModule.config,
                                collectionSlug: e.target.value,
                              },
                            })
                          }
                          className="retro-input"
                          style={{ width: "100%", fontSize: "11px" }}
                        >
                          <option value="">Choose collection…</option>
                          {collections.map((c) => (
                            <option key={c.id} value={c.slug}>
                              {c.title} ({c.slug})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                {/* Custom Text Content Editor */}
                {(selectedModule.type === "custom_text" ||
                  selectedModule.type === "custom_banner" ||
                  selectedModule.type === "custom_footer") && (
                  <label style={{ fontSize: "11px" }}>
                    Module Content Text
                    <textarea
                      rows={2}
                      data-testid="module-custom-text-input"
                      value={String(
                        selectedModule.config?.body ?? selectedModule.config?.headline ?? "",
                      )}
                      onChange={(e) =>
                        patchSelectedModule({
                          config: {
                            ...selectedModule.config,
                            body: e.target.value,
                            headline: e.target.value,
                          },
                        })
                      }
                      className="retro-input"
                      style={{ width: "100%", fontSize: "11px" }}
                    />
                  </label>
                )}

                {/* Component Part Selector */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                  {selectedModuleDef.parts.map((part) => (
                    <button
                      key={part}
                      type="button"
                      data-testid={`select-part-${part}`}
                      onClick={() => setSelectedPart(part)}
                      className={`retro-btn${selectedPart === part ? " retro-btn-primary" : ""}`}
                      style={{ fontSize: "10.5px", padding: "2px 6px" }}
                    >
                      .ps-part-{part}
                    </button>
                  ))}
                </div>

                {/* Bounded Part Style Controls */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                    gap: "6px",
                    fontSize: "11px",
                  }}
                >
                  <label>
                    Background
                    <input
                      type="color"
                      data-testid="inspector-bg-color"
                      value={currentStyle.backgroundColor ?? "#ffffff"}
                      onChange={(e) => updatePartStyle({ backgroundColor: e.target.value })}
                      style={{ width: "100%", height: "24px" }}
                    />
                  </label>
                  <label>
                    Text Color
                    <input
                      type="color"
                      data-testid="inspector-text-color"
                      value={currentStyle.color ?? "#1a1a1a"}
                      onChange={(e) => updatePartStyle({ color: e.target.value })}
                      style={{ width: "100%", height: "24px" }}
                    />
                  </label>
                  <label>
                    Border Color
                    <input
                      type="color"
                      data-testid="inspector-border-color"
                      value={currentStyle.borderColor ?? "#8b9bb4"}
                      onChange={(e) => updatePartStyle({ borderColor: e.target.value })}
                      style={{ width: "100%", height: "24px" }}
                    />
                  </label>
                  <label>
                    Border Style
                    <select
                      value={currentStyle.borderStyle ?? "solid"}
                      onChange={(e) =>
                        updatePartStyle({
                          borderStyle: e.target.value as BoundedPartStyle["borderStyle"],
                        })
                      }
                      className="retro-input"
                      style={{ width: "100%", fontSize: "11px", padding: "2px" }}
                    >
                      <option value="solid">solid</option>
                      <option value="dashed">dashed</option>
                      <option value="dotted">dotted</option>
                      <option value="double">double</option>
                      <option value="ridge">ridge</option>
                      <option value="groove">groove</option>
                      <option value="none">none</option>
                    </select>
                  </label>
                  <label>
                    Border px ({currentStyle.borderWidthPx ?? 1})
                    <input
                      type="range"
                      min={0}
                      max={6}
                      value={currentStyle.borderWidthPx ?? 1}
                      onChange={(e) => updatePartStyle({ borderWidthPx: Number(e.target.value) })}
                      style={{ width: "100%" }}
                    />
                  </label>
                  <label>
                    Radius px ({currentStyle.borderRadiusPx ?? 0})
                    <input
                      type="range"
                      min={0}
                      max={20}
                      value={currentStyle.borderRadiusPx ?? 0}
                      onChange={(e) => updatePartStyle({ borderRadiusPx: Number(e.target.value) })}
                      style={{ width: "100%" }}
                    />
                  </label>
                  <label>
                    Font Family
                    <select
                      value={currentStyle.fontFamily ?? "verdana"}
                      onChange={(e) =>
                        updatePartStyle({ fontFamily: e.target.value as CuratedStudioFontId })
                      }
                      className="retro-input"
                      style={{ width: "100%", fontSize: "10.5px", padding: "2px" }}
                    >
                      {CURATED_STUDIO_FONTS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Motion Preset
                    <select
                      value={currentStyle.animationPreset ?? "none"}
                      onChange={(e) =>
                        updatePartStyle({
                          animationPreset: e.target.value as BoundedAnimationPreset,
                        })
                      }
                      className="retro-input"
                      style={{ width: "100%", fontSize: "10.5px", padding: "2px" }}
                    >
                      <option value="none">None</option>
                      <option value="ps-anim-float">Gentle Float</option>
                      <option value="ps-anim-twinkle">Soft Twinkle</option>
                      <option value="ps-anim-pulse-soft">Soft Pulse</option>
                    </select>
                  </label>
                </div>

                {/* Anchored Decoration Placer (with Scale, Rotation, Offset & Layering) */}
                <div
                  style={{
                    border: "1px solid var(--ps-panel-border)",
                    padding: "6px",
                    display: "grid",
                    gap: "6px",
                    fontSize: "11px",
                  }}
                >
                  <strong>Attach Sticker / Charm Decoration to Module:</strong>
                  <div
                    style={{ display: "flex", flexWrap: "wrap", gap: "5px", alignItems: "center" }}
                  >
                    <select
                      data-testid="deco-anchor-select"
                      value={decoAnchor}
                      onChange={(e) => setDecoAnchor(e.target.value as DecorationEdgeAnchor)}
                      className="retro-input"
                      style={{ fontSize: "11px", padding: "2px 4px" }}
                    >
                      {EDGE_ANCHORS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      data-testid="deco-caption-input"
                      value={decoCaption}
                      onChange={(e) => setDecoCaption(e.target.value)}
                      placeholder="Charm / caption"
                      className="retro-input"
                      style={{ width: "90px", fontSize: "11px", padding: "2px 5px" }}
                    />
                    {approvedMedia.length > 0 && (
                      <select
                        data-testid="deco-media-select"
                        value={decoMediaId}
                        onChange={(e) => setDecoMediaId(e.target.value)}
                        className="retro-input"
                        style={{ fontSize: "11px", padding: "2px 4px", maxWidth: "150px" }}
                      >
                        <option value="">Charm caption only</option>
                        {approvedMedia.map((m) => (
                          <option key={m.id} value={m.id}>
                            Media: {m.originalFilename}
                          </option>
                        ))}
                      </select>
                    )}
                    <label>
                      Scale
                      <input
                        type="number"
                        step={0.1}
                        min={0.5}
                        max={1.6}
                        value={decoScale}
                        onChange={(e) => setDecoScale(Number(e.target.value))}
                        className="retro-input"
                        style={{ width: "52px", fontSize: "11px", marginLeft: "3px" }}
                      />
                    </label>
                    <label>
                      Rot°
                      <input
                        type="number"
                        step={5}
                        min={-30}
                        max={30}
                        value={decoRotation}
                        onChange={(e) => setDecoRotation(Number(e.target.value))}
                        className="retro-input"
                        style={{ width: "50px", fontSize: "11px", marginLeft: "3px" }}
                      />
                    </label>
                    <label>
                      X
                      <input
                        type="number"
                        min={-24}
                        max={24}
                        value={decoOffsetX}
                        onChange={(e) => setDecoOffsetX(Number(e.target.value))}
                        className="retro-input"
                        style={{ width: "44px", fontSize: "11px", marginLeft: "2px" }}
                      />
                    </label>
                    <label>
                      Y
                      <input
                        type="number"
                        min={-24}
                        max={24}
                        value={decoOffsetY}
                        onChange={(e) => setDecoOffsetY(Number(e.target.value))}
                        className="retro-input"
                        style={{ width: "44px", fontSize: "11px", marginLeft: "2px" }}
                      />
                    </label>
                    <select
                      value={decoLayer}
                      onChange={(e) => setDecoLayer(e.target.value as "front" | "behind")}
                      className="retro-input"
                      style={{ fontSize: "11px", padding: "2px 4px" }}
                    >
                      <option value="front">Above Edge</option>
                      <option value="behind">Behind Frame</option>
                    </select>
                    <button
                      type="button"
                      data-testid="attach-decoration-btn"
                      className="retro-btn"
                      onClick={attachDecoration}
                      style={{ fontSize: "11px" }}
                    >
                      Attach
                    </button>
                  </div>
                  {moduleDecorations.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                      {moduleDecorations.map((d) => (
                        <span
                          key={d.id}
                          style={{
                            border: "1px solid var(--ps-panel-border)",
                            padding: "1px 5px",
                            fontSize: "10.5px",
                          }}
                        >
                          {d.caption || "Image"} @ {d.edgeAnchor} ({d.scale ?? 1}x,{" "}
                          {d.rotationDeg ?? 0}°){" "}
                          <button
                            type="button"
                            onClick={() => removeDecoration(d.id)}
                            style={{ cursor: "pointer", border: "none", background: "transparent" }}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bidirectional Canonical CSS Editor */}
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "4px",
                    }}
                  >
                    <strong style={{ fontSize: "11.5px" }}>
                      Canonical Per-Module CSS (Bidirectional Sync)
                    </strong>
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      data-testid="sync-canonical-css-btn"
                      style={{ fontSize: "11px" }}
                      onClick={() => void syncCssToVisualInspector()}
                    >
                      Compile &amp; Sync CSS → Inspector
                    </button>
                  </div>
                  <textarea
                    value={cssDraft}
                    onChange={(e) => setCssDraft(e.target.value)}
                    rows={5}
                    data-testid="canonical-module-css-input"
                    className="retro-input"
                    style={{ width: "100%", fontFamily: "monospace", fontSize: "11px" }}
                  />
                  {cssStatus && (
                    <div
                      data-testid="canonical-css-status"
                      style={{ fontSize: "11px", marginTop: "4px" }}
                    >
                      {cssStatus}
                    </div>
                  )}
                  {cssDiagnostics.length > 0 && (
                    <ul
                      data-testid="canonical-css-diagnostics"
                      style={{
                        margin: "4px 0 0",
                        paddingLeft: "16px",
                        fontSize: "11px",
                        color: "#991b1b",
                      }}
                    >
                      {cssDiagnostics.map((d, i) => (
                        <li key={i}>
                          {d.line ? (
                            <strong>
                              Line {d.line}
                              {d.column ? `:${d.column}` : ""}{" "}
                            </strong>
                          ) : null}
                          <code>{d.code}</code>: {d.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
