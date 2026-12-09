"use client";

import Link from "next/link";
import { RetroChrome } from "../../../components/RetroChrome";

/**
 * Dedicated informational route for `/mfa/challenge`.
 * MFA challenge tokens are short-lived, single-use, and NEVER passed in URLs or browser storage;
 * challenges are initiated directly from `/login` and completed in-memory.
 */
export default function MfaChallengePage() {
  return (
    <RetroChrome activeSection="login">
      <section className="retro-panel">
        <div className="retro-panel-header">Multi-Factor Authentication Challenge</div>
        <div className="retro-panel-body">
          <div className="retro-alert retro-alert-info" role="status">
            For security, MFA challenge tokens are short-lived and never placed in browser URLs or
            persistent storage. Start from the Sign In page to receive and complete a fresh TOTP or
            recovery-code challenge.
          </div>
          <div className="retro-actions">
            <Link href="/login" className="retro-btn retro-btn-primary">
              Proceed to Sign In
            </Link>
            <Link href="/account/security" className="retro-btn">
              Account Security
            </Link>
          </div>
        </div>
      </section>
    </RetroChrome>
  );
}
