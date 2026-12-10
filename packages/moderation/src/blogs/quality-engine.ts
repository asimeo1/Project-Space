import {
  BlogQualityProviderUnavailableError,
  blogQualityProviderOutputSchema,
  type BlogQualityAssessmentProvider,
  type BlogQualityProviderOutput,
} from "./quality-provider.js";
import { simhashHammingDistance } from "./blog-html-sanitizer.js";

export type BlogQualityState =
  | "pending"
  | "approved_discoverable"
  | "approved_limited_promotion"
  | "pending_quality_review"
  | "rejected_spam"
  | "quarantined_safety"
  | "removed"
  | "quality_unavailable_pending";

export interface BlogQualityConfigSnapshot {
  version: number;
  weightSubstance: number;
  weightCoherence: number;
  weightOriginality: number;
  weightCategoryRelevance: number;
  weightTitleConsistency: number;
  weightReaderValue: number;
  weightSpamFree: number;
  discoverableMinScore: number;
  limitedMinScore: number;
  reviewConfidenceMin: number;
  burstLimitPerHour: number;
}

export const DEFAULT_BLOG_QUALITY_CONFIG: BlogQualityConfigSnapshot = {
  version: 1,
  weightSubstance: 25,
  weightCoherence: 15,
  weightOriginality: 15,
  weightCategoryRelevance: 10,
  weightTitleConsistency: 10,
  weightReaderValue: 15,
  weightSpamFree: 10,
  discoverableMinScore: 60,
  limitedMinScore: 35,
  reviewConfidenceMin: 0.55,
  burstLimitPerHour: 8,
};

export interface BlogQualityAssessmentInput {
  title: string;
  plainText: string;
  categorySlug: string;
  categoryName: string;
  qualityProfileKey:
    | "creative_short_form"
    | "personal_journal"
    | "technical_guide"
    | "discussion"
    | "lifestyle"
    | "announcement";
  hashtags: readonly string[];
  extractedLinkCount: number;
  wordCount: number;
  contentSha256: string;
  simhash64: string;
  /** Recent content SHA-256 digests from the same author or platform corpus for exact duplicate detection. */
  existingSha256Set?: ReadonlySet<string>;
  /** Recent 64-bit decimal simhashes from recent posts for near-duplicate detection (Hamming <= 3). */
  existingSimhashes?: readonly string[];
  /** Number of blogs submitted by this author in the past hour. */
  recentAuthorSubmissionsLastHour?: number;
  config?: BlogQualityConfigSnapshot;
}

export interface DeterministicQualityAnalysis {
  flags: string[];
  hardRejectReason: string | null;
  characterEntropy: number;
  uniqueWordRatio: number;
  maxWordRepeatRatio: number;
}

export interface BlogQualityAssessmentResult {
  qualityState: BlogQualityState;
  qualityScore: number | null;
  confidence: number | null;
  configVersion: number;
  providerName: string;
  modelVersion: string;
  deterministicFlags: string[];
  aiFlags: string[];
  dimensionScores: BlogQualityProviderOutput["dimensions"] | null;
  explanation: string;
  providerUnavailable: boolean;
}

