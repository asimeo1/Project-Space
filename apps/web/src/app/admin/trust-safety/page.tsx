"use client";

import { useEffect, useState } from "react";
import { AdminShell } from "../../../components/admin/AdminShell";
import { fetchAbuseSignals, fetchSafetyPolicies } from "../../../lib/admin-api";

type PolicyResp = Awaited<ReturnType<typeof fetchSafetyPolicies>>;
type SignalsResp = Awaited<ReturnType<typeof fetchAbuseSignals>>;

function TrustSafetyInner() {
  const [policies, setPolicies] = useState<PolicyResp | null>(null);
  const [signals, setSignals] = useState<SignalsResp | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetchSafetyPolicies(), fetchAbuseSignals()])
      .then(([p, s]) => {
        if (active) {
          setPolicies(p);
          setSignals(s);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load Trust & Safety.");
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) return <div className="admin-banner admin-banner-error">{error}</div>;

  return (
    <>
      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Moderation Severity &amp; Policy Architecture</h2>
          <span className="admin-badge admin-badge-warn">
            Duration bounds: {policies?.policyConfig.status ?? "proposed"}
          </span>
        </div>
        <div className="admin-panel-body">
          <p style={{ marginTop: 0 }}>
            <strong>Ordinary profanity exemption:</strong>{" "}
            {policies?.policyConfig.ordinaryProfanityExempt ? "Active (non-actionable alone)" : "—"}{" "}
            · <strong>Critical severity semantics:</strong> Determines review urgency and protective
            handling, never an identical fixed punishment. · <strong>Default retention:</strong>{" "}
            Evidence {policies?.policyConfig.evidenceRetentionDays.proposedDefault ?? 30}d (max{" "}
            {policies?.policyConfig.evidenceRetentionDays.max ?? 90}d, never permanent by default).
          </p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Category Key</th>
                  <th>Severity</th>
                  <th>Default Priority</th>
                  <th>Punishment Allowed</th>
                  <th>Policy Notes</th>
                </tr>
              </thead>
              <tbody>
                {(policies?.categories ?? []).map((c) => (
                  <tr key={c.key}>
                    <td className="admin-mono">{c.key}</td>
                    <td>
                      <span
                        className={`admin-badge ${
                          c.severityClass === "critical"
                            ? "admin-badge-danger"
                            : c.severityClass === "non_actionable"
                              ? "admin-badge-ok"
                              : "admin-badge-warn"
                        }`}
                      >
                        {c.severityClass}
                      </span>
                    </td>
                    <td>{c.defaultPriority}</td>
                    <td>{c.punishmentAllowed ? "Yes" : "No (Exempt)"}</td>
                    <td>{c.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">
            Privacy-Conscious Abuse Signals (No Fingerprinting · No Auto IP Bans)
          </h2>
        </div>
        <div className="admin-panel-body">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Signal Type</th>
                  <th>User UUID</th>
                  <th>Confidence</th>
                  <th>Human Review</th>
                  <th>Auto Action</th>
                  <th>Retention Expires</th>
                </tr>
              </thead>
              <tbody>
                {!signals || signals.items.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No active abuse signals recorded.</td>
                  </tr>
                ) : (
                  signals.items.map((s) => (
                    <tr key={s.id}>
                      <td className="admin-mono">{s.signalType}</td>
                      <td className="admin-mono">{s.userId}</td>
                      <td>
                        <span className="admin-badge">{s.confidenceBand}</span>
                      </td>
                      <td>{s.requiresHumanReview ? "Required" : "Optional"}</td>
                      <td>{s.autoActionProhibited ? "Prohibited" : "Policy-gated"}</td>
                      <td>{new Date(s.retentionExpiresAt).toLocaleDateString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}

export default function AdminTrustSafetyPage() {
  return (
    <AdminShell title="Trust & Safety">
      <TrustSafetyInner />
    </AdminShell>
  );
}
