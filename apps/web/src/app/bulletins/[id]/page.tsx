"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { CommentThreadPanel } from "../../../components/social/CommentThreadPanel";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import { socialApi, type BulletinItemDto } from "../../../lib/social-api";

export default function BulletinDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [bulletin, setBulletin] = useState<BulletinItemDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      authApiRequest<AuthSessionResponse>("/session"),
      socialApi.getBulletin(params.id),
    ]).then(([sessRes, bulRes]) => {
      if (!active) return;
      if (sessRes.ok) setSession(sessRes.data);
      if (bulRes.ok) {
        setBulletin(bulRes.data);
        if (sessRes.ok && sessRes.data.authenticated) {
          void socialApi.markBulletinRead(bulRes.data.id, sessRes.data.csrfToken ?? null);
        }
      } else {
        setErrorMsg(bulRes.error.message);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [params.id]);

  async function handleDelete() {
    if (!session?.authenticated || !bulletin) return;
    const res = await socialApi.deleteBulletin(bulletin.id, session.csrfToken ?? null);
    if (res.ok) router.push("/bulletins");
  }

  async function handleReport() {
    if (!session?.authenticated || !bulletin) return;
    const res = await socialApi.reportBulletin(
      bulletin.id,
      "spam_abuse",
      "Reported from bulletin page",
      session.csrfToken ?? null,
    );
    if (res.ok) setNotice("Bulletin reported to Trust & Safety.");
  }

  return (
    <PublicShell activeNav="bulletins" sessionOverride={session} onSessionChange={setSession}>
      <div style={{ marginBottom: "8px", fontSize: "12px" }}>
        <Link href="/bulletins">&laquo; Back to Bulletin Board</Link>
      </div>

      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading bulletin...</div>
        </section>
      ) : !bulletin ? (
        <section className="retro-panel">
          <div className="retro-panel-body">
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              {errorMsg ?? "Bulletin not found or expired."}
            </div>
          </div>
        </section>
      ) : (
        <>
          <section className="retro-panel">
            <div className="retro-panel-header retro-panel-header-flex">
              <span>{bulletin.subject}</span>
              <span className="retro-badge">{bulletin.visibility.replace("_", " ")}</span>
            </div>
            <div className="retro-panel-body">
              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}
              <div className="retro-help" style={{ marginBottom: "8px" }}>
                Posted by{" "}
                <Link href={`/u/${encodeURIComponent(bulletin.author.username)}`}>
                  {bulletin.author.displayName} (@{bulletin.author.username})
                </Link>{" "}
                &middot; {new Date(bulletin.publishedAt ?? bulletin.createdAt).toLocaleString()}
                {bulletin.expiresAt
                  ? ` · Expires: ${new Date(bulletin.expiresAt).toLocaleString()}`
                  : ""}
              </div>
              <p style={{ margin: "0 0 10px", whiteSpace: "pre-wrap", fontSize: "12.5px" }}>
                {bulletin.bodyText}
              </p>

              <div className="retro-actions">
                {bulletin.isAuthor && (
                  <button type="button" className="retro-btn" onClick={() => void handleDelete()}>
                    Delete Bulletin
                  </button>
                )}
                {session?.authenticated && !bulletin.isAuthor && (
                  <button type="button" className="retro-btn" onClick={() => void handleReport()}>
                    Report
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="retro-panel">
            <div className="retro-panel-header">Replies ({bulletin.repliesCount})</div>
            <div className="retro-panel-body">
              <CommentThreadPanel
                targetType="bulletin"
                targetId={bulletin.id}
                session={session}
                commentsEnabled={bulletin.repliesEnabled}
                disabledNotice="Replies are disabled for this bulletin."
              />
            </div>
          </section>
        </>
      )}
    </PublicShell>
  );
}
