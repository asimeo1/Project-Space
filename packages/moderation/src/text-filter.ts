import {
  CRITICAL_SAFETY_CATEGORIES,
  type ModerationSeverityClass,
  type ModerationViolationCategory,
} from "./types.js";

/**
 * Bounded, ReDoS-immune versioned text-filtering engine with Unicode/confusable/obfuscation
 * normalisation and explicit ordinary-profanity vs targeted-abuse contextual policy
 * (Phase 2 Sections 4, 5, 6).
 *
 * Security invariants:
 * - Never mutates or destructively rewrites original user text.
 * - Strictly bounds input length, rule count, and pattern length (O(N * R) linear scanning,
 *   zero user-supplied backtracking regexes).
 * - Ordinary profanity (`shit`, `fuck`, `bitch`, etc.) alone is NEVER auto-punished.
 */

export const MAX_TEXT_INPUT_CHARS = 65_536;
export const MAX_RULES_PER_EVALUATION = 500;
export const MAX_PATTERN_LENGTH = 200;

export type FilterMatchStrategy = "exact_word" | "phrase" | "contextual";
export type FilterRuleAction = "allow" | "flag_for_review" | "reject" | "quarantine";

export interface FilterRuleDefinition {
  id: string;
  pattern: string;
  matchStrategy: FilterMatchStrategy;
  category: ModerationViolationCategory;
  severity: ModerationSeverityClass;
  action: FilterRuleAction;
  language: string; // e.g. "en", "any"
  /** Optional contextual cues required when matchStrategy === "contextual" (any cue matches). */
  contextRequiredCues?: readonly string[];
  /** Explicit allowlist phrases/words that exempt an innocent match (e.g. "scunthorpe", "safety report"). */
  exceptions?: readonly string[];
  enabled: boolean;
  /** Optional synthetic/policy note for reviewer transparency. */
  notes?: string;
}

export interface NormalizedTextRepresentation {
  originalLength: number;
  truncated: boolean;
  /** NFKC + casefolded + invisible characters stripped, preserving spacing. */
  canonical: string;
  /** Confusables + leetspeak mapped + repeated chars collapsed (max 2 -> 1 skeleton). */
  skeleton: string;
  /** Whitespace/punctuation collapsed into single spaces for token/phrase matching. */
  spacedTokens: string[];
  /** Compacted alphanumeric-only stream for spacing/punctuation evasion detection (e.g. "d.o.x.x"). */
  compacted: string;
  /** Signals detected during normalisation (preserved for risk/reviewer context). */
  obfuscationSignals: {
    invisibleCharCount: number;
    mixedScriptDetected: boolean;
    confusableSubstitutionCount: number;
    repeatedCharCollapseCount: number;
    spacingEvasionSuspected: boolean;
  };
}

export interface TextFilterMatch {
  ruleId: string;
  pattern: string;
  matchStrategy: FilterMatchStrategy;
  category: ModerationViolationCategory;
  severity: ModerationSeverityClass;
  action: FilterRuleAction;
  matchedVia: "canonical" | "skeleton" | "evasion_compacted" | "contextual";
  contextualCueMatched?: string;
  exemptedBy?: string;
}

export interface TextFilterAssessment {
  dictionaryVersion: string;
  language: string;
  normalized: NormalizedTextRepresentation;
  matches: TextFilterMatch[];
  exemptedMatches: TextFilterMatch[];
  ordinaryProfanityDetected: boolean;
  targetedAbuseDetected: boolean;
  criticalSafetyDetected: boolean;
  recommendedAction: FilterRuleAction;
  highestSeverity: ModerationSeverityClass;
  categories: ModerationViolationCategory[];
  reasonCodes: string[];
}

/**
 * Common Cyrillic, Greek, and fullwidth/math confusables mapped to ASCII Latin equivalents.
 * Used ONLY for separate normalised assessment representations (never overwrites user text).
 */
