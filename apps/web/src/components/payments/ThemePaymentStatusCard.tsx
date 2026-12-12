"use client";

import { evaluateCelebrationEligibility, type ThemeKey } from "@retro-social/themes";
import { useTheme } from "../themes/ThemeProvider";

interface ThemeVerificationStyle {
  label: string;
  borderColor: string;
  background: string;
  accentColor: string;
  textColor: string;
  badgeText: string;
  meterLabel: string;
}

/**
 * Distinct, theme-faithful verification & confirmation presentation across all 12 global themes.
 * Strictly honors Metro Pulse's black + dark green + light green identity and Classic's crisp bevels.
 */
const THEME_VERIFICATION_TREATMENTS: Record<ThemeKey, ThemeVerificationStyle> = {
  classic: {
    label: "Classic Verification Ledger",
    borderColor: "#2f5aa0",
    background: "#f2f6fb",
    accentColor: "#1e4b8f",
    textColor: "#142238",
    badgeText: "VERIFIED RECEIPT",
    meterLabel: "Server Confirmation Check",
  },
  cyberwave: {
    label: "Cyberwave Telemetry Verifier",
    borderColor: "#4f86b8",
    background: "#13202e",
    accentColor: "#78c6f2",
    textColor: "#e6f2ff",
    badgeText: "TELEMETRY CONFIRMED",
    meterLabel: "Conduit Verification Lock",
  },
  "aero-paradise": {
    label: "Aero Paradise Prism Receipt",
    borderColor: "#2a9bb5",
    background: "linear-gradient(180deg, #effbff 0%, #dcf4fb 100%)",
    accentColor: "#0e758f",
    textColor: "#0e3540",
    badgeText: "CRYSTAL VERIFIED",
    meterLabel: "Clarity Stream Confirmation",
  },
  "metro-pulse": {
    label: "Metro Pulse Signal Tile",
    borderColor: "#166534",
    background: "#060b07",
    accentColor: "#4ade80",
    textColor: "#dcfce7",
    badgeText: "SIGNAL LOCKED",
    meterLabel: "Greenline Verification Pulse",
  },
  "soft-club-99": {
    label: "Soft Club '99 Pastel Stamp",
    borderColor: "#7e8ec9",
    background: "#f7f5fc",
    accentColor: "#4c5fa3",
    textColor: "#232a47",
    badgeText: "STAMP CONFIRMED",
    meterLabel: "Lounge Verification Pass",
  },
  "sugar-exe": {
    label: "Sugar.exe Pixel Sticker",
    borderColor: "#c85b8e",
    background: "#fff5fa",
    accentColor: "#a82d6b",
    textColor: "#3d162a",
    badgeText: "STAR VERIFIED",
    meterLabel: "Pixel Ribbon Check",
  },
  "midnight-scene": {
    label: "Midnight Scene Velvet Seal",
    borderColor: "#6d4aa3",
    background: "#161124",
    accentColor: "#c099ff",
    textColor: "#efe9ff",
    badgeText: "VELVET SEALED",
    meterLabel: "Nightwatch Confirmation",
  },
  "liquid-chrome": {
    label: "Liquid Chrome Alloy Plate",
    borderColor: "#7d8896",
    background: "linear-gradient(180deg, #f3f6f9 0%, #dfe5ec 100%)",
    accentColor: "#334155",
    textColor: "#111827",
    badgeText: "ALLOY STAMPED",
    meterLabel: "Chrome Checksum Lock",
  },
  "virtual-sunset": {
    label: "Virtual Sunset Horizon Card",
    borderColor: "#b85a3a",
    background: "#241421",
    accentColor: "#f59e6b",
    textColor: "#ffefe6",
    badgeText: "HORIZON CONFIRMED",
    meterLabel: "Sunset Scan Verification",
  },
  "terminal-86": {
    label: "Terminal 86 Console Check",
    borderColor: "#3e8a45",
    background: "#0b140c",
    accentColor: "#6bf278",
    textColor: "#c9ffd0",
    badgeText: "[OK] SETTLED",
    meterLabel: "TTY-0 VERIFICATION",
  },
  "tokyo-pocket": {
    label: "Tokyo Pocket Cartridge Seal",
    borderColor: "#2e6d9e",
    background: "#f2f7fc",
    accentColor: "#1c5480",
    textColor: "#162636",
    badgeText: "POCKET CLEAR",
    meterLabel: "Cartridge Save Check",
  },
  "jelly-hardware": {
    label: "Jelly Hardware Shell Badge",
    borderColor: "#1f9494",
    background: "#eefcfc",
    accentColor: "#0f6e6e",
    textColor: "#103838",
    badgeText: "SHELL VERIFIED",
    meterLabel: "Hardware Link Check",
  },
};

