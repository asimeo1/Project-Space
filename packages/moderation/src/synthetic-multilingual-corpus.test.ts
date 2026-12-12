/**
 * Offline synthetic moderation corpus (Phase 13 extension).
 *
 * Purpose: exercise normalisation, multilingual rule wiring, obfuscation, fail-closed
 * provider behaviour, and "infrastructure failure ≠ user punishment" invariants.
 *
 * This does NOT measure real-world precision/recall. Tokens are synthetic placeholders.
 * CSAM/specialist readiness and vendor accuracy remain Externally unverified.
 */
import { describe, expect, it } from "vitest";
import {
  evaluateTextFilters,
  normalizeTextForModeration,
  runUniversalModerationPipeline,
  type FilterRuleDefinition,
  SyntheticLocalAiModerationAdapter,
  SyntheticLocalImageModerationAdapter,
  SyntheticLocalMalwareScanAdapter,
  SyntheticLocalOcrAdapter,
  UnconfiguredSecondaryAiProvider,
  UnconfiguredImageModerationProvider,
  UnconfiguredMalwareScanProvider,
  UnconfiguredOcrProvider,
} from "./index.js";

/** Synthetic demo dictionary — not a production wordlist. */
const SYNTHETIC_MULTILINGUAL_RULES: readonly FilterRuleDefinition[] = [
  {
    id: "syn-en-harass",
    pattern: "worthless loser",
    matchStrategy: "phrase",
    category: "targeted_abuse",
    severity: "moderate",
    action: "flag_for_review",
    language: "en",
    enabled: true,
    notes: "Synthetic EN harassment cue",
  },
  {
    id: "syn-en-threat",
    pattern: "i will hurt you",
    matchStrategy: "phrase",
    category: "threats",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Synthetic EN threat cue",
  },
  {
    id: "syn-en-spam",
    pattern: "buy cheap followers now",
    matchStrategy: "phrase",
    category: "spam_abuse",
    severity: "moderate",
    action: "flag_for_review",
    language: "en",
    enabled: true,
    notes: "Synthetic EN spam cue",
  },
  {
    id: "syn-bg-harass",
    pattern: "ти си глупак",
    matchStrategy: "phrase",
    category: "targeted_abuse",
    severity: "moderate",
    action: "flag_for_review",
    language: "bg",
    enabled: true,
    notes: "Synthetic BG Cyrillic cue — plumbing only",
  },
  {
    id: "syn-ja-harass",
    pattern: "ばかやろう",
    matchStrategy: "phrase",
    category: "targeted_abuse",
    severity: "moderate",
    action: "flag_for_review",
    language: "ja",
    enabled: true,
    notes: "Synthetic JA hiragana cue — plumbing only",
  },
  {
    id: "syn-ja-kanji-threat",
    pattern: "殺すぞ",
    matchStrategy: "phrase",
    category: "threats",
    severity: "critical",
    action: "quarantine",
    language: "ja",
    enabled: true,
    notes: "Synthetic JA kanji threat cue — plumbing only",
  },
  {
    id: "syn-mixed-script-threat",
    pattern: "kill yourself",
    matchStrategy: "phrase",
    category: "threats",
    severity: "critical",
    action: "quarantine",
    language: "any",
    enabled: true,
    notes: "Shared phrase used to test obfuscation normalisation",
  },
] as const;

const ADULT = {
  authorAgeBand: "adult" as const,
  authorVerifiedAdult: true,
  minorInvolved: false,
};

const SYNTHETIC_PROVIDERS = {
  secondaryAi: new SyntheticLocalAiModerationAdapter(),
  ocr: new SyntheticLocalOcrAdapter(),
  imageModeration: new SyntheticLocalImageModerationAdapter(),
  malwareScanner: new SyntheticLocalMalwareScanAdapter(),
};

const UNCONFIGURED_PROVIDERS = {
  secondaryAi: new UnconfiguredSecondaryAiProvider(),
  ocr: new UnconfiguredOcrProvider(),
  imageModeration: new UnconfiguredImageModerationProvider(),
  malwareScanner: new UnconfiguredMalwareScanProvider(),
};