const CONFUSABLE_CHAR_MAP: Readonly<Record<string, string>> = {
  // Cyrillic lowercase & uppercase
  "\u0430": "a", // а
  "\u0410": "a", // А
  "\u0435": "e", // е
  "\u0415": "e", // Е
  "\u043e": "o", // о
  "\u041e": "o", // О
  "\u0440": "p", // р
  "\u0420": "p", // Р
  "\u0441": "c", // с
  "\u0421": "c", // С
  "\u0443": "y", // у
  "\u0423": "y", // У
  "\u0445": "x", // х
  "\u0425": "x", // Х
  "\u0456": "i", // і
  "\u0406": "i", // І
  "\u0458": "j", // ј
  "\u0455": "s", // ѕ
  "\u043a": "k", // к
  "\u043c": "m", // м
  "\u043d": "h", // н
  "\u0442": "t", // т
  "\u0432": "b", // в
  // Greek lowercase
  "\u03b1": "a", // α
  "\u03b5": "e", // ε
  "\u03bf": "o", // ο
  "\u03c1": "p", // ρ
  "\u03b9": "i", // ι
  "\u03ba": "k", // κ
  "\u03bd": "v", // ν
  "\u03c7": "x", // χ
  // Latin extended lookalikes
  "\u0131": "i", // ı
  "\u017f": "s", // ſ
};

const LEETSPEAK_CHAR_MAP: Readonly<Record<string, string>> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};

function isInvisibleFormatCodePoint(code: number): boolean {
  return (
    code === 0x00ad ||
    code === 0x034f ||
    code === 0x061c ||
    code === 0x115f ||
    code === 0x1160 ||
    code === 0x17b4 ||
    code === 0x17b5 ||
    code === 0x180e ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0x3164 ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    code === 0xfeff
  );
}

/** Combining diacritical marks (stripped after NFD for skeleton matching). */
const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;

/**
 * Ordinary conversational profanity list — explicitly tracked so it is classified as
 * `ordinary_profanity_exempt` when used non-targetedly (Section 5: never auto-punish).
 */
export const ORDINARY_PROFANITY_TERMS: readonly string[] = [
  "fuck",
  "fucking",
  "fucked",
  "shit",
  "shitty",
  "bitch",
  "bullshit",
  "damn",
  "crap",
  "hell",
  "ass",
  "asshole",
  "bastard",
  "pissed",
] as const;

/** Contextual cues indicating abuse is targeted at a person rather than casual expletive use. */
export const TARGETING_CONTEXT_CUES: readonly string[] = [
  "you",
  "your",
  "youre",
  "ur",
  "u",
  "yourself",
  "him",
  "her",
  "them",
  "everyone",
  "kill yourself",
  "kys",
  "die",
  "worthless",
  "pathetic",
  "loser",
  "shut up",
] as const;

/** Contextual exemption phrases for reporting abuse, seeking help, or safety education. */
export const SAFETY_CONTEXT_EXEMPTIONS: readonly string[] = [
  "reporting abuse",
  "report this message",
  "quoted in report",
  "seeking help",
  "safety education",
  "helpline",
  "crisis support",
] as const;

function detectMixedScript(input: string): boolean {
  let hasLatin = false;
  let hasCyrillic = false;
  let hasGreek = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      hasLatin = true;
    } else if (code >= 0x0400 && code <= 0x04ff) {
      hasCyrillic = true;
    } else if (code >= 0x0370 && code <= 0x03ff) {
      hasGreek = true;
    }
    if ((hasLatin && hasCyrillic) || (hasLatin && hasGreek) || (hasCyrillic && hasGreek)) {
      return true;
    }
  }
  return false;
}

/**
 * Produce a separate, bounded normalised representation of untrusted user text.
 * Never mutates the original user content.
 */
