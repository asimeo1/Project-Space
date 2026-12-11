"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell";
import { RetroIcon } from "../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import {
  createCheckoutInvoice,
  fetchPaymentCatalog,
  formatUsdMinor,
  type PaymentCatalogResponse,
  type PaymentProviderCatalogItem,
} from "../../lib/payments-api";

export default function ProMembershipPage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [catalog, setCatalog] = useState<PaymentCatalogResponse | null>(null);
  const [selectedProvider, setSelectedProvider] =
    useState<PaymentProviderCatalogItem["providerKey"]>("stripe");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [sessRes, catRes] = await Promise.all([
        authApiRequest<AuthSessionResponse>("/session"),
        fetchPaymentCatalog(),
      ]);
      if (sessRes.ok) setSession(sessRes.data);
      if (catRes.ok) {
        setCatalog(catRes.data);
        const firstEnabled = catRes.data.providers.find((p) => p.isEnabled);
        if (firstEnabled) setSelectedProvider(firstEnabled.providerKey);
      }
      setLoading(false);
    }
    void load();
  }, []);

  const proProduct = catalog?.products.find((p) => p.productKey === "project_space_pro");
  const priceMinor = proProduct?.pricing?.unitAmountMinor ?? 500;

  async function handleStartCheckout() {
    setErrorMsg(null);
    if (!session?.authenticated || !session.csrfToken) {
      router.push(`/login?next=${encodeURIComponent("/pro")}`);
      return;
    }
    setSubmitting(true);
    const res = await createCheckoutInvoice(
      {
        productKey: "project_space_pro",
        providerKey: selectedProvider,
      },
      session.csrfToken,
    );
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    router.push(`/checkout/${encodeURIComponent(res.data.publicRef)}`);
  }

  return (
    <PublicShell activeNav="supporters" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" style={{ marginBottom: "14px" }}>
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 style={{ margin: 0, fontSize: "14px" }}>
            <RetroIcon name="crown" size={16} /> Project Space Pro — One-Time Lifetime Membership
          </h1>
          <span style={{ fontSize: "11.5px", fontWeight: 700 }}>
            Provisional Price: {formatUsdMinor(priceMinor)} USD (One-Time)
          </span>
        </div>
        <div className="retro-panel-body">
          {catalog?.syntheticTestModeOnly && (
            <div
              style={{
                border: "1px dashed #b45309",
                background: "#fffbeb",
                color: "#78350f",
                padding: "8px 10px",
                marginBottom: "12px",
                fontSize: "12px",
              }}
            >
              <strong>Local Development &amp; Verification Mode:</strong> Payments run against
              synthetic local/testnet adapters. No live charges or mainnet transfers occur.
            </div>
          )}

          <p style={{ marginTop: 0, fontSize: "12.5px", lineHeight: 1.55 }}>
            Project Space is funded cleanly by its community — no intrusive ads, no recurring
            subscription traps, and zero pay-to-win XP boosts. A single one-time{" "}
            <strong>{formatUsdMinor(priceMinor)} USD</strong> contribution unlocks{" "}
            <strong>Lifetime Project Space Pro</strong> (subject to platform Terms &amp; Community
            Guidelines) and counts toward your cumulative Supporter milestones.
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "12px",
              marginBottom: "14px",
            }}
          >
            <div
              className="retro-subpanel"
              style={{ padding: "10px", border: "1px solid #b8c7dc" }}
            >
              <h2 style={{ margin: "0 0 6px", fontSize: "12.5px" }}>Included With Lifetime Pro</h2>
              <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", lineHeight: 1.6 }}>
                <li>Official host-verified Pro profile badge &amp; zero-XP Pro achievement</li>
                <li>
                  Expanded commercial creative quotas (up to 30 portfolio collections, 150 items per
                  collection, 8 personal subpages)
                </li>
                <li>Access to official Pro Studio decorative &amp; asset collections</li>
                <li>Optional allowlisted Discord Pro role synchronization</li>
                <li>Counts toward your cumulative Supporter Milestones ($5 Founding Supporter)</li>
              </ul>
            </div>

            <div
              className="retro-subpanel"
              style={{ padding: "10px", border: "1px solid #b8c7dc" }}
            >
              <h2 style={{ margin: "0 0 6px", fontSize: "12.5px" }}>
                Fairness &amp; Safety Guarantees
              </h2>
              <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", lineHeight: 1.6 }}>
                <li>
                  <strong>All 12 Global Site Themes stay 100% free</strong> for every member
                </li>
                <li>
                  <strong>Zero XP, zero rank, zero moderation bypass</strong> — strictly cosmetic
                  &amp; commercial quotas
                </li>
                <li>
                  <strong>Platform safety limits never change</strong> (upload size caps, AV scans,
                  HTML/CSS sanitization, and age protections apply equally)
                </li>
                <li>
                  <strong>Adult-only (18+) eligibility</strong> — minors cannot initiate payments
                </li>
                <li>
                  <strong>Non-destructive revocation</strong> — if refunded or reversed, Pro
                  entitlements cleanly deactivate without deleting your profile or portfolio work
                </li>
              </ul>
            </div>
          </div>

          <div style={{ borderTop: "1px solid #c9d5e6", paddingTop: "12px" }}>
            <h2 style={{ margin: "0 0 8px", fontSize: "12.5px" }}>Select Payment Method</h2>
            {loading ? (
              <p style={{ fontSize: "12px" }}>Loading payment methods...</p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
                  gap: "8px",
                  marginBottom: "12px",
                }}
              >
                {(catalog?.providers ?? []).map((provider) => {
                  const selected = selectedProvider === provider.providerKey;
                  return (
                    <button
                      key={provider.providerKey}
                      type="button"
                      disabled={!provider.isEnabled}
                      onClick={() => setSelectedProvider(provider.providerKey)}
                      data-testid={`provider-option-${provider.providerKey}`}
                      style={{
                        textAlign: "left",
                        padding: "8px 10px",
                        border: selected ? "2px solid #1e4b8f" : "1px solid #9eb2cc",
                        background: selected ? "#e7f0fb" : "#ffffff",
                        cursor: provider.isEnabled ? "pointer" : "not-allowed",
                        opacity: provider.isEnabled ? 1 : 0.6,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: "12px" }}>
                        {provider.displayName}
                      </div>
                      <div style={{ fontSize: "11px", color: "#4c5d78", marginTop: "2px" }}>
                        {provider.providerType === "crypto"
                          ? `${provider.supportedNetworks.join(", ") || "Watch-only"}`
                          : "Hosted Checkout"}
                      </div>
                      {!provider.isEnabled && (
                        <div style={{ fontSize: "10.5px", color: "#991b1b", marginTop: "2px" }}>
                          Not active in this environment
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                style={{
                  border: "1px solid #b91c1c",
                  background: "#fef2f2",
                  color: "#991b1b",
                  padding: "8px 10px",
                  marginBottom: "10px",
                  fontSize: "12px",
                }}
              >
                {errorMsg}
              </div>
            )}

            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="retro-button retro-button-primary"
                onClick={handleStartCheckout}
                disabled={submitting || loading}
                data-testid="start-pro-checkout-btn"
              >
                {submitting
                  ? "Creating Server Invoice..."
                  : session?.authenticated
                    ? `Continue to Checkout (${formatUsdMinor(priceMinor)} USD)`
                    : "Sign In to Upgrade to Pro"}
              </button>
              <Link href="/support" style={{ fontSize: "12px" }}>
                Make a Voluntary Supporter Contribution &raquo;
              </Link>
              <Link href="/payments/help" style={{ fontSize: "12px" }}>
                Payment FAQ &amp; Terms &raquo;
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
