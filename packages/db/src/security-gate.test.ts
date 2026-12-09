import { describe, expect, it } from "vitest";
import {
  evaluateDependencyAudit,
  parseAuditJson,
  validateBaselineSchema,
} from "../../../scripts/check-dependency-audit.mjs";

const VALID_BASELINE = {
  schemaVersion: 1,
  exceptions: [
    {
      advisoryId: "GHSA-mrhx-c7xc-m3w5",
      package: "zod",
      scope: "prod" as const,
      severity: "high",
      justification: "Tracked pre-Phase-1C major upgrade gate",
      remediationMilestone: "Phase 1C pre-auth gate",
      expiresAt: "2027-01-31",
    },
  ],
};

describe("P1B-10 dependency audit security gate", () => {
  it("passes when high/critical advisories are within approved non-expired exceptions", () => {
    const audit = {
      advisories: {
        "1": {
          github_advisory_id: "GHSA-mrhx-c7xc-m3w5",
          module_name: "zod",
          severity: "high",
          title: "Zod DoS",
        },
        "2": {
          github_advisory_id: "GHSA-36xv-jgw5-4q75",
          module_name: "@nestjs/core",
          severity: "moderate",
          title: "NestJS SSE",
        },
      },
    };
    const report = evaluateDependencyAudit(audit, VALID_BASELINE, new Date("2026-12-09T00:00:00Z"));
    expect(report.ok).toBe(true);
    expect(report.approvedBlocking).toHaveLength(1);
    expect(report.unapprovedBlocking).toHaveLength(0);
    expect(report.expiredExceptions).toHaveLength(0);
  });

  it("fails closed when a newly introduced unapproved HIGH advisory appears", () => {
    const audit = {
      advisories: {
        "10": {
          github_advisory_id: "GHSA-xxxx-yyyy-zzzz",
          module_name: "some-pkg",
          severity: "high",
          title: "Unapproved High",
        },
      },
    };
    const report = evaluateDependencyAudit(audit, VALID_BASELINE, new Date("2026-12-09T00:00:00Z"));
    expect(report.ok).toBe(false);
    expect(report.unapprovedBlocking).toHaveLength(1);
    expect(report.unapprovedBlocking[0]?.advisoryId).toBe("GHSA-xxxx-yyyy-zzzz");
  });

  it("fails closed when a newly introduced unapproved CRITICAL advisory appears", () => {
    const audit = {
      advisories: {
        "11": {
          github_advisory_id: "GHSA-crit-0000-1111",
          module_name: "critical-pkg",
          severity: "critical",
          title: "Unapproved Critical",
        },
      },
    };
    const report = evaluateDependencyAudit(audit, VALID_BASELINE, new Date("2026-12-09T00:00:00Z"));
    expect(report.ok).toBe(false);
    expect(report.unapprovedBlocking).toHaveLength(1);
  });

  it("fails closed when an approved exception is expired", () => {
    const audit = {
      advisories: {
        "1": {
          github_advisory_id: "GHSA-mrhx-c7xc-m3w5",
          module_name: "zod",
          severity: "high",
        },
      },
    };
    const report = evaluateDependencyAudit(audit, VALID_BASELINE, new Date("2027-02-01T00:00:00Z"));
    expect(report.ok).toBe(false);
    expect(report.expiredExceptions).toHaveLength(1);
    expect(report.expiredExceptions[0]?.advisoryId).toBe("GHSA-mrhx-c7xc-m3w5");
  });

  it("fails closed on empty or malformed JSON audit output", () => {
    expect(() => parseAuditJson("")).toThrow(/empty/i);
    expect(() => parseAuditJson("{not valid json")).toThrow(/not valid JSON/i);
    expect(() => parseAuditJson("{}")).toThrow(/advisories/i);
  });

  it("rejects baseline entries missing required fields or invalid expiresAt dates", () => {
    expect(() =>
      validateBaselineSchema({
        exceptions: [{ advisoryId: "GHSA-1", package: "x" }],
      }),
    ).toThrow(/missing required string field/i);

    expect(() =>
      validateBaselineSchema({
        exceptions: [
          {
            advisoryId: "GHSA-1",
            package: "x",
            scope: "prod" as const,
            severity: "high",
            justification: "test",
            remediationMilestone: "Phase 1C",
            expiresAt: "not-a-date",
          },
        ],
      }),
    ).toThrow(/invalid expiresAt/i);
  });
});
