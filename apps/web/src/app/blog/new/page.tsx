"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { BlogTipTapEditor } from "../../../components/social/BlogTipTapEditor";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  socialApi,
  type BlogCategoryDto,
  type BlogCommentPolicy,
  type SocialVisibility,
} from "../../../lib/social-api";

function BlogNewForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialDraftId = searchParams.get("draftId");

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [groups, setGroups] = useState<
    Array<{ groupKey: string; groupLabel: string; categories: BlogCategoryDto[] }>
  >([]);
  const [draftId, setDraftId] = useState<string | null>(initialDraftId);
  const [title, setTitle] = useState("");
  const [categorySlugOrId, setCategorySlugOrId] = useState("music");
  const [bodyHtml, setBodyHtml] = useState("<p></p>");
  const [moodText, setMoodText] = useState("");
  const [visibility, setVisibility] = useState<SocialVisibility>("public");
  const [commentPolicy, setCommentPolicy] = useState<BlogCommentPolicy>("everyone");
  const [tagsInput, setTagsInput] = useState("");
  const [scheduledPublishAt, setScheduledPublishAt] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getBlogCategories(),
    ]).then(async ([sessRes, catRes]) => {
      if (!active) return;
      if (sessRes.ok) setSession(sessRes.data);
      if (catRes.ok) setGroups(catRes.data.groups);
      if (initialDraftId && sessRes.ok && sessRes.data.authenticated) {
        const dRes = await socialApi.listBlogDrafts();
        if (dRes.ok && active) {
          const found = dRes.data.drafts.find((d) => d.id === initialDraftId);
          if (found) {
            setTitle(found.title);
            if (found.categoryId) setCategorySlugOrId(found.categoryId);
            setBodyHtml(found.rawHtml || "<p></p>");
            setMoodText(found.moodText ?? "");
            setVisibility(found.visibility);
            setCommentPolicy(found.commentPolicy);
            setTagsInput(found.tags.join(", "));
            setNotice("Loaded saved draft.");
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

  async function handleSaveDraft() {
    if (!session?.authenticated) return;
    setErrorMsg(null);
    setNotice(null);
    const payload = {
      title,
      rawHtml: bodyHtml,
      moodText: moodText || null,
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

    const scheduleIso = scheduledPublishAt
      ? new Date(scheduledPublishAt).toISOString()
      : null;

    const res = await socialApi.createBlog(
      {
        title: title.trim(),
        categorySlugOrId,
        bodyHtml,
        moodText: moodText.trim() || null,
        visibility,
        commentPolicy,
        tags: parsedTags,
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
        <div className="retro-panel-header">Write a New Blog Entry</div>
        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              Please <Link href="/login">sign in</Link> to publish blog entries.
            </div>
          ) : (
            <form onSubmit={handlePublish} data-testid="blog-editor-form">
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
                  Blog Title (3–180 characters)
                </label>
                <input
                  id="blog-title-input"
                  type="text"
                  className="retro-input"
                  required
                  minLength={3}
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
                    <option value="disabled">Comments Disabled</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: "10px" }}>
                <label className="retro-label">Body (Rich Text Editor)</label>
                <BlogTipTapEditor
                  initialHtml={bodyHtml}
                  onChangeHtml={(html) => setBodyHtml(html)}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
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
                    Tags / Hashtags (max 8, comma-separated)
                  </label>
                  <input
                    id="blog-tags-input"
                    type="text"
                    className="retro-input"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="retroweb, synth, journal"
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
                  Save Draft
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </PublicShell>
  );
}

export default function BlogNewPage() {
  return (
    <Suspense fallback={<div className="retro-container">Loading blog editor...</div>}>
      <BlogNewForm />
    </Suspense>
  );
}
