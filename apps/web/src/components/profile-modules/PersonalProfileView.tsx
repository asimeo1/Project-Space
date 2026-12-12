"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ContactPanel } from "../ContactPanel";
import { ProfileAvatar } from "../ProfileAvatar";
import { PublicShell } from "../PublicShell";
import { RetroIcon } from "../RetroIcon";
import { useTheme } from "../themes/ThemeProvider";
import { authApiRequest, type AuthSessionResponse } from "../../lib/auth-api";
import { progressionArtworkSrc } from "../../lib/phase9-api";
import { fetchUserSupporterBadges, type UserSupporterBadgesResponse } from "../../lib/payments-api";
import { fetchProfileTranslations, type ProfileTranslationItem } from "../../lib/portfolio-api";
import {
  buildFullWidthProfileAreaStyle,
  buildOwnerCanvasCssVars,
  buildSectionBodyStyle,
  buildSectionHeaderStyle,
  buildSectionPanelStyle,
  getActiveOwnerDecoration,
  getOwnerLayoutColumns,
} from "../../lib/profile-owner-theme";
import {
  publicApiRequest,
  type MediaAccessResponse,
  type PublicProfileResponse,
} from "../../lib/public-api";
import { fetchPublicUserLayout, type PublicUserLayoutResponse } from "../../lib/studio-api";
import { isV2ModularLayout, ModularProfileRenderer } from "./ModularProfileRenderer";
import { PersonalSubpageNav } from "./PersonalSubpageNav";

const SECTION_LABELS: Record<string, string> = {
  interests: "General Interests",
  hobbies: "Hobbies",
  music: "Music",
  movies: "Movies",
  television: "Television",
  books: "Books",
  gaming: "Gaming",
  heroes: "Heroes",
};

