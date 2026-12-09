"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { MfaFlowPanel } from "../../../components/MfaFlowPanel";
import { MfaRecoveryCodesPanel } from "../../../components/MfaRecoveryCodesPanel";
import { RetroChrome } from "../../../components/RetroChrome";
import {
  authApiRequest,
  type AccountSecurityOverview,
  type ActiveSessionView,
  type AuthSessionResponse,
  type MfaRegenerateRecoveryCodesResponse,
  type MfaStatusResponse,
} from "../../../lib/auth-api";

function AccountSecurityInner() {
  const searchParams = useSearchParams();
  const confirmEmailTokenParam = searchParams.get("confirmEmailToken")?.trim() ?? "";

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [overview, setOverview] = useState<AccountSecurityOverview | null>(null);
  const [mfaStatus, setMfaStatus] = useState<MfaStatusResponse | null>(null);
  const [sessions, setSessions] = useState<ActiveSessionView[]>([]);
  const [loading, setLoading] = useState(true);

  const [showEnrollMfa, setShowEnrollMfa] = useState(false);
  const [regenPassword, setRegenPassword] = useState("");
  const [regenTotpCode, setRegenTotpCode] = useState("");
  const [regenSubmitting, setRegenSubmitting] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [regeneratedCodes, setRegeneratedCodes] = useState<string[] | null>(null);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpSubmitting, setStepUpSubmitting] = useState(false);
  const [stepUpMessage, setStepUpMessage] = useState<string | null>(null);
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  const [confirmToken, setConfirmToken] = useState(confirmEmailTokenParam);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  // Immediately scrub sensitive email-change token from the browser URL bar & history.
  useEffect(() => {
    if (confirmEmailTokenParam && typeof window !== "undefined") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [confirmEmailTokenParam]);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState("");
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);

  const [emailChangeCurrentPassword, setEmailChangeCurrentPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSubmitting, setEmailSubmitting] = useState(false);

  const [sessionActionMsg, setSessionActionMsg] = useState<string | null>(null);
  const [sessionActionErr, setSessionActionErr] = useState<string | null>(null);

  const loadAccountState = useCallback(async () => {
    setLoading(true);
    const sessionRes = await authApiRequest<AuthSessionResponse>("/session");
    if (!sessionRes.ok || !sessionRes.data.authenticated) {
      setSession(sessionRes.ok ? sessionRes.data : null);
      setOverview(null);
      setMfaStatus(null);
      setSessions([]);
      setLoading(false);
      return;
    }

    setSession(sessionRes.data);
    const [overviewRes, sessionsRes, mfaRes] = await Promise.all([
      authApiRequest<AccountSecurityOverview>("/account/security"),
      authApiRequest<{ sessions: ActiveSessionView[] }>("/sessions"),
      authApiRequest<MfaStatusResponse>("/mfa/status"),
    ]);

    if (overviewRes.ok) {
      setOverview(overviewRes.data);
    }
    if (sessionsRes.ok) {
      setSessions(sessionsRes.data.sessions);
    }
    if (mfaRes.ok) {
      setMfaStatus(mfaRes.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAccountState();
  }, [loadAccountState]);

  async function handleConfirmEmailChange(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setConfirmError(null);
    setConfirmMessage(null);
    if (!confirmToken.trim()) {
      setConfirmError("Enter an email change confirmation token.");
      return;
    }

    setConfirmSubmitting(true);
    const res = await authApiRequest<{ emailChanged: true; primaryEmailMasked: string }>(
      "/email/change/confirm",
      {
        method: "POST",
        body: { token: confirmToken.trim() },
      },
    );
    setConfirmSubmitting(false);

    if (!res.ok) {
      setConfirmError(res.error.message);
      return;
    }

    setConfirmToken("");
    setConfirmMessage(
      `Your primary email address has been updated to ${res.data.primaryEmailMasked}.`,
    );
    await loadAccountState();
  }

  async function handleChangePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordStatus(null);

    if (Array.from(newPassword).length < 15) {
      setPasswordError("New password must be at least 15 characters long.");
      return;
    }
    if (newPassword !== newPasswordConfirmation) {
      setPasswordError("New password confirmation does not match.");
      return;
    }

    setPasswordSubmitting(true);
    const res = await authApiRequest<{
      passwordChanged: true;
      otherSessionsRevoked: number;
      csrfToken: string;
    }>("/password/change", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
      body: {
        currentPassword,
        newPassword,
        newPasswordConfirmation,
      },
    });
    setPasswordSubmitting(false);

    setCurrentPassword("");
    setNewPassword("");
    setNewPasswordConfirmation("");

    if (!res.ok) {
      setPasswordError(res.error.message);
      return;
    }

    if (session) {
      setSession({ ...session, csrfToken: res.data.csrfToken });
    }
    setPasswordStatus(
      `Password updated and current session rotated (${res.data.otherSessionsRevoked} other session(s) signed out).`,
    );
    await loadAccountState();
  }

  async function handleRequestEmailChange(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEmailError(null);
    setEmailStatus(null);

    setEmailSubmitting(true);
    const res = await authApiRequest<{
      pendingEmailMasked: string;
      confirmationEmailQueued: true;
      currentEmailNotified: true;
    }>("/email/change", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
      body: {
        currentPassword: emailChangeCurrentPassword,
        newEmail: newEmail.trim(),
      },
    });
    setEmailSubmitting(false);
    setEmailChangeCurrentPassword("");

    if (!res.ok) {
      setEmailError(res.error.message);
      return;
    }

    setNewEmail("");
    setEmailStatus(
      `Confirmation link queued for ${res.data.pendingEmailMasked} and a security alert was queued for your current primary email.`,
    );
    await loadAccountState();
  }

  async function handleRevokeSession(sessionId: string) {
    setSessionActionErr(null);
    setSessionActionMsg(null);
    const res = await authApiRequest<{ revoked: boolean; revokedCurrentSession: boolean }>(
      `/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: "DELETE",
        csrfToken: session?.csrfToken ?? null,
      },
    );
    if (!res.ok) {
      setSessionActionErr(res.error.message);
      return;
    }
    setSessionActionMsg("Selected session has been revoked.");
    await loadAccountState();
  }

  async function handleLogoutAll() {
    setSessionActionErr(null);
    setSessionActionMsg(null);
    const res = await authApiRequest<{ revokedCount: number }>("/logout-all", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
    });
    if (!res.ok) {
      setSessionActionErr(res.error.message);
      return;
    }
    setSessionActionMsg(`Signed out all ${res.data.revokedCount} active session(s).`);
    await loadAccountState();
  }

  async function handleRegenerateRecoveryCodes(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setRegenError(null);
    setRegeneratedCodes(null);

    const cleanCode = regenTotpCode.replaceAll(/[\s-]+/g, "");
    if (!regenPassword || !/^\d{6}$/.test(cleanCode)) {
      setRegenError("Enter your current password and a live 6-digit authenticator code.");
      return;
    }

    setRegenSubmitting(true);
    const res = await authApiRequest<MfaRegenerateRecoveryCodesResponse>(
      "/mfa/recovery-codes/regenerate",
      {
        method: "POST",
        csrfToken: session?.csrfToken ?? null,
        body: {
          currentPassword: regenPassword,
          totpCode: cleanCode,
        },
      },
    );
    setRegenSubmitting(false);
    setRegenPassword("");
    setRegenTotpCode("");

    if (!res.ok) {
      setRegenError(res.error.message);
      return;
    }

    if (session) {
      setSession({ ...session, csrfToken: res.data.csrfToken });
    }
    setRegeneratedCodes(res.data.recoveryCodes);
    await loadAccountState();
  }

  async function handleStepUpVerify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStepUpError(null);
    setStepUpMessage(null);

    const cleanCode = stepUpCode.replaceAll(/[\s-]+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      setStepUpError("Enter a valid 6-digit authenticator code.");
      return;
    }

    setStepUpSubmitting(true);
    const res = await authApiRequest<{ steppedUp: true; lastStepUpAt: string }>("/mfa/step-up", {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
      body: { code: cleanCode },
    });
    setStepUpSubmitting(false);
    setStepUpCode("");

    if (!res.ok) {
      setStepUpError(res.error.message);
      return;
    }

    setStepUpMessage(
      `Step-up MFA verification recorded at ${new Date(res.data.lastStepUpAt).toLocaleTimeString()}.`,
    );
    await loadAccountState();
  }

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {confirmToken || confirmMessage || confirmError ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Confirm Pending Email Change</div>
          <div className="retro-panel-body">
            {confirmError ? (
              <div className="retro-alert retro-alert-error" role="alert">
                {confirmError}
              </div>
            ) : null}
            {confirmMessage ? (
              <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
                {confirmMessage}
              </div>
            ) : null}
            {confirmToken ? (
              <form onSubmit={(e) => void handleConfirmEmailChange(e)} noValidate>
                <p style={{ margin: "0 0 8px" }}>
                  Confirm your new primary email address by submitting this POST request.
                </p>
                <div className="retro-form-row">
                  <label htmlFor="confirm-email-token" className="retro-label">
                    Confirmation Token
                  </label>
                  <input
                    id="confirm-email-token"
                    type="text"
                    className="retro-input"
                    value={confirmToken}
                    onChange={(e) => setConfirmToken(e.target.value)}
                    disabled={confirmSubmitting}
                  />
                </div>
                <button
                  type="submit"
                  className="retro-btn retro-btn-primary"
                  disabled={confirmSubmitting}
                >
                  {confirmSubmitting ? "Confirming..." : "Confirm New Email Address"}
                </button>
              </form>
            ) : null}
          </div>
        </section>
      ) : null}

      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body">
            <p role="status" aria-live="polite" style={{ margin: 0 }}>
              Loading account security overview...
            </p>
          </div>
        </section>
      ) : !session?.authenticated || !session.account ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Sign In Required</div>
          <div className="retro-panel-body">
            <p style={{ margin: "0 0 10px" }}>
              You must be signed in to view account security settings and manage active sessions.
            </p>
            <Link
              href="/login?redirectTo=/account/security"
              className="retro-btn retro-btn-primary"
            >
              Sign In
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="retro-panel">
            <div className="retro-panel-header">Account Security Overview</div>
            <div className="retro-panel-body">
              <table className="retro-table">
                <tbody>
                  <tr>
                    <th scope="row" style={{ width: "220px" }}>
                      Account
                    </th>
                    <td>
                      <strong>{session.account.displayName}</strong> (
                      <code>@{session.account.username}</code>)
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Primary Email</th>
                    <td>
                      {overview ? (
                        <>
                          <code>{overview.primaryEmailMasked}</code>{" "}
                          <span className="retro-badge">
                            {overview.emailVerified ? "verified" : "unverified"}
                          </span>
                        </>
                      ) : (
                        "Loading..."
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Pending Email Change</th>
                    <td>
                      {overview?.pendingEmailMasked ? (
                        <code>{overview.pendingEmailMasked}</code>
                      ) : (
                        "None"
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Password Last Updated</th>
                    <td>
                      {overview?.passwordChangedAt
                        ? new Date(overview.passwordChangedAt).toLocaleString()
                        : "Recorded"}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Active Sessions</th>
                    <td>{overview?.activeSessionCount ?? sessions.length}</td>
                  </tr>
                  <tr>
                    <th scope="row">Multi-Factor Authentication</th>
                    <td>
                      <span className="retro-badge">
                        {mfaStatus?.enrolled || overview?.mfaEnabled
                          ? "enabled (TOTP)"
                          : mfaStatus?.required
                            ? "mandatory enrolment required"
                            : "not enrolled"}
                      </span>{" "}
                      {mfaStatus?.enrolled ? (
                        <span className="retro-muted" style={{ fontSize: "12px" }}>
                          ({mfaStatus.remainingRecoveryCodes} recovery code(s) remaining)
                        </span>
                      ) : null}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Session Privilege Tier</th>
                    <td>
                      <span className="retro-badge">{session.sessionPrivilegeTier ?? "user"}</span>{" "}
                      {session.mfaVerifiedAt ? (
                        <span className="retro-muted" style={{ fontSize: "12px" }}>
                          MFA verified at {new Date(session.mfaVerifiedAt).toLocaleString()}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="retro-panel">
            <div className="retro-panel-header">
              Multi-Factor Authentication (Authenticator App &amp; Recovery Codes)
            </div>
            <div className="retro-panel-body">
              {regeneratedCodes ? (
                <MfaRecoveryCodesPanel
                  recoveryCodes={regeneratedCodes}
                  heading="New Single-Use Recovery Codes Issued (Previous Codes Invalidated)"
                  continueLabel="I Have Saved These New Codes"
                  onContinue={() => setRegeneratedCodes(null)}
                />
              ) : null}

              {!mfaStatus?.enrolled ? (
                showEnrollMfa ? (
                  <MfaFlowPanel
                    mode="session_enroll"
                    csrfToken={session.csrfToken}
                    onCancel={() => setShowEnrollMfa(false)}
                    onEnrollmentFinished={() => {
                      setShowEnrollMfa(false);
                      void loadAccountState();
                    }}
                  />
                ) : (
                  <div>
                    <p style={{ margin: "0 0 10px" }}>
                      Protect your account with an authenticator app (TOTP) and 10 single-use
                      recovery codes. Staff accounts are required to keep MFA active at all times.
                    </p>
                    <div className="retro-actions">
                      <button
                        type="button"
                        className="retro-btn retro-btn-primary"
                        onClick={() => setShowEnrollMfa(true)}
                      >
                        Set Up Authenticator App (TOTP)
                      </button>
                      <Link href="/mfa/enroll" className="retro-btn">
                        Open Dedicated Enrolment Page
                      </Link>
                    </div>
                  </div>
                )
              ) : (
                <div style={{ display: "grid", gap: "12px" }}>
                  <p style={{ margin: 0 }}>
                    Active authenticator:{" "}
                    <strong>{mfaStatus.activeFactor?.label ?? "Authenticator App"}</strong>{" "}
                    {mfaStatus.activeFactor?.keyVersion ? (
                      <span className="retro-muted">
                        (key version <code>{mfaStatus.activeFactor.keyVersion}</code>)
                      </span>
                    ) : null}{" "}
                    — <strong>{mfaStatus.remainingRecoveryCodes}</strong> unused recovery code(s)
                    remaining.
                  </p>

                  <div className="retro-two-col">
                    <form onSubmit={(e) => void handleRegenerateRecoveryCodes(e)} noValidate>
                      <h3 style={{ margin: "0 0 8px", fontSize: "13px" }}>
                        Regenerate Single-Use Recovery Codes
                      </h3>
                      <p className="retro-muted" style={{ margin: "0 0 8px", fontSize: "12px" }}>
                        Invalidates all previous recovery codes, revokes other active sessions, and
                        rotates your current session.
                      </p>
                      {regenError ? (
                        <div className="retro-alert retro-alert-error" role="alert">
                          {regenError}
                        </div>
                      ) : null}
                      <div className="retro-form-row">
                        <label htmlFor="mfa-regen-pass" className="retro-label">
                          Current Password
                        </label>
                        <input
                          id="mfa-regen-pass"
                          type="password"
                          autoComplete="current-password"
                          className="retro-input"
                          value={regenPassword}
                          onChange={(e) => setRegenPassword(e.target.value)}
                          disabled={regenSubmitting}
                        />
                      </div>
                      <div className="retro-form-row">
                        <label htmlFor="mfa-regen-totp" className="retro-label">
                          Live 6-Digit Authenticator Code
                        </label>
                        <input
                          id="mfa-regen-totp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="123456"
                          maxLength={8}
                          className="retro-input"
                          value={regenTotpCode}
                          onChange={(e) => setRegenTotpCode(e.target.value)}
                          disabled={regenSubmitting}
                        />
                      </div>
                      <button
                        type="submit"
                        className="retro-btn retro-btn-primary"
                        disabled={regenSubmitting}
                      >
                        {regenSubmitting ? "Regenerating..." : "Regenerate Recovery Codes"}
                      </button>
                    </form>

                    <form onSubmit={(e) => void handleStepUpVerify(e)} noValidate>
                      <h3 style={{ margin: "0 0 8px", fontSize: "13px" }}>
                        Step-Up MFA Verification
                      </h3>
                      <p className="retro-muted" style={{ margin: "0 0 8px", fontSize: "12px" }}>
                        Refresh your short-lived step-up verification window before sensitive staff
                        or security operations.
                        {mfaStatus.lastStepUpAt ? (
                          <>
                            {" "}
                            Last verified:{" "}
                            <code>{new Date(mfaStatus.lastStepUpAt).toLocaleTimeString()}</code>.
                          </>
                        ) : null}
                      </p>
                      {stepUpError ? (
                        <div className="retro-alert retro-alert-error" role="alert">
                          {stepUpError}
                        </div>
                      ) : null}
                      {stepUpMessage ? (
                        <div
                          className="retro-alert retro-alert-success"
                          role="status"
                          aria-live="polite"
                        >
                          {stepUpMessage}
                        </div>
                      ) : null}
                      <div className="retro-form-row">
                        <label htmlFor="mfa-step-up-code" className="retro-label">
                          6-Digit Authenticator Code
                        </label>
                        <input
                          id="mfa-step-up-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="123456"
                          maxLength={8}
                          className="retro-input"
                          value={stepUpCode}
                          onChange={(e) => setStepUpCode(e.target.value)}
                          disabled={stepUpSubmitting}
                        />
                      </div>
                      <button type="submit" className="retro-btn" disabled={stepUpSubmitting}>
                        {stepUpSubmitting ? "Verifying..." : "Verify Step-Up Code"}
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </section>

          <div className="retro-two-col">
            <section className="retro-panel">
              <div className="retro-panel-header">Change Password</div>
              <div className="retro-panel-body">
                {passwordError ? (
                  <div className="retro-alert retro-alert-error" role="alert">
                    {passwordError}
                  </div>
                ) : null}
                {passwordStatus ? (
                  <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
                    {passwordStatus}
                  </div>
                ) : null}

                <form onSubmit={(e) => void handleChangePassword(e)} noValidate>
                  <div className="retro-form-row">
                    <label htmlFor="sec-cur-pass" className="retro-label">
                      Current Password
                    </label>
                    <input
                      id="sec-cur-pass"
                      type="password"
                      required
                      autoComplete="current-password"
                      className="retro-input"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      disabled={passwordSubmitting}
                    />
                  </div>
                  <div className="retro-form-row">
                    <label htmlFor="sec-new-pass" className="retro-label">
                      New Password (15+ chars)
                    </label>
                    <input
                      id="sec-new-pass"
                      type="password"
                      required
                      minLength={15}
                      maxLength={128}
                      autoComplete="new-password"
                      className="retro-input"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      disabled={passwordSubmitting}
                    />
                  </div>
                  <div className="retro-form-row">
                    <label htmlFor="sec-new-pass-confirm" className="retro-label">
                      Confirm New Password
                    </label>
                    <input
                      id="sec-new-pass-confirm"
                      type="password"
                      required
                      minLength={15}
                      maxLength={128}
                      autoComplete="new-password"
                      className="retro-input"
                      value={newPasswordConfirmation}
                      onChange={(e) => setNewPasswordConfirmation(e.target.value)}
                      disabled={passwordSubmitting}
                    />
                  </div>
                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={passwordSubmitting}
                  >
                    {passwordSubmitting ? "Updating..." : "Update Password"}
                  </button>
                </form>
              </div>
            </section>

            <section className="retro-panel">
              <div className="retro-panel-header">Change Primary Email Address</div>
              <div className="retro-panel-body">
                <p style={{ margin: "0 0 10px" }}>
                  Step 1 sends a confirmation link to your new address and a security alert to your
                  current primary address. Your primary email stays unchanged until confirmed.
                </p>

                {emailError ? (
                  <div className="retro-alert retro-alert-error" role="alert">
                    {emailError}
                  </div>
                ) : null}
                {emailStatus ? (
                  <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
                    {emailStatus}
                  </div>
                ) : null}

                <form onSubmit={(e) => void handleRequestEmailChange(e)} noValidate>
                  <div className="retro-form-row">
                    <label htmlFor="sec-email-pass" className="retro-label">
                      Current Password
                    </label>
                    <input
                      id="sec-email-pass"
                      type="password"
                      required
                      autoComplete="current-password"
                      className="retro-input"
                      value={emailChangeCurrentPassword}
                      onChange={(e) => setEmailChangeCurrentPassword(e.target.value)}
                      disabled={emailSubmitting}
                    />
                  </div>
                  <div className="retro-form-row">
                    <label htmlFor="sec-new-email" className="retro-label">
                      New Email Address
                    </label>
                    <input
                      id="sec-new-email"
                      type="email"
                      required
                      autoComplete="email"
                      maxLength={254}
                      className="retro-input"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      disabled={emailSubmitting}
                    />
                  </div>
                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={emailSubmitting}
                  >
                    {emailSubmitting ? "Sending..." : "Request Email Change"}
                  </button>
                </form>
              </div>
            </section>
          </div>

          <section className="retro-panel">
            <div className="retro-panel-header">Active Sessions</div>
            <div className="retro-panel-body">
              {sessionActionErr ? (
                <div className="retro-alert retro-alert-error" role="alert">
                  {sessionActionErr}
                </div>
              ) : null}
              {sessionActionMsg ? (
                <div className="retro-alert retro-alert-info" role="status" aria-live="polite">
                  {sessionActionMsg}
                </div>
              ) : null}

              <table className="retro-table" aria-label="Active sessions">
                <thead>
                  <tr>
                    <th scope="col">Session</th>
                    <th scope="col">Device</th>
                    <th scope="col">Created</th>
                    <th scope="col">Last Active</th>
                    <th scope="col">Idle Expires</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <code>{item.id.slice(0, 8)}...</code>{" "}
                        {item.isCurrent ? <span className="retro-badge">Current</span> : null}
                      </td>
                      <td>{item.deviceSummary}</td>
                      <td>{new Date(item.createdAt).toLocaleString()}</td>
                      <td>{new Date(item.lastSeenAt).toLocaleString()}</td>
                      <td>{new Date(item.idleExpiresAt).toLocaleString()}</td>
                      <td>
                        <button
                          type="button"
                          className="retro-btn"
                          onClick={() => void handleRevokeSession(item.id)}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="retro-actions" style={{ marginTop: "12px" }}>
                <button
                  type="button"
                  className="retro-btn retro-btn-danger"
                  onClick={() => void handleLogoutAll()}
                >
                  Sign Out All Sessions
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default function AccountSecurityPage() {
  return (
    <RetroChrome activeSection="security">
      <Suspense
        fallback={
          <div className="retro-panel">
            <div className="retro-panel-body">Loading account security...</div>
          </div>
        }
      >
        <AccountSecurityInner />
      </Suspense>
    </RetroChrome>
  );
}
