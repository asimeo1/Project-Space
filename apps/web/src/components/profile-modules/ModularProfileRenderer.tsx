"use client";

import Link from "next/link";
import type {
  BoundedPartStyle,
  ModulePartKey,
  ProfileLayoutDocumentV2,
  ProfileLayoutRow,
  ProfileModuleInstance,
} from "@retro-social/shared";
import type { PublicProfileResponse } from "../../lib/public-api";
import type { ProfileTranslationItem } from "../../lib/portfolio-api";
import { progressionArtworkSrc } from "../../lib/phase9-api";
import { ContactPanel } from "../ContactPanel";
import { ProfileAvatar } from "../ProfileAvatar";
import { RetroIcon } from "../RetroIcon";
import { ArtGalleryModule } from "./ArtGalleryModule";
import { mergeModulePartStyles, ModuleStyleWrapper } from "./ModuleStyleWrapper";
import { GenericPersonalModule, GuestbookModule } from "./PersonalSocialModules";
import { PortfolioCollectionModule } from "./PortfolioCollectionModule";
import { VoiceReelsModule } from "./VoiceReelsModule";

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

export function isV2ModularLayout(
  layoutV2: ProfileLayoutDocumentV2 | null | undefined,
  pageSlug: string,
): boolean {
  if (!layoutV2) return false;
  if (pageSlug !== "home") return true;
  if (layoutV2.pages.length > 1) return true;
  if (layoutV2.decorations.length > 0) return true;
  if ((layoutV2.customCss ?? "").trim().length > 0) return true;
  const extendedTypes = new Set([
    "art_gallery",
    "voice_reels",
    "portfolio_collection",
    "guestbook",
    "blog_showcase",
    "timeline",
    "skills_matrix",
    "availability_status",
    "favorite_websites",
    "custom_text",
    "image_showcase",
    "web_badges",
    "custom_banner",
    "custom_footer",
  ]);
  return layoutV2.modules.some((m) => extendedTypes.has(m.type));
}

