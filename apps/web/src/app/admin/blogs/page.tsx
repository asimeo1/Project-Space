"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { socialApi } from "../../../lib/social-api";

type BlogsAdminView =
  | "overview"
  | "review_queue"
  | "spam_queue"
  | "all_blogs"
  | "quality_inspector"
  | "quality_config"
  | "ranking_config"
  | "fraud_signals"
  | "featured_blogs"
  | "categories"
  | "reading_analytics"
  | "scheduled_official"
  | "audit_trail";

const BLOGS_ADMIN_VIEWS: Array<{ id: BlogsAdminView; label: string }> = [
  { id: "overview", label: "1. Overview" },
  { id: "review_queue", label: "2. Review Queue (Reports)" },
  { id: "spam_queue", label: "3. Spam / Low-Quality" },
  { id: "all_blogs", label: "4. All Blogs" },
  { id: "quality_inspector", label: "5. Quality Inspector" },
  { id: "quality_config", label: "6. Quality AI Config" },
  { id: "ranking_config", label: "7. Ranking Config" },
  { id: "fraud_signals", label: "8. Fraud Signals" },
  { id: "featured_blogs", label: "9. Featured Blogs" },
  { id: "categories", label: "10. Categories (41)" },
  { id: "reading_analytics", label: "11. Reading Aggregates" },
  { id: "scheduled_official", label: "12. Scheduled & Official" },
  { id: "audit_trail", label: "13. Audit Trail" },
];

function AdminBlogsPortalInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [view, setView] = useState<BlogsAdminView>("overview");
  const [scheduledSubTab, setScheduledSubTab] = useState<"scheduled" | "official">("scheduled");

  const [overview, setOverview] = useState<Record<string, unknown>>({});
  const [blogs, setBlogs] = useState<Array<Record<string, unknown>>>([]);
  const [featured, setFeatured] = useState<Array<Record<string, unknown>>>([]);
  const [assessments, setAssessments] = useState<Array<Record<string, unknown>>>([]);
  const [qualityConfigs, setQualityConfigs] = useState<Array<Record<string, unknown>>>([]);
  const [rankingConfigs, setRankingConfigs] = useState<Array<Record<string, unknown>>>([]);
  const [fraudSignals, setFraudSignals] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<Record<string, unknown>>>([]);
  const [readingAggregates, setReadingAggregates] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);

  // Editable Quality AI Config weights (sum = 100)
  const [qForm, setQForm] = useState({
    weightSubstance: 25,
    weightCoherence: 15,
    weightOriginality: 15,
    weightCategoryRelevance: 10,
    weightTitleConsistency: 10,
    weightReaderValue: 15,
    weightSpamFree: 10,
    discoverableMinScore: 65,
    limitedMinScore: 45,
    reviewConfidenceMin: 0.72,
    burstLimitPerHour: 4,
  });

  // Editable Ranking Config weights (sum = 100)
  const [rForm, setRForm] = useState({
    weightQuality: 35,
    weightEngagement: 25,
    weightReading: 15,
    weightRecency: 10,
    weightAuthorReliability: 10,
    weightNewAuthorDiscovery: 5,
  });

  // Category edit state
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catDesc, setCatDesc] = useState("");
  const [catProfile, setCatProfile] = useState("discussion");
  const [catActive, setCatActive] = useState(true);

  const [reason, setReason] = useState("Editorial & quality governance action verified by staff.");
  const [featuredBlogId, setFeaturedBlogId] = useState("");
  const [badgeLabel, setBadgeLabel] = useState("Editor's Pick");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadView = useCallback(
    async (targetView: BlogsAdminView, subTab: "scheduled" | "official" = scheduledSubTab) => {
      setLoading(true);
      setError(null);
      if (targetView === "overview") {
        const res = await socialApi.adminBlogsOverview();
        if (res.ok) setOverview(res.data);
        else setError(res.error.message);
      } else if (
        targetView === "review_queue" ||
        targetView === "spam_queue" ||
        targetView === "all_blogs" ||
        targetView === "scheduled_official"
      ) {
        const filter =
          targetView === "review_queue"
            ? "review_queue"
            : targetView === "spam_queue"
              ? "spam_queue"
              : targetView === "scheduled_official"
                ? subTab
                : "all";
        const res = await socialApi.adminListBlogs(filter);
        if (res.ok) setBlogs(res.data.items ?? []);
        else setError(res.error.message);
      } else if (targetView === "featured_blogs") {
        const res = await socialApi.adminListFeaturedBlogs();
        if (res.ok) setFeatured(res.data.featured ?? []);
        else setError(res.error.message);
      } else if (targetView === "quality_inspector") {
        const res = await socialApi.adminListQualityAssessments();
        if (res.ok) setAssessments(res.data.assessments ?? []);
        else setError(res.error.message);
      } else if (targetView === "quality_config") {
        const res = await socialApi.adminListQualityConfigs();
        if (res.ok) setQualityConfigs(res.data.configs ?? []);
        else setError(res.error.message);
      } else if (targetView === "ranking_config") {
        const res = await socialApi.adminListRankingConfigs();
        if (res.ok) setRankingConfigs(res.data.configs ?? []);
        else setError(res.error.message);
      } else if (targetView === "fraud_signals") {
        const res = await socialApi.adminListFraudSignals();
        if (res.ok) setFraudSignals(res.data.signals ?? []);
        else setError(res.error.message);
      } else if (targetView === "categories") {
        const res = await socialApi.adminListCategories();
        if (res.ok) setCategories(res.data.categories ?? []);
        else setError(res.error.message);
      } else if (targetView === "reading_analytics" || targetView === "audit_trail") {
        const res = await socialApi.adminBlogsAnalytics();
        if (res.ok) {
          setReadingAggregates(res.data.readingAggregates ?? []);
          setAuditLogs(res.data.auditTrail ?? []);
        } else {
          setError(res.error.message);
        }
      }
      setLoading(false);
    },
    [scheduledSubTab],
  );

  useEffect(() => {
    void loadView(view, scheduledSubTab);
  }, [view, scheduledSubTab, loadView]);

  function handleStepUpError(code: string, message: string) {
    setError(message);
    if (code === "STEP_UP_MFA_REQUIRED" || code === "MFA_STEP_UP_REQUIRED") {
      openStepUpDialog();
    }
  }

  async function runOverride(
    blogId: string,
    decision:
      "approve_discoverable" | "limit_promotion" | "reject_spam" | "quarantine_safety" | "remove",
  ) {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminOverrideBlog(blogId, decision, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Blog ${blogId.slice(0, 8)} decision "${decision}" applied.`);
      await loadView(view);
    } else {
      handleStepUpError(res.error.code, res.error.message);
    }
  }

  async function saveQualityConfig() {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminCreateQualityConfig(
      { ...qForm, notes: reason },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Published new Blog Quality config version (Step-Up MFA verified).");
      await loadView("quality_config");
    } else {
      handleStepUpError(res.error.code, res.error.message);
    }
  }

  async function rollbackQualityConfig(version: number) {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminActivateQualityConfig(version, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Activated Quality config version v${version}.`);
      await loadView("quality_config");
    } else {
      handleStepUpError(res.error.code, res.error.message);
    }
  }

  async function saveRankingConfig() {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminCreateRankingConfig(
      { ...rForm, notes: reason },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Published new Blog Ranking config version (Step-Up MFA verified).");
      await loadView("ranking_config");
    } else {
      handleStepUpError(res.error.code, res.error.message);
    }
  }

  async function rollbackRankingConfig(version: number) {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminActivateRankingConfig(version, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Activated Ranking config version v${version}.`);
      await loadView("ranking_config");
    } else {
      handleStepUpError(res.error.code, res.error.message);
    }
  }

  async function resolveFraud(signalId: string, status: "confirmed_fraud" | "dismissed") {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminResolveFraudSignal(signalId, status, reason, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Fraud signal ${signalId.slice(0, 8)} resolved (${status}).`);
      await loadView("fraud_signals");
    } else {
      handleStepUpError(res.error.code, res.error.message);
    }
  }

  async function featureBlog() {
    if (!rbac?.csrfToken || !featuredBlogId.trim()) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminFeatureBlog(
      { blogId: featuredBlogId.trim(), badgeLabel, priority: 10 },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Editorial featured entry saved.");
      setFeaturedBlogId("");
      await loadView("featured_blogs");
    } else {
      setError(res.error.message);
    }
  }

  async function unfeatureBlog(blogId: string) {
    if (!rbac?.csrfToken) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminUnfeatureBlog(blogId, rbac.csrfToken);
    if (res.ok) {
      setNotice(`Removed editorial feature for ${blogId.slice(0, 8)}.`);
      await loadView("featured_blogs");
    } else {
      setError(res.error.message);
    }
  }

  async function saveCategoryEdit() {
    if (!rbac?.csrfToken || !editingCatId) return;
    setNotice(null);
    setError(null);
    const res = await socialApi.adminUpdateCategory(
      editingCatId,
      { description: catDesc, qualityProfileKey: catProfile, isActive: catActive },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Blog category metadata updated.");
      setEditingCatId(null);
      await loadView("categories");
    } else {
      setError(res.error.message);
    }
  }

  const qualityWeightSum =
    qForm.weightSubstance +
    qForm.weightCoherence +
    qForm.weightOriginality +
    qForm.weightCategoryRelevance +
    qForm.weightTitleConsistency +
    qForm.weightReaderValue +
    qForm.weightSpamFree;

  const rankingWeightSum =
    rForm.weightQuality +
    rForm.weightEngagement +
    rForm.weightReading +
    rForm.weightRecency +
    rForm.weightAuthorReliability +
    rForm.weightNewAuthorDiscovery;

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      <div className="admin-panel">
        <div className="admin-panel-header">
          Dedicated Blogs Governance Portal (13 Views — Step-Up MFA Protected)
        </div>
        <div className="admin-panel-body">
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "10px" }}>
            {BLOGS_ADMIN_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                className="admin-btn"
                data-testid={`blogs-admin-tab-${v.id}`}
                style={{
                  fontWeight: view === v.id ? 700 : 400,
                  background: view === v.id ? "#1e3a8a" : undefined,
                  color: view === v.id ? "#ffffff" : undefined,
                }}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ fontSize: "12px", fontWeight: 700 }}>Audit Reason:</label>
            <input
              type="text"
              className="admin-input"
              style={{ flex: 1, minWidth: "240px" }}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <button type="button" className="admin-btn" onClick={openStepUpDialog}>
              Step-Up MFA
            </button>
          </div>
        </div>
      </div>

      {notice && <div className="admin-alert admin-alert-success">{notice}</div>}
      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <div className="admin-panel">
        <div className="admin-panel-header">
          {BLOGS_ADMIN_VIEWS.find((v) => v.id === view)?.label}
        </div>
        <div className="admin-panel-body" style={{ overflowX: "auto" }}>
          {view === "scheduled_official" && (
            <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
              <button
                type="button"
                className="admin-btn"
                style={{ fontWeight: scheduledSubTab === "scheduled" ? 700 : 400 }}
                onClick={() => setScheduledSubTab("scheduled")}
              >
                Scheduled Queue
              </button>
              <button
                type="button"
                className="admin-btn"
                style={{ fontWeight: scheduledSubTab === "official" ? 700 : 400 }}
                onClick={() => setScheduledSubTab("official")}
              >
                Official Announcements (#41)
              </button>
            </div>
          )}

          {loading ? (
            <p>Loading view data...</p>
          ) : view === "overview" ? (
            <pre
              style={{
                fontSize: "11.5px",
                background: "#f8fafc",
                padding: "10px",
                border: "1px solid #cbd5e1",
                margin: 0,
              }}
            >
              {JSON.stringify(overview, null, 2)}
            </pre>
          ) : view === "review_queue" ||
            view === "spam_queue" ||
            view === "all_blogs" ||
            view === "scheduled_official" ? (
            <table
              className="admin-table"
              style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
            >
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                  <th style={{ padding: "6px" }}>Title / ID</th>
                  <th style={{ padding: "6px" }}>Status</th>
                  <th style={{ padding: "6px" }}>Quality</th>
                  <th style={{ padding: "6px" }}>Actions (Step-Up MFA)</th>
                </tr>
              </thead>
              <tbody>
                {blogs.map((b) => (
                  <tr key={String(b.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "6px" }}>
                      <strong>{String(b.title)}</strong>
                      {Boolean(b.isOfficial) && (
                        <span style={{ marginLeft: "6px", fontSize: "10px", color: "#1e3a8a" }}>
                          [OFFICIAL]
                        </span>
                      )}
                      <div
                        style={{ fontSize: "10.5px", fontFamily: "monospace", color: "#475569" }}
                      >
                        {String(b.id)} &middot; @{String(b.authorUsername ?? "")}
                      </div>
                    </td>
                    <td style={{ padding: "6px" }}>{String(b.status)}</td>
                    <td style={{ padding: "6px" }}>
                      {String(b.qualityScore ?? "-")} ({String(b.qualityState ?? "-")})
                    </td>
                    <td style={{ padding: "6px", display: "flex", gap: "4px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void runOverride(String(b.id), "approve_discoverable")}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void runOverride(String(b.id), "limit_promotion")}
                      >
                        Limit Promo
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void runOverride(String(b.id), "reject_spam")}
                      >
                        Reject Spam
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void runOverride(String(b.id), "quarantine_safety")}
                      >
                        Quarantine
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void runOverride(String(b.id), "remove")}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : view === "featured_blogs" ? (
            <div>
              <div style={{ display: "flex", gap: "8px", marginBottom: "12px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="admin-input"
                  placeholder="Blog UUID to feature"
                  value={featuredBlogId}
                  onChange={(e) => setFeaturedBlogId(e.target.value)}
                />
                <input
                  type="text"
                  className="admin-input"
                  placeholder="Badge label"
                  value={badgeLabel}
                  onChange={(e) => setBadgeLabel(e.target.value)}
                />
                <button type="button" className="admin-btn" onClick={() => void featureBlog()}>
                  Feature Blog
                </button>
              </div>
              <table
                className="admin-table"
                style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
              >
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                    <th style={{ padding: "6px" }}>Title</th>
                    <th style={{ padding: "6px" }}>Badge</th>
                    <th style={{ padding: "6px" }}>Featured At</th>
                    <th style={{ padding: "6px" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {featured.map((f) => (
                    <tr key={String(f.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "6px" }}>
                        <strong>{String(f.title)}</strong>
                        <div style={{ fontSize: "10.5px", fontFamily: "monospace" }}>
                          {String(f.blogId)}
                        </div>
                      </td>
                      <td style={{ padding: "6px" }}>{String(f.badgeLabel ?? "")}</td>
                      <td style={{ padding: "6px" }}>{String(f.featuredAt ?? "")}</td>
                      <td style={{ padding: "6px" }}>
                        <button
                          type="button"
                          className="admin-btn"
                          onClick={() => void unfeatureBlog(String(f.blogId))}
                        >
                          Unfeature
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : view === "quality_inspector" ? (
            <pre
              style={{
                fontSize: "11px",
                background: "#f8fafc",
                padding: "8px",
                border: "1px solid #cbd5e1",
              }}
            >
              {JSON.stringify(assessments, null, 2)}
            </pre>
          ) : view === "quality_config" ? (
            <div style={{ display: "grid", gap: "10px" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: "8px",
                  padding: "10px",
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                  fontSize: "11.5px",
                }}
              >
                {(
                  [
                    ["weightSubstance", "Substance"],
                    ["weightCoherence", "Coherence"],
                    ["weightOriginality", "Originality"],
                    ["weightCategoryRelevance", "Category Relevance"],
                    ["weightTitleConsistency", "Title Consistency"],
                    ["weightReaderValue", "Reader Value"],
                    ["weightSpamFree", "Spam-Free"],
                    ["discoverableMinScore", "Discoverable Min"],
                    ["limitedMinScore", "Limited Min"],
                    ["burstLimitPerHour", "Burst / Hour"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} style={{ display: "grid", gap: "2px" }}>
                    <span>{label}</span>
                    <input
                      type="number"
                      className="admin-input"
                      value={qForm[key]}
                      onChange={(e) =>
                        setQForm((prev) => ({ ...prev, [key]: Number(e.target.value) || 0 }))
                      }
                    />
                  </label>
                ))}
                <label style={{ display: "grid", gap: "2px" }}>
                  <span>Review Confidence Min (0–1)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    className="admin-input"
                    value={qForm.reviewConfidenceMin}
                    onChange={(e) =>
                      setQForm((prev) => ({
                        ...prev,
                        reviewConfidenceMin: Number(e.target.value) || 0,
                      }))
                    }
                  />
                </label>
              </div>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={qualityWeightSum !== 100}
                  onClick={() => void saveQualityConfig()}
                >
                  Publish Quality Config Version (Step-Up MFA)
                </button>
                <span
                  style={{
                    fontSize: "11.5px",
                    color: qualityWeightSum === 100 ? "#166534" : "#b91c1c",
                  }}
                >
                  7-Dimension Weight Sum: {qualityWeightSum}/100
                </span>
              </div>
              <table
                className="admin-table"
                style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
              >
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                    <th style={{ padding: "6px" }}>Version</th>
                    <th style={{ padding: "6px" }}>Active</th>
                    <th style={{ padding: "6px" }}>Thresholds</th>
                    <th style={{ padding: "6px" }}>Notes</th>
                    <th style={{ padding: "6px" }}>Rollback / Activate</th>
                  </tr>
                </thead>
                <tbody>
                  {qualityConfigs.map((cfg) => (
                    <tr key={String(cfg.version)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "6px" }}>v{String(cfg.version)}</td>
                      <td style={{ padding: "6px" }}>{cfg.isActive ? "ACTIVE" : "Inactive"}</td>
                      <td style={{ padding: "6px" }}>
                        disc &ge; {String(cfg.discoverableMinScore)} / lim &ge;{" "}
                        {String(cfg.limitedMinScore)}
                      </td>
                      <td style={{ padding: "6px" }}>{String(cfg.notes ?? "")}</td>
                      <td style={{ padding: "6px" }}>
                        {!cfg.isActive && (
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={() => void rollbackQualityConfig(Number(cfg.version))}
                          >
                            Activate v{String(cfg.version)}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : view === "ranking_config" ? (
            <div style={{ display: "grid", gap: "10px" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: "8px",
                  padding: "10px",
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                  fontSize: "11.5px",
                }}
              >
                {(
                  [
                    ["weightQuality", "Quality"],
                    ["weightEngagement", "Engagement"],
                    ["weightReading", "Reading"],
                    ["weightRecency", "Recency"],
                    ["weightAuthorReliability", "Author Reliability"],
                    ["weightNewAuthorDiscovery", "New Author Discovery"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} style={{ display: "grid", gap: "2px" }}>
                    <span>{label}</span>
                    <input
                      type="number"
                      className="admin-input"
                      value={rForm[key]}
                      onChange={(e) =>
                        setRForm((prev) => ({ ...prev, [key]: Number(e.target.value) || 0 }))
                      }
                    />
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={rankingWeightSum !== 100}
                  onClick={() => void saveRankingConfig()}
                >
                  Publish Ranking Config Version (Step-Up MFA)
                </button>
                <span
                  style={{
                    fontSize: "11.5px",
                    color: rankingWeightSum === 100 ? "#166534" : "#b91c1c",
                  }}
                >
                  6-Signal Weight Sum: {rankingWeightSum}/100
                </span>
              </div>
              <table
                className="admin-table"
                style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
              >
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                    <th style={{ padding: "6px" }}>Version</th>
                    <th style={{ padding: "6px" }}>Active</th>
                    <th style={{ padding: "6px" }}>Weights</th>
                    <th style={{ padding: "6px" }}>Notes</th>
                    <th style={{ padding: "6px" }}>Rollback / Activate</th>
                  </tr>
                </thead>
                <tbody>
                  {rankingConfigs.map((cfg) => (
                    <tr key={String(cfg.version)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "6px" }}>v{String(cfg.version)}</td>
                      <td style={{ padding: "6px" }}>{cfg.isActive ? "ACTIVE" : "Inactive"}</td>
                      <td style={{ padding: "6px" }}>
                        {String(cfg.weightQuality)}/{String(cfg.weightEngagement)}/
                        {String(cfg.weightReading)}/{String(cfg.weightRecency)}/
                        {String(cfg.weightAuthorReliability)}/{String(cfg.weightNewAuthorDiscovery)}
                      </td>
                      <td style={{ padding: "6px" }}>{String(cfg.notes ?? "")}</td>
                      <td style={{ padding: "6px" }}>
                        {!cfg.isActive && (
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={() => void rollbackRankingConfig(Number(cfg.version))}
                          >
                            Activate v{String(cfg.version)}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : view === "fraud_signals" ? (
            <table
              className="admin-table"
              style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
            >
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                  <th style={{ padding: "6px" }}>Blog ID</th>
                  <th style={{ padding: "6px" }}>Signal</th>
                  <th style={{ padding: "6px" }}>Status</th>
                  <th style={{ padding: "6px" }}>Resolve (Step-Up MFA)</th>
                </tr>
              </thead>
              <tbody>
                {fraudSignals.map((f) => (
                  <tr key={String(f.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "6px", fontFamily: "monospace" }}>
                      {String(f.blogId ?? "").slice(0, 12)}
                    </td>
                    <td style={{ padding: "6px" }}>{String(f.signalType)}</td>
                    <td style={{ padding: "6px" }}>{String(f.status)}</td>
                    <td style={{ padding: "6px", display: "flex", gap: "4px" }}>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void resolveFraud(String(f.id), "confirmed_fraud")}
                      >
                        Confirm Fraud
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => void resolveFraud(String(f.id), "dismissed")}
                      >
                        Dismiss
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : view === "categories" ? (
            <div>
              {editingCatId && (
                <div
                  style={{
                    padding: "10px",
                    marginBottom: "10px",
                    background: "#f8fafc",
                    border: "1px solid #cbd5e1",
                    display: "grid",
                    gap: "8px",
                    fontSize: "12px",
                  }}
                >
                  <strong>Edit Category ({editingCatId.slice(0, 8)})</strong>
                  <input
                    type="text"
                    className="admin-input"
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    placeholder="Category description"
                  />
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <select
                      className="admin-input"
                      value={catProfile}
                      onChange={(e) => setCatProfile(e.target.value)}
                    >
                      <option value="creative_short_form">creative_short_form</option>
                      <option value="personal_journal">personal_journal</option>
                      <option value="technical_guide">technical_guide</option>
                      <option value="discussion">discussion</option>
                      <option value="lifestyle">lifestyle</option>
                      <option value="announcement">announcement</option>
                    </select>
                    <label>
                      <input
                        type="checkbox"
                        checked={catActive}
                        onChange={(e) => setCatActive(e.target.checked)}
                      />{" "}
                      Active
                    </label>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => void saveCategoryEdit()}
                    >
                      Save Category
                    </button>
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => setEditingCatId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <table
                className="admin-table"
                style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}
              >
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                    <th style={{ padding: "6px" }}>#</th>
                    <th style={{ padding: "6px" }}>Group</th>
                    <th style={{ padding: "6px" }}>Name</th>
                    <th style={{ padding: "6px" }}>Slug</th>
                    <th style={{ padding: "6px" }}>Profile</th>
                    <th style={{ padding: "6px" }}>Staff-Only</th>
                    <th style={{ padding: "6px" }}>Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={String(c.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "6px" }}>{String(c.sortOrder)}</td>
                      <td style={{ padding: "6px" }}>{String(c.groupLabel ?? "")}</td>
                      <td style={{ padding: "6px", fontWeight: 700 }}>{String(c.name)}</td>
                      <td style={{ padding: "6px", fontFamily: "monospace" }}>{String(c.slug)}</td>
                      <td style={{ padding: "6px" }}>{String(c.qualityProfileKey ?? "")}</td>
                      <td style={{ padding: "6px" }}>{c.isStaffOnly ? "YES" : "No"}</td>
                      <td style={{ padding: "6px" }}>
                        <button
                          type="button"
                          className="admin-btn"
                          onClick={() => {
                            setEditingCatId(String(c.id));
                            setCatDesc(String(c.description ?? ""));
                            setCatProfile(String(c.qualityProfileKey ?? "discussion"));
                            setCatActive(Boolean(c.isActive));
                          }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : view === "reading_analytics" ? (
            <pre
              style={{
                fontSize: "11px",
                background: "#f8fafc",
                padding: "8px",
                border: "1px solid #cbd5e1",
              }}
            >
              {JSON.stringify(readingAggregates, null, 2)}
            </pre>
          ) : (
            <pre
              style={{
                fontSize: "11px",
                background: "#f8fafc",
                padding: "8px",
                border: "1px solid #cbd5e1",
              }}
            >
              {JSON.stringify(auditLogs, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminBlogsPage() {
  return (
    <AdminShell title="Blogs Governance & Quality Portal">
      <AdminBlogsPortalInner />
    </AdminShell>
  );
}
