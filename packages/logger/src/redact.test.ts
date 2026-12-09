import { describe, expect, it } from "vitest";
import { createLogger, redactValue } from "./index.js";

describe("redactValue", () => {
  it("redacts sensitive keys", () => {
    const out = redactValue({
      password: "hunter2",
      sessionToken: "abc",
      authorization: "Bearer xyz",
      rateLimitKeySecret: "super_secret_hmac_key_value_for_rate_limit",
      RATE_LIMIT_KEY_SECRET: "super_secret_hmac_key_value_for_rate_limit",
      safe: "ok",
    }) as Record<string, unknown>;
    expect(out.password).toBe("[REDACTED]");
    expect(out.sessionToken).toBe("[REDACTED]");
    expect(out.authorization).toBe("[REDACTED]");
    expect(out.rateLimitKeySecret).toBe("[REDACTED]");
    expect(out.RATE_LIMIT_KEY_SECRET).toBe("[REDACTED]");
    expect(out.safe).toBe("ok");
  });

  it("redacts credential-like strings", () => {
    expect(redactValue("postgres://user:pass@host/db")).toBe("[REDACTED]");
    expect(redactValue("Bearer super-secret-token")).toBe("[REDACTED]");
    expect(redactValue("$argon2id$v=19$m=65536,t=3,p=1$c2FsdA$aGFzaA")).toBe("[REDACTED]");
    expect(redactValue("https://app.project-space.local/verify?token=raw_secret_token_123")).toBe(
      "[REDACTED]",
    );
    expect(redactValue("__Host-ps_session=raw_cookie_value_123")).toBe("[REDACTED]");
  });

  it("redacts dateOfBirth and dob keys", () => {
    const out = redactValue({ dateOfBirth: "2006-05-01", dob: "2006-05-01", safe: "ok" }) as Record<
      string,
      unknown
    >;
    expect(out.dateOfBirth).toBe("[REDACTED]");
    expect(out.dob).toBe("[REDACTED]");
    expect(out.safe).toBe("ok");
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
