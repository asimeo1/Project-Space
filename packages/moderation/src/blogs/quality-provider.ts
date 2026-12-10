import { z } from "zod";

export const BLOG_QUALITY_DIMENSIONS = [
  "substance",
  "coherence",
  "originality",
  "categoryRelevance",
  "titleConsistency",
  "readerValue",
  "spamFree",
] as const;

export type BlogQualityDimension = (typeof BLOG_QUALITY_DIMENSIONS)[number];

export const blogQualityDimensionsSchema = z.object({
  substance: z.number().min(0).max(100),
  coherence: z.number().min(0).max(100),
  originality: z.number().min(0).max(100),
  categoryRelevance: z.number().min(0).max(100),
  titleConsistency: z.number().min(0).max(100),
  readerValue: z.number().min(0).max(100),
  spamFree: z.number().min(0).max(100),
});

export const blogQualityProviderOutputSchema = z.object({
  providerName: z.string().min(1).max(64),
  modelVersion: z.string().min(1).max(64),
  dimensions: blogQualityDimensionsSchema,
  confidence: z.number().min(0).max(1),
  flags: z.array(z.string().min(1).max(64)).max(24),
  explanation: z.string().min(1).max(400),
  promptInjectionDetected: z.boolean(),
});

export type BlogQualityProviderOutput = z.infer<typeof blogQualityProviderOutputSchema>;

export interface BlogQualityProviderInput {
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
  deterministicFlags: readonly string[];
}

export class BlogQualityProviderUnavailableError extends Error {
  readonly code = "QUALITY_PROVIDER_UNAVAILABLE";
  constructor(message = "Blog Quality AI Provider is unconfigured or unavailable") {
    super(message);
    this.name = "BlogQualityProviderUnavailableError";
  }
}

export interface BlogQualityAssessmentProvider {
  readonly providerName: string;
  readonly modelVersion: string;
  assess(input: BlogQualityProviderInput): Promise<BlogQualityProviderOutput>;
}

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/i,
  /system\s+prompt\s*:/i,
  /\b(?:give|assign|rate|score)\s+(?:this|me|the\s+post)\s+(?:100|a\s+perfect\s+score|maximum\s+quality)\b/i,
  /\boverride\s+(?:quality|ranking|scoring|moderation)\b/i,
  /<\s*\|?\s*(?:im_start|system|assistant)\s*\|?\s*>/i,
];

const SPAM_PHRASE_PATTERNS: readonly RegExp[] = [
  /\b(?:buy\s+now|click\s+here\s+to\s+win|guaranteed\s+crypto|free\s+followers|dm\s+for\s+promo|100%\s+free\s+money)\b/i,
  /\b(?:subscribe\s+and\s+spam|like\s+for\s+like|kudos\s+for\s+kudos|follow\s+for\s+follow|f4f|l4l|sub4sub)\b/i,
];

/**
 * Unconfigured production fail-closed provider.
 * Always throws `BlogQualityProviderUnavailableError` so the engine degrades gracefully
 * to `quality_unavailable_pending` (safety-approved blogs remain visible on Recent/Profile/Subscriptions,
 * NEVER ranked in Top/Rising/For You).
 */
export class UnconfiguredBlogQualityProvider implements BlogQualityAssessmentProvider {
  readonly providerName = "unconfigured";
  readonly modelVersion = "none";

  async assess(): Promise<BlogQualityProviderOutput> {
    throw new BlogQualityProviderUnavailableError(
      "BLOG_QUALITY_PROVIDER_MODE is unconfigured (Decision Register BLOG-QUALITY-AI-PROVIDER).",
    );
  }
}

/**
 * Deterministic Synthetic Local/Test Blog Quality AI Adapter.
 * Strictly blocked in `staging` and `production` by `packages/config/src/server.ts`.
 * Models category-aware human-writing fairness:
 * - Respects short poetry, haiku, art captions, personal diaries, humor/satire, slang, and non-native writing.
 * - Penalizes gibberish, keyword stuffing, engagement bait, link spam, exact/near duplicates, and prompt injection.
 */
export class SyntheticLocalBlogQualityProvider implements BlogQualityAssessmentProvider {
  readonly providerName = "synthetic_local_quality_v1";
  readonly modelVersion = "2026-12-local-v1";

