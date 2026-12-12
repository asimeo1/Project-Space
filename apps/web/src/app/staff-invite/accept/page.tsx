"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { RetroChrome } from "../../../components/RetroChrome";
import { acceptStaffInvite, fetchAuthSessionCsrf } from "../../../lib/admin-api";

type UiState = "form" | "submitting" | "accepted" | "error";

/**
 * Staff invitation acceptance. The token is read from the URL fragment (`#token=...`, never sent to
 * servers/logs) or pasted manually, then scrubbed from the address bar. The invitee MUST be signed
 * in as the account that owns the invited, verified email address.
 */
export default function StaffInviteAcceptPage() {
  const [token, setToken] = useState("");
  const [state, setState] = useState<UiState>("form");
  const [message, setMessage] = useState<string | null>(null);
  const [roleKey, setRoleKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const fromHash = params.get("token")?.trim();
    if (fromHash) {
      setToken(fromHash);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage(null);
    if (token.trim().length < 32) {
      setMessage("Paste the complete invitation token.");
      setState("error");
      return;
    }
    setState("submitting");
    try {
      const session = await fetchAuthSessionCsrf();
      if (!session.csrfToken) {
        setMessage("Sign in to the account that received this invitation first.");
        setState("error");
        return;
      }
      const res = await acceptStaffInvite(token.trim(), session.csrfToken);
      setRoleKey(res.roleKey);
      setMessage(res.message);
      setToken("");
      setState("accepted");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "The invitation could not be accepted.");
      setState("error");
    }
  }

  return (
    <RetroChrome activeSection="login">
      <div style={{ maxWidth: "520px", margin: "0 auto" }}>
        <section className="retro-panel">
          <div className="retro-panel-header">Accept Staff Invitation</div>
          <div className="retro-panel-body">
            {state === "accepted" ? (
              <div className="retro-alert retro-alert-success" role="status" aria-live="polite">
                <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>Invitation accepted</h2>
                <p style={{ margin: "0 0 8px" }}>
                  Role <strong>{roleKey}</strong> was granted, but staff access stays{" "}
                  <strong>inactive</strong> until you enrol and verify multi-factor authentication.
                  All of your sessions were signed out.
                </p>
                <p style={{ margin: "0 0 8px" }}>{message}</p>
                <p style={{ margin: 0 }}>
                  <Link href="/login" className="retro-btn retro-btn-primary">
                    Sign In and Enrol MFA
                  </Link>
                </p>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} noValidate>
                <p style={{ margin: "0 0 10px" }}>
                  You must be signed in as the account that owns the invited (verified) email
                  address. Invitations are single-use and expire within 72 hours.
                </p>
                {state === "error" && message ? (
                  <div className="retro-alert retro-alert-error" role="alert">
                    {message}
                  </div>
                ) : null}
                <div className="retro-form-row">
                  <label htmlFor="staff-invite-token" className="retro-label">
                    Invitation Token
                  </label>
                  <input
                    id="staff-invite-token"
                    name="token"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    required
                    className="retro-input"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    disabled={state === "submitting"}
                  />
                </div>
                <div className="retro-actions">
                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={state === "submitting"}
                  >
                    {state === "submitting" ? "Accepting..." : "Accept Invitation"}
                  </button>
                  <Link href="/login">Sign In</Link>
                </div>
              </form>
            )}
          </div>
        </section>
      </div>
    </RetroChrome>
  );
}
