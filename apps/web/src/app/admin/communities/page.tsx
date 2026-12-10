"use client";

import { useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "@/components/admin/AdminShell";
import { phase8Api } from "@/lib/phase8-api";

const COMMUNITIES_ADMIN_VIEWS = [
  "Overview",
  "All Communities",
  "Pending Approval",
  "Reported Communities",
  "Reported Discussions",
  "Member Inspector",
  "Community Status",
  "Categories",
  "Invitations & Signals",
  "Moderation Queue",
  "Eligibility & Config",
  "Analytics",
  "Audit Logs",
] as const;

type CommunitiesAdminView = (typeof COMMUNITIES_ADMIN_VIEWS)[number];

function CommunitiesAdminInner() {
  const { rbac } = useAdminContext();
  const [view, setView] = useState<CommunitiesAdminView>("Overview");
  const [payload, setPayload] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Member Inspector (View 6)
  const [memberCommId, setMemberCommId] = useState("");
  const [overrideUserId, setOverrideUserId] = useState("");
  const [overrideRole, setOverrideRole] = useState("member");
  const [overrideReason, setOverrideReason] = useState("");

  // Status (View 7)
  const [statusCommId, setStatusCommId] = useState("");
  const [nextStatus, setNextStatus] = useState<"active" | "restricted" | "quarantined" | "removed">(
    "restricted",
  );
  const [statusReason, setStatusReason] = useState("");

  // Category (View 8)
  const [catSlug, setCatSlug] = useState("");
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [catReason, setCatReason] = useState("");

  // Eligibility Config (View 11)
  const [eligMode, setEligMode] = useState("local_trust_only");
  const [minAgeDays, setMinAgeDays] = useState("0");
  const [maxOwned, setMaxOwned] = useState("3");
  const [cfgReason, setCfgReason] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      setNotice(null);
      let res;
      switch (view) {
        case "Overview":
          res = await phase8Api.adminCommunitiesOverview();
          break;
        case "All Communities":
          res = await phase8Api.adminCommunitiesListAll();
          break;
        case "Pending Approval":
          res = await phase8Api.adminCommunitiesPending();
          break;
        case "Reported Communities":
          res = await phase8Api.adminCommunitiesReports("communities");
          break;
        case "Reported Discussions":
          res = await phase8Api.adminCommunitiesReports("discussions");
          break;
        case "Categories":
          res = await phase8Api.adminCommunitiesCategories();
          break;
        case "Invitations & Signals":
          res = await phase8Api.adminCommunitiesInvitationSignals();
          break;
        case "Moderation Queue":
          res = await phase8Api.adminCommunitiesModerationQueue();
          break;
        case "Eligibility & Config":
          res = await phase8Api.adminCommunitiesGetConfig();
          break;
        case "Analytics":
          res = await phase8Api.adminCommunitiesAnalytics();
          break;
        case "Audit Logs":
          res = await phase8Api.adminCommunitiesAuditLogs();
          break;
        default:
          setPayload(null);
          setLoading(false);
          return;
      }
      if (!active) return;
      if (res.ok) {
        setPayload(res.data);
      } else {
        setError(`${res.error.code}: ${res.error.message}`);
        setPayload(null);
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [view]);

  async function handleInspectMembers(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await phase8Api.adminCommunitiesMembers(memberCommId.trim());
    if (res.ok) setPayload(res.data);
    else setError(`${res.error.code}: ${res.error.message}`);
  }

  async function handleOverrideMember(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminCommunitiesOverrideMember(
      memberCommId.trim(),
      { targetUserId: overrideUserId.trim(), role: overrideRole, reason: overrideReason.trim() },
      rbac.csrfToken,
    );
    if (res.ok) setNotice("Community member override recorded.");
    else setError(`${res.error.code}: ${res.error.message}`);
  }

  async function handleSetStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminCommunitiesSetStatus(
      statusCommId.trim(),
      { status: nextStatus, reason: statusReason.trim() },
      rbac.csrfToken,
    );
    if (res.ok) setNotice(`Community status updated to '${nextStatus}'.`);
    else setError(`${res.error.code}: ${res.error.message}`);
  }

  async function handleUpsertCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminCommunitiesUpsertCategory(
      {
        slug: catSlug.trim(),
        name: catName.trim(),
        description: catDesc.trim() || undefined,
        reason: catReason.trim(),
      },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Category saved.");
      const list = await phase8Api.adminCommunitiesCategories();
      if (list.ok) setPayload(list.data);
    } else {
      setError(`${res.error.code}: ${res.error.message}`);
    }
  }

  async function handleUpdateConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminCommunitiesUpdateConfig(
      {
        eligibilityMode: eligMode,
        minAccountAgeDays: Number(minAgeDays),
        maxOwnedCommunitiesPerUser: Number(maxOwned),
        reason: cfgReason.trim(),
      },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Communities policy configuration updated.");
      setPayload(res.data);
    } else {
      setError(`${res.error.code}: ${res.error.message}`);
    }
  }

  return (
    <div style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}>
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Communities Administration (13 Views)</h2>
          <span className="admin-badge">Live DB Aggregates · Audited Actions</span>
        </div>
        <div className="admin-panel-body" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {COMMUNITIES_ADMIN_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              className={`admin-btn${view === v ? "" : " admin-btn-secondary"}`}
              onClick={() => setView(v)}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="admin-banner admin-banner-error">{error}</div>}
      {notice && <div className="admin-banner admin-banner-ok">{notice}</div>}

      {view === "Member Inspector" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Inspect &amp; Override Community Members</h3>
          </div>
          <div className="admin-panel-body" style={{ display: "grid", gap: 10 }}>
            <form
              onSubmit={(e) => void handleInspectMembers(e)}
              style={{ display: "flex", gap: 6 }}
            >
              <input
                className="admin-input"
                placeholder="Community UUID"
                value={memberCommId}
                onChange={(e) => setMemberCommId(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Load Members
              </button>
            </form>
            <form
              onSubmit={(e) => void handleOverrideMember(e)}
              style={{ display: "grid", gap: 6 }}
            >
              <input
                className="admin-input"
                placeholder="Target User UUID"
                value={overrideUserId}
                onChange={(e) => setOverrideUserId(e.target.value)}
                required
              />
              <select
                className="admin-input"
                value={overrideRole}
                onChange={(e) => setOverrideRole(e.target.value)}
              >
                <option value="member">Member</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
              <input
                className="admin-input"
                placeholder="Override reason"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Apply Member Override
              </button>
            </form>
          </div>
        </div>
      )}

      {view === "Community Status" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Restrict, Quarantine, Remove or Restore Community</h3>
          </div>
          <div className="admin-panel-body">
            <form onSubmit={(e) => void handleSetStatus(e)} style={{ display: "grid", gap: 8 }}>
              <input
                className="admin-input"
                placeholder="Community UUID"
                value={statusCommId}
                onChange={(e) => setStatusCommId(e.target.value)}
                required
              />
              <select
                className="admin-input"
                value={nextStatus}
                onChange={(e) =>
                  setNextStatus(
                    e.target.value as "active" | "restricted" | "quarantined" | "removed",
                  )
                }
              >
                <option value="active">Active</option>
                <option value="restricted">Restricted</option>
                <option value="quarantined">Quarantined</option>
                <option value="removed">Removed</option>
              </select>
              <input
                className="admin-input"
                placeholder="Audit reason"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Update Community Status
              </button>
            </form>
          </div>
        </div>
      )}

      {view === "Categories" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Create or Update Community Category</h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={(e) => void handleUpsertCategory(e)}
              style={{ display: "grid", gap: 8 }}
            >
              <input
                className="admin-input"
                placeholder="Category slug (e.g. retro-computing)"
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
                required
              />
              <input
                className="admin-input"
                placeholder="Display Name"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                required
              />
              <input
                className="admin-input"
                placeholder="Description"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
              />
              <input
                className="admin-input"
                placeholder="Audit reason"
                value={catReason}
                onChange={(e) => setCatReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Save Category
              </button>
            </form>
          </div>
        </div>
      )}

      {view === "Eligibility & Config" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Community Creation Eligibility &amp; Policy</h3>
          </div>
          <div className="admin-panel-body">
            <form onSubmit={(e) => void handleUpdateConfig(e)} style={{ display: "grid", gap: 8 }}>
              <select
                className="admin-input"
                value={eligMode}
                onChange={(e) => setEligMode(e.target.value)}
              >
                <option value="local_trust_only">local_trust_only</option>
                <option value="phase9_progression_required">
                  phase9_progression_required (fail-closed until Phase 9)
                </option>
              </select>
              <input
                className="admin-input"
                type="number"
                value={minAgeDays}
                onChange={(e) => setMinAgeDays(e.target.value)}
                placeholder="Min account age (days)"
              />
              <input
                className="admin-input"
                type="number"
                value={maxOwned}
                onChange={(e) => setMaxOwned(e.target.value)}
                placeholder="Max owned communities per user"
              />
              <input
                className="admin-input"
                placeholder="Change reason"
                value={cfgReason}
                onChange={(e) => setCfgReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Save Policy Version
              </button>
            </form>
          </div>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel-head">
          <h3 className="admin-panel-title">{view} — Live Server Data</h3>
        </div>
        <div className="admin-panel-body">
          {loading ? (
            <p>Loading communities admin data...</p>
          ) : payload ? (
            <pre
              className="admin-mono"
              style={{
                margin: 0,
                overflowX: "auto",
                background: "#f7f9fc",
                border: "1px solid #d3dce9",
                padding: 10,
                fontSize: 12,
              }}
            >
              {JSON.stringify(payload, null, 2)}
            </pre>
          ) : (
            <p className="admin-mono">No data loaded for this view yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminCommunitiesPage() {
  return (
    <AdminShell title="Communities Administration">
      <CommunitiesAdminInner />
    </AdminShell>
  );
}
