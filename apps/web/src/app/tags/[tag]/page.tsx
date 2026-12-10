"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { PostCard } from "../../../components/social/PostCard";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import { socialApi, type PostItemDto } from "../../../lib/social-api";

export default function HashtagDiscoveryPage() {
  const params = useParams<{ tag: string }>();
  const rawTag = decodeURIComponent(params.tag ?? "");
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tagInfo, setTagInfo] = useState<{
    tag: string;
    status: string;
    usageCount: number;
  } | null>(null);
  const [posts, setPosts] = useState<PostItemDto[]>([]);
  const [blogs, setBlogs] = useState<
    Array<{
      id: string;
      slug: string;
      title: string;
      excerpt: string;
      authorUsername: string;
      authorDisplayName: string;
      publishedAt: string | null;
    }>
  >([]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getHashtag(rawTag),
    ]).then(([sessRes, tagRes]) => {
      if (!active) return;
      if (sessRes.ok) setSession(sessRes.data);
      if (tagRes.ok) {
        setTagInfo(tagRes.data.hashtag);
        setPosts(tagRes.data.posts);
        setBlogs(tagRes.data.blogs);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [rawTag]);

  return (
    <PublicShell activeNav="tags" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header">Hashtag Discovery: #{tagInfo?.tag ?? rawTag}</div>
        <div className="retro-panel-body">
          {loading ? (
            <p>Loading tagged content...</p>
          ) : (
            <p style={{ margin: 0, fontSize: "12px" }}>
              Showing visible public &amp; permitted content tagged{" "}
              <strong>#{tagInfo?.tag ?? rawTag}</strong> ({tagInfo?.usageCount ?? 0} total items).
            </p>
          )}
        </div>
      </section>

      {!loading && blogs.length > 0 && (
        <section className="retro-panel">
          <div className="retro-panel-header">Tagged Blog Entries ({blogs.length})</div>
          <div className="retro-panel-body">
            {blogs.map((b) => (
              <div
                key={b.id}
                style={{
                  borderBottom: "1px dotted #c5d0df",
                  paddingBottom: "8px",
                  marginBottom: "8px",
                }}
              >
                <Link href={`/blog/${encodeURIComponent(b.slug)}`} style={{ fontWeight: 700 }}>
                  {b.title}
                </Link>
                <div className="retro-help">
                  by @{b.authorUsername} &middot;{" "}
                  {b.publishedAt ? new Date(b.publishedAt).toLocaleDateString() : ""}
                </div>
                <p style={{ margin: "4px 0 0", fontSize: "12px" }}>{b.excerpt}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && posts.length > 0 && (
        <div>
          {posts.map((p) => (
            <PostCard key={p.id} post={p} session={session} />
          ))}
        </div>
      )}

      {!loading && posts.length === 0 && blogs.length === 0 && (
        <section className="retro-panel">
          <div className="retro-panel-body">
            No visible posts or blogs are tagged with <strong>#{rawTag}</strong> yet.
          </div>
        </section>
      )}
    </PublicShell>
  );
}
