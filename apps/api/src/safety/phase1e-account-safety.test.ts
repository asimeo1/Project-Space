import { describe, expect, it } from "vitest";
import {
  buildAppealDecisionEmailContent,
  buildEnforcementNoticeEmailContent,
} from "@retro-social/db/client";
import { AbuseSignalsService } from "./abuse-signals.service.js";
import {
  PROPOSED_ENFORCEMENT_POLICY,
  VIOLATION_POLICY_CATALOGUE,
  VIOLATION_POLICY_MAP,
  deriveEffectiveRestrictionsFromActiveRows,
  type ActiveEnforcementSummary,
} from "./moderation-policy.js";

function makeActiveSummary(
  overrides: Partial<ActiveEnforcementSummary> & Pick<ActiveEnforcementSummary, "enforcementType">,
): ActiveEnforcementSummary {
  return {
    id: overrides.id ?? "11111111-1111-4111-8111-111111111111",
    enforcementType: overrides.enforcementType,
    violationCategory: overrides.violationCategory ?? "harassment",
    severityClass: overrides.severityClass ?? "moderate",
    policyReason: overrides.policyReason ?? "Documented policy violation.",
    decisionRef: overrides.decisionRef ?? "ENF-2026-0001",
    appealEligible: overrides.appealEligible ?? true,
    startsAt: overrides.startsAt ?? "2026-12-09T00:00:00.000Z",
    endsAt: overrides.endsAt ?? "2026-12-10T00:00:00.000Z",
    capabilityRestrictions: overrides.capabilityRestrictions ?? {},
  };
}

