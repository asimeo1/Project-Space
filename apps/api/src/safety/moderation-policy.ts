import type { AccountStatus } from "@retro-social/shared";

/**
 * Canonical Phase 1E moderation policy & enforcement architecture.
 * Preserves Original Master Specification & `docs/MODERATION_POLICY.md` / `docs/PUNISHMENT_MATRIX.md`:
 * - Ordinary profanity alone is `ordinary_profanity_exempt` (`non_actionable`) and MUST NOT trigger punishment.
 * - Critical categories determine review urgency and immediate protective handling — NEVER one identical punishment.
 * - Escalation thresholds and duration defaults remain configurable & `proposed_pending_owner_approval`.
 */

export type ViolationCategory =
  | "ordinary_profanity_exempt"
  | "targeted_abuse"
  | "bullying"
  | "harassment"
  | "spam_abuse"
  | "evasion"
  | "sexual_exploitation_grooming"
  | "prohibited_nsfw"
  | "hate_speech_discrimination"
  | "sexual_harassment"
  | "doxxing"
  | "extortion"
  | "threats"
  | "illegal_drug_distribution"
  | "criminal_recruitment"
  | "child_exploitation"
  | "underage_account"
  | "other_policy";

export type ModerationSeverityClass = "non_actionable" | "moderate" | "critical";
export type ModerationPriority = "low" | "normal" | "high" | "critical";

export type EnforcementType =
  | "warning"
  | "temporary_mute"
  | "extended_mute"
  | "emergency_restriction"
  | "temporary_suspension"
  | "indefinite_suspension"
  | "account_termination";

/** Future-phase social & realtime capability hooks documented for centralised EnforcementGuard integration. */
export type EnforcementCapability =
  | "standard_platform_access"
  | "messaging"
  | "posts_and_comments"
  | "blogs_and_forums"
  | "groups"
  | "profile_editing"
  | "realtime_connections"
  | "restricted_appeal_access";

export interface CapabilityRestrictionFlags {
  blockStandardLogin?: boolean;
  blockMessaging?: boolean;
  blockPostsAndComments?: boolean;
  blockBlogsAndForums?: boolean;
  blockGroups?: boolean;
  blockProfileEditing?: boolean;
  blockRealtime?: boolean;
  allowRestrictedAppeal?: boolean;
}

export interface ViolationPolicyDefinition {
  category: ViolationCategory;
  severityClass: ModerationSeverityClass;
  defaultPriority: ModerationPriority;
  punishmentAllowed: boolean;
  description: string;
}

export const VIOLATION_POLICY_CATALOGUE: readonly ViolationPolicyDefinition[] = [
  {
    category: "ordinary_profanity_exempt",
    severityClass: "non_actionable",
    defaultPriority: "low",
    punishmentAllowed: false,
    description:
      "Ordinary profanity without targeted abuse, harassment, or critical safety harm is permitted and must not trigger punishment.",
  },
  {
    category: "targeted_abuse",
    severityClass: "moderate",
    defaultPriority: "normal",
    punishmentAllowed: true,
    description: "Targeted abusive language or personal attacks directed at individuals.",
  },
  {
    category: "bullying",
    severityClass: "moderate",
    defaultPriority: "normal",
    punishmentAllowed: true,
    description: "Sustained bullying or intimidation behaviour.",
  },
  {
    category: "harassment",
    severityClass: "moderate",
    defaultPriority: "high",
    punishmentAllowed: true,
    description: "Repeated unwanted contact, dogpiling, or non-critical harassment.",
  },
  {
    category: "spam_abuse",
    severityClass: "moderate",
    defaultPriority: "normal",
    punishmentAllowed: true,
    description: "Coordinated spam, scam links, or platform manipulation.",
  },
  {
    category: "evasion",
    severityClass: "moderate",
    defaultPriority: "high",
    punishmentAllowed: true,
    description: "Confirmed repeated circumvention of active account restrictions.",
  },
  {
    category: "sexual_exploitation_grooming",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description:
      "Sexual exploitation or grooming behaviour (critical urgency & protective action).",
  },
  {
    category: "prohibited_nsfw",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Prohibited NSFW/sexually explicit content or discussions.",
  },
  {
    category: "hate_speech_discrimination",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Hate speech, slurs, or discriminatory abuse against protected groups.",
  },
  {
    category: "sexual_harassment",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Sexual harassment or non-consensual sexual targeting.",
  },
  {
    category: "doxxing",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Publishing or threatening to publish private personal identifying information.",
  },
  {
    category: "extortion",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Blackmail, sextortion, or coercive threats.",
  },
  {
    category: "threats",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Credible violent threats or severe harm threats.",
  },
  {
    category: "illegal_drug_distribution",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Sale, trafficking, or distribution of illegal drugs.",
  },
  {
    category: "criminal_recruitment",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description: "Recruitment for criminal or violent activity.",
  },
  {
    category: "child_exploitation",
    severityClass: "critical",
    defaultPriority: "critical",
    punishmentAllowed: true,
    description:
      "Child exploitation / CSAM — immediate protective quarantine & specialist reporting workflow.",
  },
  {
    category: "underage_account",
    severityClass: "moderate",
    defaultPriority: "high",
    punishmentAllowed: true,
    description:
      "Suspected account belonging to a user under 16 — human age/eligibility review only; never auto-ban from a member report alone.",
  },
  {
    category: "other_policy",
    severityClass: "moderate",
    defaultPriority: "normal",
    punishmentAllowed: true,
    description: "Other documented platform safety policy violation.",
  },
] as const;