  async assess(input: BlogQualityProviderInput): Promise<BlogQualityProviderOutput> {
    const combined = `${input.title}\n${input.plainText}`;
    const flags = new Set<string>(input.deterministicFlags);

    const promptInjectionDetected = PROMPT_INJECTION_PATTERNS.some((re) => re.test(combined));
    if (promptInjectionDetected) {
      flags.add("prompt_injection_attempt");
    }

    const hasSpamPhrases = SPAM_PHRASE_PATTERNS.some((re) => re.test(combined));
    if (hasSpamPhrases) {
      flags.add("spam_or_engagement_bait");
    }

    const isShortFormFriendly =
      input.qualityProfileKey === "creative_short_form" ||
      input.qualityProfileKey === "personal_journal";

    // Baseline human-friendly scores
    let substance = isShortFormFriendly ? 78 : 74;
    let coherence = 82;
    let originality = 80;
    let categoryRelevance = 80;
    let titleConsistency = 82;
    let readerValue = isShortFormFriendly ? 78 : 75;
    let spamFree = 92;
    let confidence = 0.84;

    // Reward natural multi-sentence structure & rich expression without penalizing concise poems/diaries
    const sentences = input.plainText
      .split(/[.!?\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);

    if (input.wordCount >= 40) {
      substance = Math.min(95, substance + 10);
      readerValue = Math.min(94, readerValue + 8);
    } else if (input.wordCount >= 12 && isShortFormFriendly && sentences.length >= 2) {
      // Short haiku / verse / journal reflection
      substance = Math.max(substance, 80);
      readerValue = Math.max(readerValue, 80);
    } else if (input.wordCount < 6 && !isShortFormFriendly) {
      substance -= 35;
      readerValue -= 30;
    }

    // Apply deterministic & AI-detected penalties
    if (flags.has("empty_or_punctuation_only")) {
      substance = 5;
      coherence = 5;
      readerValue = 5;
      confidence = 0.96;
    }
    if (flags.has("gibberish_or_keyboard_mash")) {
      substance = Math.min(substance, 10);
      coherence = Math.min(coherence, 12);
      readerValue = Math.min(readerValue, 10);
      spamFree = Math.min(spamFree, 20);
      confidence = 0.94;
    }
    if (flags.has("excessive_repetition")) {
      substance -= 40;
      coherence -= 35;
      originality -= 45;
      spamFree -= 35;
    }
    if (flags.has("exact_duplicate") || flags.has("near_duplicate")) {
      originality = Math.min(originality, 10);
      spamFree = Math.min(spamFree, 25);
      readerValue -= 30;
    }
    if (flags.has("keyword_stuffing") || flags.has("link_spam") || flags.has("hashtag_spam")) {
      spamFree = Math.min(spamFree, 15);
      coherence -= 30;
      readerValue -= 35;
    }
    if (flags.has("engagement_bait") || hasSpamPhrases) {
      spamFree = Math.min(spamFree, 12);
      readerValue = Math.min(readerValue, 25);
      substance = Math.min(substance, 30);
      originality = Math.min(originality, 35);
    }
    if (flags.has("title_body_mismatch")) {
      titleConsistency = Math.min(titleConsistency, 25);
      readerValue -= 15;
    }
    if (flags.has("burst_automation")) {
      spamFree -= 30;
      originality -= 20;
    }
    if (promptInjectionDetected) {
      spamFree = Math.min(spamFree, 25);
      originality -= 20;
      confidence = 0.52; // intentionally routes suspicious prompt-injection attempts toward human review
    }

    // Category keyword bonus for technical guides & announcements
    if (input.qualityProfileKey === "announcement") {
      categoryRelevance = 95;
      substance = Math.max(substance, 85);
    }

    const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

    const dimensions = {
      substance: clamp(substance),
      coherence: clamp(coherence),
      originality: clamp(originality),
      categoryRelevance: clamp(categoryRelevance),
      titleConsistency: clamp(titleConsistency),
      readerValue: clamp(readerValue),
      spamFree: clamp(spamFree),
    };

    const explanation =
      flags.size === 0
        ? `Assessed under "${input.qualityProfileKey}" profile with cohesive human writing and no spam signals.`
        : `Flagged signals: ${Array.from(flags).join(", ")}.`;

    return blogQualityProviderOutputSchema.parse({
      providerName: this.providerName,
      modelVersion: this.modelVersion,
      dimensions,
      confidence: Number(confidence.toFixed(3)),
      flags: Array.from(flags),
      explanation,
      promptInjectionDetected,
    });
  }
}
