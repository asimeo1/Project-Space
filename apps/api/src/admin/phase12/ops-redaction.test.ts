import { describe, expect, it } from "vitest";
import {
  LOG_REDACTION_POLICY,
  REDACTED,
  isSensitiveLogKey,
  redactLogMetadata,
  redactLogString,
  redactLogValue,
  stringLooksSensitive,
} from "./ops-redaction.js";

describe("phase12 ops-redaction (ALG-OPS-003 / SA-004)", () => {
  it("exports the versioned policy id", () => {
    expect(LOG_REDACTION_POLICY).toBe("phase12-log-redaction-v1");
  });

  it("flags sensitive keys and value shapes", () => {
    expect(isSensitiveLogKey("sessionToken")).toBe(true);
    expect(isSensitiveLogKey("email")).toBe(true);
    expect(isSensitiveLogKey("dateOfBirth")).toBe(true);
    expect(isSensitiveLogKey("requestId")).toBe(false);

    expect(stringLooksSensitive("user@example.com")).toBe(true);
    expect(stringLooksSensitive("203.0.113.10")).toBe(true);
    expect(stringLooksSensitive("Bearer abcdefghijklmnop")).toBe(true);
    expect(stringLooksSensitive("ordinary status text")).toBe(false);
  });

  it("redactLogValue redacts nested secrets without dropping structure", () => {
    const redacted = redactLogValue({
      requestId: "req-1",
      password: "hunter2",
      nested: {
        authorization: "Bearer secret",
        note: "safe",
        contact: "alice@example.com",
      },
      tags: ["ok", "203.0.113.55"],
    });

    expect(redacted).toEqual({
      requestId: "req-1",
      password: REDACTED,
      nested: {
        authorization: REDACTED,
        note: "safe",
        contact: REDACTED,
      },
      tags: ["ok", REDACTED],
    });
  });

  it("truncates deep trees and long strings", () => {
    const deep = { a: { b: { c: { d: { e: { f: { g: "secret-leaf" } } } } } } };
    expect(redactLogValue(deep)).toEqual({
      a: { b: { c: { d: { e: { f: "[TRUNCATED]" } } } } },
    });

    const long = "ordinary status text without secrets ".repeat(20);
    expect(stringLooksSensitive(long)).toBe(false);
    expect(redactLogString(long).endsWith("…")).toBe(true);
    expect(redactLogString(long).length).toBeLessThanOrEqual(241);
  });

  it("redactLogMetadata rejects non-objects", () => {
    expect(redactLogMetadata(null)).toEqual({});
    expect(redactLogMetadata(["a"])).toEqual({});
    expect(redactLogMetadata("nope")).toEqual({});
  });
});