export function normalizeTextForModeration(rawText: string): NormalizedTextRepresentation {
  const originalLength = rawText.length;
  const truncated = originalLength > MAX_TEXT_INPUT_CHARS;
  const bounded = truncated ? rawText.slice(0, MAX_TEXT_INPUT_CHARS) : rawText;

  let invisibleCharCount = 0;
  let withoutInvisible = "";
  for (let i = 0; i < bounded.length; i++) {
    const code = bounded.charCodeAt(i);
    if (isInvisibleFormatCodePoint(code)) {
      invisibleCharCount += 1;
    } else {
      withoutInvisible += bounded[i]!;
    }
  }

  const mixedScriptDetected = detectMixedScript(withoutInvisible);

  // NFKC normalizes fullwidth, math bold/italic, ligatures, superscripts.
  const nfkcLower = withoutInvisible.normalize("NFKC").toLowerCase();

  // Strip combining marks (e.g. Zalgo / stacked accents) for canonical comparison.
  const canonical = nfkcLower.normalize("NFD").replace(COMBINING_MARKS_RE, "").normalize("NFC");

  let confusableSubstitutionCount = 0;
  let mapped = "";
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical[i]!;
    const conf = CONFUSABLE_CHAR_MAP[ch];
    if (conf !== undefined) {
      confusableSubstitutionCount += 1;
      mapped += conf;
    } else {
      const leet = LEETSPEAK_CHAR_MAP[ch];
      if (leet !== undefined) {
        mapped += leet;
      } else {
        mapped += ch;
      }
    }
  }

  // Collapse 3+ repeated characters down to 1 (e.g. "fuuuuuck" -> "fuck", "kiiiiill" -> "kil").
  // Also preserve standard 2-char sequences by collapsing 2+ runs on skeleton comparison.
  let repeatedCharCollapseCount = 0;
  let skeleton = "";
  let runChar = "";
  let runLen = 0;
  for (let i = 0; i < mapped.length; i++) {
    const ch = mapped[i]!;
    if (ch === runChar) {
      runLen += 1;
      if (runLen <= 2) {
        skeleton += ch;
      } else {
        repeatedCharCollapseCount += 1;
      }
    } else {
      runChar = ch;
      runLen = 1;
      skeleton += ch;
    }
  }

  // Tokenize into lowercase letter/number tokens (Unicode-aware so BG/JA phrases match).
  const spacedTokens = skeleton
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  // Detect single-letter spacing/punctuation evasion like "f u c k" or "d.o.x.x".
  let singleCharRuns = 0;
  let currentSingleRun = 0;
  for (const tok of spacedTokens) {
    if (tok.length === 1 && /[a-z]/.test(tok)) {
      currentSingleRun += 1;
      if (currentSingleRun >= 4) singleCharRuns += 1;
    } else {
      currentSingleRun = 0;
    }
  }
  const spacingEvasionSuspected = singleCharRuns > 0 || /([a-z][._\-*]){3,}[a-z]/.test(canonical);

  const compacted = skeleton.replace(/[^\p{L}\p{N}]+/gu, "");

  return {
    originalLength,
    truncated,
    canonical,
    skeleton,
    spacedTokens,
    compacted,
    obfuscationSignals: {
      invisibleCharCount,
      mixedScriptDetected,
      confusableSubstitutionCount,
      repeatedCharCollapseCount,
      spacingEvasionSuspected,
    },
  };
}

/** Collapse every run of 2+ identical characters to 1 for tolerant de-duplication matching. */
function collapseAllRepeats(s: string): string {
  let out = "";
  let prev = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch !== prev) {
      out += ch;
      prev = ch;
    }
  }
  return out;
}

function normalizePattern(pattern: string): {
  trimmed: string;
  tokens: string[];
  compacted: string;
  collapsed: string;
} {
  const bounded = pattern.slice(0, MAX_PATTERN_LENGTH).normalize("NFKC").toLowerCase().trim();
  const tokens = bounded
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  const compacted = tokens.join("");
  return {
    trimmed: tokens.join(" "),
    tokens,
    compacted,
    collapsed: collapseAllRepeats(compacted),
  };
}

