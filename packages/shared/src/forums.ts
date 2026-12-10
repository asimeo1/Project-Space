/**
 * Phase 7 Classic Forums — Canonical Limits & Inert Phase 9/10 Extension Contracts.
 *
 * - Zero fabricated XP, levels, ranks, or Pro Supporter badges in Phase 7.
 * - Progression/Pro sidebar slots stay explicitly `null` until Phases 9 & 10.
 * - `ForumXpEligibleEvent` is an inert structured contract with anti-farm metadata
 *   emitted to internal hooks/logs only (`awardedInPhase7: false`).
 */

export const FORUM_LIMITS = {
  topicTitleMinChars: 3,
  topicTitleMaxChars: 160,
  topicBodyMaxChars: 32_000,
  topicMaxImages: 4,
  replyBodyMaxChars: 16_000,
  replyMaxImages: 2,
  maxQuotesPerReply: 3,
  maxQuoteDepth: 2,
  maxQuoteExcerptChars: 1_000,
  maxMentionsPerReply: 5,
  signatureMaxChars: 300,
  signatureMaxLines: 4,
  signatureMaxEmoticons: 3,
  signatureMaxLinks: 2,
  signatureMaxImages: 1,
  signatureImageMaxWidth: 400,
  signatureImageMaxHeight: 80,
  signatureImageMaxBytes: 128 * 1024,
  pollMinOptions: 2,
  pollMaxOptions: 10,
  pollOptionMaxChars: 100,
  pollQuestionMinChars: 3,
  pollQuestionMaxChars: 200,
  repliesPerPage: 20,
  topicsPerPage: 25,
  searchQueryMinChars: 2,
  searchQueryMaxChars: 120,
  codeBlockMaxBytes: 8 * 1024,
} as const;

export const PROPOSED_FORUM_ACHIEVEMENT_KEYS = [
  "first_discussion",
  "first_reply",
  "conversation_starter",
  "active_member",
  "helpful_contributor",
  "community_regular",
  "forum_veteran",
  "discussion_leader",
] as const;

export type ProposedForumAchievementKey = (typeof PROPOSED_FORUM_ACHIEVEMENT_KEYS)[number];

/** Phase 9 progression author sidebar slot — strictly `null` until Phase 9 owner approval. */
export interface ForumAuthorProgressionSlot {
  level: number;
  rankLabel: string;
  achievements: string[];
}

/** Phase 10 Pro Supporter author sidebar slot — strictly `null` until Phase 10. */
export interface ForumAuthorProSupporterSlot {
  badgeLabel: string;
  tierKey: string;
}

export type ForumXpEligibleEventType =
  | "forum.xp_eligible.topic_approved"
  | "forum.xp_eligible.reply_approved"
  | "forum.xp_eligible.reaction_received"
  | "forum.xp_eligible.content_reversed";

export interface ForumXpEligibleEvent {
  eventType: ForumXpEligibleEventType;
  version: 1;
  actorUserId: string;
  targetType: "forum_topic" | "forum_reply";
  targetId: string;
  topicId: string;
  reversibleRefId: string;
  antiFarmSignals: {
    isSelfReply: boolean;
    isConsecutiveBump: boolean;
    charCount: number;
    contentSha256: string;
  };
  awardedInPhase7: false;
  occurredAt: string;
}
