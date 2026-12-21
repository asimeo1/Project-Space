"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../../../components/PublicShell";
import { BlogTipTapEditor } from "../../../../components/social/BlogTipTapEditor";
import { authApiRequest, type AuthSessionResponse } from "../../../../lib/auth-api";
import {
  socialApi,
  type BlogCategoryDto,
  type BlogCommentPolicy,
  type BlogDetailDto,
  type SocialVisibility,
} from "../../../../lib/social-api";
import { rewriteBrowserMediaHtml } from "../../../../lib/browser-media-url";

export default function BlogEditPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [groups, setGroups] = useState<
    Array<{ groupKey: string; groupLabel: string; categories: BlogCategoryDto[] }>
  >([]);
  const [blog, setBlog] = useState<BlogDetailDto | null>(null);
  const [revisions, setRevisions] = useState<
    Array<{
      id: string;
      revisionNumber: number;
      title: string;
      status: string;
      createdAt: string;
    }>
  >([]);

  const [title, setTitle] = useState("");
  const [categorySlugOrId, setCategorySlugOrId] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [moodText, setMoodText] = useState("");
  const [coverMediaId, setCoverMediaId] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [visibility, setVisibility] = useState<SocialVisibility>("public");
  const [commentPolicy, setCommentPolicy] = useState<BlogCommentPolicy>("everyone");
  const [tagsInput, setTagsInput] = useState("");
  const [hashtagsInput, setHashtagsInput] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [sessRes, catRes, blogRes, revsRes] = await Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getBlogCategories(),
      socialApi.getBlog(params.id),
      socialApi.listBlogRevisions(params.id),
    ]);
    if (sessRes.ok) setSession(sessRes.data);
    if (catRes.ok) setGroups(catRes.data.groups);
    if (blogRes.ok) {
      const b = blogRes.data;
      setBlog(b);
      setTitle(b.title);
      setCategorySlugOrId(b.category.slug);
      setBodyHtml(b.sanitizedHtml);
      setMoodText(b.moodText ?? "");
      setCoverMediaId(b.coverMediaId ?? null);
      setVisibility(b.visibility);
      setCommentPolicy(b.commentPolicy);
      setTagsInput(b.hashtags.join(", "));
      setHashtagsInput(b.hashtags.join(", "));
    } else {
      setErrorMsg(blogRes.error.message);
    }
    if (revsRes.ok) setRevisions(revsRes.data.revisions);
    setLoading(false);
  }, [params.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
      setNotice(`Cover uploaded (${res.data.moderationState}). Attach once approved.`);
      return;
    }
    setCoverMediaId(res.data.mediaId);
    setNotice("Cover image updated.");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.authenticated || !blog) return;
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    const tags = tagsInput
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#+/, "").trim())
      .filter(Boolean)
      .slice(0, 8);
    const hashtags = hashtagsInput
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#+/, "").trim())
      .filter(Boolean)
      .slice(0, 8);
    const res = await socialApi.editBlog(
      blog.id,
      {
        title: title.trim(),
        categorySlugOrId,
        bodyHtml,
        moodText: moodText.trim() || null,
        coverMediaId,
        visibility,
        commentPolicy,
        tags,
        hashtags: hashtags.length > 0 ? hashtags : tags,
      },
      session.csrfToken ?? null,
    );
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    setNotice(`Revision saved (${res.data.moderationState}).`);
    await loadData();
  }

  async function handleRestore(revId: string) {
    if (!session?.authenticated || !blog) return;
    const res = await socialApi.restoreBlogRevision(blog.id, revId, session.csrfToken ?? null);
    if (res.ok) {
      setNotice("Revision restored as new latest revision.");
      await loadData();
    } else {
      setErrorMsg(res.error.message);
    }
  }

  async function handleCancelSchedule() {
    if (!session?.authenticated || !blog) return;
    const res = await socialApi.cancelBlogSchedule(blog.id, session.csrfToken ?? null);
    if (res.ok) {
      setNotice("Schedule cancelled. Blog moved back to draft.");
      await loadData();
    }
  }

  return (
    <PublicShell activeNav="blog" sessionOverride={session} onSessionChange={setSession}>
      <div style={{ marginBottom: "8px", fontSize: "12px" }}>
        <Link href={blog ? `/blog/${encodeURIComponent(blog.slug)}` : "/blog"}>
          &laquo; Back to Blog
        </Link>
      </div>

      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading blog editor...</div>
        </section>
      ) : !blog || !blog.isAuthor ? (
        <section className="retro-panel">
          <div className="retro-panel-body">
            <div className="retro-alert retro-alert-error" style={{ marginBottom: 0 }}>
              {errorMsg ?? "You do not have permission to edit this blog entry."}
            </div>
          </div>
        </section>
      ) : (
        <>
          <section className="retro-panel">
            <div className="retro-panel-header retro-panel-header-flex">
              <span>Edit Blog Entry</span>
              {blog.scheduleStatus === "scheduled" && (
                <button
                  type="button"
                  className="retro-btn"
                  style={{ fontSize: "11px", padding: "2px 6px" }}
                  onClick={() => void handleCancelSchedule()}
                >
                  Cancel Schedule
                </button>
              )}
            </div>
            <div className="retro-panel-body">
              {errorMsg && <div className="retro-alert retro-alert-error">{errorMsg}</div>}
              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}

              <form onSubmit={handleSaveEdit}>
                <div style={{ marginBottom: "10px" }}>
                  <label htmlFor="edit-blog-title" className="retro-label">
                    Title
                  </label>
                  <input
                    id="edit-blog-title"
                    type="text"
                    className="retro-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    gap: "10px",
                    marginBottom: "10px",
                  }}
                >
                  <div>
                    <label htmlFor="edit-blog-category" className="retro-label">
                      Category
                    </label>
                    <select
                      id="edit-blog-category"
                      className="retro-input"
                      value={categorySlugOrId}
                      onChange={(e) => setCategorySlugOrId(e.target.value)}
                    >
                      {groups.map((grp) => (
                        <optgroup key={grp.groupKey} label={grp.groupLabel}>
                          {grp.categories
                            .filter((c) => !c.isStaffOnly || session?.isStaff)
                            .map((c) => (
                              <option key={c.id} value={c.slug}>
                                {c.name}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-blog-vis" className="retro-label">
                      Visibility
                    </label>
                    <select
                      id="edit-blog-vis"
                      className="retro-input"
                      value={visibility}
                      onChange={(e) => setVisibility(e.target.value as SocialVisibility)}
                    >
                      <option value="public">Public</option>
                      <option value="friends_only">Friends Only</option>
                      <option value="private">Private</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-blog-cp" className="retro-label">
                      Comment Policy
                    </label>
                    <select
                      id="edit-blog-cp"
                      className="retro-input"
                      value={commentPolicy}
                      onChange={(e) => setCommentPolicy(e.target.value as BlogCommentPolicy)}
                    >
                      <option value="everyone">Everyone</option>
                      <option value="friends_only">Friends Only</option>
                      <option value="off">Comments Off</option>
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: "10px" }}>
                  <label htmlFor="edit-blog-cover" className="retro-label">
                    Cover Image
                  </label>
                  <div
                    style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}
                  >
                    <input
                      id="edit-blog-cover"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={uploadingCover}
                      onChange={(e) => void handleCoverUpload(e)}
                    />
                    {coverMediaId && (
                      <>
                        <img
                          src={`/api/media/${coverMediaId}/file?variant=thumb`}
                          alt="Cover preview"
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
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "4px",
                    }}
                  >
                    <label className="retro-label" style={{ marginBottom: 0 }}>
                      {previewMode ? "Entry Preview" : "Body"}
                    </label>
                    <button
                      type="button"
                      className="retro-btn"
                      style={{ fontSize: "11px", padding: "2px 8px" }}
                      onClick={() => setPreviewMode((prev) => !prev)}
                    >
                      {previewMode ? "Back to Editor" : "Preview"}
                    </button>
                  </div>
                  {previewMode ? (
                    <div
                      className="retro-blog-prose"
                      style={{
                        border: "1px solid #b5c6e0",
                        background: "#ffffff",
                        padding: "12px",
                      }}
                      dangerouslySetInnerHTML={{ __html: rewriteBrowserMediaHtml(bodyHtml) }}
                    />
                  ) : (
                    <BlogTipTapEditor
                      initialHtml={bodyHtml}
                      onChangeHtml={(html) => setBodyHtml(html)}
                      csrfToken={session?.csrfToken ?? null}
                      visibility={visibility}
                    />
                  )}
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                    gap: "10px",
                    marginBottom: "12px",
                  }}
                >
                  <div>
                    <label htmlFor="edit-blog-mood" className="retro-label">
                      Mood
                    </label>
                    <input
                      id="edit-blog-mood"
                      type="text"
                      className="retro-input"
                      value={moodText}
                      onChange={(e) => setMoodText(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-blog-tags" className="retro-label">
                      Topic Tags
                    </label>
                    <input
                      id="edit-blog-tags"
                      type="text"
                      className="retro-input"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-blog-hashtags" className="retro-label">
                      Hashtags
                    </label>
                    <input
                      id="edit-blog-hashtags"
                      type="text"
                      className="retro-input"
                      value={hashtagsInput}
                      onChange={(e) => setHashtagsInput(e.target.value)}
                    />
                  </div>
                </div>

                <div className="retro-actions">
                  <button type="submit" className="retro-btn retro-btn-primary" disabled={saving}>
                    {saving ? "Saving Revision..." : "Save & Submit Revision"}
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => router.push(`/blog/${encodeURIComponent(blog.slug)}`)}
                  >
                    View Entry
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* Revision History & Restore */}
          <section className="retro-panel" data-testid="blog-revisions-panel">
            <div className="retro-panel-header">Revision History ({revisions.length})</div>
            <div className="retro-panel-body">
              {revisions.length === 0 ? (
                <p className="retro-help">No revisions recorded yet.</p>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #9aaac2", textAlign: "left" }}>
                      <th style={{ padding: "4px" }}>Rev #</th>
                      <th style={{ padding: "4px" }}>Title</th>
                      <th style={{ padding: "4px" }}>Status</th>
                      <th style={{ padding: "4px" }}>Date</th>
                      <th style={{ padding: "4px" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revisions.map((r) => (
                      <tr key={r.id} style={{ borderBottom: "1px dotted #c5d0df" }}>
                        <td style={{ padding: "4px" }}>v{r.revisionNumber}</td>
                        <td style={{ padding: "4px" }}>{r.title}</td>
                        <td style={{ padding: "4px" }}>{r.status}</td>
                        <td style={{ padding: "4px" }}>{new Date(r.createdAt).toLocaleString()}</td>
                        <td style={{ padding: "4px" }}>
                          <button
                            type="button"
                            className="retro-btn"
                            style={{ fontSize: "11px", padding: "2px 6px" }}
                            onClick={() => void handleRestore(r.id)}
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
          </section>
        </>
      )}
    </PublicShell>
  );
}
