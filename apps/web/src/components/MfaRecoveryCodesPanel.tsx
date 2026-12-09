"use client";

import { useState } from "react";

interface MfaRecoveryCodesPanelProps {
  recoveryCodes: string[];
  heading?: string;
  continueLabel?: string;
  onContinue?: () => void;
}

/**
 * One-time single-use recovery codes presentation panel.
 * Recovery codes are NEVER stored in plaintext on the server and are never written to browser storage.
 */
export function MfaRecoveryCodesPanel({
  recoveryCodes,
  heading = "Save Your Single-Use Recovery Codes Now",
  continueLabel = "I Have Saved These Codes — Continue",
  onContinue,
}: MfaRecoveryCodesPanelProps) {
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  async function handleCopy() {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="retro-panel" aria-live="polite">
      <div className="retro-panel-header">{heading}</div>
      <div className="retro-panel-body">
        <div className="retro-alert retro-alert-warning" role="alert">
          <strong>Shown once only:</strong> Each recovery code works strictly once. The server
          stores only cryptographic digests and cannot display these codes again after you leave
          this panel.
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(140px, 1fr))",
            gap: "6px",
            padding: "10px",
            background: "#fffdf5",
            border: "1px solid #9aa8b8",
            marginBottom: "10px",
          }}
        >
          {recoveryCodes.map((code) => (
            <code
              key={code}
              style={{
                fontSize: "13px",
                fontWeight: 700,
                letterSpacing: "0.06em",
                padding: "3px 6px",
                background: "#eef3f8",
                border: "1px solid #c3cedb",
              }}
            >
              {code}
            </code>
          ))}
        </div>

        <div className="retro-actions" style={{ marginBottom: "10px" }}>
          <button type="button" className="retro-btn" onClick={() => void handleCopy()}>
            {copied ? "Copied to Clipboard" : "Copy All Codes"}
          </button>
        </div>

        {onContinue ? (
          <div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                marginBottom: "10px",
              }}
            >
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              I have stored these single-use recovery codes in a safe offline location.
            </label>
            <button
              type="button"
              className="retro-btn retro-btn-primary"
              disabled={!acknowledged}
              onClick={onContinue}
            >
              {continueLabel}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
