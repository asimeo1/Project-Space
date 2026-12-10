"use client";

import { useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "@/components/admin/AdminShell";
import { phase8Api } from "@/lib/phase8-api";

const MESSAGING_ADMIN_VIEWS = [
  "Overview",
  "Reported Messages",
  "Reported Conversations",
  "Reported Group Chats",
  "Moderation Queue",
  "Investigation Context",
  "Delivery Health",
  "Abuse Signals",
  "Restrictions & Locks",
  "Messaging Config",
  "Retention & Legal Holds",
  "Audit Logs",
] as const;

type MessagingAdminView = (typeof MESSAGING_ADMIN_VIEWS)[number];

function MessagingAdminInner() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [view, setView] = useState<MessagingAdminView>("Overview");
  const [payload, setPayload] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Investigation Context (View 6)
  const [invConvId, setInvConvId] = useState("");
  const [invGrantId, setInvGrantId] = useState("");
  const [invAnchorId, setInvAnchorId] = useState("");
  const [invReason, setInvReason] = useState("");

  // Restrictions & Locks (View 9)
  const [restTargetType, setRestTargetType] = useState<"message" | "conversation">("conversation");
  const [restTargetId, setRestTargetId] = useState("");
  const [restAction, setRestAction] = useState<"lock" | "quarantine" | "remove" | "restore">(
    "lock",
  );
  const [restReason, setRestReason] = useState("");

  // Legal Hold (View 11)
  const [holdTargetType, setHoldTargetType] = useState<"message" | "conversation">("conversation");
  const [holdTargetId, setHoldTargetId] = useState("");
  const [holdActive, setHoldActive] = useState(true);
  const [holdReason, setHoldReason] = useState("");

  // Config (View 10)
  const [cfgMaxLen, setCfgMaxLen] = useState("4000");
  const [cfgMaxGroup, setCfgMaxGroup] = useState("25");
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
          res = await phase8Api.adminMessagingOverview();
          break;
        case "Reported Messages":
          res = await phase8Api.adminMessagingReports("messages");
          break;
        case "Reported Conversations":
          res = await phase8Api.adminMessagingReports("conversations");
          break;
        case "Reported Group Chats":
          res = await phase8Api.adminMessagingReports("group-chats");
          break;
        case "Moderation Queue":
          res = await phase8Api.adminMessagingModerationQueue();
          break;
        case "Delivery Health":
          res = await phase8Api.adminMessagingDeliveryHealth();
          break;
        case "Abuse Signals":
          res = await phase8Api.adminMessagingAbuseSignals();
          break;
        case "Messaging Config":
          res = await phase8Api.adminMessagingGetConfig();
          break;
        case "Retention & Legal Holds":
          res = await phase8Api.adminMessagingLegalHolds();
          break;
        case "Audit Logs":
          res = await phase8Api.adminMessagingAuditLogs();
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

  async function handleInspectContext(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    setNotice(null);
    const res = await phase8Api.adminMessagingInspectContext(
      invConvId.trim(),
      {
        grantId: invGrantId.trim(),
        anchorMessageId: invAnchorId.trim() || undefined,
        reason: invReason.trim(),
      },
      rbac.csrfToken,
    );
    if (res.ok) {
      setPayload(res.data);
      setNotice("Investigation context loaded and recorded in immutable evidence_access_history.");
    } else {
      setError(`${res.error.code}: ${res.error.message}`);
    }
  }

  async function handleApplyRestriction(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminMessagingApplyRestriction(
      {
        targetType: restTargetType,
        targetId: restTargetId.trim(),
        action: restAction,
        reason: restReason.trim(),
      },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice(`Applied '${restAction}' to ${restTargetType} ${restTargetId.trim()}.`);
    } else {
      setError(`${res.error.code}: ${res.error.message}`);
    }
  }

  async function handleSetLegalHold(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminMessagingSetLegalHold(
      {
        targetType: holdTargetType,
        targetId: holdTargetId.trim(),
        legalHold: holdActive,
        reason: holdReason.trim(),
      },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice(`Legal hold updated (${holdActive ? "ENABLED" : "RELEASED"}).`);
      const refreshed = await phase8Api.adminMessagingLegalHolds();
      if (refreshed.ok) setPayload(refreshed.data);
    } else {
      setError(`${res.error.code}: ${res.error.message}`);
    }
  }

  async function handleUpdateConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setError(null);
    const res = await phase8Api.adminMessagingUpdateConfig(
      {
        maxMessageLength: Number(cfgMaxLen),
        maxGroupMembers: Number(cfgMaxGroup),
        reason: cfgReason.trim(),
      },
      rbac.csrfToken,
    );
    if (res.ok) {
      setNotice("Versioned messaging configuration updated.");
      setPayload(res.data);
    } else {
      setError(`${res.error.code}: ${res.error.message}`);
    }
  }

  return (
    <div style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}>
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">
            Messaging &amp; Instant Messenger Administration (12 Views)
          </h2>
          <span className="admin-badge">Zero Browsable Inbox · Grant-Bound T&amp;S Only</span>
        </div>
        <div className="admin-panel-body" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {MESSAGING_ADMIN_VIEWS.map((v) => (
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

      {view === "Investigation Context" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">
              Scoped Conversation Investigation (±10 Message Context Window)
            </h3>
            {!rbac?.stepUpFresh && (
              <button type="button" className="admin-btn" onClick={openStepUpDialog}>
                Verify Step-Up MFA First
              </button>
            )}
          </div>
          <div className="admin-panel-body">
            <p style={{ marginTop: 0, fontSize: 12.5 }}>
              Requires <code>investigations.conversation</code> permission, fresh Step-Up MFA, and
              an active target-bound <code>investigation_access_grants</code> row (
              <code>private_messages</code>). Every read is immutably logged to{" "}
              <code>evidence_access_history</code>.
            </p>
            <form
              onSubmit={(e) => void handleInspectContext(e)}
              style={{ display: "grid", gap: 8 }}
            >
              <input
                className="admin-input"
                placeholder="Conversation UUID"
                value={invConvId}
                onChange={(e) => setInvConvId(e.target.value)}
                required
              />
              <input
                className="admin-input"
                placeholder="Active Investigation Access Grant UUID"
                value={invGrantId}
                onChange={(e) => setInvGrantId(e.target.value)}
                required
              />
              <input
                className="admin-input"
                placeholder="Anchor Message UUID (optional)"
                value={invAnchorId}
                onChange={(e) => setInvAnchorId(e.target.value)}
              />
              <input
                className="admin-input"
                placeholder="Mandatory audit reason (min 10 chars)"
                value={invReason}
                onChange={(e) => setInvReason(e.target.value)}
                minLength={10}
                required
              />
              <button type="submit" className="admin-btn">
                Inspect Scoped Context
              </button>
            </form>
          </div>
        </div>
      )}

      {view === "Restrictions & Locks" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Apply Message or Conversation Restriction</h3>
          </div>
          <div className="admin-panel-body">
            <form
              onSubmit={(e) => void handleApplyRestriction(e)}
              style={{ display: "grid", gap: 8 }}
            >
              <select
                className="admin-input"
                value={restTargetType}
                onChange={(e) => setRestTargetType(e.target.value as "message" | "conversation")}
              >
                <option value="conversation">Conversation</option>
                <option value="message">Message</option>
              </select>
              <input
                className="admin-input"
                placeholder="Target UUID"
                value={restTargetId}
                onChange={(e) => setRestTargetId(e.target.value)}
                required
              />
              <select
                className="admin-input"
                value={restAction}
                onChange={(e) =>
                  setRestAction(e.target.value as "lock" | "quarantine" | "remove" | "restore")
                }
              >
                <option value="lock">Lock</option>
                <option value="quarantine">Quarantine</option>
                <option value="remove">Remove</option>
                <option value="restore">Restore</option>
              </select>
              <input
                className="admin-input"
                placeholder="Audit reason"
                value={restReason}
                onChange={(e) => setRestReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Execute Restriction
              </button>
            </form>
          </div>
        </div>
      )}

      {view === "Messaging Config" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Update Versioned Messaging Configuration</h3>
          </div>
          <div className="admin-panel-body">
            <form onSubmit={(e) => void handleUpdateConfig(e)} style={{ display: "grid", gap: 8 }}>
              <input
                className="admin-input"
                type="number"
                value={cfgMaxLen}
                onChange={(e) => setCfgMaxLen(e.target.value)}
                placeholder="Max message length"
              />
              <input
                className="admin-input"
                type="number"
                value={cfgMaxGroup}
                onChange={(e) => setCfgMaxGroup(e.target.value)}
                placeholder="Max group members"
              />
              <input
                className="admin-input"
                placeholder="Change reason"
                value={cfgReason}
                onChange={(e) => setCfgReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Save New Config Version
              </button>
            </form>
          </div>
        </div>
      )}

      {view === "Retention & Legal Holds" && (
        <div className="admin-panel" style={{ marginBottom: 12 }}>
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Set or Release Legal Hold</h3>
          </div>
          <div className="admin-panel-body">
            <form onSubmit={(e) => void handleSetLegalHold(e)} style={{ display: "grid", gap: 8 }}>
              <select
                className="admin-input"
                value={holdTargetType}
                onChange={(e) => setHoldTargetType(e.target.value as "message" | "conversation")}
              >
                <option value="conversation">Conversation</option>
                <option value="message">Message</option>
              </select>
              <input
                className="admin-input"
                placeholder="Target UUID"
                value={holdTargetId}
                onChange={(e) => setHoldTargetId(e.target.value)}
                required
              />
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={holdActive}
                  onChange={(e) => setHoldActive(e.target.checked)}
                />
                <span>Legal Hold Active (blocks retention purge)</span>
              </label>
              <input
                className="admin-input"
                placeholder="Legal hold reason"
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn">
                Update Legal Hold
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
            <p>Loading live telemetry...</p>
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

export default function AdminMessagingPage() {
  return (
    <AdminShell title="Messaging & Instant Messenger Admin">
      <MessagingAdminInner />
    </AdminShell>
  );
}
