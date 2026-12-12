"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, useAdminContext } from "../../../components/admin/AdminShell";
import {
  AccessDeniedPanel,
  FeedbackBanner,
  StepUpNotice,
  fmtDateTime,
  hasPermission,
  statusBadgeClass,
  useAdminAction,
} from "../../../components/admin/phase11-ui";
import {
  NOTIFICATION_CHANNEL_OPTIONS,
  activateNotificationTemplate,
  createNotificationTemplate,
  fetchNotificationChannels,
  fetchNotificationDiagnostics,
  fetchNotificationTemplates,
  previewNotificationTemplate,
  sendNotificationLocalTest,
  updateNotificationChannel,
  type NotificationChannelConfigRow,
  type NotificationChannelKey,
  type NotificationDiagnostics,
  type NotificationTemplateRow,
} from "../../../lib/admin-api";

const VIEWS = ["Templates", "Channel Configs", "Delivery Diagnostics"] as const;
type View = (typeof VIEWS)[number];

const TEMPLATE_VARIABLES = [
  "username",
  "display_name",
  "site_name",
  "action_url",
  "incident_ref",
  "reason",
  "expires_at",
] as const;

const FIXED_DELIVERY: Record<NotificationChannelKey, string> = {
  in_app: "local_db",
  email: "outbox_local_mailpit_only",
  push_stub: "disabled",
};

