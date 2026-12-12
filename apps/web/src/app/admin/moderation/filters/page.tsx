"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../../components/admin/AdminShell";
import {
  activateModerationDictionary,
  createFilterFalsePositive,
  createModerationDictionary,
  dryRunModerationFilters,
  fetchFilterDetectionStats,
  fetchFilterFalsePositives,
  fetchLinkAllowlist,
  fetchModerationDictionaries,
  resolveFilterFalsePositive,
  rollbackModerationDictionary,
  upsertLinkAllowlistEntry,
  upsertModerationFilterRule,
  type FilterFalsePositiveReview,
  type LinkAllowlistRecord,
  type ModerationDictionaryRecord,
} from "../../../../lib/admin-api";

type DryRunResult = Awaited<ReturnType<typeof dryRunModerationFilters>>;

function FiltersAndLinksInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [dictionaries, setDictionaries] = useState<ModerationDictionaryRecord[]>([]);
  const [allowlist, setAllowlist] = useState<LinkAllowlistRecord[]>([]);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // Dry-run tester state
  const [sampleText, setSampleText] = useState(
    "This shit is hilarious! Check https://instagram.com/retro_user vs https://bit.ly/evil",
  );
  const [dryRunResult, setDryRunResult] = useState<DryRunResult | null>(null);

  // Create draft dictionary form
  const [versionTag, setVersionTag] = useState("");
  const [dictName, setDictName] = useState("");
  const [dictReason, setDictReason] = useState("");

  // Upsert rule form
  const [selectedDictId, setSelectedDictId] = useState("");
  const [ruleKey, setRuleKey] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleStrategy, setRuleStrategy] = useState<"exact_word" | "phrase" | "contextual">(
    "exact_word",
  );
  const [ruleCategory, setRuleCategory] = useState("targeted_abuse");
  const [ruleSeverity, setRuleSeverity] = useState<"non_actionable" | "moderate" | "critical">(
    "moderate",
  );
  const [ruleAction, setRuleAction] = useState<
    "allow" | "flag_for_review" | "reject" | "quarantine"
  >("flag_for_review");
  const [ruleReason, setRuleReason] = useState("");

  // Link allowlist form
  const [linkHost, setLinkHost] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [linkPrefixes, setLinkPrefixes] = useState("/");
  const [linkReason, setLinkReason] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [dicts, links] = await Promise.all([
        fetchModerationDictionaries(),
        fetchLinkAllowlist(),
      ]);
      setDictionaries(dicts.items);
      setAllowlist(links.items);
      if (!selectedDictId && dicts.items[0]) {
        setSelectedDictId(dicts.items[0].id);
      }
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load filter policies.",
      });
    }
  }, [selectedDictId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleDryRun(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setFeedback(null);
    try {
      const res = await dryRunModerationFilters(
        {
          sampleText,
          dictionaryId: selectedDictId || undefined,
          language: "en",
          linkContext: "general_ugc",
        },
        rbac.csrfToken,
      );
      setDryRunResult(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Dry-run filter test failed.",
      });
    }
  }

  async function handleCreateDictionary(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    setFeedback(null);
    try {
      await createModerationDictionary(
        {
          versionTag: versionTag.trim(),
          name: dictName.trim(),
          language: "en",
          reason: dictReason.trim(),
        },
        rbac.csrfToken,
      );
      setVersionTag("");
      setDictName("");
      setDictReason("");
      setFeedback({ kind: "ok", text: "Draft filter dictionary created." });
      await loadData();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to create draft dictionary.",
      });
    }
  }

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken || !selectedDictId) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    setFeedback(null);
    try {
      await upsertModerationFilterRule(
        selectedDictId,
        {
          ruleKey: ruleKey.trim(),
          pattern: rulePattern.trim(),
          matchStrategy: ruleStrategy,
          category: ruleCategory,
          severity: ruleSeverity,
          action: ruleAction,
          reason: ruleReason.trim(),
        },
        rbac.csrfToken,
      );
      setRuleKey("");
      setRulePattern("");
      setRuleReason("");
      setFeedback({ kind: "ok", text: "Filter rule saved to draft dictionary." });
      await loadData();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to save filter rule.",
      });
    }
  }

  async function handleActivate(dictionaryId: string) {
    if (!rbac?.csrfToken) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    const reason = window.prompt("Documented reason for activating this dictionary version:");
    if (!reason || reason.trim().length < 5) return;
    try {
      await activateModerationDictionary(dictionaryId, reason.trim(), rbac.csrfToken);
      setFeedback({ kind: "ok", text: "Dictionary version activated." });
      await loadData();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to activate dictionary.",
      });
    }
  }

  async function handleRollback(activeId: string, targetId: string) {
    if (!rbac?.csrfToken) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    const reason = window.prompt("Documented reason for rolling back active dictionary:");
    if (!reason || reason.trim().length < 5) return;
    try {
      await rollbackModerationDictionary(activeId, targetId, reason.trim(), rbac.csrfToken);
      setFeedback({ kind: "ok", text: "Dictionary rolled back cleanly." });
      await loadData();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to rollback dictionary.",
      });
    }
  }

  async function handleUpsertAllowlist(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    if (!rbac.stepUpFresh) {
      openStepUpDialog();
      return;
    }
    setFeedback(null);
    try {
      await upsertLinkAllowlistEntry(
        {
          host: linkHost.trim().toLowerCase(),
          label: linkLabel.trim(),
          allowedPathPrefixes: linkPrefixes
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          allowedContexts: ["general_ugc", "profile_social", "official_announcement"],
          enabled: true,
          reason: linkReason.trim(),
        },
        rbac.csrfToken,
      );
      setLinkHost("");
      setLinkLabel("");
      setLinkReason("");
      setFeedback({ kind: "ok", text: "Link allowlist entry updated." });
      await loadData();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to update link allowlist.",
      });
    }
  }

  const activeDict = dictionaries.find((d) => d.status === "active");

  return (
    <>
      {feedback && (
        <div
          className={`admin-banner ${
            feedback.kind === "error" ? "admin-banner-error" : "admin-banner-ok"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <FalsePositiveReviewPanel
        canReview={Boolean(rbac?.permissions.includes("filters.false_positive.review"))}
        csrfToken={rbac?.csrfToken ?? null}
        dictionaries={dictionaries}
        openStepUpDialog={openStepUpDialog}
        onFeedback={setFeedback}
      />

      {/* Interactive Rule & Link Dry-Run Tester */}
      <div className="admin-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">
            Interactive Text-Filter &amp; Link Policy Dry-Run Tester
          </h2>
        </div>
        <div className="admin-panel-body">
          <form onSubmit={handleDryRun}>
            <div className="admin-field">
              <label htmlFor="dry-run-text">Synthetic Sample Content (never persisted)</label>
              <textarea
                id="dry-run-text"
                className="admin-input"
                rows={3}
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
              />
            </div>
            <div className="admin-toolbar" style={{ marginTop: 8 }}>
              <button type="submit" className="admin-btn">
                Run Policy Dry-Run
              </button>
            </div>
          </form>

          {dryRunResult && (
            <div style={{ marginTop: 12 }}>
              <p style={{ margin: "4px 0" }}>
                <strong>Dictionary:</strong>{" "}
                <span className="admin-mono">{dryRunResult.dictionaryVersion}</span> ·{" "}
                <strong>Recommended Action:</strong>{" "}
                <span className="admin-badge">{dryRunResult.textAssessment.recommendedAction}</span>{" "}
                · <strong>Ordinary Profanity Exempt Only:</strong>{" "}
                {dryRunResult.textAssessment.ordinaryProfanityDetected &&
                !dryRunResult.textAssessment.targetedAbuseDetected &&
                !dryRunResult.textAssessment.criticalSafetyDetected
                  ? "Yes (no punishment)"
                  : "No"}
              </p>
              <p style={{ margin: "4px 0" }} className="admin-muted">
                Normalized form:{" "}
                <code className="admin-mono">
                  {dryRunResult.textAssessment.normalized.canonical}
                </code>
              </p>
              <p style={{ margin: "4px 0" }}>
                <strong>Text Matches ({dryRunResult.textAssessment.matches.length}):</strong>{" "}
                {dryRunResult.textAssessment.matches.length === 0
                  ? "None"
                  : dryRunResult.textAssessment.matches
                      .map((m) => `${m.ruleId} (${m.category}/${m.action})`)
                      .join(", ")}
              </p>
              <p style={{ margin: "4px 0" }}>
                <strong>Link Policy:</strong>{" "}
                {dryRunResult.linkAssessment.allowed ? "Allowed" : "Blocked"} · Allowed links:{" "}
                {dryRunResult.linkAssessment.findings.filter((f) => f.allowed).length} · Blocked
                links:{" "}
                {dryRunResult.linkAssessment.blockedFindings
                  .map((b) => `${b.raw} [${b.reasonCode}]`)
                  .join(", ") || "None"}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Dictionary Versions Table */}
      <div className="admin-panel" style={{ marginTop: 14 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Versioned Filter Dictionaries</h2>
        </div>
        <div className="admin-panel-body">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Version Tag</th>
                <th>Name</th>
                <th>Status</th>
                <th>Rules</th>
                <th>Actions (Step-Up MFA Required)</th>
              </tr>
            </thead>
            <tbody>
              {dictionaries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="admin-muted">
                    No database-managed dictionaries created yet (local baseline active in local
                    dev).
                  </td>
                </tr>
              ) : (
                dictionaries.map((dict) => (
                  <tr key={dict.id}>
                    <td className="admin-mono">{dict.versionTag}</td>
                    <td>{dict.name}</td>
                    <td>
                      <span className="admin-badge">{dict.status}</span>
                    </td>
                    <td>{dict.rules.length}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        {dict.status === "draft" && (
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={() => void handleActivate(dict.id)}
                          >
                            Activate
                          </button>
                        )}
                        {activeDict && dict.id !== activeDict.id && dict.status !== "draft" && (
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={() => void handleRollback(activeDict.id, dict.id)}
                          >
                            Rollback Here
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <form
            className="admin-toolbar"
            style={{ marginTop: 12 }}
            onSubmit={handleCreateDictionary}
          >
            <input
              className="admin-input"
              placeholder="Version tag (e.g. en-v2)"
              value={versionTag}
              onChange={(e) => setVersionTag(e.target.value)}
              required
            />
            <input
              className="admin-input"
              placeholder="Dictionary name"
              value={dictName}
              onChange={(e) => setDictName(e.target.value)}
              required
            />
            <input
              className="admin-input"
              placeholder="Documented reason (min 5 chars)"
              value={dictReason}
              onChange={(e) => setDictReason(e.target.value)}
              required
            />
            <button type="submit" className="admin-btn">
              Create Draft Dictionary
            </button>
          </form>

          {dictionaries.some((d) => d.status === "draft") && (
            <form className="admin-toolbar" style={{ marginTop: 12 }} onSubmit={handleAddRule}>
              <select
                className="admin-input"
                value={selectedDictId}
                onChange={(e) => setSelectedDictId(e.target.value)}
              >
                {dictionaries
                  .filter((d) => d.status === "draft")
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      Draft: {d.versionTag}
                    </option>
                  ))}
              </select>
              <input
                className="admin-input"
                placeholder="Rule key"
                value={ruleKey}
                onChange={(e) => setRuleKey(e.target.value)}
                required
              />
              <input
                className="admin-input"
                placeholder="Pattern"
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                required
              />
              <select
                className="admin-input"
                value={ruleStrategy}
                onChange={(e) =>
                  setRuleStrategy(e.target.value as "exact_word" | "phrase" | "contextual")
                }
              >
                <option value="exact_word">exact_word</option>
                <option value="phrase">phrase</option>
                <option value="contextual">contextual</option>
              </select>
              <select
                className="admin-input"
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value)}
              >
                <option value="ordinary_profanity_exempt">ordinary_profanity_exempt</option>
                <option value="targeted_abuse">targeted_abuse</option>
                <option value="harassment">harassment</option>
                <option value="hate_speech_discrimination">hate_speech_discrimination</option>
                <option value="threats">threats</option>
                <option value="grooming">grooming</option>
                <option value="doxxing">doxxing</option>
                <option value="extortion">extortion</option>
              </select>
              <select
                className="admin-input"
                value={ruleSeverity}
                onChange={(e) =>
                  setRuleSeverity(e.target.value as "non_actionable" | "moderate" | "critical")
                }
              >
                <option value="non_actionable">non_actionable</option>
                <option value="moderate">moderate</option>
                <option value="critical">critical</option>
              </select>
              <select
                className="admin-input"
                value={ruleAction}
                onChange={(e) =>
                  setRuleAction(
                    e.target.value as "allow" | "flag_for_review" | "reject" | "quarantine",
                  )
                }
              >
                <option value="allow">allow</option>
                <option value="flag_for_review">flag_for_review</option>
                <option value="reject">reject</option>
                <option value="quarantine">quarantine</option>
              </select>
              <input
                className="admin-input"
                placeholder="Reason (min 5 chars)"
                value={ruleReason}
                onChange={(e) => setRuleReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Save Rule
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Universal Link Allowlist Management */}
      <div className="admin-panel" style={{ marginTop: 14 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Universal Link Allowlist Policy</h2>
        </div>
        <div className="admin-panel-body">
          <p className="admin-muted" style={{ marginTop: 0 }}>
            Strict external-link allowlist: only explicitly approved Instagram, TikTok, and official
            platform destinations are permitted. Shorteners, Discord invites, IP literals, and
            arbitrary redirects are rejected globally.
          </p>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Canonical Host</th>
                <th>Label</th>
                <th>Allowed Prefixes</th>
                <th>Contexts</th>
                <th>Enabled</th>
              </tr>
            </thead>
            <tbody>
              {allowlist.length === 0 ? (
                <tr>
                  <td colSpan={5} className="admin-muted">
                    Default built-in strict allowlist active (instagram.com, www.instagram.com,
                    tiktok.com, www.tiktok.com).
                  </td>
                </tr>
              ) : (
                allowlist.map((entry) => (
                  <tr key={entry.id}>
                    <td className="admin-mono">{entry.host}</td>
                    <td>{entry.label}</td>
                    <td className="admin-mono">{entry.allowedPathPrefixes.join(", ")}</td>
                    <td className="admin-mono">{entry.allowedContexts.join(", ")}</td>
                    <td>{entry.enabled ? "Yes" : "Disabled"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <form
            className="admin-toolbar"
            style={{ marginTop: 12 }}
            onSubmit={handleUpsertAllowlist}
          >
            <input
              className="admin-input"
              placeholder="Canonical host (e.g. www.instagram.com)"
              value={linkHost}
              onChange={(e) => setLinkHost(e.target.value)}
              required
            />
            <input
              className="admin-input"
              placeholder="Label"
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              required
            />
            <input
              className="admin-input"
              placeholder="Allowed path prefixes (comma-separated)"
              value={linkPrefixes}
              onChange={(e) => setLinkPrefixes(e.target.value)}
              required
            />
            <input
              className="admin-input"
              placeholder="Documented reason (min 5 chars)"
              value={linkReason}
              onChange={(e) => setLinkReason(e.target.value)}
              required
            />
            <button type="submit" className="admin-btn">
              Save Allowlist Entry
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

function FalsePositiveReviewPanel({
  canReview,
  csrfToken,
  dictionaries,
  openStepUpDialog,
  onFeedback,
}: {
  canReview: boolean;
  csrfToken: string | null;
  dictionaries: ModerationDictionaryRecord[];
  openStepUpDialog: () => void;
  onFeedback: (f: { kind: "ok" | "error"; text: string } | null) => void;
}) {
  const [items, setItems] = useState<FilterFalsePositiveReview[]>([]);
  const [statsStatus, setStatsStatus] = useState<string>("…");
  const [dictId, setDictId] = useState("");
  const [ruleKey, setRuleKey] = useState("");
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!canReview) return;
    try {
      const [list, stats] = await Promise.all([
        fetchFilterFalsePositives({ status: "open", limit: 50 }),
        fetchFilterDetectionStats(30),
      ]);
      setItems(list.items);
      setStatsStatus(
        stats.status === "insufficient_data"
          ? "No detection stats ingested yet (honest empty state)."
          : `${stats.items.length} daily rows (UTC).`,
      );
    } catch (err) {
      onFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load false-positive queue.",
      });
    }
  }, [canReview, onFeedback]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function withStepUp<T>(fn: () => Promise<T>): Promise<T | null> {
    if (!csrfToken) return null;
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("MFA_STEP_UP") || msg.includes("step-up") || msg.includes("STEP_UP")) {
        openStepUpDialog();
        onFeedback({
          kind: "error",
          text: "Step-Up MFA required. Complete verification and retry.",
        });
        return null;
      }
      throw err;
    }
  }

  if (!canReview) {
    return (
      <div className="admin-panel" data-testid="filters-false-positive-note">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">False-Positive Review Queue</h2>
          <span className="admin-badge admin-badge-muted">Restricted</span>
        </div>
        <div className="admin-panel-body">
          <p style={{ margin: 0, fontSize: 12.5 }}>
            Requires <code>filters.false_positive.review</code>. No fabricated queue counts are
            shown.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-panel" data-testid="filters-false-positive-queue">
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">False-Positive Review Queue</h2>
        <span className="admin-badge">{items.length} open</span>
      </div>
      <div className="admin-panel-body">
        <p style={{ fontSize: 12.5, marginTop: 0 }}>
          Detection stats: {statsStatus} Final filter dictionaries remain owner-unset (
          <code>FILTER-DICTS</code>).
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!csrfToken || !dictId) return;
            setBusy(true);
            void withStepUp(() =>
              createFilterFalsePositive(
                { dictionaryId: dictId, ruleKey, sampleTextRedacted: sample },
                csrfToken,
              ),
            )
              .then(async (res) => {
                if (!res) return;
                onFeedback({ kind: "ok", text: `Opened review ${res.id}.` });
                setSample("");
                await reload();
              })
              .catch((err) =>
                onFeedback({
                  kind: "error",
                  text: err instanceof Error ? err.message : "Create failed.",
                }),
              )
              .finally(() => setBusy(false));
          }}
          style={{ display: "grid", gap: 8, marginBottom: 12 }}
        >
          <select
            className="admin-input"
            value={dictId}
            onChange={(e) => setDictId(e.target.value)}
            required
          >
            <option value="">Dictionary…</option>
            {dictionaries.map((d) => (
              <option key={d.id} value={d.id}>
                {d.versionTag} ({d.status})
              </option>
            ))}
          </select>
          <input
            className="admin-input"
            placeholder="Rule key"
            value={ruleKey}
            onChange={(e) => setRuleKey(e.target.value)}
            required
          />
          <textarea
            className="admin-input"
            placeholder="Redacted sample text (never store raw secrets)"
            value={sample}
            onChange={(e) => setSample(e.target.value)}
            required
            rows={3}
          />
          <button type="submit" className="admin-btn" disabled={busy}>
            Open FP Review (Step-Up)
          </button>
        </form>
        <table className="admin-table">
          <thead>
            <tr>
              <th>Rule</th>
              <th>Sample (redacted)</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={4}>No open false-positive reviews.</td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <code>{item.ruleKey}</code>
                  </td>
                  <td style={{ maxWidth: 280, fontSize: 12 }}>{item.sampleTextRedacted}</td>
                  <td>{item.status}</td>
                  <td>
                    {(["confirmed_fp", "confirmed_tp", "dismissed"] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        className="admin-btn admin-btn-secondary"
                        style={{ marginRight: 4, marginBottom: 4 }}
                        disabled={busy || !csrfToken}
                        onClick={() => {
                          if (!csrfToken) return;
                          const notes = window.prompt(`Resolution notes for ${status}:`, "");
                          if (!notes || notes.trim().length < 5) return;
                          setBusy(true);
                          void withStepUp(() =>
                            resolveFilterFalsePositive(
                              item.id,
                              { status, resolutionNotes: notes.trim() },
                              csrfToken,
                            ),
                          )
                            .then(async (res) => {
                              if (!res) return;
                              onFeedback({ kind: "ok", text: `Resolved as ${status}.` });
                              await reload();
                            })
                            .catch((err) =>
                              onFeedback({
                                kind: "error",
                                text: err instanceof Error ? err.message : "Resolve failed.",
                              }),
                            )
                            .finally(() => setBusy(false));
                        }}
                      >
                        {status}
                      </button>
                    ))}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ModerationFiltersPage() {
  return (
    <AdminShell title="Text Filters & Link Allowlist">
      <FiltersAndLinksInner />
    </AdminShell>
  );
}
