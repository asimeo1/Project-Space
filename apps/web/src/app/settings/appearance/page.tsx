"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CUSTOMIZATION_OPTIONS_BY_THEME,
  OFFICIAL_ENVIRONMENTS_BY_THEME,
  OFFICIAL_THEMES,
  THEME_FONT_REGISTRY,
  type AppearancePreferences,
  type AuthoritativeConfirmationReceipt,
  type DecorationIntensity,
  type HighContrastMode,
  type ReducedMotionMode,
  type TextScaleOption,
  type ThemeKey,
} from "@retro-social/themes";
import { PublicShell } from "../../../components/PublicShell";
import { useTheme } from "../../../components/themes/ThemeProvider";
import {
  FutureSupporterSlot,
  ThemedAchievementCelebration,
  ThemedBadge,
  ThemedButton,
  ThemedContextMenu,
  ThemedDialog,
  ThemedDropdownMenu,
  ThemedEmptyState,
  ThemedErrorState,
  ThemedLoadingIndicator,
  ThemedTabs,
  ThemedToast,
  ThemedTooltip,
  ThemedWindow,
} from "../../../components/themes/ThemedPrimitives";
import type { AuthSessionResponse } from "../../../lib/auth-api";

const DEMO_VERIFIED_RECEIPT: AuthoritativeConfirmationReceipt = {
  kind: "achievement_unlocked",
  domainConfirmed: true,
  achievementUnlockId: "11111111-1111-4111-8111-111111111111",
  achievementSlug: "classic-web-archivist",
  unlockedAt: "2026-12-11T00:00:00.000Z",
  serverEventId: "evt-demo-0001",
};

const DEMO_UNVERIFIED_RECEIPT: Record<string, unknown> = {
  kind: "supporter_entitlement_confirmed",
  domainConfirmed: false,
  settlementState: "pending",
  providerNeutral: true,
};

const DEMO_RANK_RECEIPT: AuthoritativeConfirmationReceipt = {
  kind: "rank_advanced",
  domainConfirmed: true,
  previousRankKey: "member",
  newRankKey: "veteran-regular",
  levelReached: 5,
  reconciledAt: "2026-12-11T00:00:00.000Z",
};

