"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { financeAdminRequest, formatUsdMinor } from "../../../lib/payments-api";

type FinanceAdminViewKey =
  | "revenue_summary"
  | "overview"
  | "ledger_integrity"
  | "transactions"
  | "invoices"
  | "invoice_inspector"
  | "pro_members"
  | "complimentary_pro"
  | "supporters"
  | "crypto_invoices"
  | "exchange_rates"
  | "exceptions"
  | "support_cases"
  | "manual_reconcile"
  | "refunds"
  | "disputes"
  | "entitlements"
  | "discord_sync"
  | "receiving_wallets"
  | "providers"
  | "products_pricing"
  | "security_alerts"
  | "audit_exports"
  | "verification_diagnostics"
  | "reconciliation_health";

const FINANCE_VIEWS: ReadonlyArray<{ id: FinanceAdminViewKey; label: string }> = [
  { id: "revenue_summary", label: "Revenue Summary (Read-Only)" },
  { id: "overview", label: "1. Financial Overview" },
  { id: "ledger_integrity", label: "2. Ledger Integrity" },
  { id: "transactions", label: "3. Transactions" },
  { id: "invoices", label: "4. Invoices" },
  { id: "invoice_inspector", label: "5. Invoice Inspector" },
  { id: "pro_members", label: "6. Pro Memberships" },
  { id: "complimentary_pro", label: "7. Complimentary Pro" },
  { id: "supporters", label: "8. Supporters & Tiers" },
  { id: "crypto_invoices", label: "9. Crypto Invoices" },
  { id: "exchange_rates", label: "10. Rate Snapshots" },
  { id: "exceptions", label: "11. Payment Exceptions" },
  { id: "support_cases", label: "12. Support Cases" },
  { id: "manual_reconcile", label: "13. Manual Reconcile" },
  { id: "refunds", label: "14. Refunds (2-Step)" },
  { id: "disputes", label: "15. Disputes & Chargebacks" },
  { id: "entitlements", label: "16. Entitlement Grants" },
  { id: "discord_sync", label: "17. Discord Sync Jobs" },
  { id: "receiving_wallets", label: "18. Watch-Only Wallets" },
  { id: "providers", label: "19. Provider Configs" },
  { id: "products_pricing", label: "20. Products & Pricing" },
  { id: "security_alerts", label: "21. Security Alerts" },
  { id: "audit_exports", label: "22. Audit Logs & CSV" },
  { id: "verification_diagnostics", label: "23. Verification Diagnostics" },
  { id: "reconciliation_health", label: "24. Reconciliation & Health" },
];

interface RevenueBucket {
  currency?: string;
  grossProUsdCents?: number;
  grossSupportUsdCents?: number;
  providerFeesUsdCents?: number;
  refundsUsdCents?: number;
  disputesUsdCents?: number;
  netSettledUsdCents?: number;
}

/** Only renders a figure the server actually returned; never substitutes zero for a missing value. */
function usd(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? formatUsdMinor(n) : "unavailable";
}

function count(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("en-US") : "unavailable";
}

