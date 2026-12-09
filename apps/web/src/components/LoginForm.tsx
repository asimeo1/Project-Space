"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  authApiRequest,
  mapAuthErrorToRestrictedState,
  sanitizeClientRedirectPath,
  type AuthSessionResponse,
  type LoginEndpointResponse,
  type LoginMfaChallengeResponse,
  type RestrictedAccountStateKind,
} from "../lib/auth-api";
import { MfaFlowPanel } from "./MfaFlowPanel";
import { RestrictedStatePanel } from "./RestrictedStatePanel";

interface LoginFormProps {
  compact?: boolean;
  redirectTo?: string;
  onSuccess?: (session: AuthSessionResponse) => void;
}

export function LoginForm({
  compact = false,
  redirectTo = "/account/security",
  onSuccess,
}: LoginFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [restrictedState, setRestrictedState] = useState<RestrictedAccountStateKind | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<LoginMfaChallengeResponse | null>(null);

  const idPrefix = compact ? "compact-login" : "page-login";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setRestrictedState(null);

    if (!identifier.trim() || !password) {
      setErrorMessage("Please enter both your username or email and your password.");
      return;
    }

    setSubmitting(true);
    const safeTarget = sanitizeClientRedirectPath(redirectTo, "/account/security");
    const result = await authApiRequest<LoginEndpointResponse>("/login", {
      method: "POST",
      body: {
        identifier: identifier.trim(),
        password,
        redirectTo: safeTarget,
      },
    });
    setSubmitting(false);

    if (!result.ok) {
      const mappedRestricted = mapAuthErrorToRestrictedState(result.error.code);
      if (mappedRestricted) {
        setRestrictedState(mappedRestricted);
        return;
      }
      const retryNote =
        result.error.retryAfterSeconds !== undefined
          ? ` Please wait ${result.error.retryAfterSeconds} seconds before trying again.`
          : "";
      setErrorMessage(`${result.error.message}${retryNote}`);
      return;
    }

    setPassword("");

    if ("mfaRequired" in result.data && result.data.mfaRequired === true) {
      setMfaChallenge(result.data);
      return;
    }

    if (onSuccess) {
      onSuccess(result.data);
      return;
    }

    const nextPath = sanitizeClientRedirectPath(
      result.data.redirectTo ?? safeTarget,
      "/account/security",
    );
    router.push(nextPath);
  }

  if (mfaChallenge) {
    return (
      <MfaFlowPanel
        mode={
          mfaChallenge.mfaState === "enrollment_required" ? "challenge_enroll" : "challenge_verify"
        }
        challengeToken={mfaChallenge.challengeToken}
        challengeExpiresAt={mfaChallenge.expiresAt}
        onCancel={() => {
          setMfaChallenge(null);
          setErrorMessage(null);
        }}
        onAuthenticated={(sessionData, target) => {
          setMfaChallenge(null);
          if (onSuccess) {
            onSuccess(sessionData);
            return;
          }
          const nextPath = sanitizeClientRedirectPath(
            target ?? mfaChallenge.redirectTo,
            "/account/security",
          );
          router.push(nextPath);
        }}
      />
    );
  }

  return (
    <div>
      {restrictedState ? <RestrictedStatePanel state={restrictedState} /> : null}
      {errorMessage ? (
        <div className="retro-alert retro-alert-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate>
        <div className="retro-form-row">
          <label htmlFor={`${idPrefix}-identifier`} className="retro-label">
            Username or Email
          </label>
          <input
            id={`${idPrefix}-identifier`}
            name="identifier"
            type="text"
            autoComplete="username"
            required
            maxLength={254}
            className="retro-input"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="retro-form-row">
          <label htmlFor={`${idPrefix}-password`} className="retro-label">
            Password
          </label>
          <input
            id={`${idPrefix}-password`}
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
            className="retro-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="retro-actions">
          <button type="submit" className="retro-btn retro-btn-primary" disabled={submitting}>
            {submitting ? "Signing in..." : "Sign In"}
          </button>
          <Link href="/forgot-password" style={{ fontSize: "12px" }}>
            Forgot password?
          </Link>
        </div>
      </form>
    </div>
  );
}
