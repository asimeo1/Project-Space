import type { FinancialSecurityOutcome } from "@retro-social/shared";
import type {
  FinancialSecurityEvaluationResult,
  SecuritySignalEmission,
} from "./verification.types.js";

export interface FinancialSecurityEvaluationInput {
  recentAttemptsCount: number;
  recentInvalidEvidenceCount: number;
  recentRefundCount: number;
  webhookReplayDetected: boolean;
  duplicateAllocationConflict: boolean;
  invoiceTamperingDetected: boolean;
  destinationSubstitutionDetected: boolean;
  accountCompromiseIndicator: boolean;
  adminMisuseIndicator: boolean;
  destinationConfigRecentlyChanged: boolean;
  invoiceValueMinor: number;
  highValueReviewThresholdMinor: number;
  isLocalOrTest: boolean;
}

/**
 * Deterministic, Non-AI Financial Security & Anomaly Detection Engine (11 Signal Families).
 *
 * CRITICAL ARCHITECTURAL INVARIANT:
 * This engine can ONLY hold, flag, rate-limit, require Step-Up MFA, or escalate to manual review.
 * It can NEVER authorize financial credit, approve payment verification, or grant entitlements.
 */
export class FinancialSecurityEngine {
  evaluate(input: FinancialSecurityEvaluationInput): FinancialSecurityEvaluationResult {
    const signals: SecuritySignalEmission[] = [];

    // 1. Webhook replay or signature forgery
    if (input.webhookReplayDetected) {
      signals.push({
        family: "webhook_replay_or_forgery",
        severity: "high",
        score: 70,
        reasonCode: "SEC_WEBHOOK_REPLAY_OR_FORGERY",
        details: {},
      });
    }

    // 2. Duplicate transaction / UTXO / allocation conflict
    if (input.duplicateAllocationConflict) {
      signals.push({
        family: "duplicate_allocation_conflict",
        severity: "critical",
        score: 90,
        reasonCode: "SEC_DUPLICATE_ALLOCATION_CONFLICT",
        details: {},
      });
    }

    // 3. Invoice tampering attempt (amount/currency/ownership manipulation)
    if (input.invoiceTamperingDetected) {
      signals.push({
        family: "invoice_tampering_attempt",
        severity: "critical",
        score: 95,
        reasonCode: "SEC_INVOICE_TAMPERING_ATTEMPT",
        details: {},
      });
    }

    // 4. Destination address substitution attempt
    if (input.destinationSubstitutionDetected) {
      signals.push({
        family: "destination_substitution_attempt",
        severity: "critical",
        score: 100,
        reasonCode: "SEC_DESTINATION_SUBSTITUTION_ATTEMPT",
        details: {},
      });
    }

    // 5. Abnormal payment attempt frequency (velocity abuse)
    if (input.recentAttemptsCount >= 10) {
      signals.push({
        family: "abnormal_attempt_frequency",
        severity: input.recentAttemptsCount >= 25 ? "high" : "medium",
        score: input.recentAttemptsCount >= 25 ? 55 : 30,
        reasonCode: "SEC_ABNORMAL_ATTEMPT_VELOCITY",
        details: { recentAttemptsCount: input.recentAttemptsCount },
      });
    }

    // 6. Repeated invalid evidence submissions (probing / fake proof attempts)
    if (input.recentInvalidEvidenceCount >= 3) {
      signals.push({
        family: "repeated_invalid_evidence",
        severity: input.recentInvalidEvidenceCount >= 5 ? "high" : "medium",
        score: input.recentInvalidEvidenceCount >= 5 ? 60 : 35,
        reasonCode: "SEC_REPEATED_INVALID_EVIDENCE",
        details: { recentInvalidEvidenceCount: input.recentInvalidEvidenceCount },
      });
    }

    // 7. Suspicious refund or chargeback velocity
    if (input.recentRefundCount >= 3) {
      signals.push({
        family: "suspicious_refund_activity",
        severity: "high",
        score: 50,
        reasonCode: "SEC_SUSPICIOUS_REFUND_ACTIVITY",
        details: { recentRefundCount: input.recentRefundCount },
      });
    }

    // 8. Account compromise indicators (suspicious session / sudden privilege or geo anomaly)
    if (input.accountCompromiseIndicator) {
      signals.push({
        family: "account_compromise_indicator",
        severity: "critical",
        score: 85,
        reasonCode: "SEC_ACCOUNT_COMPROMISE_INDICATOR",
        details: {},
      });
    }

    // 9. Administrative misuse / unauthorized override attempt
    if (input.adminMisuseIndicator) {
      signals.push({
        family: "admin_misuse_pattern",
        severity: "critical",
        score: 90,
        reasonCode: "SEC_ADMIN_MISUSE_PATTERN",
        details: {},
      });
    }

    // 10. High-value transaction review threshold
    if (input.invoiceValueMinor >= input.highValueReviewThresholdMinor && !input.isLocalOrTest) {
      signals.push({
        family: "high_value_manual_review",
        severity: "medium",
        score: 40,
        reasonCode: "SEC_HIGH_VALUE_THRESHOLD_REVIEW",
        details: {
          invoiceValueMinor: input.invoiceValueMinor,
          thresholdMinor: input.highValueReviewThresholdMinor,
        },
      });
    }

    // 11. Recent watch-only destination configuration change
    if (input.destinationConfigRecentlyChanged) {
      signals.push({
        family: "destination_config_change",
        severity: "medium",
        score: 25,
        reasonCode: "SEC_DESTINATION_CONFIG_RECENTLY_CHANGED",
        details: {},
      });
    }

    const totalScore = Math.min(
      100,
      signals.reduce((sum, s) => sum + s.score, 0),
    );
    const hasCritical = signals.some((s) => s.severity === "critical");
    const hasHigh = signals.some((s) => s.severity === "high");

    let outcome: FinancialSecurityOutcome = "allow";
    let blocksSettlement = false;
    let outcomeImpact: FinancialSecurityEvaluationResult["outcomeImpact"] = null;

    if (hasCritical || totalScore >= 85) {
      outcome = "escalate_security";
      blocksSettlement = true;
      outcomeImpact = "manual_review_required";
    } else if (hasHigh || totalScore >= 40) {
      outcome = "manual_review";
      blocksSettlement = true;
      outcomeImpact = "manual_review_required";
    } else if (totalScore >= 20) {
      outcome = "require_additional_verification";
    }

    return {
      outcome,
      totalScore,
      signals,
      blocksSettlement,
      outcomeImpact,
      reasonCodes: signals.map((s) => s.reasonCode),
    };
  }
}
