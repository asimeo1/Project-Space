"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MfaFlowPanel } from "../../../components/MfaFlowPanel";
import { RetroChrome } from "../../../components/RetroChrome";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";

export default function MfaEnrollPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await authApiRequest<AuthSessionResponse>("/session");
      setSession(res.ok ? res.data : null);
      setLoading(false);
    })();
  }, []);

  return (
    <RetroChrome activeSection="security">
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">Loading MFA enrolment status...</div>
        </section>
      ) : completed ? (
        <section className="retro-panel">
          <div className="retro-panel-header">MFA Enrolment Complete</div>
          <div className="retro-panel-body">
            <div className="retro-alert retro-alert-success" role="status">
              Your authenticator app is now active and your single-use recovery codes have been
              issued.
            </div>
            <Link href="/account/security" className="retro-btn retro-btn-primary">
              Return to Account Security
            </Link>
          </div>
        </section>
      ) : !session?.authenticated ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Sign In to Enrol Multi-Factor Authentication</div>
          <div className="retro-panel-body">
            <p style={{ margin: "0 0 10px" }}>
              Sign in to enrol an authenticator app. If your account requires mandatory staff MFA,
              the sign-in page will launch guided MFA enrolment automatically without issuing a
              privileged session first.
            </p>
            <Link href="/login?redirectTo=/mfa/enroll" className="retro-btn retro-btn-primary">
              Go to Sign In
            </Link>
          </div>
        </section>
      ) : (
        <MfaFlowPanel
          mode="session_enroll"
          csrfToken={session.csrfToken}
          onEnrollmentFinished={() => setCompleted(true)}
        />
      )}
    </RetroChrome>
  );
}
