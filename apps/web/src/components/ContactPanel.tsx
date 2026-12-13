"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { phase8Api, type CommunitySummary, type ConversationListItem } from "../lib/phase8-api";
import { publicApiRequest } from "../lib/public-api";
import { RetroIcon } from "./RetroIcon";

interface ContactPanelProps {
  targetUserId: string;
  targetUsername: string;
  targetDisplayName: string;
  isAuthenticated: boolean;
  isOwner: boolean;
  friendStatus: "none" | "outgoing_pending" | "incoming_pending" | "friends";
  pendingRequestId: string | null;
  isFavorite: boolean;
  canSendPrivateMail?: boolean;
  canStartInstantMessage?: boolean;
  canInviteToGroup?: boolean;
  canInviteToCommunity?: boolean;
  restrictionReasonCode?: string | null;
  csrfToken: string | null;
  onRefresh: () => Promise<void>;
}

const REPORT_CATEGORIES = [
  { value: "harassment_or_abuse", label: "Harassment or abuse" },
  { value: "hate_speech", label: "Hate speech or discrimination" },
  { value: "impersonation", label: "Impersonation" },
  { value: "inappropriate_profile_content", label: "Inappropriate profile content" },
  { value: "minor_safety_concern", label: "Minor safety concern (Urgent)" },
  { value: "underage_account", label: "User is under 16" },
  { value: "spam_or_scam", label: "Spam or scam" },
  { value: "threats_or_violence", label: "Threats or violence (Urgent)" },
  { value: "other", label: "Other safety concern" },
] as const;

function explainRestriction(code: string | null | undefined, fallback: string): string {
  switch (code) {
    case "MINOR_SAFETY_BOUNDARY":
      return "Restricted by age-assurance minor safety policy.";
    case "USER_BLOCKED":
      return "Messaging is unavailable because of a block relationship.";
    case "RECIPIENT_PRIVACY_NOBODY":
      return "This member does not accept incoming messages or invitations.";
    case "RECIPIENT_FRIENDS_ONLY":
      return "This member accepts messages from friends only.";
    case "SENDER_CAPABILITY_RESTRICTED":
      return "Your account is currently restricted from this action.";
    default:
      return fallback;
  }
}

/**
 * Protected Classic 8-Action Contact Panel (`REQ-PROF-002`, `REQ-PROF-003`, `REQ-MSG-001`, `REQ-COM-001`).
 * - Always visible and protected from custom themes/layouts.
 * - All 8 classic actions are live in Phase 8, governed by live server-computed policy eligibility.
 */
