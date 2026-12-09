"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  authApiRequest,
  mapAuthErrorToRestrictedState,
  type AuthSessionResponse,
  type MfaChallengeVerifyResponse,
  type MfaEnrollmentConfirmResponse,
  type MfaEnrollmentStartResponse,
  type RestrictedAccountStateKind,
} from "../lib/auth-api";
import { MfaRecoveryCodesPanel } from "./MfaRecoveryCodesPanel";
import { RestrictedStatePanel } from "./RestrictedStatePanel";

export type MfaFlowMode = "challenge_verify" | "challenge_enroll" | "session_enroll";

interface MfaFlowPanelProps {
  mode: MfaFlowMode;
  challengeToken?: string;
  csrfToken?: string | null;
  challengeExpiresAt?: string;
  onAuthenticated?: (session: AuthSessionResponse, redirectTo?: string) => void;
  onEnrollmentFinished?: () => void;
  onCancel?: () => void;
}

/**
 * Classic retro MFA verification & enrolment widget.
 * Keeps short-lived challenge tokens strictly in React component memory — NEVER in URLs or storage.
 */
export function MfaFlowPanel({
  mode,
  challengeToken,
  csrfToken,
  challengeExpiresAt,
  onAuthenticated,
  onEnrollmentFinished,
  onCancel,
}: MfaFlowPanelProps) {
  // Challenge verification state
  const [method, setMethod] = useState<"totp" | "recovery_code">("totp");
  const [challengeCode, setChallengeCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [restrictedState, setRestrictedState] = useState<RestrictedAccountStateKind | null>(null);

  // Enrolment state
  const [enrollLoading, setEnrollLoading] = useState(false);
  const [enrollData, setEnrollData] = useState<MfaEnrollmentStartResponse | null>(null);
  const [enrollLabel, setEnrollLabel] = useState("Authenticator App");
  const [enrollCode, setEnrollCode] = useState("");
  const [issuedRecoveryCodes, setIssuedRecoveryCodes] = useState<string[] | null>(null);
  const [pendingSession, setPendingSession] = useState<{
    session: AuthSessionResponse;
    redirectTo?: string;
  } | null>(null);

  useEffect(() => {
    if (mode === "challenge_enroll" && challengeToken && !enrollData && !enrollLoading) {
      void startEnrollment();
    }
  }, [mode, challengeToken]);

  async function startEnrollment() {
    setErrorMessage(null);
    setRestrictedState(null);
    setEnrollLoading(true);

    const body: Record<string, unknown> = {
      label: enrollLabel.trim() || "Authenticator App",
    };
    if (mode === "challenge_enroll" && challengeToken) {
      body.challengeToken = challengeToken;
    }

    const res = await authApiRequest<MfaEnrollmentStartResponse>("/mfa/enroll/start", {
      method: "POST",
      csrfToken: mode === "session_enroll" ? csrfToken : null,
      body,
    });
    setEnrollLoading(false);

    if (!res.ok) {
      const mapped = mapAuthErrorToRestrictedState(res.error.code);
      if (mapped) {
        setRestrictedState(mapped);
        return;
      }
      setErrorMessage(res.error.message);
      return;
    }
    setEnrollData(res.data);
  }

  async function handleConfirmEnrollment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setRestrictedState(null);

    if (!enrollData) {
      setErrorMessage("Start MFA enrolment first.");
      return;
    }
    const cleanCode = enrollCode.replaceAll(/[\s-]+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMessage("Enter the 6-digit verification code from your authenticator app.");
      return;
    }

    setSubmitting(true);
    const body: Record<string, unknown> = {
      factorId: enrollData.factorId,
      code: cleanCode,
    };
    if (mode === "challenge_enroll" && challengeToken) {
      body.challengeToken = challengeToken;
    }

    const res = await authApiRequest<MfaEnrollmentConfirmResponse>("/mfa/enroll/confirm", {
      method: "POST",
      csrfToken: mode === "session_enroll" ? csrfToken : null,
      body,
    });
    setSubmitting(false);

    if (!res.ok) {
      const mapped = mapAuthErrorToRestrictedState(res.error.code);
      if (mapped) {
        setRestrictedState(mapped);
        return;
      }
      setErrorMessage(res.error.message);
      return;
    }

    setEnrollCode("");
    setIssuedRecoveryCodes(res.data.recoveryCodes);
    if (res.data.session) {
      setPendingSession({
        session: res.data.session,
        redirectTo: res.data.session.redirectTo,
      });
    }
  }

  async function handleVerifyChallenge(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setRestrictedState(null);

    if (!challengeToken) {
      setErrorMessage("Missing MFA challenge context. Please sign in again.");
      return;
    }

    const trimmed = challengeCode.trim();
    if (!trimmed) {
      setErrorMessage(
        method === "totp"
          ? "Enter the 6-digit code from your authenticator app."
          : "Enter one of your single-use recovery codes.",
      );
      return;
    }

    setSubmitting(true);
    const res = await authApiRequest<MfaChallengeVerifyResponse>("/mfa/challenge/verify", {
      method: "POST",
      body: {
        challengeToken,
        method,
        code: trimmed,
      },
    });
    setSubmitting(false);

    if (!res.ok) {
      const mapped = mapAuthErrorToRestrictedState(res.error.code);
      if (mapped) {
        setRestrictedState(mapped);
        return;
      }
      const retryNote =
        res.error.retryAfterSeconds !== undefined
          ? ` Please wait ${res.error.retryAfterSeconds} seconds before trying again.`
          : "";
      setErrorMessage(`${res.error.message}${retryNote}`);
      return;
    }

    setChallengeCode("");
    if (onAuthenticated) {
      onAuthenticated(res.data, res.data.redirectTo);
    }
  }

  // Step 3: Show one-time recovery codes after successful enrolment confirmation
  if (issuedRecoveryCodes) {
    return (
      <MfaRecoveryCodesPanel
        recoveryCodes={issuedRecoveryCodes}
        heading="Authenticator App Activated — Save Your Recovery Codes"
        onContinue={() => {
          setIssuedRecoveryCodes(null);
          setEnrollData(null);
          if (pendingSession && onAuthenticated) {
            onAuthenticated(pendingSession.session, pendingSession.redirectTo);
            return;
          }
          if (onEnrollmentFinished) {
            onEnrollmentFinished();
          }
        }}
      />
    );
  }

  // Challenge verification flow (TOTP + Single-use recovery code toggle)
  if (mode === "challenge_verify") {
    return (
      <section className="retro-panel">
        <div className="retro-panel-header">
          {method === "totp"
            ? "Two-Step Verification — Authenticator Code"
            : "Two-Step Verification — Single-Use Recovery Code"}
        </div>
        <div className="retro-panel-body">
          <div className="retro-alert retro-alert-info" role="status">
            Password verified. Complete multi-factor authentication to establish your session.
            {challengeExpiresAt ? (
              <>
                {" "}
                Challenge expires at{" "}
                <code>{new Date(challengeExpiresAt).toLocaleTimeString()}</code>.
              </>
            ) : null}
          </div>

          {restrictedState ? <RestrictedStatePanel state={restrictedState} /> : null}
          {errorMessage ? (
            <div className="retro-alert retro-alert-error" role="alert">
              {errorMessage}
            </div>
          ) : null}

          <form onSubmit={(e) => void handleVerifyChallenge(e)} noValidate>
            <div className="retro-form-row">
              <label htmlFor="mfa-challenge-code" className="retro-label">
                {method === "totp" ? "6-Digit Authenticator Code" : "Single-Use Recovery Code"}
              </label>
              <input
                id="mfa-challenge-code"
                name="code"
                type="text"
                inputMode={method === "totp" ? "numeric" : "text"}
                autoComplete="one-time-code"
                placeholder={method === "totp" ? "123456" : "XXXX-XXXX-XXXX"}
                maxLength={method === "totp" ? 8 : 32}
                className="retro-input"
                value={challengeCode}
                onChange={(e) => setChallengeCode(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="retro-actions">
              <button type="submit" className="retro-btn retro-btn-primary" disabled={submitting}>
                {submitting ? "Verifying..." : "Verify & Sign In"}
              </button>
              <button
                type="button"
                className="retro-btn"
                disabled={submitting}
                onClick={() => {
                  setErrorMessage(null);
                  setChallengeCode("");
                  setMethod(method === "totp" ? "recovery_code" : "totp");
                }}
              >
                {method === "totp" ? "Use a Recovery Code Instead" : "Use Authenticator Code"}
              </button>
              {onCancel ? (
                <button
                  type="button"
                  className="retro-btn"
                  disabled={submitting}
                  onClick={onCancel}
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        </div>
      </section>
    );
  }

  // Enrolment flow (both mandatory staff pre-session challenge enrolment & authenticated account enrolment)
  return (
    <section className="retro-panel">
      <div className="retro-panel-header">
        {mode === "challenge_enroll"
          ? "Mandatory Staff MFA Enrolment (Authenticator App)"
          : "Set Up Authenticator App (TOTP MFA)"}
      </div>
      <div className="retro-panel-body">
        {mode === "challenge_enroll" ? (
          <div className="retro-alert retro-alert-warning" role="status">
            Your staff account requires Multi-Factor Authentication before privileged access can be
            granted. Scan the QR code below and confirm a live 6-digit code to activate MFA.
          </div>
        ) : null}

        {restrictedState ? <RestrictedStatePanel state={restrictedState} /> : null}
        {errorMessage ? (
          <div className="retro-alert retro-alert-error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        {!enrollData ? (
          <div>
            <div className="retro-form-row">
              <label htmlFor="mfa-device-label" className="retro-label">
                Authenticator Label
              </label>
              <input
                id="mfa-device-label"
                type="text"
                maxLength={64}
                className="retro-input"
                value={enrollLabel}
                onChange={(e) => setEnrollLabel(e.target.value)}
                disabled={enrollLoading}
              />
            </div>
            <div className="retro-actions">
              <button
                type="button"
                className="retro-btn retro-btn-primary"
                disabled={enrollLoading}
                onClick={() => void startEnrollment()}
              >
                {enrollLoading ? "Generating Secret..." : "Generate Authenticator QR Code"}
              </button>
              {onCancel ? (
                <button
                  type="button"
                  className="retro-btn"
                  disabled={enrollLoading}
                  onClick={onCancel}
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div>
            <p style={{ margin: "0 0 10px" }}>
              <strong>Step 1:</strong> Scan this QR code in your authenticator app (TOTP SHA-1, 6
              digits, 30-second window) or enter the manual key below.
            </p>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "16px",
                alignItems: "flex-start",
                marginBottom: "12px",
                padding: "10px",
                background: "#ffffff",
                border: "1px solid #9aa8b8",
              }}
            >
              <img
                src={enrollData.qrCodeDataUrl}
                alt="Authenticator app TOTP provisioning QR code"
                width={180}
                height={180}
                style={{ border: "1px solid #c3cedb" }}
              />
              <div style={{ flex: "1 1 220px", fontSize: "12px" }}>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>Issuer:</strong> {enrollData.issuer}
                </p>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>Account:</strong> <code>{enrollData.accountLabel}</code>
                </p>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>Manual Entry Key (Base32):</strong>
                </p>
                <code
                  style={{
                    display: "block",
                    wordBreak: "break-all",
                    padding: "6px",
                    background: "#eef3f8",
                    border: "1px solid #c3cedb",
                    marginBottom: "6px",
                  }}
                >
                  {enrollData.manualEntryKey}
                </code>
                <p className="retro-muted" style={{ margin: 0 }}>
                  Encrypted at rest with key version <code>{enrollData.keyVersion}</code>. Factor
                  stays inactive until confirmed below.
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleConfirmEnrollment(e)} noValidate>
              <div className="retro-form-row">
                <label htmlFor="mfa-enroll-confirm-code" className="retro-label">
                  Step 2: Enter 6-Digit Code to Activate MFA
                </label>
                <input
                  id="mfa-enroll-confirm-code"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  maxLength={8}
                  className="retro-input"
                  value={enrollCode}
                  onChange={(e) => setEnrollCode(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="retro-actions">
                <button type="submit" className="retro-btn retro-btn-primary" disabled={submitting}>
                  {submitting ? "Confirming..." : "Confirm & Activate MFA"}
                </button>
                {onCancel ? (
                  <button
                    type="button"
                    className="retro-btn"
                    disabled={submitting}
                    onClick={onCancel}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
