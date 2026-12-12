"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";

export default function PaymentsHelpPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
  }, []);

  return (
    <PublicShell activeNav="about" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 style={{ margin: 0, fontSize: "14px" }}>
            Payment Help, Security Guarantees &amp; FAQ
          </h1>
          <Link href="/account/billing" style={{ fontSize: "11.5px", fontWeight: 700 }}>
            Open Billing Portal &raquo;
          </Link>
        </div>
        <div className="retro-panel-body" style={{ fontSize: "12.5px", lineHeight: 1.6 }}>
          <h2 style={{ fontSize: "13px", marginTop: 0 }}>1. How Payments Are Verified</h2>
          <p>
            Every fiat checkout (Stripe, PayPal) and cryptocurrency invoice (BTC, LTC, ETH, SOL) is
            verified strictly on the server via signed provider webhooks, server-side captures, or
            independent blockchain confirmation checks. Browser return redirects alone never grant
            Pro membership or supporter milestones.
          </p>

          <h2 style={{ fontSize: "13px" }}>2. Watch-Only Cryptocurrency Architecture</h2>
          <p>
            Project Space uses strictly receive-only, watch-only crypto infrastructure. Private
            keys, seed phrases, and automated crypto sending are never stored or permitted on web or
            API servers. Always send only the exact native asset on the specified network to the
            invoice address displayed on your checkout screen.
          </p>

          <h2 style={{ fontSize: "13px" }}>3. Underpayments, Overpayments &amp; Late Transfers</h2>
          <p>
            If a crypto transfer arrives below the quoted amount, above the quoted amount, or after
            the invoice quote window expires, Project Space records the full transaction observation
            and opens an auditable exception state so nothing is silently discarded. You can attach
            your transaction hash to a Payment Support Case from{" "}
            <Link href="/account/billing">your Billing Portal</Link>.
          </p>

          <h2 style={{ fontSize: "13px" }}>4. Adult Eligibility (18+) &amp; Fairness</h2>
          <p>
            Payments and public supporter recognition are restricted to verified adult accounts
            (18+) with verified email addresses. Supporter milestones carry <strong>0 XP</strong>,
            never bypass moderation or safety limits, and all 12 Global Themes remain permanently
            free.
          </p>

          <h2 style={{ fontSize: "13px" }}>
            5. Refunds, Disputes &amp; Non-Destructive Revocation
          </h2>
          <p>
            Refunds and disputes are recorded cleanly in our append-only double-entry financial
            ledger. If an entitlement is revoked due to a refund or chargeback, Pro badges and
            cosmetic collections deactivate cleanly without deleting your profile, blogs, posts, or
            portfolio works.
          </p>

          <div style={{ display: "flex", gap: "10px", marginTop: "14px", flexWrap: "wrap" }}>
            <Link href="/pro" className="retro-button retro-button-primary">
              Lifetime Pro
            </Link>
            <Link href="/support" className="retro-button">
              Support Project Space
            </Link>
            <Link href="/account/billing" className="retro-button">
              Billing &amp; Support Cases
            </Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
