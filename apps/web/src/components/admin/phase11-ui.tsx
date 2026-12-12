"use client";

/**
 * Shared Phase 11 admin UI helpers (Verdana admin chrome only — never the public themed UI).
 * Keeps step-up handling, CSRF checks and feedback banners consistent across the new workspaces.
 */

import { useCallback, useState, type ReactNode } from "react";
import { isStepUpRequiredError, type StaffRbacContext } from "../../lib/admin-api";
import { useAdminContext } from "./AdminShell";

export type Feedback = { kind: "ok" | "error"; text: string } | null;

export function hasPermission(rbac: StaffRbacContext | null, permission: string): boolean {
  return Boolean(rbac?.permissions.includes(permission));
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

export function shortId(id: string | null | undefined): string {
  return id ? `${id.slice(0, 8)}…` : "—";
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Wraps an API write: requires a CSRF token, opens the step-up dialog when the server demands
 * fresh MFA, and records a success / error banner. Never swallows the underlying server message.
 */
export function useAdminAction() {
  const { rbac, openStepUpDialog } = useAdminContext();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async <T,>(
      fn: (csrfToken: string) => Promise<T>,
      okText: string | ((result: T) => string),
    ): Promise<T | undefined> => {
      setFeedback(null);
      if (!rbac?.csrfToken) {
        setFeedback({
          kind: "error",
          text: "Session CSRF token unavailable. Reload the page and sign in again.",
        });
        return undefined;
      }
      setBusy(true);
      try {
        const result = await fn(rbac.csrfToken);
        setFeedback({ kind: "ok", text: typeof okText === "function" ? okText(result) : okText });
        return result;
      } catch (err) {
        if (isStepUpRequiredError(err)) openStepUpDialog();
        setFeedback({
          kind: "error",
          text: err instanceof Error ? err.message : "Request failed.",
        });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [rbac?.csrfToken, openStepUpDialog],
  );

  return { feedback, setFeedback, run, busy };
}

export function FeedbackBanner({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
    <div
      role={feedback.kind === "error" ? "alert" : "status"}
      className={`admin-banner ${feedback.kind === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
    >
      {feedback.text}
    </div>
  );
}

export function StepUpNotice({ fresh, onVerify }: { fresh: boolean; onVerify: () => void }) {
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
      <span className={`admin-badge ${fresh ? "admin-badge-ok" : "admin-badge-warn"}`}>
        Step-Up MFA: {fresh ? "Fresh" : "Needed for consequential writes"}
      </span>
      {!fresh && (
        <button type="button" className="admin-btn admin-btn-secondary" onClick={onVerify}>
          Verify Step-Up
        </button>
      )}
    </span>
  );
}

export function AccessDeniedPanel({
  testId,
  title,
  required,
  rbac,
  children,
}: {
  testId: string;
  title: string;
  required: string;
  rbac: StaffRbacContext | null;
  children?: ReactNode;
}) {
  return (
    <div className="admin-panel" role="alert" data-testid={testId}>
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">{title}</h2>
        <span className="admin-badge admin-badge-danger">RBAC_REQUIRED</span>
      </div>
      <div className="admin-panel-body">
        <p style={{ marginTop: 0 }}>
          Your staff roles ({rbac?.roleKeys.join(", ") ?? "unknown"}) do not include{" "}
          <code>{required}</code>. This page issues no data requests you are not entitled to; the
          server independently enforces the same permission on every endpoint.
        </p>
        {children}
      </div>
    </div>
  );
}

export function severityBadgeClass(severity: string): string {
  if (severity === "critical" || severity === "high") return "admin-badge admin-badge-danger";
  if (severity === "medium") return "admin-badge admin-badge-warn";
  return "admin-badge";
}

export function statusBadgeClass(status: string): string {
  if (["resolved", "active", "ok", "approved", "accepted"].includes(status)) {
    return "admin-badge admin-badge-ok";
  }
  if (["escalated", "reopened", "pending", "proposed", "failed", "dead"].includes(status)) {
    return "admin-badge admin-badge-warn";
  }
  if (["revoked", "rejected", "expired", "retired", "draft"].includes(status)) {
    return "admin-badge admin-badge-muted";
  }
  return "admin-badge";
}
