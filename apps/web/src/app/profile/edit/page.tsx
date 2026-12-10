"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ProfileAvatar } from "../../../components/ProfileAvatar";
import { PublicShell } from "../../../components/PublicShell";
import { RetroIcon } from "../../../components/RetroIcon";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import {
  publicApiRequest,
  type MyProfileResponse,
  type PrivacySettingsDto,
} from "../../../lib/public-api";

const STANDARD_SECTIONS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "interests", label: "General Interests" },
  { key: "hobbies", label: "Hobbies" },
  { key: "music", label: "Music" },
  { key: "movies", label: "Movies" },
  { key: "television", label: "Television" },
  { key: "books", label: "Books" },
  { key: "gaming", label: "Gaming" },
  { key: "heroes", label: "Heroes" },
];

export default function ProfileEditPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [data, setData] = useState<MyProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Profile form state
  const [displayName, setDisplayName] = useState("");
  const [headline, setHeadline] = useState("");
  const [mood, setMood] = useState("");
  const [personalQuote, setPersonalQuote] = useState("");
  const [aboutMe, setAboutMe] = useState("");
  const [whoIdLikeToMeet, setWhoIdLikeToMeet] = useState("");
  const [sectionsMap, setSectionsMap] = useState<Record<string, string>>({});
  const [instagram, setInstagram] = useState("");
  const [tiktok, setTiktok] = useState("");
  const [discord, setDiscord] = useState("");

  // Privacy form state
  const [privacy, setPrivacy] = useState<PrivacySettingsDto | null>(null);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<"avatar" | "banner" | null>(null);
  const [profileNotice, setProfileNotice] = useState<{
    kind: "ok" | "warn" | "err";
    text: string;
  } | null>(null);
  const [privacyNotice, setPrivacyNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  const loadEditor = useCallback(async () => {
    setLoading(true);
    const sessRes = await authApiRequest<AuthSessionResponse>("/session");
    if (!sessRes.ok || !sessRes.data.authenticated) {
      setSession(sessRes.ok ? sessRes.data : null);
      setData(null);
      setLoading(false);
      return;
    }
    setSession(sessRes.data);

    const profRes = await publicApiRequest<MyProfileResponse>("/me/profile");
    if (profRes.ok) {
      const p = profRes.data;
      setData(p);
      setDisplayName(p.user.displayName);
      setHeadline(p.published.headline ?? "");
      setMood(p.published.mood ?? "");
      setPersonalQuote(p.published.personalQuote ?? "");
      setAboutMe(p.published.aboutMe ?? "");
      setWhoIdLikeToMeet(p.published.whoIdLikeToMeet ?? "");

      const nextSec: Record<string, string> = {};
      for (const s of p.published.sections) {
        nextSec[s.sectionKey] = s.bodyText;
      }
      setSectionsMap(nextSec);

      setInstagram(
        p.published.socialHandles.find((h) => h.platform === "instagram")?.handleValue ?? "",
      );
      setTiktok(p.published.socialHandles.find((h) => h.platform === "tiktok")?.handleValue ?? "");
      setDiscord(
        p.published.socialHandles.find((h) => h.platform === "discord")?.handleValue ?? "",
      );
      setPrivacy(p.privacy);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadEditor();
  }, [loadEditor]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice(null);

    const sections = STANDARD_SECTIONS.map((s) => ({
      sectionKey: s.key,
      bodyText: sectionsMap[s.key] ?? "",
    })).filter((s) => s.bodyText.trim().length > 0);

    const socialHandles: Array<{
      platform: "instagram" | "tiktok" | "discord";
      handleValue: string;
    }> = [];
    if (instagram.trim())
      socialHandles.push({ platform: "instagram", handleValue: instagram.trim() });
    if (tiktok.trim()) socialHandles.push({ platform: "tiktok", handleValue: tiktok.trim() });
    if (discord.trim()) socialHandles.push({ platform: "discord", handleValue: discord.trim() });

    const res = await publicApiRequest<{
      published: boolean;
      moderationState: string;
      message: string;
    }>("/me/profile", {
      method: "PATCH",
      csrfToken: session?.csrfToken ?? null,
      body: {
        displayName: displayName.trim(),
        headline,
        mood,
        personalQuote,
        aboutMe,
        whoIdLikeToMeet,
        sections,
        socialHandles,
      },
    });

    setSavingProfile(false);
    if (res.ok) {
      setProfileNotice({
        kind: res.data.published ? "ok" : "warn",
        text: `${res.data.message} (Moderation state: ${res.data.moderationState})`,
      });
      await loadEditor();
    } else {
      setProfileNotice({ kind: "err", text: res.error.message });
    }
  }

  async function handleMediaUpload(kind: "avatar" | "banner", file: File) {
    setUploadingKind(kind);
    setProfileNotice(null);

    const initRes = await publicApiRequest<{
      mediaId: string;
      uploadUrl: string;
    }>(`/me/profile/${kind}/initiate`, {
      method: "POST",
      csrfToken: session?.csrfToken ?? null,
      body: {
        declaredMime: file.type,
        declaredSizeBytes: file.size,
      },
    });

    if (!initRes.ok) {
      setProfileNotice({ kind: "err", text: initRes.error.message });
      setUploadingKind(null);
      return;
    }

    try {
      const putRes = await fetch(initRes.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putRes.ok) {
        setProfileNotice({
          kind: "err",
          text: "Failed to upload file bytes to quarantine storage.",
        });
        setUploadingKind(null);
        return;
      }
    } catch {
      setProfileNotice({
        kind: "err",
        text: "Network error while uploading image to quarantine storage.",
      });
      setUploadingKind(null);
      return;
    }

    const compRes = await publicApiRequest<{ moderationState: string }>(
      `/me/profile/${kind}/complete`,
      {
        method: "POST",
        csrfToken: session?.csrfToken ?? null,
        body: { mediaId: initRes.data.mediaId },
      },
    );

    setUploadingKind(null);
    if (compRes.ok) {
      setProfileNotice({
        kind: "warn",
        text: `Your ${kind} was uploaded to quarantine and submitted for automated image moderation (${compRes.data.moderationState}). It will appear publicly only after approval.`,
      });
      await loadEditor();
    } else {
      setProfileNotice({ kind: "err", text: compRes.error.message });
    }
  }

  async function handleSavePrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (!privacy) return;
    setSavingPrivacy(true);
    setPrivacyNotice(null);

    const res = await publicApiRequest<PrivacySettingsDto>("/me/privacy", {
      method: "PATCH",
      csrfToken: session?.csrfToken ?? null,
      body: {
        profileVisibility: privacy.profileVisibility,
        discoverableInBrowse: privacy.discoverableInBrowse,
        discoverableInSearch: privacy.discoverableInSearch,
        friendRequestPolicy: privacy.friendRequestPolicy,
        friendsListVisibility: privacy.friendsListVisibility,
        showOnlineStatus: privacy.showOnlineStatus,
        showLastOnline: privacy.showLastOnline,
        showViewCounter: privacy.showViewCounter,
        showcaseEligible: privacy.showcaseEligible,
        searchEngineIndexingAllowed: privacy.searchEngineIndexingAllowed,
        socialHandlesPublic: privacy.socialHandlesPublic,
        privateMailPolicy: privacy.privateMailPolicy,
        instantMessagePolicy: privacy.instantMessagePolicy,
        messageRequestPolicy: privacy.messageRequestPolicy,
        groupChatInvitePolicy: privacy.groupChatInvitePolicy,
        communityInvitePolicy: privacy.communityInvitePolicy,
        readReceiptsEnabled: privacy.readReceiptsEnabled,
        typingIndicatorsEnabled: privacy.typingIndicatorsEnabled,
        progressionVisibility: privacy.progressionVisibility,
        leaderboardOptIn: privacy.leaderboardOptIn,
        showAchievementsOnProfile: privacy.showAchievementsOnProfile,
      },
    });

    setSavingPrivacy(false);
    if (res.ok) {
      setPrivacy(res.data);
      setPrivacyNotice({
        kind: "ok",
        text: "Privacy & discovery settings saved (intersected with age-assurance safety rules).",
      });
    } else {
      setPrivacyNotice({ kind: "err", text: res.error.message });
    }
  }

  return (
    <PublicShell activeNav="profile" sessionOverride={session} onSessionChange={setSession}>
      {loading ? (
        <section className="retro-panel">
          <div className="retro-panel-body" role="status" aria-live="polite">
            Loading profile editor...
          </div>
        </section>
      ) : !session?.authenticated || !data ? (
        <section className="retro-panel">
          <div className="retro-panel-header">Sign In Required</div>
          <div className="retro-panel-body">
            <p style={{ margin: "0 0 10px" }}>
              Please sign in to edit your standard profile, avatar, and privacy settings.
            </p>
            <Link href="/login" className="retro-btn retro-btn-primary">
              Sign In
            </Link>
          </div>
        </section>
      ) : (
        <>
          <div className="retro-panel">
            <div className="retro-panel-header retro-panel-header-flex">
              <span>
                <RetroIcon name="edit" size={14} /> Edit Standard Profile (@{data.user.username})
              </span>
              <Link
                href={`/u/${encodeURIComponent(data.user.username)}`}
                style={{ fontSize: "11.5px" }}
              >
                View Public Profile &raquo;
              </Link>
            </div>
            <div className="retro-panel-body">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                  marginBottom: "10px",
                }}
              >
                <p style={{ margin: 0, fontSize: "12px" }}>
                  Standard profile fields accept <strong>plain text only</strong> and pass through
                  Phase 2 moderation. Want retro patterns, palettes, and sandboxed HTML/CSS?
                </p>
                <Link href="/profile/studio" className="retro-btn retro-btn-primary">
                  Open Profile Studio
                </Link>
              </div>

              {profileNotice && (
                <div
                  className={`retro-alert ${
                    profileNotice.kind === "ok"
                      ? "retro-alert-success"
                      : profileNotice.kind === "warn"
                        ? "retro-alert-warning"
                        : "retro-alert-error"
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  {profileNotice.text}
                </div>
              )}

              {/* Avatar & Banner Upload */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "16px",
                  alignItems: "center",
                  padding: "10px",
                  background: "#f5f8fc",
                  border: "1px solid #c5d3e6",
                  marginBottom: "14px",
                }}
              >
                <ProfileAvatar
                  mediaId={data.published.avatarMediaId}
                  displayName={data.user.displayName}
                  size={76}
                />
                <div style={{ flex: 1, minWidth: "220px" }}>
                  <div className="retro-form-row" style={{ marginBottom: "8px" }}>
                    <label className="retro-label" htmlFor="avatar-upload-input">
                      Upload Profile Avatar (JPEG, PNG, or WebP)
                    </label>
                    <input
                      id="avatar-upload-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingKind !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleMediaUpload("avatar", f);
                      }}
                    />
                    {data.pendingMedia.avatar && (
                      <p className="retro-help">
                        Pending avatar status: <code>{data.pendingMedia.avatar.uploadState}</code>
                      </p>
                    )}
                  </div>
                  <div className="retro-form-row" style={{ marginBottom: 0 }}>
                    <label className="retro-label" htmlFor="banner-upload-input">
                      Upload Profile Banner (JPEG, PNG, or WebP)
                    </label>
                    <input
                      id="banner-upload-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingKind !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleMediaUpload("banner", f);
                      }}
                    />
                    {data.pendingMedia.banner && (
                      <p className="retro-help">
                        Pending banner status: <code>{data.pendingMedia.banner.uploadState}</code>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <form onSubmit={(e) => void handleSaveProfile(e)}>
                <div className="retro-directory-grid">
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="edit-display-name">
                      Display Name
                    </label>
                    <input
                      id="edit-display-name"
                      className="retro-input"
                      required
                      maxLength={64}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </div>
                  <div className="retro-form-row">
                    <label className="retro-label" htmlFor="edit-mood">
                      Current Mood
                    </label>
                    <input
                      id="edit-mood"
                      className="retro-input"
                      maxLength={64}
                      value={mood}
                      onChange={(e) => setMood(e.target.value)}
                      placeholder="e.g., Listening to indie rock"
                    />
                  </div>
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="edit-headline">
                    Headline (max 140 chars)
                  </label>
                  <input
                    id="edit-headline"
                    className="retro-input"
                    maxLength={140}
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="Short classic tagline shown under your name"
                  />
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="edit-quote">
                    Personal Quote (max 240 chars)
                  </label>
                  <input
                    id="edit-quote"
                    className="retro-input"
                    maxLength={240}
                    value={personalQuote}
                    onChange={(e) => setPersonalQuote(e.target.value)}
                  />
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="edit-about-me">
                    About Me (plain text, max 4000 chars)
                  </label>
                  <textarea
                    id="edit-about-me"
                    className="retro-textarea"
                    rows={5}
                    maxLength={4000}
                    value={aboutMe}
                    onChange={(e) => setAboutMe(e.target.value)}
                  />
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="edit-meet">
                    Who I&apos;d Like to Meet (plain text, max 2000 chars)
                  </label>
                  <textarea
                    id="edit-meet"
                    className="retro-textarea"
                    rows={3}
                    maxLength={2000}
                    value={whoIdLikeToMeet}
                    onChange={(e) => setWhoIdLikeToMeet(e.target.value)}
                  />
                </div>

                <h3 style={{ margin: "14px 0 8px", fontSize: "13px", color: "#18315c" }}>
                  Standard Profile Sections
                </h3>
                <div className="retro-directory-grid">
                  {STANDARD_SECTIONS.map((sec) => (
                    <div key={sec.key} className="retro-form-row">
                      <label className="retro-label" htmlFor={`edit-sec-${sec.key}`}>
                        {sec.label}
                      </label>
                      <textarea
                        id={`edit-sec-${sec.key}`}
                        className="retro-textarea"
                        rows={2}
                        maxLength={2000}
                        value={sectionsMap[sec.key] ?? ""}
                        onChange={(e) =>
                          setSectionsMap((prev) => ({ ...prev, [sec.key]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                </div>

                <h3 style={{ margin: "14px 0 8px", fontSize: "13px", color: "#18315c" }}>
                  External Social Handles (Optional)
                </h3>
                <div className="retro-pillars-grid" style={{ marginBottom: "12px" }}>
                  <div>
                    <label className="retro-label" htmlFor="edit-instagram">
                      Instagram (handle or URL)
                    </label>
                    <input
                      id="edit-instagram"
                      className="retro-input"
                      value={instagram}
                      onChange={(e) => setInstagram(e.target.value)}
                      placeholder="username or https://instagram.com/..."
                    />
                  </div>
                  <div>
                    <label className="retro-label" htmlFor="edit-tiktok">
                      TikTok (handle or URL)
                    </label>
                    <input
                      id="edit-tiktok"
                      className="retro-input"
                      value={tiktok}
                      onChange={(e) => setTiktok(e.target.value)}
                      placeholder="username or https://www.tiktok.com/@..."
                    />
                  </div>
                  <div>
                    <label className="retro-label" htmlFor="edit-discord">
                      Discord (username ONLY — no invites!)
                    </label>
                    <input
                      id="edit-discord"
                      className="retro-input"
                      value={discord}
                      onChange={(e) => setDiscord(e.target.value)}
                      placeholder="my_discord_handle"
                    />
                  </div>
                </div>

                <div className="retro-actions">
                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={savingProfile}
                  >
                    {savingProfile ? "Submitting to Moderation..." : "Save & Submit Profile"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Privacy & Discovery Settings Panel */}
          {privacy && (
            <section className="retro-panel" aria-labelledby="heading-privacy">
              <div className="retro-panel-header">
                <h2 id="heading-privacy" style={{ margin: 0, fontSize: "12.5px" }}>
                  <RetroIcon name="shield" size={14} /> Privacy, Discovery &amp; Safety Controls
                </h2>
              </div>
              <div className="retro-panel-body">
                {privacy.agePolicyBounds.isMinorOrUnverified && (
                  <div className="retro-alert retro-alert-info">
                    <strong>Age-Assurance Safeguards Active:</strong> Because this account does not
                    currently hold verified adult age assurance, public anonymous visibility, public
                    showcase eligibility, search-engine indexing, and public social handles are
                    automatically capped fail-closed for your protection.
                  </div>
                )}

                {privacyNotice && (
                  <div
                    className={`retro-alert ${
                      privacyNotice.kind === "ok" ? "retro-alert-success" : "retro-alert-error"
                    }`}
                    role="status"
                  >
                    {privacyNotice.text}
                  </div>
                )}

                <form onSubmit={(e) => void handleSavePrivacy(e)}>
                  <div className="retro-pillars-grid" style={{ marginBottom: "10px" }}>
                    <div className="retro-form-row">
                      <label className="retro-label" htmlFor="priv-visibility">
                        Profile Visibility
                      </label>
                      <select
                        id="priv-visibility"
                        className="retro-input"
                        value={privacy.profileVisibility}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            profileVisibility: e.target
                              .value as PrivacySettingsDto["profileVisibility"],
                          })
                        }
                      >
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <option value="public">Public (Anyone)</option>
                        )}
                        <option value="members_only">Signed-In Members Only</option>
                        <option value="friends_only">Friends Only</option>
                        <option value="private">Private (Only Me)</option>
                      </select>
                    </div>

                    <div className="retro-form-row">
                      <label className="retro-label" htmlFor="priv-friend-req">
                        Who Can Send Friend Requests
                      </label>
                      <select
                        id="priv-friend-req"
                        className="retro-input"
                        value={privacy.friendRequestPolicy}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            friendRequestPolicy: e.target
                              .value as PrivacySettingsDto["friendRequestPolicy"],
                          })
                        }
                      >
                        <option value="everyone">Everyone</option>
                        <option value="friends_of_friends">Friends of Friends</option>
                        <option value="none">Nobody</option>
                      </select>
                    </div>

                    <div className="retro-form-row">
                      <label className="retro-label" htmlFor="priv-friends-list">
                        Friends List Visibility
                      </label>
                      <select
                        id="priv-friends-list"
                        className="retro-input"
                        value={privacy.friendsListVisibility}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            friendsListVisibility: e.target
                              .value as PrivacySettingsDto["friendsListVisibility"],
                          })
                        }
                      >
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <option value="public">Public</option>
                        )}
                        <option value="members_only">Members Only</option>
                        <option value="friends_only">Friends Only</option>
                        <option value="private">Private (Only Me)</option>
                      </select>
                    </div>
                  </div>

                  <div className="retro-directory-grid" style={{ marginBottom: "12px" }}>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.discoverableInBrowse}
                        disabled={privacy.agePolicyBounds.isMinorOrUnverified}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, discoverableInBrowse: e.target.checked })
                        }
                      />
                      <span>Show in Browse Directory</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.discoverableInSearch}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, discoverableInSearch: e.target.checked })
                        }
                      />
                      <span>Discoverable in Member Search</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.showOnlineStatus}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, showOnlineStatus: e.target.checked })
                        }
                      />
                      <span>Show Online Status Badge</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.showLastOnline}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, showLastOnline: e.target.checked })
                        }
                      />
                      <span>Show Last Online Date</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.showViewCounter}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, showViewCounter: e.target.checked })
                        }
                      />
                      <span>Display Classic Profile View Counter</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.showcaseEligible}
                        disabled={!privacy.agePolicyBounds.allowPublicShowcase}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, showcaseEligible: e.target.checked })
                        }
                      />
                      <span>Opt into Public New Members Showcase</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.socialHandlesPublic}
                        disabled={!privacy.agePolicyBounds.allowPublicSocialHandles}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, socialHandlesPublic: e.target.checked })
                        }
                      />
                      <span>Display Social Handles Publicly</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.searchEngineIndexingAllowed}
                        disabled={!privacy.agePolicyBounds.allowSearchIndexing}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            searchEngineIndexingAllowed: e.target.checked,
                          })
                        }
                      />
                      <span>Allow External Search Engine Indexing</span>
                    </label>
                  </div>

                  <hr style={{ margin: "12px 0", borderColor: "#b8c7dc" }} />
                  <h3 style={{ margin: "0 0 8px", fontSize: "12px" }}>
                    Messaging, Instant Messenger &amp; Communities Privacy
                  </h3>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                      gap: "10px",
                      marginBottom: "10px",
                    }}
                  >
                    <div>
                      <label className="retro-label" htmlFor="priv-mail-policy">
                        Private Mail Policy
                      </label>
                      <select
                        id="priv-mail-policy"
                        className="retro-input"
                        value={privacy.privateMailPolicy ?? "friends_only"}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            privateMailPolicy: e.target
                              .value as PrivacySettingsDto["privateMailPolicy"],
                          })
                        }
                      >
                        <option value="friends_only">Friends only</option>
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <option value="everyone">Members (non-friends go to Requests)</option>
                        )}
                        <option value="none">Nobody</option>
                      </select>
                    </div>
                    <div>
                      <label className="retro-label" htmlFor="priv-im-policy">
                        Instant Messenger Policy
                      </label>
                      <select
                        id="priv-im-policy"
                        className="retro-input"
                        value={privacy.instantMessagePolicy ?? "friends_only"}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            instantMessagePolicy: e.target
                              .value as PrivacySettingsDto["instantMessagePolicy"],
                          })
                        }
                      >
                        <option value="friends_only">Friends only</option>
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <option value="everyone">Members (non-friends go to Requests)</option>
                        )}
                        <option value="none">Nobody</option>
                      </select>
                    </div>
                    <div>
                      <label className="retro-label" htmlFor="priv-group-invite">
                        Group Chat Invitations
                      </label>
                      <select
                        id="priv-group-invite"
                        className="retro-input"
                        value={privacy.groupChatInvitePolicy ?? "friends_only"}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            groupChatInvitePolicy: e.target
                              .value as PrivacySettingsDto["groupChatInvitePolicy"],
                          })
                        }
                      >
                        <option value="friends_only">Friends only</option>
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <option value="everyone">Members allowed</option>
                        )}
                        <option value="none">Nobody</option>
                      </select>
                    </div>
                    <div>
                      <label className="retro-label" htmlFor="priv-comm-invite">
                        Community Invitations
                      </label>
                      <select
                        id="priv-comm-invite"
                        className="retro-input"
                        value={privacy.communityInvitePolicy ?? "friends_only"}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            communityInvitePolicy: e.target
                              .value as PrivacySettingsDto["communityInvitePolicy"],
                          })
                        }
                      >
                        <option value="friends_only">Friends only</option>
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <option value="everyone">Members allowed</option>
                        )}
                        <option value="none">Nobody</option>
                      </select>
                    </div>
                    <div>
                      <label className="retro-label" htmlFor="priv-msg-req">
                        Message Requests
                      </label>
                      <select
                        id="priv-msg-req"
                        className="retro-input"
                        value={privacy.messageRequestPolicy ?? "none"}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            messageRequestPolicy: e.target
                              .value as PrivacySettingsDto["messageRequestPolicy"],
                          })
                        }
                      >
                        <option value="none">Disabled</option>
                        {!privacy.agePolicyBounds.isMinorOrUnverified && (
                          <>
                            <option value="friends_of_friends">Friends of friends</option>
                            <option value="everyone">Everyone</option>
                          </>
                        )}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: "grid", gap: "6px", marginBottom: "10px" }}>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={Boolean(privacy.readReceiptsEnabled)}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, readReceiptsEnabled: e.target.checked })
                        }
                      />
                      <span>Send Instant Messenger Read Receipts (optional)</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={privacy.typingIndicatorsEnabled !== false}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, typingIndicatorsEnabled: e.target.checked })
                        }
                      />
                      <span>Show Typing Indicators in Instant Messenger</span>
                    </label>
                  </div>

                  <div
                    style={{
                      marginTop: "12px",
                      marginBottom: "12px",
                      paddingTop: "10px",
                      borderTop: "1px solid #d2dceb",
                    }}
                  >
                    <h3 style={{ margin: "0 0 8px", fontSize: "12px" }}>
                      Progression, Achievements &amp; Leaderboards
                    </h3>
                    <div className="retro-form-row">
                      <label className="retro-label" htmlFor="edit-progression-visibility">
                        Progression Panel Visibility
                      </label>
                      <select
                        id="edit-progression-visibility"
                        className="retro-input"
                        value={privacy.progressionVisibility ?? "public"}
                        onChange={(e) =>
                          setPrivacy({
                            ...privacy,
                            progressionVisibility: e.target
                              .value as PrivacySettingsDto["progressionVisibility"],
                          })
                        }
                      >
                        <option value="public">Public</option>
                        <option value="members_only">Signed-in members only</option>
                        <option value="friends_only">Friends only</option>
                        <option value="private">Private (only me)</option>
                      </select>
                    </div>
                    <label
                      style={{
                        display: "flex",
                        gap: "6px",
                        alignItems: "center",
                        marginBottom: "6px",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={privacy.showAchievementsOnProfile !== false}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, showAchievementsOnProfile: e.target.checked })
                        }
                      />
                      <span>Display my featured achievements on my public profile</span>
                    </label>
                    <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={Boolean(privacy.leaderboardOptIn)}
                        disabled={privacy.agePolicyBounds.isMinorOrUnverified}
                        onChange={(e) =>
                          setPrivacy({ ...privacy, leaderboardOptIn: e.target.checked })
                        }
                      />
                      <span>
                        Opt in to public Community Leaderboards
                        {privacy.agePolicyBounds.isMinorOrUnverified
                          ? " (adult age verification required)"
                          : ""}
                      </span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={savingPrivacy}
                  >
                    {savingPrivacy ? "Saving Privacy..." : "Save Privacy Settings"}
                  </button>
                </form>
              </div>
            </section>
          )}

          {/* Recent Profile Moderation Revisions */}
          {data.recentRevisions.length > 0 && (
            <section className="retro-panel" aria-label="Recent Profile Revisions">
              <div className="retro-panel-header">Recent Profile Revision History</div>
              <div className="retro-panel-body">
                <div className="retro-table-wrap">
                  <table className="retro-table">
                    <thead>
                      <tr>
                        <th>Rev #</th>
                        <th>Moderation Status</th>
                        <th>Submitted</th>
                        <th>Published</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentRevisions.map((r) => (
                        <tr key={r.id}>
                          <td>#{r.revisionNumber}</td>
                          <td>
                            <span className="retro-badge">{r.status}</span>
                          </td>
                          <td>{new Date(r.createdAt).toLocaleString()}</td>
                          <td>{r.publishedAt ? new Date(r.publishedAt).toLocaleString() : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </PublicShell>
  );
}
