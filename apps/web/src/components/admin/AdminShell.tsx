"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getDisplayTitle } from "@retro-social/branding";
import {
  AdminApiError,
  fetchStaffRbacMe,
  performStepUpMfa,
  type StaffRbacContext,
} from "../../lib/admin-api";

const ADMIN_DEPARTMENTS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/accounts", label: "Accounts" },
  { href: "/admin/staff", label: "Staff & Roles" },
  { href: "/admin/trust-safety", label: "Trust & Safety" },
  { href: "/admin/moderation", label: "Moderation Infra" },
  { href: "/admin/moderation/filters", label: "Filters & Links" },
  { href: "/admin/moderation/media", label: "Media Quarantine" },
  { href: "/admin/assets", label: "Asset Library" },
  { href: "/admin/layouts", label: "Community Layouts" },
  { href: "/admin/content", label: "Social Content" },
  { href: "/admin/blogs", label: "Blogs Portal" },
  { href: "/admin/bulletins", label: "Bulletins" },
  { href: "/admin/forums", label: "Classic Forums" },
  { href: "/admin/messaging", label: "Messaging & IM" },
  { href: "/admin/communities", label: "Communities" },
  { href: "/admin/progression", label: "Progression" },
  { href: "/admin/themes", label: "Global Themes" },
  { href: "/admin/finance", label: "Finance" },
  { href: "/admin/incidents", label: "Critical Incidents" },
  { href: "/admin/investigations", label: "Conversation Investigations" },
  { href: "/admin/creators", label: "Official Creators" },
  { href: "/admin/analytics", label: "Business Analytics" },
  { href: "/admin/seo", label: "SEO Management" },
  { href: "/admin/notifications", label: "Notifications Admin" },
  { href: "/admin/config", label: "Platform Configuration" },
  { href: "/admin/cases", label: "Moderation Cases" },
  { href: "/admin/enforcements", label: "Enforcement Actions" },
  { href: "/admin/appeals", label: "Appeals" },
  { href: "/admin/security-events", label: "Security Events" },
  { href: "/admin/audit-logs", label: "Audit Logs" },
  { href: "/admin/system-health", label: "System Health" },
  { href: "/admin/logs", label: "Central Logs" },
  { href: "/admin/infrastructure", label: "Infrastructure" },
  { href: "/admin/readiness", label: "Production Readiness" },
] as const;

interface AdminContextValue {
  rbac: StaffRbacContext | null;
  refreshRbac: () => Promise<void>;
  openStepUpDialog: () => void;
}

const AdminContext = createContext<AdminContextValue>({
  rbac: null,
  refreshRbac: async () => {},
  openStepUpDialog: () => {},
});

export function useAdminContext(): AdminContextValue {
  return useContext(AdminContext);
}

