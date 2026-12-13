import { describe, expect, it } from "vitest";
import {
  calculateAgeYears,
  computeEffectiveAgePermissions,
  evaluateAgeState,
  isValidAgeRestrictionsRecord,
  prepareControlledDobCorrection,
  reconcileAgeState,
  validateDobCorrectionInput,
  type DobCorrectionAuthorizationProof,
} from "./age.js";

const VALID_RECORD_ID = "11111111-1111-4111-8111-111111111111";

const STAFF_AUTH_PROOF: DobCorrectionAuthorizationProof = {
  authorized: true,
  actorUserId: "staff-1",
  permission: "age.dob.correct",
  authorizerSource: "rbac-policy-stub-test",
};

describe("P1B-04 & REV1-01 deterministic age-eligibility, assurance, and effective-permission model", () => {
  const AS_OF = "2026-12-09";

  it("owner 16+ self-declared registration never unlocks verified adult capabilities", () => {
    // AGE-REGISTRATION-SELF-DECLARED-16PLUS: boundary day under 16 rejects; adult DOB stays self_declared.
    const turns16Tomorrow = evaluateAgeState({
      dateOfBirth: "2010-12-10",
      asOfDate: AS_OF,
      ageAssuranceStatus: "self_declared",
    });
    expect(turns16Tomorrow.ageEligibility).toBe("rejected_underage");
    expect(turns16Tomorrow.ageAssuranceStatus).toBe("self_declared");
    expect(turns16Tomorrow.ageRestrictions.allowAdultCapabilities).toBe(false);

    const selfDeclaredAdult = evaluateAgeState({
      dateOfBirth: "1990-01-15",
      asOfDate: AS_OF,
      ageAssuranceStatus: "self_declared",
    });
    expect(selfDeclaredAdult.ageEligibility).toBe("eligible_16_plus");
    expect(selfDeclaredAdult.ageBand).toBe("adult");
    expect(selfDeclaredAdult.ageAssuranceStatus).toBe("self_declared");
    expect(selfDeclaredAdult.ageRestrictions.allowAdultCapabilities).toBe(false);
    expect(selfDeclaredAdult.ageRestrictions.allowPublicShowcase).toBe(false);
    expect(selfDeclaredAdult.ageRestrictions.allowUnsolicitedAdultMessages).toBe(false);
  });

  it("classifies under-16 as rejected_underage / underage with fail-closed restrictions", () => {
    const state = evaluateAgeState({
      dateOfBirth: "2010-12-10", // turns 16 tomorrow
      asOfDate: AS_OF,
    });
    expect(state.ageYears).toBe(15);
    expect(state.ageEligibility).toBe("rejected_underage");
    expect(state.ageBand).toBe("underage");
    expect(state.ageRestrictions.allowAdultCapabilities).toBe(false);
    expect(state.ageRestrictions.allowPublicShowcase).toBe(false);
    expect(state.ageRestrictions.allowUnsolicitedAdultMessages).toBe(false);
  });

  it("classifies exactly 16 years old as eligible_16_plus / minor_16_17 with protective defaults", () => {
    const state = evaluateAgeState({
      dateOfBirth: "2010-12-09",
      asOfDate: AS_OF,
    });
    expect(state.ageYears).toBe(16);
    expect(state.ageEligibility).toBe("eligible_16_plus");
    expect(state.ageBand).toBe("minor_16_17");
    expect(state.ageRestrictions.allowAdultCapabilities).toBe(false);
    expect(state.ageRestrictions.allowSearchIndexing).toBe(false);
  });

  it("requires supporting verifiedAssuranceRecordId and keeps unsolicited adult messaging disabled by default for verified adults", () => {
    const minor17 = evaluateAgeState({
      dateOfBirth: "2008-12-10", // turns 18 tomorrow
      asOfDate: AS_OF,
    });
    expect(minor17.ageYears).toBe(17);
    expect(minor17.ageBand).toBe("minor_16_17");

    const exact18Unverified = evaluateAgeState({
      dateOfBirth: "2008-12-09",
      asOfDate: AS_OF,
      ageAssuranceStatus: "self_declared",
    });
    expect(exact18Unverified.ageYears).toBe(18);
    expect(exact18Unverified.ageEligibility).toBe("eligible_16_plus");
    expect(exact18Unverified.ageBand).toBe("adult");
    expect(exact18Unverified.ageRestrictions.allowAdultCapabilities).toBe(false);
    expect(exact18Unverified.ageRestrictions.allowUnsolicitedAdultMessages).toBe(false);

    // Verified status without a supporting record ID MUST be rejected
    expect(() =>
      evaluateAgeState({
        dateOfBirth: "2008-12-09",
        asOfDate: AS_OF,
        ageAssuranceStatus: "verified",
        ageAssuranceConfidence: 95,
      }),
    ).toThrow(/verifiedAssuranceRecordId/i);

    const exact18Verified = evaluateAgeState({
      dateOfBirth: "2008-12-09",
      asOfDate: AS_OF,
      ageAssuranceStatus: "verified",
      verifiedAssuranceRecordId: VALID_RECORD_ID,
      ageAssuranceConfidence: 95,
    });
    expect(exact18Verified.confidenceStatus).toBe("meets_threshold");
    expect(exact18Verified.ageRestrictions.allowAdultCapabilities).toBe(true);
    // Unsolicited adult messaging and opt-in public discovery remain OFF by default
    expect(exact18Verified.ageRestrictions.allowUnsolicitedAdultMessages).toBe(false);
    expect(exact18Verified.ageRestrictions.allowSearchIndexing).toBe(false);
    expect(exact18Verified.ageRestrictions.allowPublicShowcase).toBe(false);
    expect(exact18Verified.ageRestrictions.allowPublicSocialHandles).toBe(false);
  });

  it("handles missing confidence explicitly without inventing vendor scores and fails closed on adult capabilities", () => {
    const missingConfidence = evaluateAgeState({
      dateOfBirth: "1995-05-05",
      asOfDate: AS_OF,
      ageAssuranceStatus: "verified",
      verifiedAssuranceRecordId: VALID_RECORD_ID,
      ageAssuranceConfidence: null,
    });
    expect(missingConfidence.ageAssuranceConfidence).toBeNull();
    expect(missingConfidence.confidenceStatus).toBe("missing");
    expect(missingConfidence.ageRestrictions.allowAdultCapabilities).toBe(false);
  });

  it("handles leap-year Feb 29 birthdays conservatively in non-leap and leap years", () => {
    expect(calculateAgeYears("2008-02-29", "2026-02-28")).toBe(17);
    expect(calculateAgeYears("2008-02-29", "2026-03-01")).toBe(18);
    expect(calculateAgeYears("2008-02-29", "2024-02-28")).toBe(15);
    expect(calculateAgeYears("2008-02-29", "2024-02-29")).toBe(16);
  });

  it("rejects future DOBs, impossible calendar dates, and pre-1900 dates", () => {
    expect(() => calculateAgeYears("2026-12-10", AS_OF)).toThrow(/future/i);
    expect(() => calculateAgeYears("2025-02-29", AS_OF)).toThrow(/Impossible calendar date/i);
    expect(() => calculateAgeYears("1899-12-31", AS_OF)).toThrow(/minimum supported year/i);
    expect(() => calculateAgeYears("not-a-date", AS_OF)).toThrow(/Invalid ISO calendar date/i);
  });

  it("fails closed on failed assurance, manual review, pending assurance, missing assurance, and manual protective lock", () => {
    const failed = evaluateAgeState({
      dateOfBirth: "1995-05-05",
      asOfDate: AS_OF,
      ageAssuranceStatus: "failed",
    });
    expect(failed.ageEligibility).toBe("unresolved");
    expect(failed.ageBand).toBe("unknown");
    expect(failed.ageRestrictions.allowAdultCapabilities).toBe(false);

    const review = evaluateAgeState({
      dateOfBirth: "1995-05-05",
      asOfDate: AS_OF,
      ageAssuranceStatus: "manual_review",
    });
    expect(review.ageEligibility).toBe("unresolved");
    expect(review.ageBand).toBe("unknown");
    expect(review.ageRestrictions.allowAdultCapabilities).toBe(false);

    const lockedAdult = evaluateAgeState({
      dateOfBirth: "1995-05-05",
      asOfDate: AS_OF,
      ageAssuranceStatus: "verified",
      verifiedAssuranceRecordId: VALID_RECORD_ID,
      ageAssuranceConfidence: 99,
      manualAgeLock: true,
    });
    expect(lockedAdult.ageBand).toBe("adult");
    expect(lockedAdult.ageRestrictions.allowAdultCapabilities).toBe(false);
  });

  it("rejects invalid assurance confidence scores", () => {
    expect(() =>
      evaluateAgeState({
        dateOfBirth: "1995-01-01",
        asOfDate: AS_OF,
        ageAssuranceConfidence: -1,
      }),
    ).toThrow(/confidence/i);
    expect(() =>
      evaluateAgeState({
        dateOfBirth: "1995-01-01",
        asOfDate: AS_OF,
        ageAssuranceConfidence: 101,
      }),
    ).toThrow(/confidence/i);
    expect(() =>
      evaluateAgeState({
        dateOfBirth: "1995-01-01",
        asOfDate: AS_OF,
        ageAssuranceStatus: "verified",
        verifiedAssuranceRecordId: VALID_RECORD_ID,
        ageAssuranceConfidence: 40,
      }),
    ).toThrow(/low confidence/i);
  });

  it("validates strict boolean restriction shapes and never blindly trusts stored restriction flags", () => {
    expect(
      isValidAgeRestrictionsRecord({
        allowPublicShowcase: false,
        allowSearchIndexing: false,
        allowUnsolicitedAdultMessages: false,
        allowPublicSocialHandles: false,
        allowAdultCapabilities: false,
      }),
    ).toBe(true);
    expect(
      isValidAgeRestrictionsRecord({
        allowPublicShowcase: "false",
        allowSearchIndexing: false,
        allowUnsolicitedAdultMessages: false,
        allowPublicSocialHandles: false,
        allowAdultCapabilities: 1,
      }),
    ).toBe(false);

    // Even if stored restrictions claim permissive flags for a minor or unverified adult, effective permissions fail closed
    const minorTampered = computeEffectiveAgePermissions(
      {
        dateOfBirth: "2009-06-01", // 17 years old
        ageEligibility: "eligible_16_plus",
        ageBand: "adult", // stale/wrong cached band
        ageAssuranceStatus: "verified",
        verifiedAssuranceRecordId: VALID_RECORD_ID,
        ageAssuranceConfidence: 99,
        manualAgeLock: false,
        ageRestrictions: {
          allowPublicShowcase: true,
          allowSearchIndexing: true,
          allowUnsolicitedAdultMessages: true,
          allowPublicSocialHandles: true,
          allowAdultCapabilities: true,
        },
      },
      AS_OF,
    );
    expect(minorTampered.evaluated.ageBand).toBe("minor_16_17");
    expect(minorTampered.effective.allowAdultCapabilities).toBe(false);
    expect(minorTampered.effective.allowUnsolicitedAdultMessages).toBe(false);
    expect(minorTampered.effective.allowPublicShowcase).toBe(false);

    // Stored flags CAN further restrict a verified adult (conjunction semantics)
    const restrictedVerifiedAdult = computeEffectiveAgePermissions(
      {
        dateOfBirth: "1995-06-01",
        ageEligibility: "eligible_16_plus",
        ageBand: "adult",
        ageAssuranceStatus: "verified",
        verifiedAssuranceRecordId: VALID_RECORD_ID,
        ageAssuranceConfidence: 95,
        manualAgeLock: false,
        ageRestrictions: {
          allowPublicShowcase: false,
          allowSearchIndexing: false,
          allowUnsolicitedAdultMessages: false,
          allowPublicSocialHandles: false,
          allowAdultCapabilities: false,
        },
      },
      AS_OF,
    );
    expect(restrictedVerifiedAdult.effective.allowAdultCapabilities).toBe(false);
  });

  it("reconciles stale cached age bands, invalid stored flags, and stale reconciledAt timestamps", () => {
    const result = reconcileAgeState(
      {
        dateOfBirth: "2008-06-01",
        ageEligibility: "eligible_16_plus",
        ageBand: "minor_16_17",
        ageAssuranceStatus: "self_declared",
        ageAssuranceConfidence: null,
        verifiedAssuranceRecordId: null,
        manualAgeLock: false,
        reconciledAt: new Date("2026-01-01T00:00:00Z"),
        ageRestrictions: {
          allowPublicShowcase: false,
          allowSearchIndexing: false,
          allowUnsolicitedAdultMessages: false,
          allowPublicSocialHandles: false,
          allowAdultCapabilities: true, // violates policy for self_declared
        },
      },
      AS_OF,
    );
    expect(result.changed).toBe(true);
    expect(result.reasons).toContain("ageBand:minor_16_17->adult");
    expect(result.reasons).toContain("ageRestrictions.allowAdultCapabilities:exceeds_policy");
    expect(result.reasons).toContain("reconciledAt:stale");
    expect(result.next.ageBand).toBe("adult");
    expect(result.next.ageRestrictions.allowAdultCapabilities).toBe(false);
  });

  it("strictly separates DOB correction input validation from RBAC actor authorization and never fabricates confidence", () => {
    expect(() =>
      validateDobCorrectionInput({
        actorUserId: "",
        reason: "User reported typo",
        newDateOfBirth: "2000-01-01",
        asOfDate: AS_OF,
      }),
    ).toThrow(/actorUserId/i);

    expect(() =>
      validateDobCorrectionInput({
        actorUserId: "staff-1",
        reason: "short",
        newDateOfBirth: "2000-01-01",
        asOfDate: AS_OF,
      }),
    ).toThrow(/reason/i);

    // Mismatched actor in authorization proof MUST be rejected
    expect(() =>
      prepareControlledDobCorrection(
        {
          actorUserId: "staff-2",
          reason: "User submitted support ticket #1234",
          newDateOfBirth: "2000-01-01",
          asOfDate: AS_OF,
        },
        STAFF_AUTH_PROOF,
      ),
    ).toThrow(/DobCorrectionAuthorizationProof/i);

    // Unverified DOB correction fails closed to manual_review + manualAgeLock
    const unverified = prepareControlledDobCorrection(
      {
        actorUserId: "staff-1",
        reason: "User submitted support ticket #1234",
        newDateOfBirth: "2000-01-01",
        asOfDate: AS_OF,
      },
      STAFF_AUTH_PROOF,
    );
    expect(unverified.nextState.ageAssuranceStatus).toBe("manual_review");
    expect(unverified.nextState.ageEligibility).toBe("unresolved");
    expect(unverified.nextState.manualAgeLock).toBe(true);
    expect(unverified.nextState.ageAssuranceConfidence).toBeNull();

    // Verified DOB correction with omitted confidence MUST NOT fabricate 100
    const verifiedWithoutScore = prepareControlledDobCorrection(
      {
        actorUserId: "staff-1",
        reason: "Verified via ticket #5678",
        newDateOfBirth: "2000-01-01",
        asOfDate: AS_OF,
        verifiedByAssurance: true,
        verifiedAssuranceRecordId: VALID_RECORD_ID,
      },
      STAFF_AUTH_PROOF,
    );
    expect(verifiedWithoutScore.nextState.ageAssuranceConfidence).toBeNull();
    expect(verifiedWithoutScore.nextState.confidenceStatus).toBe("missing");
    expect(verifiedWithoutScore.nextState.ageRestrictions.allowAdultCapabilities).toBe(false);
  });
});
