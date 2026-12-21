"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { BlogTipTapEditor } from "../../../components/social/BlogTipTapEditor";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  socialApi,
  type BlogCategoryDto,
  type BlogCommentPolicy,
  type SocialVisibility,
} from "../../../lib/social-api";
import { rewriteBrowserMediaHtml } from "../../../lib/browser-media-url";

function BlogNewForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialDraftId = searchParams.get("draftId");

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [groups, setGroups] = useState<
    Array<{ groupKey: string; groupLabel: string; categories: BlogCategoryDto[] }>
  >([]);
  const [draftId, setDraftId] = useState<string | null>(initialDraftId);
  const [recoverableDraft, setRecoverableDraft] = useState<{
    id: string;
    title: string;
    categoryId: string | null;
    rawHtml: string;
    moodText: string | null;
    coverMediaId: string | null;
    visibility: SocialVisibility;
    commentPolicy: BlogCommentPolicy;
    tags: string[];
    updatedAt: string;
  } | null>(null);

  const [title, setTitle] = useState("");
  const [categorySlugOrId, setCategorySlugOrId] = useState("music");
  const [bodyHtml, setBodyHtml] = useState("<p></p>");
  const [moodText, setMoodText] = useState("");
  const [coverMediaId, setCoverMediaId] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [visibility, setVisibility] = useState<SocialVisibility>("public");
  const [commentPolicy, setCommentPolicy] = useState<BlogCommentPolicy>("everyone");
  const [tagsInput, setTagsInput] = useState("");
  const [hashtagsInput, setHashtagsInput] = useState("");
  const [scheduledPublishAt, setScheduledPublishAt] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lastSavedSignatureRef = useRef<string>("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getBlogCategories(),
    ]).then(async ([sessRes, catRes]) => {
      if (!active) return;
      if (sessRes.ok) setSession(sessRes.data);
      if (catRes.ok) setGroups(catRes.data.groups);
      if (sessRes.ok && sessRes.data.authenticated) {
        const dRes = await socialApi.listBlogDrafts();
        if (dRes.ok && active) {
          if (initialDraftId) {
            const found = dRes.data.drafts.find((d) => d.id === initialDraftId);
            if (found) {
              setTitle(found.title);
              if (found.categoryId) setCategorySlugOrId(found.categoryId);
              setBodyHtml(found.rawHtml || "<p></p>");
              setMoodText(found.moodText ?? "");
              setCoverMediaId(found.coverMediaId ?? null);
              setVisibility(found.visibility);
              setCommentPolicy(found.commentPolicy);
              setTagsInput(found.tags.join(", "));
              setNotice("Loaded saved draft.");
            }
          } else if (dRes.data.drafts.length > 0) {
            setRecoverableDraft(dRes.data.drafts[0]!);
          }
        }
      }
    });
    return () => {
      active = false;
    };
  }, [initialDraftId]);

  const parsedTags = tagsInput
    .split(/[,\s]+/)
    .map((t) => t.replace(/^#+/, "").trim())
    .filter(Boolean)
    .slice(0, 8);

  const parsedHashtags = hashtagsInput
    .split(/[,\s]+/)
    .map((t) => t.replace(/^#+/, "").trim())
    .filter(Boolean)
    .slice(0, 8);

  // Debounced 15-second private draft autosave
  useEffect(() => {
    if (!session?.authenticated || !session.csrfToken) return;
    const hasContent =
      title.trim().length > 0 || bodyHtml.replace(/<[^>]+>/g, "").trim().length > 0;
    if (!hasContent) return;
    const sig = JSON.stringify({
      title,
      bodyHtml,
      moodText,
      coverMediaId,
      visibility,
      commentPolicy,
      tags: parsedTags,
    });
    if (sig === lastSavedSignatureRef.current) return;

    const timer = window.setTimeout(async () => {
      const payload = {
        title,
        rawHtml: bodyHtml,
        moodText: moodText || null,
        coverMediaId,
        visibility,
        commentPolicy,
        tags: parsedTags,
      };
      const res = draftId
        ? await socialApi.updateBlogDraft(draftId, payload, session.csrfToken ?? null)
        : await socialApi.createBlogDraft(payload, session.csrfToken ?? null);
      if (res.ok) {
        setDraftId(res.data.draft.id);
        lastSavedSignatureRef.current = sig;
        setAutosaveStatus(`Autosaved at ${new Date().toLocaleTimeString()}`);
      }
    }, 15_000);

    return () => window.clearTimeout(timer);
  }, [
    session?.authenticated,
    session?.csrfToken,
    draftId,
    title,
    bodyHtml,
    moodText,
    coverMediaId,
    visibility,
    commentPolicy,
    tagsInput,
  ]);

  function applyRecoveredDraft() {
    if (!recoverableDraft) return;
    setDraftId(recoverableDraft.id);
    setTitle(recoverableDraft.title);
    if (recoverableDraft.categoryId) setCategorySlugOrId(recoverableDraft.categoryId);
    setBodyHtml(recoverableDraft.rawHtml || "<p></p>");
    setMoodText(recoverableDraft.moodText ?? "");
    setCoverMediaId(recoverableDraft.coverMediaId ?? null);
    setVisibility(recoverableDraft.visibility);
    setCommentPolicy(recoverableDraft.commentPolicy);
    setTagsInput(recoverableDraft.tags.join(", "));
    setRecoverableDraft(null);
    setNotice("Recovered your latest saved draft.");
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !session?.authenticated) return;
    setUploadingCover(true);
    setErrorMsg(null);
    const res = await socialApi.uploadMediaFile(
      file,
      "blog_cover",
      visibility,
      session.csrfToken ?? null,
    );
    setUploadingCover(false);
    if (!res.ok) {
      setErrorMsg(`Cover upload failed: ${res.error.message}`);
      return;
    }
    if (res.data.moderationState !== "approved") {
      setNotice(
        `Cover image uploaded (${res.data.moderationState}). It can be attached after approval.`,
      );
      return;
    }
    setCoverMediaId(res.data.mediaId);
    setNotice("Cover image uploaded and attached.");
  }

  async function handleSaveDraft() {
    if (!session?.authenticated) return;
    setErrorMsg(null);
    setNotice(null);
    const payload = {
      title,
      rawHtml: bodyHtml,
      moodText: moodText || null,
      coverMediaId,
      visibility,
      commentPolicy,
      tags: parsedTags,
    };
    const res = draftId
      ? await socialApi.updateBlogDraft(draftId, payload, session.csrfToken ?? null)
      : await socialApi.createBlogDraft(payload, session.csrfToken ?? null);
    if (res.ok) {
      setDraftId(res.data.draft.id);
      setNotice("Blog draft saved privately.");
      setAutosaveStatus(`Saved at ${new Date().toLocaleTimeString()}`);
    } else {
      setErrorMsg(res.error.message);
    }
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.authenticated) return;
    setSubmitting(true);
    setErrorMsg(null);
    setNotice(null);

    const scheduleIso = scheduledPublishAt ? new Date(scheduledPublishAt).toISOString() : null;

    const res = await socialApi.createBlog(
      {
        title: title.trim(),
        categorySlugOrId,
        bodyHtml,
        moodText: moodText.trim() || null,
        coverMediaId,
        visibility,
        commentPolicy,
        tags: parsedTags,
        hashtags: parsedHashtags.length > 0 ? parsedHashtags : parsedTags,
        scheduledPublishAt: scheduleIso,
        draftId,
      },
      session.csrfToken ?? null,
    );
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    router.push(`/blog/${encodeURIComponent(res.data.blog.slug)}`);
  }

  return (
    <PublicShell activeNav="blog" sessionOverride={session} onSessionChange={setSession}>
      <div style={{ marginBottom: "8px", fontSize: "12px" }}>
        <Link href="/blog">&laquo; Back to Blog Directory</Link>
      </div>

      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <span>Write a New Blog Entry</span>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            {autosaveStatus && (
              <span style={{ fontSize: "11px", fontWeight: 400 }}>{autosaveStatus}</span>
            )}
            <button
              type="button"
              className="retro-btn"
              style={{ fontSize: "11px", padding: "2px 8px" }}
              onClick={() => setPreviewMode((prev) => !prev)}
            >
              {previewMode ? "Back to Editor" : "Preview"}
            </button>
          </div>
        </div>
        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              Please <Link href="/login">sign in</Link> to publish blog entries.
            </div>
          ) : (
            <form onSubmit={handlePublish} data-testid="blog-editor-form">
              {recoverableDraft && (
                <div
                  className="retro-alert retro-alert-info"
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
                >
                  <span>
                    Saved draft available: <strong>{recoverableDraft.title || "(Untitled)"}</strong>{" "}
                    (updated {new Date(recoverableDraft.updatedAt).toLocaleString()})
                  </span>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      className="retro-btn retro-btn-primary"
                      onClick={applyRecoveredDraft}
                    >
                      Recover Draft
                    </button>
                    <button
                      type="button"
                      className="retro-btn"
                      onClick={() => setRecoverableDraft(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
              {errorMsg && (
                <div className="retro-alert retro-alert-error" role="alert">
                  {errorMsg}
                </div>
              )}
              {notice && (
                <div className="retro-alert retro-alert-info" role="status">
                  {notice}
                </div>
              )}

              <div style={{ marginBottom: "10px" }}>
                <label htmlFor="blog-title-input" className="retro-label">
                  Blog Title (2–180 characters)
                </label>
                <input
                  id="blog-title-input"
                  type="text"
                  className="retro-input"
                  required
                  minLength={2}
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter a clear, descriptive headline..."
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: "10px",
                  marginBottom: "10px",
                }}
              >
                <div>
                  <label htmlFor="blog-category-select" className="retro-label">
                    Category (41 Canonical Categories)
                  </label>
                  <select
                    id="blog-category-select"
                    className="retro-input"
                    value={categorySlugOrId}
                    onChange={(e) => setCategorySlugOrId(e.target.value)}
                  >
                    {groups.map((grp) => (
                      <optgroup key={grp.groupKey} label={grp.groupLabel}>
                        {grp.categories
                          .filter((c) => !c.isStaffOnly || session.isStaff)
                          .map((c) => (
                            <option key={c.id} value={c.slug}>
                              {c.name}
                              {c.isStaffOnly ? " (Staff Only)" : ""}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="blog-visibility-select" className="retro-label">
                    Visibility
                  </label>
                  <select
                    id="blog-visibility-select"
                    className="retro-input"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as SocialVisibility)}
                  >
                    <option value="public">Public (Eligible for Discovery)</option>
                    <option value="friends_only">Friends Only</option>
                    <option value="private">Private (Only Me)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="blog-comment-policy" className="retro-label">
                    Comment Policy
                  </label>
                  <select
                    id="blog-comment-policy"
                    className="retro-input"
                    value={commentPolicy}
                    onChange={(e) => setCommentPolicy(e.target.value as BlogCommentPolicy)}
                  >
                    <option value="everyone">Everyone (Who Can View)</option>
                    <option value="friends_only">Friends Only</option>
                    <option value="off">Comments Off</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: "10px" }}>
                <label htmlFor="blog-cover-input" className="retro-label">
                  Cover Image (optional, moderated first-party upload)
                </label>
                <div
                  style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}
                >
                  <input
                    id="blog-cover-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={uploadingCover}
                    onChange={(e) => void handleCoverUpload(e)}
                  />
                  {uploadingCover && <span className="retro-help">Uploading cover...</span>}
                  {coverMediaId && (
                    <>
                      <img
                        src={`/api/media/${coverMediaId}/file?variant=thumb`}
                        alt="Blog cover preview"
                        style={{ maxHeight: "48px", border: "1px solid #b5c6e0" }}
                      />
                      <button
                        type="button"
                        className="retro-btn"
                        onClick={() => setCoverMediaId(null)}
                      >
                        Remove Cover
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div style={{ marginBottom: "10px" }}>
                <label className="retro-label">
                  {previewMode ? "Entry Preview" : "Body (Rich Text Editor)"}
                </label>
                {previewMode ? (
                  <div
                    data-testid="blog-preview-pane"
                    className="retro-blog-prose"
                    style={{
                      border: "1px solid #b5c6e0",
                      background: "#ffffff",
                      padding: "12px",
                      minHeight: "160px",
                    }}
                  >
                    <h2 style={{ marginTop: 0 }}>{title || "(Untitled Entry)"}</h2>
                    {coverMediaId && (
                      <img
                        src={`/api/media/${coverMediaId}/file`}
                        alt="Cover preview"
                        style={{ maxWidth: "100%", maxHeight: "260px", marginBottom: "10px" }}
                      />
                    )}
                    <div dangerouslySetInnerHTML={{ __html: rewriteBrowserMediaHtml(bodyHtml) }} />
                  </div>
                ) : (
                  <BlogTipTapEditor
                    initialHtml={bodyHtml}
                    onChangeHtml={(html) => setBodyHtml(html)}
                    csrfToken={session.csrfToken ?? null}
                    visibility={visibility}
                  />
                )}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: "10px",
                  marginBottom: "12px",
                }}
              >
                <div>
                  <label htmlFor="blog-mood-input" className="retro-label">
                    Mood (optional)
                  </label>
                  <input
                    id="blog-mood-input"
                    type="text"
                    className="retro-input"
                    maxLength={80}
                    value={moodText}
                    onChange={(e) => setMoodText(e.target.value)}
                    placeholder="reflective, excited..."
                  />
                </div>
                <div>
                  <label htmlFor="blog-tags-input" className="retro-label">
                    Topic Tags (max 8, comma-separated)
                  </label>
                  <input
                    id="blog-tags-input"
                    type="text"
                    className="retro-input"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="journal, music, review"
                  />
                </div>
                <div>
                  <label htmlFor="blog-hashtags-input" className="retro-label">
                    Discovery Hashtags (max 8)
                  </label>
                  <input
                    id="blog-hashtags-input"
                    type="text"
                    className="retro-input"
                    value={hashtagsInput}
                    onChange={(e) => setHashtagsInput(e.target.value)}
                    placeholder="#retroweb, #synth"
                  />
                </div>
                <div>
                  <label htmlFor="blog-schedule-input" className="retro-label">
                    Schedule Publish (optional)
                  </label>
                  <input
                    id="blog-schedule-input"
                    type="datetime-local"
                    className="retro-input"
                    value={scheduledPublishAt}
                    onChange={(e) => setScheduledPublishAt(e.target.value)}
                  />
                </div>
              </div>

              <div className="retro-actions">
                <button type="submit" className="retro-btn retro-btn-primary" disabled={submitting}>
                  {submitting
                    ? "Submitting..."
                    : scheduledPublishAt
                      ? "Schedule Blog Entry"
                      : "Publish Blog Entry"}
                </button>
                <button type="button" className="retro-btn" onClick={() => void handleSaveDraft()}>
                  Save Private Draft
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </PublicShell>
  );
}

export default function NewBlogPage() {
  return (
    <Suspense fallback={<div className="retro-panel">Loading blog editor...</div>}>
      <BlogNewForm />
    </Suspense>
  );
}
