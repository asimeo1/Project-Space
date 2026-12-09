"use client";

import { useCallback, useEffect, useState } from "react";
import { RetroChrome } from "../../components/RetroChrome";
import { fetchOwnAppeals, loginRestrictedAppeal, submitOwnAppeal } from "../../lib/admin-api";

type OwnAppeals = Awaited<ReturnType<typeof fetchOwnAppeals>>;

export default function RestrictedAppealsPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [data, setData] = useState<OwnAppeals | null>(null);
  const [selectedEnforcementId, setSelectedEnforcementId] = useState("");
  const [statement, setStatement] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadMine = useCallback(async () => {
    try {
      const res = await fetchOwnAppeals();
      setData(res);
      const firstEligible = res.enforcements.find((e) => e.status === "active" && e.appealEligible);
      if (firstEligible && !selectedEnforcementId) {
        setSelectedEnforcementId(firstEligible.id);
      }
    } catch {
      setData(null);
    }
  }, [selectedEnforcementId]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  async function handleAppealLogin(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await loginRestrictedAppeal({ identifier: identifier.trim(), password });
      setCsrfToken(res.csrfToken);
      setPassword("");
      setFeedback({ kind: "ok", text: res.notice });
      await loadMine();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Restricted appeals sign-in failed.",
      });
    }
  }

  async function handleSubmitAppeal(e: React.FormEvent) {
    e.preventDefault();
    if (!csrfToken) {
      setFeedback({
        kind: "error",
        text: "Please sign in through the Restricted Appeals form on this page first.",
      });
      return;
    }
    setFeedback(null);
    try {
      const res = await submitOwnAppeal(
        { enforcementId: selectedEnforcementId, statement: statement.trim() },
        csrfToken,
      );
      setStatement("");
      setFeedback({ kind: "ok", text: res.message });
      await loadMine();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Unable to submit appeal.",
      });
    }
  }

  const appealable = (data?.enforcements ?? []).filter(
    (e) => e.status === "active" && e.appealEligible,
  );

  return (
    <RetroChrome activeSection="login">
      <div className="retro-box">
        <div className="retro-box-head">Restricted Account Appeals Boundary</div>
        <div className="retro-box-body">
          <p style={{ marginTop: 0 }}>
            If your account has an active restriction, suspension, or termination, you may sign in
            here to establish a <strong>restricted appeals session</strong>. This session grants
            access ONLY to your appeal status and submission form — ordinary platform access remains
            blocked until an appeal is accepted or a temporary restriction expires.
          </p>

          {feedback && (
            <div
              className={`admin-banner ${
                feedback.kind === "error" ? "admin-banner-error" : "admin-banner-ok"
              }`}
              role="status"
            >
              {feedback.text}
            </div>
          )}

          {!data && (
            <form onSubmit={handleAppealLogin} style={{ maxWidth: 420 }}>
              <div className="admin-field" style={{ marginBottom: 8 }}>
                <label htmlFor="appeal-id">Username or Email</label>
                <input
                  id="appeal-id"
                  className="admin-input"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                />
              </div>
              <div className="admin-field" style={{ marginBottom: 10 }}>
                <label htmlFor="appeal-pw">Password</label>
                <input
                  id="appeal-pw"
                  type="password"
                  className="admin-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="admin-btn">
                Sign In to Restricted Appeals
              </button>
            </form>
          )}

          {data && (
            <>
              <h3>Your Enforcement Summary</h3>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Decision Ref</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Policy Reason</th>
                      <th>Ends At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.enforcements.length === 0 ? (
                      <tr>
                        <td colSpan={5}>No enforcement records on your account.</td>
                      </tr>
                    ) : (
                      data.enforcements.map((e) => (
                        <tr key={e.id}>
                          <td className="admin-mono">{e.decisionRef}</td>
                          <td>{e.enforcementType}</td>
                          <td>
                            <span className="admin-badge">{e.status}</span>
                          </td>
                          <td>{e.policyReason}</td>
                          <td>{e.endsAt ? new Date(e.endsAt).toLocaleString() : "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {appealable.length > 0 && (
                <form onSubmit={handleSubmitAppeal} style={{ marginTop: 14 }}>
                  <h3>Submit an Appeal</h3>
                  <div className="admin-field" style={{ marginBottom: 8 }}>
                    <label htmlFor="appeal-enf">Enforcement Action to Appeal</label>
                    <select
                      id="appeal-enf"
                      className="admin-select"
                      value={selectedEnforcementId}
                      onChange={(e) => setSelectedEnforcementId(e.target.value)}
                    >
                      {appealable.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.decisionRef} — {e.enforcementType}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field" style={{ marginBottom: 10 }}>
                    <label htmlFor="appeal-stmt">Appeal Statement (10–4000 characters)</label>
                    <textarea
                      id="appeal-stmt"
                      className="admin-textarea"
                      rows={4}
                      value={statement}
                      onChange={(e) => setStatement(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="admin-btn">
                    Submit Appeal for Independent Review
                  </button>
                </form>
              )}

              <h3 style={{ marginTop: 16 }}>Your Submitted Appeals</h3>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Submitted</th>
                      <th>Status</th>
                      <th>Statement</th>
                      <th>Decision Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.appeals.length === 0 ? (
                      <tr>
                        <td colSpan={4}>No appeals submitted yet.</td>
                      </tr>
                    ) : (
                      data.appeals.map((a) => (
                        <tr key={a.id}>
                          <td>{new Date(a.createdAt).toLocaleString()}</td>
                          <td>
                            <span className="admin-badge">{a.status}</span>
                          </td>
                          <td>{a.statement}</td>
                          <td>{a.decisionReason ?? "Pending review"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </RetroChrome>
  );
}
