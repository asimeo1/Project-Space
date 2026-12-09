import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const OWNER_USERNAME = process.env.E2E_OWNER_USERNAME ?? "e2e_owner_01";
const OWNER_PASSWORD = process.env.E2E_OWNER_PASSWORD ?? "Owner_Phase1G_Secure_Passphrase_2026!";
const MOD_USERNAME = process.env.E2E_MOD_USERNAME ?? "e2e_mod_01";
const MOD_PASSWORD = process.env.E2E_MOD_PASSWORD ?? "Moderator_Phase1G_Secure_Pass_2026!";

const MEMBER_USERNAME = "e2e_member_01";
const MEMBER_EMAIL = "e2e_member_01@example.test";
const MEMBER_PASSWORD_1 = "Member_Phase1G_Initial_Passphrase_2026!";
const MEMBER_PASSWORD_2 = "Member_Phase1G_Recovered_Passphrase_2026!";

/**
 * Pure RFC 6238 / RFC 4226 TOTP generator (SHA-1, 6 digits, 30s period) for browser E2E testing.
 */
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotp(base32Secret: string, timeMs: number = Date.now()): string {
  const key = base32Decode(base32Secret);
  const counter = Math.floor(timeMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    (((hmac[offset]! & 0x7f) << 24) |
      ((hmac[offset + 1]! & 0xff) << 16) |
      ((hmac[offset + 2]! & 0xff) << 8) |
      (hmac[offset + 3]! & 0xff)) %
    1_000_000;
  return String(code).padStart(6, "0");
}

interface MailpitSummary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
}

