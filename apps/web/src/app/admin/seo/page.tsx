"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  StepUpNotice,
  fmtDateTime,
  hasPermission,
  statusBadgeClass,
  useAdminAction,
} from "../../../components/admin/phase11-ui";
import {
  SEO_ROBOTS_OPTIONS,
  activateSeoSettings,
  createSeoOverride,
  createSeoSettingsDraft,
  deleteSeoOverride,
  fetchSeoOverrides,
  fetchSeoSettings,
  fetchSeoSitemapPreview,
  updateSeoOverride,
  updateSeoSettingsDraft,
  type SeoOverrideRow,
  type SeoRobotsDirective,
  type SeoSettingsRow,
  type SeoSitemapPreview,
} from "../../../lib/admin-api";

const VIEWS = ["Site Settings", "Page Overrides", "Sitemap Preview"] as const;
type View = (typeof VIEWS)[number];

/** Mirrors the server-side hard-coded list for display/hinting only; the API is authoritative. */
const PRIVATE_PREFIXES = [
  "/admin",
  "/api",
  "/v1",
  "/auth",
  "/login",
  "/register",
  "/settings",
  "/account",
  "/messages",
  "/mail",
  "/studio",
] as const;

function isPrivatePath(path: string): boolean {
  const p = path.trim();
  return [...PRIVATE_PREFIXES, "/u"].some((pre) => p === pre || p.startsWith(`${pre}/`));
}

interface SettingsForm {
  versionTag: string;
  defaultTitleTemplate: string;
  defaultDescription: string;
  defaultOgImagePath: string;
  robotsTxt: string;
  sitemapEnabled: boolean;
  indexPublicProfiles: boolean;
  indexPublicBlogs: boolean;
  indexPublicForums: boolean;
}

const EMPTY_SETTINGS: SettingsForm = {
  versionTag: "",
  defaultTitleTemplate: "{{page}} | {{site_name}}",
  defaultDescription: "",
  defaultOgImagePath: "",
  robotsTxt: "User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /v1\n",
  sitemapEnabled: true,
  indexPublicProfiles: true,
  indexPublicBlogs: true,
  indexPublicForums: false,
};

interface OverrideForm {
  pathPattern: string;
  title: string;
  description: string;
  canonicalPath: string;
  ogTitle: string;
  ogDescription: string;
  robotsDirective: SeoRobotsDirective;
}

const EMPTY_OVERRIDE: OverrideForm = {
  pathPattern: "",
  title: "",
  description: "",
  canonicalPath: "",
  ogTitle: "",
  ogDescription: "",
  robotsDirective: "noindex,nofollow",
};

const nz = (s: string) => (s.trim() === "" ? null : s.trim());

function SeoWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, setFeedback, run, busy } = useAdminAction();
  const [view, setView] = useState<View>("Site Settings");

  const [settings, setSettings] = useState<SeoSettingsRow[]>([]);
  const [overrides, setOverrides] = useState<SeoOverrideRow[]>([]);
  const [preview, setPreview] = useState<SeoSitemapPreview | null>(null);
  const [previewLimit, setPreviewLimit] = useState("100");

  const [sForm, setSForm] = useState<SettingsForm>(EMPTY_SETTINGS);
  const [editingSettingsId, setEditingSettingsId] = useState<string | null>(null);
  const [activateReasons, setActivateReasons] = useState<Record<string, string>>({});

  const [oForm, setOForm] = useState<OverrideForm>(EMPTY_OVERRIDE);
  const [editingOverrideId, setEditingOverrideId] = useState<string | null>(null);

  const canManage = hasPermission(rbac, "seo.manage");

  const loadSettings = useCallback(async () => {
    try {
      setSettings((await fetchSeoSettings()).items);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load SEO settings.",
      });
    }
  }, [setFeedback]);

  const loadOverrides = useCallback(async () => {
    try {
      setOverrides((await fetchSeoOverrides()).items);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load overrides.",
      });
    }
  }, [setFeedback]);

  const loadPreview = useCallback(
    async (limit: string) => {
      try {
        setPreview(await fetchSeoSitemapPreview(Math.max(1, Math.min(500, Number(limit) || 100))));
      } catch (err) {
        setPreview(null);
        setFeedback({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to load sitemap preview.",
        });
      }
    },
    [setFeedback],
  );

  useEffect(() => {
    if (!canManage) return;
    if (view === "Site Settings") void loadSettings();
    else if (view === "Page Overrides") void loadOverrides();
    else void loadPreview("100");
  }, [canManage, view, loadSettings, loadOverrides, loadPreview]);

  function editSettings(row: SeoSettingsRow) {
    setEditingSettingsId(row.id);
    setSForm({
      versionTag: row.versionTag,
      defaultTitleTemplate: row.defaultTitleTemplate,
      defaultDescription: row.defaultDescription,
      defaultOgImagePath: row.defaultOgImagePath ?? "",
      robotsTxt: row.robotsTxt,
      sitemapEnabled: row.sitemapEnabled,
      indexPublicProfiles: row.indexPublicProfiles,
      indexPublicBlogs: row.indexPublicBlogs,
      indexPublicForums: row.indexPublicForums,
    });
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      defaultTitleTemplate: sForm.defaultTitleTemplate.trim(),
      defaultDescription: sForm.defaultDescription.trim(),
      defaultOgImagePath: nz(sForm.defaultOgImagePath),
      robotsTxt: sForm.robotsTxt,
      sitemapEnabled: sForm.sitemapEnabled,
      indexPublicProfiles: sForm.indexPublicProfiles,
      indexPublicBlogs: sForm.indexPublicBlogs,
      indexPublicForums: sForm.indexPublicForums,
      // Locked server-side too; only `true` is ever accepted.
      forceNoindexMinors: true as const,
      forceNoindexPrivate: true as const,
    };
    const res = await run(
      (csrf) =>
        editingSettingsId
          ? updateSeoSettingsDraft(editingSettingsId, body, csrf)
          : createSeoSettingsDraft({ ...body, versionTag: sForm.versionTag.trim() }, csrf),
      editingSettingsId ? "Draft updated." : "Draft created. It is NOT live until activated.",
    );
    if (res) {
      setEditingSettingsId(null);
      setSForm(EMPTY_SETTINGS);
      await loadSettings();
    }
  }

  async function handleActivate(row: SeoSettingsRow) {
    const reason = (activateReasons[row.id] ?? "").trim();
    if (reason.length < 5) {
      setFeedback({ kind: "error", text: "Provide an activation reason (5+ characters)." });
      return;
    }
    if (!rbac?.stepUpFresh) {
      openStepUpDialog();
      setFeedback({
        kind: "error",
        text: "Fresh step-up MFA is required to activate SEO settings.",
      });
      return;
    }
    if (
      !window.confirm(
        `Activate SEO settings version "${row.versionTag}"? The current active version will be retired.`,
      )
    ) {
      return;
    }
    const res = await run(
      (csrf) => activateSeoSettings(row.id, reason, csrf),
      (r) => `Activated ${r.activated.versionTag}.`,
    );
    if (res) await loadSettings();
  }

  function editOverride(o: SeoOverrideRow) {
    setEditingOverrideId(o.id);
    setOForm({
      pathPattern: o.pathPattern,
      title: o.title ?? "",
      description: o.description ?? "",
      canonicalPath: o.canonicalPath ?? "",
      ogTitle: o.ogTitle ?? "",
      ogDescription: o.ogDescription ?? "",
      robotsDirective: o.robotsDirective,
    });
  }

  async function handleSaveOverride(e: React.FormEvent) {
    e.preventDefault();
    const robotsDirective = oForm.robotsDirective;
    const fields = {
      title: nz(oForm.title),
      description: nz(oForm.description),
      canonicalPath: nz(oForm.canonicalPath),
      ogTitle: nz(oForm.ogTitle),
      ogDescription: nz(oForm.ogDescription),
      robotsDirective,
      indexingAllowed: robotsDirective.startsWith("index"),
    };
    const res = await run(
      (csrf) =>
        editingOverrideId
          ? updateSeoOverride(editingOverrideId, fields, csrf)
          : createSeoOverride({ ...fields, pathPattern: oForm.pathPattern.trim() }, csrf),
      editingOverrideId ? "Override updated." : "Override created.",
    );
    if (res) {
      setEditingOverrideId(null);
      setOForm(EMPTY_OVERRIDE);
      await loadOverrides();
    }
  }

  async function handleDeleteOverride(o: SeoOverrideRow) {
    if (!window.confirm(`Delete SEO override for ${o.pathPattern}?`)) return;
    const res = await run((csrf) => deleteSeoOverride(o.id, csrf), "Override deleted.");
    if (res) await loadOverrides();
  }

  if (rbac && !canManage) {
    return (
      <AccessDeniedPanel
        testId="seo-rbac-denied"
        title="SEO Management Access Denied"
        required="seo.manage"
        rbac={rbac}
      />
    );
  }

  const pathIsPrivate = isPrivatePath(oForm.pathPattern);

  return (
    <div
      data-testid="seo-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">SEO Management</h2>
          <StepUpNotice fresh={Boolean(rbac?.stepUpFresh)} onVerify={openStepUpDialog} />
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner admin-banner-error" data-testid="seo-noindex-notice">
            <strong>Minors and private content are ALWAYS noindex.</strong> Accounts under 18,
            unverified or age-locked accounts, non-public visibility, and members who have not opted
            in to search indexing are excluded — regardless of any setting, override or robots.txt
            line you save here. Admin, API, auth, account, messaging and studio paths can never be
            made indexable, and member profile indexing is governed only by each member&apos;s own
            privacy and age state.
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                data-testid={`seo-view-${v.toLowerCase().replace(/\s+/g, "-")}`}
                className={`admin-btn${view === v ? "" : " admin-btn-secondary"}`}
                onClick={() => setView(v)}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      {view === "Site Settings" && (
        <>
          <div className="admin-panel">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">Versions (draft → activate)</h3>
            </div>
            <div className="admin-panel-body">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Version</th>
                      <th>Status</th>
                      <th>Sitemap</th>
                      <th>Profiles / Blogs / Forums</th>
                      <th>Activated</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {settings.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          No versions yet. Conservative defaults apply until one is activated.
                        </td>
                      </tr>
                    ) : (
                      settings.map((s) => (
                        <tr key={s.id}>
                          <td className="admin-mono">{s.versionTag}</td>
                          <td>
                            <span className={statusBadgeClass(s.status)}>{s.status}</span>
                          </td>
                          <td>{s.sitemapEnabled ? "enabled" : "disabled"}</td>
                          <td>
                            {String(s.indexPublicProfiles)} / {String(s.indexPublicBlogs)} /{" "}
                            {String(s.indexPublicForums)}
                          </td>
                          <td>{fmtDateTime(s.activatedAt)}</td>
                          <td>
                            {s.status === "draft" ? (
                              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-secondary"
                                  onClick={() => editSettings(s)}
                                >
                                  Edit
                                </button>
                                <input
                                  className="admin-input"
                                  style={{ minWidth: 150 }}
                                  placeholder="Activation reason"
                                  value={activateReasons[s.id] ?? ""}
                                  onChange={(e) =>
                                    setActivateReasons((p) => ({ ...p, [s.id]: e.target.value }))
                                  }
                                />
                                <button
                                  type="button"
                                  className="admin-btn"
                                  disabled={busy}
                                  onClick={() => void handleActivate(s)}
                                >
                                  Activate (Step-Up)
                                </button>
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="admin-panel">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">
                {editingSettingsId ? "Edit Draft" : "Create Draft Settings Version"}
              </h3>
              {editingSettingsId && (
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => {
                    setEditingSettingsId(null);
                    setSForm(EMPTY_SETTINGS);
                  }}
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="admin-panel-body">
              <form
                onSubmit={(e) => void handleSaveSettings(e)}
                style={{ display: "grid", gap: 8, maxWidth: 760 }}
              >
                <div className="admin-field">
                  <label htmlFor="seo-ver">Version tag (3–64 chars: a-z 0-9 . _ -)</label>
                  <input
                    id="seo-ver"
                    className="admin-input admin-mono"
                    value={sForm.versionTag}
                    onChange={(e) => setSForm({ ...sForm, versionTag: e.target.value })}
                    disabled={Boolean(editingSettingsId)}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="seo-title">Default title template</label>
                  <input
                    id="seo-title"
                    className="admin-input"
                    value={sForm.defaultTitleTemplate}
                    onChange={(e) => setSForm({ ...sForm, defaultTitleTemplate: e.target.value })}
                    minLength={3}
                    maxLength={200}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="seo-desc">Default description (10–320 chars)</label>
                  <textarea
                    id="seo-desc"
                    className="admin-textarea"
                    rows={2}
                    value={sForm.defaultDescription}
                    onChange={(e) => setSForm({ ...sForm, defaultDescription: e.target.value })}
                    minLength={10}
                    maxLength={320}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="seo-og">Default OG image path (site-relative, optional)</label>
                  <input
                    id="seo-og"
                    className="admin-input admin-mono"
                    value={sForm.defaultOgImagePath}
                    onChange={(e) => setSForm({ ...sForm, defaultOgImagePath: e.target.value })}
                    placeholder="/images/og-default.png"
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="seo-robots">
                    robots.txt (private Disallow lines are enforced automatically)
                  </label>
                  <textarea
                    id="seo-robots"
                    className="admin-textarea admin-mono"
                    rows={5}
                    value={sForm.robotsTxt}
                    onChange={(e) => setSForm({ ...sForm, robotsTxt: e.target.value })}
                    maxLength={4000}
                  />
                </div>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12.5 }}>
                  <label>
                    <input
                      type="checkbox"
                      checked={sForm.sitemapEnabled}
                      onChange={(e) => setSForm({ ...sForm, sitemapEnabled: e.target.checked })}
                    />{" "}
                    Sitemap enabled
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={sForm.indexPublicProfiles}
                      onChange={(e) =>
                        setSForm({ ...sForm, indexPublicProfiles: e.target.checked })
                      }
                    />{" "}
                    Index opted-in public profiles
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={sForm.indexPublicBlogs}
                      onChange={(e) => setSForm({ ...sForm, indexPublicBlogs: e.target.checked })}
                    />{" "}
                    Index public blogs
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={sForm.indexPublicForums}
                      onChange={(e) => setSForm({ ...sForm, indexPublicForums: e.target.checked })}
                    />{" "}
                    Index public forums
                  </label>
                </div>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12.5 }}>
                  <label title="Locked by platform policy">
                    <input
                      type="checkbox"
                      checked
                      disabled
                      readOnly
                      data-testid="seo-force-noindex-minors"
                    />{" "}
                    Force noindex: minors (locked ON)
                  </label>
                  <label title="Locked by platform policy">
                    <input
                      type="checkbox"
                      checked
                      disabled
                      readOnly
                      data-testid="seo-force-noindex-private"
                    />{" "}
                    Force noindex: private content (locked ON)
                  </label>
                </div>
                <div>
                  <button type="submit" className="admin-btn" disabled={busy}>
                    {editingSettingsId ? "Save Draft" : "Create Draft"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      )}

      {view === "Page Overrides" && (
        <>
          <div className="admin-panel">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">Page Overrides</h3>
            </div>
            <div className="admin-panel-body">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Path pattern</th>
                      <th>Title</th>
                      <th>Canonical</th>
                      <th>Robots</th>
                      <th>Updated</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overrides.length === 0 ? (
                      <tr>
                        <td colSpan={6}>No overrides defined.</td>
                      </tr>
                    ) : (
                      overrides.map((o) => (
                        <tr key={o.id}>
                          <td className="admin-mono">{o.pathPattern}</td>
                          <td>{o.title ?? "—"}</td>
                          <td className="admin-mono">{o.canonicalPath ?? "—"}</td>
                          <td>
                            <span
                              className={
                                o.indexingAllowed
                                  ? "admin-badge admin-badge-warn"
                                  : "admin-badge admin-badge-ok"
                              }
                            >
                              {o.robotsDirective}
                            </span>
                          </td>
                          <td>{fmtDateTime(o.updatedAt)}</td>
                          <td>
                            <button
                              type="button"
                              className="admin-btn admin-btn-secondary"
                              onClick={() => editOverride(o)}
                            >
                              Edit
                            </button>{" "}
                            <button
                              type="button"
                              className="admin-btn admin-btn-danger"
                              disabled={busy}
                              onClick={() => void handleDeleteOverride(o)}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="admin-panel">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">
                {editingOverrideId ? "Edit Override" : "Create Override"}
              </h3>
              {editingOverrideId && (
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => {
                    setEditingOverrideId(null);
                    setOForm(EMPTY_OVERRIDE);
                  }}
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="admin-panel-body">
              {pathIsPrivate && (
                <div className="admin-banner admin-banner-error">
                  This path is private or member-governed. It can only be set to a{" "}
                  <code>noindex</code> directive; the server rejects any attempt to make it
                  indexable.
                </div>
              )}
              <form
                onSubmit={(e) => void handleSaveOverride(e)}
                style={{ display: "grid", gap: 8, maxWidth: 760 }}
              >
                <div className="admin-field">
                  <label htmlFor="ov-path">Path pattern (site-relative, e.g. /about)</label>
                  <input
                    id="ov-path"
                    className="admin-input admin-mono"
                    value={oForm.pathPattern}
                    onChange={(e) => setOForm({ ...oForm, pathPattern: e.target.value })}
                    disabled={Boolean(editingOverrideId)}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="ov-title">Title (≤120)</label>
                  <input
                    id="ov-title"
                    className="admin-input"
                    value={oForm.title}
                    onChange={(e) => setOForm({ ...oForm, title: e.target.value })}
                    maxLength={120}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="ov-desc">Description (≤320)</label>
                  <input
                    id="ov-desc"
                    className="admin-input"
                    value={oForm.description}
                    onChange={(e) => setOForm({ ...oForm, description: e.target.value })}
                    maxLength={320}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="ov-canon">Canonical path (public paths only)</label>
                  <input
                    id="ov-canon"
                    className="admin-input admin-mono"
                    value={oForm.canonicalPath}
                    onChange={(e) => setOForm({ ...oForm, canonicalPath: e.target.value })}
                    maxLength={200}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="ov-ogt">OG title (≤120)</label>
                  <input
                    id="ov-ogt"
                    className="admin-input"
                    value={oForm.ogTitle}
                    onChange={(e) => setOForm({ ...oForm, ogTitle: e.target.value })}
                    maxLength={120}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="ov-ogd">OG description (≤320)</label>
                  <input
                    id="ov-ogd"
                    className="admin-input"
                    value={oForm.ogDescription}
                    onChange={(e) => setOForm({ ...oForm, ogDescription: e.target.value })}
                    maxLength={320}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="ov-robots">Robots directive</label>
                  <select
                    id="ov-robots"
                    className="admin-select"
                    value={oForm.robotsDirective}
                    onChange={(e) =>
                      setOForm({ ...oForm, robotsDirective: e.target.value as SeoRobotsDirective })
                    }
                  >
                    {SEO_ROBOTS_OPTIONS.map((r) => (
                      <option key={r} value={r} disabled={pathIsPrivate && r.startsWith("index")}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <button type="submit" className="admin-btn" disabled={busy}>
                    {editingOverrideId ? "Save Override" : "Create Override"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      )}

      {view === "Sitemap Preview" && (
        <div className="admin-panel" data-testid="seo-sitemap-preview">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Sitemap Candidate Preview (read-only — nothing is published)
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadPreview(previewLimit);
              }}
              style={{ display: "flex", gap: 6, alignItems: "center" }}
            >
              <label htmlFor="sm-limit" style={{ fontSize: 12 }}>
                Per-kind limit
              </label>
              <input
                id="sm-limit"
                className="admin-input"
                style={{ width: 80 }}
                type="number"
                min={1}
                max={500}
                value={previewLimit}
                onChange={(e) => setPreviewLimit(e.target.value)}
              />
              <button type="submit" className="admin-btn admin-btn-secondary">
                Refresh
              </button>
            </form>
          </div>
          <div className="admin-panel-body">
            {!preview ? (
              <p style={{ margin: 0 }}>No preview loaded.</p>
            ) : (
              <>
                <div className="admin-banner">
                  Settings source: <strong>{preview.settingsSource}</strong>
                  {preview.settingsVersionTag && <> ({preview.settingsVersionTag})</>} · sitemap{" "}
                  {preview.sitemapEnabled ? "enabled" : "disabled"} · generated{" "}
                  {fmtDateTime(preview.generatedAt)}
                </div>
                <h4 style={{ fontSize: 12.5, margin: "8px 0 4px" }}>Always excluded</h4>
                <ul style={{ fontSize: 12.5, margin: "0 0 8px 18px", padding: 0 }}>
                  <li>
                    Minors, unverified-age and age-locked accounts (minorsExcluded:{" "}
                    {String(preview.enforcement.minorsExcluded)})
                  </li>
                  <li>
                    Non-public visibility — private / members-only / friends-only
                    (nonPublicExcluded: {String(preview.enforcement.nonPublicExcluded)})
                  </li>
                  <li>
                    Members who have not opted in to search indexing (memberOptOutExcluded:{" "}
                    {String(preview.enforcement.memberOptOutExcluded)})
                  </li>
                  <li>
                    Paths with a noindex override, and private prefixes:{" "}
                    <span className="admin-mono">{PRIVATE_PREFIXES.join(" ")}</span>
                  </li>
                </ul>
                <p style={{ fontSize: 11.5, color: "#4e607b" }}>{preview.enforcement.note}</p>
                {(["profiles", "blogs"] as const).map((kind) => (
                  <div key={kind} style={{ marginBottom: 10 }}>
                    <h4 style={{ fontSize: 12.5, margin: "8px 0 4px" }}>
                      {kind === "profiles" ? "Profile" : "Blog"} candidates (
                      {preview.candidates[kind].length}
                      {preview.truncated[kind] ? `, truncated at ${preview.limitPerKind}` : ""})
                    </h4>
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>Path</th>
                            <th>Last modified</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.candidates[kind].length === 0 ? (
                            <tr>
                              <td colSpan={2}>
                                No eligible {kind} (sitemap disabled, toggle off, or none opted-in).
                              </td>
                            </tr>
                          ) : (
                            preview.candidates[kind].map((c) => (
                              <tr key={c.path}>
                                <td className="admin-mono">{c.path}</td>
                                <td>{fmtDateTime(c.lastModified)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminSeoPage() {
  return (
    <AdminShell title="SEO Management">
      <SeoWorkspace />
    </AdminShell>
  );
}