export function ModularProfileRenderer({
  profile,
  layoutV2,
  compiledModuleStyles,
  activePageSlug,
  activeLocale,
  translations,
  sandboxRenderUrl,
  securityPolicyVersion,
  csrfToken,
  highContrastMode,
  onRefreshProfile,
  onSandboxFallback,
}: {
  profile: PublicProfileResponse;
  layoutV2: ProfileLayoutDocumentV2;
  compiledModuleStyles?: Record<string, Partial<Record<ModulePartKey, BoundedPartStyle>>> | null;
  activePageSlug: string;
  activeLocale: string;
  translations: ProfileTranslationItem[];
  sandboxRenderUrl: string | null;
  securityPolicyVersion: string;
  csrfToken: string | null;
  highContrastMode: string;
  onRefreshProfile: () => Promise<void>;
  onSandboxFallback: () => void;
}) {
  const activePage =
    layoutV2.pages.find((p) => p.slug === activePageSlug && p.visible) ??
    layoutV2.pages.find((p) => p.slug === "home") ??
    layoutV2.pages[0];

  const pageId = activePage?.pageId ?? "home";
  const rows = layoutV2.layoutRows
    .filter((r) => r.pageId === pageId)
    .sort((a, b) => a.order - b.order);
  const pageModules = layoutV2.modules
    .filter((m) => m.pageId === pageId && m.visible)
    .sort((a, b) => a.order - b.order);

  const activeTranslation = translations.find((t) => t.locale === activeLocale);

  // Track whether ContactPanel was rendered inside member_summary so we always guarantee
  // protected host contact & safety actions are visible on every profile page!
  const hasMemberSummaryOnPage = pageModules.some((m) => m.type === "member_summary");
  const hasSandboxIslandOnPage = pageModules.some((m) => m.type === "custom_html_island");

  function slotCountForRow(kind: ProfileLayoutRow["kind"]): number {
    if (kind === "full_width") return 1;
    if (kind === "three_column") return 3;
    return 2;
  }

  function renderModule(mod: ProfileModuleInstance) {
    if (!mod.visible) return null;
    const partStyles = mergeModulePartStyles(mod.styles, compiledModuleStyles?.[mod.instanceId]);
    const localizedTitle = mod.localizedTitles?.[activeLocale] ?? mod.title;

    switch (mod.type) {
      case "member_summary":
        return (
          <div key={mod.instanceId} style={{ display: "grid", gap: "12px" }}>
            <ModuleStyleWrapper
              instanceId={mod.instanceId}
              type="member_summary"
              title={localizedTitle || profile.user.displayName}
              headerRight={
                profile.viewerRelation.isOwner ? (
                  <span style={{ display: "flex", gap: "8px", fontSize: "11px" }}>
                    <Link href="/profile/edit">
                      <RetroIcon name="edit" size={13} /> Edit Profile
                    </Link>
                    <Link href="/profile/studio" data-testid="open-profile-studio-link">
                      Profile Studio
                    </Link>
                  </span>
                ) : undefined
              }
              partStyles={partStyles}
              decorations={layoutV2.decorations}
              highContrastMode={highContrastMode}
            >
              <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                <ProfileAvatar
                  mediaId={profile.profile.avatarMediaId}
                  displayName={profile.user.displayName}
                  size={108}
                />
                <div style={{ minWidth: 0, fontSize: "11.5px" }}>
                  <div style={{ fontWeight: 700, fontSize: "13px" }}>
                    {profile.user.displayName}
                  </div>
                  <div style={{ opacity: 0.78, marginBottom: "5px" }}>@{profile.user.username}</div>
                  {profile.profile.isOnline === true && (
                    <div style={{ marginBottom: "5px" }}>
                      <span className="retro-online-pill">ONLINE NOW</span>
                    </div>
                  )}
                  {(activeTranslation?.headline || profile.profile.headline) && (
                    <p style={{ margin: "0 0 5px", fontStyle: "italic" }}>
                      &ldquo;{activeTranslation?.headline || profile.profile.headline}&rdquo;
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
                </div>
              </div>
              {profile.profile.personalQuote && (
                <blockquote
                  style={{
                    margin: "10px 0 0",
                    padding: "6px 8px",
                    background: "var(--ps-owner-surface-alt, var(--ps-panel-muted))",
                    borderLeft: "3px solid var(--ps-owner-accent, #2f5aa0)",
                    fontSize: "11.5px",
                  }}
                >
                  {profile.profile.personalQuote}
                </blockquote>
              )}
            </ModuleStyleWrapper>

            {/* Protected Host Contact & Safety Panel — ALWAYS unstyleable & accessible */}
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
              csrfToken={csrfToken}
              onRefresh={onRefreshProfile}
            />
          </div>
        );

      case "blurbs":
        return (
          <ModuleStyleWrapper
            key={mod.instanceId}
            instanceId={mod.instanceId}
            type="blurbs"
            title={localizedTitle || `${profile.user.displayName}'s Blurbs`}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            highContrastMode={highContrastMode}
          >
            <h3
              style={{
                margin: "0 0 4px",
                fontSize: "12.5px",
                color: "var(--ps-owner-accent, var(--ps-accent))",
              }}
            >
              {activeLocale === "ja" ? "自己紹介 (About Me)" : "About Me"}
            </h3>
            <p style={{ margin: "0 0 12px", whiteSpace: "pre-wrap" }}>
              {activeTranslation?.aboutMe ||
                profile.profile.aboutMe ||
                "This member has not added an About Me bio yet."}
            </p>
            <h3
              style={{
                margin: "0 0 4px",
                fontSize: "12.5px",
                color: "var(--ps-owner-accent, var(--ps-accent))",
              }}
            >
              {activeLocale === "ja"
                ? "出会いたい人 (Who I'd Like to Meet)"
                : "Who I'd Like to Meet"}
            </h3>
            <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>
              {activeTranslation?.whoIdLikeToMeet ||
                profile.profile.whoIdLikeToMeet ||
                "This member has not filled out Who I'd Like to Meet yet."}
            </p>
          </ModuleStyleWrapper>
        );

      case "interests_table":
        return (
          <ModuleStyleWrapper
            key={mod.instanceId}
            instanceId={mod.instanceId}
            type="interests_table"
            title={localizedTitle || `${profile.user.displayName}'s Interests`}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            highContrastMode={highContrastMode}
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
                      <th scope="row">{SECTION_LABELS[sec.sectionKey] ?? sec.sectionKey}</th>
                      <td>{sec.bodyText}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </ModuleStyleWrapper>
        );

      case "friend_space":
        return (
          <ModuleStyleWrapper
            key={mod.instanceId}
            instanceId={mod.instanceId}
            type="friend_space"
            title={
              localizedTitle ||
              `${profile.user.displayName}'s Friend Space (${profile.social.friendsCount})`
            }
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            highContrastMode={highContrastMode}
          >
            {profile.social.topFriends.length === 0 ? (
              <p className="retro-help" style={{ margin: 0 }}>
                No Top Friends featured yet.
              </p>
            ) : (
              <div className="retro-top-friends-grid">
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
          </ModuleStyleWrapper>
        );

      case "social_handles":
        return (
          <ModuleStyleWrapper
            key={mod.instanceId}
            instanceId={mod.instanceId}
            type="social_handles"
            title={localizedTitle || "Social Handles"}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            highContrastMode={highContrastMode}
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
                        <code>{h.handleValue}</code>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </ModuleStyleWrapper>
        );

      case "achievements_showcase":
        if (!profile.progression?.visible) return null;
        return (
          <section
            key={mod.instanceId}
            className="retro-panel"
            aria-label="Member Progression and Achievements"
            data-testid="host-profile-progression-panel"
          >
            <div className="retro-panel-header">
              Level {profile.progression.currentLevel} &middot;{" "}
              {profile.progression.rank?.name ?? "Member"}
            </div>
            <div className="retro-panel-body" style={{ fontSize: "11.5px" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                {profile.progression.rank?.artworkUrl && (
                  <img
                    src={progressionArtworkSrc(profile.progression.rank.artworkUrl) ?? ""}
                    alt={`${profile.progression.rank.name} rank emblem`}
                    width={40}
                    height={40}
                    style={{ imageRendering: "pixelated" }}
                  />
                )}
                <div>
                  <div style={{ fontWeight: 700 }}>
                    {profile.progression.rank?.name ?? "Newcomer"}
                  </div>
                  <div>
                    {profile.progression.totalXp.toLocaleString()} XP &middot;{" "}
                    {profile.progression.achievementsEarnedCount} achievements
                  </div>
                </div>
              </div>
            </div>
          </section>
        );

      case "guestbook":
        return (
          <GuestbookModule
            key={mod.instanceId}
            username={profile.user.username}
            module={mod}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            csrfToken={csrfToken}
            isAuthenticated={profile.viewerRelation.isAuthenticated}
            highContrastMode={highContrastMode}
          />
        );

      case "art_gallery":
        return (
          <ArtGalleryModule
            key={mod.instanceId}
            username={profile.user.username}
            module={mod}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            activeLocale={activeLocale}
            csrfToken={csrfToken}
            isAuthenticated={profile.viewerRelation.isAuthenticated}
            highContrastMode={highContrastMode}
          />
        );

      case "voice_reels":
        return (
          <VoiceReelsModule
            key={mod.instanceId}
            username={profile.user.username}
            module={mod}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            activeLocale={activeLocale}
            highContrastMode={highContrastMode}
          />
        );

      case "portfolio_collection":
        return (
          <PortfolioCollectionModule
            key={mod.instanceId}
            username={profile.user.username}
            module={mod}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            activeLocale={activeLocale}
            highContrastMode={highContrastMode}
          />
        );

      case "custom_html_island":
        if (!sandboxRenderUrl) return null;
        return (
          <section
            key={mod.instanceId}
            className="retro-panel public-sandbox-panel"
            aria-label={localizedTitle || "Custom Profile Sandbox Island"}
            data-testid="public-custom-layout-section"
          >
            <div className="retro-panel-header retro-panel-header-flex">
              <span>
                <RetroIcon name="palette" size={14} />{" "}
                {localizedTitle || "Custom Profile Canvas (Sandboxed)"}
              </span>
              <span style={{ fontSize: "11px" }}>
                Policy <code>{securityPolicyVersion}</code>
              </span>
            </div>
            <div className="public-sandbox-frame-wrap">
              <iframe
                title={`${profile.user.displayName}'s Custom Profile Island`}
                src={sandboxRenderUrl}
                sandbox=""
                referrerPolicy="no-referrer"
                data-testid="public-custom-layout-iframe"
                className="public-sandbox-iframe"
                onError={onSandboxFallback}
              />
            </div>
          </section>
        );

      default:
        return (
          <GenericPersonalModule
            key={mod.instanceId}
            module={mod}
            partStyles={partStyles}
            decorations={layoutV2.decorations}
            activeLocale={activeLocale}
            highContrastMode={highContrastMode}
          />
        );
    }
  }

  const canvasGapPx = layoutV2.theme.canvasGapPx ?? 12;
  const canvasMaxWidthPx = layoutV2.theme.canvasMaxWidthPx;

  return (
    <div
      data-testid="modular-profile-renderer"
      data-active-page={activePageSlug}
      style={{
        display: "grid",
        gap: `${canvasGapPx}px`,
        maxWidth: canvasMaxWidthPx ? `${canvasMaxWidthPx}px` : undefined,
        margin: canvasMaxWidthPx ? "0 auto" : undefined,
      }}
    >
      {rows.map((row: ProfileLayoutRow) => {
        const slotCount = slotCountForRow(row.kind);
        const rowModules = pageModules.filter((m) => m.rowId === row.rowId);
        const fullWidthMods = rowModules.filter((m) => m.widthSpan === "full");
        const slottedMods = rowModules.filter((m) => m.widthSpan !== "full");
        return (
          <div
            key={row.rowId}
            className={`ps-layout-row ps-layout-row-${row.kind}`}
            data-row-id={row.rowId}
            data-row-template={row.kind}
            style={{ gap: `${row.gapPx ?? canvasGapPx}px` }}
          >
            {fullWidthMods.length > 0 && (
              <div
                style={{
                  gridColumn: "1 / -1",
                  display: "grid",
                  gap: `${canvasGapPx}px`,
                  minWidth: 0,
                }}
              >
                {fullWidthMods.map((mod) => renderModule(mod))}
              </div>
            )}
            {Array.from({ length: slotCount }, (_, slotIdx) => {
              const slotMods = slottedMods
                .filter((m) => Math.min(slotCount - 1, Math.max(0, m.slotIndex)) === slotIdx)
                .sort((a, b) => a.order - b.order);
              return (
                <div
                  key={`${row.rowId}_slot_${slotIdx}`}
                  className="ps-layout-col"
                  style={{
                    display: "grid",
                    gap: `${canvasGapPx}px`,
                    alignContent: "start",
                    minWidth: 0,
                  }}
                >
                  {slotMods.map((mod) => renderModule(mod))}
                </div>
              );
            })}
          </div>
        );
      })}

      {sandboxRenderUrl && !hasSandboxIslandOnPage && (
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
              Policy <code>{securityPolicyVersion}</code>
            </span>
          </div>
          <div className="public-sandbox-frame-wrap">
            <iframe
              title={`${profile.user.displayName}'s Custom Profile Layout`}
              src={sandboxRenderUrl}
              sandbox=""
              referrerPolicy="no-referrer"
              data-testid="public-custom-layout-iframe"
              className="public-sandbox-iframe"
              onError={onSandboxFallback}
            />
          </div>
        </section>
      )}

      {!hasMemberSummaryOnPage && (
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
          csrfToken={csrfToken}
          onRefresh={onRefreshProfile}
        />
      )}
    </div>
  );
}
