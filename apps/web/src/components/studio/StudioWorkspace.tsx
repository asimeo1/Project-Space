"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CURATED_STUDIO_FONTS,
  DECORATIVE_PLACEMENT_ZONES,
  upgradeProfileDocumentToV2,
  type CuratedStudioFontId,
  type DecorativePlacementZone,
  type ProfileLayoutDocumentV1,
  type ProfileLayoutDocumentV2,
  type SanitizerDiagnostic,
  type SpaceHeyImportReport,
  type StudioBlock,
  type StudioBlockType,
  type StudioSection,
} from "@retro-social/shared";
import {
  createStudioPreview,
  exportStudioLayout,
  fetchStudioRevisions,
  fetchStudioState,
  importStudioLayout,
  publishStudioLayout,
  resetStudioLayoutToDefault,
  restoreStudioRevision,
  saveStudioDraft,
  syncStudioWorkspace,
  type StudioAssetItem,
  type StudioMediaItem,
  type StudioRevisionItem,
  type StudioStateResponse,
} from "../../lib/studio-api";
import { AssetBrowserModal } from "./AssetBrowserModal";
import { CodeMirrorPane } from "./CodeMirrorPane";
import { ModularStudioDrawer } from "./ModularStudioDrawer";

export interface StudioWorkspaceProps {
  username: string;
  csrfToken: string;
}

type EditorMode = "visual" | "code" | "split";
type ViewportSize = "desktop" | "tablet" | "mobile";
type SidebarTab = "sections" | "appearance" | "typography" | "decorations";
type AssetTarget =
  | { kind: "page_background" }
  | { kind: "palette" }
  | { kind: "gradient" }
  | { kind: "zone"; zone: DecorativePlacementZone }
  | { kind: "block_image"; sectionId: string; blockId: string };

interface HistorySnapshot {
  doc: ProfileLayoutDocumentV1;
  html: string;
  css: string;
}

const MAX_UNDO = 100;

