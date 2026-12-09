"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { RetroChrome } from "../../components/RetroChrome";
import { authApiRequest } from "../../lib/auth-api";

type VerifyUiState = "confirm" | "submitting" | "verified" | "invalid" | "resend";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token")?.trim() ?? "";

  const [state, setState] = useState<VerifyUiState>(initialToken ? "confirm" : "resend");
  const [token, setToken] = useState(initialToken);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Immediately scrub sensitive verification token from the browser URL bar & history.
  useEffect(() => {
    if (initialToken && typeof window !== "undefined") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [initialToken]);

  const [resendEmail, setResendEmail] = useState("");
  const [resendSubmitting, setResendSubmitting] = useState(false);
  const [resendDone, setResendDone] = useState(false);

  async function handleConfirmVerification(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    if (!token.trim()) {
      setErrorMessage("A verification token is required.");
      setState("invalid");
      return;
    }

    setState("submitting");
    const res = await authApiRequest<{ verified: true; message: string }>("/email/verify", {
      method: "POST",
      body: { token: token.trim() },
    });

    if (!res.ok) {
      setErrorMessage(res.error.message);
      setState("invalid");
      return;
    }

    setState("verified");
  }

  async function handleResend(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setResendDone(false);

    if (!resendEmail.trim()) {
      setErrorMessage("Enter your email address to request a fresh verification link.");
      return;
    }

    setResendSubmitting(true);
    const res = await authApiRequest<{ accepted: true; message: string }>("/email/resend", {
      method: "POST",
      body: {
        email: resendEmail.trim(),
        antiBotToken: `local-pass-web-${Date.now()}`,
      },
    });
    setResendSubmitting(false);

    if (!res.ok) {
      setErrorMessage(res.error.message);
      return;
    }

    setResendDone(true);
  }

  return (
    <div style={{ maxWidth: "520px", margin: "0 auto" }}>
      <section className="retro-panel">
        <div className="retro-panel-header">Email Address Verification</div>
        <div className="retro-panel-body">
          {state === "confirm" ? (
            <form onSubmit={(e) => void handleConfirmVerification(e)} noValidate>
              <p style={{ margin: "0 0 10px" }}>
                Click the button below to confirm your email verification token. Verification is
                completed via POST so automated email preview scanners cannot consume your link.
              </p>
              <div className="retro-form-row">
                <label htmlFor="verify-token-input" className="retro-label">
                  Verification Token
                </label>
                <input
                  id="verify-token-input"
                  name="token"
                  type="text"
                  required
                  className="retro-input"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </div>
              <div className="retro-actions">
                <button type="submit" className="retro-btn retro-btn-primary">
                  Confirm Email Address
                </button>
                <button
                  type="button"
                  className="retro-btn"
                  onClick={() => {
                    setErrorMessage(null);
                    setState("resend");
                  }}
                >
                  Resend Verification Email
                </button>
              </div>
            </form>
          ) : null}

          {state === "submitting" ? (
            <p role="status" aria-live="polite" style={{ margin: 0 }}>
              Confirming your verification token...
            </p>
          ) : null}

          {state === "verified" ? (
            <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
              <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>Email Verified</h2>
              <p style={{ margin: "0 0 8px" }}>
                Your email address has been verified and your account is now active. You may now
                sign in with your username or email address.
              </p>
              <p style={{ margin: 0 }}>
                <Link href="/login" className="retro-btn retro-btn-primary">
                  Proceed to Sign In
                </Link>
              </p>
            </div>
          ) : null}

          {state === "invalid" ? (
            <div>
              <div className="retro-alert retro-alert-error" role="alert">
                <strong>Verification could not be completed.</strong>{" "}
                {errorMessage ??
                  "The verification link is invalid, expired, or has already been used."}
              </div>
              <div className="retro-actions">
                <button
                  type="button"
                  className="retro-btn retro-btn-primary"
                  onClick={() => {
                    setErrorMessage(null);
                    setState("resend");
                  }}
                >
                  Request a New Verification Link
                </button>
                <Link href="/login">Back to Sign In</Link>
              </div>
            </div>
          ) : null}

          {state === "resend" ? (
            <div>
              <p style={{ margin: "0 0 10px" }}>
                Enter your email address to request a fresh verification link, or paste a token you
                already received.
              </p>

              {errorMessage ? (
                <div className="retro-alert retro-alert-error" role="alert">
                  {errorMessage}
                </div>
              ) : null}

              {resendDone ? (
                <div className="retro-alert retro-alert-info" role="status" aria-live="polite">
                  If an eligible account requires email verification, a new verification message has
                  been queued.
                </div>
              ) : null}

              <form onSubmit={(e) => void handleResend(e)} noValidate>
                <div className="retro-form-row">
                  <label htmlFor="resend-email" className="retro-label">
                    Email Address
                  </label>
                  <input
                    id="resend-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    maxLength={254}
                    className="retro-input"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    disabled={resendSubmitting}
                  />
                </div>
                <div className="retro-actions">
                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={resendSubmitting}
                  >
                    {resendSubmitting ? "Sending..." : "Send Verification Email"}
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => {
                      setErrorMessage(null);
                      setState("confirm");
                    }}
                  >
                    I Already Have a Token
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <RetroChrome activeSection="verify">
      <Suspense
        fallback={
          <div className="retro-panel">
            <div className="retro-panel-body">Loading verification page...</div>
          </div>
        }
      >
        <VerifyEmailInner />
      </Suspense>
    </RetroChrome>
  );
}