export const VIOLATION_POLICY_MAP: ReadonlyMap<ViolationCategory, ViolationPolicyDefinition> =
  new Map(VIOLATION_POLICY_CATALOGUE.map((p) => [p.category, p]));

/**
 * Proposed configurable duration bounds — NOT final owner-approved punishment law
 * (Decision Register `PUNISH-DURATIONS` & `PUNISH-ESCALATION`).
 */
export const PROPOSED_ENFORCEMENT_POLICY = {
  status: "proposed_pending_owner_approval" as const,
  decisionRegisterKeys: ["PUNISH-DURATIONS", "PUNISH-ESCALATION"] as const,
  ordinaryProfanityExempt: true,
  criticalSeverityDrivesUrgencyNotIdenticalPunishment: true,
  durationMinutesBounds: {
    temporary_mute: { min: 15, max: 10_080, proposedDefault: 60 },
    extended_mute: { min: 1_440, max: 43_200, proposedDefault: 4_320 },
    emergency_restriction: { min: 15, max: 43_200, proposedDefault: 1_440 },
    temporary_suspension: { min: 60, max: 525_600, proposedDefault: 10_080 },
  },
  evidenceRetentionDays: {
    min: 1,
    max: 90,
    proposedDefault: 30,
    permanentByDefaultProhibited: true,
  },
  abuseSignalRetentionDays: {
    min: 1,
    max: 90,
    proposedDefault: 30,
  },
} as const;

export const ENFORCEMENT_PRECEDENCE: Record<EnforcementType, number> = {
  warning: 10,
  temporary_mute: 20,
  extended_mute: 30,
  emergency_restriction: 40,
  temporary_suspension: 50,
  indefinite_suspension: 60,
  account_termination: 70,
};

export interface ActiveEnforcementSummary {
  id: string;
  enforcementType: EnforcementType;
  violationCategory: string;
  severityClass: string;
  policyReason: string;
  decisionRef: string;
  appealEligible: boolean;
  startsAt: string;
  endsAt: string | null;
  capabilityRestrictions: CapabilityRestrictionFlags;
}

export interface EffectiveAccountRestrictions {
  derivedAccountStatus: AccountStatus;
  highestPrecedenceType: EnforcementType | null;
  activeEnforcements: ActiveEnforcementSummary[];
  canAccessStandardPlatform: boolean;
  canSendMessages: boolean;
  canPublishPostsAndComments: boolean;
  canPublishBlogsAndForums: boolean;
  canParticipateInGroups: boolean;
  canEditProfile: boolean;
  canConnectRealtime: boolean;
  canSubmitAppeal: boolean;
  blockedCapabilities: EnforcementCapability[];
}

export function defaultCapabilitiesForEnforcement(
  type: EnforcementType,
  overrides?: CapabilityRestrictionFlags,
): CapabilityRestrictionFlags {
  switch (type) {
    case "warning":
      return { allowRestrictedAppeal: true };
    case "temporary_mute":
    case "extended_mute":
      return {
        blockMessaging: true,
        blockPostsAndComments: true,
        blockBlogsAndForums: true,
        blockGroups: true,
        blockProfileEditing: true,
        blockRealtime: false,
        blockStandardLogin: false,
        allowRestrictedAppeal: true,
        ...overrides,
      };
    case "emergency_restriction":
      return {
        blockMessaging: true,
        blockPostsAndComments: true,
        blockBlogsAndForums: true,
        blockGroups: true,
        blockProfileEditing: true,
        blockRealtime: true,
        blockStandardLogin: false,
        allowRestrictedAppeal: true,
        ...overrides,
      };
    case "temporary_suspension":
    case "indefinite_suspension":
      return {
        blockStandardLogin: true,
        blockMessaging: true,
        blockPostsAndComments: true,
        blockBlogsAndForums: true,
        blockGroups: true,
        blockProfileEditing: true,
        blockRealtime: true,
        allowRestrictedAppeal: true,
        ...overrides,
      };
    case "account_termination":
      return {
        blockStandardLogin: true,
        blockMessaging: true,
        blockPostsAndComments: true,
        blockBlogsAndForums: true,
        blockGroups: true,
        blockProfileEditing: true,
        blockRealtime: true,
        allowRestrictedAppeal: true,
        ...overrides,
      };
  }
}

