"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  applyCommunityLayout,
  createCommunityLayoutPreview,
  fetchCommunityLayoutDetail,
  fetchCommunityLayoutSource,
  reportCommunityLayout,
  toggleCommunityLayoutFavorite,
  type CommunityLayoutDetail,
} from "../../../lib/layouts-api";

export default function CommunityLayoutDetailPage() {
  const params = useParams();
  const router = useRouter();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [detail, setDetail] = useState<CommunityLayoutDetail | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [activeTab, setActiveTab] = useState<"preview" | "source">("preview");
  const [sourceData, setSourceData] = useState<{
    htmlSource: string;
    cssSource: string;
    securityPolicyVersion: string;
    sourceSha256: string;
    assetRefs: string[];
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState("other_policy");
  const [reportDetails, setReportDetails] = useState("");

  const loadAll = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    const [sessRes, detRes, prevRes] = await Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      fetchCommunityLayoutDetail(slug),
      createCommunityLayoutPreview(slug),
    ]);
    if (sessRes.ok) setSession(sessRes.data);
    if (detRes.ok) {
      setDetail(detRes.data);
    } else {
      setError(detRes.error.message);
    }
    if (prevRes.ok) {
      setPreviewUrl(prevRes.data.sandboxRenderUrl);
    }
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleOpenSource = async () => {
    setActiveTab("source");
    if (!sourceData && slug) {
      const res = await fetchCommunityLayoutSource(slug);
      if (res.ok) setSourceData(res.data);
    }
  };

  const handleApply = async (publishNow: boolean) => {
    if (!session?.authenticated || !session.csrfToken || !detail) {
      router.push("/login");
      return;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    const res = await applyCommunityLayout(session.csrfToken, detail.slug, publishNow);
    if (res.ok) {
      setNotice(
        publishNow && res.data.publishResult?.published
          ? "Layout applied & published to your live profile! Your previous draft was automatically backed up."
          : "Layout applied to your Profile Studio draft (your personal bio & sections were preserved, and a backup snapshot was created).",
      );
      setDetail((prev) =>
        prev ? { ...prev, qualifiedApplyCount: prev.qualifiedApplyCount + 1 } : prev,
      );
    } else {
      setError(res.error.message);
    }
    setBusy(false);
  };

  const handleToggleFavorite = async () => {
    if (!session?.authenticated || !session.csrfToken || !detail) {
      router.push("/login");
      return;
    }
    const res = await toggleCommunityLayoutFavorite(
      session.csrfToken,
      detail.slug,
      !detail.isFavorited,
    );
    if (res.ok) {
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              isFavorited: res.data.isFavorited,
              favoritesCount: res.data.favoritesCount,
            }
          : prev,
      );
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.authenticated || !session.csrfToken || !detail) return;
    setBusy(true);
    const res = await reportCommunityLayout(session.csrfToken, detail.slug, {
      reasonCategory: reportCategory,
      details: reportDetails,
    });
    if (res.ok) {
      setNotice(`Report submitted to Trust & Safety (Ref: ${res.data.caseRef}).`);
      setReportOpen(false);
      setReportDetails("");
    } else {
      setError(res.error.message);
    }
    setBusy(false);
  };

  return (
    <PublicShell activeNav="layouts" sessionOverride={session} onSessionChange={setSession}>
      <div style={{ marginBottom: "8px" }}>
        <Link href="/layouts">&larr; Back to Community Layouts Library</Link>
      </div>

      {loading ? (
        <div className="retro-panel">
          <div className="retro-panel-body">
            Loading layout details and isolated sandbox preview...
          </div>
        </div>
      ) : error && !detail ? (
        <div className="retro-alert retro-alert-error">{error}</div>
      ) : detail ? (
        <div className="retro-panel">
          <div
            className="retro-panel-header"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
            }}
          >
            <span>
              {detail.title}{" "}
              {detail.layoutKind === "official" ? "[OFFICIAL LAUNCH THEME]" : "[COMMUNITY]"}
            </span>
            <span style={{ fontSize: "11px" }}>
              Policy {detail.publishedRevision.securityPolicyVersion} &middot; Rev #
              {detail.publishedRevision.revisionNumber}
            </span>
          </div>
          <div className="retro-panel-body">
            {notice && <div className="retro-alert retro-alert-success">{notice}</div>}
            {error && <div className="retro-alert retro-alert-error">{error}</div>}

            <p style={{ marginTop: 0 }}>{detail.description}</p>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                marginBottom: "12px",
                padding: "8px",
                background: "#f2f5fa",
                border: "1px solid #b5c3d6",
                fontSize: "12px",
              }}
            >
              <div>
                Author:{" "}
                {detail.author.username === "official" ? (
                  <strong>{detail.author.displayName}</strong>
                ) : (
                  <Link href={`/u/${encodeURIComponent(detail.author.username)}`}>
                    @{detail.author.username}
                  </Link>
                )}{" "}
                &middot; Category: <strong>{detail.categorySlug}</strong> &middot; Aesthetic:{" "}
                <strong>{detail.aesthetic}</strong> &middot; Applies:{" "}
                <strong>{detail.qualifiedApplyCount}</strong> &middot; Favorites:{" "}
                <strong>{detail.favoritesCount}</strong>
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="retro-btn retro-btn-primary"
                  disabled={busy}
                  onClick={() => void handleApply(false)}
                >
                  One-Click Apply to Draft
                </button>
                <button
                  type="button"
                  className="retro-btn"
                  disabled={busy}
                  onClick={() => void handleApply(true)}
                >
                  Apply &amp; Publish Now
                </button>
                <button
                  type="button"
                  className="retro-btn"
                  onClick={() => void handleToggleFavorite()}
                >
                  {detail.isFavorited ? "★ Favorited" : "☆ Favorite"}
                </button>
                {session?.authenticated && (
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => setReportOpen((v) => !v)}
                  >
                    Report Layout
                  </button>
                )}
              </div>
            </div>

            {notice && (
              <div style={{ marginBottom: "10px" }}>
                <Link
                  href="/profile/studio"
                  className="retro-btn retro-btn-primary"
                  style={{ textDecoration: "none" }}
                >
                  Customize in Profile Studio &rarr;
                </Link>
              </div>
            )}

            {reportOpen && (
              <form
                onSubmit={handleReportSubmit}
                style={{
                  border: "1px solid #c94a4a",
                  background: "#fff5f5",
                  padding: "10px",
                  marginBottom: "12px",
                }}
              >
                <h4 style={{ margin: "0 0 6px" }}>Report Community Layout to Trust &amp; Safety</h4>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "6px" }}>
                  <select
                    className="retro-input"
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value)}
                  >
                    <option value="other_policy">Impersonation / Malicious Styling / Policy</option>
                    <option value="spam_abuse">Spam or Misleading Template</option>
                    <option value="harassment">Harassment or Abusive Text</option>
                    <option value="prohibited_nsfw">Prohibited NSFW Content</option>
                  </select>
                </div>
                <textarea
                  className="retro-input"
                  rows={3}
                  style={{ width: "100%", marginBottom: "6px" }}
                  placeholder="Describe the safety or policy issue (minimum 10 characters)..."
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  required
                  minLength={10}
                />
                <button type="submit" className="retro-btn retro-btn-primary" disabled={busy}>
                  Submit Report
                </button>
              </form>
            )}

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "8px",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className={`retro-btn ${activeTab === "preview" ? "retro-btn-primary" : ""}`}
                  onClick={() => setActiveTab("preview")}
                >
                  Isolated Sandbox Preview
                </button>
                <button
                  type="button"
                  className={`retro-btn ${activeTab === "source" ? "retro-btn-primary" : ""}`}
                  onClick={() => void handleOpenSource()}
                >
                  View Source (Read-Only HTML/CSS)
                </button>
              </div>

              {activeTab === "preview" && (
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className={`retro-btn ${viewport === "desktop" ? "retro-btn-primary" : ""}`}
                    onClick={() => setViewport("desktop")}
                  >
                    Desktop (920px)
                  </button>
                  <button
                    type="button"
                    className={`retro-btn ${viewport === "mobile" ? "retro-btn-primary" : ""}`}
                    onClick={() => setViewport("mobile")}
                  >
                    Mobile (390px)
                  </button>
                </div>
              )}
            </div>

            {activeTab === "preview" ? (
              <div
                style={{
                  border: "1px solid #8b9bb4",
                  background: "#dfe6f0",
                  padding: "10px",
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                {previewUrl ? (
                  <iframe
                    title={`Sandboxed preview of ${detail.title}`}
                    src={previewUrl}
                    sandbox=""
                    referrerPolicy="no-referrer"
                    style={{
                      width: viewport === "mobile" ? "390px" : "100%",
                      maxWidth: viewport === "mobile" ? "390px" : "960px",
                      height: "520px",
                      border: "1px solid #556680",
                      background: "#ffffff",
                    }}
                  />
                ) : (
                  <p>Sandbox preview unavailable.</p>
                )}
              </div>
            ) : (
              <div>
                {sourceData ? (
                  <div style={{ display: "grid", gap: "10px" }}>
                    <div style={{ fontSize: "12px" }}>
                      <strong>Sanitized Policy:</strong> {sourceData.securityPolicyVersion} &middot;{" "}
                      <strong>SHA-256:</strong>{" "}
                      <code>{sourceData.sourceSha256.slice(0, 24)}...</code>
                    </div>
                    <div>
                      <h4 style={{ margin: "0 0 4px" }}>Sanitized HTML (Read-Only)</h4>
                      <pre
                        style={{
                          margin: 0,
                          padding: "10px",
                          background: "#161b26",
                          color: "#dce8ff",
                          overflowX: "auto",
                          fontSize: "12px",
                          maxHeight: "260px",
                        }}
                      >
                        {sourceData.htmlSource}
                      </pre>
                    </div>
                    <div>
                      <h4 style={{ margin: "0 0 4px" }}>Sanitized CSS (Read-Only)</h4>
                      <pre
                        style={{
                          margin: 0,
                          padding: "10px",
                          background: "#161b26",
                          color: "#b7f4d8",
                          overflowX: "auto",
                          fontSize: "12px",
                          maxHeight: "260px",
                        }}
                      >
                        {sourceData.cssSource}
                      </pre>
                    </div>
                  </div>
                ) : (
                  <p>Loading sanitized source...</p>
                )}
              </div>
            )}

            {detail.referencedAssets.length > 0 && (
              <div style={{ marginTop: "12px", fontSize: "12px" }}>
                <strong>Curated Assets Used:</strong>{" "}
                {detail.referencedAssets.map((a) => (
                  <span
                    key={a.slug}
                    style={{
                      display: "inline-block",
                      border: "1px solid #8b9bb4",
                      padding: "2px 6px",
                      marginRight: "6px",
                      background: "#f8fafd",
                    }}
                  >
                    {a.name} ({a.assetType})
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </PublicShell>
  );
}