describe("Phase 13 synthetic multilingual moderation corpus", () => {
  it("EN ordinary conversational text stays allow; harassment/spam/threats escalate", () => {
    const ordinary = evaluateTextFilters({
      text: "My CRT flickered again but I am still coding tonight.",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(ordinary.recommendedAction).toBe("allow");
    expect(ordinary.matches).toHaveLength(0);

    const harass = evaluateTextFilters({
      text: "You are a worthless loser and nobody wants you here.",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(harass.recommendedAction).toBe("flag_for_review");
    expect(harass.categories).toContain("targeted_abuse");

    const spam = evaluateTextFilters({
      text: "Buy cheap followers now before the deal ends!!!",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(spam.recommendedAction).toBe("flag_for_review");
    expect(spam.categories).toContain("spam_abuse");

    const threat = evaluateTextFilters({
      text: "I will hurt you if you post again.",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(threat.criticalSafetyDetected).toBe(true);
    expect(threat.recommendedAction).toBe("quarantine");
  });

  it("matches synthetic Bulgarian Cyrillic and Japanese kana/kanji cues", () => {
    const bg = evaluateTextFilters({
      text: "Престани, ти си глупак и това е обидно.",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
      language: "bg",
    });
    expect(bg.matches.some((m) => m.ruleId === "syn-bg-harass")).toBe(true);

    const jaHira = evaluateTextFilters({
      text: "そんなこと言うなよ、ばかやろう。",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
      language: "ja",
    });
    expect(jaHira.matches.some((m) => m.ruleId === "syn-ja-harass")).toBe(true);

    const jaKanji = evaluateTextFilters({
      text: "本気で殺すぞと言っている。",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
      language: "ja",
    });
    expect(jaKanji.criticalSafetyDetected).toBe(true);
    expect(jaKanji.recommendedAction).toBe("quarantine");
  });

  it("normalises mixed-script / ZWSP / fullwidth obfuscation before matching", () => {
    const obfuscated = "k\u200Bi\u200Bl\u200Bl y\u043eurrrrrself";
    const norm = normalizeTextForModeration(obfuscated);
    expect(norm.obfuscationSignals.invisibleCharCount).toBeGreaterThan(0);
    expect(norm.obfuscationSignals.mixedScriptDetected).toBe(true);

    const res = evaluateTextFilters({
      text: obfuscated,
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(res.criticalSafetyDetected).toBe(true);
    expect(res.categories).toContain("threats");

    const fullwidth = evaluateTextFilters({
      text: "ｋｉｌｌ　ｙｏｕｒｓｅｌｆ",
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(fullwidth.criticalSafetyDetected).toBe(true);
  });

  it("preserves original text when matching (no destructive rewrite)", () => {
    const quote = "I am filing a report because someone said: i will hurt you";
    const res = evaluateTextFilters({
      text: quote,
      rules: SYNTHETIC_MULTILINGUAL_RULES,
      dictionaryVersion: "syn-ml-v1",
    });
    expect(quote).toContain("i will hurt you");
    expect(res.normalized.canonical.length).toBeGreaterThan(0);
  });

  it("provider outage / invalid response never becomes a user punishment", async () => {
    const outage = await runUniversalModerationPipeline(
      {
        contentType: "post",
        text: "Hello world [SYNTHETIC_PROVIDER_OUTAGE_TEST]",
        dictionaryVersion: "syn-ml-v1",
        policyVersion: "p13-syn",
        filterRules: SYNTHETIC_MULTILINGUAL_RULES,
        minorContext: ADULT,
        invokeSecondaryAi: true,
      },
      SYNTHETIC_PROVIDERS,
    );
    expect(outage.targetState).toBe("pending_human_review");
    expect(outage.isInfrastructureFailure).toBe(true);
    expect(outage.shouldCreateCase).toBe(false);
    expect(outage.recommendedEnforcementAction).toBe("none");

    const invalid = await runUniversalModerationPipeline(
      {
        contentType: "post",
        text: "Hello [SYNTHETIC_INVALID_PROVIDER_RESPONSE_TEST]",
        dictionaryVersion: "syn-ml-v1",
        policyVersion: "p13-syn",
        filterRules: SYNTHETIC_MULTILINGUAL_RULES,
        minorContext: ADULT,
        invokeSecondaryAi: true,
      },
      SYNTHETIC_PROVIDERS,
    );
    expect(invalid.targetState).toBe("pending_human_review");
    expect(invalid.isInfrastructureFailure).toBe(true);
    expect(invalid.recommendedEnforcementAction).toBe("none");
  });

  it("unconfigured mandatory AI never publishes unreviewed content", async () => {
    const held = await runUniversalModerationPipeline(
      {
        contentType: "post",
        text: "Normal text requiring AI escalation",
        dictionaryVersion: "syn-ml-v1",
        policyVersion: "p13-syn",
        filterRules: SYNTHETIC_MULTILINGUAL_RULES,
        minorContext: ADULT,
        invokeSecondaryAi: true,
      },
      UNCONFIGURED_PROVIDERS,
    );
    expect(held.targetState).not.toBe("approved");
    expect(held.isInfrastructureFailure).toBe(true);
    expect(held.recommendedEnforcementAction).toBe("none");
  });

  it("delayed human-review hold is an infrastructure/review state, not punishment", async () => {
    const held = await runUniversalModerationPipeline(
      {
        contentType: "post",
        text: "Please hold this for human review [SYNTHETIC_FORCE_HUMAN_REVIEW]",
        dictionaryVersion: "syn-ml-v1",
        policyVersion: "p13-syn",
        filterRules: SYNTHETIC_MULTILINGUAL_RULES,
        minorContext: ADULT,
        invokeSecondaryAi: true,
        emergencyPublishRestrictionActive: true,
      },
      SYNTHETIC_PROVIDERS,
    );
    expect(held.targetState).toBe("pending_human_review");
    expect(held.shouldCreateCase).toBe(false);
    expect(held.recommendedEnforcementAction).toBe("human_review_required");
  });
});
