"use client";

import Link from "next/link";
import { useState } from "react";
import type { AuthSessionResponse } from "../../lib/auth-api";
import { socialApi, type PostItemDto, type ReactionType } from "../../lib/social-api";
import { CommentThreadPanel } from "./CommentThreadPanel";

const REACTIONS: ReadonlyArray<{ key: ReactionType; label: string }> = [
  { key: "like", label: "Like" },
  { key: "cool", label: "Cool" },
  { key: "vibe", label: "Vibe" },
  { key: "rad", label: "Rad" },
];

interface PostCardProps {
  post: PostItemDto;
  session: AuthSessionResponse | null;
  defaultShowComments?: boolean;
  onChanged?: () => void;
}

export function PostCard({
  post: initialPost,
  session,
  defaultShowComments = false,
  onChanged,
}: PostCardProps) {
  const [post, setPost] = useState(initialPost);
  const [showComments, setShowComments] = useState(defaultShowComments);
  const [notice, setNotice] = useState<string | null>(null);
  const [reactionBusy, setReactionBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  async function toggleReaction(type: ReactionType) {
    if (!session?.authenticated || reactionBusy) return;
    setReactionBusy(true);
    if (post.viewerReaction === type) {
      const res = await socialApi.unreactPost(post.id, session.csrfToken ?? null);
      if (res.ok) {
        setPost((prev) => ({
          ...prev,
          viewerReaction: null,
          reactionsCount: res.data.reactionsCount,
        }));
      }
    } else {
      const res = await socialApi.reactPost(post.id, type, session.csrfToken ?? null);
      if (res.ok) {
        setPost((prev) => ({
          ...prev,
          viewerReaction: type,
          reactionsCount: res.data.reactionsCount,
        }));
      }
    }
    setReactionBusy(false);
  }

  async function toggleSave() {
    if (!session?.authenticated || saveBusy) return;
    setSaveBusy(true);
    if (post.viewerSaved) {
      const res = await socialApi.unsavePost(post.id, session.csrfToken ?? null);
      if (res.ok) {
        setPost((prev) => ({
          ...prev,
          viewerSaved: false,
        }));
      }
    } else {
      const res = await socialApi.savePost(post.id, session.csrfToken ?? null);
      if (res.ok) {
        setPost((prev) => ({ ...prev, viewerSaved: true }));
      }
    }
    setSaveBusy(false);
  }

  async function handleDelete() {
    if (!session?.authenticated || !post.isAuthor) return;
    const res = await socialApi.deletePost(post.id, session.csrfToken ?? null);
    if (res.ok) {
      onChanged?.();
    }
  }

  async function handleReport() {
    if (!session?.authenticated) return;
    const res = await socialApi.reportPost(
      post.id,
      "spam_abuse",
      "Reported from feed card",
      session.csrfToken ?? null,
    );
    if (res.ok) setNotice("Post reported to Trust & Safety.");
  }

  return (
    <article className="retro-panel" data-post-id={post.id}>
      <div className="retro-panel-header retro-panel-header-flex">
        <div>
          <Link
            href={`/u/${encodeURIComponent(post.author.username)}`}
            style={{ color: "#ffffff" }}
          >
            {post.author.displayName} (@{post.author.username})
          </Link>
          {post.moodText && (
            <span style={{ marginLeft: "8px", fontWeight: 400, fontSize: "11px" }}>
              · Mood: {post.moodText}
            </span>
          )}
        </div>
        <div style={{ fontSize: "11px", fontWeight: 400 }}>
          <span className="retro-badge" style={{ marginRight: "6px" }}>
            {post.visibility.replace("_", " ")}
          </span>
          <Link href={`/posts/${post.id}`} style={{ color: "#dbe6f8" }}>
            {new Date(post.publishedAt ?? post.createdAt).toLocaleString()}
          </Link>
        </div>
      </div>

      <div className="retro-panel-body">
        {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
        <p style={{ margin: "0 0 8px", whiteSpace: "pre-wrap", fontSize: "12.5px" }}>
          {post.bodyText}
        </p>

        {post.media.length > 0 && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
            {post.media.map((m) => (
              <img
                key={m.mediaId}
                src={m.url}
                alt="Post attachment"
                style={{ maxWidth: "240px", maxHeight: "220px", border: "1px solid #b5c6e0" }}
              />
            ))}
          </div>
        )}

        {post.hashtags.length > 0 && (
          <div style={{ marginBottom: "8px" }}>
            {post.hashtags.map((tag) => (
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

        <div
          className="retro-actions"
          style={{ borderTop: "1px dotted #c5d0df", paddingTop: "8px", fontSize: "11.5px" }}
        >
          {REACTIONS.map((r) => (
            <button
              key={r.key}
              type="button"
              className={`retro-btn${post.viewerReaction === r.key ? " retro-btn-primary" : ""}`}
              style={{ padding: "2px 7px", fontSize: "11px" }}
              disabled={!session?.authenticated || reactionBusy}
              onClick={() => void toggleReaction(r.key)}
            >
              {r.label}
            </button>
          ))}
          <span className="retro-help">({post.reactionsCount} reactions)</span>

          <button
            type="button"
            className="retro-btn"
            style={{ padding: "2px 7px", fontSize: "11px" }}
            onClick={() => setShowComments((v) => !v)}
          >
            Comments ({post.commentsCount})
          </button>

          {session?.authenticated && (
            <button
              type="button"
              className={`retro-btn${post.viewerSaved ? " retro-btn-primary" : ""}`}
              style={{ padding: "2px 7px", fontSize: "11px" }}
              onClick={() => void toggleSave()}
            >
              {post.viewerSaved ? "Saved" : "Save"}
            </button>
          )}

          {post.isAuthor && (
            <button
              type="button"
              className="retro-btn"
              style={{ padding: "2px 7px", fontSize: "11px" }}
              onClick={() => void handleDelete()}
            >
              Delete
            </button>
          )}

          {session?.authenticated && !post.isAuthor && (
            <button
              type="button"
              className="retro-btn"
              style={{ padding: "2px 7px", fontSize: "11px" }}
              onClick={() => void handleReport()}
            >
              Report
            </button>
          )}
        </div>

        {showComments && (
          <div style={{ marginTop: "10px", paddingTop: "10px", borderTop: "1px solid #d4dce8" }}>
            <CommentThreadPanel
              targetType="post"
              targetId={post.id}
              session={session}
              commentsEnabled={post.commentsEnabled}
            />
          </div>
        )}
      </div>
    </article>
  );
}
