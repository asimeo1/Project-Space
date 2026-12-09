"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ContactPanel } from "../../../components/ContactPanel";
import { ProfileAvatar } from "../../../components/ProfileAvatar";
import { PublicShell } from "../../../components/PublicShell";
import { RetroIcon } from "../../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  publicApiRequest,
  type MediaAccessResponse,
  type PublicProfileResponse,
} from "../../../lib/public-api";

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

export default function StandardProfilePage() {
  const params = useParams<{ username: string }>();
  const username = decodeURIComponent(params?.username ?? "");
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setNotFound(false);
      const [sessRes, profRes] = await Promise.all([
        authApiRequest<AuthSessionResponse>("/session"),
        publicApiRequest<PublicProfileResponse>(`/users/${encodeURIComponent(username)}`),
      ]);
      if (sessRes.ok) setSession(sessRes.data);

      if (profRes.ok) {
        setProfile(profRes.data);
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

  return (
    <PublicShell activeNav="profile" sessionOverride={session} onSessionChange={setSession}>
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

          {bannerUrl && (
            <div className="retro-profile-banner">
              <img src={bannerUrl} alt={`${profile.user.displayName}'s profile banner`} />
            </div>
          )}

          <div className="retro-profile-grid">
            {/* LEFT COLUMN: Identity Card, Protected Contact Panel, Social Handles */}
            <div>
              <section className="retro-panel" aria-label="Member Summary">
                <div className="retro-panel-header retro-panel-header-flex">
                  <span>{profile.user.displayName}</span>
                  {profile.viewerRelation.isOwner && (
                    <Link href="/profile/edit" style={{ fontSize: "11px" }}>
                      <RetroIcon name="edit" size={13} /> Edit Profile
                    </Link>
                  )}
                </div>
                <div className="retro-panel-body">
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
                      <div style={{ color: "#555555", marginBottom: "5px" }}>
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
                        background: "#f4f7fc",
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
                csrfToken={session?.csrfToken ?? null}
                onRefresh={() => loadData(true)}
              />

              <section className="retro-panel" aria-label="Social Handles">
                <div className="retro-panel-header">Social Handles</div>
                <div className="retro-panel-body">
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

              {/* Honest Phase 5 & Phase 10 Sidebar Slots */}
              <section className="retro-panel" aria-label="Upcoming Profile Features">
                <div className="retro-panel-header">
                  <RetroIcon name="music" size={14} /> Profile Audio &amp; Badges
                </div>
                <div className="retro-panel-body" style={{ fontSize: "11.5px" }}>
                  <p style={{ margin: "0 0 6px" }}>
                    <strong>Profile Music Player:</strong> Coming in Phase 5.
                  </p>
                  <p style={{ margin: 0 }}>
                    <strong>Pro Supporter Badges:</strong> Coming in Phase 10.
                  </p>
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: Blurbs, Interests Table, Top Friends, Future Wall/Layout Slots */}
            <div>
              <section className="retro-panel" aria-labelledby="heading-blurbs">
                <div className="retro-panel-header retro-panel-header-warm">
                  <h2 id="heading-blurbs" style={{ margin: 0, fontSize: "12.5px" }}>
                    {profile.user.displayName}&apos;s Blurbs
                  </h2>
                </div>
                <div className="retro-panel-body">
                  <h3 style={{ margin: "0 0 4px", fontSize: "12.5px", color: "#9e4b00" }}>
                    About Me
                  </h3>
                  <p style={{ margin: "0 0 12px", whiteSpace: "pre-wrap" }}>
                    {profile.profile.aboutMe || "This member has not added an About Me bio yet."}
                  </p>

                  <h3 style={{ margin: "0 0 4px", fontSize: "12.5px", color: "#9e4b00" }}>
                    Who I&apos;d Like to Meet
                  </h3>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                    {profile.profile.whoIdLikeToMeet ||
                      "This member has not filled out Who I'd Like to Meet yet."}
                  </p>
                </div>
              </section>

              <section className="retro-panel" aria-labelledby="heading-interests">
                <div className="retro-panel-header">
                  <h2 id="heading-interests" style={{ margin: 0, fontSize: "12.5px" }}>
                    {profile.user.displayName}&apos;s Interests
                  </h2>
                </div>
                <div className="retro-panel-body" style={{ padding: "8px" }}>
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
                </div>
              </section>

              <section className="retro-panel" aria-labelledby="heading-top-friends">
                <div className="retro-panel-header retro-panel-header-flex">
                  <h2 id="heading-top-friends" style={{ margin: 0, fontSize: "12.5px" }}>
                    {profile.user.displayName}&apos;s Friend Space ({profile.social.friendsCount}{" "}
                    {profile.social.friendsCount === 1 ? "friend" : "friends"})
                  </h2>
                  {profile.social.mutualFriendsCount !== null &&
                    profile.social.mutualFriendsCount > 0 && (
                      <span className="retro-badge">
                        {profile.social.mutualFriendsCount} mutual
                      </span>
                    )}
                </div>
                <div className="retro-panel-body">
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

              <section className="retro-panel" aria-label="Future Profile Modules">
                <div className="retro-panel-header">
                  <RetroIcon name="palette" size={14} /> Profile Comments, Blog &amp; Custom Layouts
                </div>
                <div className="retro-panel-body" style={{ fontSize: "12px" }}>
                  <p style={{ margin: "0 0 6px" }}>
                    <strong>Custom HTML/CSS Profile Themes (Phase 4):</strong> Sandboxed custom
                    profile layouts will render here while keeping the Contact Panel and navigation
                    protected.
                  </p>
                  <p style={{ margin: 0 }}>
                    <strong>Profile Comments &amp; Member Blog (Phase 6):</strong> Moderated wall
                    comments and blog entries will appear here once Phase 6 launches.
                  </p>
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </PublicShell>
  );
}
