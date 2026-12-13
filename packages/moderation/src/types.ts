/**
 * Canonical Phase 2 Universal Moderation Domain Types & Contracts.
 *
 * Preserves Original Master Specification & `docs/MODERATION_POLICY.md`:
 * - Single universal moderation pipeline for all future UGC surfaces.
 * - Explicit fail-closed lifecycle states (only `approved` is publicly accessible).
 * - Ordinary profanity alone is non-actionable (`ordinary_profanity_exempt`).
 * - Critical categories trigger urgent protective handling, never one identical punishment.
 */

export const MODERATION_CONTENT_TYPES = [
  "username",
  "display_name",
  "profile_bio",
  "profile_interests",
  "profile_custom_section",
  "profile_layout_html_css",
  "community_layout_submission",
  "studio_asset_submission",
  "post",
  "comment",
  "private_message",
  "private_mail_subject",
  "group_message",
  "group_chat_name",
  "blog",
  "blog_comment",
  "bulletin",
  "bulletin_reply",
  "forum_topic",
  "forum_reply",
  "forum_signature",
  "forum_poll",
  "group_description",
  "community_profile",
  "community_rules",
  "community_announcement",
  "community_join_note",
  "image_upload",
  "caption",
  "hashtag",
  "other_ugc",
] as const;

export type ModerationContentType = (typeof MODERATION_CONTENT_TYPES)[number];

export const MODERATION_LIFECYCLE_STATES = [
  "received",
  "pending_automated_assessment",
  "approved",
  "rejected",
  "quarantined",
  "pending_human_review",
  "removed",
  "eligible_for_restoration",
] as const;

export type ModerationLifecycleState = (typeof MODERATION_LIFECYCLE_STATES)[number];

/**
 * Strict finite state machine for moderation item lifecycle transitions.
 * Guarantees unassessed or quarantined content cannot bypass directly into approved
 * without an assessment or authorised human review transition, and revisions re-enter assessment.
 */
export const ALLOWED_LIFECYCLE_TRANSITIONS: Readonly<
  Record<ModerationLifecycleState, readonly ModerationLifecycleState[]>
> = {
  received: ["pending_automated_assessment", "quarantined", "rejected"],
  pending_automated_assessment: [
    "approved",
    "rejected",
    "quarantined",
    "pending_human_review",
    "removed",
  ],
  approved: [
    "pending_automated_assessment", // content revision reassessment
    "quarantined",
    "pending_human_review",
    "removed",
  ],
  rejected: [
    "pending_automated_assessment", // content revision reassessment
    "pending_human_review",
    "eligible_for_restoration",
  ],
  quarantined: [
    "pending_human_review",
    "removed",
    "rejected",
    "eligible_for_restoration",
    "approved",
  ],
  pending_human_review: [
    "approved",
    "rejected",
    "quarantined",
    "removed",
    "eligible_for_restoration",
    "pending_automated_assessment", // explicit staff reassessment
  ],
  removed: ["eligible_for_restoration", "pending_human_review"],
  eligible_for_restoration: ["approved", "quarantined", "removed", "pending_human_review"],
};

export function canTransitionLifecycleState(
  from: ModerationLifecycleState,
  to: ModerationLifecycleState,
): boolean {
  if (from === to) return false;
  return ALLOWED_LIFECYCLE_TRANSITIONS[from].includes(to);
}

/**
 * Only items in `approved` state may ever be rendered to ordinary users,
 * subject additionally to content-visibility and account-restriction contracts.
 */
export function isPubliclyAccessibleModerationState(state: ModerationLifecycleState): boolean {
  return state === "approved";
}

export const MODERATION_VIOLATION_CATEGORIES = [
  "ordinary_profanity_exempt",
  "targeted_abuse",
  "bullying",
  "harassment",
  "spam_abuse",
  "evasion",
  "prohibited_link",
  "sexual_exploitation_grooming",
  "prohibited_nsfw",
  "hate_speech_discrimination",
  "sexual_harassment",
  "doxxing",
  "extortion",
  "threats",
  "illegal_drug_distribution",
  "criminal_recruitment",
  "child_exploitation",
  "underage_account",
  "other_policy",
] as const;

export type ModerationViolationCategory = (typeof MODERATION_VIOLATION_CATEGORIES)[number];

