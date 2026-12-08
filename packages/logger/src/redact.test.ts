import { describe, expect, it } from "vitest";
import { createLogger, redactValue } from "./index.js";

describe("redactValue", () => {
  it("redacts sensitive keys", () => {
    const out = redactValue({
      password: "hunter2",
      sessionToken: "abc",
      authorization: "Bearer xyz",
      safe: "ok",
    }) as Record<string, unknown>;
    expect(out.password).toBe("[REDACTED]");
    expect(out.sessionToken).toBe("[REDACTED]");
    expect(out.authorization).toBe("[REDACTED]");
    expect(out.safe).toBe("ok");
  });

  it("redacts credential-like strings", () => {
    expect(redactValue("postgres://user:pass@host/db")).toBe("[REDACTED]");
    expect(redactValue("Bearer super-secret-token")).toBe("[REDACTED]");
  });

  it("logger does not emit raw secrets", () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (msg: string) => {
      lines.push(msg);
    };
    try {
      const log = createLogger({ service: "test", env: "local", level: "info" });
      log.info("login", { password: "hunter2", cookie: "session=raw" });
      expect(lines[0]).not.toContain("hunter2");
      expect(lines[0]).toContain("[REDACTED]");
    } finally {
      console.log = original;
    }
  });
});