function RevenueSummaryPanel({
  overview,
  onRefresh,
}: {
  overview: Record<string, unknown>;
  onRefresh: () => void;
}) {
  const genuine = (overview.genuineUsd ?? null) as RevenueBucket | null;
  const synthetic = (overview.syntheticTestUsd ?? null) as RevenueBucket | null;
  const rows: Array<[string, unknown, string]> = genuine
    ? [
        ["Gross Pro (settled)", genuine.grossProUsdCents, ""],
        ["Gross voluntary support (settled)", genuine.grossSupportUsdCents, ""],
        ["Provider fees", genuine.providerFeesUsdCents, "deducted"],
        ["Refunds", genuine.refundsUsdCents, "deducted"],
        ["Dispute / chargeback losses", genuine.disputesUsdCents, "deducted"],
        ["Net settled", genuine.netSettledUsdCents, "net"],
      ]
    : [];
  return (
    <div className="admin-panel" data-testid="finance-panel-revenue-summary">
      <div className="admin-panel-head">
        <h3 className="admin-panel-title">Revenue Summary — Business View (Read-Only)</h3>
        <button type="button" className="admin-btn admin-btn-secondary" onClick={onRefresh}>
          Refresh
        </button>
      </div>
      <div className="admin-panel-body">
        <div className="admin-banner" data-testid="finance-revenue-readonly-notice">
          <strong>Read-only.</strong> This summary reuses the existing finance overview endpoint. It
          has no activation controls, cannot enable live payments, and has no force-success or
          manual-settle actions. Genuine and synthetic/test figures are always shown separately.
        </div>
        {!genuine ? (
          <p>Revenue figures are unavailable from the server response.</p>
        ) : (
          <>
            <h4 style={{ fontSize: 12.5, margin: "8px 0 4px" }}>
              Genuine revenue (USD, ledger-settled)
            </h4>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, value, kind]) => (
                    <tr key={label}>
                      <td>
                        {kind === "net" ? <strong>{label}</strong> : label}
                        {kind === "deducted" && (
                          <span className="admin-badge admin-badge-muted" style={{ marginLeft: 6 }}>
                            deducted
                          </span>
                        )}
                      </td>
                      <td className="admin-mono">
                        {kind === "net" ? <strong>{usd(value)}</strong> : usd(value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <h4 style={{ fontSize: 12.5, margin: "12px 0 4px" }}>Membership &amp; pipeline</h4>
        <div className="admin-kpi-grid">
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Active Pro memberships</div>
            <div className="admin-kpi-value">{count(overview.activeProMembershipsCount)}</div>
            <div className="admin-kpi-sub">Distinct accounts, active grant</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Verified supporters</div>
            <div className="admin-kpi-value">{count(overview.verifiedSupportersCount)}</div>
            <div className="admin-kpi-sub">Verified lifetime support &gt; 0</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Pending invoices</div>
            <div className="admin-kpi-value">{count(overview.pendingInvoicesCount)}</div>
            <div className="admin-kpi-sub">Expected {usd(overview.pendingInvoicesUsdCents)}</div>
          </div>
          <div className="admin-kpi-card">
            <div className="admin-kpi-label">Open exceptions / disputes</div>
            <div className="admin-kpi-value">
              {count(overview.openExceptionsCount)} / {count(overview.openDisputesCount)}
            </div>
            <div className="admin-kpi-sub">Handled in views 11, 14 &amp; 15</div>
          </div>
        </div>

        {synthetic && (
          <>
            <h4 style={{ fontSize: 12.5, margin: "12px 0 4px" }}>
              Synthetic / test data (NOT business revenue)
            </h4>
            <p style={{ margin: 0, fontSize: 12.5 }}>
              Net settled (test):{" "}
              <span className="admin-mono">{usd(synthetic.netSettledUsdCents)}</span> · gross Pro
              (test): <span className="admin-mono">{usd(synthetic.grossProUsdCents)}</span>.
              Excluded from every figure above.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function FinanceAdminWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [activeView, setActiveView] = useState<FinanceAdminViewKey>("overview");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [transactions, setTransactions] = useState<Array<Record<string, unknown>>>([]);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [inspectedInvoiceId, setInspectedInvoiceId] = useState("");
  const [inspectedInvoice, setInspectedInvoice] = useState<Record<string, unknown> | null>(null);
  const [supportersData, setSupportersData] = useState<Record<string, unknown> | null>(null);
  const [exceptionsData, setExceptionsData] = useState<Record<string, unknown> | null>(null);
  const [refundsDisputes, setRefundsDisputes] = useState<Record<string, unknown> | null>(null);
  const [entitlementsDiscord, setEntitlementsDiscord] = useState<Record<string, unknown> | null>(
    null,
  );
  const [configData, setConfigData] = useState<Record<string, unknown> | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [exportedCsv, setExportedCsv] = useState<string | null>(null);
  const [diagnosticsData, setDiagnosticsData] = useState<Record<string, unknown> | null>(null);
  const [diagInvoiceId, setDiagInvoiceId] = useState("");
  const [diagReason, setDiagReason] = useState("");

  // Forms for privileged step-up actions
  const [compUserId, setCompUserId] = useState("");
  const [compReason, setCompReason] = useState("");
  const [recInvoiceId, setRecInvoiceId] = useState("");
  const [recEvidence, setRecEvidence] = useState("");
  const [recAmountMinor, setRecAmountMinor] = useState("500");
  const [recReason, setRecReason] = useState("");
  const [refInvoiceId, setRefInvoiceId] = useState("");
  const [refKind, setRefKind] = useState<"full" | "partial">("full");
  const [refAmountMinor, setRefAmountMinor] = useState("500");
  const [refReason, setRefReason] = useState("");
  const [refTxHash, setRefTxHash] = useState("");

  const loadViewData = useCallback(async (view: FinanceAdminViewKey) => {
    setLoading(true);
    setErrorMsg(null);

    if (
      view === "revenue_summary" ||
      view === "overview" ||
      view === "ledger_integrity" ||
      view === "security_alerts"
    ) {
      const res = await financeAdminRequest<Record<string, unknown>>("/overview");
      if (res.ok) setOverview(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "transactions") {
      const res = await financeAdminRequest<{ items: Array<Record<string, unknown>> }>(
        "/transactions?limit=50",
      );
      if (res.ok) setTransactions(res.data.items);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "invoices" || view === "crypto_invoices") {
      const qs = view === "crypto_invoices" ? "?cryptoOnly=true&limit=50" : "?limit=50";
      const res = await financeAdminRequest<{ items: Array<Record<string, unknown>> }>(
        `/invoices${qs}`,
      );
      if (res.ok) setInvoices(res.data.items);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "pro_members" || view === "supporters" || view === "complimentary_pro") {
      const res = await financeAdminRequest<Record<string, unknown>>("/supporters");
      if (res.ok) setSupportersData(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "exceptions" || view === "support_cases") {
      const res = await financeAdminRequest<Record<string, unknown>>("/exceptions");
      if (res.ok) setExceptionsData(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "refunds" || view === "disputes") {
      const res = await financeAdminRequest<Record<string, unknown>>("/refunds-disputes");
      if (res.ok) setRefundsDisputes(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "entitlements" || view === "discord_sync") {
      const res = await financeAdminRequest<Record<string, unknown>>("/entitlements-discord");
      if (res.ok) setEntitlementsDiscord(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (
      view === "receiving_wallets" ||
      view === "providers" ||
      view === "products_pricing" ||
      view === "exchange_rates"
    ) {
      const res = await financeAdminRequest<Record<string, unknown>>("/config");
      if (res.ok) setConfigData(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "audit_exports") {
      const res = await financeAdminRequest<{ items: Array<Record<string, unknown>> }>(
        "/audit-logs?limit=100",
      );
      if (res.ok) setAuditLogs(res.data.items);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else if (view === "verification_diagnostics" || view === "reconciliation_health") {
      const res = await financeAdminRequest<Record<string, unknown>>("/diagnostics");
      if (res.ok) setDiagnosticsData(res.data);
      else setErrorMsg(`${res.error.code}: ${res.error.message}`);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (rbac) {
      void loadViewData(activeView);
    }
  }, [rbac, activeView, loadViewData]);

  async function handleInspectInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectedInvoiceId.trim()) return;
    setErrorMsg(null);
    const res = await financeAdminRequest<Record<string, unknown>>(
      `/invoices/${encodeURIComponent(inspectedInvoiceId.trim())}`,
    );
    if (res.ok) setInspectedInvoice(res.data);
    else setErrorMsg(`${res.error.code}: ${res.error.message}`);
  }

  async function handleSafeReverify(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await financeAdminRequest("/diagnostics/reverify", {
      method: "POST",
      csrfToken: rbac.csrfToken,
      body: { invoiceId: diagInvoiceId.trim(), reason: diagReason.trim() },
    });
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setStatusMsg("Authoritative 14-layer verification re-executed (no force-success override).");
      void loadViewData("verification_diagnostics");
    }
  }

  async function handleRunReconciliationCheck() {
    if (!rbac?.csrfToken) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await financeAdminRequest("/diagnostics/reconcile-check", {
      method: "POST",
      csrfToken: rbac.csrfToken,
      body: { reason: "Staff-initiated diagnostics reconciliation health scan" },
    });
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setStatusMsg("Post-settlement reconciliation check completed and persisted.");
      void loadViewData("reconciliation_health");
    }
  }

  async function handleRetryDeadLetters() {
    if (!rbac?.csrfToken) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await financeAdminRequest<{ requeuedCount: number }>(
      "/diagnostics/retry-dead-letter",
      {
        method: "POST",
        csrfToken: rbac.csrfToken,
        body: { reason: "Staff-initiated safe dead-letter outbox retry" },
      },
    );
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setStatusMsg(`Requeued ${res.data.requeuedCount} dead-letter reward outbox event(s).`);
      void loadViewData("reconciliation_health");
    }
  }

  async function handleGrantCompPro(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await financeAdminRequest("/complimentary-pro", {
      method: "POST",
      csrfToken: rbac.csrfToken,
      body: { targetUserId: compUserId.trim(), reason: compReason.trim() },
    });
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setStatusMsg("Complimentary Pro granted ($0 supporter credit; audited).");
      setCompUserId("");
      setCompReason("");
      await loadViewData("complimentary_pro");
    }
  }

  async function handleManualReconcile(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await financeAdminRequest("/reconcile", {
      method: "POST",
      csrfToken: rbac.csrfToken,
      body: {
        invoiceId: recInvoiceId.trim(),
        evidenceRef: recEvidence.trim(),
        verifiedAmountMinor: Number(recAmountMinor),
        reason: recReason.trim(),
      },
    });
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setStatusMsg("Manual reconciliation verified, recorded in ledger, and audited.");
      setRecInvoiceId("");
      setRecEvidence("");
      setRecReason("");
    }
  }

  async function handleRequestRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await financeAdminRequest("/refunds/request", {
      method: "POST",
      csrfToken: rbac.csrfToken,
      body: {
        invoiceId: refInvoiceId.trim(),
        refundKind: refKind,
        amountMinor: Number(refAmountMinor),
        reason: refReason.trim(),
        externalCryptoTxHash: refTxHash.trim() || undefined,
      },
    });
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setStatusMsg("Refund request submitted for independent second-staff approval.");
      setRefInvoiceId("");
      setRefReason("");
      setRefTxHash("");
      await loadViewData("refunds");
    }
  }

  async function handleExportCsv() {
    setErrorMsg(null);
    const res = await financeAdminRequest<{ filename: string; rowCount: number; csv: string }>(
      "/reports/export.csv",
    );
    if (!res.ok) {
      if (res.error.code === "MFA_STEP_UP_REQUIRED") openStepUpDialog();
      setErrorMsg(`${res.error.code}: ${res.error.message}`);
    } else {
      setExportedCsv(res.data.csv);
      setStatusMsg(`Exported ${res.data.rowCount} formula-sanitized rows (${res.data.filename}).`);
    }
  }

  const hasFinanceRead = rbac?.permissions.some((p) => p.startsWith("finance.")) ?? false;

  if (rbac && !hasFinanceRead) {
    return (
      <div className="admin-panel" role="alert" data-testid="finance-rbac-denied">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Financial Administration Access Denied</h2>
          <span className="admin-badge admin-badge-danger">FINANCE_RBAC_REQUIRED</span>
        </div>
        <div className="admin-panel-body">
          <p style={{ marginTop: 0 }}>
            Your staff roles ({rbac.roleKeys.join(", ")}) do not include any <code>finance.*</code>{" "}
            permissions. Moderators and non-financial staff have zero default access to financial
            data or reconciliation workflows.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="finance-admin-workspace">
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">
            Financial Administration — Isolated Verdana Portal (22 Operational Views)
          </h2>
          <span className="admin-badge">Zero Global Public Themes · Strict RBAC + Step-Up MFA</span>
        </div>
        <div className="admin-panel-body">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "6px",
            }}
          >
            {FINANCE_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                data-testid={`finance-view-${v.id}`}
                className={`admin-btn ${activeView === v.id ? "" : "admin-btn-secondary"}`}
                onClick={() => setActiveView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="admin-banner admin-banner-error" role="alert" style={{ marginBottom: 10 }}>
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="admin-banner" role="status" style={{ marginBottom: 10 }}>
          {statusMsg}
        </div>
      )}

      {loading && (
        <div className="admin-panel">
          <div className="admin-panel-body">Loading server-authoritative financial data...</div>
        </div>
      )}

      {!loading && activeView === "revenue_summary" && overview && (
        <RevenueSummaryPanel
          overview={overview}
          onRefresh={() => void loadViewData("revenue_summary")}
        />
      )}

      {!loading &&
        (activeView === "overview" ||
          activeView === "ledger_integrity" ||
          activeView === "security_alerts") &&
        overview && (
          <div className="admin-panel" data-testid="finance-panel-overview">
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">
                {activeView === "ledger_integrity"
                  ? "Double-Entry Ledger Integrity & Trial Balance"
                  : activeView === "security_alerts"
                    ? "Financial Security Signals & Open Exception Queue"
                    : "Financial Overview (Genuine vs Synthetic Strictly Separated)"}
              </h3>
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                onClick={() => void loadViewData(activeView)}
              >
                Refresh
              </button>
            </div>
            <div className="admin-panel-body">
              <pre
                className="admin-mono"
                style={{
                  background: "#f4f7fb",
                  padding: "10px",
                  border: "1px solid #cbd5e1",
                  overflowX: "auto",
                  fontSize: "11.5px",
                }}
              >
                {JSON.stringify(overview, null, 2)}
              </pre>
            </div>
          </div>
        )}

      {!loading && activeView === "transactions" && (
        <div className="admin-panel" data-testid="finance-panel-transactions">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Append-Only Double-Entry Ledger Transactions ({transactions.length})
            </h3>
          </div>
          <div className="admin-panel-body" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11.5px" }}>
              <thead>
                <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>ID</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Type</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Provider</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Env / Synthetic</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Occurred</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => (
                  <tr key={String(t.id)}>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      <code>{String(t.id).slice(0, 12)}</code>
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(t.transactionType)}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(t.providerKey ?? "-")}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(t.environment)} {t.isSyntheticTest ? "(SYNTHETIC)" : "(GENUINE)"}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(t.occurredAt ?? t.createdAt ?? "")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && (activeView === "invoices" || activeView === "crypto_invoices") && (
        <div className="admin-panel" data-testid="finance-panel-invoices">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              {activeView === "crypto_invoices" ? "Crypto Invoices" : "All Payment Invoices"} (
              {invoices.length})
            </h3>
          </div>
          <div className="admin-panel-body" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11.5px" }}>
              <thead>
                <tr style={{ background: "#eef3fa", textAlign: "left" }}>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Ref</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Product</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Provider</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>USD</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Status</th>
                  <th style={{ padding: "6px", border: "1px solid #cbd5e1" }}>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={String(inv.id)}>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      <code>{String(inv.publicRef)}</code>
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(inv.productKey)}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(inv.providerKey)}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {formatUsdMinor(Number(inv.expectedAmountMinor ?? 0))}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      {String(inv.status)}
                    </td>
                    <td style={{ padding: "6px", border: "1px solid #cbd5e1" }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-secondary"
                        onClick={() => {
                          setInspectedInvoiceId(String(inv.id));
                          setActiveView("invoice_inspector");
                        }}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeView === "invoice_inspector" && (
        <div className="admin-panel" data-testid="finance-panel-inspector">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Invoice Forensic Inspector</h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={handleInspectInvoice}
              style={{ display: "flex", gap: "8px", marginBottom: "10px" }}
            >
              <input
                type="text"
                className="admin-input"
                placeholder="Invoice UUID..."
                value={inspectedInvoiceId}
                onChange={(e) => setInspectedInvoiceId(e.target.value)}
                style={{ minWidth: "300px" }}
              />
              <button type="submit" className="admin-btn">
                Inspect Invoice
              </button>
            </form>
            {inspectedInvoice && (
              <pre
                className="admin-mono"
                style={{
                  background: "#f4f7fb",
                  padding: "10px",
                  border: "1px solid #cbd5e1",
                  overflowX: "auto",
                  fontSize: "11.5px",
                }}
              >
                {JSON.stringify(inspectedInvoice, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {activeView === "complimentary_pro" && (
        <div className="admin-panel" data-testid="finance-panel-comp-pro">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Grant Complimentary Lifetime Pro ($0 Supporter Credit · Step-Up MFA · No Self-Grant)
            </h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={handleGrantCompPro}
              style={{ display: "flex", flexDirection: "column", gap: "8px", maxWidth: "480px" }}
            >
              <input
                type="text"
                className="admin-input"
                required
                placeholder="Target User UUID"
                value={compUserId}
                onChange={(e) => setCompUserId(e.target.value)}
              />
              <input
                type="text"
                className="admin-input"
                required
                minLength={8}
                placeholder="Documented reason (min 8 chars)"
                value={compReason}
                onChange={(e) => setCompReason(e.target.value)}
              />
              <div>
                <button type="submit" className="admin-btn">
                  Grant Complimentary Pro
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeView === "manual_reconcile" && (
        <div className="admin-panel" data-testid="finance-panel-reconcile">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Manual Financial Reconciliation (Step-Up MFA · Evidence Ref Required · No
              Self-Reconcile)
            </h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={handleManualReconcile}
              style={{ display: "flex", flexDirection: "column", gap: "8px", maxWidth: "520px" }}
            >
              <input
                type="text"
                className="admin-input"
                required
                placeholder="Invoice UUID"
                value={recInvoiceId}
                onChange={(e) => setRecInvoiceId(e.target.value)}
              />
              <input
                type="text"
                className="admin-input"
                required
                placeholder="Independent Evidence Ref (Provider charge ID or blockchain tx hash)"
                value={recEvidence}
                onChange={(e) => setRecEvidence(e.target.value)}
              />
              <input
                type="number"
                className="admin-input"
                required
                placeholder="Verified Amount (USD cents)"
                value={recAmountMinor}
                onChange={(e) => setRecAmountMinor(e.target.value)}
              />
              <input
                type="text"
                className="admin-input"
                required
                placeholder="Detailed audit reason"
                value={recReason}
                onChange={(e) => setRecReason(e.target.value)}
              />
              <div>
                <button type="submit" className="admin-btn">
                  Execute Audited Manual Reconciliation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeView === "refunds" && (
        <div className="admin-panel" data-testid="finance-panel-refunds">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              2-Step Refund Queue (Requester ≠ Approver · Zero Automated Crypto Sending)
            </h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={handleRequestRefund}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                maxWidth: "520px",
                marginBottom: "14px",
              }}
            >
              <input
                type="text"
                className="admin-input"
                required
                placeholder="Invoice UUID"
                value={refInvoiceId}
                onChange={(e) => setRefInvoiceId(e.target.value)}
              />
              <select
                className="admin-input"
                value={refKind}
                onChange={(e) => setRefKind(e.target.value as "full" | "partial")}
              >
                <option value="full">Full Refund</option>
                <option value="partial">Partial Refund</option>
              </select>
              <input
                type="number"
                className="admin-input"
                required
                placeholder="Refund Amount (USD cents)"
                value={refAmountMinor}
                onChange={(e) => setRefAmountMinor(e.target.value)}
              />
              <input
                type="text"
                className="admin-input"
                placeholder="External Treasury Crypto Tx Hash (required for crypto refunds)"
                value={refTxHash}
                onChange={(e) => setRefTxHash(e.target.value)}
              />
              <input
                type="text"
                className="admin-input"
                required
                placeholder="Documented Refund Reason"
                value={refReason}
                onChange={(e) => setRefReason(e.target.value)}
              />
              <div>
                <button type="submit" className="admin-btn">
                  Submit Refund Request
                </button>
              </div>
            </form>
            {refundsDisputes && (
              <pre
                className="admin-mono"
                style={{
                  background: "#f4f7fb",
                  padding: "10px",
                  border: "1px solid #cbd5e1",
                  overflowX: "auto",
                  fontSize: "11.5px",
                }}
              >
                {JSON.stringify(refundsDisputes, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {!loading &&
        (activeView === "pro_members" ||
          activeView === "supporters" ||
          activeView === "exceptions" ||
          activeView === "support_cases" ||
          activeView === "disputes" ||
          activeView === "entitlements" ||
          activeView === "discord_sync" ||
          activeView === "receiving_wallets" ||
          activeView === "providers" ||
          activeView === "products_pricing" ||
          activeView === "exchange_rates") && (
          <div className="admin-panel" data-testid={`finance-panel-${activeView}`}>
            <div className="admin-panel-head">
              <h3 className="admin-panel-title">
                {FINANCE_VIEWS.find((v) => v.id === activeView)?.label}
              </h3>
            </div>
            <div className="admin-panel-body">
              <pre
                className="admin-mono"
                style={{
                  background: "#f4f7fb",
                  padding: "10px",
                  border: "1px solid #cbd5e1",
                  overflowX: "auto",
                  fontSize: "11.5px",
                }}
              >
                {JSON.stringify(
                  activeView === "pro_members" || activeView === "supporters"
                    ? supportersData
                    : activeView === "exceptions" || activeView === "support_cases"
                      ? exceptionsData
                      : activeView === "disputes"
                        ? refundsDisputes
                        : activeView === "entitlements" || activeView === "discord_sync"
                          ? entitlementsDiscord
                          : configData,
                  null,
                  2,
                )}
              </pre>
            </div>
          </div>
        )}

      {!loading && activeView === "audit_exports" && (
        <div className="admin-panel" data-testid="finance-panel-audit-exports">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Append-Only Financial Audit Trail &amp; Formula-Safe CSV Export
            </h3>
            <button
              type="button"
              className="admin-btn"
              onClick={() => void handleExportCsv()}
              data-testid="finance-export-csv-btn"
            >
              Generate Formula-Safe CSV Export (Step-Up MFA)
            </button>
          </div>
          <div className="admin-panel-body">
            {exportedCsv && (
              <div style={{ marginBottom: "12px" }}>
                <strong>Audited Formula-Safe CSV Preview:</strong>
                <pre
                  className="admin-mono"
                  style={{
                    background: "#f0fdf4",
                    padding: "8px",
                    border: "1px solid #166534",
                    overflowX: "auto",
                    fontSize: "11px",
                    maxHeight: "200px",
                  }}
                >
                  {exportedCsv}
                </pre>
              </div>
            )}
            <pre
              className="admin-mono"
              style={{
                background: "#f4f7fb",
                padding: "10px",
                border: "1px solid #cbd5e1",
                overflowX: "auto",
                fontSize: "11.5px",
              }}
            >
              {JSON.stringify(auditLogs, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {!loading && activeView === "verification_diagnostics" && diagnosticsData && (
        <div className="admin-panel" data-testid="finance-panel-verification-diagnostics">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              14-Layer Payment Verification Diagnostics ({String(diagnosticsData.algorithmVersion)})
            </h3>
            <span className="admin-badge">Force-Success Overrides: Disabled</span>
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0, fontSize: "12px", color: "#334155" }}>
              Inspect structured 14-layer verification attempts, adapter versions, independent
              multi-source provider disagreements, duplicate allocation conflicts, unallocated
              receipts, and deterministic security signals. Safe Re-Verification executes the
              authoritative engine and never force-credits an invoice.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                gap: "8px",
                marginBottom: "14px",
              }}
            >
              {Object.entries((diagnosticsData.summary as Record<string, number>) ?? {}).map(
                ([k, v]) => (
                  <div
                    key={k}
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      padding: "8px",
                    }}
                  >
                    <div style={{ fontSize: "11px", color: "#475569" }}>{k}</div>
                    <div style={{ fontSize: "16px", fontWeight: 700 }}>{v}</div>
                  </div>
                ),
              )}
            </div>

            <form
              onSubmit={(e) => void handleSafeReverify(e)}
              style={{
                display: "flex",
                gap: "8px",
                flexWrap: "wrap",
                alignItems: "center",
                padding: "10px",
                background: "#f8fafc",
                border: "1px solid #cbd5e1",
                marginBottom: "14px",
              }}
            >
              <strong style={{ fontSize: "12px" }}>Safe Re-run Verification (Step-Up MFA):</strong>
              <input
                type="text"
                placeholder="Invoice UUID"
                value={diagInvoiceId}
                onChange={(e) => setDiagInvoiceId(e.target.value)}
                required
                style={{ padding: "4px 6px", fontSize: "12px", minWidth: "240px" }}
              />
              <input
                type="text"
                placeholder="Documented reason (min 6 chars)"
                value={diagReason}
                onChange={(e) => setDiagReason(e.target.value)}
                required
                style={{ padding: "4px 6px", fontSize: "12px", minWidth: "240px" }}
              />
              <button type="submit" className="admin-btn" data-testid="finance-safe-reverify-btn">
                Re-run 14-Layer Verification
              </button>
            </form>

            <h4 style={{ margin: "10px 0 6px" }}>Recent 14-Layer Verification Records</h4>
            <pre
              className="admin-mono"
              style={{
                background: "#f4f7fb",
                padding: "10px",
                border: "1px solid #cbd5e1",
                overflowX: "auto",
                fontSize: "11px",
                maxHeight: "340px",
              }}
            >
              {JSON.stringify(
                {
                  verificationAttempts: diagnosticsData.verificationAttempts,
                  providerDisagreements: diagnosticsData.providerDisagreements,
                  unallocatedReceipts: diagnosticsData.unallocatedReceipts,
                },
                null,
                2,
              )}
            </pre>
          </div>
        </div>
      )}

      {!loading && activeView === "reconciliation_health" && diagnosticsData && (
        <div className="admin-panel" data-testid="finance-panel-reconciliation-health">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Continuous Reconciliation Checkpoints, Worker Health &amp; Watch-Only Activations
            </h3>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="admin-btn"
                onClick={() => void handleRunReconciliationCheck()}
                data-testid="finance-run-reconcile-check-btn"
              >
                Run Reconciliation Check (Step-Up MFA)
              </button>
              <button
                type="button"
                className="admin-btn"
                onClick={() => void handleRetryDeadLetters()}
                data-testid="finance-retry-dead-letter-btn"
              >
                Retry Dead-Letter Delivery (Step-Up MFA)
              </button>
            </div>
          </div>
          <div className="admin-panel-body">
            <pre
              className="admin-mono"
              style={{
                background: "#f4f7fb",
                padding: "10px",
                border: "1px solid #cbd5e1",
                overflowX: "auto",
                fontSize: "11px",
                maxHeight: "420px",
              }}
            >
              {JSON.stringify(
                {
                  reconciliationRuns: diagnosticsData.reconciliationRuns,
                  deadLetterOutbox: diagnosticsData.deadLetterOutbox,
                  destinationActivations: diagnosticsData.destinationActivations,
                  securitySignals: diagnosticsData.securitySignals,
                },
                null,
                2,
              )}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminFinancePage() {
  return (
    <AdminShell title="Financial Administration">
      <FinanceAdminWorkspace />
    </AdminShell>
  );
}