export const CRITICAL_SAFETY_CATEGORIES: ReadonlySet<ModerationViolationCategory> = new Set([
  "sexual_exploitation_grooming",
  "child_exploitation",
  "prohibited_nsfw",
  "hate_speech_discrimination",
  "sexual_harassment",
  "doxxing",
  "extortion",
  "threats",
  "illegal_drug_distribution",
  "criminal_recruitment",
]);

export type ModerationSeverityClass = "non_actionable" | "moderate" | "critical";
export type ModerationPriority = "low" | "normal" | "high" | "critical";

export type ModerationVerdict = "allow" | "review" | "block" | "quarantine";

export type ModerationResult = {
  verdict: ModerationVerdict;
  categories: ModerationViolationCategory[];
  confidence: number;
  notes?: string;
};

/**
 * Privacy-minimised minor-protection context passed into moderation assessment.
 * MUST NEVER include raw `dateOfBirth`, legal documents, or age-assurance evidence payloads.
 */
export interface MinorProtectionContext {
  authorAgeBand: "minor_16_17" | "adult" | "unknown";
  authorVerifiedAdult: boolean;
  recipientAgeBand?: "minor_16_17" | "adult" | "unknown";
  minorInvolved: boolean;
}

/**
 * Content visibility contract for future social, friends-only, private, and group media/UGC.
 * Moderation `approved` NEVER implies `public` visibility.
 */
export const MEDIA_VISIBILITY_SCOPES = [
  "public",
  "friends_only",
  "private",
  "group_member",
  "staff_quarantine",
] as const;

export type MediaVisibilityScope = (typeof MEDIA_VISIBILITY_SCOPES)[number];

export interface VisibilityAccessCheckInput {
  moderationState: ModerationLifecycleState;
  visibilityScope: MediaVisibilityScope;
  ownerUserId: string;
  viewerUserId: string | null;
  viewerIsFriend?: boolean;
  viewerIsGroupMember?: boolean;
  viewerHasStaffEvidenceGrant?: boolean;
  ownerAccountSuspendedOrTerminated?: boolean;
}

/**
 * Authoritative visibility & quarantine access gate for media and UGC integration contracts.
 */
export function canAccessModeratedResource(input: VisibilityAccessCheckInput): {
  allowed: boolean;
  reason: string;
} {
  if (input.moderationState !== "approved") {
    if (input.viewerHasStaffEvidenceGrant) {
      return { allowed: true, reason: "authorised_staff_evidence_grant" };
    }
    return { allowed: false, reason: "moderation_state_not_approved" };
  }

  if (input.ownerAccountSuspendedOrTerminated && !input.viewerHasStaffEvidenceGrant) {
    return { allowed: false, reason: "owner_account_restricted" };
  }

  switch (input.visibilityScope) {
    case "staff_quarantine":
      return input.viewerHasStaffEvidenceGrant
        ? { allowed: true, reason: "authorised_staff_evidence_grant" }
        : { allowed: false, reason: "quarantine_restricted" };
    case "private":
      if (input.viewerUserId && input.viewerUserId === input.ownerUserId) {
        return { allowed: true, reason: "owner_private_access" };
      }
      return input.viewerHasStaffEvidenceGrant
        ? { allowed: true, reason: "authorised_staff_evidence_grant" }
        : { allowed: false, reason: "private_owner_only" };
    case "friends_only":
      if (
        input.viewerUserId &&
        (input.viewerUserId === input.ownerUserId || input.viewerIsFriend)
      ) {
        return { allowed: true, reason: "friends_access" };
      }
      return input.viewerHasStaffEvidenceGrant
        ? { allowed: true, reason: "authorised_staff_evidence_grant" }
        : { allowed: false, reason: "friends_only" };
    case "group_member":
      if (
        input.viewerUserId &&
        (input.viewerUserId === input.ownerUserId || input.viewerIsGroupMember)
      ) {
        return { allowed: true, reason: "group_member_access" };
      }
      return input.viewerHasStaffEvidenceGrant
        ? { allowed: true, reason: "authorised_staff_evidence_grant" }
        : { allowed: false, reason: "group_members_only" };
    case "public":
      return { allowed: true, reason: "approved_public" };
  }
}