export function PersonalProfileView({
  username,
  pageSlug = "home",
}: {
  username: string;
  pageSlug?: string;
}) {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [supporterBadges, setSupporterBadges] = useState<UserSupporterBadgesResponse | null>(null);
  const [customLayout, setCustomLayout] = useState<PublicUserLayoutResponse | null>(null);
  const [translations, setTranslations] = useState<ProfileTranslationItem[]>([]);
  const [activeLocale, setActiveLocale] = useState<string>("en");
  const [forceStandardView, setForceStandardView] = useState(false);
  const [layoutFallbackNotice, setLayoutFallbackNotice] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const { effectivePreferences } = useTheme();

  const isCustomActive = Boolean(
    customLayout?.hasCustomLayout &&
    (customLayout.sandboxRenderUrl || customLayout.layoutV2) &&
    !forceStandardView,
  );
  const activeAppearance = isCustomActive ? customLayout?.profileAppearance : null;
  const v2Theme = isCustomActive ? customLayout?.layoutV2?.theme : null;
  const ownerBg =
    isCustomActive && v2Theme
      ? {
          pageBackgroundColor:
            v2Theme.pageBackgroundColor ||
            customLayout?.canvasBackground?.pageBackgroundColor ||
            "#e8ecf2",
          pageBackgroundGradient:
            v2Theme.pageBackgroundGradient ??
            customLayout?.canvasBackground?.pageBackgroundGradient ??
            null,
          pageBackgroundRepeat:
            v2Theme.pageBackgroundRepeat ??
            customLayout?.canvasBackground?.pageBackgroundRepeat ??
            "repeat",
          pageBackgroundSize:
            v2Theme.pageBackgroundSize ??
            customLayout?.canvasBackground?.pageBackgroundSize ??
            "auto",
        }
      : isCustomActive
        ? customLayout?.canvasBackground
        : null;
  const contrastMode = effectivePreferences.highContrastMode;
  const profileAreaStyle = buildFullWidthProfileAreaStyle(activeAppearance, ownerBg, contrastMode);
  const ownerCanvasStyle = buildOwnerCanvasCssVars(activeAppearance, contrastMode);
  const ownerLayoutColumns = getOwnerLayoutColumns(activeAppearance, contrastMode);
  const headerCornerLeft = getActiveOwnerDecoration(
    activeAppearance,
    "header_corner_left",
    contrastMode,
  );
  const headerCornerRight = getActiveOwnerDecoration(
    activeAppearance,
    "header_corner_right",
    contrastMode,
  );
  const sectionDividerTop = getActiveOwnerDecoration(
    activeAppearance,
    "section_divider_top",
    contrastMode,
  );
  const footerSignoffStrip = getActiveOwnerDecoration(
    activeAppearance,
    "footer_signoff_strip",
    contrastMode,
  );

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setNotFound(false);
      const [sessRes, profRes, layoutRes] = await Promise.all([
        authApiRequest<AuthSessionResponse>("/session"),
        publicApiRequest<PublicProfileResponse>(`/users/${encodeURIComponent(username)}`),
        fetchPublicUserLayout(username),
      ]);
      if (sessRes.ok) setSession(sessRes.data);

      if (profRes.ok) {
        setProfile(profRes.data);
        if (layoutRes.ok) {
          setCustomLayout(layoutRes.data);
          setLayoutFallbackNotice(null);
          if (layoutRes.data.layoutV2?.defaultLocale) {
            setActiveLocale(layoutRes.data.layoutV2.defaultLocale);
          }
          if (layoutRes.data.layoutV2 && layoutRes.data.layoutV2.supportedLocales.length > 1) {
            const trRes = await fetchProfileTranslations(username);
            setTranslations(trRes.ok && Array.isArray(trRes.data?.items) ? trRes.data.items : []);
          } else {
            setTranslations([]);
          }
        } else {
          setCustomLayout(null);
          setTranslations([]);
          setLayoutFallbackNotice(
            "Custom profile layout is temporarily unavailable; displaying the Standard Profile automatically.",
          );
        }
        const badgeRes = await fetchUserSupporterBadges(username);
        setSupporterBadges(badgeRes.ok ? badgeRes.data : null);
        if (profRes.data.profile.bannerMediaId) {
          const bRes = await publicApiRequest<MediaAccessResponse>(
            `/media/${encodeURIComponent(profRes.data.profile.bannerMediaId)}/access?variant=display`,
          );
          setBannerUrl(bRes.ok ? bRes.data.url : null);
        } else {
          setBannerUrl(null);
        }
      } else {
        setProfile(null);
        setBannerUrl(null);
        setNotFound(true);
      }
      setLoading(false);
    },
    [username],
  );

  useEffect(() => {
    if (username) {
      void loadData();
    }
  }, [username, loadData]);

  const useModularV2 = Boolean(
    isCustomActive && customLayout?.layoutV2 && isV2ModularLayout(customLayout.layoutV2, pageSlug),
  );

  const supportedLocales = Array.from(
    new Set([
      ...(customLayout?.layoutV2?.supportedLocales ?? []),
      ...translations.map((t) => t.locale),
    ]),
  );

  return (
    <PublicShell
      activeNav="profile"
      sessionOverride={session}
      onSessionChange={setSession}
      profileAreaStyle={profileAreaStyle}
    >
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body" role="status" aria-live="polite">
            Loading profile...
          </div>
        </section>
      ) : notFound || !profile ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Profile Unavailable</div>
          <div className="retro-panel-body">
            <h2 style={{ margin: "0 0 8px", fontSize: "15px" }}>Profile Not Found</h2>
            <p style={{ margin: "0 0 10px" }}>
              This member profile does not exist or is not visible under its current privacy and
              safety settings.
            </p>
            <div className="retro-actions">
              <Link href="/browse" className="retro-btn retro-btn-primary">
                Browse Members
              </Link>
              <Link href="/" className="retro-btn">
                Return Home
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <>
          {profile.viewerRelation.isOwner && profile.ownerModerationStatus && (
            <>
              {(profile.ownerModerationStatus.latestRevisionStatus === "pending_moderation" ||
                profile.ownerModerationStatus.hasPendingAvatar ||
                profile.ownerModerationStatus.hasPendingBanner) && (
                <div className="retro-alert retro-alert-warning" role="status">
                  <strong>Moderation In Progress:</strong> Your latest profile text or uploaded
                  media is awaiting moderation review. Previously approved content remains visible
                  until approved.
                </div>
              )}
              {(profile.ownerModerationStatus.latestRevisionStatus === "rejected" ||
                profile.ownerModerationStatus.latestRevisionStatus === "quarantined") && (
                <div className="retro-alert retro-alert-error" role="status">
                  <strong>Latest Profile Revision Not Published:</strong> Your recent edit was{" "}
                  <code>{profile.ownerModerationStatus.latestRevisionStatus}</code> under platform
                  safety policy. <Link href="/profile/edit">Review &amp; edit your profile</Link>.
                </div>
              )}
            </>
          )}

          {layoutFallbackNotice && (
            <div
              className="retro-alert retro-alert-warning"
              role="status"
              data-testid="layout-auto-fallback"
            >
              <strong>Standard Profile Fallback Active:</strong> {layoutFallbackNotice}
            </div>
          )}

          {customLayout?.hasCustomLayout &&
            (customLayout.sandboxRenderUrl || customLayout.layoutV2) && (
              <div
                className="retro-panel host-layout-control-bar"
                data-host-chrome="true"
                data-testid="host-layout-control-bar"
              >
                <div className="retro-panel-body host-layout-control-body">
                  <span>
                    <strong>Custom Profile Layout Active</strong> (Rev #
                    {customLayout.revisionNumber} &middot;{" "}
                    {useModularV2 ? "Modular Personal Website" : "Isolated Sandbox"})
                  </span>
                  <button
                    type="button"
                    className="retro-btn retro-btn-primary"
                    data-testid="toggle-standard-profile"
                    onClick={() => setForceStandardView((v) => !v)}
                  >
                    {forceStandardView
                      ? "View Custom Layout"
                      : "View Standard Profile (Default Layout)"}
                  </button>
                </div>
              </div>
            )}

          <div
            className="ps-profile-canvas-isolated"
            data-profile-canvas="isolated"
            data-profile-theme-owner={
              isCustomActive && (activeAppearance || useModularV2)
                ? "owner-custom"
                : "canonical-classic"
            }
            data-profile-layout-columns={ownerLayoutColumns}
            data-testid="personal-profile-canvas"
            style={ownerCanvasStyle}
          >
            {isCustomActive && customLayout?.layoutV2 && (
              <PersonalSubpageNav
                username={profile.user.username}
                displayName={profile.user.displayName}
                navigation={customLayout.layoutV2.navigation}
                pages={customLayout.layoutV2.pages}
                activePageSlug={pageSlug}
                supportedLocales={supportedLocales}
                activeLocale={activeLocale}
                onLocaleChange={setActiveLocale}
                highContrastMode={contrastMode}
              />
            )}

            {(headerCornerLeft || headerCornerRight) && (
              <div
                className="ps-owner-deco-bar"
                data-testid="owner-header-decorations"
                aria-hidden="true"
              >
                {headerCornerLeft && (
                  <span
                    className="ps-owner-deco-item"
                    style={{ opacity: headerCornerLeft.opacity }}
                  >
                    {headerCornerLeft.safeUrl && (
                      <img src={headerCornerLeft.safeUrl} alt="" height={22} />
                    )}
                    {headerCornerLeft.caption && <span>{headerCornerLeft.caption}</span>}
                  </span>
                )}
                {headerCornerRight && (
                  <span
                    className="ps-owner-deco-item"
                    style={{ opacity: headerCornerRight.opacity, marginLeft: "auto" }}
                  >
                    {headerCornerRight.caption && <span>{headerCornerRight.caption}</span>}
                    {headerCornerRight.safeUrl && (
                      <img src={headerCornerRight.safeUrl} alt="" height={22} />
                    )}
                  </span>
                )}
              </div>
            )}

            {bannerUrl && (
              <div className="retro-profile-banner">
                <img src={bannerUrl} alt={`${profile.user.displayName}'s profile banner`} />
              </div>
            )}

            {useModularV2 && customLayout?.layoutV2 ? (
              <ModularProfileRenderer
                profile={profile}
                layoutV2={customLayout.layoutV2}
                compiledModuleStyles={customLayout.compiledModuleStyles}
                activePageSlug={pageSlug}
                activeLocale={activeLocale}
                translations={translations}
                sandboxRenderUrl={customLayout.sandboxRenderUrl}
                securityPolicyVersion={customLayout.securityPolicyVersion}
                csrfToken={session?.csrfToken ?? null}
                highContrastMode={contrastMode}
                onRefreshProfile={() => loadData(true)}
                onSandboxFallback={() => {
                  setForceStandardView(true);
                  setLayoutFallbackNotice(
                    "Sandboxed layout failed to load safely; automatically switched to Standard Profile.",
                  );
                }}
              />
            ) : (
              <div className="retro-profile-grid">
                {/* LEFT COLUMN: Identity Card, Protected Contact Panel, Social Handles */}
                <div>
                  <section
                    className="retro-panel"
                    aria-label="Member Summary"
                    data-profile-module="summary"
                    style={buildSectionPanelStyle(activeAppearance, "summary", contrastMode)}
                  >
                    <div
                      className="retro-panel-header retro-panel-header-flex"
                      style={buildSectionHeaderStyle(activeAppearance, "summary", contrastMode)}
                    >
                      <span>{profile.user.displayName}</span>
                      {profile.viewerRelation.isOwner && (
                        <span style={{ display: "flex", gap: "8px", fontSize: "11px" }}>
                          <Link href="/profile/edit">
                            <RetroIcon name="edit" size={13} /> Edit Profile
                          </Link>
                          <Link href="/profile/studio" data-testid="open-profile-studio-link">
                            Profile Studio
                          </Link>
                        </span>
                      )}
                    </div>
                    <div
                      className="retro-panel-body"
                      style={buildSectionBodyStyle(activeAppearance, "summary", contrastMode)}
                    >
                      <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                        <ProfileAvatar
                          mediaId={profile.profile.avatarMediaId}
                          displayName={profile.user.displayName}
                          size={110}
                        />
                        <div style={{ minWidth: 0, fontSize: "11.5px" }}>
                          <div style={{ fontWeight: 700, fontSize: "13px" }}>
                            {profile.user.displayName}
                          </div>
                          <div style={{ color: "var(--color-text-muted)", marginBottom: "5px" }}>
                            @{profile.user.username}
                          </div>
                          {profile.profile.isOnline === true && (
                            <div style={{ marginBottom: "5px" }}>
                              <span className="retro-online-pill">ONLINE NOW</span>
                            </div>
                          )}
                          {profile.profile.headline && (
                            <p style={{ margin: "0 0 5px", fontStyle: "italic" }}>
                              &ldquo;{profile.profile.headline}&rdquo;
                            </p>
                          )}
                          {profile.profile.mood && (
                            <div style={{ marginBottom: "3px" }}>
                              <strong>Mood:</strong> {profile.profile.mood}
                            </div>
                          )}
                          <div>
                            <strong>Joined:</strong>{" "}
                            {new Date(profile.user.memberSince).toLocaleDateString()}
                          </div>
                          {profile.profile.lastOnlineAt && (
                            <div>
                              <strong>Last Online:</strong>{" "}
                              {new Date(profile.profile.lastOnlineAt).toLocaleDateString()}
                            </div>
                          )}
                          {profile.profile.profileViewCount !== null && (
                            <div>
                              <strong>Profile Views:</strong> {profile.profile.profileViewCount}
                            </div>
                          )}
                        </div>
                      </div>

                      {profile.profile.personalQuote && (
                        <blockquote
                          style={{
                            margin: "10px 0 0",
                            padding: "6px 8px",
                            background: "var(--ps-panel-muted)",
                            borderLeft: "3px solid #2f5aa0",
                            fontSize: "11.5px",
                          }}
                        >
                          {profile.profile.personalQuote}
                        </blockquote>
                      )}
                    </div>
                  </section>

                  <ContactPanel
                    targetUserId={profile.user.id}
                    targetUsername={profile.user.username}
                    targetDisplayName={profile.user.displayName}
                    isAuthenticated={profile.viewerRelation.isAuthenticated}
                    isOwner={profile.viewerRelation.isOwner}
                    friendStatus={profile.viewerRelation.friendStatus}
                    pendingRequestId={profile.viewerRelation.pendingRequestId}
                    isFavorite={profile.viewerRelation.isFavorite}
                    canSendPrivateMail={profile.viewerRelation.canSendPrivateMail}
                    canStartInstantMessage={profile.viewerRelation.canStartInstantMessage}
                    canInviteToGroup={profile.viewerRelation.canInviteToGroup}
                    canInviteToCommunity={profile.viewerRelation.canInviteToCommunity}
                    restrictionReasonCode={profile.viewerRelation.restrictionReasonCode}
                    csrfToken={session?.csrfToken ?? null}
                    onRefresh={() => loadData(true)}
                  />

                  <section
                    className="retro-panel"
                    aria-label="Social Handles"
                    data-profile-module="social_handles"
                    style={buildSectionPanelStyle(activeAppearance, "social_handles", contrastMode)}
                  >
                    <div
                      className="retro-panel-header"
                      style={buildSectionHeaderStyle(
                        activeAppearance,
                        "social_handles",
                        contrastMode,
                      )}
                    >
                      Social Handles
                    </div>
                    <div
                      className="retro-panel-body"
                      style={buildSectionBodyStyle(
                        activeAppearance,
                        "social_handles",
                        contrastMode,
                      )}
                    >
                      {profile.profile.socialHandles.length === 0 ? (
                        <p className="retro-help" style={{ margin: 0 }}>
                          No public social handles listed.
                        </p>
                      ) : (
                        <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "12px" }}>
                          {profile.profile.socialHandles.map((h) => (
                            <li key={h.platform} style={{ marginBottom: "4px" }}>
                              <strong style={{ textTransform: "capitalize" }}>{h.platform}:</strong>{" "}
                              {h.canonicalUrl ? (
                                <a href={h.canonicalUrl} target="_blank" rel="noopener noreferrer">
                                  @{h.handleValue}
                                </a>
                              ) : (
                                <span>
                                  <code>{h.handleValue}</code>{" "}
                                  <span className="retro-help">(handle only)</span>
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>

                  {supporterBadges &&
                    (supporterBadges.hasProBadge ||
                      (!supporterBadges.hideMilestoneBadges &&
                        supporterBadges.highestMilestoneName)) && (
                      <section
                        className="retro-panel"
                        aria-label="Official Project Space Supporter Status"
                        data-testid="host-profile-supporter-badges"
                      >
                        <div className="retro-panel-header">
                          <RetroIcon name="crown" size={14} /> Official Supporter Recognition
                        </div>
                        <div
                          className="retro-panel-body"
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                            fontSize: "11.5px",
                          }}
                        >
                          {supporterBadges.hasProBadge && (
                            <span
                              data-testid="official-pro-badge"
                              style={{
                                fontWeight: 700,
                                padding: "2px 7px",
                                border: "1px solid #1e4b8f",
                                background: "#e7f0fb",
                                color: "#142238",
                              }}
                            >
                              ★ Project Space Pro
                            </span>
                          )}
                          {!supporterBadges.hideMilestoneBadges &&
                            supporterBadges.highestMilestoneName && (
                              <span
                                data-testid="official-supporter-milestone-badge"
                                style={{
                                  fontWeight: 700,
                                  padding: "2px 7px",
                                  border: "1px solid #8a641b",
                                  background: "#fef6e4",
                                  color: "#523a0b",
                                }}
                              >
                                {supporterBadges.highestMilestoneName}
                              </span>
                            )}
                        </div>
                      </section>
                    )}

                  {profile.progression && profile.progression.visible && (
                    <section
                      className="retro-panel"
                      aria-label="Member Progression and Achievements"
                      data-testid="host-profile-progression-panel"
                    >
                      <div className="retro-panel-header">
                        Level {profile.progression.currentLevel} &middot;{" "}
                        {profile.progression.rank?.name ?? "Member"}
                      </div>
                      <div className="retro-panel-body" style={{ fontSize: "11.5px" }}>
                        <div
                          style={{
                            display: "flex",
                            gap: "10px",
                            alignItems: "center",
                            marginBottom: "8px",
                          }}
                        >
                          {profile.progression.rank?.artworkUrl && (
                            <img
                              src={progressionArtworkSrc(profile.progression.rank.artworkUrl) ?? ""}
                              alt={`${profile.progression.rank.name} rank emblem`}
                              width={44}
                              height={44}
                              style={{
                                imageRendering: "pixelated",
                                border: "1px solid #8a9bb5",
                                background: "var(--ps-panel-bg)",
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 700,
                                color: profile.progression.rank?.colorHex ?? "#1e3a6e",
                              }}
                            >
                              {profile.progression.rank?.name ?? "Newcomer"}
                            </div>
                            <div>
                              {profile.progression.totalXp.toLocaleString()} XP &middot;{" "}
                              {profile.progression.achievementsEarnedCount} achievements
                            </div>
                            <div
                              style={{
                                marginTop: "4px",
                                height: "8px",
                                border: "1px solid #5c76a0",
                                background: "var(--ps-panel-bg)",
                              }}
                            >
                              <div
                                style={{
                                  height: "100%",
                                  width: `${Math.min(100, profile.progression.progressPercent)}%`,
                                  background: profile.progression.rank?.colorHex ?? "#2f5aa0",
                                }}
                              />
                            </div>
                          </div>
                        </div>

                        {profile.progression.featuredAchievements.length > 0 && (
                          <div style={{ borderTop: "1px solid #dce4f0", paddingTop: "8px" }}>
                            <div style={{ fontWeight: 700, marginBottom: "6px" }}>
                              Featured Medals
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                              {profile.progression.featuredAchievements.map((badge) => (
                                <Link
                                  key={badge.id}
                                  href={`/achievements/${encodeURIComponent(badge.slug)}`}
                                  title={`${badge.name} (${badge.rarityTier})`}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "5px",
                                    border: "1px solid var(--ps-badge-border)",
                                    background: "var(--ps-badge-bg)",
                                    padding: "3px 6px",
                                    textDecoration: "none",
                                    color: "var(--ps-badge-text)",
                                    fontSize: "11px",
                                  }}
                                >
                                  {badge.artworkUrl && (
                                    <img
                                      src={progressionArtworkSrc(badge.artworkUrl) ?? ""}
                                      alt=""
                                      width={20}
                                      height={20}
                                      style={{ imageRendering: "pixelated" }}
                                    />
                                  )}
                                  <span>{badge.name}</span>
                                </Link>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </section>
                  )}

                  <section className="retro-panel" aria-label="Upcoming Profile Features">
                    <div className="retro-panel-header">
                      <RetroIcon name="music" size={14} /> Profile Audio &amp; Supporter Slots
                    </div>
                    <div className="retro-panel-body" style={{ fontSize: "11.5px" }}>
                      <p style={{ margin: "0 0 6px" }}>
                        <strong>Profile Music Player:</strong> Coming soon.
                      </p>
                      <p style={{ margin: 0 }}>
                        <strong>Pro Supporter Badges:</strong> Coming soon.
                      </p>
                    </div>
                  </section>
                </div>

                {/* RIGHT COLUMN: Blurbs, Interests Table, Top Friends, Sandbox */}
                <div>
                  <section
                    className="retro-panel"
                    aria-labelledby="heading-blurbs"
                    data-profile-module="blurbs"
                    style={buildSectionPanelStyle(activeAppearance, "blurbs", contrastMode)}
                  >
                    <div
                      className="retro-panel-header retro-panel-header-warm"
                      style={buildSectionHeaderStyle(activeAppearance, "blurbs", contrastMode)}
                    >
                      <h2 id="heading-blurbs" style={{ margin: 0, fontSize: "12.5px" }}>
                        {profile.user.displayName}&apos;s Blurbs
                      </h2>
                    </div>
                    <div
                      className="retro-panel-body"
                      style={buildSectionBodyStyle(activeAppearance, "blurbs", contrastMode)}
                    >
                      <h3
                        style={{
                          margin: "0 0 4px",
                          fontSize: "12.5px",
                          color: "var(--ps-owner-accent, var(--ps-accent))",
                        }}
                      >
                        About Me
                      </h3>
                      <p style={{ margin: "0 0 12px", whiteSpace: "pre-wrap" }}>
                        {profile.profile.aboutMe ||
                          "This member has not added an About Me bio yet."}
                      </p>

                      <h3
                        style={{
                          margin: "0 0 4px",
                          fontSize: "12.5px",
                          color: "var(--ps-owner-accent, var(--ps-accent))",
                        }}
                      >
                        Who I&apos;d Like to Meet
                      </h3>
                      <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                        {profile.profile.whoIdLikeToMeet ||
                          "This member has not filled out Who I'd Like to Meet yet."}
                      </p>
                    </div>
                  </section>

                  {sectionDividerTop && (
                    <div
                      className="ps-owner-divider"
                      data-testid="owner-section-divider"
                      style={{ opacity: sectionDividerTop.opacity }}
                      aria-hidden="true"
                    >
                      {sectionDividerTop.safeUrl && (
                        <img src={sectionDividerTop.safeUrl} alt="" height={14} />
                      )}
                      {sectionDividerTop.caption && <span>{sectionDividerTop.caption}</span>}
                    </div>
                  )}

                  <section
                    className="retro-panel"
                    aria-labelledby="heading-interests"
                    data-profile-module="interests"
                    style={buildSectionPanelStyle(activeAppearance, "interests", contrastMode)}
                  >
                    <div
                      className="retro-panel-header"
                      style={buildSectionHeaderStyle(activeAppearance, "interests", contrastMode)}
                    >
                      <h2 id="heading-interests" style={{ margin: 0, fontSize: "12.5px" }}>
                        {profile.user.displayName}&apos;s Interests
                      </h2>
                    </div>
                    <div
                      className="retro-panel-body"
                      style={{
                        padding: "8px",
                        ...buildSectionBodyStyle(activeAppearance, "interests", contrastMode),
                      }}
                    >
                      {profile.profile.sections.length === 0 ? (
                        <p className="retro-help" style={{ margin: "4px" }}>
                          No interest sections published yet.
                        </p>
                      ) : (
                        <table className="retro-interests-table">
                          <tbody>
                            {profile.profile.sections.map((sec) => (
                              <tr key={sec.sectionKey}>
                                <th scope="row">
                                  {SECTION_LABELS[sec.sectionKey] ?? sec.sectionKey}
                                </th>
                                <td>{sec.bodyText}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </section>

                  <section
                    className="retro-panel"
                    aria-labelledby="heading-top-friends"
                    data-profile-module="friends"
                    style={buildSectionPanelStyle(activeAppearance, "friends", contrastMode)}
                  >
                    <div
                      className="retro-panel-header retro-panel-header-flex"
                      style={buildSectionHeaderStyle(activeAppearance, "friends", contrastMode)}
                    >
                      <h2 id="heading-top-friends" style={{ margin: 0, fontSize: "12.5px" }}>
                        {profile.user.displayName}&apos;s Friend Space (
                        {profile.social.friendsCount}{" "}
                        {profile.social.friendsCount === 1 ? "friend" : "friends"})
                      </h2>
                      {profile.social.mutualFriendsCount !== null &&
                        profile.social.mutualFriendsCount > 0 && (
                          <span className="retro-badge">
                            {profile.social.mutualFriendsCount} mutual
                          </span>
                        )}
                    </div>
                    <div
                      className="retro-panel-body"
                      style={buildSectionBodyStyle(activeAppearance, "friends", contrastMode)}
                    >
                      {profile.social.topFriends.length === 0 ? (
                        <p className="retro-help" style={{ margin: "0 0 8px" }}>
                          No Top Friends featured yet.
                        </p>
                      ) : (
                        <div className="retro-top-friends-grid" style={{ marginBottom: "10px" }}>
                          {profile.social.topFriends.map((tf) => (
                            <div key={tf.userId} className="retro-top-friend-tile">
                              <Link
                                href={`/u/${encodeURIComponent(tf.username)}`}
                                style={{ fontWeight: 700, display: "block", marginBottom: "5px" }}
                              >
                                {tf.displayName}
                              </Link>
                              <div style={{ display: "flex", justifyContent: "center" }}>
                                <ProfileAvatar
                                  mediaId={tf.avatarMediaId}
                                  displayName={tf.displayName}
                                  size={64}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {profile.viewerRelation.isOwner && (
                        <Link href="/friends" className="retro-btn">
                          Manage Friends &amp; Top Friends
                        </Link>
                      )}
                    </div>
                  </section>

                  {customLayout?.hasCustomLayout &&
                  customLayout.sandboxRenderUrl &&
                  !forceStandardView ? (
                    <section
                      className="retro-panel public-sandbox-panel"
                      aria-label="Custom Profile Layout"
                      data-testid="public-custom-layout-section"
                    >
                      <div className="retro-panel-header retro-panel-header-flex">
                        <span>
                          <RetroIcon name="palette" size={14} /> Custom Profile Canvas (Sandboxed)
                        </span>
                        <span style={{ fontSize: "11px" }}>
                          Policy <code>{customLayout.securityPolicyVersion}</code>
                        </span>
                      </div>
                      <div className="public-sandbox-frame-wrap">
                        <iframe
                          title={`${profile.user.displayName}'s Custom Profile Layout`}
                          src={customLayout.sandboxRenderUrl}
                          sandbox=""
                          referrerPolicy="no-referrer"
                          data-testid="public-custom-layout-iframe"
                          className="public-sandbox-iframe"
                          onError={() => {
                            setForceStandardView(true);
                            setLayoutFallbackNotice(
                              "Sandboxed layout failed to load safely; automatically switched to Standard Profile.",
                            );
                          }}
                        />
                      </div>
                    </section>
                  ) : (
                    <section className="retro-panel" aria-label="Profile Customization">
                      <div className="retro-panel-header">
                        <RetroIcon name="palette" size={14} /> Profile Studio &amp; Upcoming Modules
                      </div>
                      <div className="retro-panel-body" style={{ fontSize: "12px" }}>
                        <p style={{ margin: "0 0 6px" }}>
                          <strong>Profile Studio Custom Themes:</strong>{" "}
                          {forceStandardView
                            ? "You are currently viewing the accessible Courier New Standard Profile. Use the banner above to switch back to the member's custom layout."
                            : "Members can design custom retro profiles with curated patterns, palettes, and sandboxed HTML/CSS in Profile Studio while host navigation and safety controls remain protected."}
                        </p>
                        {profile.viewerRelation.isOwner && (
                          <Link href="/profile/studio" className="retro-btn retro-btn-primary">
                            Customize in Profile Studio
                          </Link>
                        )}
                        <p style={{ margin: "8px 0 0" }}>
                          <strong>Profile Comments &amp; Member Blog:</strong> Wall comments and
                          blog entries appear here when enabled.
                        </p>
                      </div>
                    </section>
                  )}
                  {footerSignoffStrip && (
                    <div
                      className="ps-owner-signoff"
                      data-testid="owner-footer-signoff"
                      style={{ opacity: footerSignoffStrip.opacity }}
                      aria-hidden="true"
                    >
                      {footerSignoffStrip.safeUrl && (
                        <img src={footerSignoffStrip.safeUrl} alt="" height={18} />
                      )}
                      {footerSignoffStrip.caption && <span>{footerSignoffStrip.caption}</span>}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </PublicShell>
  );
}
