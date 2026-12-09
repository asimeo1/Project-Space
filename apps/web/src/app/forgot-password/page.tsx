"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { RetroChrome } from "../../components/RetroChrome";
import { authApiRequest } from "../../lib/auth-api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);

    if (!email.trim()) {
      setErrorMessage("Please enter your primary email address.");
      return;
    }

    setSubmitting(true);
    const res = await authApiRequest<{ accepted: true; message: string }>("/password/forgot", {
      method: "POST",
      body: {
        email: email.trim(),
        antiBotToken: `local-pass-web-${Date.now()}`,
      },
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMessage(res.error.message);
      return;
    }

    setSubmitted(true);
  }

  return (
    <RetroChrome activeSection="login">
      <div style={{ maxWidth: "500px", margin: "0 auto" }}>
        <section className="retro-panel">
          <div className="retro-panel-header">Password Recovery</div>
          <div className="retro-panel-body">
            {submitted ? (
              <div className="retro-alert retro-alert-info" role="status" aria-live="polite">
                <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>Request Received</h2>
                <p style={{ margin: "0 0 8px" }}>
                  If an eligible account matches the details provided, a single-use password reset
                  link has been queued. Reset links expire after 30 minutes.
                </p>
                <p style={{ margin: 0 }}>
                  <Link href="/login">Return to Sign In</Link> ·{" "}
                  <Link href="/reset-password">Enter a reset token</Link>
                </p>
              </div>
            ) : (
              <>
                <p style={{ margin: "0 0 10px" }}>
                  Enter your primary email address. For account privacy, the response does not
                  confirm whether an account exists.
                </p>

                {errorMessage ? (
                  <div className="retro-alert retro-alert-error" role="alert">
                    {errorMessage}
                  </div>
                ) : null}

                <form onSubmit={(e) => void handleSubmit(e)} noValidate>
                  <div className="retro-form-row">
                    <label htmlFor="forgot-email" className="retro-label">
                      Primary Email Address
                    </label>
                    <input
                      id="forgot-email"
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      autoComplete="email"
                      className="retro-input"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="retro-actions">
                    <button
                      type="submit"
                      className="retro-btn retro-btn-primary"
                      disabled={submitting}
                    >
                      {submitting ? "Submitting..." : "Send Password Reset Instructions"}
                    </button>
                    <Link href="/login">Back to Sign In</Link>
                  </div>
                </form>
              </>
            )}
          </div>
        </section>
      </div>
    </RetroChrome>
  );
}