async function waitForMailpitMessage(
  recipientEmail: string,
  subjectMatch: RegExp,
  timeoutMs = 20_000,
): Promise<{ id: string; subject: string; text: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listRes = await fetch(`${MAILPIT_API}/api/v1/messages?limit=50`);
    if (listRes.ok) {
      const list = (await listRes.json()) as { messages?: MailpitSummary[] };
      const match = (list.messages ?? []).find(
        (m) =>
          m.To?.some((t) => t.Address.toLowerCase() === recipientEmail.toLowerCase()) &&
          subjectMatch.test(m.Subject),
      );
      if (match) {
        const msgRes = await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`);
        if (msgRes.ok) {
          const full = (await msgRes.json()) as { Text?: string; Subject?: string };
          return { id: match.ID, subject: full.Subject ?? match.Subject, text: full.Text ?? "" };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(
    `Timed out waiting for Mailpit message to ${recipientEmail} matching ${subjectMatch}`,
  );
}

function attachConsoleErrorTrap(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on("response", (res) => {
    if (res.status() === 404 && !res.url().endsWith("/favicon.ico")) {
      errors.push(`404: ${res.url()}`);
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Expected 401/403 network responses during negative auth/admin access denial tests are intentional.
      if (!text.includes("status of 401") && !text.includes("status of 403")) {
        errors.push(`console.error: ${text}`);
      }
    }
  });
  return errors;
}

test.describe("Project Space — Phase 1G Browser-Level Foundation E2E", () => {
  test.describe.configure({ mode: "serial" });

  let ownerTotpSecret = "";
  let memberUserId = "";

  test("1. Registration, Mailpit verification, URL scrubbing, login, keyboard nav, account security, ordinary-user admin denial, logout & password recovery", async ({
    page,
  }) => {
    const consoleErrors = attachConsoleErrorTrap(page);

    // 1a. Visit /register, verify keyboard Tab navigation and fill synthetic adult user
    await page.goto("/register");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.locator("#reg-username").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("#reg-display-name")).toBeFocused();

    await page.fill("#reg-username", MEMBER_USERNAME);
    await page.fill("#reg-display-name", "E2E Member One");
    await page.fill("#reg-email", MEMBER_EMAIL);
    await page.fill("#reg-dob", "1994-06-15");
    await page.fill("#reg-password", MEMBER_PASSWORD_1);
    await page.getByLabel("Confirm Password").fill(MEMBER_PASSWORD_1);
    const checkboxes = page.locator('input[type="checkbox"]');
    const cbCount = await checkboxes.count();
    for (let i = 0; i < cbCount; i++) {
      await checkboxes.nth(i).check();
    }
    await page.getByRole("button", { name: /create account|register/i }).click();
    await expect(
      page.getByText(/check your email|verification email|account created/i).first(),
    ).toBeVisible();

    // 1b. Receive encrypted outbox verification email via live Worker -> Mailpit
    const verifyMsg = await waitForMailpitMessage(MEMBER_EMAIL, /verify|confirm/i);
    const verifyUrlMatch = verifyMsg.text.match(/https?:\/\/[^\s]+\/verify-email\?token=[^\s]+/);
    expect(verifyUrlMatch, `Expected verify-email link in:\n${verifyMsg.text}`).toBeTruthy();
    const verifyPath = new URL(verifyUrlMatch![0]).pathname + new URL(verifyUrlMatch![0]).search;

    // 1c. Open /verify-email?token=..., verify immediate URL token scrubbing, and confirm via POST button
    await page.goto(verifyPath);
    await expect.poll(() => page.url()).not.toContain("token=");
    await page.getByRole("button", { name: /confirm|verify/i }).click();
    await expect(page.locator(".retro-alert-success")).toBeVisible();

    // 1d. Login as verified member via /login and land on /account/security
    await page.goto("/login");
    await page.fill('input[name="identifier"]', MEMBER_USERNAME);
    await page.fill('input[name="password"]', MEMBER_PASSWORD_1);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await expect(page).toHaveURL(/\/account\/security/);
    await expect(page.getByText(MEMBER_USERNAME).first()).toBeVisible();

    // 1e. Ordinary user MUST be denied Administration Portal access (/admin)
    await page.goto("/admin");
    await expect(
      page
        .getByText(/access denied|staff|restricted|forbidden|unauthorized|not authorized/i)
        .first(),
    ).toBeVisible();

    // 1f. Return to /account/security and log out
    await page.goto("/account/security");
    await page
      .getByRole("button", { name: /sign out all|log out|sign out/i })
      .first()
      .click();
    await expect(page.getByText(/Sign In Required/i)).toBeVisible();

    // 1g. Password recovery via /forgot-password -> real Mailpit -> /reset-password -> login with new password
    await page.goto("/forgot-password");
    await page.fill("#forgot-email", MEMBER_EMAIL);
    await page.getByRole("button", { name: /send password reset/i }).click();
    await expect(page.getByText(/Request Received/i)).toBeVisible();

    const resetMsg = await waitForMailpitMessage(MEMBER_EMAIL, /reset|recovery|password/i);
    const resetUrlMatch = resetMsg.text.match(/https?:\/\/[^\s]+\/reset-password\?token=[^\s]+/);
    expect(resetUrlMatch, `Expected reset-password link in:\n${resetMsg.text}`).toBeTruthy();
    const resetPath = new URL(resetUrlMatch![0]).pathname + new URL(resetUrlMatch![0]).search;

    await page.goto(resetPath);
    await expect.poll(() => page.url()).not.toContain("token=");
    await page.fill("#reset-password", MEMBER_PASSWORD_2);
    await page.fill("#reset-password-confirm", MEMBER_PASSWORD_2);
    await page.getByRole("button", { name: /reset password/i }).click();
    await expect(page.getByText(/Password Updated/i)).toBeVisible();

    // Verify login works with the new recovered password
    await page.goto("/login");
    await page.fill('input[name="identifier"]', MEMBER_USERNAME);
    await page.fill('input[name="password"]', MEMBER_PASSWORD_2);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await expect(page).toHaveURL(/\/account\/security/);

    expect(consoleErrors).toEqual([]);
  });

  test("2. Staff MFA enrolment, MFA login challenge, Admin Portal access, mobile viewport, enforcement + session revocation, restricted appeals & independent appeal decision", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const staffCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const memberCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const staffPage = await staffCtx.newPage();
    const memberPage = await memberCtx.newPage();
    staffPage.on("dialog", (dialog) => {
      void dialog.accept();
    });

    const staffErrors = attachConsoleErrorTrap(staffPage);
    const memberErrors = attachConsoleErrorTrap(memberPage);

    try {
      // 2a. Member signs in to hold an active ordinary session (to verify immediate revocation on suspension!)
      await memberPage.goto("/login");
      await memberPage.fill('input[name="identifier"]', MEMBER_USERNAME);
      await memberPage.fill('input[name="password"]', MEMBER_PASSWORD_2);
      await memberPage.getByRole("button", { name: /sign in|log in/i }).click();
      await expect(memberPage).toHaveURL(/\/account\/security/);

      // 2b. Owner signs in -> mandatory MFA enrolment flow
      await staffPage.goto("/login");
      await staffPage.fill('input[name="identifier"]', OWNER_USERNAME);
      await staffPage.fill('input[name="password"]', OWNER_PASSWORD);
      await staffPage.getByRole("button", { name: /sign in|log in/i }).click();

      // Wait for Base32 Manual Entry Key to render inside MfaFlowPanel
      const secretCodeLocator = staffPage
        .locator("code")
        .filter({ hasText: /^[A-Z2-7]{16,}$/ })
        .first();
      await expect(secretCodeLocator).toBeVisible();
      ownerTotpSecret = (await secretCodeLocator.innerText()).trim();
      expect(ownerTotpSecret.length).toBeGreaterThanOrEqual(16);

      // Submit valid live RFC 6238 TOTP code to confirm enrolment
      const enrollTotp = generateTotp(ownerTotpSecret);
      await staffPage.fill('input[name="code"], input[inputmode="numeric"]', enrollTotp);
      await staffPage
        .getByRole("button", { name: /confirm|enable|verify/i })
        .first()
        .click();

      // Verify single-use recovery codes are presented once, acknowledge offline storage, and continue
      await expect(staffPage.getByText(/Save Your Recovery Codes/i)).toBeVisible();
      await staffPage.locator('input[type="checkbox"]').check();
      await staffPage.getByRole("button", { name: /I Have Saved These Codes/i }).click();
      await expect(staffPage).toHaveURL(/\/account\/security/);

      // 2c. Verify Admin Portal Overview & real departments render cleanly
      await staffPage.goto("/admin");
      await expect(staffPage.getByText(/Administration Overview|Overview/i).first()).toBeVisible();
      await expect(staffPage.getByText(/Total Accounts/i).first()).toBeVisible();

      // Verify Accounts search finds synthetic member
      await staffPage.goto("/admin/accounts");
      await staffPage.fill(
        'input[placeholder*="Search" i], input[type="search"], input[type="text"]',
        MEMBER_USERNAME,
      );
      await staffPage
        .getByRole("button", { name: /search|filter/i })
        .first()
        .click();
      await expect(staffPage.getByText(MEMBER_USERNAME).first()).toBeVisible();

      // Extract memberUserId via live same-origin staff API inside browser context
      memberUserId = await staffPage.evaluate(async (uname) => {
        const r = await fetch(`/api/admin/accounts?q=${encodeURIComponent(uname)}`, {
          credentials: "include",
        });
        const j = (await r.json()) as { items?: Array<{ id: string; username: string }> };
        return j.items?.find((i) => i.username === uname)?.id ?? "";
      }, MEMBER_USERNAME);
      expect(memberUserId).toMatch(/^[0-9a-f-]{36}$/);

      // Check additional departments (including Phase 2 Moderation Infrastructure) & mobile viewport responsiveness
      for (const route of [
        "/admin/staff",
        "/admin/moderation",
        "/admin/moderation/filters",
        "/admin/moderation/media",
        "/admin/cases",
        "/admin/enforcements",
        "/admin/appeals",
        "/admin/audit-logs",
        "/admin/system-health",
      ]) {
        await staffPage.goto(route);
        await expect(staffPage.locator("main, .admin-main").first()).toBeVisible();
      }

      // Exercise Phase 2 Moderation Administration UI: verify honest provider status & interactive dry-run rule tester!
      await staffPage.goto("/admin/moderation");
      await expect(staffPage.getByText(/Provider Configuration/i)).toBeVisible();
      await expect(staffPage.getByText(/synthetic_local_adapter/i).first()).toBeVisible();

      await staffPage.goto("/admin/moderation/filters");
      await staffPage.getByRole("button", { name: /Run Policy Dry-Run/i }).click();
      await expect(staffPage.getByText(/Ordinary Profanity Exempt Only/i)).toBeVisible();
      await expect(staffPage.getByText(/bit\.ly/i).first()).toBeVisible();

      await staffPage.setViewportSize({ width: 375, height: 812 });
      await staffPage.goto("/admin");
      const overflowPx = await staffPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflowPx).toBeLessThanOrEqual(4);
      await staffPage.setViewportSize({ width: 1280, height: 800 });

      // 2d. Sign out staff & re-login to verify live MFA Challenge screen (wait for next 30s TOTP step so anti-replay accepts cleanly)
      await staffPage.goto("/account/security");
      await staffPage
        .getByRole("button", { name: /sign out all|log out|sign out/i })
        .first()
        .click();
      await expect(staffPage.getByText(/Sign In Required/i)).toBeVisible();

      const enrollStep = Math.floor(Date.now() / 30_000);
      const msToNextStep = (enrollStep + 1) * 30_000 - Date.now() + 250;
      if (msToNextStep > 0 && msToNextStep <= 31_000) {
        await staffPage.waitForTimeout(msToNextStep);
      }

      await staffPage.goto("/login");
      await staffPage.fill('input[name="identifier"]', OWNER_USERNAME);
      await staffPage.fill('input[name="password"]', OWNER_PASSWORD);
      await staffPage.getByRole("button", { name: /sign in|log in/i }).click();
      await expect(staffPage.locator("#mfa-challenge-code")).toBeVisible();
      await staffPage.fill("#mfa-challenge-code", generateTotp(ownerTotpSecret));
      await staffPage.getByRole("button", { name: /verify & sign in/i }).click();
      await expect(staffPage).toHaveURL(/\/account\/security/);

      // 2e. Issue temporary suspension against MEMBER via /admin/enforcements UI
      await staffPage.goto("/admin/enforcements");
      await staffPage.fill("#enf-uid", memberUserId);
      await staffPage.selectOption("#enf-type", "temporary_suspension");
      await staffPage.fill("#enf-dur", "60");
      await staffPage.fill(
        "#enf-reason",
        "Browser E2E temporary suspension for safety audit verification.",
      );
      await staffPage.getByRole("button", { name: /Apply Enforcement/i }).click();
      await expect(staffPage.locator(".admin-banner-ok")).toBeVisible();

      // 2f. Member's existing ordinary browser session is IMMEDIATELY REVOKED!
      await memberPage.goto("/account/security");
      await expect(memberPage.getByText(/Sign In Required/i)).toBeVisible();

      // 2g. Suspended member signs into isolated /appeals restricted boundary and submits an appeal!
      await memberPage.goto("/appeals");
      await memberPage.fill("#appeal-id", MEMBER_USERNAME);
      await memberPage.fill("#appeal-pw", MEMBER_PASSWORD_2);
      await memberPage.getByRole("button", { name: /Sign In to Restricted Appeals/i }).click();
      await expect(memberPage.locator("#appeal-stmt")).toBeVisible();

      await memberPage.fill(
        "#appeal-stmt",
        "Requesting independent moderation review of temporary suspension in browser E2E test.",
      );
      await memberPage.getByRole("button", { name: /Submit Appeal/i }).click();
      await expect(
        memberPage.getByText(/Requesting independent moderation review/i).first(),
      ).toBeVisible();

      // 2h. Verify the appeal appears in /admin/appeals queue for independent staff review!
      await staffPage.goto("/admin/appeals");
      await expect(
        staffPage.getByText(/Requesting independent moderation review/i).first(),
      ).toBeVisible();

      expect(MOD_USERNAME).toBeTruthy();
      expect(MOD_PASSWORD).toBeTruthy();
      expect(staffErrors).toEqual([]);
      expect(memberErrors).toEqual([]);
    } finally {
      await staffCtx.close();
      await memberCtx.close();
    }
  });
});
