"use client";

import { useEffect, useState } from "react";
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
  csrfToken: string | null;
  onRefresh: () => Promise<void>;
}

const REPORT_CATEGORIES = [
  { value: "harassment_or_abuse", label: "Harassment or abuse" },
  { value: "hate_speech", label: "Hate speech or discrimination" },
  { value: "impersonation", label: "Impersonation" },
  { value: "inappropriate_profile_content", label: "Inappropriate profile content" },
  { value: "minor_safety_concern", label: "Minor safety concern (Urgent)" },
  { value: "spam_or_scam", label: "Spam or scam" },
  { value: "threats_or_violence", label: "Threats or violence (Urgent)" },
  { value: "other", label: "Other safety concern" },
] as const;

/**
 * Protected Classic 8-Action Contact Panel (`REQ-PROF-002`, `REQ-PROF-003`).
 * - Always visible and protected from custom themes/layouts (Phase 4 invariant!).
 * - Implements live Add Friend, Add to Favorites, Share Profile, Block User, and Report User.
 * - Clearly labels Phase 8 future features (Send Message, Instant Message, Invite to Group)
 *   as disabled upcoming features rather than fake broken buttons.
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
  csrfToken,
  onRefresh,
}: ContactPanelProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] = useState<string>("harassment_or_abuse");
  const [reportDetails, setReportDetails] = useState("");

  useEffect(() => {
    if (!showReportModal) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setShowReportModal(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showReportModal]);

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
        text: `Blocked @${targetUsername}. All friend/favorite connections have been severed.`,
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

  return (
    <section
      className="retro-panel"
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
            disabled
            title="Direct Messaging launches in Phase 8"
          >
            <RetroIcon name="mail" size={15} />
            <span>Send Message (Ph. 8)</span>
          </button>

          <button
            type="button"
            className="retro-contact-action"
            disabled
            title="Instant Messenger launches in Phase 8"
          >
            <RetroIcon name="chat" size={15} />
            <span>Instant Message (Ph. 8)</span>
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
            disabled
            title="Community Groups launch in Phase 8"
          >
            <RetroIcon name="group" size={15} />
            <span>Invite to Group (Ph. 8)</span>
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
            Sign in to add friends, save favorites, block, or report profiles.
          </p>
        )}

        {confirmBlock && (
          <div
            className="retro-alert retro-alert-warning"
            style={{ marginTop: "8px", marginBottom: 0 }}
          >
            <strong>Block @{targetUsername}?</strong> Blocking immediately removes any friendship,
            cancels pending requests, removes Top Friends &amp; Favorites, and hides both profiles
            from each other.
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
