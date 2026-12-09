"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "../../components/LoginForm";
import { RetroChrome } from "../../components/RetroChrome";
import { sanitizeClientRedirectPath } from "../../lib/auth-api";

function LoginPageInner() {
  const searchParams = useSearchParams();
  const redirectTo = sanitizeClientRedirectPath(
    searchParams.get("redirectTo"),
    "/account/security",
  );

  return (
    <div style={{ maxWidth: "460px", margin: "0 auto" }}>
      <section className="retro-panel">
        <div className="retro-panel-header">Member Sign In</div>
        <div className="retro-panel-body">
          <p style={{ margin: "0 0 12px" }}>
            Sign in with your username or primary email address. Sessions are stored server-side
            using secure HttpOnly cookies.
          </p>
          <LoginForm redirectTo={redirectTo} />
          <hr style={{ border: 0, borderTop: "1px solid #d4d4d4", margin: "14px 0 10px" }} />
          <p style={{ margin: 0, fontSize: "12px" }}>
            Need to verify your email?{" "}
            <Link href="/verify-email">Confirm or resend verification</Link> ·{" "}
            <Link href="/register">Register</Link>
          </p>
        </div>
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <RetroChrome activeSection="login">
      <Suspense
        fallback={
          <div className="retro-panel">
            <div className="retro-panel-body">Loading sign-in form...</div>
          </div>
        }
      >
        <LoginPageInner />
      </Suspense>
    </RetroChrome>
  );
}
