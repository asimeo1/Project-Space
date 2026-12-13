"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { RestrictedStatePanel } from "../../components/RestrictedStatePanel";
import { RetroChrome } from "../../components/RetroChrome";
import {
  authApiRequest,
  mapAuthErrorToRestrictedState,
  type AuthSessionResponse,
  type RestrictedAccountStateKind,
} from "../../lib/auth-api";

const LOCAL_POLICY_VERSION = "2026-12-01";

function RegisterForm() {
  const searchParams = useSearchParams();
  const inviteFromQuery = useMemo(() => {
    const raw = searchParams.get("invite")?.trim() ?? "";
    return raw.length >= 32 && raw.length <= 128 ? raw : "";
  }, [searchParams]);

  const [publicRegistrationEnabled, setPublicRegistrationEnabled] = useState<boolean | null>(null);
  const [inviteOnlyEnabled, setInviteOnlyEnabled] = useState(false);
  const [inviteToken, setInviteToken] = useState(inviteFromQuery);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [acceptPolicies, setAcceptPolicies] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [restrictedState, setRestrictedState] = useState<RestrictedAccountStateKind | null>(null);
  const [registered, setRegistered] = useState(false);

  const registrationAvailable =
    publicRegistrationEnabled === true || (inviteOnlyEnabled && inviteToken.length >= 32);

  useEffect(() => {
    setInviteToken(inviteFromQuery);
  }, [inviteFromQuery]);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setPublicRegistrationEnabled(res.data.publicRegistrationEnabled);
        setInviteOnlyEnabled(Boolean(res.data.inviteOnlyRegistrationEnabled));
      } else {
        setPublicRegistrationEnabled(false);
        setInviteOnlyEnabled(false);
      }
    });
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setRestrictedState(null);

    if (Array.from(password).length < 15) {
      setErrorMessage("Password must be at least 15 characters long.");
      return;
    }
    if (password !== passwordConfirmation) {
      setErrorMessage("Password confirmation does not match.");
      return;
    }
    if (!acceptPolicies) {
      setErrorMessage(
        "You must accept the Terms of Service, Privacy Policy, and Community Standards.",
      );
      return;
    }

    setSubmitting(true);
    const res = await authApiRequest<{ registered: true; message: string }>("/register", {
      method: "POST",
      body: {
        username: username.trim(),
        displayName: displayName.trim() || undefined,
        email: email.trim(),
        password,
        passwordConfirmation,
        dateOfBirth,
        acceptedTermsVersion: LOCAL_POLICY_VERSION,
        acceptedPrivacyVersion: LOCAL_POLICY_VERSION,
        acceptedCommunityRulesVersion: LOCAL_POLICY_VERSION,
        antiBotToken: `local-pass-web-${Date.now()}`,
        ...(inviteToken ? { inviteToken } : {}),
      },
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

    setPassword("");
    setPasswordConfirmation("");
    setRegistered(true);
  }

  return (
    <RetroChrome activeSection="register">
      <div style={{ maxWidth: "560px", margin: "0 auto" }}>
        <section className="retro-panel">
          <div className="retro-panel-header">Create an Account</div>
          <div className="retro-panel-body">
            {publicRegistrationEnabled === null ? (
              <p role="status" aria-live="polite" style={{ margin: 0 }}>
                Checking registration availability...
              </p>
            ) : !registrationAvailable ? (
              <>
                <RestrictedStatePanel state="registration_disabled" />
                {inviteOnlyEnabled ? (
                  <p style={{ marginTop: "12px" }}>
                    Invite-only registration is enabled. Open your invitation link or paste a token
                    below, then refresh this form. <Link href="/invite">Invitation help</Link>
                  </p>
                ) : null}
                {inviteOnlyEnabled ? (
                  <div className="retro-form-row" style={{ marginTop: "12px" }}>
                    <label htmlFor="reg-invite" className="retro-label">
                      Invitation token
                    </label>
                    <input
                      id="reg-invite"
                      name="inviteToken"
                      type="text"
                      autoComplete="off"
                      value={inviteToken}
                      onChange={(e) => setInviteToken(e.target.value.trim())}
                      minLength={32}
                      maxLength={128}
                    />
                  </div>
                ) : null}
              </>
            ) : registered ? (
              <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
                <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>
                  Account Created — Email Verification Required
                </h2>
                <p style={{ margin: "0 0 8px" }}>
                  Your account has been created in <code>pending_verification</code> state and a
                  verification email has been queued. You must verify your email address before
                  signing in.
                </p>
                <p style={{ margin: 0 }}>
                  <Link href="/verify-email">Go to Email Verification</Link> ·{" "}
                  <Link href="/login">Sign In</Link>
                </p>
              </div>
            ) : (
              <>
                {restrictedState ? <RestrictedStatePanel state={restrictedState} /> : null}
                {errorMessage ? (
                  <div className="retro-alert retro-alert-error" role="alert">
                    {errorMessage}
                  </div>
                ) : null}

                <form onSubmit={(e) => void handleSubmit(e)} noValidate>
                  <div className="retro-form-row">
                    <label htmlFor="reg-username" className="retro-label">
                      Username
                    </label>
                    <input
                      id="reg-username"
                      name="username"
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      autoComplete="username"
                      aria-describedby="reg-username-help"
                      className="retro-input"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      disabled={submitting}
                    />
                    <p id="reg-username-help" className="retro-help">
                      3–32 ASCII letters, numbers, and underscores only.
                    </p>
                  </div>

                  <div className="retro-form-row">
                    <label htmlFor="reg-display-name" className="retro-label">
                      Display Name (optional)
                    </label>
                    <input
                      id="reg-display-name"
                      name="displayName"
                      type="text"
                      maxLength={50}
                      className="retro-input"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      disabled={submitting}
                    />
                  </div>

                  <div className="retro-form-row">
                    <label htmlFor="reg-email" className="retro-label">
                      Email Address
                    </label>
                    <input
                      id="reg-email"
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      maxLength={254}
                      className="retro-input"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={submitting}
                    />
                  </div>

                  <div className="retro-form-row">
                    <label htmlFor="reg-dob" className="retro-label">
                      Date of Birth
                    </label>
                    <input
                      id="reg-dob"
                      name="dateOfBirth"
                      type="date"
                      required
                      aria-describedby="reg-dob-help"
                      className="retro-input"
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      disabled={submitting}
                    />
                    <p id="reg-dob-help" className="retro-help">
                      This platform is 16+. Your date of birth is self-declared and is not verified
                      at registration. Adult features (payments, certain messaging, showcases, and
                      verified-only capabilities) stay locked until a future verified age-assurance
                      path is available — declaring an adult birthday does not unlock them.
                    </p>
                  </div>

                  <div className="retro-form-row">
                    <label htmlFor="reg-password" className="retro-label">
                      Password
                    </label>
                    <input
                      id="reg-password"
                      name="password"
                      type="password"
                      required
                      minLength={15}
                      maxLength={128}
                      autoComplete="new-password"
                      aria-describedby="reg-password-help"
                      className="retro-input"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={submitting}
                    />
                    <p id="reg-password-help" className="retro-help">
                      Minimum 15 characters (up to 128). Passphrases with spaces are encouraged.
                    </p>
                  </div>

                  <div className="retro-form-row">
                    <label htmlFor="reg-password-confirm" className="retro-label">
                      Confirm Password
                    </label>
                    <input
                      id="reg-password-confirm"
                      name="passwordConfirmation"
                      type="password"
                      required
                      minLength={15}
                      maxLength={128}
                      autoComplete="new-password"
                      className="retro-input"
                      value={passwordConfirmation}
                      onChange={(e) => setPasswordConfirmation(e.target.value)}
                      disabled={submitting}
                    />
                  </div>

                  <div className="retro-form-row">
                    <label style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                      <input
                        id="reg-policies"
                        type="checkbox"
                        checked={acceptPolicies}
                        onChange={(e) => setAcceptPolicies(e.target.checked)}
                        disabled={submitting}
                      />
                      <span>
                        I accept the active Terms of Service, Privacy Policy, and Community
                        Standards ({LOCAL_POLICY_VERSION}).
                      </span>
                    </label>
                  </div>

                  <div className="retro-actions">
                    <button
                      type="submit"
                      className="retro-btn retro-btn-primary"
                      disabled={submitting}
                    >
                      {submitting ? "Creating account..." : "Create Account"}
                    </button>
                    <Link href="/login">Already have an account? Sign In</Link>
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

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <RetroChrome activeSection="register">
          <p role="status">Loading registration…</p>
        </RetroChrome>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
