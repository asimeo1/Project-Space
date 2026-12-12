"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { ThemePaymentStatusCard } from "../../../components/payments/ThemePaymentStatusCard";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  capturePayPalOrder,
  fetchInvoiceDetail,
  simulateLocalPayment,
  type InvoiceDetailResponse,
} from "../../../lib/payments-api";

export default function CheckoutInvoicePage() {
  const params = useParams<{ invoiceRef: string }>();
  const invoiceRef = typeof params?.invoiceRef === "string" ? params.invoiceRef : "";

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [detail, setDetail] = useState<InvoiceDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const loadDetail = useCallback(async () => {
    if (!invoiceRef) return;
    const res = await fetchInvoiceDetail(invoiceRef);
    if (res.ok) {
      setDetail(res.data);
      setErrorMsg(null);
    } else {
      setErrorMsg(res.error.message);
    }
    setLoading(false);
  }, [invoiceRef]);

  useEffect(() => {
    async function init() {
      const sessRes = await authApiRequest<AuthSessionResponse>("/session");
      if (sessRes.ok) setSession(sessRes.data);
      await loadDetail();
    }
    void init();
  }, [loadDetail]);

  // Live polling for unsettled invoices (survives reload/tab close cleanly!)
  useEffect(() => {
    if (!detail) return;
    const terminal = new Set([
      "completed",
      "expired",
      "cancelled",
      "failed",
      "refunded",
      "reversed",
      "fraud_invalidated",
    ]);
    if (terminal.has(detail.paymentStatus)) return;
    const timer = setInterval(() => {
      void loadDetail();
    }, 5000);
    return () => clearInterval(timer);
  }, [detail, loadDetail]);

  // Countdown timer to invoice/quote expiry
  useEffect(() => {
    if (!detail) return;
    const targetMs = new Date(detail.expiresAt).getTime();
    const update = () => {
      setSecondsLeft(Math.max(0, Math.floor((targetMs - Date.now()) / 1000)));
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [detail]);

  async function copyText(field: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopiedField(null);
    }
  }

  async function handleLocalSimulate(scenario: "exact" | "underpaid" | "confirm_step" | "reorg") {
    if (!session?.csrfToken || !detail) return;
    setBusy(true);
    setActionMsg(null);
    const res = await simulateLocalPayment(detail.publicRef, scenario, session.csrfToken);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
    } else {
      setActionMsg(`Local verification scenario "${scenario}" processed by server.`);
    }
    await loadDetail();
  }

  async function handlePayPalCapture() {
    if (!session?.csrfToken || !detail?.providerSessionId) return;
    setBusy(true);
    setActionMsg(null);
    const res = await capturePayPalOrder(
      detail.publicRef,
      detail.providerSessionId,
      session.csrfToken,
    );
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
    } else {
      setActionMsg("Server-side PayPal capture verified.");
    }
    await loadDetail();
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const isCrypto = Boolean(detail?.cryptoAsset && detail?.receivingAddress);
  const localSimAllowed = Boolean(
    detail && (detail.environment === "local" || detail.environment === "test"),
  );
  const latestTx = detail?.blockchainTransactions?.[0] ?? null;

  return (
    <PublicShell activeNav="supporters" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 style={{ margin: 0, fontSize: "14px" }}>
            Secure Checkout — Invoice {invoiceRef || "..."}
          </h1>
          <Link href="/account/billing" style={{ fontSize: "11.5px", fontWeight: 700 }}>
            Back to Billing Portal &raquo;
          </Link>
        </div>
        <div className="retro-panel-body">
          {loading ? (
            <p style={{ fontSize: "12px" }}>Loading server-authoritative invoice...</p>
          ) : errorMsg && !detail ? (
            <div role="alert" style={{ color: "#991b1b", fontSize: "12.5px" }}>
              <p style={{ marginTop: 0 }}>{errorMsg}</p>
              <Link href="/login" className="retro-button">
                Sign In to View Your Invoice
              </Link>
            </div>
          ) : detail ? (
            <>
              <ThemePaymentStatusCard
                status={detail.paymentStatus}
                verificationOutcome={detail.verificationStatus}
                rewardDeliveryStatus={detail.rewardStatus}
                confirmationReceipt={detail.authoritativeConfirmationReceipt}
                isSyntheticTest={detail.isSynthetic}
                confirmations={isCrypto ? detail.observedConfirmations : undefined}
                requiredConfirmations={isCrypto ? detail.requiredConfirmations : undefined}
              />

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

              {actionMsg && (
                <div
                  style={{
                    border: "1px solid #166534",
                    background: "#f0fdf4",
                    color: "#14532d",
                    padding: "8px 10px",
                    marginBottom: "10px",
                    fontSize: "12px",
                  }}
                >
                  {actionMsg}
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  gap: "12px",
                  marginBottom: "14px",
                }}
              >
                <div
                  style={{ border: "1px solid #b8c7dc", padding: "10px", background: "#fafcff" }}
                >
                  <h2 style={{ margin: "0 0 8px", fontSize: "12.5px" }}>Invoice Summary</h2>
                  <dl
                    style={{
                      margin: 0,
                      display: "grid",
                      gridTemplateColumns: "auto 1fr",
                      gap: "4px 10px",
                      fontSize: "12px",
                    }}
                  >
                    <dt style={{ fontWeight: 700 }}>Reference:</dt>
                    <dd style={{ margin: 0 }}>
                      <code>{detail.publicRef}</code>
                    </dd>
                    <dt style={{ fontWeight: 700 }}>Product:</dt>
                    <dd style={{ margin: 0 }}>
                      {detail.productKey === "project_space_pro"
                        ? "Lifetime Project Space Pro"
                        : "Voluntary Project Space Support"}
                    </dd>
                    <dt style={{ fontWeight: 700 }}>Method:</dt>
                    <dd style={{ margin: 0 }}>{detail.providerKey}</dd>
                    <dt style={{ fontWeight: 700 }}>USD Amount:</dt>
                    <dd style={{ margin: 0, fontWeight: 700 }}>{detail.expectedFiatFormatted}</dd>
                    <dt style={{ fontWeight: 700 }}>Quote Window:</dt>
                    <dd style={{ margin: 0 }} data-testid="checkout-countdown">
                      {detail.paymentStatus === "completed" || detail.paymentStatus === "settled"
                        ? "Settled"
                        : `${mm}:${ss} remaining`}
                    </dd>
                    <dt style={{ fontWeight: 700 }}>Rewards:</dt>
                    <dd style={{ margin: 0 }}>{detail.rewardStatus}</dd>
                  </dl>
                </div>

                {isCrypto ? (
                  <div
                    data-testid="crypto-checkout-window"
                    style={{ border: "2px solid #1e4b8f", padding: "10px", background: "#ffffff" }}
                  >
                    <h2 style={{ margin: "0 0 6px", fontSize: "12.5px" }}>
                      Watch-Only {detail.cryptoAsset} Payment Window ({detail.paymentNetwork})
                    </h2>
                    <div
                      style={{
                        border: "1px solid #b45309",
                        background: "#fffbeb",
                        color: "#78350f",
                        padding: "6px 8px",
                        fontSize: "11.5px",
                        marginBottom: "8px",
                      }}
                    >
                      <strong>Network Safety Warning:</strong> Send ONLY native{" "}
                      <strong>{detail.cryptoAsset}</strong> on{" "}
                      <strong>{detail.paymentNetwork}</strong>. Unsupported tokens or wrong networks
                      cannot be auto-credited.
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: "12px",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                      }}
                    >
                      {detail.qrPngDataUrl && (
                        <img
                          src={detail.qrPngDataUrl}
                          alt={`Machine-readable ${detail.cryptoAsset} payment QR code`}
                          data-testid="crypto-payment-qr-img"
                          width={168}
                          height={168}
                          style={{ border: "1px solid #cbd5e1", background: "#ffffff" }}
                        />
                      )}
                      <div style={{ flex: "1 1 200px", fontSize: "12px" }}>
                        <div style={{ marginBottom: "6px" }}>
                          <strong>Exact Amount:</strong>{" "}
                          <code data-testid="crypto-expected-amount">
                            {detail.quotedCryptoDecimal} {detail.cryptoAsset}
                          </code>
                          <button
                            type="button"
                            className="retro-button"
                            style={{ marginLeft: "6px", padding: "2px 6px", fontSize: "11px" }}
                            onClick={() => copyText("amount", detail.quotedCryptoDecimal ?? "")}
                          >
                            {copiedField === "amount" ? "Copied" : "Copy"}
                          </button>
                        </div>

                        <div style={{ marginBottom: "6px", wordBreak: "break-all" }}>
                          <strong>Destination Address:</strong>
                          <br />
                          <code data-testid="crypto-destination-address">
                            {detail.receivingAddress}
                          </code>
                          <button
                            type="button"
                            className="retro-button"
                            style={{ marginLeft: "6px", padding: "2px 6px", fontSize: "11px" }}
                            onClick={() => copyText("address", detail.receivingAddress ?? "")}
                          >
                            {copiedField === "address" ? "Copied" : "Copy"}
                          </button>
                        </div>

                        <div style={{ marginBottom: "4px" }}>
                          <strong>Confirmations:</strong> {detail.observedConfirmations} /{" "}
                          {detail.requiredConfirmations}
                        </div>

                        {latestTx && (
                          <div style={{ wordBreak: "break-all" }}>
                            <strong>Observed Tx:</strong> <code>{latestTx.txHash}</code>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{ border: "1px solid #b8c7dc", padding: "10px", background: "#ffffff" }}
                  >
                    <h2 style={{ margin: "0 0 6px", fontSize: "12.5px" }}>
                      Hosted Fiat Checkout ({detail.providerKey.toUpperCase()})
                    </h2>
                    <p style={{ marginTop: 0, fontSize: "12px", lineHeight: 1.5 }}>
                      Card details are never handled by Project Space. Payment confirmation happens
                      strictly via signed server webhooks or server-authorized capture.
                    </p>
                    {detail.providerSessionId &&
                      detail.paymentStatus !== "completed" &&
                      detail.paymentStatus !== "settled" && (
                        <div
                          style={{
                            marginBottom: "8px",
                            wordBreak: "break-all",
                            fontSize: "11.5px",
                          }}
                        >
                          Hosted Session Reference: <code>{detail.providerSessionId}</code>
                        </div>
                      )}
                    {detail.providerKey === "paypal" &&
                      detail.providerSessionId &&
                      detail.paymentStatus !== "completed" &&
                      detail.paymentStatus !== "settled" && (
                        <button
                          type="button"
                          className="retro-button retro-button-primary"
                          disabled={busy}
                          onClick={handlePayPalCapture}
                          data-testid="paypal-server-capture-btn"
                        >
                          {busy
                            ? "Verifying Capture..."
                            : "Complete Server-Authorized PayPal Capture"}
                        </button>
                      )}
                  </div>
                )}
              </div>

              {localSimAllowed &&
                detail.paymentStatus !== "completed" &&
                detail.paymentStatus !== "settled" && (
                  <div
                    data-testid="local-synthetic-controls"
                    style={{
                      border: "1px dashed #b45309",
                      background: "#fffbeb",
                      padding: "10px",
                      marginBottom: "12px",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: "12px", marginBottom: "6px" }}>
                      Local/Test Synthetic Verification Controls (Strictly disabled in production)
                    </div>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="retro-button retro-button-primary"
                        disabled={busy}
                        onClick={() => handleLocalSimulate("exact")}
                        data-testid="simulate-exact-settlement-btn"
                      >
                        {busy ? "Processing..." : "Simulate Verified Settlement"}
                      </button>
                      {isCrypto && (
                        <>
                          <button
                            type="button"
                            className="retro-button"
                            disabled={busy}
                            onClick={() => handleLocalSimulate("confirm_step")}
                          >
                            Simulate 1 Confirmation Step
                          </button>
                          <button
                            type="button"
                            className="retro-button"
                            disabled={busy}
                            onClick={() => handleLocalSimulate("underpaid")}
                          >
                            Simulate Underpayment Exception
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button type="button" className="retro-button" onClick={() => void loadDetail()}>
                  Refresh Server Status
                </button>
                <Link href="/account/billing" className="retro-button">
                  View Billing &amp; Entitlements
                </Link>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </PublicShell>
  );
}