export default function AppearanceSettingsPage() {
  const {
    preferences,
    previewPreferences,
    effectivePreferences,
    activeManifest,
    availabilityMap,
    fallbackNotice,
    conflictNotice,
    playSound,
    applyGuestPreferences,
    saveAuthenticatedPreferences,
    resetPreferences,
    setPreviewPreferences,
    clearPreview,
  } = useTheme();

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [draft, setDraft] = useState<AppearancePreferences>(preferences);
  const [dirty, setDirty] = useState(false);
  const lastPrefsSigRef = useRef<string>(JSON.stringify(preferences));
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Interactive showcase states
  const [showcaseTab, setShowcaseTab] = useState("components");
  const [modalOpen, setModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [celebrationMode, setCelebrationMode] = useState<
    "none" | "verified_achievement" | "verified_rank" | "blocked_http200"
  >("none");
  const [previewActive, setPreviewActive] = useState(false);

  useEffect(() => {
    const sig = JSON.stringify(preferences);
    if (sig !== lastPrefsSigRef.current) {
      lastPrefsSigRef.current = sig;
      if (!dirty) {
        setDraft(preferences);
      }
    }
  }, [preferences, dirty]);

  const activeThemeDef = useMemo(
    () => OFFICIAL_THEMES.find((t) => t.key === draft.themeKey) ?? OFFICIAL_THEMES[0]!,
    [draft.themeKey],
  );

  const compatibleEnvs = OFFICIAL_ENVIRONMENTS_BY_THEME[draft.themeKey] ?? [];
  const allCustomOpts = CUSTOMIZATION_OPTIONS_BY_THEME[draft.themeKey] ?? [];
  const backgroundOptions = allCustomOpts.filter((o) => o.slot === "background");
  const patternOptions = allCustomOpts.filter((o) => o.slot === "pattern");
  const textureOptions = allCustomOpts.filter((o) => o.slot === "texture");
  const overlayOptions = allCustomOpts.filter((o) => o.slot === "overlay");
  const ornamentOptions = allCustomOpts.filter((o) => o.slot === "ornament_pack");
  const accessibilityFonts = THEME_FONT_REGISTRY.filter((f) => f.isAccessibilityAlternative);
  const generalFonts = THEME_FONT_REGISTRY.filter((f) => !f.isAccessibilityAlternative);

  function updateDraft(patch: Partial<AppearancePreferences>) {
    let next: AppearancePreferences = { ...draft, ...patch };
    if (patch.themeKey && patch.themeKey !== draft.themeKey) {
      const targetTheme = OFFICIAL_THEMES.find((t) => t.key === patch.themeKey)!;
      const targetOpts = CUSTOMIZATION_OPTIONS_BY_THEME[patch.themeKey] ?? [];
      next = {
        ...next,
        themeKey: patch.themeKey,
        environmentKey: targetTheme.defaultEnvironmentKey,
        backgroundKey:
          targetOpts.find((o) => o.slot === "background")?.key ??
          `${patch.themeKey}-bg-${targetTheme.defaultEnvironmentKey}`,
        patternKey:
          targetOpts.find((o) => o.slot === "pattern")?.key ?? `${patch.themeKey}-pat-default`,
        textureKey:
          targetOpts.find((o) => o.slot === "texture")?.key ?? `${patch.themeKey}-tex-default`,
        overlayKey:
          targetOpts.find((o) => o.slot === "overlay")?.key ?? `${patch.themeKey}-ovl-default`,
        ornamentPackKey:
          targetOpts.find((o) => o.slot === "ornament_pack")?.key ?? `${patch.themeKey}-orn-full`,
        bodyFontKey: targetTheme.defaultBodyFontKey,
        headingFontKey: targetTheme.defaultHeadingFontKey,
      };
    }
    setDirty(true);
    setDraft(next);
    if (previewActive) {
      setPreviewPreferences(next);
    }
  }

  async function handleSave() {
    setSaving(true);
    setStatusMessage(null);
    if (session?.authenticated && session.csrfToken) {
      const res = await saveAuthenticatedPreferences(draft, session.csrfToken);
      if (res.ok) {
        setDirty(false);
        setPreviewActive(false);
        setStatusMessage("Appearance preferences saved to your account and synced across SSR.");
      } else {
        setStatusMessage(res.message ?? "Could not save preferences.");
      }
    } else {
      const saved = applyGuestPreferences(draft);
      setDirty(false);
      setDraft(saved);
      setPreviewActive(false);
      setStatusMessage(
        "Guest appearance preferences saved to your browser cookie (zero-FOUC SSR enabled).",
      );
    }
    setSaving(false);
  }

  async function handleReset() {
    setSaving(true);
    setStatusMessage(null);
    const res = await resetPreferences(Boolean(session?.authenticated), session?.csrfToken);
    if (res.ok) {
      setDirty(false);
      setPreviewActive(false);
      setStatusMessage("Appearance reset to Project Space Classic defaults.");
    } else {
      setStatusMessage(res.message ?? "Reset failed.");
    }
    setSaving(false);
  }

  function handleTogglePreview() {
    if (previewActive) {
      clearPreview();
      setPreviewActive(false);
      setStatusMessage("Live preview cleared.");
    } else {
      setPreviewPreferences(draft);
      setPreviewActive(true);
      setStatusMessage(
        `Live preview active for ${activeThemeDef.workingName}. Click Save to persist.`,
      );
    }
  }

  return (
    <PublicShell activeNav="appearance" onSessionChange={setSession}>
      <div className="ps-appearance-page">
        <ThemedWindow
          title="Appearance & Global Theme Studio"
          badge={<ThemedBadge tone="accent">12 Free Foundational Themes</ThemedBadge>}
          actions={
            <div className="ps-inline-actions">
              <ThemedButton onClick={handleTogglePreview}>
                {previewActive ? "Stop Live Preview" : "Live Preview"}
              </ThemedButton>
              <ThemedButton variant="primary" disabled={saving} onClick={() => void handleSave()}>
                {saving
                  ? "Saving..."
                  : session?.authenticated
                    ? "Save to Account"
                    : "Apply as Guest"}
              </ThemedButton>
              <ThemedButton variant="ghost" disabled={saving} onClick={() => void handleReset()}>
                Reset to Defaults
              </ThemedButton>
            </div>
          }
        >
          <p className="ps-lead-copy">
            Choose from all 12 official foundational themes, switch compatible environments,
            customize within-theme backgrounds, patterns, textures, overlays, ornaments, self-hosted
            fonts, motion, optional Web Audio sound effects, and WCAG 2.2 AA accessibility controls.
            {session?.authenticated
              ? " Signed-in preferences sync to PostgreSQL."
              : " Guest preferences persist locally via SSR cookie without requiring an account."}
          </p>

          {fallbackNotice && (
            <div role="status" className="ps-notice-banner ps-notice-warn">
              <strong>Safe Fallback Notice:</strong> {fallbackNotice}
            </div>
          )}
          {conflictNotice && (
            <div role="status" className="ps-notice-banner ps-notice-info">
              <strong>Preference Sync Notice:</strong> {conflictNotice}
            </div>
          )}
          {statusMessage && (
            <div role="status" className="ps-notice-banner ps-notice-success">
              {statusMessage}
            </div>
          )}
          {previewPreferences && (
            <div role="status" className="ps-notice-banner ps-notice-info">
              Previewing <strong>{activeThemeDef.workingName}</strong> ({draft.environmentKey}) —
              not saved yet.
            </div>
          )}
        </ThemedWindow>

        {/* 1. Official 12-Theme Picker */}
        <ThemedWindow
          title="1. Official Foundational Themes (12 Provisional Working Names)"
          badge={<ThemedBadge tone="neutral">All 12 Free</ThemedBadge>}
        >
          <div className="ps-theme-grid" role="radiogroup" aria-label="Official themes">
            {OFFICIAL_THEMES.map((theme) => {
              const status = availabilityMap[theme.key] ?? "active";
              const isUnavailable = status !== "active";
              const isSelected = draft.themeKey === theme.key;
              return (
                <button
                  key={theme.key}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={isUnavailable}
                  data-theme-card={theme.key}
                  className={`ps-theme-card ps-touch-target${isSelected ? " is-selected" : ""}`}
                  onClick={() => updateDraft({ themeKey: theme.key })}
                >
                  <div className="ps-theme-card-top">
                    <strong>{theme.workingName}</strong>
                    <span className="ps-theme-card-era">{theme.era}</span>
                  </div>
                  <div className="ps-theme-card-meta">
                    <span className="ps-pill">{theme.polarity}</span>
                    <span className="ps-pill">Free</span>
                    {theme.inFeasibilitySlice && (
                      <span className="ps-pill ps-pill-accent">Feasibility Slice</span>
                    )}
                    {isUnavailable && <span className="ps-pill ps-pill-warn">{status}</span>}
                  </div>
                  <p className="ps-theme-card-desc">{theme.tagline}</p>
                </button>
              );
            })}
          </div>
        </ThemedWindow>

        <div className="ps-appearance-columns">
          {/* 2. Environment & Within-Theme Layer Customization */}
          <ThemedWindow title="2. Environment & Within-Theme Surface Customization">
            <div className="ps-control-grid">
              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-env">
                  Compatible Environment ({compatibleEnvs.length} for {activeThemeDef.workingName})
                </label>
                <select
                  id="appearance-env"
                  className="retro-input"
                  value={draft.environmentKey}
                  onChange={(e) => updateDraft({ environmentKey: e.target.value })}
                >
                  {compatibleEnvs.map((env) => (
                    <option key={env.key} value={env.key}>
                      {env.name} ({env.eraAnchor})
                    </option>
                  ))}
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-bg">
                  Independent Background
                </label>
                <select
                  id="appearance-bg"
                  className="retro-input"
                  value={draft.backgroundKey}
                  onChange={(e) => updateDraft({ backgroundKey: e.target.value })}
                >
                  {backgroundOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-pattern">
                  Seamless Pattern
                </label>
                <select
                  id="appearance-pattern"
                  className="retro-input"
                  value={draft.patternKey}
                  onChange={(e) => updateDraft({ patternKey: e.target.value })}
                >
                  {patternOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-texture">
                  Surface Texture
                </label>
                <select
                  id="appearance-texture"
                  className="retro-input"
                  value={draft.textureKey}
                  onChange={(e) => updateDraft({ textureKey: e.target.value })}
                >
                  {textureOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-overlay">
                  Atmospheric Overlay
                </label>
                <select
                  id="appearance-overlay"
                  className="retro-input"
                  value={draft.overlayKey}
                  onChange={(e) => updateDraft({ overlayKey: e.target.value })}
                >
                  {overlayOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-ornament">
                  Ornament Pack
                </label>
                <select
                  id="appearance-ornament"
                  className="retro-input"
                  value={draft.ornamentPackKey}
                  onChange={(e) => updateDraft({ ornamentPackKey: e.target.value })}
                >
                  {ornamentOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </ThemedWindow>

          {/* 3. Typography, Motion, Sound & Accessibility */}
          <ThemedWindow title="3. Typography, Motion, Sound & Accessibility">
            <div className="ps-control-grid">
              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-body-font">
                  Body Typography (Self-Hosted SIL OFL / System)
                </label>
                <select
                  id="appearance-body-font"
                  className="retro-input"
                  value={draft.bodyFontKey}
                  onChange={(e) => updateDraft({ bodyFontKey: e.target.value })}
                >
                  <optgroup label="Accessibility Fonts (Recommended for Legibility)">
                    {accessibilityFonts.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label} ({f.licenseSpdx})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Theme & Era Fonts">
                    {generalFonts.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label} ({f.licenseSpdx})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-heading-font">
                  Heading Typography
                </label>
                <select
                  id="appearance-heading-font"
                  className="retro-input"
                  value={draft.headingFontKey}
                  onChange={(e) => updateDraft({ headingFontKey: e.target.value })}
                >
                  <optgroup label="Accessibility Fonts">
                    {accessibilityFonts.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Display & Era Fonts">
                    {generalFonts.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-text-scale">
                  Text Scaling
                </label>
                <select
                  id="appearance-text-scale"
                  className="retro-input"
                  value={draft.textScale}
                  onChange={(e) => updateDraft({ textScale: e.target.value as TextScaleOption })}
                >
                  <option value="90">90% (Compact)</option>
                  <option value="100">100% (Default)</option>
                  <option value="110">110% (Comfortable)</option>
                  <option value="125">125% (Large)</option>
                  <option value="150">150% (Extra Large)</option>
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-deco">
                  Decoration Intensity
                </label>
                <select
                  id="appearance-deco"
                  className="retro-input"
                  value={draft.decorationIntensity}
                  onChange={(e) =>
                    updateDraft({ decorationIntensity: e.target.value as DecorationIntensity })
                  }
                >
                  <option value="off">Off (Zero decorative artwork)</option>
                  <option value="minimal">Minimal (Subtle framing)</option>
                  <option value="balanced">Balanced (Era-authentic framing)</option>
                  <option value="full">Full (Maximum safe-margin ornamentation)</option>
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-motion">
                  Reduced Motion Mode
                </label>
                <select
                  id="appearance-motion"
                  className="retro-input"
                  value={draft.reducedMotionMode}
                  onChange={(e) =>
                    updateDraft({ reducedMotionMode: e.target.value as ReducedMotionMode })
                  }
                >
                  <option value="system">Follow System Setting</option>
                  <option value="reduced">Always Reduced Motion</option>
                  <option value="full">Allow Full Theme Motion</option>
                </select>
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="appearance-contrast">
                  High-Contrast Adaptation
                </label>
                <select
                  id="appearance-contrast"
                  className="retro-input"
                  value={draft.highContrastMode}
                  onChange={(e) =>
                    updateDraft({ highContrastMode: e.target.value as HighContrastMode })
                  }
                >
                  <option value="off">Standard Theme Contrast (WCAG AA)</option>
                  <option value="enhanced">
                    Enhanced High Contrast (Stronger Borders &amp; Text)
                  </option>
                </select>
              </div>
            </div>

            <div className="ps-checkbox-grid">
              <label className="ps-check-label">
                <input
                  type="checkbox"
                  checked={draft.ambientAnimationsEnabled}
                  onChange={(e) => updateDraft({ ambientAnimationsEnabled: e.target.checked })}
                />
                <span>Ambient animations</span>
              </label>

              <label className="ps-check-label">
                <input
                  type="checkbox"
                  checked={draft.interactionAnimationsEnabled}
                  onChange={(e) => updateDraft({ interactionAnimationsEnabled: e.target.checked })}
                />
                <span>Interaction animations</span>
              </label>

              <label className="ps-check-label">
                <input
                  type="checkbox"
                  checked={draft.customCursorEnabled}
                  onChange={(e) => updateDraft({ customCursorEnabled: e.target.checked })}
                />
                <span>Theme custom cursor (optional)</span>
              </label>

              <label className="ps-check-label">
                <input
                  type="checkbox"
                  checked={draft.soundEffectsEnabled}
                  onChange={(e) => updateDraft({ soundEffectsEnabled: e.target.checked })}
                />
                <span>Optional Web Audio theme sound pack (disabled by default)</span>
              </label>
            </div>

            <div className="ps-inline-actions" style={{ marginTop: 10 }}>
              <ThemedButton
                disabled={!draft.soundEffectsEnabled}
                onClick={() => playSound("notification")}
              >
                Test Theme Sound Cue
              </ThemedButton>
              <span className="ps-muted-note">
                Manifest: {activeManifest?.versionTag ?? "loading"} · Active assets:{" "}
                {activeManifest?.assets.length ?? 0} · Production status: Provisional (pending owner
                visual review)
              </span>
            </div>
          </ThemedWindow>
        </div>

        {/* 4. Interactive Shared Theme Components Verification Surface */}
        <ThemedWindow
          title="4. Shared Theme-Aware Interface Showcase"
          badge={<ThemedBadge tone="neutral">Live Interactive Primitives</ThemedBadge>}
        >
          <ThemedTabs
            ariaLabel="Component showcase sections"
            activeId={showcaseTab}
            onChange={setShowcaseTab}
            tabs={[
              { id: "components", label: "Controls & Menus" },
              { id: "states", label: "Loading / Empty / Error" },
              { id: "celebrations", label: "State-Truthful Celebrations" },
            ]}
          />

          {showcaseTab === "components" && (
            <div className="ps-showcase-grid">
              <div className="ps-inline-actions">
                <ThemedButton variant="primary" onClick={() => setModalOpen(true)}>
                  Open Themed Modal
                </ThemedButton>

                <ThemedDropdownMenu
                  label="Quick Actions"
                  items={[
                    {
                      id: "toast-info",
                      label: "Trigger Notification Toast",
                      onSelect: () =>
                        setToastMsg(
                          `Themed notification rendered in ${activeThemeDef.workingName}.`,
                        ),
                    },
                    {
                      id: "switch-classic",
                      label: "Preview Project Space Classic",
                      onSelect: () => {
                        updateDraft({ themeKey: "classic" as ThemeKey });
                        setPreviewPreferences({ ...draft, themeKey: "classic" });
                        setPreviewActive(true);
                      },
                    },
                  ]}
                />

                <ThemedTooltip content="Accessible keyboard & hover tooltip rendered inside Layer 13">
                  <ThemedButton variant="ghost">Hover or Focus for Tooltip</ThemedButton>
                </ThemedTooltip>
              </div>

              <ThemedContextMenu
                items={[
                  {
                    id: "ctx-notify",
                    label: "Send Context Menu Toast",
                    onSelect: () => setToastMsg("Context menu action executed cleanly."),
                  },
                  {
                    id: "ctx-modal",
                    label: "Open Theme Modal",
                    onSelect: () => setModalOpen(true),
                  },
                ]}
              >
                <div className="ps-context-box">
                  Right-click anywhere in this box to test the theme-aware context menu.
                </div>
              </ThemedContextMenu>

              {toastMsg && (
                <ThemedToast
                  message={toastMsg}
                  tone="success"
                  onDismiss={() => setToastMsg(null)}
                />
              )}
            </div>
          )}

          {showcaseTab === "states" && (
            <div className="ps-states-grid">
              <ThemedLoadingIndicator label={`Loading ${activeThemeDef.workingName} modules...`} />
              <ThemedEmptyState
                title="No Saved Bookmarks Yet"
                description="When you favorite classic profiles or forum threads, they appear here in your active theme."
                action={
                  <ThemedButton onClick={() => setToastMsg("Browse action clicked.")}>
                    Browse Members
                  </ThemedButton>
                }
              />
              <ThemedErrorState
                title="Simulated Offline Preview"
                message="Error states preserve high contrast and readable typography across every theme."
                onRetry={() => setToastMsg("Retry triggered cleanly.")}
              />
            </div>
          )}

          {showcaseTab === "celebrations" && (
            <div className="ps-showcase-grid">
              <p className="ps-muted-note">
                Celebrations ONLY fire when backed by an authoritative domain confirmation receipt
                (`settlementState === &quot;verified_authoritative&quot;`). An HTTP 200 response
                with pending settlement is strictly suppressed.
              </p>
              <div className="ps-inline-actions">
                <ThemedButton
                  variant="primary"
                  onClick={() => setCelebrationMode("verified_achievement")}
                >
                  Trigger Verified Achievement
                </ThemedButton>
                <ThemedButton onClick={() => setCelebrationMode("verified_rank")}>
                  Trigger Verified Rank Advancement
                </ThemedButton>
                <ThemedButton variant="ghost" onClick={() => setCelebrationMode("blocked_http200")}>
                  Test Unverified HTTP 200 (Must Suppress)
                </ThemedButton>
              </div>

              {celebrationMode === "verified_achievement" && (
                <ThemedAchievementCelebration
                  title="Classic Web Archivist"
                  subtitle="Unlocked via verified progression ledger receipt."
                  receipt={DEMO_VERIFIED_RECEIPT}
                  httpStatus={200}
                  onDismiss={() => setCelebrationMode("none")}
                />
              )}

              {celebrationMode === "verified_rank" && (
                <ThemedAchievementCelebration
                  title="Rank Up: Veteran Regular"
                  subtitle="Confirmed by server progression authority."
                  receipt={DEMO_RANK_RECEIPT}
                  httpStatus={200}
                  onDismiss={() => setCelebrationMode("none")}
                />
              )}

              {celebrationMode === "blocked_http200" && (
                <div>
                  <ThemedAchievementCelebration
                    title="MUST NOT RENDER"
                    subtitle="Pending settlement should never celebrate"
                    receipt={DEMO_UNVERIFIED_RECEIPT}
                    httpStatus={200}
                  />
                  <div className="ps-notice-banner ps-notice-warn">
                    Suppressed: HTTP 200 received with `settlementState: &quot;pending&quot;` —
                    celebration blocked by contract.
                  </div>
                </div>
              )}

              <FutureSupporterSlot themeWorkingName={activeThemeDef.workingName} />
            </div>
          )}
        </ThemedWindow>

        <ThemedDialog
          open={modalOpen}
          title={`${activeThemeDef.workingName} — Theme Modal Dialog`}
          onClose={() => setModalOpen(false)}
          footer={
            <div className="ps-inline-actions">
              <ThemedButton variant="primary" onClick={() => setModalOpen(false)}>
                Confirm
              </ThemedButton>
              <ThemedButton variant="ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </ThemedButton>
            </div>
          }
        >
          <p>
            This accessible modal dialog (`role=&quot;dialog&quot;`, `aria-modal=&quot;true&quot;`,
            Escape-to-close) renders inside Layer 14 of the 15-layer theme engine without ever being
            obstructed by background ornaments.
          </p>
          <p className="ps-muted-note">
            Active theme: <strong>{effectivePreferences.themeKey}</strong> · Environment:{" "}
            <strong>{effectivePreferences.environmentKey}</strong>
          </p>
        </ThemedDialog>
      </div>
    </PublicShell>
  );
}
