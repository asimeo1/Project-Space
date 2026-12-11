"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { RetroIcon } from "../../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  completeDiscordOAuth,
  createPaymentSupportCase,
  fetchMemberBillingSummary,
  formatUsdMinor,
  retryDiscordSync,
  startDiscordOAuth,
  unlinkDiscordAccount,
  updateRecognitionPreferences,
  type MemberBillingSummaryResponse,
} from "../../../lib/payments-api";

type BillingTab =
  "membership" | "support" | "history" | "invoices" | "privacy" | "discord" | "help";

export default function AccountBillingPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [summary, setSummary] = useState<MemberBillingSummaryResponse | null>(null);
  const [tab, setTab] = useState<BillingTab>("membership");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Recognition privacy toggles
  const [publicOptIn, setPublicOptIn] = useState(false);
  const [hideAmount, setHideAmount] = useState(false);
  const [anonMode, setAnonMode] = useState(false);
  const [hideBadges, setHideBadges] = useState(false);

  // Support case form
  const [caseInvoiceRef, setCaseInvoiceRef] = useState("");
  const [caseMethod, setCaseMethod] = useState("crypto_btc");
  const [caseTxHash, setCaseTxHash] = useState("");
  const [caseDesc, setCaseDesc] = useState("");

  // Discord local synthetic OAuth callback helper
  const [discordState, setDiscordState] = useState<string | null>(null);
  const [discordMode, setDiscordMode] = useState<string | null>(null);
  const [syntheticDiscordUser, setSyntheticDiscordUser] = useState("RetroMember#2004");

  const loadAll = useCallback(async () => {
    setLoading(true);
    const sessRes = await authApiRequest<AuthSessionResponse>("/session");
    if (sessRes.ok) {
      setSession(sessRes.data);
      if (sessRes.data.authenticated) {
        const sumRes = await fetchMemberBillingSummary();
        if (sumRes.ok) {
          setSummary(sumRes.data);
          setPublicOptIn(sumRes.data.supporter.privacy.publicRecognitionOptIn);
          setHideAmount(sumRes.data.supporter.privacy.hideContributionAmount);
          setAnonMode(sumRes.data.supporter.privacy.anonymousRecognitionMode);
          setHideBadges(sumRes.data.supporter.privacy.hideMilestoneBadges);
          setErrorMsg(null);
        } else {
          setErrorMsg(sumRes.error.message);
        }
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSavePrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await updateRecognitionPreferences(
      {
        publicRecognitionOptIn: publicOptIn,
        hideContributionAmount: hideAmount,
        anonymousRecognitionMode: anonMode,
        hideMilestoneBadges: hideBadges,
      },
      session.csrfToken,
    );
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
    } else {
      setStatusMsg("Supporter recognition & privacy preferences saved.");
      await loadAll();
    }
  }

  async function handleCreateSupportCase(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await createPaymentSupportCase(
      {
        invoicePublicRef: caseInvoiceRef.trim(),
        paymentMethod: caseMethod,
        submittedTxHash: caseTxHash.trim() || undefined,
        description: caseDesc.trim(),
      },
      session.csrfToken,
    );
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
    } else {
      setStatusMsg("Payment support case submitted cleanly for financial staff review.");
      setCaseInvoiceRef("");
      setCaseTxHash("");
      setCaseDesc("");
      await loadAll();
    }
  }

  async function handleStartDiscord() {
    if (!session?.csrfToken) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await startDiscordOAuth(session.csrfToken);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    setDiscordState(res.data.state);
    setDiscordMode(res.data.mode);
    setStatusMsg(
      res.data.mode === "local_synthetic"
        ? "Local synthetic Discord OAuth state created. Confirm linking below."
        : "Redirecting to Discord OAuth...",
    );
  }

  async function handleCompleteLocalDiscord() {
    if (!session?.csrfToken || !discordState) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await completeDiscordOAuth(
      {
        state: discordState,
        code: "local_synthetic_code_ok",
        syntheticDiscordUserId: `9001${Math.floor(100000 + Math.random() * 899999)}`,
        syntheticDiscordUsername: syntheticDiscordUser.trim() || "RetroMember#2004",
      },
      session.csrfToken,
    );
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
    } else {
      setDiscordState(null);
      setStatusMsg("Discord account linked and allowlisted supporter/Pro roles synchronized.");
      await loadAll();
    }
  }

  async function handleRetryDiscordSync() {
    if (!session?.csrfToken) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await retryDiscordSync(session.csrfToken);
    setBusy(false);
    if (!res.ok) setErrorMsg(res.error.message);
    else {
      setStatusMsg("Discord allowlisted role synchronization re-checked.");
      await loadAll();
    }
  }

  async function handleUnlinkDiscord() {
    if (!session?.csrfToken) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await unlinkDiscordAccount(session.csrfToken);
    setBusy(false);
    if (!res.ok) setErrorMsg(res.error.message);
    else {
      setStatusMsg("Discord account unlinked and managed supporter roles removed.");
      await loadAll();
    }
  }

  const TABS: ReadonlyArray<{ id: BillingTab; label: string }> = [
    { id: "membership", label: "Membership" },
    { id: "support", label: "Support History" },
    { id: "history", label: "Payment History" },
    { id: "invoices", label: "Active Invoices" },
    { id: "privacy", label: "Supporter Rewards & Privacy" },
    { id: "discord", label: "Discord Connection" },
    { id: "help", label: "Payment Help" },
  ];

  return (
    <PublicShell activeNav="security" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel">
        <div className="retro-panel-header retro-panel-header-flex">
          <h1 style={{ margin: 0, fontSize: "14px" }}>
            <RetroIcon name="crown" size={16} /> Member Billing, Entitlements &amp; Supporter Portal
          </h1>
          <div style={{ display: "flex", gap: "8px", fontSize: "11.5px", fontWeight: 700 }}>
            <Link href="/pro">Lifetime Pro</Link>
            <Link href="/support">Support Project Space</Link>
          </div>
        </div>
        <div className="retro-panel-body">
          {loading ? (
            <p style={{ fontSize: "12px" }}>Loading your owner-scoped billing records...</p>
          ) : !session?.authenticated ? (
            <div>
              <p style={{ marginTop: 0, fontSize: "12.5px" }}>
                Sign in to view your strictly owner-scoped invoices, Pro membership status,
                supporter recognition preferences, and Discord role sync.
              </p>
              <Link
                href={`/login?next=${encodeURIComponent("/account/billing")}`}
                className="retro-button retro-button-primary"
              >
                Sign In to Account Billing
              </Link>
            </div>
          ) : (
            <>
              <div
                role="tablist"
                aria-label="Billing sections"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "6px",
                  borderBottom: "1px solid #c9d5e6",
                  paddingBottom: "8px",
                  marginBottom: "12px",
                }}
              >
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    data-testid={`billing-tab-${t.id}`}
                    onClick={() => setTab(t.id)}
                    style={{
                      padding: "5px 10px",
                      fontSize: "11.5px",
                      fontWeight: 700,
                      border: tab === t.id ? "2px solid #1e4b8f" : "1px solid #9eb2cc",
                      background: tab === t.id ? "#e7f0fb" : "#ffffff",
                      cursor: "pointer",
                    }}
                  >
                    {t.label}
                  </button>
                ))}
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

              {statusMsg && (
                <div
                  role="status"
                  style={{
                    border: "1px solid #166534",
                    background: "#f0fdf4",
                    color: "#14532d",
                    padding: "8px 10px",
                    marginBottom: "10px",
                    fontSize: "12px",
                  }}
                >
                  {statusMsg}
                </div>
              )}

              {summary && tab === "membership" && (
                <div data-testid="billing-panel-membership" style={{ fontSize: "12.5px" }}>
                  <div
                    style={{
                      border: "1px solid #b8c7dc",
                      padding: "10px",
                      background: "#fafcff",
                      marginBottom: "12px",
                    }}
                  >
                    <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>
                      Project Space Pro Status:{" "}
                      <strong>
                        {summary.membership.hasPro ? "ACTIVE (Lifetime Pro)" : "Standard"}
                      </strong>
                    </h2>
                    <p style={{ margin: "0 0 6px", fontSize: "12px" }}>
                      {summary.membership.hasPro
                        ? summary.membership.hasComplimentaryProOnly
                          ? "Active via Complimentary Grant ($0 supporter credit)."
                          : `Active since ${summary.membership.proActivatedAt ? new Date(summary.membership.proActivatedAt).toLocaleDateString() : "verified settlement"}.`
                        : "Upgrade once for $5.00 USD (provisional) to unlock Lifetime Pro creative quotas, Pro badges, and Pro Studio collections."}
                    </p>
                    {!summary.membership.hasPro && (
                      <Link href="/pro" className="retro-button retro-button-primary">
                        Explore Lifetime Pro ($5)
                      </Link>
                    )}
                  </div>

                  <h3 style={{ margin: "0 0 6px", fontSize: "12.5px" }}>
                    Effective Commercial Creative Quotas
                  </h3>
                  <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", lineHeight: 1.6 }}>
                    {Object.entries(summary.membership.quotas).map(([k, v]) => (
                      <li key={k}>
                        <code>{k}</code>: <strong>{v}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {summary && tab === "support" && (
                <div data-testid="billing-panel-support" style={{ fontSize: "12px" }}>
                  <p style={{ marginTop: 0 }}>
                    <strong>Verified Recognized Supporter Total:</strong>{" "}
                    {formatUsdMinor(summary.supporter.verifiedLifetimeSupportCents)} (Pro:{" "}
                    {formatUsdMinor(summary.supporter.verifiedProPurchaseCents)} · Voluntary:{" "}
                    {formatUsdMinor(summary.supporter.verifiedVoluntarySupportCents)})
                  </p>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                        <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Milestone</th>
                        <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Threshold</th>
                        <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.supporter.milestones.map((m) => (
                        <tr key={m.slug}>
                          <td
                            style={{ padding: "6px", border: "1px solid #d5dfec", fontWeight: 700 }}
                          >
                            {m.name}
                          </td>
                          <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                            {formatUsdMinor(m.thresholdUsdCents)}
                          </td>
                          <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                            {m.unlocked ? "Unlocked (0 XP)" : "Locked"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {summary && tab === "history" && (
                <div
                  data-testid="billing-panel-history"
                  style={{ fontSize: "12px", overflowX: "auto" }}
                >
                  {summary.invoiceHistory.length === 0 ? (
                    <p style={{ margin: 0 }}>No completed or historical payment records yet.</p>
                  ) : (
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                          <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Invoice</th>
                          <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Product</th>
                          <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Method</th>
                          <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Amount</th>
                          <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Status</th>
                          <th style={{ padding: "6px", border: "1px solid #c9d5e6" }}>Rewards</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.invoiceHistory.map((p) => (
                          <tr key={p.id}>
                            <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                              <Link href={`/checkout/${encodeURIComponent(p.publicRef)}`}>
                                <code>{p.publicRef}</code>
                              </Link>
                              {p.isSynthetic && <span> (Test)</span>}
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                              {p.productKey}
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                              {p.providerKey}
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                              {formatUsdMinor(p.expectedFiatMinor)}
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                              {p.paymentStatus}
                            </td>
                            <td style={{ padding: "6px", border: "1px solid #d5dfec" }}>
                              {p.rewardStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {summary && tab === "invoices" && (
                <div data-testid="billing-panel-invoices" style={{ fontSize: "12px" }}>
                  {summary.activeInvoices.length === 0 ? (
                    <p style={{ margin: 0 }}>No active open invoices.</p>
                  ) : (
                    <ul style={{ margin: 0, paddingLeft: "18px", lineHeight: 1.7 }}>
                      {summary.activeInvoices.map((inv) => (
                        <li key={inv.id}>
                          <Link href={`/checkout/${encodeURIComponent(inv.publicRef)}`}>
                            <strong>{inv.publicRef}</strong>
                          </Link>{" "}
                          — {inv.productKey} via {inv.providerKey} (
                          {formatUsdMinor(inv.expectedFiatMinor)}) · Status:{" "}
                          <code>{inv.paymentStatus}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {summary && tab === "privacy" && (
                <form
                  onSubmit={handleSavePrivacy}
                  data-testid="billing-panel-privacy"
                  style={{ fontSize: "12px", maxWidth: "560px" }}
                >
                  <p style={{ marginTop: 0 }}>
                    Public supporter recognition is strictly opt-in for verified adult accounts
                    (18+). You stay in full control of what appears publicly.
                  </p>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      marginBottom: "12px",
                    }}
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={publicOptIn}
                        onChange={(e) => setPublicOptIn(e.target.checked)}
                        data-testid="toggle-public-optin"
                      />{" "}
                      Opt in to public Top Project Space Supporters leaderboard &amp; spotlight
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={hideAmount}
                        onChange={(e) => setHideAmount(e.target.checked)}
                      />{" "}
                      Hide my contribution USD amount on public rankings
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={anonMode}
                        onChange={(e) => setAnonMode(e.target.checked)}
                      />{" "}
                      Display as Anonymous Supporter (hides username &amp; profile link)
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={hideBadges}
                        onChange={(e) => setHideBadges(e.target.checked)}
                      />{" "}
                      Hide supporter milestone badges on my public profile
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="retro-button retro-button-primary"
                    disabled={busy}
                    data-testid="save-privacy-btn"
                  >
                    {busy ? "Saving..." : "Save Recognition Preferences"}
                  </button>
                </form>
              )}

              {summary && tab === "discord" && (
                <div data-testid="billing-panel-discord" style={{ fontSize: "12px" }}>
                  <p style={{ marginTop: 0 }}>
                    Optionally link Discord to sync strictly allowlisted Pro &amp; Supporter roles.
                    Project Space never touches administrative or moderation Discord roles.
                  </p>
                  {summary.discordLink ? (
                    <div
                      style={{
                        border: "1px solid #b8c7dc",
                        padding: "10px",
                        marginBottom: "10px",
                      }}
                    >
                      <div>
                        <strong>Linked Account:</strong> {summary.discordLink.discordUsername} (ID
                        ending {summary.discordLink.discordUserId.slice(-4)})
                      </div>
                      <div>
                        <strong>Sync Status:</strong> <code>{summary.discordLink.syncStatus}</code>
                      </div>
                      <div>
                        <strong>Applied Roles:</strong>{" "}
                        {summary.discordLink.assignedRolesJson.length > 0
                          ? summary.discordLink.assignedRolesJson.join(", ")
                          : "None currently active"}
                      </div>
                      <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
                        <button
                          type="button"
                          className="retro-button"
                          disabled={busy}
                          onClick={handleRetryDiscordSync}
                        >
                          Sync Allowlisted Roles Now
                        </button>
                        <button
                          type="button"
                          className="retro-button"
                          disabled={busy}
                          onClick={handleUnlinkDiscord}
                        >
                          Unlink Discord Account
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      {!discordState ? (
                        <button
                          type="button"
                          className="retro-button retro-button-primary"
                          disabled={busy}
                          onClick={handleStartDiscord}
                          data-testid="start-discord-oauth-btn"
                        >
                          Connect Discord Account
                        </button>
                      ) : discordMode === "local_synthetic" ? (
                        <div style={{ border: "1px dashed #b45309", padding: "10px" }}>
                          <div style={{ marginBottom: "6px" }}>
                            <strong>Local Synthetic Discord OAuth Callback:</strong>
                          </div>
                          <input
                            type="text"
                            value={syntheticDiscordUser}
                            onChange={(e) => setSyntheticDiscordUser(e.target.value)}
                            style={{ marginRight: "8px", padding: "4px" }}
                          />
                          <button
                            type="button"
                            className="retro-button retro-button-primary"
                            disabled={busy}
                            onClick={handleCompleteLocalDiscord}
                            data-testid="complete-discord-oauth-btn"
                          >
                            Complete Synthetic Link &amp; Sync
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              )}

              {summary && tab === "help" && (
                <div data-testid="billing-panel-help" style={{ fontSize: "12px" }}>
                  <p style={{ marginTop: 0 }}>
                    Having trouble with a delayed confirmation, underpaid crypto invoice, or missing
                    receipt? Submit a Payment Support Case below for authorized financial staff
                    review.
                  </p>
                  <form
                    onSubmit={handleCreateSupportCase}
                    style={{
                      maxWidth: "520px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <label>
                      Invoice Reference (e.g. INV-...):
                      <input
                        type="text"
                        required
                        value={caseInvoiceRef}
                        onChange={(e) => setCaseInvoiceRef(e.target.value)}
                        style={{
                          display: "block",
                          width: "100%",
                          padding: "4px",
                          marginTop: "2px",
                        }}
                      />
                    </label>
                    <label>
                      Payment Method:
                      <select
                        value={caseMethod}
                        onChange={(e) => setCaseMethod(e.target.value)}
                        style={{
                          display: "block",
                          width: "100%",
                          padding: "4px",
                          marginTop: "2px",
                        }}
                      >
                        <option value="stripe">Stripe</option>
                        <option value="paypal">PayPal</option>
                        <option value="crypto_btc">Bitcoin (BTC)</option>
                        <option value="crypto_ltc">Litecoin (LTC)</option>
                        <option value="crypto_eth">Ethereum (ETH)</option>
                        <option value="crypto_sol">Solana (SOL)</option>
                      </select>
                    </label>
                    <label>
                      Transaction Hash / Provider Reference (Optional):
                      <input
                        type="text"
                        value={caseTxHash}
                        onChange={(e) => setCaseTxHash(e.target.value)}
                        style={{
                          display: "block",
                          width: "100%",
                          padding: "4px",
                          marginTop: "2px",
                        }}
                      />
                    </label>
                    <label>
                      Description:
                      <textarea
                        required
                        minLength={10}
                        rows={3}
                        value={caseDesc}
                        onChange={(e) => setCaseDesc(e.target.value)}
                        style={{
                          display: "block",
                          width: "100%",
                          padding: "4px",
                          marginTop: "2px",
                        }}
                      />
                    </label>
                    <div>
                      <button
                        type="submit"
                        className="retro-button retro-button-primary"
                        disabled={busy}
                      >
                        {busy ? "Submitting..." : "Submit Payment Support Case"}
                      </button>
                    </div>
                  </form>

                  {summary.supportCases.length > 0 && (
                    <div style={{ marginTop: "14px" }}>
                      <h3 style={{ margin: "0 0 6px", fontSize: "12.5px" }}>Your Support Cases</h3>
                      <ul style={{ margin: 0, paddingLeft: "18px" }}>
                        {summary.supportCases.map((sc) => (
                          <li key={sc.id}>
                            <code>{sc.invoicePublicRef}</code> ({sc.paymentMethod}) —{" "}
                            <strong>{sc.status}</strong>
                            {sc.resolutionNotes ? `: ${sc.resolutionNotes}` : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