const ENGAGEMENT_BAIT_PATTERNS: readonly RegExp[] = [
  /\b(?:kudos\s+for\s+kudos|like\s+for\s+like|follow\s+for\s+follow|sub\s*4\s*sub|f4f|l4l)\b/i,
  /\b(?:give\s+me\s+kudos\s+and\s+i'?ll|spam\s+kudos|boost\s+this\s+now\s+for\s+prizes)\b/i,
];

const KEYBOARD_MASH_RE =
  /(?:asdf|qwer|zxcv|hjkl|yuio|dfgh|jkl;|cvbn|sdfg|wert){2,}|([a-z0-9])\1{7,}/i;

function computeShannonEntropy(text: string): number {
  const sample = text.replace(/\s+/g, "");
  if (sample.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of sample) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / sample.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Stage 1: Deterministic pre-filter & structural analyzer.
 * Strictly preserves fairness for short creative writing (poetry, haiku, art showcase,
 * personal journals, humor/satire, slang, and non-native English).
 */
export function runDeterministicBlogQualityChecks(
  input: BlogQualityAssessmentInput,
): DeterministicQualityAnalysis {
  const flags: string[] = [];
  let hardRejectReason: string | null = null;
  const cfg = input.config ?? DEFAULT_BLOG_QUALITY_CONFIG;

  const text = input.plainText.trim();
  const alphaNumChars = (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

  // 1. Empty or punctuation-only check
  if (alphaNumChars < 8 || input.wordCount === 0) {
    flags.push("empty_or_punctuation_only");
    hardRejectReason = "empty_or_punctuation_only";
  }

  // 2. Character entropy & keyboard-mash gibberish detection
  const characterEntropy = computeShannonEntropy(text);
  const words = (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(Boolean);
  const uniqueWords = new Set(words);
  const uniqueWordRatio = words.length > 0 ? uniqueWords.size / words.length : 0;

  let maxWordCount = 0;
  const freq = new Map<string, number>();
  for (const w of words) {
    const next = (freq.get(w) ?? 0) + 1;
    freq.set(w, next);
    if (next > maxWordCount) maxWordCount = next;
  }
  const maxWordRepeatRatio = words.length > 0 ? maxWordCount / words.length : 0;

  // Check keyboard mash / low-vowel consonant soup on Latin-script words
  const latinWords = words.filter((w) => /^[a-z]{5,}$/.test(w));
  const vowellessLongWords = latinWords.filter((w) => !/[aeiouy]/.test(w)).length;
  const vowellessRatio = latinWords.length > 0 ? vowellessLongWords / latinWords.length : 0;

  if (
    KEYBOARD_MASH_RE.test(text) ||
    (alphaNumChars >= 20 && characterEntropy < 1.55) ||
    (latinWords.length >= 4 && vowellessRatio >= 0.6)
  ) {
    flags.push("gibberish_or_keyboard_mash");
    hardRejectReason = hardRejectReason ?? "gibberish_or_keyboard_mash";
  }

  // 3. Excessive repetition & keyword stuffing (tolerant of poetic refrains in short creative pieces)
  const isShortFormFriendly =
    input.qualityProfileKey === "creative_short_form" ||
    input.qualityProfileKey === "personal_journal";

  if (words.length >= 12 && uniqueWordRatio < (isShortFormFriendly ? 0.16 : 0.22)) {
    flags.push("excessive_repetition");
  }
  if (words.length >= 10 && maxWordRepeatRatio > 0.35 && maxWordCount >= 6) {
    flags.push("keyword_stuffing");
  }

  // 4. Exact & near-duplicate detection
  if (input.existingSha256Set?.has(input.contentSha256)) {
    flags.push("exact_duplicate");
    hardRejectReason = hardRejectReason ?? "exact_duplicate";
  } else if (input.existingSimhashes && input.existingSimhashes.length > 0 && words.length >= 15) {
    const hasNearDup = input.existingSimhashes.some(
      (existing) => simhashHammingDistance(existing, input.simhash64) <= 10,
    );
    if (hasNearDup) {
      flags.push("near_duplicate");
    }
  }

  // 5. Link spam & hashtag spam ratios
  if (input.extractedLinkCount >= 5 && input.wordCount < input.extractedLinkCount * 15) {
    flags.push("link_spam");
  }
  if (input.hashtags.length >= 6 && input.wordCount < 25) {
    flags.push("hashtag_spam");
  }

  // 6. Engagement bait
  const combined = `${input.title}\n${text}`;
  if (ENGAGEMENT_BAIT_PATTERNS.some((re) => re.test(combined))) {
    flags.push("engagement_bait");
  }

  // 7. Extreme title-to-body mismatch (for non-creative/non-journal posts with long bodies)
  if (!isShortFormFriendly && words.length >= 40) {
    const titleWords = input.title.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
    if (titleWords.length >= 3) {
      const overlap = titleWords.filter((tw) => uniqueWords.has(tw)).length;
      if (
        overlap === 0 &&
        input.title.length >= 25 &&
        /\b(?:shocking|click|free|secret|win)\b/i.test(input.title)
      ) {
        flags.push("title_body_mismatch");
      }
    }
  }

  // 8. Burst automation detection
  if (
    typeof input.recentAuthorSubmissionsLastHour === "number" &&
    input.recentAuthorSubmissionsLastHour >= cfg.burstLimitPerHour
  ) {
    flags.push("burst_automation");
  }

  return {
    flags,
    hardRejectReason,
    characterEntropy: Number(characterEntropy.toFixed(3)),
    uniqueWordRatio: Number(uniqueWordRatio.toFixed(3)),
    maxWordRepeatRatio: Number(maxWordRepeatRatio.toFixed(3)),
  };
}

export function computeWeightedBlogQualityScore(
  dimensions: BlogQualityProviderOutput["dimensions"],
  config: BlogQualityConfigSnapshot,
): number {
  const totalWeight =
    config.weightSubstance +
    config.weightCoherence +
    config.weightOriginality +
    config.weightCategoryRelevance +
    config.weightTitleConsistency +
    config.weightReaderValue +
    config.weightSpamFree;

  if (totalWeight <= 0) return 0;

  const weighted =
    dimensions.substance * config.weightSubstance +
    dimensions.coherence * config.weightCoherence +
    dimensions.originality * config.weightOriginality +
    dimensions.categoryRelevance * config.weightCategoryRelevance +
    dimensions.titleConsistency * config.weightTitleConsistency +
    dimensions.readerValue * config.weightReaderValue +
    dimensions.spamFree * config.weightSpamFree;

  return Math.round(weighted / totalWeight);
}

/**
 * Full 2-stage Blog Quality Engine evaluation (`docs/BLOGS_SPECIFICATION.md` §13).
 *
 * Outage / Failure contract:
 * - If the Stage 2 AI provider is unconfigured, times out, errors, or returns malformed schema,
 *   the engine NEVER silently promotes the blog to Top/Rising/For You and NEVER destroys user content.
 *   Instead it returns `quality_unavailable_pending` so safety-approved entries still appear on
 *   Recent/Profile/Subscriptions while awaiting automated quality re-evaluation.
 */
export async function assessBlogQuality(
  input: BlogQualityAssessmentInput,
  provider: BlogQualityAssessmentProvider,
): Promise<BlogQualityAssessmentResult> {
  const config = input.config ?? DEFAULT_BLOG_QUALITY_CONFIG;
  const deterministic = runDeterministicBlogQualityChecks(input);

  // Stage 1 deterministic hard reject for unambiguous empty / keyboard-mash / exact duplicate spam
  if (deterministic.hardRejectReason) {
    return {
      qualityState: "rejected_spam",
      qualityScore: deterministic.hardRejectReason === "exact_duplicate" ? 15 : 8,
      confidence: 0.96,
      configVersion: config.version,
      providerName: "deterministic_stage1",
      modelVersion: "v1",
      deterministicFlags: deterministic.flags,
      aiFlags: [],
      dimensionScores: null,
      explanation: `Rejected by deterministic quality checks (${deterministic.hardRejectReason}).`,
      providerUnavailable: false,
    };
  }

  // Stage 2 AI-assisted scoring with strict Zod validation & fail-safe outage fallback
  try {
    const rawResult = await provider.assess({
      title: input.title,
      plainText: input.plainText,
      categorySlug: input.categorySlug,
      categoryName: input.categoryName,
      qualityProfileKey: input.qualityProfileKey,
      hashtags: input.hashtags,
      extractedLinkCount: input.extractedLinkCount,
      wordCount: input.wordCount,
      deterministicFlags: deterministic.flags,
    });

    const parsed = blogQualityProviderOutputSchema.parse(rawResult);
    const weightedScore = computeWeightedBlogQualityScore(parsed.dimensions, config);

    const hasDiscoverabilityBlockingFlag =
      deterministic.flags.includes("link_spam") ||
      deterministic.flags.includes("engagement_bait") ||
      deterministic.flags.includes("keyword_stuffing") ||
      deterministic.flags.includes("near_duplicate") ||
      parsed.flags.includes("spam_or_engagement_bait");

    let qualityState: BlogQualityState;
    if (parsed.promptInjectionDetected || parsed.confidence < config.reviewConfidenceMin) {
      qualityState = "pending_quality_review";
    } else if (weightedScore >= config.discoverableMinScore && !hasDiscoverabilityBlockingFlag) {
      qualityState = "approved_discoverable";
    } else if (weightedScore >= config.limitedMinScore) {
      qualityState = "approved_limited_promotion";
    } else {
      qualityState = "rejected_spam";
    }

    return {
      qualityState,
      qualityScore: weightedScore,
      confidence: parsed.confidence,
      configVersion: config.version,
      providerName: parsed.providerName,
      modelVersion: parsed.modelVersion,
      deterministicFlags: deterministic.flags,
      aiFlags: parsed.flags,
      dimensionScores: parsed.dimensions,
      explanation: parsed.explanation,
      providerUnavailable: false,
    };
  } catch (err) {
    const isUnavailable = err instanceof BlogQualityProviderUnavailableError;
    return {
      qualityState: "quality_unavailable_pending",
      qualityScore: null,
      confidence: null,
      configVersion: config.version,
      providerName: provider.providerName,
      modelVersion: provider.modelVersion,
      deterministicFlags: deterministic.flags,
      aiFlags: [isUnavailable ? "provider_unavailable" : "provider_malformed_or_failed"],
      dimensionScores: null,
      explanation:
        "Quality AI provider temporarily unavailable; safety-approved entry remains visible on Profile/Recent/Subscriptions and excluded from Top/Rising/For You until evaluated.",
      providerUnavailable: true,
    };
  }
}
