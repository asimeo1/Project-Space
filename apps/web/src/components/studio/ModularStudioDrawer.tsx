"use client";

import { useMemo, useState } from "react";
import {
  PORTFOLIO_DISCIPLINE_LABELS,
  PROFILE_MODULE_REGISTRY,
  type AnchoredProfileDecoration,
  type BoundedPartStyle,
  type DecorationEdgeAnchor,
  type ModulePartKey,
  type PortfolioDiscipline,
  type ProfileLayoutDocumentV2,
  type ProfileLayoutRowKind,
  type ProfileModuleCategory,
  type ProfileModuleDefinition,
  type ProfileModuleInstance,
  type SanitizerDiagnostic,
} from "@retro-social/shared";
import { compileStudioModuleCss } from "../../lib/portfolio-api";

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
      if (style.color) decls.push(`  color: ${style.color};`);
      if (style.borderColor) decls.push(`  border-color: ${style.borderColor};`);
      if (style.borderStyle) decls.push(`  border-style: ${style.borderStyle};`);
      if (typeof style.borderWidthPx === "number")
        decls.push(`  border-width: ${style.borderWidthPx}px;`);
      if (typeof style.borderRadiusPx === "number")
        decls.push(`  border-radius: ${style.borderRadiusPx}px;`);
      if (typeof style.paddingPx === "number") decls.push(`  padding: ${style.paddingPx}px;`);
      if (decls.length > 0) {
        const sel =
          part === "root"
            ? `[data-ps-module="${mod.instanceId}"]`
            : `[data-ps-module="${mod.instanceId}"] .ps-part-${part}`;
        blocks.push(`${sel} {\n${decls.join("\n")}\n}`);
      }
    }
  }
  return blocks.join("\n\n");
}

export function ModularStudioDrawer({
  docV2,
  csrfToken,
  onChangeDocV2,
  onClose,
}: {
  docV2: ProfileLayoutDocumentV2;
  csrfToken: string;
  onChangeDocV2: (next: ProfileLayoutDocumentV2) => void;
  onClose: () => void;
}) {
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
  const [decoAnchor, setDecoAnchor] = useState<DecorationEdgeAnchor>("top_right");
  const [decoCaption, setDecoCaption] = useState("★");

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
      mediaId: null,
      offsetXPx: 0,
      offsetYPx: 0,
      scale: 1,
      opacity: 1,
      caption: decoCaption.trim().slice(0, 60) || "★",
      hideOnMobile: false,
      enabled: true,
    };
    onChangeDocV2({ ...docV2, decorations: [...docV2.decorations, dec] });
  }

  const currentStyle: BoundedPartStyle = selectedModule?.styles?.[selectedPart] ?? {};

  return (
    <section
      className="retro-panel"
      data-testid="modular-studio-drawer"
      aria-label="Modular Personal Website Builder"
      style={{ marginBottom: "12px" }}
    >
      <div className="retro-panel-header retro-panel-header-flex">
        <span>Modular Personal Website &amp; Portfolio Builder (Schema v2)</span>
        <div style={{ display: "flex", gap: "6px" }}>
          <button
            type="button"
            className="retro-btn retro-btn-primary"
            data-testid="open-module-catalog-btn"
            onClick={() => setCatalogOpen((v) => !v)}
          >
            + Add Section / Module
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
            gap: "8px",
            alignItems: "center",
            borderBottom: "1px solid var(--ps-panel-border)",
            paddingBottom: "8px",
          }}
        >
          <strong style={{ fontSize: "12px" }}>Personal Pages:</strong>
          {docV2.pages.map((pg) => (
            <button
              key={pg.pageId}
              type="button"
              onClick={() => setActivePageId(pg.pageId)}
              className={`retro-btn${pg.pageId === activePageId ? " retro-btn-primary" : ""}`}
              style={{ fontSize: "11px" }}
            >
              {pg.label} (/{pg.slug})
            </button>
          ))}
          <input
            type="text"
            value={newPageTitle}
            onChange={(e) => setNewPageTitle(e.target.value)}
            placeholder="New subpage (e.g. Portfolio)"
            className="retro-input"
            style={{ width: "170px", fontSize: "11px", padding: "3px 6px" }}
          />
          <button
            type="button"
            className="retro-btn"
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

        {/* Searchable Add Section / Module Catalog Modal */}
        {catalogOpen && (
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
                maxHeight: "280px",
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

        {/* Two-Pane Grid Composer + Unified Part Inspector / Bidirectional Canonical CSS */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(240px, 1fr) minmax(300px, 1.4fr)",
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
              <div style={{ fontSize: "12px", fontWeight: 700 }}>
                Inspector: <code>[data-ps-module=&quot;{selectedModule.instanceId}&quot;]</code>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                {selectedModuleDef.parts.map((part) => (
                  <button
                    key={part}
                    type="button"
                    onClick={() => setSelectedPart(part)}
                    className={`retro-btn${selectedPart === part ? " retro-btn-primary" : ""}`}
                    style={{ fontSize: "10.5px", padding: "2px 6px" }}
                  >
                    .ps-part-{part}
                  </button>
                ))}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "6px",
                  fontSize: "11px",
                }}
              >
                <label>
                  Background
                  <input
                    type="color"
                    value={currentStyle.backgroundColor ?? "#ffffff"}
                    onChange={(e) => updatePartStyle({ backgroundColor: e.target.value })}
                    style={{ width: "100%", height: "24px" }}
                  />
                </label>
                <label>
                  Text Color
                  <input
                    type="color"
                    value={currentStyle.color ?? "#1a1a1a"}
                    onChange={(e) => updatePartStyle({ color: e.target.value })}
                    style={{ width: "100%", height: "24px" }}
                  />
                </label>
                <label>
                  Border Color
                  <input
                    type="color"
                    value={currentStyle.borderColor ?? "#8b9bb4"}
                    onChange={(e) => updatePartStyle({ borderColor: e.target.value })}
                    style={{ width: "100%", height: "24px" }}
                  />
                </label>
              </div>

              {/* Anchored Decoration Placer */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "6px",
                  alignItems: "center",
                  fontSize: "11px",
                }}
              >
                <strong>Attach Sticker/Charm:</strong>
                <select
                  value={decoAnchor}
                  onChange={(e) => setDecoAnchor(e.target.value as DecorationEdgeAnchor)}
                  className="retro-input"
                  style={{ fontSize: "11px", padding: "2px 5px" }}
                >
                  {EDGE_ANCHORS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={decoCaption}
                  onChange={(e) => setDecoCaption(e.target.value)}
                  className="retro-input"
                  style={{ width: "90px", fontSize: "11px", padding: "2px 5px" }}
                />
                <button
                  type="button"
                  className="retro-btn"
                  onClick={attachDecoration}
                  style={{ fontSize: "11px" }}
                >
                  Attach to Module
                </button>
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
                {cssStatus && <div style={{ fontSize: "11px", marginTop: "4px" }}>{cssStatus}</div>}
                {cssDiagnostics.length > 0 && (
                  <ul
                    style={{
                      margin: "4px 0 0",
                      paddingLeft: "16px",
                      fontSize: "11px",
                      color: "#991b1b",
                    }}
                  >
                    {cssDiagnostics.map((d, i) => (
                      <li key={i}>
                        <code>{d.code}</code>: {d.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
