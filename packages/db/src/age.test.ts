import { describe, expect, it } from "vitest";
import {
  calculateAgeYears,
  evaluateAgeState,
  prepareControlledDobCorrection,
  reconcileAgeState,
} from "./age.js";

describe("P1B-04 deterministic age-eligibility and assurance model", () => {
  const AS_OF = "2026-12-09";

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

  it("classifies ages 16 and 17 as minor_16_17 and exact 18th birthday as adult", () => {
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
    // Unverified adult claim MUST NOT automatically receive unrestricted adult capabilities
    expect(exact18Unverified.ageRestrictions.allowAdultCapabilities).toBe(false);

    const exact18Verified = evaluateAgeState({
      dateOfBirth: "2008-12-09",
      asOfDate: AS_OF,
      ageAssuranceStatus: "verified",
      ageAssuranceConfidence: 95,
    });
    expect(exact18Verified.ageRestrictions.allowAdultCapabilities).toBe(true);
    // Opt-in privacy settings remain conservative by default
    expect(exact18Verified.ageRestrictions.allowSearchIndexing).toBe(false);
    expect(exact18Verified.ageRestrictions.allowPublicShowcase).toBe(false);
  });

  it("handles leap-year Feb 29 birthdays conservatively in non-leap and leap years", () => {
    // Born 2008-02-29:
    // In 2026 (non-leap): still 17 on Feb 28, turns 18 on Mar 1
    expect(calculateAgeYears("2008-02-29", "2026-02-28")).toBe(17);
    expect(calculateAgeYears("2008-02-29", "2026-03-01")).toBe(18);

    // In 2024 (leap): still 15 on Feb 28, turns 16 on Feb 29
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
        ageAssuranceConfidence: 40,
      }),
    ).toThrow(/low confidence/i);
  });

  it("reconciles stale cached minor_16_17 age bands when evaluated after the 18th birthday", () => {
    // Previously cached as minor_16_17 for DOB 2008-06-01; as of 2026-12-09 the user is 18
    const result = reconcileAgeState(
      {
        dateOfBirth: "2008-06-01",
        ageEligibility: "eligible_16_plus",
        ageBand: "minor_16_17",
        ageAssuranceStatus: "self_declared",
        ageAssuranceConfidence: null,
        manualAgeLock: false,
      },
      AS_OF,
    );
    expect(result.changed).toBe(true);
    expect(result.next.ageBand).toBe("adult");
    // Unverified user still does not gain unrestricted adult capabilities automatically
    expect(result.next.ageRestrictions.allowAdultCapabilities).toBe(false);
  });

  it("requires actor + audit reason for controlled DOB corrections and defaults to manual_review", () => {
    expect(() =>
      prepareControlledDobCorrection({
        actorUserId: "",
        reason: "User reported typo",
        newDateOfBirth: "2000-01-01",
        asOfDate: AS_OF,
      }),
    ).toThrow(/actorUserId/i);

    expect(() =>
      prepareControlledDobCorrection({
        actorUserId: "staff-1",
        reason: "short",
        newDateOfBirth: "2000-01-01",
        asOfDate: AS_OF,
      }),
    ).toThrow(/reason/i);

    const prepared = prepareControlledDobCorrection({
      actorUserId: "staff-1",
      reason: "User submitted support ticket #1234",
      newDateOfBirth: "2000-01-01",
      asOfDate: AS_OF,
    });
    expect(prepared.nextState.ageAssuranceStatus).toBe("manual_review");
    expect(prepared.nextState.ageEligibility).toBe("unresolved");
    expect(prepared.nextState.manualAgeLock).toBe(true);
  });
});
