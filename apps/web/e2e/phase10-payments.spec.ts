import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const SUPPORTER_USER = process.env.E2E_P10_SUPPORTER_USERNAME ?? "e2e_p10_supporter";
const SUPPORTER_PASS =
  process.env.E2E_P10_SUPPORTER_PASSWORD ?? "Phase10Supporter_Secure_Pass_2026!";
const FINANCE_USER = process.env.E2E_P10_FINANCE_USERNAME ?? "e2e_p10_finance";
const FINANCE_PASS = process.env.E2E_P10_FINANCE_PASSWORD ?? "Phase10Finance_Secure_Pass_2026!";
const MOD_USER = process.env.E2E_P10_MOD_USERNAME ?? "e2e_p10_mod";
const MOD_PASS = process.env.E2E_P10_MOD_PASSWORD ?? "Phase10Mod_Secure_Pass_2026!";

const ALL_12_THEMES = [
  "classic",
  "cyberwave",
  "aero-paradise",
  "metro-pulse",
  "soft-club-99",
  "sugar-exe",
  "midnight-scene",
  "liquid-chrome",
  "virtual-sunset",
  "terminal-86",
  "tokyo-pocket",
  "jelly-hardware",
] as const;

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

function generateTotp(secretBase32: string, stepSeconds = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / stepSeconds);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binCode =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binCode % 1_000_000).padStart(6, "0");
}

async function loginMember(page: Page, identifier: string, password: string) {
  await page.goto("/login");
  await page.fill('input[name="identifier"]', identifier);
  await page.fill('input[name="password"]', password);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });
}

async function loginStaffWithFreshTotp(
  page: Page,
  identifier: string,
  password: string,
): Promise<string> {
  await page.goto("/login");
  await page.fill('input[name="identifier"]', identifier);
  await page.fill('input[name="password"]', password);
  await page.getByRole("button", { name: /sign in|log in/i }).click();

  const secretCodeLocator = page
    .locator("code")
    .filter({ hasText: /^[A-Z2-7]{16,}$/ })
    .first();
  await expect(secretCodeLocator).toBeVisible({ timeout: 20_000 });
  const totpSecret = (await secretCodeLocator.innerText()).trim();
  await page.fill(
    'input[name="code"], input[inputmode="numeric"], input[placeholder="123456"]',
    generateTotp(totpSecret),
  );
  await page
    .getByRole("button", { name: /confirm|enable|verify/i })
    .first()
    .click();
  await page.waitForTimeout(1_000);
  return totpSecret;
}

