"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import { socialApi, type BulletinDurationHours } from "../../../lib/social-api";

export default function NewBulletinPage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [visibility, setVisibility] = useState<"friends_only" | "public">("friends_only");
  const [durationHours, setDurationHours] = useState<BulletinDurationHours>(72);
  const [repliesEnabled, setRepliesEnabled] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.authenticated) return;
    setSubmitting(true);
    setErrorMsg(null);
    const res = await socialApi.createBulletin(
      {
        subject: subject.trim(),
        bodyText: bodyText.trim(),
        visibility,
        durationHours,
        repliesEnabled,
      },
      session.csrfToken ?? null,
    );
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    router.push(`/bulletins/${encodeURIComponent(res.data.bulletin.id)}`);
  }

  return (
    <PublicShell activeNav="bulletins" sessionOverride={session} onSessionChange={setSession}>
      <div style={{ marginBottom: "8px", fontSize: "12px" }}>
        <Link href="/bulletins">&laquo; Back to Bulletin Board</Link>
      </div>

      <section className="retro-panel">
        <div className="retro-panel-header">Post a New Bulletin</div>
        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-warning" style={{ marginBottom: 0 }}>
              Please <Link href="/login">sign in</Link> to post a bulletin.
            </div>
          ) : (
            <form onSubmit={handleSubmit} data-testid="bulletin-composer-form">
              {errorMsg && <div className="retro-alert retro-alert-error">{errorMsg}</div>}

              <div style={{ marginBottom: "10px" }}>
                <label htmlFor="bulletin-subject" className="retro-label">
                  Subject (2–120 characters)
                </label>
                <input
                  id="bulletin-subject"
                  type="text"
                  className="retro-input"
                  required
                  minLength={2}
                  maxLength={120}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g., Survey: Favorite Early-2000s Album?"
                />
              </div>

              <div style={{ marginBottom: "10px" }}>
                <label htmlFor="bulletin-body" className="retro-label">
                  Message (1–2,000 characters)
                </label>
                <textarea
                  id="bulletin-body"
                  className="retro-textarea"
                  rows={5}
                  required
                  maxLength={2000}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="Write your temporary bulletin note..."
                />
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
                  <label htmlFor="bulletin-visibility" className="retro-label">
                    Visibility
                  </label>
                  <select
                    id="bulletin-visibility"
                    className="retro-input"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as "friends_only" | "public")}
                  >
                    <option value="friends_only">Friends Only</option>
                    <option value="public">Public</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="bulletin-duration" className="retro-label">
                    Auto-Expiry Duration
                  </label>
                  <select
                    id="bulletin-duration"
                    className="retro-input"
                    value={durationHours}
                    onChange={(e) =>
                      setDurationHours(Number(e.target.value) as BulletinDurationHours)
                    }
                  >
                    <option value={24}>24 Hours</option>
                    <option value={48}>48 Hours</option>
                    <option value={72}>72 Hours (Default)</option>
                    <option value={168}>7 Days (168 Hours)</option>
                  </select>
                </div>

                <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "4px" }}>
                  <label style={{ fontSize: "12px", display: "flex", gap: "6px" }}>
                    <input
                      type="checkbox"
                      checked={repliesEnabled}
                      onChange={(e) => setRepliesEnabled(e.target.checked)}
                    />
                    Allow replies
                  </label>
                </div>
              </div>

              <button type="submit" className="retro-btn retro-btn-primary" disabled={submitting}>
                {submitting ? "Posting Bulletin..." : "Post Bulletin"}
              </button>
            </form>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
