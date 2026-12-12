import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  mapAuthErrorToRestrictedState,
  RESTRICTED_ERROR_CODE_TO_STATE,
  sanitizeClientRedirectPath,
} from "./lib/auth-api";
import { RESTRICTED_ACCOUNT_STATES } from "./lib/restricted-states";

const WEB_SRC_FILES = [
  "app/page.tsx",
  "app/login/page.tsx",
  "app/register/page.tsx",
  "app/verify-email/page.tsx",
  "app/forgot-password/page.tsx",
  "app/reset-password/page.tsx",
  "app/account/security/page.tsx",
  "app/mfa/enroll/page.tsx",
  "app/mfa/challenge/page.tsx",
  "components/LoginForm.tsx",
  "components/MfaFlowPanel.tsx",
  "components/MfaRecoveryCodesPanel.tsx",
  "components/RestrictedStatePanel.tsx",
  "components/RetroChrome.tsx",
  "lib/auth-api.ts",
];

describe("Phase 1C + 1D retro auth & MFA frontend invariants", () => {
  it("maps all 11 restricted account and RBAC/MFA error codes accurately and defines non-fake copy", () => {
    const expectedStates = [
      "pending_verification",
      "age_assurance_pending",
      "age_restricted",
      "suspended",
      "terminated",
      "mfa_required",
      "mfa_enrollment_required",
      "staff_mfa_session_required",
      "step_up_mfa_required",
      "insufficient_permissions",
      "registration_disabled",
    ] as const;

    expect(Object.keys(RESTRICTED_ACCOUNT_STATES).sort()).toEqual([...expectedStates].sort());

    for (const [code, state] of Object.entries(RESTRICTED_ERROR_CODE_TO_STATE)) {
      expect(mapAuthErrorToRestrictedState(code)).toBe(state);
      const copy = RESTRICTED_ACCOUNT_STATES[state];
      expect(copy.heading.length).toBeGreaterThan(5);
      expect(copy.summary.length).toBeGreaterThan(10);
      expect(copy.guidance.length).toBeGreaterThan(10);
    }

    expect(mapAuthErrorToRestrictedState("INVALID_CREDENTIALS")).toBeNull();
    expect(mapAuthErrorToRestrictedState(undefined)).toBeNull();
  });

  it("blocks open redirects while permitting safe relative paths", () => {
    expect(sanitizeClientRedirectPath("/account/security")).toBe("/account/security");
    expect(sanitizeClientRedirectPath("/verify-email?token=abc_123")).toBe(
      "/verify-email?token=abc_123",
    );
    expect(sanitizeClientRedirectPath("https://evil.example/phish", "/login")).toBe("/login");
    expect(sanitizeClientRedirectPath("//evil.example/phish", "/login")).toBe("/login");
    expect(sanitizeClientRedirectPath("/\\evil.example", "/login")).toBe("/login");
    expect(sanitizeClientRedirectPath("javascript:alert(1)", "/login")).toBe("/login");
    expect(sanitizeClientRedirectPath(null, "/account/security")).toBe("/account/security");
  });

  it("never stores tokens in localStorage or sessionStorage and never imports server-only secrets", () => {
    for (const relPath of WEB_SRC_FILES) {
      const content = readFileSync(join(__dirname, relPath), "utf8");
      const codeWithoutComments = content.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(codeWithoutComments, `${relPath} must not use localStorage`).not.toMatch(
        /\blocalStorage\b/,
      );
      expect(codeWithoutComments, `${relPath} must not use sessionStorage`).not.toMatch(
        /\bsessionStorage\b/,
      );
      expect(codeWithoutComments, `${relPath} must not reference server config`).not.toMatch(
        /loadServerConfig|SESSION_SECRET|DATABASE_URL/,
      );
    }
  });

  it("includes explicit POST confirmation UX on verify-email and reset-password with no auto-GET consumption", () => {
    const verifyPage = readFileSync(join(__dirname, "app/verify-email/page.tsx"), "utf8");
    expect(verifyPage).toContain('"/email/verify"');
    expect(verifyPage).toContain('method: "POST"');
    expect(verifyPage).toContain("Confirm Email Address");
    expect(verifyPage).toContain("window.history.replaceState");
    expect(verifyPage).not.toMatch(/useEffect\([^)]*email\/verify/);

    const resetPage = readFileSync(join(__dirname, "app/reset-password/page.tsx"), "utf8");
    expect(resetPage).toContain('"/password/reset"');
    expect(resetPage).toContain('method: "POST"');
    expect(resetPage).toContain("not automatically logged in");
    expect(resetPage).toContain("window.history.replaceState");

    const securityPage = readFileSync(join(__dirname, "app/account/security/page.tsx"), "utf8");
    expect(securityPage).toContain('"/email/change/confirm"');
    expect(securityPage).toContain('"/password/change"');
    expect(securityPage).toContain('"/logout-all"');
    expect(securityPage).toContain('method: "DELETE"');
    expect(securityPage).toContain("window.history.replaceState");

    const nextCfg = readFileSync(join(__dirname, "../next.config.ts"), "utf8");
    expect(nextCfg).toContain("buildWebSecurityHeaderRules");
    const headerRules = readFileSync(join(__dirname, "lib/security-headers.ts"), "utf8");
    expect(headerRules).toContain("Referrer-Policy");
    expect(headerRules).toContain("no-referrer");
  });

  it("preserves semantic landmarks, skip link, focus-visible styling, and @retro-social/branding usage", () => {
    const chrome = readFileSync(join(__dirname, "components/RetroChrome.tsx"), "utf8");
    expect(chrome).toContain("PublicShell");

    const shell = readFileSync(join(__dirname, "components/PublicShell.tsx"), "utf8");
    expect(shell).toContain("getDisplayTitle");
    expect(shell).toContain('href="#main-content"');
    expect(shell).toContain("<header");
    expect(shell).toContain("<nav");
    expect(shell).toContain("<main");
    expect(shell).toContain("<footer");

    const css = readFileSync(join(__dirname, "app/globals.css"), "utf8");
    expect(css).toContain(":focus-visible");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("enforces Courier New as the default public typography via shared tokens without external font requests", () => {
    const tokensCss = readFileSync(
      join(__dirname, "../../../packages/design-tokens/src/tokens.css"),
      "utf8",
    );
    expect(tokensCss).toContain('--font-ui: "Courier New", Courier, "Liberation Mono", monospace;');
    expect(tokensCss).toContain("--font-admin-ui:");
    expect(tokensCss).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|@import\s+url/i);

    const globalsCss = readFileSync(join(__dirname, "app/globals.css"), "utf8");
    expect(globalsCss).toMatch(/font-family:\s*(?:var\(--ps-font-body,\s*)?var\(--font-ui\)\)?;/);
    expect(globalsCss).toMatch(/button,\s*input,\s*select,\s*textarea/);
    expect(globalsCss).toContain("font-family: var(--font-admin-ui);");
    expect(globalsCss).toContain("overflow-wrap: anywhere;");
    expect(globalsCss).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|@font-face/i);
  });
});
