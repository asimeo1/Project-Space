import { describe, expect, it } from "vitest";
import { isValidUsernameFormat, normalizeEmail, normalizeUsername } from "./identity.js";

describe("identity normalisation", () => {
  it("normalises usernames with NFKC and lower-case", () => {
    expect(normalizeUsername("  Alice_1 ")).toBe("alice_1");
  });

  it("normalises email with trim+lower only (no provider merging)", () => {
    expect(normalizeEmail("  Dev.User+tag@Example.TEST ")).toBe("dev.user+tag@example.test");
  });

  it("validates username format", () => {
    expect(isValidUsernameFormat("ok_user")).toBe(true);
    expect(isValidUsernameFormat("ab")).toBe(false);
    expect(isValidUsernameFormat("bad-name")).toBe(false);
  });
});
