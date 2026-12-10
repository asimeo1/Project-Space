"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { PostCard } from "../../../components/social/PostCard";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import { socialApi, type PostItemDto } from "../../../lib/social-api";

export default function PostDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [post, setPost] = useState<PostItemDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getPost(params.id),
    ]).then(([sessRes, postRes]) => {
      if (!active) return;
      if (sessRes.ok) setSession(sessRes.data);
      if (postRes.ok) {
        setPost(postRes.data);
      } else {
        setErrorMsg(postRes.error.message);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [params.id]);

  return (
    <PublicShell activeNav="feed" sessionOverride={session} onSessionChange={setSession}>
      <div style={{ marginBottom: "8px", fontSize: "12px" }}>
        <Link href="/feed">&laquo; Back to Social Feed</Link>
      </div>

      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading post...</div>
        </section>
      ) : errorMsg || !post ? (
        <section className="retro-panel">
          <div className="retro-panel-body">
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              {errorMsg ?? "Post not found or not visible to your account."}
            </div>
          </div>
        </section>
      ) : (
        <PostCard
          post={post}
          session={session}
          defaultShowComments
          onChanged={() => router.push("/feed")}
        />
      )}
    </PublicShell>
  );
}