describe("Phase 1E — Moderation Policy, Enforcement Derivation & Privacy Primitives", () => {
  it("exempts ordinary profanity alone from automatic punishment", () => {
    const profanity = VIOLATION_POLICY_MAP.get("ordinary_profanity_exempt");
    expect(profanity).toBeDefined();
    expect(profanity?.severityClass).toBe("non_actionable");
    expect(profanity?.punishmentAllowed).toBe(false);
    expect(PROPOSED_ENFORCEMENT_POLICY.ordinaryProfanityExempt).toBe(true);
  });

  it("preserves all 10 required critical safety classifications driving urgency rather than identical punishment", () => {
    const requiredCritical = [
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
    ] as const;

    for (const key of requiredCritical) {
      const def = VIOLATION_POLICY_MAP.get(key);
      expect(def, `Missing critical policy category ${key}`).toBeDefined();
      expect(def?.severityClass).toBe("critical");
      expect(def?.defaultPriority).toBe("critical");
      expect(def?.punishmentAllowed).toBe(true);
    }

    expect(PROPOSED_ENFORCEMENT_POLICY.status).toBe("proposed_pending_owner_approval");
    expect(PROPOSED_ENFORCEMENT_POLICY.criticalSeverityDrivesUrgencyNotIdenticalPunishment).toBe(
      true,
    );
    expect(PROPOSED_ENFORCEMENT_POLICY.evidenceRetentionDays.permanentByDefaultProhibited).toBe(
      true,
    );
    expect(VIOLATION_POLICY_CATALOGUE.length).toBeGreaterThanOrEqual(15);
  });

  it("derives effective restrictions monotonically across overlapping punishments and independent removals", () => {
    const warning = makeActiveSummary({ id: "w-1", enforcementType: "warning", endsAt: null });
    const mute = makeActiveSummary({ id: "m-1", enforcementType: "temporary_mute" });
    const suspension = makeActiveSummary({ id: "s-1", enforcementType: "temporary_suspension" });

    // 1. Overlapping warning + mute + temporary suspension => suspended, all capabilities blocked
    const allThree = deriveEffectiveRestrictionsFromActiveRows("active", [
      warning,
      mute,
      suspension,
    ]);
    expect(allThree.derivedAccountStatus).toBe("suspended");
    expect(allThree.highestPrecedenceType).toBe("temporary_suspension");
    expect(allThree.canAccessStandardPlatform).toBe(false);
    expect(allThree.canSendMessages).toBe(false);
    expect(allThree.canPublishPostsAndComments).toBe(false);
    expect(allThree.canPublishBlogsAndForums).toBe(false);
    expect(allThree.canParticipateInGroups).toBe(false);
    expect(allThree.canEditProfile).toBe(false);
    expect(allThree.canConnectRealtime).toBe(false);
    expect(allThree.canSubmitAppeal).toBe(true);

    // 2. Suspension expires/reverses while mute + warning remain => restricted (NOT active!)
    const muteAndWarning = deriveEffectiveRestrictionsFromActiveRows("active", [warning, mute]);
    expect(muteAndWarning.derivedAccountStatus).toBe("restricted");
    expect(muteAndWarning.highestPrecedenceType).toBe("temporary_mute");
    expect(muteAndWarning.canAccessStandardPlatform).toBe(true);
    expect(muteAndWarning.canSendMessages).toBe(false);
    expect(muteAndWarning.canPublishPostsAndComments).toBe(false);
    expect(muteAndWarning.canPublishBlogsAndForums).toBe(false);
    expect(muteAndWarning.canParticipateInGroups).toBe(false);
    expect(muteAndWarning.canEditProfile).toBe(false);
    // Standard realtime presence remains allowed unless explicitly blocked
    expect(muteAndWarning.canConnectRealtime).toBe(true);

    // 3. Mute expires while warning remains => active, full capabilities restored
    const warningOnly = deriveEffectiveRestrictionsFromActiveRows("active", [warning]);
    expect(warningOnly.derivedAccountStatus).toBe("active");
    expect(warningOnly.highestPrecedenceType).toBe("warning");
    expect(warningOnly.canAccessStandardPlatform).toBe(true);
    expect(warningOnly.canSendMessages).toBe(true);
    expect(warningOnly.blockedCapabilities).toEqual([]);

    // 4. Termination overrides everything else
    const terminated = deriveEffectiveRestrictionsFromActiveRows("active", [
      mute,
      makeActiveSummary({ id: "t-1", enforcementType: "account_termination", endsAt: null }),
    ]);
    expect(terminated.derivedAccountStatus).toBe("terminated");
    expect(terminated.canAccessStandardPlatform).toBe(false);
    expect(terminated.canSubmitAppeal).toBe(true);

    // 5. Preserves deleted/pending_verification base lifecycle states cleanly
    const deletedBase = deriveEffectiveRestrictionsFromActiveRows("deleted", []);
    expect(deletedBase.derivedAccountStatus).toBe("deleted");
    const unverifiedBase = deriveEffectiveRestrictionsFromActiveRows("pending_verification", [
      warning,
    ]);
    expect(unverifiedBase.derivedAccountStatus).toBe("pending_verification");
  });

  it("never concludes same-person identity or permits automated IP bans from shared IP alone", () => {
    const svc = new AbuseSignalsService(null as never, null as never);
    const assessment = svc.assessSharedIpIndicator({
      accountCountOnIp: 14,
      hasIndependentCorroboration: false,
    });
    expect(assessment.sharedIpObserved).toBe(true);
    expect(assessment.samePersonConcluded).toBe(false);
    expect(assessment.autoBanPermitted).toBe(false);
    expect(assessment.requiresHumanReview).toBe(true);
    expect(assessment.guidance.toLowerCase()).toContain("human review");
  });

  it("formats privacy-safe enforcement and appeal decision email notices without leaking reporter identities", () => {
    const notice = buildEnforcementNoticeEmailContent({
      recipientEmail: "alex@example.test",
      action: "applied",
      enforcementType: "temporary_mute",
      policyReason: "Targeted harassment in direct reply.",
      effectiveDurationLabel: "24 hours",
      appealEligible: true,
      decisionRef: "ENF-2026-ABCD",
      safeEvidenceSummary: "Summary of public reply timestamp 2026-12-09.",
      publicOrigin: "http://127.0.0.1:3000",
    });
    expect(notice.subject).toContain("ENF-2026-ABCD");
    expect(notice.textBody).toContain("Targeted harassment");
    expect(notice.textBody).toContain("http://127.0.0.1:3000/appeals");
    expect(notice.textBody.toLowerCase()).not.toContain("reporter_user_id");

    const decision = buildAppealDecisionEmailContent({
      recipientEmail: "alex@example.test",
      outcome: "accepted",
      decisionRef: "ENF-2026-ABCD",
      decisionReason: "Independent review reversed the temporary mute.",
      enforcementType: "temporary_mute",
      remainingActiveRestrictions: 1,
    });
    expect(decision.subject).toContain("ENF-2026-ABCD");
    expect(decision.textBody).toContain("1 other active restriction(s) remain");
  });
});