export function ThemePaymentStatusCard({
  status,
  verificationOutcome,
  rewardDeliveryStatus,
  confirmationReceipt,
  isSyntheticTest,
  confirmations,
  requiredConfirmations,
}: {
  status: string;
  verificationOutcome: string;
  rewardDeliveryStatus: string;
  confirmationReceipt: {
    kind: "payment_settlement";
    settlementState: "confirmed_settled";
    invoicePublicRef: string;
    settledAt: string;
  } | null;
  isSyntheticTest: boolean;
  confirmations?: number;
  requiredConfirmations?: number;
}) {
  const { effectivePreferences } = useTheme();
  const activeThemeKey = effectivePreferences.themeKey;
  const style =
    THEME_VERIFICATION_TREATMENTS[activeThemeKey] ?? THEME_VERIFICATION_TREATMENTS.classic;

  const celebrationDecision = evaluateCelebrationEligibility(
    {
      receipt: confirmationReceipt
        ? {
            kind: "payment_settlement",
            settlementState: confirmationReceipt.settlementState,
            receiptId: confirmationReceipt.invoicePublicRef,
            confirmedAt: confirmationReceipt.settledAt,
          }
        : null,
    },
    {
      reducedMotionMode: effectivePreferences.reducedMotionMode,
      interactionAnimationsEnabled: effectivePreferences.interactionAnimationsEnabled,
    },
  );

  const isSettled =
    (status === "settled" || status === "completed") &&
    confirmationReceipt?.settlementState === "confirmed_settled";

  const isErrorState =
    status === "failed" ||
    status === "expired" ||
    status === "fraud_invalidated" ||
    status === "reversed" ||
    status === "disputed";

  const isExceptionState =
    status === "underpaid" || status === "overpaid" || status === "manual_review_required";

  return (
    <div
      data-testid="theme-payment-status-card"
      data-theme-key={activeThemeKey}
      data-celebration-mode={celebrationDecision.mode}
      role="status"
      aria-live="polite"
      style={{
        border: `2px solid ${isErrorState ? "#b91c1c" : isExceptionState ? "#b45309" : style.borderColor}`,
        background: style.background,
        color: style.textColor,
        padding: "12px 14px",
        marginBottom: "14px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          flexWrap: "wrap",
          marginBottom: "6px",
        }}
      >
        <strong style={{ fontSize: "12.5px", color: style.accentColor }}>
          {style.label} — {style.meterLabel}
        </strong>
        <span
          style={{
            fontSize: "11px",
            fontWeight: 700,
            padding: "2px 8px",
            border: `1px solid ${style.borderColor}`,
            background: isSettled ? style.accentColor : "transparent",
            color: isSettled
              ? activeThemeKey === "metro-pulse" ||
                activeThemeKey === "terminal-86" ||
                activeThemeKey === "cyberwave" ||
                activeThemeKey === "midnight-scene" ||
                activeThemeKey === "virtual-sunset"
                ? "#050906"
                : "#ffffff"
              : style.textColor,
          }}
        >
          {isSettled ? style.badgeText : status.replace(/_/g, " ").toUpperCase()}
        </span>
      </div>

      {isSyntheticTest && (
        <div
          style={{
            fontSize: "11px",
            fontWeight: 700,
            padding: "3px 7px",
            marginBottom: "6px",
            border: "1px dashed #b45309",
            display: "inline-block",
          }}
        >
          SYNTHETIC LOCAL TEST TRANSACTION — Not live money
        </div>
      )}

      <div style={{ fontSize: "12px", lineHeight: 1.5 }}>
        {isSettled ? (
          <>
            <strong>Server-verified settlement complete.</strong> Receipt{" "}
            <code>{confirmationReceipt.invoicePublicRef}</code> confirmed at{" "}
            {new Date(confirmationReceipt.settledAt).toLocaleString()}. Reward delivery status:{" "}
            <strong>{rewardDeliveryStatus.replace(/_/g, " ")}</strong>.
          </>
        ) : isErrorState ? (
          <>
            <strong>Invoice requires attention ({status.replace(/_/g, " ")}).</strong> Verification
            outcome: <code>{verificationOutcome}</code>. No unverified entitlements are granted.
          </>
        ) : isExceptionState ? (
          <>
            <strong>Payment exception flagged ({status.replace(/_/g, " ")}).</strong> Our financial
            review workflow protects your funds without silently discarding partial or overpaid
            transfers. You can submit a support case from your billing portal if needed.
          </>
        ) : (
          <>
            <strong>Awaiting independent server verification.</strong> Current stage:{" "}
            <code>{status}</code>
            {typeof confirmations === "number" && typeof requiredConfirmations === "number"
              ? ` (${confirmations} / ${requiredConfirmations} network confirmations)`
              : ""}
            . Rewards unlock strictly after server-side confirmation completes.
          </>
        )}
      </div>
    </div>
  );
}
