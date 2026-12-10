"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import { AdminApiError } from "../../../lib/admin-api";
import { progressionAdminApi, progressionArtworkSrc } from "../../../lib/phase9-api";

type ProgAdminTab =
  | "overview"
  | "users"
  | "ledger"
  | "holds"
  | "rules"
  | "levels"
  | "ranks"
  | "unlocks"
  | "achievements"
  | "grant_revoke"
  | "artwork"
  | "leaderboards"
  | "fraud"
  | "adjustments"
  | "reconciliation"
  | "audit";

const TABS: Array<{ key: ProgAdminTab; label: string }> = [
  { key: "overview", label: "1. Overview" },
  { key: "users", label: "2. Users" },
  { key: "ledger", label: "3. XP Ledger" },
  { key: "holds", label: "4. Pending Holds" },
  { key: "rules", label: "5. XP Rules" },
  { key: "levels", label: "6. Level Curve" },
  { key: "ranks", label: "7. Ranks" },
  { key: "unlocks", label: "8. Unlocks" },
  { key: "achievements", label: "9. Achievements" },
  { key: "grant_revoke", label: "10. Grant/Revoke" },
  { key: "artwork", label: "11. Artwork" },
  { key: "leaderboards", label: "12. Leaderboards" },
  { key: "fraud", label: "13. Fraud Queue" },
  { key: "adjustments", label: "14. XP Adjust" },
  { key: "reconciliation", label: "15. Reconcile" },
  { key: "audit", label: "16. Audit Trail" },
];

