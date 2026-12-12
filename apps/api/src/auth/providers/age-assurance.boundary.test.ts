import { describe, expect, it } from "vitest";
import {
  createAgeAssuranceProvider,
  DobOnlyAgeAssuranceProvider,
  ExternalUnconfiguredAgeAssuranceProvider,
  LocalTestAgeAssuranceStub,
} from "./security-boundaries.js";

describe("Age assurance provider boundaries (ALG-AGE-002)", () => {
  it("DOB-only assessment never grants verified status", async () => {
    const provider = new DobOnlyAgeAssuranceProvider();
    const assessment = await provider.assessInitialRegistration({ dateOfBirth: "1990-01-01" });
    expect(assessment.status).toBe("self_declared");
    expect(assessment.status).not.toBe("verified");
    await expect(
      provider.startVerificationSession({
        userId: "00000000-0000-4000-8000-000000000099",
        returnUrl: "http://app.project-space.local:3000/age-assurance",
      }),
    ).rejects.toThrow(/not configured/i);
    await expect(
      provider.completeVerificationSession({
        sessionId: "none",
        callbackPayload: {},
      }),
    ).rejects.toThrow(/not configured/i);
  });

  it("external_unconfigured stays self_declared and refuses sessions", async () => {
    const provider = new ExternalUnconfiguredAgeAssuranceProvider();
    const assessment = await provider.assessInitialRegistration({ dateOfBirth: "1990-01-01" });
    expect(assessment.provider).toBe("external_unconfigured");
    expect(assessment.status).toBe("self_declared");
    await expect(
      provider.startVerificationSession({
        userId: "00000000-0000-4000-8000-000000000001",
        returnUrl: "http://app.project-space.local:3000/age-assurance",
      }),
    ).rejects.toThrow(/unconfigured/i);
  });

  it("local_test_stub is forbidden outside APP_ENV=local and never grants verified", async () => {
    expect(() => new LocalTestAgeAssuranceStub("staging")).toThrow(/forbidden/i);
    expect(() => new LocalTestAgeAssuranceStub("production")).toThrow(/forbidden/i);

    const stub = new LocalTestAgeAssuranceStub("local");
    const assessment = await stub.assessInitialRegistration({ dateOfBirth: "2000-05-05" });
    expect(assessment.status).toBe("pending_vendor");
    expect(assessment.status).not.toBe("verified");

    const started = await stub.startVerificationSession({
      userId: "00000000-0000-4000-8000-000000000002",
      returnUrl: "http://app.project-space.local:3000/age-assurance",
    });
    expect(started.status).toBe("pending");

    const completed = await stub.completeVerificationSession({
      sessionId: started.sessionId,
      callbackPayload: { ageBand: "18_plus" },
    });
    expect(completed.ageBand).toBe("18_plus");
    expect(completed.grantsVerifiedStatus).toBe(false);
  });

  it("createAgeAssuranceProvider selects the fail-closed factory mapping", () => {
    expect(createAgeAssuranceProvider("local", { provider: "dob_only_unverified" })).toBeInstanceOf(
      DobOnlyAgeAssuranceProvider,
    );
    expect(
      createAgeAssuranceProvider("staging", { provider: "external_unconfigured" }),
    ).toBeInstanceOf(ExternalUnconfiguredAgeAssuranceProvider);
    expect(createAgeAssuranceProvider("local", { provider: "local_test_stub" })).toBeInstanceOf(
      LocalTestAgeAssuranceStub,
    );
  });
});
