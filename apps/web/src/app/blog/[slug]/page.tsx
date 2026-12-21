"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { CommentThreadPanel } from "../../../components/social/CommentThreadPanel";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import { socialApi, type BlogDetailDto } from "../../../lib/social-api";
import { rewriteBrowserMediaHtml, toBrowserApiUrl } from "../../../lib/browser-media-url";

export default function BlogReaderPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [blog, setBlog] = useState<BlogDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const sentReadingRef = useRef(false);
  const startTimeRef = useRef(Date.now());

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getBlog(params.slug),
    ]).then(([sessRes, blogRes]) => {
      if (!active) return;
      if (sessRes.ok) setSession(sessRes.data);
      if (blogRes.ok) {
        setBlog(blogRes.data);
      } else {
        setErrorMsg(blogRes.error.message);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [params.slug]);

  // Privacy-safe aggregate-only reading signal once after dwell/scroll
  useEffect(() => {
    if (!blog || sentReadingRef.current) return;
    const timer = window.setTimeout(() => {
      if (sentReadingRef.current) return;
      sentReadingRef.current = true;
      const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const ratio = window.scrollY / docHeight;
      const bucket = ratio >= 0.75 ? "gt75" : ratio >= 0.25 ? "mid25_75" : "lt25";
      const dwellSeconds = Math.round((Date.now() - startTimeRef.current) / 1000);
      void socialApi.recordReadingSignal(blog.id, bucket, dwellSeconds, session?.csrfToken ?? null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [blog, session?.csrfToken]);

  async function toggleKudos() {
    if (!session?.authenticated || !blog) return;
    const res = blog.viewerHasKudos
      ? await socialApi.removeKudos(blog.id, session.csrfToken ?? null)
      : await socialApi.giveKudos(blog.id, session.csrfToken ?? null);
    if (res.ok) {
      setBlog((prev) =>
        prev ? { ...prev, viewerHasKudos: res.data.kudos, kudosCount: res.data.kudosCount } : prev,
      );
    } else {
      setErrorMsg(res.error.message);
    }
  }

  async function toggleSave() {
    if (!session?.authenticated || !blog) return;
    const res = blog.viewerSaved
      ? await socialApi.unsaveBlog(blog.id, session.csrfToken ?? null)
      : await socialApi.saveBlog(blog.id, session.csrfToken ?? null);
    if (res.ok) {
      setBlog((prev) =>
        prev
          ? {
              ...prev,
              viewerSaved: !prev.viewerSaved,
              savesCount: prev.viewerSaved ? Math.max(0, prev.savesCount - 1) : prev.savesCount + 1,
            }
          : prev,
      );
    }
  }

  async function toggleSubscribe() {
    if (!session?.authenticated || !blog || blog.isAuthor) return;
    const res = blog.viewerSubscribedAuthor
      ? await socialApi.unsubscribeAuthor(blog.author.id, session.csrfToken ?? null)
      : await socialApi.subscribeAuthor(blog.author.id, session.csrfToken ?? null);
    if (res.ok) {
      setBlog((prev) =>
        prev ? { ...prev, viewerSubscribedAuthor: !prev.viewerSubscribedAuthor } : prev,
      );
    }
  }

  async function handleDelete() {
    if (!session?.authenticated || !blog || !blog.isAuthor) return;
    const res = await socialApi.deleteBlog(blog.id, session.csrfToken ?? null);
    if (res.ok) router.push("/blog");
  }

  async function handleReport() {
    if (!session?.authenticated || !blog) return;
    const res = await socialApi.reportBlog(
      blog.id,
      "spam_abuse",
      "Reported from blog reader",
      session.csrfToken ?? null,
    );
    if (res.ok) setNotice("Blog entry reported to Trust & Safety.");
  }

  return (
    <PublicShell activeNav="blog" sessionOverride={session} onSessionChange={setSession}>
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading blog entry...</div>
        </section>
      ) : !blog ? (
        <section className="retro-panel">
          <div className="retro-panel-body">
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              {errorMsg ?? "Blog entry not found."}
            </div>
          </div>
        </section>
      ) : (
        <article data-testid="blog-reader-article">
          {/* 1. Breadcrumb */}
          <nav aria-label="Breadcrumb" style={{ fontSize: "11.5px", marginBottom: "8px" }}>
            <Link href="/blog">Blog Directory</Link> &raquo; <span>{blog.category.groupLabel}</span>{" "}
            &raquo; <strong>{blog.category.name}</strong>
          </nav>

          <section className="retro-panel">
            {/* 2. Title + Official/Status Badges */}
            <div className="retro-panel-header retro-panel-header-flex">
              <span>{blog.category.name}</span>
              <div>
                {blog.isOfficial && (
                  <span className="retro-badge" style={{ marginRight: "6px" }}>
                    Official Announcement
                  </span>
                )}
                <span className="retro-badge">{blog.visibility.replace("_", " ")}</span>
              </div>
            </div>

            <div className="retro-panel-body">
              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
              {errorMsg && <div className="retro-alert retro-alert-error">{errorMsg}</div>}

              <h1 style={{ margin: "0 0 8px", fontSize: "20px", color: "#18315c" }}>
                {blog.title}
              </h1>

              {/* 3 & 4. Author Header + Metadata Strip */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                  borderBottom: "1px dotted #c5d0df",
                  paddingBottom: "8px",
                  marginBottom: "12px",
                  fontSize: "12px",
                }}
              >
                <div>
                  By{" "}
                  <Link
                    href={`/u/${encodeURIComponent(blog.author.username)}`}
                    style={{ fontWeight: 700 }}
                  >
                    {blog.author.displayName} (@{blog.author.username})
                  </Link>{" "}
                  &middot; {blog.estimatedReadMinutes} min read &middot;{" "}
                  {blog.publishedAt
                    ? new Date(blog.publishedAt).toLocaleString()
                    : `Status: ${blog.status}`}
                  {blog.editedAt ? ` (Edited ${new Date(blog.editedAt).toLocaleDateString()})` : ""}
                  {blog.moodText ? ` · Mood: ${blog.moodText}` : ""}
                </div>
                {session?.authenticated && !blog.isAuthor && (
                  <button
                    type="button"
                    className={`retro-btn${blog.viewerSubscribedAuthor ? " retro-btn-primary" : ""}`}
                    style={{ padding: "2px 8px", fontSize: "11px" }}
                    onClick={() => void toggleSubscribe()}
                  >
                    {blog.viewerSubscribedAuthor ? "Subscribed" : "+ Subscribe to Author"}
                  </button>
                )}
              </div>

              {/* 5. Cover Image */}
              {blog.coverUrl && (
                <div style={{ marginBottom: "12px" }}>
                  <img
                    src={toBrowserApiUrl(blog.coverUrl) ?? blog.coverUrl}
                    alt={blog.title}
                    style={{ maxWidth: "100%", maxHeight: "360px", border: "1px solid #b5c6e0" }}
                  />
                </div>
              )}

              {/* 6. Server-Sanitized Rich-Text HTML Body */}
              <div
                className="retro-blog-prose"
                data-testid="blog-sanitized-body"
                dangerouslySetInnerHTML={{ __html: rewriteBrowserMediaHtml(blog.sanitizedHtml) }}
              />

              {/* 7. Hashtags Strip */}
              {blog.hashtags.length > 0 && (
                <div
                  style={{ marginTop: "14px", paddingTop: "8px", borderTop: "1px dotted #c5d0df" }}
                >
                  {blog.hashtags.map((tag) => (
                    <Link
                      key={tag}
                      href={`/tags/${encodeURIComponent(tag)}`}
                      className="retro-hashtag-chip"
                    >
                      #{tag}
                    </Link>
                  ))}
                </div>
              )}

              {/* 8. Action Bar */}
              <div
                className="retro-actions"
                style={{ marginTop: "12px", paddingTop: "10px", borderTop: "1px solid #d4dce8" }}
              >
                {session?.authenticated && !blog.isAuthor && (
                  <button
                    type="button"
                    className={`retro-btn${blog.viewerHasKudos ? " retro-btn-primary" : ""}`}
                    onClick={() => void toggleKudos()}
                  >
                    {blog.viewerHasKudos ? "Kudos Given" : "Give Kudos"} ({blog.kudosCount})
                  </button>
                )}
                {(!session?.authenticated || blog.isAuthor) && (
                  <span className="retro-badge">Kudos: {blog.kudosCount}</span>
                )}
                {session?.authenticated && (
                  <button
                    type="button"
                    className={`retro-btn${blog.viewerSaved ? " retro-btn-primary" : ""}`}
                    onClick={() => void toggleSave()}
                  >
                    {blog.viewerSaved ? "Saved" : "Save"} ({blog.savesCount})
                  </button>
                )}
                {blog.isAuthor && (
                  <>
                    <Link href={`/blog/edit/${encodeURIComponent(blog.id)}`} className="retro-btn">
                      Edit / Revisions
                    </Link>
                    <button type="button" className="retro-btn" onClick={() => void handleDelete()}>
                      Delete
                    </button>
                  </>
                )}
                {session?.authenticated && !blog.isAuthor && (
                  <button type="button" className="retro-btn" onClick={() => void handleReport()}>
                    Report
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 11. Related Entries */}
          {blog.relatedEntries.length > 0 && (
            <section className="retro-panel">
              <div className="retro-panel-header">Related Entries in {blog.category.name}</div>
              <div className="retro-panel-body">
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px" }}>
                  {blog.relatedEntries.map((r) => (
                    <li key={r.id} style={{ marginBottom: "4px" }}>
                      <Link href={`/blog/${encodeURIComponent(r.slug)}`}>{r.title}</Link>{" "}
                      <span className="retro-help">by @{r.authorUsername}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {/* 12. Comments */}
          <section className="retro-panel">
            <div className="retro-panel-header">Comments ({blog.commentsCount})</div>
            <div className="retro-panel-body">
              <CommentThreadPanel
                targetType="blog_entry"
                targetId={blog.id}
                session={session}
                commentsEnabled={blog.commentPolicy !== "off"}
                disabledNotice="The author disabled comments on this blog entry."
              />
            </div>
          </section>
        </article>
      )}
    </PublicShell>
  );
}