function ProgressionAdminContent() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [tab, setTab] = useState<ProgAdminTab>("overview");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  // Interactive form states
  const [userSearch, setUserSearch] = useState("");
  const [ruleCap, setRuleCap] = useState("150");
  const [ruleApproved, setRuleApproved] = useState(false);
  const [ruleReason, setRuleReason] = useState("");

  const [unlockKey, setUnlockKey] = useState("community.create");
  const [unlockMinLevel, setUnlockMinLevel] = useState("5");
  const [unlockMinAge, setUnlockMinAge] = useState("14");
  const [unlockApproved, setUnlockApproved] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");

  const [grantUserId, setGrantUserId] = useState("");
  const [grantSlug, setGrantSlug] = useState("");
  const [grantReason, setGrantReason] = useState("");

  const [adjUserId, setAdjUserId] = useState("");
  const [adjDelta, setAdjDelta] = useState("50");
  const [adjReason, setAdjReason] = useState("");

  const [exclUserId, setExclUserId] = useState("");
  const [exclReason, setExclReason] = useState("");
  const [actionReason, setActionReason] = useState("");

  const loadTab = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let res: unknown = null;
      if (tab === "overview") res = await progressionAdminApi.getOverview();
      else if (tab === "users") res = await progressionAdminApi.listUsers(userSearch || undefined);
      else if (tab === "ledger") res = await progressionAdminApi.listLedger();
      else if (tab === "holds") res = await progressionAdminApi.listHolds();
      else if (tab === "rules") res = await progressionAdminApi.listRules();
      else if (tab === "levels") res = await progressionAdminApi.listLevels();
      else if (tab === "ranks") res = await progressionAdminApi.listRanks();
      else if (tab === "unlocks") res = await progressionAdminApi.listUnlocks();
      else if (tab === "achievements" || tab === "grant_revoke")
        res = await progressionAdminApi.listAchievements();
      else if (tab === "artwork") res = await progressionAdminApi.listArtwork();
      else if (tab === "leaderboards") res = await progressionAdminApi.listLeaderboards();
      else if (tab === "fraud") res = await progressionAdminApi.listFraud("all");
      else if (tab === "reconciliation") res = await progressionAdminApi.getReconciliation();
      else if (tab === "audit") res = await progressionAdminApi.listAudit();
      else if (tab === "adjustments")
        res = await progressionAdminApi.listLedger({ entryType: "admin_adjustment" });
      setData((res ?? {}) as Record<string, unknown>);
    } catch (err) {
      if (err instanceof AdminApiError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError("Failed to load progression admin view.");
      }
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [tab, userSearch]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  async function runMut(fn: (csrf: string) => Promise<unknown>, okMsg: string) {
    if (!rbac?.csrfToken) {
      setError("Missing staff CSRF token.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await fn(rbac.csrfToken);
      setNotice(okMsg);
      await loadTab();
    } catch (err) {
      if (err instanceof AdminApiError) {
        if (err.code === "STEP_UP_MFA_REQUIRED" || err.status === 428) {
          openStepUpDialog();
        }
        setError(`${err.code}: ${err.message}`);
      } else {
        setError("Operation failed.");
      }
    }
  }

  return (
    <div style={{ fontFamily: "Verdana, Geneva, sans-serif", fontSize: 12 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 4,
          marginBottom: 12,
          paddingBottom: 8,
          borderBottom: "1px solid #cbd5e1",
        }}
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setNotice(null);
            }}
            style={{
              padding: "4px 8px",
              fontSize: 11,
              fontFamily: "Verdana, Geneva, sans-serif",
              cursor: "pointer",
              border: "1px solid #64748b",
              background: tab === t.key ? "#0f172a" : "#f8fafc",
              color: tab === t.key ? "#ffffff" : "#0f172a",
              fontWeight: tab === t.key ? 700 : 400,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          style={{
            background: "#fef2f2",
            border: "1px solid #dc2626",
            color: "#991b1b",
            padding: "8px 10px",
            marginBottom: 10,
          }}
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          style={{
            background: "#f0fdf4",
            border: "1px solid #16a34a",
            color: "#166534",
            padding: "8px 10px",
            marginBottom: 10,
          }}
        >
          {notice}
        </div>
      )}

      {loading && <p>Loading authoritative progression data...</p>}

      {!loading && tab === "overview" && data && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Progression &amp; Trust Overview (Live DB Metrics)
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
              gap: 8,
            }}
          >
            {Object.entries((data.metrics as Record<string, unknown>) ?? {}).map(([k, v]) => (
              <div
                key={k}
                style={{ border: "1px solid #cbd5e1", padding: 8, background: "#ffffff" }}
              >
                <div style={{ fontSize: 10, color: "#475569", textTransform: "uppercase" }}>
                  {k}
                </div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{String(v)}</div>
              </div>
            ))}
          </div>
          <p style={{ marginTop: 10, color: "#475569" }}>
            All XP amounts, level curves, rank names, achievement thresholds, and community creation
            gates are provisional configurable baselines until formally approved for production
            launch.
          </p>
        </div>
      )}

      {!loading && tab === "users" && (
        <div>
          <div style={{ marginBottom: 8, display: "flex", gap: 6 }}>
            <input
              type="text"
              placeholder="Search username or UUID..."
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              style={{ padding: "4px 6px", width: 260, border: "1px solid #94a3b8" }}
            />
            <button type="button" onClick={() => void loadTab()} style={{ padding: "4px 10px" }}>
              Search
            </button>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>User</th>
                <th style={{ padding: 5 }}>Level</th>
                <th style={{ padding: 5 }}>Rank</th>
                <th style={{ padding: 5 }}>Total XP</th>
                <th style={{ padding: 5 }}>Pending XP</th>
                <th style={{ padding: 5 }}>Badges</th>
                <th style={{ padding: 5 }}>LB Excluded</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((u) => (
                <tr key={String(u.user_id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>
                    <strong>{String(u.username)}</strong>
                    <div style={{ fontSize: 10, color: "#64748b" }}>{String(u.user_id)}</div>
                  </td>
                  <td style={{ padding: 5 }}>
                    L{String(u.current_level)} (min {String(u.grandfathered_min_level)})
                  </td>
                  <td style={{ padding: 5 }}>{String(u.current_rank_key)}</td>
                  <td style={{ padding: 5 }}>{String(u.total_xp)}</td>
                  <td style={{ padding: 5 }}>{String(u.pending_xp)}</td>
                  <td style={{ padding: 5 }}>{String(u.achievements_earned_count)}</td>
                  <td style={{ padding: 5 }}>{u.leaderboard_excluded ? "YES" : "no"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "ledger" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Append-Only XP Ledger (Immutable)</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Time</th>
                <th style={{ padding: 5 }}>User</th>
                <th style={{ padding: 5 }}>Entry Type</th>
                <th style={{ padding: 5 }}>Event</th>
                <th style={{ padding: 5 }}>XP Delta</th>
                <th style={{ padding: 5 }}>Pending</th>
                <th style={{ padding: 5 }}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((l) => (
                <tr key={String(l.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>{String(l.createdAt).slice(0, 19)}</td>
                  <td style={{ padding: 5 }}>{String(l.username)}</td>
                  <td style={{ padding: 5 }}>{String(l.entryType)}</td>
                  <td style={{ padding: 5 }}>{String(l.sourceEventType)}</td>
                  <td
                    style={{
                      padding: 5,
                      fontWeight: 700,
                      color: Number(l.xpDelta) < 0 ? "#b91c1c" : "#15803d",
                    }}
                  >
                    {Number(l.xpDelta) > 0 ? `+${l.xpDelta}` : String(l.xpDelta)}
                  </td>
                  <td style={{ padding: 5 }}>{String(l.pendingXpDelta)}</td>
                  <td style={{ padding: 5 }}>{String(l.reasonCode)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "holds" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Active Pending Verification Holds</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>User</th>
                <th style={{ padding: 5 }}>Event</th>
                <th style={{ padding: 5 }}>Pending XP</th>
                <th style={{ padding: 5 }}>Releases At</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((h) => (
                <tr key={String(h.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>{String(h.username)}</td>
                  <td style={{ padding: 5 }}>{String(h.source_event_type)}</td>
                  <td style={{ padding: 5 }}>+{String(h.pending_xp_delta)}</td>
                  <td style={{ padding: 5 }}>{String(h.hold_releases_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "rules" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Versioned XP Event Rules</h2>
          <div
            style={{
              border: "1px solid #cbd5e1",
              padding: 10,
              marginBottom: 12,
              background: "#f8fafc",
            }}
          >
            <strong>Publish New Rule Version (Step-Up MFA Required)</strong>
            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 6,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <label>
                Daily Cap:{" "}
                <input
                  value={ruleCap}
                  onChange={(e) => setRuleCap(e.target.value)}
                  style={{ width: 70 }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={ruleApproved}
                  onChange={(e) => setRuleApproved(e.target.checked)}
                />{" "}
                Approved for Production
              </label>
              <input
                placeholder="Mandatory audit reason (5+ chars)"
                value={ruleReason}
                onChange={(e) => setRuleReason(e.target.value)}
                style={{ width: 260 }}
              />
              <button
                type="button"
                onClick={() =>
                  void runMut(
                    (csrf) =>
                      progressionAdminApi.publishRuleVersion(
                        {
                          dailyRepeatableCap: Number(ruleCap) || 150,
                          approvedForProduction: ruleApproved,
                          reason: ruleReason,
                        },
                        csrf,
                      ),
                    "Published new XP rule version.",
                  )
                }
              >
                Publish Version
              </button>
            </div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Ver</th>
                <th style={{ padding: 5 }}>Rule Key</th>
                <th style={{ padding: 5 }}>XP</th>
                <th style={{ padding: 5 }}>Cooldown</th>
                <th style={{ padding: 5 }}>Daily Cap</th>
                <th style={{ padding: 5 }}>Hold (s)</th>
                <th style={{ padding: 5 }}>Enabled</th>
              </tr>
            </thead>
            <tbody>
              {((data?.rules as Array<Record<string, unknown>>) ?? []).slice(0, 30).map((r) => (
                <tr key={String(r.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>v{String(r.ruleVersion)}</td>
                  <td style={{ padding: 5 }}>{String(r.ruleKey)}</td>
                  <td style={{ padding: 5 }}>+{String(r.xpAmount)}</td>
                  <td style={{ padding: 5 }}>{String(r.cooldownSeconds)}s</td>
                  <td style={{ padding: 5 }}>{r.dailyCap === null ? "-" : String(r.dailyCap)}</td>
                  <td style={{ padding: 5 }}>{String(r.holdSeconds)}</td>
                  <td style={{ padding: 5 }}>{r.isEnabled ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "levels" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Active Level Curve (v{String(data?.curveVersion ?? 1)} — Non-Regressive Grandfathering
            Enabled)
          </h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Level</th>
                <th style={{ padding: 5 }}>Cumulative XP</th>
                <th style={{ padding: 5 }}>XP to Next</th>
              </tr>
            </thead>
            <tbody>
              {((data?.levels as Array<Record<string, unknown>>) ?? []).map((lv) => (
                <tr key={String(lv.level)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 4 }}>Level {String(lv.level)}</td>
                  <td style={{ padding: 4 }}>{Number(lv.cumulativeXp).toLocaleString()} XP</td>
                  <td style={{ padding: 4 }}>{Number(lv.xpToNext).toLocaleString()} XP</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "ranks" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Community Ranks (10 Retro-Internet Tiers)
          </h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Emblem</th>
                <th style={{ padding: 5 }}>Rank Name</th>
                <th style={{ padding: 5 }}>Levels</th>
                <th style={{ padding: 5 }}>Featured Slots</th>
                <th style={{ padding: 5 }}>Unlock Summary</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((rk) => (
                <tr key={String(rk.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>
                    <img
                      src={progressionArtworkSrc(String(rk.artworkUrl ?? "")) ?? ""}
                      alt={String(rk.name)}
                      width={32}
                      height={32}
                      style={{ imageRendering: "pixelated" }}
                    />
                  </td>
                  <td style={{ padding: 5 }}>
                    <strong>{String(rk.name)}</strong>
                  </td>
                  <td style={{ padding: 5 }}>
                    L{String(rk.minLevel)}–{rk.maxLevel ? `L${rk.maxLevel}` : "+"}
                  </td>
                  <td style={{ padding: 5 }}>{String(rk.featuredBadgeSlots)}</td>
                  <td style={{ padding: 5 }}>{String(rk.unlockSummary)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "unlocks" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Feature Unlock &amp; Trust Gates</h2>
          <div
            style={{
              border: "1px solid #cbd5e1",
              padding: 10,
              marginBottom: 12,
              background: "#f8fafc",
            }}
          >
            <strong>Update Feature Unlock Rule (Step-Up MFA Required)</strong>
            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 6,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <input
                value={unlockKey}
                onChange={(e) => setUnlockKey(e.target.value)}
                style={{ width: 170 }}
              />
              <label>
                Min Level:{" "}
                <input
                  value={unlockMinLevel}
                  onChange={(e) => setUnlockMinLevel(e.target.value)}
                  style={{ width: 50 }}
                />
              </label>
              <label>
                Min Age (d):{" "}
                <input
                  value={unlockMinAge}
                  onChange={(e) => setUnlockMinAge(e.target.value)}
                  style={{ width: 50 }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={unlockApproved}
                  onChange={(e) => setUnlockApproved(e.target.checked)}
                />{" "}
                Production Approved
              </label>
              <input
                placeholder="Mandatory audit reason"
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                style={{ width: 220 }}
              />
              <button
                type="button"
                onClick={() =>
                  void runMut(
                    (csrf) =>
                      progressionAdminApi.updateUnlock(
                        unlockKey,
                        {
                          minLevel: Number(unlockMinLevel),
                          minAccountAgeDays: Number(unlockMinAge),
                          approvedForProduction: unlockApproved,
                          reason: unlockReason,
                        },
                        csrf,
                      ),
                    `Updated unlock rule ${unlockKey}.`,
                  )
                }
              >
                Save Rule
              </button>
            </div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Key</th>
                <th style={{ padding: 5 }}>Min Level</th>
                <th style={{ padding: 5 }}>Min Age</th>
                <th style={{ padding: 5 }}>Enabled</th>
                <th style={{ padding: 5 }}>Prod Approved</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((u) => (
                <tr key={String(u.unlockKey)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>
                    <strong>{String(u.unlockKey)}</strong>
                  </td>
                  <td style={{ padding: 5 }}>L{String(u.minLevel)}</td>
                  <td style={{ padding: 5 }}>{String(u.minAccountAgeDays)}d</td>
                  <td style={{ padding: 5 }}>{u.isEnabled ? "Yes" : "No"}</td>
                  <td style={{ padding: 5 }}>
                    {u.approvedForProduction ? "APPROVED" : "Provisional"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "achievements" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Achievement Catalogue ({((data?.items as unknown[]) ?? []).length} Badges)
          </h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Icon</th>
                <th style={{ padding: 5 }}>Name / Slug</th>
                <th style={{ padding: 5 }}>Category</th>
                <th style={{ padding: 5 }}>Rarity</th>
                <th style={{ padding: 5 }}>Bonus XP</th>
                <th style={{ padding: 5 }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((a) => (
                <tr key={String(a.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 4 }}>
                    <img
                      src={progressionArtworkSrc(String(a.artworkUrl ?? "")) ?? ""}
                      alt={String(a.name)}
                      width={28}
                      height={28}
                      style={{ imageRendering: "pixelated" }}
                    />
                  </td>
                  <td style={{ padding: 4 }}>
                    <strong>{String(a.name)}</strong> ({String(a.slug)})
                  </td>
                  <td style={{ padding: 4 }}>{String(a.category)}</td>
                  <td style={{ padding: 4 }}>{String(a.rarityTier)}</td>
                  <td style={{ padding: 4 }}>+{String(a.xpBonus)}</td>
                  <td style={{ padding: 4 }}>{String(a.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "grant_revoke" && (
        <div style={{ border: "1px solid #cbd5e1", padding: 12, background: "#ffffff" }}>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Manual Achievement Grant &amp; Revoke (Step-Up MFA + Anti-Self-Grant Enforced)
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 460 }}>
            <input
              placeholder="Target User UUID"
              value={grantUserId}
              onChange={(e) => setGrantUserId(e.target.value)}
            />
            <input
              placeholder="Achievement slug (e.g. founding_member)"
              value={grantSlug}
              onChange={(e) => setGrantSlug(e.target.value)}
            />
            <input
              placeholder="Mandatory audit reason (5+ chars)"
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() =>
                  void runMut(
                    (csrf) =>
                      progressionAdminApi.grantAchievement(
                        {
                          targetUserId: grantUserId,
                          achievementSlug: grantSlug,
                          reason: grantReason,
                        },
                        csrf,
                      ),
                    `Granted achievement ${grantSlug}.`,
                  )
                }
              >
                Grant Achievement
              </button>
              <button
                type="button"
                onClick={() =>
                  void runMut(
                    (csrf) =>
                      progressionAdminApi.revokeAchievement(
                        {
                          targetUserId: grantUserId,
                          achievementSlug: grantSlug,
                          reason: grantReason,
                        },
                        csrf,
                      ),
                    `Revoked achievement ${grantSlug}.`,
                  )
                }
              >
                Revoke Achievement
              </button>
            </div>
          </div>
        </div>
      )}

      {!loading && tab === "artwork" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Deterministic Pixel-Art Badge Library ({((data?.items as unknown[]) ?? []).length} 64x64
            PNGs, CC0-1.0)
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
              gap: 8,
            }}
          >
            {((data?.items as Array<Record<string, unknown>>) ?? []).map((art) => (
              <div
                key={String(art.slug)}
                style={{
                  border: "1px solid #cbd5e1",
                  padding: 6,
                  textAlign: "center",
                  background: "#fff",
                }}
              >
                <img
                  src={progressionArtworkSrc(String(art.artworkUrl ?? "")) ?? ""}
                  alt={String(art.altText)}
                  width={48}
                  height={48}
                  style={{ imageRendering: "pixelated" }}
                />
                <div style={{ fontSize: 10, fontWeight: 700, marginTop: 4 }}>
                  {String(art.name)}
                </div>
                <div style={{ fontSize: 9, color: "#64748b" }}>{String(art.slug)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && tab === "leaderboards" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Leaderboards &amp; Exclusions</h2>
          <div
            style={{
              border: "1px solid #cbd5e1",
              padding: 10,
              marginBottom: 10,
              background: "#f8fafc",
            }}
          >
            <input
              placeholder="Audit reason for refresh / exclusion..."
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              style={{ width: 280, marginRight: 8 }}
            />
            <button
              type="button"
              onClick={() =>
                void runMut(
                  (csrf) => progressionAdminApi.refreshLeaderboard("all", actionReason, csrf),
                  "Refreshed all 7 leaderboard snapshots.",
                )
              }
            >
              Refresh All 7 Boards
            </button>
            <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                placeholder="Target User UUID to exclude/restore"
                value={exclUserId}
                onChange={(e) => setExclUserId(e.target.value)}
                style={{ width: 260 }}
              />
              <input
                placeholder="Exclusion reason"
                value={exclReason}
                onChange={(e) => setExclReason(e.target.value)}
                style={{ width: 220 }}
              />
              <button
                type="button"
                onClick={() =>
                  void runMut(
                    (csrf) =>
                      progressionAdminApi.excludeUserLeaderboard(
                        { targetUserId: exclUserId, excluded: true, reason: exclReason },
                        csrf,
                      ),
                    "Excluded user from public leaderboards.",
                  )
                }
              >
                Exclude User
              </button>
              <button
                type="button"
                onClick={() =>
                  void runMut(
                    (csrf) =>
                      progressionAdminApi.excludeUserLeaderboard(
                        { targetUserId: exclUserId, excluded: false, reason: exclReason },
                        csrf,
                      ),
                    "Restored user leaderboard eligibility.",
                  )
                }
              >
                Restore User
              </button>
            </div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Board Key</th>
                <th style={{ padding: 5 }}>Name</th>
                <th style={{ padding: 5 }}>Window</th>
                <th style={{ padding: 5 }}>Enabled</th>
              </tr>
            </thead>
            <tbody>
              {((data?.definitions as Array<Record<string, unknown>>) ?? []).map((b) => (
                <tr key={String(b.boardKey)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>
                    <strong>{String(b.boardKey)}</strong>
                  </td>
                  <td style={{ padding: 5 }}>{String(b.name)}</td>
                  <td style={{ padding: 5 }}>{String(b.windowType)}</td>
                  <td style={{ padding: 5 }}>{b.isEnabled ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "fraud" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Fraud &amp; Anti-Abuse Queue (Human Review — Shared IP Never Auto-Punished)
          </h2>
          <div style={{ marginBottom: 8 }}>
            <input
              placeholder="Disposition audit reason (5+ chars)..."
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              style={{ width: 320 }}
            />
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>User</th>
                <th style={{ padding: 5 }}>Signal</th>
                <th style={{ padding: 5 }}>Severity</th>
                <th style={{ padding: 5 }}>Status</th>
                <th style={{ padding: 5 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((s) => (
                <tr key={String(s.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>{String(s.username)}</td>
                  <td style={{ padding: 5 }}>{String(s.signalType)}</td>
                  <td style={{ padding: 5 }}>{String(s.severity)}</td>
                  <td style={{ padding: 5 }}>{String(s.status)}</td>
                  <td style={{ padding: 5, display: "flex", gap: 4 }}>
                    {s.status === "open" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void runMut(
                              (csrf) =>
                                progressionAdminApi.resolveFraud(
                                  String(s.id),
                                  { disposition: "dismissed", reason: actionReason },
                                  csrf,
                                ),
                              "Fraud signal dismissed.",
                            )
                          }
                        >
                          Dismiss
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runMut(
                              (csrf) =>
                                progressionAdminApi.resolveFraud(
                                  String(s.id),
                                  { disposition: "confirmed_freeze", reason: actionReason },
                                  csrf,
                                ),
                              "Confirmed fraud & applied progression freeze.",
                            )
                          }
                        >
                          Freeze &amp; Exclude
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === "adjustments" && (
        <div style={{ border: "1px solid #cbd5e1", padding: 12, background: "#ffffff" }}>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>
            Manual Bounded XP Adjustment (+/- 5,000 XP max, Anti-Self-Award Enforced)
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 460 }}>
            <input
              placeholder="Target User UUID"
              value={adjUserId}
              onChange={(e) => setAdjUserId(e.target.value)}
            />
            <input
              type="number"
              placeholder="XP Delta (e.g. 50 or -50)"
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
            />
            <input
              placeholder="Mandatory audit reason (5+ chars)"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
            />
            <button
              type="button"
              onClick={() =>
                void runMut(
                  (csrf) =>
                    progressionAdminApi.createAdjustment(
                      { targetUserId: adjUserId, xpDelta: Number(adjDelta), reason: adjReason },
                      csrf,
                    ),
                  "Recorded bounded manual XP adjustment.",
                )
              }
            >
              Submit Adjustment
            </button>
          </div>
        </div>
      )}

      {!loading && tab === "reconciliation" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Ledger-to-Projection Reconciliation</h2>
          <div style={{ marginBottom: 10, display: "flex", gap: 8 }}>
            <input
              placeholder="Reconciliation audit reason..."
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              style={{ width: 280 }}
            />
            <button
              type="button"
              onClick={() =>
                void runMut(
                  (csrf) => progressionAdminApi.runReconciliation(actionReason, csrf),
                  "Reconciliation & completion rate refresh complete.",
                )
              }
            >
              Run Reconciliation Now
            </button>
          </div>
          <pre
            style={{
              background: "#f8fafc",
              border: "1px solid #cbd5e1",
              padding: 10,
              fontSize: 11,
            }}
          >
            {JSON.stringify(data, null, 2)}
          </pre>
        </div>
      )}

      {!loading && tab === "audit" && (
        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Immutable Progression Admin Audit Trail</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ background: "#e2e8f0", textAlign: "left" }}>
                <th style={{ padding: 5 }}>Time</th>
                <th style={{ padding: 5 }}>Staff Actor</th>
                <th style={{ padding: 5 }}>Action</th>
                <th style={{ padding: 5 }}>Target</th>
                <th style={{ padding: 5 }}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {((data?.items as Array<Record<string, unknown>>) ?? []).map((a) => (
                <tr key={String(a.id)} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: 5 }}>{String(a.created_at).slice(0, 19)}</td>
                  <td style={{ padding: 5 }}>{String(a.actor_username)}</td>
                  <td style={{ padding: 5 }}>
                    <strong>{String(a.action_type)}</strong>
                  </td>
                  <td style={{ padding: 5 }}>
                    {String(a.target_username ?? a.target_entity_id ?? "-")}
                  </td>
                  <td style={{ padding: 5 }}>{String(a.reason)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function AdminProgressionPage() {
  return (
    <AdminShell title="Trust, XP, Ranks, Achievements & Leaderboards">
      <ProgressionAdminContent />
    </AdminShell>
  );
}
