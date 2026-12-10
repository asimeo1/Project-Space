"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  evaluateCelebrationEligibility,
  type AuthoritativeConfirmationReceipt,
} from "@retro-social/themes";
import { useTheme } from "./ThemeProvider";

export function ThemedWindow({
  title,
  badge,
  actions,
  children,
  className = "",
}: {
  title: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ps-themed-window retro-panel ${className}`}>
      <header className="ps-themed-window-titlebar retro-panel-header">
        <div className="ps-themed-window-title">
          <span className="ps-window-chrome-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>{title}</span>
          {badge}
        </div>
        {actions && <div className="ps-themed-window-actions">{actions}</div>}
      </header>
      <div className="retro-panel-body">{children}</div>
    </section>
  );
}

export function ThemedButton({
  variant = "default",
  children,
  onClick,
  type = "button",
  disabled = false,
  className = "",
  ariaLabel,
}: {
  variant?: "default" | "primary" | "ghost" | "danger";
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const { playSound } = useTheme();

  function handleClick() {
    playSound("click");
    onClick?.();
  }

  const cls =
    variant === "primary"
      ? "retro-btn retro-btn-primary"
      : variant === "danger"
        ? "retro-btn ps-btn-danger"
        : variant === "ghost"
          ? "retro-btn ps-btn-ghost"
          : "retro-btn";

  return (
    <button
      type={type}
      disabled={disabled}
      aria-label={ariaLabel}
      className={`${cls} ps-touch-target ${className}`}
      onClick={handleClick}
    >
      {children}
    </button>
  );
}

export function ThemedBadge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "accent" | "success" | "warn" | "danger";
  children: ReactNode;
}) {
  return <span className={`ps-badge ps-badge-${tone}`}>{children}</span>;
}

export function ThemedTabs({
  tabs,
  activeId,
  onChange,
  ariaLabel,
}: {
  tabs: ReadonlyArray<{ id: string; label: string; count?: number }>;
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
}) {
  const { playSound } = useTheme();

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = tabs.findIndex((t) => t.id === activeId);
    if (idx === -1) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = tabs[(idx + 1) % tabs.length]!;
      onChange(next.id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length]!;
      onChange(prev.id);
    }
  }

  return (
    <div role="tablist" aria-label={ariaLabel} className="ps-tablist" onKeyDown={handleKeyDown}>
      {tabs.map((tab) => {
        const selected = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className={`ps-tab ps-touch-target${selected ? " is-active" : ""}`}
            onClick={() => {
              playSound("click");
              onChange(tab.id);
            }}
          >
            {tab.label}
            {typeof tab.count === "number" ? ` (${tab.count})` : ""}
          </button>
        );
      })}
    </div>
  );
}

export function ThemedTooltip({ content, children }: { content: string; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <span
      className="ps-tooltip-wrap"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <span aria-describedby={open ? id : undefined}>{children}</span>
      {open && (
        <span id={id} role="tooltip" className="ps-tooltip-bubble">
          {content}
        </span>
      )}
    </span>
  );
}

export function ThemedDropdownMenu({
  label,
  items,
}: {
  label: string;
  items: ReadonlyArray<{ id: string; label: string; onSelect: () => void; danger?: boolean }>;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: globalThis.MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="ps-dropdown-wrap">
      <button
        type="button"
        className="retro-btn ps-touch-target"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((p) => !p)}
      >
        {label} ▾
      </button>
      {open && (
        <ul id={menuId} role="menu" className="ps-dropdown-menu">
          {items.map((item) => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitem"
                className={`ps-dropdown-item ps-touch-target${item.danger ? " is-danger" : ""}`}
                onClick={() => {
                  item.onSelect();
                  setOpen(false);
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ThemedContextMenu({
  items,
  children,
}: {
  items: ReadonlyArray<{ id: string; label: string; onSelect: () => void }>;
  children: ReactNode;
}) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setPos(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [pos]);

  function handleContext(e: MouseEvent<HTMLDivElement>) {
    e.preventDefault();
    setPos({
      x: Math.min(e.clientX, window.innerWidth - 180),
      y: Math.min(e.clientY, window.innerHeight - 140),
    });
  }

  return (
    <div onContextMenu={handleContext} className="ps-context-target">
      {children}
      {pos && (
        <ul
          role="menu"
          className="ps-dropdown-menu ps-context-menu"
          style={{ left: pos.x, top: pos.y }}
        >
          {items.map((item) => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitem"
                className="ps-dropdown-item ps-touch-target"
                onClick={() => {
                  item.onSelect();
                  setPos(null);
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ThemedDialog({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ps-dialog-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ps-dialog-window retro-panel"
      >
        <div className="ps-themed-window-titlebar retro-panel-header">
          <strong id={titleId}>{title}</strong>
          <button
            ref={closeBtnRef}
            type="button"
            className="retro-btn ps-touch-target"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ✕
          </button>
        </div>
        <div className="retro-panel-body">{children}</div>
        {footer && <div className="ps-dialog-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function ThemedToast({
  message,
  tone = "info",
  onDismiss,
}: {
  message: string;
  tone?: "info" | "success" | "warn" | "error";
  onDismiss?: () => void;
}) {
  return (
    <div role="status" aria-live="polite" className={`ps-toast ps-toast-${tone}`}>
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          className="retro-btn ps-touch-target"
          onClick={onDismiss}
          aria-label="Dismiss notification"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function ThemedLoadingIndicator({ label = "Loading..." }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="ps-loading-state">
      <span className="ps-loading-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ThemedEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ps-empty-state">
      <div className="ps-state-title">{title}</div>
      <p className="ps-state-desc">{description}</p>
      {action && <div className="ps-state-action">{action}</div>}
    </div>
  );
}

export function ThemedErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="ps-error-state">
      <div className="ps-state-title">{title}</div>
      <p className="ps-state-desc">{message}</p>
      {onRetry && (
        <button type="button" className="retro-btn ps-touch-target" onClick={onRetry}>
          Try Again
        </button>
      )}
    </div>
  );
}

/**
 * State-Truthful Achievement / Rank Advancement Celebration.
 * STRICTLY enforces `evaluateCelebrationEligibility`: NEVER fires on HTTP 200/201 alone.
 */
export function ThemedAchievementCelebration({
  title,
  subtitle,
  receipt,
  httpStatus,
  onDismiss,
}: {
  title: string;
  subtitle: string;
  receipt: AuthoritativeConfirmationReceipt | Record<string, unknown> | null;
  httpStatus?: number;
  onDismiss?: () => void;
}) {
  const { effectivePreferences, playSound } = useTheme();
  const verdict = evaluateCelebrationEligibility({ receipt, httpStatus }, effectivePreferences);

  useEffect(() => {
    if (verdict.allowed) {
      playSound("celebration");
    }
  }, [verdict.allowed, playSound]);

  if (!verdict.allowed) {
    return null;
  }

  const kindLabel =
    verdict.receiptKind === "rank_advanced"
      ? "Authoritative Rank Advancement"
      : verdict.receiptKind === "supporter_entitlement_settled_future"
        ? "Authoritative Supporter Settlement"
        : "Authoritative Achievement Unlocked";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`ps-celebration-card ps-celebration-${verdict.mode}`}
      data-celebration-mode={verdict.mode}
      data-receipt-kind={verdict.receiptKind ?? "unknown"}
    >
      <div>
        <div className="ps-celebration-kicker">{kindLabel}</div>
        <div className="ps-celebration-title">{title}</div>
        <div className="ps-celebration-sub">{subtitle}</div>
        <div className="ps-celebration-meta">
          Mode: {verdict.mode} · Verified: {verdict.receiptKind}
        </div>
      </div>
      {onDismiss && (
        <button type="button" className="retro-btn ps-touch-target" onClick={onDismiss}>
          Close
        </button>
      )}
    </div>
  );
}

/**
 * Future Supporter Interface Contract Slot ONLY.
 * Phase 10 payment processing, Stripe/PayPal/crypto, and supporter purchases are NOT implemented.
 */
export function FutureSupporterSlot({ themeWorkingName }: { themeWorkingName: string }) {
  return (
    <div className="ps-supporter-slot" data-entitlement-contract="free_foundational_v1">
      <strong>Future Supporter Cosmetics Slot (Contract Only)</strong>
      <p>
        All 12 foundational themes (including {themeWorkingName}) are <strong>100% free</strong> for
        guests and members. Optional future supporter ornament packs are reserved as entitlement
        contracts only — no payments or purchases are active in Phase 9.5.
      </p>
    </div>
  );
}