function NotificationsWorkspace() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const { feedback, setFeedback, run, busy } = useAdminAction();
  const [view, setView] = useState<View>("Templates");

  const [templates, setTemplates] = useState<NotificationTemplateRow[]>([]);
  const [channels, setChannels] = useState<NotificationChannelConfigRow[]>([]);
  const [diagnostics, setDiagnostics] = useState<NotificationDiagnostics | null>(null);
  const [channelsDenied, setChannelsDenied] = useState(false);

  // create template
  const [tKey, setTKey] = useState("");
  const [tChannel, setTChannel] = useState<NotificationChannelKey>("email");
  const [tLocale, setTLocale] = useState("en");
  const [tSubject, setTSubject] = useState("");
  const [tBody, setTBody] = useState("");

  // preview
  const [preview, setPreview] = useState<{ subject: string; body: string; source: string } | null>(
    null,
  );

  const canManage = hasPermission(rbac, "notifications.templates.manage");
  const canReadChannels = hasPermission(rbac, "notifications.channels.read");

  const loadTemplates = useCallback(async () => {
    try {
      setTemplates((await fetchNotificationTemplates()).items);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load templates.",
      });
    }
  }, [setFeedback]);

  const loadChannels = useCallback(async () => {
    try {
      setChannels((await fetchNotificationChannels()).items);
      setChannelsDenied(false);
    } catch (err) {
      setChannelsDenied(true);
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load channels.",
      });
    }
  }, [setFeedback]);

  const loadDiagnostics = useCallback(async () => {
    try {
      setDiagnostics(await fetchNotificationDiagnostics());
    } catch (err) {
      setDiagnostics(null);
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load diagnostics.",
      });
    }
  }, [setFeedback]);

  useEffect(() => {
    if (view === "Templates" && canManage) void loadTemplates();
    else if (view === "Channel Configs" && canReadChannels) void loadChannels();
    else if (view === "Delivery Diagnostics" && canReadChannels) void loadDiagnostics();
  }, [view, canManage, canReadChannels, loadTemplates, loadChannels, loadDiagnostics]);

  function requireStepUp(): boolean {
    if (rbac?.stepUpFresh) return true;
    openStepUpDialog();
    setFeedback({ kind: "error", text: "Fresh step-up MFA is required for this action." });
    return false;
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await run(
      (csrf) =>
        createNotificationTemplate(
          {
            templateKey: tKey.trim(),
            channel: tChannel,
            locale: tLocale.trim() || undefined,
            subjectTemplate: tSubject,
            bodyTemplate: tBody,
          },
          csrf,
        ),
      "Draft template created (plain text only; allowlisted variables).",
    );
    if (res) {
      setTKey("");
      setTSubject("");
      setTBody("");
      await loadTemplates();
    }
  }

  async function handlePreview(input: {
    templateId?: string;
    subjectTemplate?: string;
    bodyTemplate?: string;
  }) {
    setPreview(null);
    const res = await run(
      (csrf) => previewNotificationTemplate(input, csrf),
      "Preview rendered with synthetic sample data. Nothing was sent.",
    );
    if (res) setPreview({ ...res.rendered, source: res.source });
  }

  async function handleActivate(t: NotificationTemplateRow) {
    if (!requireStepUp()) return;
    if (
      !window.confirm(
        `Activate template ${t.templateKey} v${t.version}? The previous active version is retired.`,
      )
    )
      return;
    const res = await run(
      (csrf) => activateNotificationTemplate(t.id, csrf),
      "Template activated.",
    );
    if (res) await loadTemplates();
  }

  async function handleTestSend(t: NotificationTemplateRow) {
    if (!requireStepUp()) return;
    const res = await run(
      (csrf) => sendNotificationLocalTest(t.id, csrf),
      (r) =>
        `Local test queued (${r.delivery}) for YOU only. Check the local Mailpit inbox. Outbox event ${r.outboxEventId}.`,
    );
    if (res) setPreview(null);
  }

  async function handleToggleChannel(c: NotificationChannelConfigRow) {
    if (!requireStepUp()) return;
    const res = await run(
      (csrf) => updateNotificationChannel(c.channel, { enabled: !c.enabled }, csrf),
      `Channel ${c.channel} ${c.enabled ? "disabled" : "enabled"}.`,
    );
    if (res) await loadChannels();
  }

  if (rbac && !canManage && !canReadChannels) {
    return (
      <AccessDeniedPanel
        testId="notifications-rbac-denied"
        title="Notifications Administration Access Denied"
        required="notifications.templates.manage or notifications.channels.read"
        rbac={rbac}
      />
    );
  }

  return (
    <div
      data-testid="notifications-workspace"
      style={{ fontFamily: "Verdana, Arial, Helvetica, sans-serif" }}
    >
      <div className="admin-panel" style={{ marginBottom: 12 }}>
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Notifications Administration</h2>
          <StepUpNotice fresh={Boolean(rbac?.stepUpFresh)} onVerify={openStepUpDialog} />
        </div>
        <div className="admin-panel-body">
          <div className="admin-banner" data-testid="notifications-local-only-notice">
            <strong>Local delivery only.</strong> No production email, SMS or push provider can be
            configured. Email is locked to the local outbox → Mailpit; push is a disabled stub.
            Previews never send. A test send queues exactly one message addressed to{" "}
            <em>your own</em> account in local/test environments.
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                data-testid={`notifications-view-${v.toLowerCase().replace(/\s+/g, "-")}`}
                className={`admin-btn${view === v ? "" : " admin-btn-secondary"}`}
                onClick={() => setView(v)}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      <FeedbackBanner feedback={feedback} />

      {view === "Templates" &&
        (!canManage ? (
          <div className="admin-banner admin-banner-error">
            Template management requires notifications.templates.manage.
          </div>
        ) : (
          <>
            <div className="admin-panel">
              <div className="admin-panel-head">
                <h3 className="admin-panel-title">Templates</h3>
              </div>
              <div className="admin-panel-body">
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Channel</th>
                        <th>Locale</th>
                        <th>Ver.</th>
                        <th>Status</th>
                        <th>Updated</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {templates.length === 0 ? (
                        <tr>
                          <td colSpan={7}>No templates yet.</td>
                        </tr>
                      ) : (
                        templates.map((t) => (
                          <tr key={t.id}>
                            <td className="admin-mono">{t.templateKey}</td>
                            <td>{t.channel}</td>
                            <td>{t.locale}</td>
                            <td>{t.version}</td>
                            <td>
                              <span className={statusBadgeClass(t.status)}>{t.status}</span>
                            </td>
                            <td>{fmtDateTime(t.updatedAt)}</td>
                            <td>
                              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-secondary"
                                  disabled={busy}
                                  onClick={() => void handlePreview({ templateId: t.id })}
                                >
                                  Preview
                                </button>
                                {t.status === "draft" && (
                                  <button
                                    type="button"
                                    className="admin-btn"
                                    disabled={busy}
                                    onClick={() => void handleActivate(t)}
                                  >
                                    Activate
                                  </button>
                                )}
                                {t.status === "active" && (
                                  <button
                                    type="button"
                                    className="admin-btn admin-btn-secondary"
                                    disabled={busy}
                                    onClick={() => void handleTestSend(t)}
                                  >
                                    Local Test Send
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {preview && (
                  <div
                    className="admin-banner"
                    style={{ marginTop: 10 }}
                    data-testid="notification-preview"
                  >
                    <strong>Preview ({preview.source}) — synthetic data, not sent</strong>
                    <div style={{ marginTop: 4 }}>
                      <strong>Subject:</strong> {preview.subject}
                    </div>
                    <pre
                      className="admin-mono"
                      style={{ whiteSpace: "pre-wrap", margin: "4px 0 0" }}
                    >
                      {preview.body}
                    </pre>
                  </div>
                )}
              </div>
            </div>

            <div className="admin-panel">
              <div className="admin-panel-head">
                <h3 className="admin-panel-title">Create Draft Template</h3>
              </div>
              <div className="admin-panel-body">
                <p style={{ marginTop: 0, fontSize: 12.5 }}>
                  Plain text only (HTML is rejected). Allowed variables:{" "}
                  {TEMPLATE_VARIABLES.map((v) => (
                    <code key={v} style={{ marginRight: 6 }}>{`{{${v}}}`}</code>
                  ))}
                </p>
                <form
                  onSubmit={(e) => void handleCreate(e)}
                  style={{ display: "grid", gap: 8, maxWidth: 760 }}
                >
                  <div className="admin-toolbar">
                    <div className="admin-field">
                      <label htmlFor="nt-key">Template key (a-z 0-9 . _ -)</label>
                      <input
                        id="nt-key"
                        className="admin-input admin-mono"
                        value={tKey}
                        onChange={(e) => setTKey(e.target.value)}
                        pattern="[a-z0-9._-]{3,64}"
                        required
                      />
                    </div>
                    <div className="admin-field">
                      <label htmlFor="nt-ch">Channel</label>
                      <select
                        id="nt-ch"
                        className="admin-select"
                        value={tChannel}
                        onChange={(e) => setTChannel(e.target.value as NotificationChannelKey)}
                      >
                        {NOTIFICATION_CHANNEL_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="admin-field">
                      <label htmlFor="nt-loc">Locale</label>
                      <input
                        id="nt-loc"
                        className="admin-input"
                        style={{ width: 80 }}
                        value={tLocale}
                        onChange={(e) => setTLocale(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="admin-field">
                    <label htmlFor="nt-sub">Subject (≤200)</label>
                    <input
                      id="nt-sub"
                      className="admin-input"
                      value={tSubject}
                      onChange={(e) => setTSubject(e.target.value)}
                      maxLength={200}
                      required
                    />
                  </div>
                  <div className="admin-field">
                    <label htmlFor="nt-body">Body (≤8000)</label>
                    <textarea
                      id="nt-body"
                      className="admin-textarea"
                      rows={6}
                      value={tBody}
                      onChange={(e) => setTBody(e.target.value)}
                      maxLength={8000}
                      required
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      disabled={busy || !tSubject || !tBody}
                      onClick={() =>
                        void handlePreview({ subjectTemplate: tSubject, bodyTemplate: tBody })
                      }
                    >
                      Preview Draft Text
                    </button>
                    <button type="submit" className="admin-btn" disabled={busy}>
                      Create Draft
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </>
        ))}

      {view === "Channel Configs" && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Channel Configurations</h3>
            <span className="admin-badge admin-badge-ok">productionProvidersAllowed: false</span>
          </div>
          <div className="admin-panel-body">
            {channelsDenied ? (
              <div className="admin-banner admin-banner-error">
                Channel configuration could not be loaded for your session.
              </div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Channel</th>
                      <th>Enabled</th>
                      <th>Delivery (locked)</th>
                      <th>Updated</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {channels.length === 0 ? (
                      <tr>
                        <td colSpan={5}>No channel rows.</td>
                      </tr>
                    ) : (
                      channels.map((c) => (
                        <tr key={c.channel}>
                          <td>
                            <strong>{c.channel}</strong>
                          </td>
                          <td>
                            <span
                              className={
                                c.enabled
                                  ? "admin-badge admin-badge-ok"
                                  : "admin-badge admin-badge-muted"
                              }
                            >
                              {c.enabled ? "enabled" : "disabled"}
                            </span>
                          </td>
                          <td>
                            <span
                              className="admin-badge"
                              data-testid={`channel-delivery-${c.channel}`}
                            >
                              {String(c.config?.delivery ?? FIXED_DELIVERY[c.channel])}
                            </span>
                            {c.channel === "email" && (
                              <div style={{ fontSize: 11.5, color: "#4e607b" }}>
                                Locked to local Mailpit via the transactional outbox.
                              </div>
                            )}
                            {c.channel === "push_stub" && (
                              <div style={{ fontSize: 11.5, color: "#4e607b" }}>
                                Stub only — cannot be enabled.
                              </div>
                            )}
                          </td>
                          <td>{fmtDateTime(c.updatedAt)}</td>
                          <td>
                            {canManage && c.channel !== "push_stub" ? (
                              <button
                                type="button"
                                className="admin-btn admin-btn-secondary"
                                disabled={busy}
                                onClick={() => void handleToggleChannel(c)}
                              >
                                {c.enabled ? "Disable" : "Enable"} (Step-Up)
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <p style={{ fontSize: 11.5, color: "#4e607b", marginBottom: 0 }}>
              Provider hosts, keys, tokens or endpoints cannot be entered here; the API refuses any
              provider-like configuration and records the attempt.
            </p>
          </div>
        </div>
      )}

      {view === "Delivery Diagnostics" && (
        <div className="admin-panel" data-testid="notifications-diagnostics">
          <div className="admin-panel-head">
            <h3 className="admin-panel-title">Delivery Diagnostics (outbox counts only)</h3>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => void loadDiagnostics()}
            >
              Refresh
            </button>
          </div>
          <div className="admin-panel-body">
            {!diagnostics ? (
              <p style={{ margin: 0 }}>No diagnostics loaded.</p>
            ) : (
              <>
                <p style={{ marginTop: 0, fontSize: 12.5 }}>
                  Generated {fmtDateTime(diagnostics.generatedAt)} · external delivery:{" "}
                  <span className="admin-badge admin-badge-muted">
                    {diagnostics.externalDelivery}
                  </span>{" "}
                  · oldest pending age:{" "}
                  {diagnostics.oldestPendingAgeSeconds === null
                    ? "none pending"
                    : `${diagnostics.oldestPendingAgeSeconds}s`}
                  . No payloads or recipients are exposed here.
                </p>
                <div className="admin-kpi-grid">
                  {Object.entries(diagnostics.outboxStatusCounts).length === 0 ? (
                    <div className="admin-kpi-card">
                      <div className="admin-kpi-label">Outbox rows</div>
                      <div className="admin-kpi-value">0</div>
                      <div className="admin-kpi-sub">No outbox events recorded</div>
                    </div>
                  ) : (
                    Object.entries(diagnostics.outboxStatusCounts).map(([status, count]) => (
                      <div key={status} className="admin-kpi-card">
                        <div className="admin-kpi-label">Outbox · {status}</div>
                        <div className="admin-kpi-value">{count}</div>
                        <div className="admin-kpi-sub">All time</div>
                      </div>
                    ))
                  )}
                </div>
                <h4 style={{ fontSize: 12.5, margin: "12px 0 4px" }}>
                  Last {diagnostics.recentWindowDays} days by event type
                </h4>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Event type</th>
                        <th>Status</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diagnostics.recentByEventType.length === 0 ? (
                        <tr>
                          <td colSpan={3}>No events in window.</td>
                        </tr>
                      ) : (
                        diagnostics.recentByEventType.map((r) => (
                          <tr key={`${r.eventType}-${r.status}`}>
                            <td className="admin-mono">{r.eventType}</td>
                            <td>
                              <span className={statusBadgeClass(r.status)}>{r.status}</span>
                            </td>
                            <td>{r.count}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <h4 style={{ fontSize: 12.5, margin: "12px 0 4px" }}>Channels</h4>
                <ul style={{ margin: "0 0 0 18px", padding: 0, fontSize: 12.5 }}>
                  {diagnostics.channels.map((c) => (
                    <li key={c.channel}>
                      {c.channel}: {c.enabled ? "enabled" : "disabled"} · delivery{" "}
                      {String(c.delivery)}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminNotificationsPage() {
  return (
    <AdminShell title="Notifications Administration">
      <NotificationsWorkspace />
    </AdminShell>
  );
}