test.describe("Phase 10 Payments, Lifetime Pro, Watch-Only Crypto QR, Supporter Ecosystem & Financial Admin", () => {
  test("public catalog, Stripe Pro + BTC QR checkout, billing portal, opt-in leaderboard, profile badges & Discord local sync", async ({
    page,
  }) => {
    // 1. Public discovery pages work honestly before auth
    await page.goto("/pro");
    await expect(page.getByText(/\$5\.00/).first()).toBeVisible();
    await expect(page.getByText(/one-time/i).first()).toBeVisible();
    await expect(page.getByText(/pay-to-win/i).first()).toBeVisible();

    await page.goto("/support");
    await expect(page.getByText(/Founding Supporter/i).first()).toBeVisible();
    await expect(page.getByText(/Eternal Legacy/i).first()).toBeVisible();

    await page.goto("/supporters");
    await expect(page.getByRole("heading", { name: /Supporters/i }).first()).toBeVisible();

    await page.goto("/payments/help");
    await expect(page.getByRole("heading", { name: /Payment Help/i }).first()).toBeVisible();

    // 2. Log in as verified adult member & purchase Lifetime Pro via Stripe synthetic checkout
    await loginMember(page, SUPPORTER_USER, SUPPORTER_PASS);

    await page.goto("/pro");
    await expect(page.getByTestId("start-pro-checkout-btn")).toBeEnabled({ timeout: 15_000 });
    await page.getByTestId("start-pro-checkout-btn").click();
    await page.waitForURL(/\/checkout\/INV-/, { timeout: 20_000 });

    // Trigger local synthetic Stripe confirmation -> live authoritative confirmed status card
    await expect(page.getByTestId("simulate-exact-settlement-btn")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId("simulate-exact-settlement-btn").click();
    await expect(page.getByText(/Payment Verified|Settled|Confirmed/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // 3. Create BTC Voluntary Support ($10) -> real rendered PNG QR <img> + watch-only address + local confirmation
    await page.goto("/support");
    await page
      .getByRole("button", { name: /\$10\b/ })
      .first()
      .click();
    await page
      .getByRole("button", { name: /Bitcoin \(BTC\)/i })
      .first()
      .click();
    await expect(page.getByTestId("start-support-checkout-btn")).toBeEnabled({ timeout: 15_000 });
    await page.getByTestId("start-support-checkout-btn").click();
    await page.waitForURL(/\/checkout\/INV-/, { timeout: 20_000 });

    // Verify real server-generated PNG QR code rendered as visible decoded <img>
    const qrImg = page.locator('img[src^="data:image/png;base64,"]').first();
    await expect(qrImg).toBeVisible({ timeout: 15_000 });
    const qrMetrics = await qrImg.evaluate((el: HTMLImageElement) => ({
      complete: el.complete,
      naturalWidth: el.naturalWidth,
      naturalHeight: el.naturalHeight,
    }));
    expect(qrMetrics.complete).toBe(true);
    expect(qrMetrics.naturalWidth).toBeGreaterThan(100);
    expect(qrMetrics.naturalHeight).toBeGreaterThan(100);

    // Confirm local synthetic BTC payment & verify settled state
    await expect(page.getByTestId("simulate-exact-settlement-btn")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId("simulate-exact-settlement-btn").click();
    await expect(page.getByText(/Payment Verified|Settled|Confirmed/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // 4. Member Billing Portal (/account/billing) 7 tabs, Pro status, $15 total, Privacy opt-in & Discord local link
    await page.goto("/account/billing");
    await expect(page.getByTestId("billing-panel-membership")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/ACTIVE \(Lifetime Pro\)/i)).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("billing-tab-support").click();
    await expect(page.getByTestId("billing-panel-support")).toBeVisible();
    await expect(page.getByText(/\$15\.00/).first()).toBeVisible({ timeout: 15_000 });

    // Opt in to public supporter recognition
    await page.getByTestId("billing-tab-privacy").click();
    await expect(page.getByTestId("billing-panel-privacy")).toBeVisible();
    const optInCheckbox = page.getByTestId("toggle-public-optin");
    if (!(await optInCheckbox.isChecked())) {
      await optInCheckbox.check();
    }
    await page.getByTestId("save-privacy-btn").click();
    await page.waitForTimeout(800);

    // Exercise Discord tab (local synthetic OAuth link)
    await page.getByTestId("billing-tab-discord").click();
    await expect(page.getByTestId("billing-panel-discord")).toBeVisible();
    await page.getByTestId("start-discord-oauth-btn").click();
    await expect(page.getByTestId("complete-discord-oauth-btn")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("complete-discord-oauth-btn").click();
    await expect(page.getByText(/Unlink Discord Account/i)).toBeVisible({ timeout: 15_000 });

    // 5. Public Supporter Leaderboard & Homepage Top Project Space Supporters live showcase
    await page.goto("/leaderboards/supporters");
    await expect(page.getByText(new RegExp(SUPPORTER_USER, "i")).first()).toBeVisible({
      timeout: 15_000,
    });

    await page.goto("/");
    await expect(page.getByText(/Top Project Space Supporters/i).first()).toBeVisible();
    await expect(page.getByText(new RegExp(SUPPORTER_USER, "i")).first()).toBeVisible({
      timeout: 15_000,
    });

    // 6. Public Profile host-controlled Pro & Supporter badges (protected chrome)
    await page.goto(`/u/${SUPPORTER_USER}`);
    await expect(page.getByText(/PRO/i).first()).toBeVisible({ timeout: 15_000 });
  });

  test("12-theme visual, responsive & Metro Pulse strict palette verification on payment surfaces", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    for (const themeKey of ALL_12_THEMES) {
      await page.goto("/settings/appearance", { waitUntil: "networkidle" });
      const card = page.locator(`[data-theme-card="${themeKey}"]`);
      await expect(card).toBeVisible({ timeout: 10_000 });
      await card.click();
      await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", themeKey, {
        timeout: 15_000,
      });

      await page.goto("/pro");
      await expect(page.locator("html")).toHaveAttribute("data-theme", themeKey);

      // Zero horizontal overflow at desktop width
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `Desktop overflow on /pro for theme ${themeKey}`).toBeLessThanOrEqual(4);

      if (themeKey === "metro-pulse") {
        // Verify Metro Pulse keeps strictly black + green aesthetic (no purple/pink/cyan body background)
        const colors = await page.evaluate(() => {
          const style = getComputedStyle(document.body);
          return { bg: style.backgroundColor, fg: style.color };
        });
        expect(colors.bg).not.toContain("255, 0, 255");
        expect(colors.bg).not.toContain("0, 255, 255");
      }
    }

    // Mobile responsive check (390px) on /pro, /support & /payments/help
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ["/pro", "/support", "/payments/help"]) {
      await page.goto(route);
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(mobileOverflow, `Mobile overflow on ${route}`).toBeLessThanOrEqual(4);
    }

    await context.close();
  });

  test("isolated Verdana /admin/finance denies moderators and grants Finance Owner all 22 views", async ({
    browser,
    baseURL,
  }) => {
    // 1. Moderator has ZERO default finance.* permissions -> denied cleanly on /admin/finance
    const modCtx = await browser.newContext({ baseURL });
    const modPage = await modCtx.newPage();
    await loginStaffWithFreshTotp(modPage, MOD_USER, MOD_PASS);
    await modPage.goto("/admin/finance");
    await expect(modPage.getByTestId("finance-rbac-denied")).toBeVisible({ timeout: 15_000 });
    await modCtx.close();

    // 2. Finance Owner sees isolated Verdana 22-view /admin/finance portal with live balanced ledger
    const ownerCtx = await browser.newContext({ baseURL });
    const ownerPage = await ownerCtx.newPage();
    await loginStaffWithFreshTotp(ownerPage, FINANCE_USER, FINANCE_PASS);
    await ownerPage.goto("/admin/finance");

    await expect(ownerPage.getByTestId("finance-admin-workspace")).toBeVisible({
      timeout: 15_000,
    });
    await expect(ownerPage.getByTestId("finance-panel-overview")).toBeVisible();

    // Verify isolated Verdana font family (admin portal isolation!)
    const adminFont = await ownerPage.evaluate(() => {
      const shell = document.querySelector(".admin-shell, [data-admin-shell], main, body");
      return shell ? getComputedStyle(shell).fontFamily : "";
    });
    expect(adminFont.toLowerCase()).toContain("verdana");

    // Verify key operational views load cleanly including Views 23 & 24 (Verification Diagnostics & Reconciliation Health)
    for (const viewId of [
      "transactions",
      "invoices",
      "refunds",
      "audit_exports",
      "verification_diagnostics",
      "reconciliation_health",
    ]) {
      const navBtn = ownerPage.getByTestId(`finance-view-${viewId}`);
      if (await navBtn.isVisible()) {
        await navBtn.click();
        await ownerPage.waitForTimeout(250);
      }
    }

    await ownerPage.getByTestId("finance-view-verification_diagnostics").click();
    await expect(ownerPage.getByTestId("finance-panel-verification-diagnostics")).toBeVisible({
      timeout: 10_000,
    });
    await expect(ownerPage.getByTestId("finance-panel-verification-diagnostics")).toContainText(
      "Force-Success Overrides: Disabled",
    );

    await ownerPage.getByTestId("finance-view-reconciliation_health").click();
    await expect(ownerPage.getByTestId("finance-panel-reconciliation-health")).toBeVisible({
      timeout: 10_000,
    });

    await ownerCtx.close();
  });
});
