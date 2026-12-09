"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { StudioWorkspace } from "../../../components/studio/StudioWorkspace";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";

export default function ProfileStudioPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      const res = await authApiRequest<AuthSessionResponse>("/session");
      if (res.ok) setSession(res.data);
      setLoading(false);
    })();
  }, []);

  return (
    <PublicShell activeNav="profile" sessionOverride={session} onSessionChange={setSession}>
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body" role="status">
            Loading Profile Studio...
          </div>
        </section>
      ) : !session?.authenticated || !session.account || !session.csrfToken ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Sign In Required</div>
          <div className="retro-panel-body">
            <p>
              You must be signed in to open the Profile Studio and customize your profile layout.
            </p>
            <div className="retro-actions">
              <Link href="/login" className="retro-btn retro-btn-primary">
                Sign In
              </Link>
              <Link href="/" className="retro-btn">
                Return Home
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <StudioWorkspace username={session.account.username} csrfToken={session.csrfToken} />
      )}
    </PublicShell>
  );
}