export function ContactPanel({
  targetUserId,
  targetUsername,
  targetDisplayName,
  isAuthenticated,
  isOwner,
  friendStatus,
  pendingRequestId,
  isFavorite,
  canSendPrivateMail,
  canStartInstantMessage,
  canInviteToGroup,
  canInviteToCommunity,
  restrictionReasonCode,
  csrfToken,
  onRefresh,
}: ContactPanelProps) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] = useState<string>("harassment_or_abuse");
  const [reportDetails, setReportDetails] = useState("");

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteTargetKind, setInviteTargetKind] = useState<"group_chat" | "community">("community");
  const [myGroups, setMyGroups] = useState<ConversationListItem[]>([]);
  const [myCommunities, setMyCommunities] = useState<Array<CommunitySummary & { myRole: string }>>(
    [],
  );
  const [selectedInviteTarget, setSelectedInviteTarget] = useState("");

  useEffect(() => {
    if (!showReportModal && !showInviteModal) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowReportModal(false);
        setShowInviteModal(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showReportModal, showInviteModal]);

  async function handleFriendAction() {
    if (!isAuthenticated || isOwner) return;
    setBusyAction("friend");
    setFeedback(null);

    if (friendStatus === "none") {
      const res = await publicApiRequest("/friends/requests", {
        method: "POST",
        body: { targetUserId },
        csrfToken,
      });
      if (res.ok) {
        setFeedback({ kind: "info", text: "Friend request sent." });
        await onRefresh();
      } else {
        setFeedback({ kind: "error", text: res.error.message });
      }
    } else if (friendStatus === "outgoing_pending" && pendingRequestId) {
      const res = await publicApiRequest(
        `/friends/requests/${encodeURIComponent(pendingRequestId)}/cancel`,
        { method: "POST", csrfToken },
      );
      if (res.ok) {
        setFeedback({ kind: "info", text: "Friend request cancelled." });
        await onRefresh();
      } else {
        setFeedback({ kind: "error", text: res.error.message });
      }
    } else if (friendStatus === "incoming_pending" && pendingRequestId) {
      const res = await publicApiRequest(
        `/friends/requests/${encodeURIComponent(pendingRequestId)}/accept`,
        { method: "POST", csrfToken },
      );
      if (res.ok) {
        setFeedback({ kind: "info", text: `You are now friends with ${targetDisplayName}.` });
        await onRefresh();
      } else {
        setFeedback({ kind: "error", text: res.error.message });
      }
    } else if (friendStatus === "friends") {
      const res = await publicApiRequest(`/friends/${encodeURIComponent(targetUserId)}`, {
        method: "DELETE",
        csrfToken,
      });
      if (res.ok) {
        setFeedback({ kind: "info", text: `Removed ${targetDisplayName} from your friends.` });
        await onRefresh();
      } else {
        setFeedback({ kind: "error", text: res.error.message });
      }
    }
    setBusyAction(null);
  }

  async function handleFavoriteToggle() {
    if (!isAuthenticated || isOwner) return;
    setBusyAction("favorite");
    setFeedback(null);
    const res = await publicApiRequest(`/favorites/${encodeURIComponent(targetUserId)}`, {
      method: isFavorite ? "DELETE" : "POST",
      csrfToken,
    });
    if (res.ok) {
      setFeedback({
        kind: "info",
        text: isFavorite ? "Removed from Favorites." : "Saved to your Favorites.",
      });
      await onRefresh();
    } else {
      setFeedback({ kind: "error", text: res.error.message });
    }
    setBusyAction(null);
  }

  async function handleStartInstantMessage() {
    if (!isAuthenticated || isOwner || !csrfToken) return;
    setBusyAction("im");
    setFeedback(null);
    const res = await phase8Api.openDirectConversation({ targetUserId }, csrfToken);
    setBusyAction(null);
    if (res.ok) {
      router.push(`/messages/im/${encodeURIComponent(res.data.conversationId)}`);
    } else {
      setFeedback({ kind: "error", text: res.error.message });
    }
  }

  async function handleOpenInviteModal() {
    if (!isAuthenticated || isOwner) return;
    setBusyAction("invite-load");
    const [groupsRes, commsRes] = await Promise.all([
      phase8Api.listConversations("inbox", 50),
      phase8Api.listMyCommunities(),
    ]);
    const eligibleGroups = groupsRes.ok
      ? groupsRes.data.items.filter(
          (c) => c.kind === "group_chat" && (c.myRole === "owner" || c.myRole === "admin"),
        )
      : [];
    const eligibleComms = commsRes.ok
      ? commsRes.data.items.filter(
          (c) => c.myRole === "owner" || c.myRole === "admin" || c.myRole === "moderator",
        )
      : [];
    setMyGroups(eligibleGroups);
    setMyCommunities(eligibleComms);
    if (eligibleComms.length > 0 && canInviteToCommunity !== false) {
      setInviteTargetKind("community");
      setSelectedInviteTarget(eligibleComms[0]!.slug);
    } else if (eligibleGroups.length > 0 && canInviteToGroup !== false) {
      setInviteTargetKind("group_chat");
      setSelectedInviteTarget(eligibleGroups[0]!.conversationId);
    } else {
      setSelectedInviteTarget("");
    }
    setBusyAction(null);
    setShowInviteModal(true);
  }

  async function handleSubmitInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!csrfToken || !selectedInviteTarget) return;
    setBusyAction("invite-send");
    setFeedback(null);
    const res =
      inviteTargetKind === "community"
        ? await phase8Api.inviteToCommunity(
            selectedInviteTarget,
            { inviteeUserId: targetUserId },
            csrfToken,
          )
        : await phase8Api.inviteToGroup(
            selectedInviteTarget,
            { inviteeUserId: targetUserId },
            csrfToken,
          );
    setBusyAction(null);
    if (res.ok) {
      setShowInviteModal(false);
      setFeedback({ kind: "info", text: `Invitation sent to @${targetUsername}.` });
    } else {
      setFeedback({ kind: "error", text: res.error.message });
    }
  }

  async function handleShareProfile() {
    const profileUrl = `${window.location.origin}/u/${encodeURIComponent(targetUsername)}`;
    try {
      await navigator.clipboard.writeText(profileUrl);
      setFeedback({ kind: "info", text: `Profile link copied: ${profileUrl}` });
    } catch {
      setFeedback({ kind: "info", text: `Profile URL: ${profileUrl}` });
    }
  }

  async function handleConfirmBlock() {
    if (!isAuthenticated || isOwner) return;
    setBusyAction("block");
    setFeedback(null);
    const res = await publicApiRequest(`/blocks/${encodeURIComponent(targetUserId)}`, {
      method: "POST",
      body: {},
      csrfToken,
    });
    setBusyAction(null);
    setConfirmBlock(false);
    if (res.ok) {
      setFeedback({
        kind: "info",
        text: `Blocked @${targetUsername}. All friend/favorite connections and messaging links have been severed.`,
      });
      await onRefresh();
    } else {
      setFeedback({ kind: "error", text: res.error.message });
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("report");
    setFeedback(null);
    const res = await publicApiRequest<{ caseRef: string; message: string }>("/reports", {
      method: "POST",
      body: {
        targetType: "profile",
        targetUserId,
        category: reportCategory,
        details: reportDetails.trim(),
      },
      csrfToken,
    });
    setBusyAction(null);
    if (res.ok) {
      setShowReportModal(false);
      setReportDetails("");
      setFeedback({
        kind: "info",
        text: `${res.data.message} (Reference: ${res.data.caseRef})`,
      });
    } else {
      setFeedback({ kind: "error", text: res.error.message });
    }
  }

  const friendLabel =
    friendStatus === "friends"
      ? "Remove Friend"
      : friendStatus === "outgoing_pending"
        ? "Cancel Request"
        : friendStatus === "incoming_pending"
          ? "Accept Friend"
          : "Add to Friends";

  const mailAllowed = Boolean(isAuthenticated && !isOwner && canSendPrivateMail);
  const imAllowed = Boolean(isAuthenticated && !isOwner && canStartInstantMessage);
  const inviteAllowed = Boolean(
    isAuthenticated && !isOwner && (canInviteToGroup || canInviteToCommunity),
  );

  return (
    <section
      className="retro-panel"
      data-protected-host-panel="true"
      aria-label={`Contacting ${targetDisplayName}`}
      data-protected-panel="contact"
    >
      <div className="retro-panel-header">Contacting {targetDisplayName}</div>
      <div className="retro-panel-body">
        {feedback && (
          <div
            className={`retro-alert ${
              feedback.kind === "error" ? "retro-alert-error" : "retro-alert-info"
            }`}
            role="status"
            aria-live="polite"
            style={{ marginBottom: "8px", padding: "6px 8px" }}
          >
            {feedback.text}
          </div>
        )}

        <div className="retro-contact-grid">
          <button
            type="button"
            className="retro-contact-action"
            disabled={!isAuthenticated || isOwner || busyAction === "friend"}
            onClick={() => void handleFriendAction()}
            title={!isAuthenticated ? "Sign in to manage friends" : undefined}
          >
            <RetroIcon name={friendStatus === "friends" ? "friend-ok" : "friend-add"} size={15} />
            <span>{busyAction === "friend" ? "Working..." : friendLabel}</span>
          </button>

          <button
            type="button"
            className="retro-contact-action"
            disabled={!isAuthenticated || isOwner || busyAction === "favorite"}
            onClick={() => void handleFavoriteToggle()}
            title={!isAuthenticated ? "Sign in to save Favorites" : undefined}
          >
            <RetroIcon name="star" size={15} />
            <span>{isFavorite ? "Remove Favorite" : "Add to Favorites"}</span>
          </button>

          <button
            type="button"
            className="retro-contact-action"
            disabled={!mailAllowed}
            onClick={() =>
              router.push(`/messages/compose?to=${encodeURIComponent(targetUsername)}`)
            }
            title={
              !isAuthenticated
                ? "Sign in to send Private Mail"
                : !mailAllowed
                  ? explainRestriction(
                      restrictionReasonCode,
                      "Private Mail is unavailable for this member.",
                    )
                  : `Send classic Private Mail to @${targetUsername}`
            }
          >
            <RetroIcon name="mail" size={15} />
            <span>Send Message</span>
          </button>

          <button
            type="button"
            className="retro-contact-action"
            disabled={!imAllowed || busyAction === "im"}
            onClick={() => void handleStartInstantMessage()}
            title={
              !isAuthenticated
                ? "Sign in to start an Instant Message"
                : !imAllowed
                  ? explainRestriction(
                      restrictionReasonCode,
                      "Instant Messaging is unavailable for this member.",
                    )
                  : `Open Instant Messenger chat with @${targetUsername}`
            }
          >
            <RetroIcon name="chat" size={15} />
            <span>{busyAction === "im" ? "Opening..." : "Instant Message"}</span>
          </button>

          <button
            type="button"
            className="retro-contact-action"
            onClick={() => void handleShareProfile()}
          >
            <RetroIcon name="share" size={15} />
            <span>Share Profile</span>
          </button>

          <button
            type="button"
            className="retro-contact-action"
            disabled={!inviteAllowed || busyAction === "invite-load"}
            onClick={() => void handleOpenInviteModal()}
            title={
              !isAuthenticated
                ? "Sign in to invite to a Group Chat or Community"
                : !inviteAllowed
                  ? explainRestriction(
                      restrictionReasonCode,
                      "Group and community invitations are unavailable for this member.",
                    )
                  : `Invite @${targetUsername} to a Group Chat or Community`
            }
          >
            <RetroIcon name="group" size={15} />
            <span>{busyAction === "invite-load" ? "Loading..." : "Invite to Group"}</span>
          </button>

          <button
            type="button"
            className="retro-contact-action retro-contact-action-danger"
            disabled={!isAuthenticated || isOwner || busyAction === "block"}
            onClick={() => setConfirmBlock(true)}
            title={!isAuthenticated ? "Sign in to block a member" : undefined}
          >
            <RetroIcon name="block" size={15} />
            <span>Block User</span>
          </button>

          <button
            type="button"
            className="retro-contact-action retro-contact-action-danger"
            disabled={!isAuthenticated || isOwner}
            onClick={() => setShowReportModal(true)}
            title={!isAuthenticated ? "Sign in to submit a safety report" : undefined}
          >
            <RetroIcon name="flag" size={15} />
            <span>Report User</span>
          </button>
        </div>

        {!isAuthenticated && (
          <p className="retro-help" style={{ marginTop: "8px" }}>
            Sign in to add friends, send messages, invite to communities, block, or report profiles.
          </p>
        )}

        {confirmBlock && (
          <div
            className="retro-alert retro-alert-warning"
            style={{ marginTop: "8px", marginBottom: 0 }}
          >
            <strong>Block @{targetUsername}?</strong> Blocking immediately removes any friendship,
            cancels pending requests &amp; invitations, disconnects real-time messaging, removes Top
            Friends &amp; Favorites, and hides both profiles from each other.
            <div className="retro-actions" style={{ marginTop: "6px" }}>
              <button
                type="button"
                className="retro-btn retro-btn-danger"
                onClick={() => void handleConfirmBlock()}
                disabled={busyAction === "block"}
              >
                {busyAction === "block" ? "Blocking..." : "Confirm Block"}
              </button>
              <button type="button" className="retro-btn" onClick={() => setConfirmBlock(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {showInviteModal && (
          <div
            className="admin-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-modal-title"
          >
            <div className="admin-modal">
              <h2 id="invite-modal-title" style={{ margin: "0 0 8px", fontSize: "14px" }}>
                <RetroIcon name="group" size={15} /> Invite @{targetUsername}
              </h2>
              <form onSubmit={(e) => void handleSubmitInvite(e)}>
                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="invite-kind">
                    Destination Type
                  </label>
                  <select
                    id="invite-kind"
                    className="retro-input"
                    value={inviteTargetKind}
                    onChange={(e) => {
                      const nextKind = e.target.value as "group_chat" | "community";
                      setInviteTargetKind(nextKind);
                      if (nextKind === "community") {
                        setSelectedInviteTarget(myCommunities[0]?.slug ?? "");
                      } else {
                        setSelectedInviteTarget(myGroups[0]?.conversationId ?? "");
                      }
                    }}
                  >
                    {canInviteToCommunity && <option value="community">Community</option>}
                    {canInviteToGroup && <option value="group_chat">Group Chat</option>}
                  </select>
                </div>
                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="invite-target">
                    {inviteTargetKind === "community" ? "Select Community" : "Select Group Chat"}
                  </label>
                  {inviteTargetKind === "community" ? (
                    myCommunities.length === 0 ? (
                      <p className="retro-help">
                        You do not currently moderate or own any communities.
                      </p>
                    ) : (
                      <select
                        id="invite-target"
                        className="retro-input"
                        value={selectedInviteTarget}
                        onChange={(e) => setSelectedInviteTarget(e.target.value)}
                      >
                        {myCommunities.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {c.name} ({c.myRole})
                          </option>
                        ))}
                      </select>
                    )
                  ) : myGroups.length === 0 ? (
                    <p className="retro-help">
                      You do not currently own or administer any group chats.
                    </p>
                  ) : (
                    <select
                      id="invite-target"
                      className="retro-input"
                      value={selectedInviteTarget}
                      onChange={(e) => setSelectedInviteTarget(e.target.value)}
                    >
                      {myGroups.map((g) => (
                        <option key={g.conversationId} value={g.conversationId}>
                          {g.title || "Untitled Group Chat"} ({g.myRole})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="retro-actions">
                  <button
                    type="submit"
                    className="retro-btn retro-btn-primary"
                    disabled={!selectedInviteTarget || busyAction === "invite-send"}
                  >
                    {busyAction === "invite-send" ? "Sending..." : "Send Invitation"}
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => setShowInviteModal(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showReportModal && (
          <div
            className="admin-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-modal-title"
          >
            <div className="admin-modal">
              <h2 id="report-modal-title" style={{ margin: "0 0 8px", fontSize: "14px" }}>
                <RetroIcon name="flag" size={15} /> Report @{targetUsername}
              </h2>
              <p className="retro-help" style={{ marginBottom: "10px" }}>
                Reports go directly to Trust &amp; Safety. Your identity is never shown to the
                reported member.
              </p>
              <form onSubmit={(e) => void handleSubmitReport(e)}>
                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="report-category">
                    Safety Category
                  </label>
                  <select
                    id="report-category"
                    className="retro-input"
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value)}
                  >
                    {REPORT_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="report-details">
                    Details (10–2000 characters)
                  </label>
                  <textarea
                    id="report-details"
                    className="retro-textarea"
                    rows={4}
                    minLength={10}
                    maxLength={2000}
                    required
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Describe the safety concern clearly..."
                  />
                </div>
                <div className="retro-actions">
                  <button
                    type="submit"
                    className="retro-btn retro-btn-danger"
                    disabled={busyAction === "report" || reportDetails.trim().length < 10}
                  >
                    {busyAction === "report" ? "Submitting..." : "Submit Safety Report"}
                  </button>
                  <button
                    type="button"
                    className="retro-btn"
                    onClick={() => setShowReportModal(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
