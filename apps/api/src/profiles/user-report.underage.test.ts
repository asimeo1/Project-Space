import { describe, expect, it } from "vitest";
import {
  USER_REPORT_CATEGORIES,
  UNDERAGE_REPORT_DEDUPE_WINDOW_MS,
} from "./user-report.service.js";
import { VIOLATION_POLICY_MAP } from "../safety/moderation-policy.js";

describe("underage_account reporting policy", () => {
  it("exposes underage_account as a first-class report category", () => {
    expect(USER_REPORT_CATEGORIES).toContain("underage_account");
  });

  it("maps underage_account to a non-CSAM moderate/high catalogue entry", () => {
    const policy = VIOLATION_POLICY_MAP.get("underage_account");
    expect(policy).toBeDefined();
    expect(policy!.severityClass).toBe("moderate");
    expect(policy!.defaultPriority).toBe("high");
    expect(policy!.punishmentAllowed).toBe(true);
    expect(policy!.description.toLowerCase()).toContain("never auto-ban");
  });

  it("keeps child_exploitation as a distinct critical CSAM path", () => {
    const csam = VIOLATION_POLICY_MAP.get("child_exploitation");
    expect(csam!.severityClass).toBe("critical");
    expect(csam!.defaultPriority).toBe("critical");
    expect(UNDERAGE_REPORT_DEDUPE_WINDOW_MS).toBe(24 * 60 * 60 * 1000);
  });
});