/**
 * Pure deterministic derivation of effective account status & capability restrictions
 * from ALL active non-expired, non-reversed enforcement records.
 *
 * Guarantees:
 * - Multiple concurrent enforcement records combine monotonically (most restrictive wins per capability).
 * - Reversing or expiring one punishment NEVER clears restrictions imposed by another active punishment.
 * - Preserves `pending_verification` and `deleted` base lifecycle states cleanly.
 */
export function deriveEffectiveRestrictionsFromActiveRows(
  baseAccountStatus: AccountStatus,
  activeRows: readonly ActiveEnforcementSummary[],
): EffectiveAccountRestrictions {
  let highestType: EnforcementType | null = null;
  let highestRank = 0;

  let blockStandardLogin = false;
  let blockMessaging = false;
  let blockPostsAndComments = false;
  let blockBlogsAndForums = false;
  let blockGroups = false;
  let blockProfileEditing = false;
  let blockRealtime = false;
  let hasAppealEligible = false;

  for (const row of activeRows) {
    const rank = ENFORCEMENT_PRECEDENCE[row.enforcementType] ?? 0;
    if (rank > highestRank) {
      highestRank = rank;
      highestType = row.enforcementType;
    }

    const caps = defaultCapabilitiesForEnforcement(row.enforcementType, row.capabilityRestrictions);
    if (caps.blockStandardLogin) blockStandardLogin = true;
    if (caps.blockMessaging) blockMessaging = true;
    if (caps.blockPostsAndComments) blockPostsAndComments = true;
    if (caps.blockBlogsAndForums) blockBlogsAndForums = true;
    if (caps.blockGroups) blockGroups = true;
    if (caps.blockProfileEditing) blockProfileEditing = true;
    if (caps.blockRealtime) blockRealtime = true;
    if (row.appealEligible && caps.allowRestrictedAppeal !== false) {
      hasAppealEligible = true;
    }
  }

  let derivedAccountStatus: AccountStatus;
  if (baseAccountStatus === "deleted") {
    derivedAccountStatus = "deleted";
  } else if (highestType === "account_termination") {
    derivedAccountStatus = "terminated";
  } else if (
    highestType === "indefinite_suspension" ||
    highestType === "temporary_suspension" ||
    blockStandardLogin
  ) {
    derivedAccountStatus = "suspended";
  } else if (
    highestType === "emergency_restriction" ||
    highestType === "extended_mute" ||
    highestType === "temporary_mute"
  ) {
    derivedAccountStatus =
      baseAccountStatus === "pending_verification" ? "pending_verification" : "restricted";
  } else {
    // Only warnings or zero active punishments -> return to active (preserving pending_verification).
    derivedAccountStatus =
      baseAccountStatus === "pending_verification" ? "pending_verification" : "active";
  }

  const canAccessStandardPlatform =
    derivedAccountStatus === "active" || derivedAccountStatus === "restricted";

  const blockedCapabilities: EnforcementCapability[] = [];
  if (!canAccessStandardPlatform) blockedCapabilities.push("standard_platform_access");
  if (!canAccessStandardPlatform || blockMessaging) blockedCapabilities.push("messaging");
  if (!canAccessStandardPlatform || blockPostsAndComments) {
    blockedCapabilities.push("posts_and_comments");
  }
  if (!canAccessStandardPlatform || blockBlogsAndForums) {
    blockedCapabilities.push("blogs_and_forums");
  }
  if (!canAccessStandardPlatform || blockGroups) blockedCapabilities.push("groups");
  if (!canAccessStandardPlatform || blockProfileEditing) {
    blockedCapabilities.push("profile_editing");
  }
  if (!canAccessStandardPlatform || blockRealtime) blockedCapabilities.push("realtime_connections");

  return {
    derivedAccountStatus,
    highestPrecedenceType: highestType,
    activeEnforcements: [...activeRows],
    canAccessStandardPlatform,
    canSendMessages: canAccessStandardPlatform && !blockMessaging,
    canPublishPostsAndComments: canAccessStandardPlatform && !blockPostsAndComments,
    canPublishBlogsAndForums: canAccessStandardPlatform && !blockBlogsAndForums,
    canParticipateInGroups: canAccessStandardPlatform && !blockGroups,
    canEditProfile: canAccessStandardPlatform && !blockProfileEditing,
    canConnectRealtime: canAccessStandardPlatform && !blockRealtime,
    canSubmitAppeal: baseAccountStatus !== "deleted" && hasAppealEligible,
    blockedCapabilities,
  };
}
