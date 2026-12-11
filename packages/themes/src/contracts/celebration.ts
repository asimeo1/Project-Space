import {
  AuthoritativeConfirmationReceiptSchema,
  type AuthoritativeConfirmationReceipt,
} from "../schemas.js";
import type { AppearancePreferences } from "../types.js";

export interface CelebrationTriggerInput {
  /**
   * Raw HTTP status code alone is explicitly NOT sufficient to authorize celebrations.
   */
  httpStatus?: number;
  receipt: unknown;
}

export interface CelebrationDecision {
  allowed: boolean;
  mode: "animated" | "static_accessible" | "blocked";
  reason: string;
  receiptKind: AuthoritativeConfirmationReceipt["kind"] | null;
}

/**
 * Evaluates whether a celebration effect may fire.
 *
 * Security & Integrity Guarantees (Section 18):
 * - HTTP 200 / 201 alone MUST NEVER trigger achievement, verification, or future payment celebrations.
 * - Requires a valid, server-confirmed `AuthoritativeConfirmationReceipt` proving domain state
 *   (e.g., `achievementUnlockId`, `reconciledAt`, or provider-neutral `settlementState === "confirmed_settled"`
 *   without requiring every payment provider to use webhooks).
 * - Respects `reducedMotionMode` and `interactionAnimationsEnabled` by degrading to a calm static
 *   accessible announcement rather than suppressing confirmation feedback.
 */
export function evaluateCelebrationEligibility(
  input: CelebrationTriggerInput,
  preferences?: Pick<AppearancePreferences, "reducedMotionMode" | "interactionAnimationsEnabled">,
): CelebrationDecision {
  const parsed = AuthoritativeConfirmationReceiptSchema.safeParse(input.receipt);
  if (!parsed.success) {
    return {
      allowed: false,
      mode: "blocked",
      reason:
        "Missing or invalid authoritative domain confirmation receipt; HTTP success status alone cannot trigger celebrations.",
      receiptKind: null,
    };
  }

  const receipt = parsed.data;
  if (
    preferences?.reducedMotionMode === "reduced" ||
    preferences?.interactionAnimationsEnabled === false
  ) {
    return {
      allowed: true,
      mode: "static_accessible",
      reason:
        "Domain-confirmed receipt accepted; rendering calm static confirmation due to motion preference.",
      receiptKind: receipt.kind,
    };
  }

  return {
    allowed: true,
    mode: "animated",
    reason: "Authoritative domain state confirmed; themed celebration permitted.",
    receiptKind: receipt.kind,
  };
}
