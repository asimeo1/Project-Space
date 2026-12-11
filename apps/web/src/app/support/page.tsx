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

export default function SupportProjectSpacePage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [catalog, setCatalog] = useState<PaymentCatalogResponse | null>(null);
  const [selectedProvider, setSelectedProvider] =
    useState<PaymentProviderCatalogItem["providerKey"]>("stripe");
  const [amountMinor, setAmountMinor] = useState<number>(2_500);
  const [customUsdInput, setCustomUsdInput] = useState<string>("");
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

  const supportProduct = catalog?.products.find((p) => p.productKey === "voluntary_support");
  const presets = supportProduct?.pricing?.presetAmountsMinor ?? [
    1_000, 2_500, 5_000, 10_000, 20_000, 50_000, 100_000, 500_000, 1_000_000,
  ];

  function resolveSelectedMinor(): number | null {
    if (customUsdInput.trim()) {
      const parsed = Number(customUsdInput.trim());
      if (!Number.isFinite(parsed) || parsed < 5 || parsed > 10_000) return null;
      return Math.round(parsed * 100);
    }
    return amountMinor;
  }

  async function handleCheckout() {
    setErrorMsg(null);
    const chosenMinor = resolveSelectedMinor();
    if (!chosenMinor) {
      setErrorMsg("Enter a valid contribution between $5.00 and $10,000.00 USD.");
      return;
    }
    if (!session?.authenticated || !session.csrfToken) {
      router.push(`/login?next=${encodeURIComponent("/support")}`);
      return;
    }
    setSubmitting(true);
    const res = await createCheckoutInvoice(
      {
        productKey: "voluntary_support",
        providerKey: selectedProvider,
        customAmountMinor: chosenMinor,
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
            <RetroIcon name="crown" size={16} /> Support Project Space
          </h1>
          <Link href="/supporters" style={{ fontSize: "11.5px", fontWeight: 700 }}>
            Supporter Recognition &raquo;
          </Link>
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
              <strong>Local Synthetic Verification Mode:</strong> Contributions create testnet /
              synthetic local invoices for end-to-end verification. No real funds are collected.
            </div>
          )}

          <p style={{ marginTop: 0, fontSize: "12.5px", lineHeight: 1.55 }}>
            Voluntary supporter contributions help fund independent infrastructure, moderation
            tooling, and open web creativity. Contributions are{" "}
            <strong>100% optional, non-recurring, adult-only (18+), and grant zero XP</strong> or
            gameplay/moderation advantages. Verified cumulative contributions unlock commemorative
            Supporter Milestones, badges, decorative collections, and optional public recognition.
          </p>

          <h2 style={{ margin: "10px 0 8px", fontSize: "12.5px" }}>
            1. Choose Contribution Amount (USD)
          </h2>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "6px",
              marginBottom: "10px",
            }}
          >
            {presets.map((cents) => {
              const active = !customUsdInput.trim() && amountMinor === cents;
              return (
                <button
                  key={cents}
                  type="button"
                  onClick={() => {
                    setCustomUsdInput("");
                    setAmountMinor(cents);
                  }}
                  data-testid={`support-preset-${cents}`}
                  style={{
                    padding: "6px 12px",
                    fontWeight: 700,
                    fontSize: "12px",
                    border: active ? "2px solid #1e4b8f" : "1px solid #9eb2cc",
                    background: active ? "#e7f0fb" : "#ffffff",
                    cursor: "pointer",
                  }}
                >
                  {formatUsdMinor(cents)}
                </button>
              );
            })}
          </div>

          <div style={{ marginBottom: "14px", display: "flex", gap: "8px", alignItems: "center" }}>
            <label htmlFor="custom-support-usd" style={{ fontSize: "12px", fontWeight: 700 }}>
              Or Custom USD ($5 – $10,000):
            </label>
            <input
              id="custom-support-usd"
              type="number"
              min={5}
              max={10000}
              step="1"
              placeholder="e.g. 35"
              value={customUsdInput}
              onChange={(e) => setCustomUsdInput(e.target.value)}
              style={{ width: "120px", padding: "4px 6px", fontSize: "12px" }}
            />
          </div>

          <h2 style={{ margin: "10px 0 8px", fontSize: "12.5px" }}>
            2. Choose Payment Method (Fiat or Receive-Only Crypto)
          </h2>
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
                  data-testid={`support-provider-${provider.providerKey}`}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    border: selected ? "2px solid #1e4b8f" : "1px solid #9eb2cc",
                    background: selected ? "#e7f0fb" : "#ffffff",
                    cursor: provider.isEnabled ? "pointer" : "not-allowed",
                    opacity: provider.isEnabled ? 1 : 0.6,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: "12px" }}>{provider.displayName}</div>
                  <div style={{ fontSize: "11px", color: "#4c5d78" }}>
                    {provider.providerType === "crypto"
                      ? `${provider.supportedNetworks.join(", ") || "Watch-only"}`
                      : "Hosted Checkout"}
                  </div>
                </button>
              );
            })}
          </div>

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
              onClick={handleCheckout}
              disabled={submitting || loading}
              data-testid="start-support-checkout-btn"
            >
              {submitting
                ? "Creating Server Invoice..."
                : session?.authenticated
                  ? `Contribute ${formatUsdMinor(resolveSelectedMinor() ?? amountMinor)} USD`
                  : "Sign In to Support Project Space"}
            </button>
            <Link href="/pro" style={{ fontSize: "12px" }}>
              Looking for $5 Lifetime Pro? &raquo;
            </Link>
            <Link href="/account/billing" style={{ fontSize: "12px" }}>
              Manage Billing &amp; Privacy &raquo;
            </Link>
          </div>
        </div>
      </section>

      <section className="retro-panel">
        <div className="retro-panel-header">
          <h2 style={{ margin: 0, fontSize: "12.5px" }}>
            Cumulative Supporter Milestones (Provisional · 0 XP · Non-Pay-To-Win)
          </h2>
        </div>
        <div className="retro-panel-body">
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                  <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Threshold</th>
                  <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>Milestone</th>
                  <th style={{ padding: "6px 8px", border: "1px solid #c9d5e6" }}>
                    Cosmetic &amp; Recognition Rewards
                  </th>
                </tr>
              </thead>
              <tbody>
                {(catalog?.milestones ?? []).map((m) => (
                  <tr key={m.slug}>
                    <td
                      style={{ padding: "6px 8px", border: "1px solid #d5dfec", fontWeight: 700 }}
                    >
                      {formatUsdMinor(m.thresholdUsdCents)}
                    </td>
                    <td
                      style={{ padding: "6px 8px", border: "1px solid #d5dfec", fontWeight: 700 }}
                    >
                      {m.name}
                    </td>
                    <td style={{ padding: "6px 8px", border: "1px solid #d5dfec" }}>
                      {m.rewardSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
