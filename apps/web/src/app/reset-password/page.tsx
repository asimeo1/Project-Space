"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { RetroChrome } from "../../components/RetroChrome";
import { authApiRequest } from "../../lib/auth-api";

type ResetUiState = "missing" | "form" | "submitting" | "success" | "invalid";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token")?.trim() ?? "";

  const [state, setState] = useState<ResetUiState>(initialToken ? "form" : "missing");
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Immediately scrub sensitive reset token from the browser URL bar & history.
  useEffect(() => {
    if (initialToken && typeof window !== "undefined") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [initialToken]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);

    if (!token.trim()) {
      setState("missing");
      return;
    }
    if (Array.from(newPassword).length < 15) {
      setErrorMessage("New password must be at least 15 characters long.");
      return;
    }
    if (newPassword !== newPasswordConfirmation) {
      setErrorMessage("New password confirmation does not match.");
      return;
    }

    setState("submitting");
    const res = await authApiRequest<{ reset: true; message: string }>("/password/reset", {
      method: "POST",
      body: {
        token: token.trim(),
        newPassword,
        newPasswordConfirmation,
      },
    });

    setNewPassword("");
    setNewPasswordConfirmation("");

    if (!res.ok) {
      setErrorMessage(res.error.message);
      setState(res.error.code === "VALIDATION_ERROR" ? "form" : "invalid");
      return;
    }

    setState("success");
  }

  return (
    <div style={{ maxWidth: "520px", margin: "0 auto" }}>
      <section className="retro-panel">
        <div className="retro-panel-header">Reset Password</div>
        <div className="retro-panel-body">
          {state === "missing" ? (
            <div>
              <div className="retro-alert retro-alert-warning" role="alert">
                No password reset token was included in this link. Request a new password reset or
                paste a valid token below.
              </div>
              <div className="retro-form-row">
                <label htmlFor="reset-manual-token" className="retro-label">
                  Reset Token
                </label>
                <input
                  id="reset-manual-token"
                  type="text"
                  className="retro-input"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </div>
              <div className="retro-actions">
                <button
                  type="button"
                  className="retro-btn retro-btn-primary"
                  onClick={() => {
                    if (token.trim()) {
                      setState("form");
                    }
                  }}
                >
                  Continue with Token
                </button>
                <Link href="/forgot-password">Request a New Reset Link</Link>
              </div>
            </div>
          ) : null}

          {state === "form" ? (
            <div>
              <p style={{ margin: "0 0 10px" }}>
                Choose a new password of at least 15 characters. Resetting your password immediately
                revokes all active sessions and requires signing in again.
              </p>

              {errorMessage ? (
                <div className="retro-alert retro-alert-error" role="alert">
                  {errorMessage}
                </div>
              ) : null}

              <form onSubmit={(e) => void handleSubmit(e)} noValidate>
                <div className="retro-form-row">
                  <label htmlFor="reset-password" className="retro-label">
                    New Password
                  </label>
                  <input
                    id="reset-password"
                    name="newPassword"
                    type="password"
                    required
                    minLength={15}
                    maxLength={128}
                    autoComplete="new-password"
                    aria-describedby="reset-password-help"
                    className="retro-input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <p id="reset-password-help" className="retro-help">
                    Minimum 15 characters (up to 128).
                  </p>
                </div>

                <div className="retro-form-row">
                  <label htmlFor="reset-password-confirm" className="retro-label">
                    Confirm New Password
                  </label>
                  <input
                    id="reset-password-confirm"
                    name="newPasswordConfirmation"
                    type="password"
                    required
                    minLength={15}
                    maxLength={128}
                    autoComplete="new-password"
                    className="retro-input"
                    value={newPasswordConfirmation}
                    onChange={(e) => setNewPasswordConfirmation(e.target.value)}
                  />
                </div>

                <div className="retro-actions">
                  <button type="submit" className="retro-btn retro-btn-primary">
                    Reset Password
                  </button>
                  <Link href="/login">Cancel</Link>
                </div>
              </form>
            </div>
          ) : null}

          {state === "submitting" ? (
            <p role="status" aria-live="polite" style={{ margin: 0 }}>
              Updating your password and revoking all existing sessions...
            </p>
          ) : null}

          {state === "success" ? (
            <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
              <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>Password Updated</h2>
              <p style={{ margin: "0 0 8px" }}>
                Your password has been reset and all existing sessions have been signed out. For
                security, you are not automatically logged in.
              </p>
              <p style={{ margin: 0 }}>
                <Link href="/login" className="retro-btn retro-btn-primary">
                  Sign In with Your New Password
                </Link>
              </p>
            </div>
          ) : null}

          {state === "invalid" ? (
            <div>
              <div className="retro-alert retro-alert-error" role="alert">
                <strong>Password reset failed.</strong>{" "}
                {errorMessage ?? "This reset token is invalid, expired, or has already been used."}
              </div>
              <div className="retro-actions">
                <Link href="/forgot-password" className="retro-btn retro-btn-primary">
                  Request a New Reset Link
                </Link>
                <Link href="/login">Back to Sign In</Link>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <RetroChrome activeSection="login">
      <Suspense
        fallback={
          <div className="retro-panel">
            <div className="retro-panel-body">Loading password reset page...</div>
          </div>
        }
      >
        <ResetPasswordInner />
      </Suspense>
    </RetroChrome>
  );
}
