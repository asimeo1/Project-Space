"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getDisplayTitle } from "@retro-social/branding";
import { LoginForm } from "../components/LoginForm";
import { RetroChrome } from "../components/RetroChrome";
import { authApiRequest, type AuthSessionResponse } from "../lib/auth-api";

export default function HomePage() {
  const title = getDisplayTitle();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  async function refreshSession() {
    setLoading(true);
    const res = await authApiRequest<AuthSessionResponse>("/session");
    if (res.ok) {
      setSession(res.data);
    }
    setLoading(false);
  }

  useEffect(() => {
    void refreshSession();
  }, []);

  async function handleSignOut() {
    setLoggingOut(true);
    await authApiRequest("/logout", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
    });
    setLoggingOut(false);
    await refreshSession();
  }

  return (
    <RetroChrome activeSection="home">
      <div className="retro-two-col">
        <aside aria-label="Member Access">
          <section className="retro-panel">
            <div className="retro-panel-header">
              {session?.authenticated ? "Signed-In Member" : "Member Sign In"}
            </div>
            <div className="retro-panel-body">
              {loading ? (
                <p style={{ margin: 0 }} role="status" aria-live="polite">
                  Checking session status...
                </p>
              ) : session?.authenticated && session.account ? (
                <div>
                  <p style={{ margin: "0 0 6px" }}>
                    Signed in as <strong>{session.account.displayName}</strong> (
                    <code>@{session.account.username}</code>)
                  </p>
                  <p style={{ margin: "0 0 10px", fontSize: "11px", color: "#444444" }}>
                    Status: <span className="retro-badge">{session.account.accountStatus}</span>
                  </p>
                  <div className="retro-actions">
                    <Link href="/account/security" className="retro-btn retro-btn-primary">
                      Account Security
                    </Link>
                    <button
                      type="button"
                      className="retro-btn"
                      onClick={() => void handleSignOut()}
                      disabled={loggingOut}
                    >
                      {loggingOut ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <LoginForm compact onSuccess={(nextSession) => setSession(nextSession)} />
                  <hr style={{ border: 0, borderTop: "1px solid #d4d4d4", margin: "12px 0 8px" }} />
                  <p style={{ margin: 0, fontSize: "11px" }}>
                    Need an account?{" "}
                    <Link href="/register">
                      {session?.publicRegistrationEnabled
                        ? "Create an account"
                        : "Check registration status"}
                    </Link>
                  </p>
                </>
              )}
            </div>
          </section>

          <section className="retro-panel">
            <div className="retro-panel-header">Quick Links</div>
            <div className="retro-panel-body">
              <ul style={{ margin: 0, paddingLeft: "18px" }}>
                <li>
                  <Link href="/verify-email">Verify email address</Link>
                </li>
                <li>
                  <Link href="/forgot-password">Recover forgotten password</Link>
                </li>
                <li>
                  <Link href="/account/security">Manage sessions &amp; password</Link>
                </li>
              </ul>
            </div>
          </section>
        </aside>

        <div>
          <section className="retro-panel">
            <div className="retro-panel-header">Welcome to {title}</div>
            <div className="retro-panel-body">
              <h2 style={{ margin: "0 0 8px", fontSize: "15px" }}>
                Classic Web Community — Phase 1C Authentication Foundation
              </h2>
              <p style={{ margin: "0 0 10px" }}>
                This controlled local build implements server-managed opaque sessions, Argon2id
                credentials, mandatory email verification, password recovery, and account security
                controls in a classic early-2000s interface.
              </p>
              <div className="retro-alert retro-alert-info" style={{ marginBottom: 0 }}>
                <strong>Security defaults active:</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                  <li>Opaque PostgreSQL-backed sessions with host-only HttpOnly cookies</li>
                  <li>Same-origin CSRF and session-bound token enforcement on all mutations</li>
                  <li>Public registration closed by default outside isolated local development</li>
                  <li>Email verification mandatory before normal account activation</li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>
    </RetroChrome>
  );
}
