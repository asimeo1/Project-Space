"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { PostCard } from "../../components/social/PostCard";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import {
  socialApi,
  type FeedTab,
  type PostItemDto,
  type SocialVisibility,
} from "../../lib/social-api";

export default function SocialFeedPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [tab, setTab] = useState<FeedTab>("explore");
  const [items, setItems] = useState<PostItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Composer state
  const [bodyText, setBodyText] = useState("");
  const [moodText, setMoodText] = useState("");
  const [visibility, setVisibility] = useState<SocialVisibility>("public");
  const [commentsEnabled, setCommentsEnabled] = useState(true);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadFeed = useCallback(async (activeTab: FeedTab) => {
    setLoading(true);
    setErrorMsg(null);
    const res = await socialApi.getFeed(activeTab);
    if (res.ok) {
      setItems(res.data.items);
    } else {
      setItems([]);
      setErrorMsg(res.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void authApiRequest<AuthSessionResponse>("/session").then(async (res) => {
      if (!active) return;
      if (res.ok) {
        setSession(res.data);
        const initialTab: FeedTab = res.data.authenticated ? "friends" : "explore";
        setTab(initialTab);
        await loadFeed(initialTab);
        if (res.data.authenticated) {
          const draftRes = await socialApi.getPostDraft();
          if (!active) return;
          if (draftRes.ok && draftRes.data.draft) {
            const draft = draftRes.data.draft;
            setBodyText((current) => current || draft.bodyText);
            setMoodText((current) => current || (draft.moodText ?? ""));
            setVisibility((current) => (current === "public" ? draft.visibility : current));
            setCommentsEnabled(draft.commentsEnabled);
            setDraftNotice((current) => current ?? "Loaded your saved draft.");
          }
        }
      } else {
        await loadFeed("explore");
      }
    });
    return () => {
      active = false;
    };
  }, [loadFeed]);

  function handleTabChange(next: FeedTab) {
    setTab(next);
    void loadFeed(next);
  }

  async function handleSaveDraft() {
    if (!session?.authenticated) return;
    const res = await socialApi.upsertPostDraft(
      { bodyText, moodText: moodText || null, visibility, commentsEnabled },
      session.csrfToken ?? null,
    );
    if (res.ok) {
      setDraftNotice("Draft saved privately to your account.");
    } else {
      setErrorMsg(res.error.message);
    }
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.authenticated || !bodyText.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setDraftNotice(null);
    const res = await socialApi.createPost(
      {
        bodyText: bodyText.trim(),
        moodText: moodText.trim() || null,
        visibility,
        commentsEnabled,
      },
      session.csrfToken ?? null,
    );
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    setBodyText("");
    setMoodText("");
    setDraftNotice(
      res.data.moderationState === "approved"
        ? "Post published to the chronological feed!"
        : `Post submitted (${res.data.moderationState}).`,
    );
    await loadFeed(tab);
  }

  return (
    <PublicShell activeNav="feed" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <span>Social Feed (Chronological)</span>
          <div style={{ display: "flex", gap: "6px" }}>
            <Link href="/blog" style={{ color: "#ffffff", fontSize: "11px" }}>
              Blogs
            </Link>
            <Link href="/bulletins" style={{ color: "#ffffff", fontSize: "11px" }}>
              Bulletins
            </Link>
            <Link href="/notifications" style={{ color: "#ffffff", fontSize: "11px" }}>
              Notifications
            </Link>
          </div>
        </div>
        <div className="retro-panel-body">
          <div className="retro-actions" style={{ marginBottom: "10px" }}>
            {session?.authenticated && (
              <button
                type="button"
                className={`retro-btn${tab === "friends" ? " retro-btn-primary" : ""}`}
                onClick={() => handleTabChange("friends")}
              >
                Friends Feed
              </button>
            )}
            <button
              type="button"
              className={`retro-btn${tab === "explore" ? " retro-btn-primary" : ""}`}
              onClick={() => handleTabChange("explore")}
            >
              Explore Public
            </button>
            {session?.authenticated && (
              <button
                type="button"
                className={`retro-btn${tab === "saved" ? " retro-btn-primary" : ""}`}
                onClick={() => handleTabChange("saved")}
              >
                Saved Posts
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="retro-alert retro-alert-error" role="alert">
              {errorMsg}
            </div>
          )}
          {draftNotice && (
            <div className="retro-alert retro-alert-info" role="status">
              {draftNotice}
            </div>
          )}

          {session?.authenticated ? (
            <form
              onSubmit={handlePublish}
              style={{
                border: "1px solid #c5d0df",
                background: "#f7f9fd",
                padding: "10px",
                marginBottom: "12px",
              }}
              data-testid="post-composer-form"
            >
              <label htmlFor="feed-post-body" className="retro-label">
                Share an Update (use #hashtags to tag topics)
              </label>
              <textarea
                id="feed-post-body"
                className="retro-textarea"
                rows={3}
                maxLength={3000}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="What are you listening to, coding, or sketching today? #RetroWeb"
              />

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                  gap: "8px",
                  marginTop: "8px",
                }}
              >
                <div>
                  <label htmlFor="feed-post-mood" className="retro-label">
                    Current Mood (optional)
                  </label>
                  <input
                    id="feed-post-mood"
                    type="text"
                    className="retro-input"
                    maxLength={80}
                    value={moodText}
                    onChange={(e) => setMoodText(e.target.value)}
                    placeholder="e.g., nostalgic, creative"
                  />
                </div>
                <div>
                  <label htmlFor="feed-post-visibility" className="retro-label">
                    Visibility
                  </label>
                  <select
                    id="feed-post-visibility"
                    className="retro-input"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as SocialVisibility)}
                  >
                    <option value="public">Public</option>
                    <option value="friends_only">Friends Only</option>
                    <option value="private">Private (Only Me)</option>
                  </select>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "4px" }}>
                  <label style={{ fontSize: "12px", display: "flex", gap: "6px" }}>
                    <input
                      type="checkbox"
                      checked={commentsEnabled}
                      onChange={(e) => setCommentsEnabled(e.target.checked)}
                    />
                    Allow comments
                  </label>
                </div>
              </div>

              <div className="retro-actions" style={{ marginTop: "10px" }}>
                <button type="submit" className="retro-btn retro-btn-primary" disabled={submitting}>
                  {submitting ? "Publishing..." : "Publish Post"}
                </button>
                <button type="button" className="retro-btn" onClick={() => void handleSaveDraft()}>
                  Save Draft
                </button>
              </div>
            </form>
          ) : (
            <div className="retro-alert retro-alert-info">
              <Link href="/login">Sign in</Link> to publish updates, view your Friends feed, and
              save posts.
            </div>
          )}
        </div>
      </section>

      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading posts...</div>
        </section>
      ) : items.length === 0 ? (
        <section className="retro-panel">
          <div className="retro-panel-body">
            No posts found in this tab yet.{" "}
            {tab === "friends" && (
              <>
                Add friends or switch to <strong>Explore Public</strong> to see community updates.
              </>
            )}
          </div>
        </section>
      ) : (
        items.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            session={session}
            onChanged={() => void loadFeed(tab)}
          />
        ))
      )}
    </PublicShell>
  );
}