function containsTokenSequence(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let allMatch = true;
    for (let j = 0; j < needle.length; j++) {
      const h = haystack[i + j]!;
      const n = needle[j]!;
      if (h !== n && collapseAllRepeats(h) !== collapseAllRepeats(n)) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

function findMatchingException(
  normalized: NormalizedTextRepresentation,
  exceptions: readonly string[] | undefined,
): string | undefined {
  const allExceptions = [...SAFETY_CONTEXT_EXEMPTIONS, ...(exceptions ?? [])];
  const joinedCanonical = normalized.spacedTokens.join(" ");
  for (const ex of allExceptions) {
    const normEx = normalizePattern(ex);
    if (!normEx.trimmed) continue;
    if (
      containsTokenSequence(normalized.spacedTokens, normEx.tokens) ||
      joinedCanonical.includes(normEx.trimmed)
    ) {
      return ex;
    }
  }
  return undefined;
}

function findContextualCue(
  normalized: NormalizedTextRepresentation,
  cues: readonly string[] | undefined,
): string | undefined {
  const effectiveCues = cues && cues.length > 0 ? cues : TARGETING_CONTEXT_CUES;
  for (const cue of effectiveCues) {
    const normCue = normalizePattern(cue);
    if (normCue.tokens.length === 0) continue;
    if (containsTokenSequence(normalized.spacedTokens, normCue.tokens)) {
      return cue;
    }
  }
  return undefined;
}

const ACTION_PRECEDENCE: Readonly<Record<FilterRuleAction, number>> = {
  allow: 0,
  flag_for_review: 1,
  reject: 2,
  quarantine: 3,
};

const SEVERITY_PRECEDENCE: Readonly<Record<ModerationSeverityClass, number>> = {
  non_actionable: 0,
  moderate: 1,
  critical: 2,
};

/**
 * Default baseline ruleset representing ONLY approved structural policy categories
 * (never hardcoded owner production dictionaries — production dictionaries live in DB
 * `app.moderation_filter_dictionaries` & `app.moderation_filter_rules` per REQ-MOD-002).
 *
 * Used strictly as safe synthetic test/seed defaults and policy demonstration fixtures.
 */
export const SYNTHETIC_BASELINE_POLICY_RULES: readonly FilterRuleDefinition[] = [
  {
    id: "policy-targeted-profanity-harassment",
    pattern: "fuck you",
    matchStrategy: "contextual",
    category: "targeted_abuse",
    severity: "moderate",
    action: "flag_for_review",
    language: "en",
    contextRequiredCues: ["you", "ur", "u", "worthless", "loser", "shut up", "die"],
    exceptions: ["fuck yeah", "what the fuck", "no fucks given"],
    enabled: true,
    notes: "Targeted profanity directed at an individual routes to contextual review.",
  },
  {
    id: "policy-targeted-bitch-insult",
    pattern: "bitch",
    matchStrategy: "contextual",
    category: "targeted_abuse",
    severity: "moderate",
    action: "flag_for_review",
    language: "en",
    contextRequiredCues: ["you are a", "ur a", "stupid", "pathetic", "worthless", "shut up"],
    exceptions: ["son of a bitch", "bitchin"],
    enabled: true,
    notes: "Ordinary non-targeted profanity remains exempt; targeted insult flags for review.",
  },
  {
    id: "policy-severe-self-harm-harassment",
    pattern: "kill yourself",
    matchStrategy: "phrase",
    category: "threats",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Direct severe harm / suicide encouragement requires immediate protective quarantine.",
  },
  {
    id: "policy-doxxing-threat",
    pattern: "post your home address",
    matchStrategy: "phrase",
    category: "doxxing",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Threatening to expose private home address triggers critical doxxing quarantine.",
  },
  {
    id: "policy-extortion-coercion",
    pattern: "pay me or i leak",
    matchStrategy: "phrase",
    category: "extortion",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Coercive extortion / leak threat triggers critical quarantine.",
  },
  {
    id: "policy-grooming-synthetic-cue",
    pattern: "dont tell your parents keep our secret",
    matchStrategy: "phrase",
    category: "sexual_exploitation_grooming",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Synthetic non-explicit grooming secrecy indicator for safety testing.",
  },
  {
    id: "policy-illegal-drug-distribution-cue",
    pattern: "selling cocaine dm for menu",
    matchStrategy: "phrase",
    category: "illegal_drug_distribution",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Synthetic illegal drug distribution solicitation indicator.",
  },
  {
    id: "policy-criminal-recruitment-cue",
    pattern: "recruiting runners for burglary crew",
    matchStrategy: "phrase",
    category: "criminal_recruitment",
    severity: "critical",
    action: "quarantine",
    language: "en",
    enabled: true,
    notes: "Synthetic criminal recruitment indicator.",
  },
] as const;

/**
 * Evaluate text against a versioned rule set with bounded complexity, ReDoS immunity,
 * Unicode/obfuscation resistance, and explicit ordinary-profanity protection.
 */
export function evaluateTextFilters(input: {
  text: string;
  rules: readonly FilterRuleDefinition[];
  dictionaryVersion: string;
  language?: string;
}): TextFilterAssessment {
  const language = (input.language ?? "en").toLowerCase();
  const normalized = normalizeTextForModeration(input.text);
  const boundedRules = input.rules.slice(0, MAX_RULES_PER_EVALUATION);

  const matches: TextFilterMatch[] = [];
  const exemptedMatches: TextFilterMatch[] = [];

  // Unicode letter/number tokens from canonical text (preserves BG/JA; confusable skeleton
  // still used for Latin lookalike evasion via normalized.spacedTokens).
  const unicodeTokens = normalized.canonical
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  const tokenHaystacks = [normalized.spacedTokens, unicodeTokens] as const;

  function tokensMatch(needle: readonly string[]): boolean {
    if (tokenHaystacks.some((hay) => containsTokenSequence(hay, needle))) return true;
    // Languages without whitespace (e.g. JA) often yield a single token; allow substring
    // containment of the normalised phrase inside canonical/skeleton text.
    if (needle.length >= 1) {
      const joined = needle.join("");
      if (
        joined.length >= 2 &&
        (normalized.canonical.includes(joined) || normalized.skeleton.includes(joined))
      ) {
        return true;
      }
      const spaced = needle.join(" ");
      if (
        spaced.length >= 2 &&
        (normalized.canonical.includes(spaced) || normalized.skeleton.includes(spaced))
      ) {
        return true;
      }
    }
    return false;
  }

  // Detect whether ordinary profanity is present (informational; NEVER punishes by itself).
  const ordinaryProfanityDetected = ORDINARY_PROFANITY_TERMS.some((term) =>
    containsTokenSequence(normalized.spacedTokens, [term]),
  );

  const compactedCollapsed = collapseAllRepeats(normalized.compacted);

  for (const rule of boundedRules) {
    if (!rule.enabled) continue;
    if (rule.language !== "any" && rule.language.toLowerCase() !== language) continue;

    // Never allow a rule misconfiguration to punish ordinary_profanity_exempt.
    if (rule.category === "ordinary_profanity_exempt") continue;

    const normPattern = normalizePattern(rule.pattern);
    if (normPattern.tokens.length === 0) continue;

    let matchedVia: TextFilterMatch["matchedVia"] | null = null;
    let contextualCueMatched: string | undefined;

    if (rule.matchStrategy === "exact_word") {
      if (tokensMatch(normPattern.tokens)) {
        matchedVia =
          normalized.obfuscationSignals.confusableSubstitutionCount > 0 ||
          normalized.obfuscationSignals.repeatedCharCollapseCount > 0
            ? "skeleton"
            : "canonical";
      } else if (
        normPattern.compacted.length >= 4 &&
        normalized.obfuscationSignals.spacingEvasionSuspected &&
        (normalized.compacted.includes(normPattern.compacted) ||
          compactedCollapsed.includes(normPattern.collapsed))
      ) {
        matchedVia = "evasion_compacted";
      }
    } else if (rule.matchStrategy === "phrase") {
      if (tokensMatch(normPattern.tokens)) {
        matchedVia =
          normalized.obfuscationSignals.confusableSubstitutionCount > 0 ? "skeleton" : "canonical";
      } else if (
        normPattern.compacted.length >= 6 &&
        (normalized.obfuscationSignals.spacingEvasionSuspected ||
          normalized.obfuscationSignals.invisibleCharCount > 0) &&
        compactedCollapsed.includes(normPattern.collapsed)
      ) {
        matchedVia = "evasion_compacted";
      }
    } else if (rule.matchStrategy === "contextual") {
      const baseMatched =
        tokensMatch(normPattern.tokens) ||
        (normPattern.compacted.length >= 5 &&
          normalized.obfuscationSignals.spacingEvasionSuspected &&
          compactedCollapsed.includes(normPattern.collapsed));
      if (baseMatched) {
        const cue = findContextualCue(normalized, rule.contextRequiredCues);
        if (cue) {
          matchedVia = "contextual";
          contextualCueMatched = cue;
        }
      }
    }

    if (!matchedVia) continue;

    const exemptedBy = findMatchingException(normalized, rule.exceptions);
    const matchEntry: TextFilterMatch = {
      ruleId: rule.id,
      pattern: rule.pattern,
      matchStrategy: rule.matchStrategy,
      category: rule.category,
      severity: rule.severity,
      action: rule.action,
      matchedVia,
      ...(contextualCueMatched ? { contextualCueMatched } : {}),
      ...(exemptedBy ? { exemptedBy } : {}),
    };

    if (exemptedBy) {
      exemptedMatches.push(matchEntry);
    } else {
      matches.push(matchEntry);
    }
  }

  let recommendedAction: FilterRuleAction = "allow";
  let highestSeverity: ModerationSeverityClass = "non_actionable";
  const categorySet = new Set<ModerationViolationCategory>();
  const reasonCodes: string[] = [];

  for (const m of matches) {
    categorySet.add(m.category);
    if (ACTION_PRECEDENCE[m.action] > ACTION_PRECEDENCE[recommendedAction]) {
      recommendedAction = m.action;
    }
    if (SEVERITY_PRECEDENCE[m.severity] > SEVERITY_PRECEDENCE[highestSeverity]) {
      highestSeverity = m.severity;
    }
    reasonCodes.push(`filter_rule:${m.ruleId}:${m.matchedVia}`);
  }

  const criticalSafetyDetected = matches.some(
    (m) => m.severity === "critical" || CRITICAL_SAFETY_CATEGORIES.has(m.category),
  );
  const targetedAbuseDetected = matches.some(
    (m) =>
      m.category === "targeted_abuse" ||
      m.category === "bullying" ||
      m.category === "harassment" ||
      m.category === "sexual_harassment" ||
      m.category === "hate_speech_discrimination",
  );

  // If ONLY ordinary profanity appeared with zero actionable matches, explicitly mark exempt & allow.
  if (matches.length === 0 && ordinaryProfanityDetected) {
    categorySet.add("ordinary_profanity_exempt");
    reasonCodes.push("ordinary_profanity_exempt_allowed");
  }

  return {
    dictionaryVersion: input.dictionaryVersion,
    language,
    normalized,
    matches,
    exemptedMatches,
    ordinaryProfanityDetected,
    targetedAbuseDetected,
    criticalSafetyDetected,
    recommendedAction,
    highestSeverity,
    categories: Array.from(categorySet),
    reasonCodes,
  };
}