export function AdminShell({ title, children }: { title: string; children: ReactNode }) {
  const pathname = usePathname();
  const brandDisplayName = getDisplayTitle();

  const [rbac, setRbac] = useState<StaffRbacContext | null>(null);
  const [authError, setAuthError] = useState<{
    status: number;
    code: string;
    message: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpMessage, setStepUpMessage] = useState<string | null>(null);
  const [stepUpBusy, setStepUpBusy] = useState(false);

  const refreshRbac = useCallback(async () => {
    setLoading(true);
    setAuthError(null);
    try {
      const ctx = await fetchStaffRbacMe();
      setRbac(ctx);
    } catch (err) {
      setRbac(null);
      if (err instanceof AdminApiError) {
        setAuthError({ status: err.status, code: err.code, message: err.message });
      } else {
        setAuthError({
          status: 500,
          code: "ADMIN_UNAVAILABLE",
          message: "Unable to verify staff session with the server.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshRbac();
  }, [refreshRbac]);

  async function handleStepUpSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rbac?.csrfToken) return;
    setStepUpBusy(true);
    setStepUpMessage(null);
    try {
      await performStepUpMfa(stepUpCode.trim(), rbac.csrfToken);
      setStepUpCode("");
      setStepUpOpen(false);
      await refreshRbac();
    } catch (err) {
      setStepUpMessage(
        err instanceof Error ? err.message : "Step-up verification failed. Check your TOTP code.",
      );
    } finally {
      setStepUpBusy(false);
    }
  }

  return (
    <AdminContext.Provider
      value={{ rbac, refreshRbac, openStepUpDialog: () => setStepUpOpen(true) }}
    >
      <div className="admin-shell">
        <aside className="admin-sidebar" aria-label="Administration Departments">
          <div className="admin-sidebar-brand">
            <div className="admin-sidebar-title">{brandDisplayName} Admin</div>
            <div className="admin-sidebar-sub">Staff-Tier Protected Portal · Phase 12</div>
          </div>

          <nav className="admin-nav">
            {ADMIN_DEPARTMENTS.map((dept) => {
              const isActive =
                dept.href === "/admin" || dept.href === "/admin/moderation"
                  ? pathname === dept.href
                  : pathname?.startsWith(dept.href);
              return (
                <Link
                  key={dept.href}
                  href={dept.href}
                  className={`admin-nav-link${isActive ? " active" : ""}`}
                >
                  <span>{dept.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="admin-sidebar-footer">
            <div>Server-enforced RBAC &amp; MFA</div>
            <div style={{ marginTop: 4 }}>
              <Link href="/" style={{ color: "#bcd3f7" }}>
                Return to public site
              </Link>
            </div>
          </div>
        </aside>

        <div className="admin-main">
          <header className="admin-topbar">
            <div>
              <strong>{title}</strong>
            </div>
            <div className="admin-topbar-meta">
              {rbac ? (
                <>
                  <span className="admin-badge">Roles: {rbac.roleKeys.join(", ")}</span>
                  <span
                    className={`admin-badge ${
                      rbac.stepUpFresh ? "admin-badge-ok" : "admin-badge-warn"
                    }`}
                  >
                    Step-Up MFA: {rbac.stepUpFresh ? "Fresh" : "Required for sensitive actions"}
                  </span>
                  <button
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    onClick={() => setStepUpOpen(true)}
                  >
                    Verify Step-Up MFA
                  </button>
                </>
              ) : (
                <span className="admin-badge admin-badge-danger">Staff MFA Session Required</span>
              )}
            </div>
          </header>

          <main className="admin-content">
            {loading ? (
              <div className="admin-panel">
                <div className="admin-panel-body">Verifying staff-tier MFA session...</div>
              </div>
            ) : authError ? (
              <div className="admin-panel" role="alert">
                <div className="admin-panel-head">
                  <h2 className="admin-panel-title">Administration Access Restricted</h2>
                  <span className="admin-badge admin-badge-danger">{authError.code}</span>
                </div>
                <div className="admin-panel-body">
                  <p style={{ marginTop: 0 }}>{authError.message}</p>
                  <p className="admin-mono" style={{ color: "#4c5d78" }}>
                    All /v1/admin/* endpoints enforce live server-side staff role, mandatory MFA,
                    and explicit permission checks.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Link href="/login" className="admin-btn" style={{ textDecoration: "none" }}>
                      Sign In as Staff
                    </Link>
                    <Link
                      href="/account/security"
                      className="admin-btn admin-btn-secondary"
                      style={{ textDecoration: "none" }}
                    >
                      Manage MFA Security
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>

      {stepUpOpen && (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Step-Up MFA"
        >
          <div className="admin-modal">
            <h3 style={{ margin: "0 0 8px" }}>Step-Up Multi-Factor Authentication</h3>
            <p style={{ margin: "0 0 10px", fontSize: 12.5, color: "#445672" }}>
              Enter a current 6-digit TOTP authenticator code to satisfy recent step-up verification
              for sensitive role, PII, enforcement, and appeal actions. (Recovery codes do not
              satisfy step-up MFA.)
            </p>
            {stepUpMessage && (
              <div className="admin-banner admin-banner-error">{stepUpMessage}</div>
            )}
            <form onSubmit={handleStepUpSubmit}>
              <div className="admin-field" style={{ marginBottom: 10 }}>
                <label htmlFor="admin-stepup-code">6-Digit TOTP Code</label>
                <input
                  id="admin-stepup-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="admin-input"
                  value={stepUpCode}
                  onChange={(e) => setStepUpCode(e.target.value)}
                  placeholder="123456"
                  required
                />
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => setStepUpOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="admin-btn" disabled={stepUpBusy}>
                  {stepUpBusy ? "Verifying..." : "Verify TOTP"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminContext.Provider>
  );
}
