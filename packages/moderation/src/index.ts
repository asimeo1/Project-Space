/**
 * Moderation package stub.
 * Phase 2: HTML/CSS allowlist parsers, link policy, filter engine.
 * Do not ship regex-only or AI-only moderation.
 */

export type ModerationVerdict = "allow" | "review" | "block" | "quarantine";

export type ModerationResult = {
  verdict: ModerationVerdict;
  categories: string[];
  confidence: number;
  notes?: string;
};