export function StudioWorkspace({ username, csrfToken }: StudioWorkspaceProps) {
  const [state, setState] = useState<StudioStateResponse | null>(null);
  const [doc, setDoc] = useState<ProfileLayoutDocumentV1 | null>(null);
  const [htmlSource, setHtmlSource] = useState("");
  const [cssSource, setCssSource] = useState("");
  const [draftVersion, setDraftVersion] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveConflict, setSaveConflict] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [diagnostics, setDiagnostics] = useState<SanitizerDiagnostic[]>([]);
  const [syncTier, setSyncTier] = useState(1);

  const [mode, setMode] = useState<EditorMode>("visual");
  const [codeTab, setCodeTab] = useState<"html" | "css">("css");
  const [viewport, setViewport] = useState<ViewportSize>("desktop");
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("sections");
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [dragSectionId, setDragSectionId] = useState<string | null>(null);
  const [dragBlockId, setDragBlockId] = useState<string | null>(null);
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const [gradAngle, setGradAngle] = useState<number>(135);
  const [gradColorA, setGradColorA] = useState<string>("#1a2b4c");
  const [gradColorB, setGradColorB] = useState<string>("#4b7bb8");
  const [recoveryCandidate, setRecoveryCandidate] = useState<{
    doc: ProfileLayoutDocumentV1;
    html: string;
    css: string;
    savedAt: string;
  } | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const recoveryStorageKey = `ps_studio_recovery_v1:${username}`;

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");

  // Undo/redo stacks
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  // Modals
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [assetFilterType, setAssetFilterType] = useState("");
  const [assetTarget, setAssetTarget] = useState<AssetTarget>({ kind: "page_background" });
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [revisions, setRevisions] = useState<StudioRevisionItem[]>([]);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importReport, setImportReport] = useState<SpaceHeyImportReport | null>(null);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [modularBuilderOpen, setModularBuilderOpen] = useState(false);
  const [docV2State, setDocV2State] = useState<ProfileLayoutDocumentV2 | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (assetModalOpen) setAssetModalOpen(false);
      else if (historyModalOpen) setHistoryModalOpen(false);
      else if (importModalOpen) setImportModalOpen(false);
      else if (exportJson !== null) setExportJson(null);
      else if (resetModalOpen) setResetModalOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [assetModalOpen, historyModalOpen, importModalOpen, exportJson, resetModalOpen]);

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshPreview = useCallback(
    async (nextDoc: ProfileLayoutDocumentV1, nextHtml?: string, nextCss?: string) => {
      setPreviewLoading(true);
      const res = await createStudioPreview(csrfToken, {
        document: nextDoc,
        htmlSource: nextHtml,
        cssSource: nextCss,
      });
      if (res.ok) {
        setPreviewUrl(res.data.sandboxRenderUrl);
        setDiagnostics(res.data.diagnostics);
      } else {
        setNotice({ kind: "err", text: `Preview error: ${res.error.message}` });
      }
      setPreviewLoading(false);
    },
    [csrfToken],
  );

  const loadInitialState = useCallback(async () => {
    const res = await fetchStudioState();
    if (!res.ok) {
      setNotice({ kind: "err", text: res.error.message });
      return;
    }
    setState(res.data);
    setDoc(res.data.draft.document);
    setDocV2State(res.data.draft.documentV2 ?? null);
    setHtmlSource(res.data.draft.htmlSource);
    setCssSource(res.data.draft.cssSource);
    setDraftVersion(res.data.draft.draftVersion);
    setDiagnostics(res.data.draft.diagnostics ?? []);
    setSyncTier(res.data.draft.syncTier ?? 1);
    setSelectedSectionId(res.data.draft.document.sections[0]?.id ?? null);
    setDirty(false);
    setSaveConflict(null);
    try {
      const raw = window.sessionStorage.getItem(recoveryStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          doc?: ProfileLayoutDocumentV1;
          html?: string;
          css?: string;
          savedAt?: string;
        };
        if (parsed.doc && typeof parsed.html === "string" && typeof parsed.css === "string") {
          setRecoveryCandidate({
            doc: parsed.doc,
            html: parsed.html,
            css: parsed.css,
            savedAt: parsed.savedAt ?? new Date().toISOString(),
          });
        }
      }
    } catch {
      // ignore storage errors
    }
    await refreshPreview(res.data.draft.document);
  }, [recoveryStorageKey, refreshPreview]);

  // Persist dirty drafts in sessionStorage for non-destructive crash/reload recovery
  useEffect(() => {
    if (!dirty || !doc) return;
    try {
      window.sessionStorage.setItem(
        recoveryStorageKey,
        JSON.stringify({
          doc,
          html: htmlSource,
          css: cssSource,
          savedAt: new Date().toISOString(),
        }),
      );
    } catch {
      // ignore quota errors
    }
  }, [dirty, doc, htmlSource, cssSource, recoveryStorageKey]);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  // Warn on unsaved changes before navigating away
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const commitDocChange = useCallback(
    (updater: (prev: ProfileLayoutDocumentV1) => ProfileLayoutDocumentV1) => {
      setDoc((prev) => {
        if (!prev) return prev;
        setUndoStack((u) => [
          ...u.slice(-(MAX_UNDO - 1)),
          { doc: structuredClone(prev), html: htmlSource, css: cssSource },
        ]);
        setRedoStack([]);
        const next = updater(structuredClone(prev));
        setDirty(true);

        if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
        previewTimerRef.current = setTimeout(() => {
          void refreshPreview(next);
        }, 450);

        return next;
      });
    },
    [cssSource, htmlSource, refreshPreview],
  );

  const handleSaveDraft = useCallback(
    async (silent = false) => {
      if (!doc || saving) return;
      setSaving(true);
      const res = await saveStudioDraft(csrfToken, {
        expectedDraftVersion: draftVersion,
        document: doc,
        documentV2: docV2State ?? undefined,
        htmlSource: mode === "visual" ? undefined : htmlSource,
        cssSource: mode === "visual" ? undefined : cssSource,
        syncMode: mode,
      });
      if (res.ok) {
        setDraftVersion(res.data.draftVersion);
        setDoc(res.data.document);
        if (res.data.documentV2 !== undefined) {
          setDocV2State(res.data.documentV2 ?? null);
        }
        setHtmlSource(res.data.htmlSource);
        setCssSource(res.data.cssSource);
        setDiagnostics(res.data.diagnostics ?? []);
        setSyncTier(res.data.syncTier ?? 1);
        setDirty(false);
        setSaveConflict(null);
        setRecoveryCandidate(null);
        try {
          window.sessionStorage.removeItem(recoveryStorageKey);
        } catch {
          // ignore
        }
        if (!silent) setNotice({ kind: "ok", text: `Draft v${res.data.draftVersion} saved.` });
      } else if (res.status === 409) {
        setSaveConflict(res.error.message);
      } else if (!silent) {
        setNotice({ kind: "err", text: res.error.message });
      }
      setSaving(false);
    },
    [
      csrfToken,
      cssSource,
      doc,
      docV2State,
      draftVersion,
      htmlSource,
      mode,
      recoveryStorageKey,
      saving,
    ],
  );

  // Debounced 3-second autosave
  useEffect(() => {
    if (!dirty || !doc || saveConflict) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void handleSaveDraft(true);
    }, 3000);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [dirty, doc, saveConflict, handleSaveDraft]);

  const handleUndo = () => {
    if (!doc || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1]!;
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, { doc: structuredClone(doc), html: htmlSource, css: cssSource }]);
    setDoc(prev.doc);
    setHtmlSource(prev.html);
    setCssSource(prev.css);
    setDirty(true);
    void refreshPreview(prev.doc);
  };

  const handleRedo = () => {
    if (!doc || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, { doc: structuredClone(doc), html: htmlSource, css: cssSource }]);
    setDoc(next.doc);
    setHtmlSource(next.html);
    setCssSource(next.css);
    setDirty(true);
    void refreshPreview(next.doc);
  };

  const handleSyncVisualToCode = async () => {
    if (!doc) return;
    const res = await syncStudioWorkspace(csrfToken, {
      direction: "visual_to_code",
      document: doc,
    });
    if (res.ok) {
      setHtmlSource(res.data.htmlSource);
      setCssSource(res.data.cssSource);
      setDiagnostics(res.data.diagnostics);
      setSyncTier(res.data.syncTier);
      setNotice({ kind: "ok", text: "Code synchronized from visual layout." });
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  };

  const handleSyncCodeToVisual = async () => {
    if (!doc) return;
    const res = await syncStudioWorkspace(csrfToken, {
      direction: "code_to_visual",
      document: doc,
      htmlSource,
      cssSource,
    });
    if (res.ok) {
      if (res.data.rejected) {
        // P4-REV-07: Non-destructive invalid intermediate code handling — keep user's code intact
        // and preserve the last valid sandbox preview while showing inline diagnostics.
        setDiagnostics(res.data.diagnostics);
        setNotice({
          kind: "err",
          text:
            res.data.diagnostics[0]?.message ??
            "Code contains policy violations. Fix highlighted diagnostics before applying.",
        });
        return;
      }
      setDoc(res.data.document);
      setHtmlSource(res.data.htmlSource);
      setCssSource(res.data.cssSource);
      setDiagnostics(res.data.diagnostics);
      setSyncTier(res.data.syncTier);
      setDirty(true);
      await refreshPreview(res.data.document, res.data.htmlSource, res.data.cssSource);
      setNotice({
        kind: res.data.diagnostics.length > 0 ? "warn" : "ok",
        text:
          res.data.diagnostics.length > 0
            ? `Code synced (Tier ${res.data.syncTier}) with ${res.data.diagnostics.length} sanitizer warning(s).`
            : `Code synced cleanly to Visual Editor (Tier ${res.data.syncTier}).`,
      });
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  };

  const handlePublish = async () => {
    if (!doc) return;
    setPublishing(true);
    setNotice(null);
    const res = await publishStudioLayout(csrfToken, {
      document: doc,
      documentV2: docV2State ?? undefined,
      htmlSource: mode === "visual" ? undefined : htmlSource,
      cssSource: mode === "visual" ? undefined : cssSource,
      changeSummary: changeSummary.trim() || undefined,
    });
    if (res.ok) {
      setDiagnostics(res.data.diagnostics);
      if (res.data.published) {
        setNotice({
          kind: "ok",
          text: `Published live as Revision #${res.data.revisionNumber}! View your custom profile at /u/${username}.`,
        });
      } else {
        setNotice({
          kind: "warn",
          text: `Revision #${res.data.revisionNumber} submitted for moderation (${res.data.moderationState}). Previous live layout remains active until approved.`,
        });
      }
      setChangeSummary("");
      const refreshed = await fetchStudioState();
      if (refreshed.ok) setState(refreshed.data);
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
    setPublishing(false);
  };

  const openHistoryModal = async () => {
    setHistoryModalOpen(true);
    const res = await fetchStudioRevisions();
    if (res.ok) setRevisions(res.data.items);
  };

  const handleRestoreRevision = async (revId: string) => {
    const res = await restoreStudioRevision(csrfToken, revId);
    if (res.ok) {
      setHistoryModalOpen(false);
      setNotice({
        kind: res.data.published ? "ok" : "warn",
        text: res.data.published
          ? `Restored & published live as Revision #${res.data.revisionNumber}.`
          : `Restore queued for moderation (${res.data.moderationState}).`,
      });
      await loadInitialState();
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  };

  const handleResetDefault = async () => {
    const res = await resetStudioLayoutToDefault(csrfToken, true);
    if (res.ok) {
      setResetModalOpen(false);
      setNotice({
        kind: "ok",
        text: "Custom layout deactivated & restored to Standard Courier New Profile. Your revision history, bio, avatar, and friends remain intact.",
      });
      await loadInitialState();
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  };

  const handleAnalyzeImport = async (applyToDraft: boolean) => {
    const res = await importStudioLayout(csrfToken, {
      rawInput: importText,
      applyToDraft,
      expectedDraftVersion: draftVersion,
    });
    if (res.ok) {
      setImportReport(res.data.report);
      if (applyToDraft && res.data.appliedDraft) {
        setDoc(res.data.appliedDraft.document);
        setHtmlSource(res.data.appliedDraft.htmlSource);
        setCssSource(res.data.appliedDraft.cssSource);
        setDraftVersion(res.data.appliedDraft.draftVersion);
        setDirty(false);
        await refreshPreview(res.data.appliedDraft.document);
        setNotice({ kind: "ok", text: "Imported & sanitized layout applied to draft." });
      }
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  };

  const handleExport = async () => {
    const res = await exportStudioLayout();
    if (res.ok) {
      setExportJson(JSON.stringify(res.data, null, 2));
    } else {
      setNotice({ kind: "err", text: res.error.message });
    }
  };

  const handleSelectAsset = (asset: StudioAssetItem) => {
    const spec = asset.previewSpec;
    if (assetTarget.kind === "palette" || asset.assetType === "palette") {
      commitDocChange((next) => {
        next.theme.paletteSlug = asset.slug;
        if (typeof spec.pageBg === "string") next.theme.pageBackgroundColor = spec.pageBg;
        if (typeof spec.surfaceBg === "string") next.theme.surfaceColor = spec.surfaceBg;
        if (typeof spec.surfaceAltBg === "string") next.theme.surfaceAltColor = spec.surfaceAltBg;
        if (typeof spec.textColor === "string") next.theme.textColor = spec.textColor;
        if (typeof spec.linkColor === "string") next.theme.linkColor = spec.linkColor;
        if (typeof spec.headingBg === "string") next.theme.accentColor = spec.headingBg;
        if (typeof spec.borderColor === "string") next.theme.borderColor = spec.borderColor;
        return next;
      });
      return;
    }
    if (assetTarget.kind === "gradient" || asset.assetType === "gradient") {
      commitDocChange((next) => {
        next.theme.pageBackgroundGradient =
          typeof spec.cssGradient === "string" ? spec.cssGradient : null;
        next.theme.pageBackgroundAssetSlug = asset.slug;
        next.theme.pageBackgroundMediaId = null;
        return next;
      });
      return;
    }
    if (assetTarget.kind === "zone") {
      const targetZone = assetTarget.zone;
      commitDocChange((next) => {
        const idx = next.decorations.findIndex((d) => d.zone === targetZone);
        const entry = {
          zone: targetZone,
          enabled: true,
          assetSlug: asset.slug,
          mediaId: null,
          caption: typeof spec.label === "string" ? spec.label : asset.name,
          opacity: 1,
          repeat: "no-repeat" as const,
          size: "auto" as const,
        };
        if (idx >= 0) next.decorations[idx] = entry;
        else next.decorations.push(entry);
        return next;
      });
      return;
    }
    // Default: page background pattern/scene
    commitDocChange((next) => {
      next.theme.pageBackgroundAssetSlug = asset.slug;
      next.theme.pageBackgroundGradient = null;
      next.theme.pageBackgroundMediaId = null;
      if (typeof spec.backgroundColor === "string") {
        next.theme.pageBackgroundColor = spec.backgroundColor;
      }
      return next;
    });
  };

  const handleSelectMedia = (media: StudioMediaItem) => {
    if (assetTarget.kind === "zone") {
      const targetZone = assetTarget.zone;
      commitDocChange((next) => {
        const idx = next.decorations.findIndex((d) => d.zone === targetZone);
        const entry = {
          zone: targetZone,
          enabled: true,
          assetSlug: null,
          mediaId: media.mediaId,
          opacity: 1,
          repeat: "no-repeat" as const,
          size: "contain" as const,
        };
        if (idx >= 0) next.decorations[idx] = entry;
        else next.decorations.push(entry);
        return next;
      });
      return;
    }
    if (assetTarget.kind === "block_image") {
      const { sectionId, blockId } = assetTarget;
      commitDocChange((next) => {
        const sec = next.sections.find((s) => s.id === sectionId);
        const blk = sec?.blocks.find((b) => b.id === blockId);
        if (blk) blk.mediaId = media.mediaId;
        return next;
      });
      return;
    }
    commitDocChange((next) => {
      next.theme.pageBackgroundMediaId = media.mediaId;
      next.theme.pageBackgroundAssetSlug = null;
      next.theme.pageBackgroundGradient = null;
      return next;
    });
  };

  const addSection = () => {
    commitDocChange((next) => {
      const id = `sec_${Date.now().toString(36)}`;
      const sec: StudioSection = {
        id,
        title: "New Custom Box",
        column: "right",
        order: next.sections.length,
        visible: true,
        collapsible: false,
        blocks: [
          {
            id: `blk_${Date.now().toString(36)}`,
            type: "paragraph",
            visible: true,
            body: "Write your custom retro section copy here.",
          },
        ],
        subsections: [],
      };
      next.sections.push(sec);
      setSelectedSectionId(id);
      return next;
    });
  };

  const reorderSections = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    commitDocChange((next) => {
      const sorted = [...next.sections].sort((a, b) => a.order - b.order);
      const fromIdx = sorted.findIndex((s) => s.id === fromId);
      const toIdx = sorted.findIndex((s) => s.id === toId);
      if (fromIdx < 0 || toIdx < 0) return next;
      const [moved] = sorted.splice(fromIdx, 1);
      if (!moved) return next;
      sorted.splice(toIdx, 0, moved);
      sorted.forEach((s, i) => {
        s.order = i;
      });
      next.sections = sorted;
      return next;
    });
  };

  const reorderBlocks = (sectionId: string, fromBlockId: string, toBlockId: string) => {
    if (fromBlockId === toBlockId) return;
    commitDocChange((next) => {
      const sec = next.sections.find((s) => s.id === sectionId);
      if (!sec) return next;
      const fromIdx = sec.blocks.findIndex((b) => b.id === fromBlockId);
      const toIdx = sec.blocks.findIndex((b) => b.id === toBlockId);
      if (fromIdx < 0 || toIdx < 0) return next;
      const [moved] = sec.blocks.splice(fromIdx, 1);
      if (!moved) return next;
      sec.blocks.splice(toIdx, 0, moved);
      return next;
    });
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    commitDocChange((next) => {
      const sorted = [...next.sections].sort((a, b) => a.order - b.order);
      const target = index + delta;
      if (target < 0 || target >= sorted.length) return next;
      const [moved] = sorted.splice(index, 1);
      sorted.splice(target, 0, moved!);
      next.sections = sorted.map((s, idx) => ({ ...s, order: idx }));
      return next;
    });
  };

  const addBlockToSection = (sectionId: string, type: StudioBlockType) => {
    commitDocChange((next) => {
      const sec = next.sections.find((s) => s.id === sectionId);
      if (!sec) return next;
      const blk: StudioBlock = {
        id: `blk_${Date.now().toString(36)}`,
        type,
        visible: true,
        title:
          type === "heading" || type === "status_box" || type === "playlist_text"
            ? "New Block"
            : undefined,
        body:
          type === "paragraph" || type === "quote" || type === "status_box"
            ? "Add retro text..."
            : undefined,
        items:
          type === "bullet_list" || type === "badge_row" || type === "playlist_text"
            ? ["Item 1", "Item 2"]
            : undefined,
      };
      sec.blocks.push(blk);
      return next;
    });
  };

  if (!doc || !state) {
    return (
      <section className="retro-panel">
        <div className="retro-panel-header">Profile Studio</div>
        <div className="retro-panel-body" role="status">
          Loading Profile Studio workspace...
        </div>
      </section>
    );
  }

  const sortedSections = [...doc.sections].sort((a, b) => a.order - b.order);
  const activeSection =
    sortedSections.find((s) => s.id === selectedSectionId) ?? sortedSections[0] ?? null;

  return (
    <div className="studio-root" data-testid="profile-studio-workspace">
      {/* Top Studio Toolbar */}
      <div className="retro-panel studio-toolbar">
        <div className="studio-toolbar-group">
          <strong className="studio-brand-label">PROFILE STUDIO</strong>
          <div className="studio-segmented" role="group" aria-label="Editor Mode">
            {(["visual", "code", "split"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`retro-btn ${mode === m ? "retro-btn-primary" : ""}`}
                onClick={() => {
                  setMode(m);
                  if (m !== "visual") void handleSyncVisualToCode();
                }}
              >
                {m === "visual" ? "Visual" : m === "code" ? "Code" : "Split View"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`retro-btn ${modularBuilderOpen ? "retro-btn-primary" : ""}`}
            data-testid="toggle-modular-builder-btn"
            onClick={() => {
              if (!docV2State && doc) setDocV2State(upgradeProfileDocumentToV2(doc));
              setModularBuilderOpen((v) => !v);
            }}
          >
            Modular Builder
          </button>
          <button
            type="button"
            className="retro-btn"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Undo"
          >
            Undo
          </button>
          <button
            type="button"
            className="retro-btn"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Redo"
          >
            Redo
          </button>
        </div>

        <div className="studio-toolbar-group">
          <div className="studio-segmented" role="group" aria-label="Preview Viewport">
            {(["desktop", "tablet", "mobile"] as const).map((vp) => (
              <button
                key={vp}
                type="button"
                className={`retro-btn ${viewport === vp ? "retro-btn-primary" : ""}`}
                onClick={() => setViewport(vp)}
              >
                {vp === "desktop" ? "Desktop" : vp === "tablet" ? "Tablet" : "Mobile"}
              </button>
            ))}
          </div>
          <span className="studio-status-pill" data-testid="studio-draft-status">
            {saving ? "Saving..." : dirty ? `Unsaved (v${draftVersion})` : `Saved v${draftVersion}`}
          </span>
          <button
            type="button"
            className="retro-btn"
            onClick={() => void handleSaveDraft(false)}
            disabled={saving}
          >
            Save Draft
          </button>
          <button type="button" className="retro-btn" onClick={() => void openHistoryModal()}>
            History
          </button>
          <button
            type="button"
            className="retro-btn"
            onClick={() => {
              setImportModalOpen(true);
              setExportJson(null);
            }}
          >
            Import / Export
          </button>
          <button type="button" className="retro-btn" onClick={() => setResetModalOpen(true)}>
            Reset Default
          </button>
          <button
            type="button"
            className="retro-btn retro-btn-primary"
            disabled={publishing}
            onClick={() => void handlePublish()}
          >
            {publishing ? "Publishing..." : "Publish Layout"}
          </button>
          <a
            href="/layouts/submit"
            className="retro-btn"
            style={{ textDecoration: "none" }}
            title="Share this design as a reusable template in the Community Layouts Library"
          >
            Share to Library
          </a>
          <Link href={`/u/${encodeURIComponent(username)}`} className="retro-btn">
            View Profile
          </Link>
        </div>
      </div>

      {modularBuilderOpen && docV2State && (
        <ModularStudioDrawer
          docV2={docV2State}
          csrfToken={csrfToken}
          username={username}
          onChangeDocV2={(next) => {
            setDocV2State(next);
            setDirty(true);
          }}
          onClose={() => setModularBuilderOpen(false)}
        />
      )}

      {saveConflict && (
        <div className="retro-alert retro-alert-error" role="alert">
          <strong>Draft Conflict:</strong> {saveConflict}{" "}
          <button type="button" className="retro-btn" onClick={() => void loadInitialState()}>
            Reload Latest Draft
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`retro-alert ${
            notice.kind === "err"
              ? "retro-alert-error"
              : notice.kind === "warn"
                ? "retro-alert-warning"
                : "retro-alert-success"
          }`}
          role="status"
          data-testid="studio-notice"
        >
          {notice.text}
        </div>
      )}

      {/* Main 3-pane Studio Grid */}
      <div className={`studio-workspace-grid studio-mode-${mode}`}>
        {/* Left Sidebar */}
        <aside className="retro-panel studio-sidebar">
          <div className="retro-panel-header">Studio Controls</div>
          <div className="retro-panel-body">
            <div className="studio-sidebar-tabs">
              {(
                [
                  ["sections", "Sections"],
                  ["appearance", "Theme"],
                  ["typography", "Fonts"],
                  ["decorations", "12 Zones"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`retro-btn ${sidebarTab === id ? "retro-btn-primary" : ""}`}
                  onClick={() => setSidebarTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {sidebarTab === "sections" && (
              <div className="studio-sidebar-section">
                <div className="studio-subhead">Protected Host Regions (Locked)</div>
                <ul className="studio-protected-list">
                  {state.protectedHostSections.map((p) => (
                    <li key={p.id} title={p.reason}>
                      <span>[LOCKED]</span> {p.label}
                    </li>
                  ))}
                </ul>

                <div className="studio-subhead" style={{ marginTop: "12px" }}>
                  Custom Profile Sections ({sortedSections.length}/{state.budgets.maxSections})
                </div>
                <button
                  type="button"
                  className="retro-btn retro-btn-primary"
                  style={{ width: "100%", marginBottom: "8px" }}
                  onClick={addSection}
                >
                  + Add Custom Section
                </button>
                <div className="studio-section-tree">
                  {sortedSections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => setDragSectionId(sec.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragSectionId) reorderSections(dragSectionId, sec.id);
                        setDragSectionId(null);
                      }}
                      onDragEnd={() => setDragSectionId(null)}
                      data-testid={`section-row-${sec.id}`}
                      className={`studio-section-row ${
                        activeSection?.id === sec.id ? "studio-section-row-active" : ""
                      } ${dragSectionId === sec.id ? "studio-dragging" : ""}`}
                    >
                      <span
                        className="studio-drag-handle"
                        aria-hidden="true"
                        title="Drag to reorder"
                      >
                        ::
                      </span>
                      <button
                        type="button"
                        className="studio-section-select"
                        onClick={() => setSelectedSectionId(sec.id)}
                      >
                        {sec.visible ? "[ON]" : "[OFF]"} {sec.title} ({sec.column})
                      </button>
                      <div className="studio-section-mini-actions">
                        <button
                          type="button"
                          className="retro-btn"
                          aria-label={`Move ${sec.title} up`}
                          disabled={idx === 0}
                          onClick={() => moveSection(idx, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="retro-btn"
                          aria-label={`Move ${sec.title} down`}
                          disabled={idx === sortedSections.length - 1}
                          onClick={() => moveSection(idx, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sidebarTab === "appearance" && (
              <div className="studio-sidebar-section">
                <div className="studio-subhead">Retro Assets &amp; Palettes</div>
                <div className="studio-stack-btns">
                  <button
                    type="button"
                    className="retro-btn retro-btn-primary"
                    onClick={() => {
                      setAssetTarget({ kind: "palette" });
                      setAssetFilterType("palette");
                      setAssetModalOpen(true);
                    }}
                  >
                    Browse 12 Retro Palettes
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => {
                      setAssetTarget({ kind: "page_background" });
                      setAssetFilterType("pattern");
                      setAssetModalOpen(true);
                    }}
                  >
                    Browse Patterns &amp; Scenes
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => {
                      setAssetTarget({ kind: "gradient" });
                      setAssetFilterType("gradient");
                      setAssetModalOpen(true);
                    }}
                  >
                    Browse Gradients
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => {
                      setAssetTarget({ kind: "page_background" });
                      setAssetFilterType("uploads");
                      setAssetModalOpen(true);
                    }}
                  >
                    Upload Custom Background
                  </button>
                </div>

                <div className="studio-subhead" style={{ marginTop: "12px" }}>
                  Colors &amp; Layout
                </div>
                <label className="studio-field">
                  <span>Page Background</span>
                  <input
                    type="color"
                    value={doc.theme.pageBackgroundColor}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.pageBackgroundColor = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Section Surface</span>
                  <input
                    type="color"
                    value={doc.theme.surfaceColor}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.surfaceColor = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Accent / Header</span>
                  <input
                    type="color"
                    value={doc.theme.accentColor}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.accentColor = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Text Color</span>
                  <input
                    type="color"
                    value={doc.theme.textColor}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.textColor = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Link Color</span>
                  <input
                    type="color"
                    value={doc.theme.linkColor}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.linkColor = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Border Color</span>
                  <input
                    type="color"
                    value={doc.theme.borderColor}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.borderColor = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Border Style</span>
                  <select
                    className="retro-input"
                    value={doc.theme.borderStyle}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.borderStyle = e.target
                          .value as ProfileLayoutDocumentV1["theme"]["borderStyle"];
                        return n;
                      })
                    }
                  >
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                    <option value="double">Double</option>
                    <option value="ridge">Ridge</option>
                    <option value="groove">Groove</option>
                  </select>
                </label>
                <label className="studio-field">
                  <span>Columns Layout</span>
                  <select
                    className="retro-input"
                    value={doc.theme.layoutColumns}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.layoutColumns = e.target
                          .value as ProfileLayoutDocumentV1["theme"]["layoutColumns"];
                        return n;
                      })
                    }
                  >
                    <option value="two_column_classic">2-Column Classic</option>
                    <option value="two_column_wide_right">2-Column Wide Right</option>
                    <option value="single_column">Single Column</option>
                  </select>
                </label>

                <div className="studio-subhead" style={{ marginTop: "12px" }}>
                  Pattern Scale &amp; Gradient Builder
                </div>
                <label className="studio-field">
                  <span>Pattern Tile Scale ({doc.theme.pageBackgroundPatternScalePx ?? 32}px)</span>
                  <input
                    type="range"
                    min={16}
                    max={128}
                    step={4}
                    aria-label="Pattern Tile Scale"
                    value={doc.theme.pageBackgroundPatternScalePx ?? 32}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.pageBackgroundPatternScalePx = Number(e.target.value);
                        return n;
                      })
                    }
                  />
                </label>
                <div className="studio-gradient-builder">
                  <div className="studio-gradient-row">
                    <label className="studio-field">
                      <span>Stop 1</span>
                      <input
                        type="color"
                        value={gradColorA}
                        onChange={(e) => setGradColorA(e.target.value)}
                      />
                    </label>
                    <label className="studio-field">
                      <span>Stop 2</span>
                      <input
                        type="color"
                        value={gradColorB}
                        onChange={(e) => setGradColorB(e.target.value)}
                      />
                    </label>
                    <label className="studio-field">
                      <span>Angle ({gradAngle}deg)</span>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={15}
                        value={gradAngle}
                        onChange={(e) => setGradAngle(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <div className="studio-stack-btns">
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      onClick={() =>
                        commitDocChange((n) => {
                          n.theme.pageBackgroundGradient = `linear-gradient(${gradAngle}deg, ${gradColorA} 0%, ${gradColorB} 100%)`;
                          return n;
                        })
                      }
                    >
                      Apply Custom Gradient
                    </button>
                    {doc.theme.pageBackgroundGradient && (
                      <button
                        type="button"
                        className="retro-btn"
                        onClick={() =>
                          commitDocChange((n) => {
                            n.theme.pageBackgroundGradient = null;
                            return n;
                          })
                        }
                      >
                        Clear Gradient
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {sidebarTab === "typography" && (
              <div className="studio-sidebar-section">
                <div className="studio-subhead">Curated System Fonts (11 Zero-CDN)</div>
                <label className="studio-field">
                  <span>Heading Font</span>
                  <select
                    className="retro-input"
                    value={doc.theme.headingFont}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.headingFont = e.target.value as CuratedStudioFontId;
                        return n;
                      })
                    }
                  >
                    {CURATED_STUDIO_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="studio-field">
                  <span>Body Font</span>
                  <select
                    className="retro-input"
                    value={doc.theme.bodyFont}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.bodyFont = e.target.value as CuratedStudioFontId;
                        return n;
                      })
                    }
                  >
                    {CURATED_STUDIO_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="studio-field">
                  <span>Base Font Size ({doc.theme.baseFontSizePx}px)</span>
                  <input
                    type="range"
                    min={12}
                    max={18}
                    value={doc.theme.baseFontSizePx}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        n.theme.baseFontSizePx = Number(e.target.value);
                        return n;
                      })
                    }
                  />
                </label>
                <div className="studio-font-preview-list">
                  {CURATED_STUDIO_FONTS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="studio-font-sample-btn"
                      style={{ fontFamily: f.cssStack }}
                      onClick={() =>
                        commitDocChange((n) => {
                          n.theme.bodyFont = f.id;
                          return n;
                        })
                      }
                    >
                      <strong>{f.label}</strong>
                      <span>{f.sampleText}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sidebarTab === "decorations" && (
              <div className="studio-sidebar-section">
                <div className="studio-subhead">12 Bounded Decorative Zones</div>
                <p className="studio-help-text">
                  Place retro stamps, stickers, dividers, or approved uploads in safe sandbox zones.
                </p>
                <div className="studio-zone-list">
                  {DECORATIVE_PLACEMENT_ZONES.map((zone) => {
                    const dec = doc.decorations.find((d) => d.zone === zone);
                    return (
                      <div key={zone} className="studio-zone-row">
                        <div>
                          <strong>{zone.replaceAll("_", " ")}</strong>
                          <div className="studio-help-text">
                            {dec?.enabled
                              ? (dec.assetSlug ?? (dec.mediaId ? "Uploaded image" : "Enabled"))
                              : "Disabled"}
                          </div>
                        </div>
                        <div className="studio-section-mini-actions">
                          <button
                            type="button"
                            className="retro-btn"
                            onClick={() => {
                              setAssetTarget({ kind: "zone", zone });
                              setAssetFilterType(zone.includes("divider") ? "divider" : "stamp");
                              setAssetModalOpen(true);
                            }}
                          >
                            Pick
                          </button>
                          {dec?.enabled && (
                            <button
                              type="button"
                              className="retro-btn"
                              onClick={() =>
                                commitDocChange((n) => {
                                  const item = n.decorations.find((d) => d.zone === zone);
                                  if (item) {
                                    item.enabled = false;
                                    item.assetSlug = null;
                                    item.mediaId = null;
                                  }
                                  return n;
                                })
                              }
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Center Live Sandbox Preview & CodeMirror 6 Editor */}
        <section className="studio-center-stage">
          {recoveryCandidate && (
            <div
              className="retro-alert retro-alert-warning"
              role="status"
              data-testid="studio-recovery-banner"
            >
              <strong>Unsaved Local Session Found:</strong> Recover edits from{" "}
              {new Date(recoveryCandidate.savedAt).toLocaleTimeString()}?{" "}
              <button
                type="button"
                className="retro-btn retro-btn-primary"
                onClick={() => {
                  setDoc(recoveryCandidate.doc);
                  setHtmlSource(recoveryCandidate.html);
                  setCssSource(recoveryCandidate.css);
                  setDirty(true);
                  setRecoveryCandidate(null);
                  void refreshPreview(
                    recoveryCandidate.doc,
                    recoveryCandidate.html,
                    recoveryCandidate.css,
                  );
                }}
              >
                Restore Unsaved Edits
              </button>{" "}
              <button
                type="button"
                className="retro-btn"
                onClick={() => {
                  setRecoveryCandidate(null);
                  try {
                    window.sessionStorage.removeItem(recoveryStorageKey);
                  } catch {
                    // ignore
                  }
                }}
              >
                Discard
              </button>
            </div>
          )}

          <div
            ref={splitContainerRef}
            className={mode === "split" ? "studio-split-container" : "studio-single-container"}
            style={
              mode === "split"
                ? {
                    gridTemplateColumns: `${splitPercent}% 8px ${100 - splitPercent}%`,
                  }
                : undefined
            }
          >
            {(mode === "visual" || mode === "split") && (
              <div className="retro-panel studio-preview-panel">
                <div className="retro-panel-header studio-panel-header-flex">
                  <span>
                    Isolated Sandbox Live Preview ({viewport}) &middot; Policy{" "}
                    <code>{state.securityPolicyVersion}</code>
                  </span>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() =>
                      void refreshPreview(
                        doc,
                        mode === "visual" ? undefined : htmlSource,
                        mode === "visual" ? undefined : cssSource,
                      )
                    }
                  >
                    {previewLoading ? "Refreshing..." : "Refresh Preview"}
                  </button>
                </div>
                <div
                  className="studio-preview-frame-wrap ps-studio-preview-isolated"
                  data-profile-canvas="isolated"
                  data-testid="studio-preview-isolated-stage"
                >
                  {previewUrl ? (
                    <iframe
                      title="Profile Studio Isolated Sandbox Preview"
                      src={previewUrl}
                      sandbox=""
                      referrerPolicy="no-referrer"
                      data-testid="studio-preview-iframe"
                      className={`studio-sandbox-iframe studio-vp-${viewport}`}
                    />
                  ) : (
                    <div className="retro-panel-body">Generating sandboxed preview...</div>
                  )}
                </div>
              </div>
            )}

            {mode === "split" && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize preview and code panes"
                aria-valuemin={25}
                aria-valuemax={75}
                aria-valuenow={splitPercent}
                tabIndex={0}
                className="studio-split-divider"
                data-testid="studio-split-divider"
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setSplitPercent((p) => Math.max(25, p - 5));
                  } else if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setSplitPercent((p) => Math.min(75, p + 5));
                  }
                }}
                onPointerDown={(e) => {
                  const container = splitContainerRef.current;
                  if (!container) return;
                  e.preventDefault();
                  const onMove = (ev: PointerEvent) => {
                    const rect = container.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    const pct = Math.round(((ev.clientX - rect.left) / rect.width) * 100);
                    setSplitPercent(Math.min(75, Math.max(25, pct)));
                  };
                  const onUp = () => {
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                  };
                  window.addEventListener("pointermove", onMove);
                  window.addEventListener("pointerup", onUp);
                }}
              />
            )}

            {(mode === "code" || mode === "split") && (
              <div className="retro-panel studio-code-panel">
                <div className="retro-panel-header studio-panel-header-flex">
                  <div className="studio-segmented">
                    <button
                      type="button"
                      className={`retro-btn ${codeTab === "css" ? "retro-btn-primary" : ""}`}
                      onClick={() => setCodeTab("css")}
                    >
                      CSS Editor
                    </button>
                    <button
                      type="button"
                      className={`retro-btn ${codeTab === "html" ? "retro-btn-primary" : ""}`}
                      onClick={() => setCodeTab("html")}
                    >
                      HTML Editor
                    </button>
                  </div>
                  <div className="studio-toolbar-group">
                    <span className="studio-status-pill">
                      Sync Tier {syncTier} &middot; Islands: {doc.advancedCodeIslands.length}
                    </span>
                    <button
                      type="button"
                      className="retro-btn"
                      onClick={() => void handleSyncVisualToCode()}
                    >
                      From Visual
                    </button>
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      onClick={() => void handleSyncCodeToVisual()}
                    >
                      Apply Code → Preview
                    </button>
                  </div>
                </div>
                <div className="retro-panel-body">
                  {codeTab === "css" ? (
                    <CodeMirrorPane
                      language="css"
                      value={cssSource}
                      onChange={(val) => {
                        setCssSource(val);
                        setDirty(true);
                      }}
                      ariaLabel="Profile Studio CSS Code Editor"
                    />
                  ) : (
                    <CodeMirrorPane
                      language="html"
                      value={htmlSource}
                      onChange={(val) => {
                        setHtmlSource(val);
                        setDirty(true);
                      }}
                      ariaLabel="Profile Studio HTML Code Editor"
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {diagnostics.length > 0 && (
            <div className="retro-panel" data-testid="studio-diagnostics">
              <div className="retro-panel-header">
                Security Sanitizer Diagnostics ({diagnostics.length})
              </div>
              <div className="retro-panel-body">
                <ul className="studio-diag-list">
                  {diagnostics.slice(0, 12).map((d, idx) => (
                    <li key={`${d.code}-${idx}`} className={`studio-diag-${d.severity}`}>
                      <strong>[{d.code}]</strong>{" "}
                      {d.line ? `(line ${d.line}${d.column ? `:${d.column}` : ""}) ` : ""}
                      {d.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>

        {/* Right Contextual Inspector */}
        <aside className="retro-panel studio-inspector">
          <div className="retro-panel-header">Section &amp; Block Inspector</div>
          <div className="retro-panel-body">
            {activeSection ? (
              <>
                <label className="studio-field">
                  <span>Section Title</span>
                  <input
                    type="text"
                    className="retro-input"
                    value={activeSection.title}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        const s = n.sections.find((x) => x.id === activeSection.id);
                        if (s) s.title = e.target.value;
                        return n;
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>Column Placement</span>
                  <select
                    className="retro-input"
                    value={activeSection.column}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        const s = n.sections.find((x) => x.id === activeSection.id);
                        if (s) s.column = e.target.value as StudioSection["column"];
                        return n;
                      })
                    }
                  >
                    <option value="left">Left Column</option>
                    <option value="right">Right Column</option>
                    <option value="full">Full Width</option>
                  </select>
                </label>
                <div className="studio-inline-checks">
                  <label className="studio-checkbox-label">
                    <input
                      type="checkbox"
                      checked={activeSection.visible}
                      onChange={(e) =>
                        commitDocChange((n) => {
                          const s = n.sections.find((x) => x.id === activeSection.id);
                          if (s) s.visible = e.target.checked;
                          return n;
                        })
                      }
                    />
                    Visible
                  </label>
                  <label className="studio-checkbox-label">
                    <input
                      type="checkbox"
                      checked={activeSection.collapsible}
                      onChange={(e) =>
                        commitDocChange((n) => {
                          const s = n.sections.find((x) => x.id === activeSection.id);
                          if (s) s.collapsible = e.target.checked;
                          return n;
                        })
                      }
                    />
                    Collapsible
                  </label>
                </div>

                {/* P4-REV-07: Section-specific typography override */}
                <label className="studio-field" style={{ marginTop: "8px" }}>
                  <span>Section Font Override</span>
                  <select
                    className="retro-input"
                    aria-label="Section Font Override"
                    value={activeSection.style?.fontFamily ?? ""}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        const s = n.sections.find((x) => x.id === activeSection.id);
                        if (s) {
                          s.style = s.style ?? {};
                          s.style.fontFamily = e.target.value
                            ? (e.target.value as CuratedStudioFontId)
                            : undefined;
                        }
                        return n;
                      })
                    }
                  >
                    <option value="">Inherit Theme Body Font</option>
                    {CURATED_STUDIO_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="studio-field">
                  <span>
                    Section Font Size ({activeSection.style?.fontSizePx ?? doc.theme.baseFontSizePx}
                    px)
                  </span>
                  <input
                    type="range"
                    min={11}
                    max={20}
                    aria-label="Section Font Size"
                    value={Math.min(
                      20,
                      activeSection.style?.fontSizePx ?? doc.theme.baseFontSizePx,
                    )}
                    onChange={(e) =>
                      commitDocChange((n) => {
                        const s = n.sections.find((x) => x.id === activeSection.id);
                        if (s) {
                          s.style = s.style ?? {};
                          s.style.fontSizePx = Number(e.target.value);
                        }
                        return n;
                      })
                    }
                  />
                </label>

                <div className="studio-subhead" style={{ marginTop: "10px" }}>
                  Blocks ({activeSection.blocks.length})
                </div>
                <div className="studio-blocks-editor">
                  {activeSection.blocks.map((blk) => (
                    <div
                      key={blk.id}
                      draggable
                      onDragStart={() => setDragBlockId(blk.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragBlockId) reorderBlocks(activeSection.id, dragBlockId, blk.id);
                        setDragBlockId(null);
                      }}
                      onDragEnd={() => setDragBlockId(null)}
                      className={`studio-block-card ${dragBlockId === blk.id ? "studio-dragging" : ""}`}
                    >
                      <div className="studio-block-card-head">
                        <span>
                          <span className="studio-drag-handle" aria-hidden="true">
                            ::{" "}
                          </span>
                          <strong>{blk.type}</strong>
                        </span>
                        <button
                          type="button"
                          className="retro-btn"
                          onClick={() =>
                            commitDocChange((n) => {
                              const s = n.sections.find((x) => x.id === activeSection.id);
                              if (s) s.blocks = s.blocks.filter((b) => b.id !== blk.id);
                              return n;
                            })
                          }
                        >
                          Remove
                        </button>
                      </div>
                      {(blk.type === "heading" ||
                        blk.type === "status_box" ||
                        blk.type === "bullet_list" ||
                        blk.type === "playlist_text") && (
                        <input
                          type="text"
                          className="retro-input"
                          placeholder="Title"
                          value={blk.title ?? ""}
                          onChange={(e) =>
                            commitDocChange((n) => {
                              const s = n.sections.find((x) => x.id === activeSection.id);
                              const b = s?.blocks.find((x) => x.id === blk.id);
                              if (b) b.title = e.target.value;
                              return n;
                            })
                          }
                        />
                      )}
                      {(blk.type === "paragraph" ||
                        blk.type === "rich_text" ||
                        blk.type === "quote" ||
                        blk.type === "status_box") && (
                        <textarea
                          className="retro-input"
                          rows={3}
                          value={blk.body ?? ""}
                          onChange={(e) =>
                            commitDocChange((n) => {
                              const s = n.sections.find((x) => x.id === activeSection.id);
                              const b = s?.blocks.find((x) => x.id === blk.id);
                              if (b) b.body = e.target.value;
                              return n;
                            })
                          }
                        />
                      )}
                      {(blk.type === "bullet_list" ||
                        blk.type === "badge_row" ||
                        blk.type === "playlist_text") && (
                        <textarea
                          className="retro-input"
                          rows={3}
                          placeholder="One item per line"
                          value={(blk.items ?? []).join("\n")}
                          onChange={(e) =>
                            commitDocChange((n) => {
                              const s = n.sections.find((x) => x.id === activeSection.id);
                              const b = s?.blocks.find((x) => x.id === blk.id);
                              if (b) {
                                b.items = e.target.value
                                  .split("\n")
                                  .map((line) => line.trim())
                                  .filter(Boolean);
                              }
                              return n;
                            })
                          }
                        />
                      )}
                      {blk.type === "image" && (
                        <button
                          type="button"
                          className="retro-btn"
                          onClick={() => {
                            setAssetTarget({
                              kind: "block_image",
                              sectionId: activeSection.id,
                              blockId: blk.id,
                            });
                            setAssetFilterType("uploads");
                            setAssetModalOpen(true);
                          }}
                        >
                          {blk.mediaId ? "Change Uploaded Image" : "Pick Uploaded Image"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="studio-add-block-row">
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => addBlockToSection(activeSection.id, "heading")}
                  >
                    + Heading
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => addBlockToSection(activeSection.id, "paragraph")}
                  >
                    + Text
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => addBlockToSection(activeSection.id, "quote")}
                  >
                    + Quote
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => addBlockToSection(activeSection.id, "badge_row")}
                  >
                    + Badges
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => addBlockToSection(activeSection.id, "playlist_text")}
                  >
                    + Playlist
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => addBlockToSection(activeSection.id, "divider")}
                  >
                    + Divider
                  </button>
                </div>

                <div
                  style={{ marginTop: "12px", borderTop: "1px solid #c5d0df", paddingTop: "8px" }}
                >
                  <label className="studio-field">
                    <span>Publish Note (optional)</span>
                    <input
                      type="text"
                      className="retro-input"
                      placeholder="e.g. Added neon arcade theme"
                      value={changeSummary}
                      onChange={(e) => setChangeSummary(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="retro-btn"
                    style={{ marginTop: "6px" }}
                    onClick={() =>
                      commitDocChange((n) => {
                        n.sections = n.sections.filter((s) => s.id !== activeSection.id);
                        setSelectedSectionId(n.sections[0]?.id ?? null);
                        return n;
                      })
                    }
                  >
                    Delete This Section
                  </button>
                </div>
              </>
            ) : (
              <p className="studio-help-text">Select or add a section to edit its properties.</p>
            )}
          </div>
        </aside>
      </div>

      {/* Starter Retro Asset & Moderated Uploads Modal */}
      <AssetBrowserModal
        open={assetModalOpen}
        csrfToken={csrfToken}
        initialFilterType={assetFilterType}
        onClose={() => setAssetModalOpen(false)}
        onSelectAsset={handleSelectAsset}
        onSelectMedia={handleSelectMedia}
      />

      {/* Version History Modal */}
      {historyModalOpen && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Layout Version History"
        >
          <div className="studio-modal retro-panel">
            <div className="retro-panel-header studio-modal-header">
              <span>Layout Revision History (Immutable Archive)</span>
              <button
                type="button"
                className="retro-btn"
                onClick={() => setHistoryModalOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="retro-panel-body">
              {revisions.length === 0 ? (
                <p className="studio-help-text">No published revisions yet.</p>
              ) : (
                <table className="studio-history-table">
                  <thead>
                    <tr>
                      <th>Rev</th>
                      <th>Status</th>
                      <th>Policy</th>
                      <th>Summary</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revisions.map((r) => (
                      <tr key={r.id}>
                        <td>#{r.revisionNumber}</td>
                        <td>
                          {r.status}
                          {r.isActive ? " (LIVE)" : ""}
                        </td>
                        <td>
                          <code>{r.securityPolicyVersion}</code>
                        </td>
                        <td>{r.changeSummary || "—"}</td>
                        <td>
                          <button
                            type="button"
                            className="retro-btn"
                            disabled={r.status === "rejected" || r.status === "quarantined"}
                            onClick={() => void handleRestoreRevision(r.id)}
                          >
                            Restore
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Import / Export Modal */}
      {importModalOpen && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Import and Export Layout"
        >
          <div className="studio-modal retro-panel">
            <div className="retro-panel-header studio-modal-header">
              <span>Import SpaceHey / HTML+CSS &amp; Portable Export</span>
              <button type="button" className="retro-btn" onClick={() => setImportModalOpen(false)}>
                Close
              </button>
            </div>
            <div className="retro-panel-body">
              <div className="studio-subhead">Import SpaceHey CSS or HTML+CSS</div>
              <p className="studio-help-text">
                External URLs, remote fonts, scripts, forms, and host-navigation overrides are
                stripped transparently with a full diagnostic report.
              </p>
              <textarea
                className="retro-input"
                rows={6}
                placeholder="Paste SpaceHey <style>...</style> or custom CSS/HTML here..."
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <div className="retro-actions" style={{ marginTop: "8px" }}>
                <button
                  type="button"
                  className="retro-btn"
                  onClick={() => void handleAnalyzeImport(false)}
                >
                  Analyze Only
                </button>
                <button
                  type="button"
                  className="retro-btn retro-btn-primary"
                  onClick={() => void handleAnalyzeImport(true)}
                >
                  Import &amp; Apply to Draft
                </button>
              </div>
              {importReport && (
                <div className="retro-alert retro-alert-warning" style={{ marginTop: "10px" }}>
                  <strong>Format:</strong> {importReport.detectedFormat} &middot;{" "}
                  <strong>Preserved Rules:</strong> {importReport.preservedRulesCount} &middot;{" "}
                  <strong>Stripped Rules:</strong> {importReport.strippedRulesCount} &middot;{" "}
                  <strong>External URLs Stripped:</strong>{" "}
                  {importReport.strippedExternalUrls.length} &middot;{" "}
                  <strong>Host Overrides Stripped:</strong>{" "}
                  {importReport.strippedHostOverrides.length}
                </div>
              )}

              <div className="studio-subhead" style={{ marginTop: "14px" }}>
                Portable Redacted Export
              </div>
              <button type="button" className="retro-btn" onClick={() => void handleExport()}>
                Generate Redacted Export JSON
              </button>
              {exportJson && (
                <textarea
                  className="retro-input"
                  rows={6}
                  readOnly
                  value={exportJson}
                  style={{ marginTop: "8px" }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reset to Default Confirmation Modal */}
      {resetModalOpen && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Reset Profile Layout"
        >
          <div className="studio-modal retro-panel" style={{ maxWidth: "520px" }}>
            <div className="retro-panel-header studio-modal-header">
              <span>Reset to Standard Profile Layout?</span>
              <button type="button" className="retro-btn" onClick={() => setResetModalOpen(false)}>
                Cancel
              </button>
            </div>
            <div className="retro-panel-body">
              <p>
                This will immediately deactivate your custom Profile Studio layout and return your
                public profile to the clean Courier New Standard Profile.
              </p>
              <p className="studio-help-text">
                <strong>Safe &amp; Non-Destructive:</strong> Your bio, avatar, banner, friends,
                favorites, blocks, privacy settings, and immutable layout revision archive are NOT
                deleted.
              </p>
              <div className="retro-actions">
                <button
                  type="button"
                  className="retro-btn retro-btn-primary"
                  onClick={() => void handleResetDefault()}
                >
                  Confirm Reset to Default
                </button>
                <button
                  type="button"
                  className="retro-btn"
                  onClick={() => setResetModalOpen(false)}
                >
                  Keep Custom Layout
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
