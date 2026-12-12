import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 12 operational-departments smoke tests (central logs, infrastructure, readiness).
 *
 * Accounts are seeded by `scripts/run-browser-e2e.mjs` (dedicated Phase 12 owner + moderator so
 * MFA enrolment is not shared with other specs). Assertions are deliberately resilient: they
 * check RBAC outcomes and the honesty copy (no fabricated greens, never "WORM"), never exact data.
 */

const OWNER_USER = process.env.E2E_P12_OWNER_USERNAME ?? "e2e_p12_owner";
const OWNER_PASS = process.env.E2E_P12_OWNER_PASSWORD ?? "Phase12Owner_Secure_Pass_2026!";
const MOD_USER = process.env.E2E_P12_MOD_USERNAME ?? "e2e_p12_mod";
const MOD_PASS = process.env.E2E_P12_MOD_PASSWORD ?? "Phase12Mod_Secure_Pass_2026!";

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

/** First staff login enrols TOTP (secret shown once), then confirms with a fresh code. */
async function loginStaffWithFreshTotp(
  page: Page,
  identifier: string,
  password: string,
): Promise<void> {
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
  // Enrolment confirm shows one-time recovery codes; acknowledge before privileged navigation.
  const recoveryHeading = page.getByText(/Save Your Recovery Codes/i);
  if (await recoveryHeading.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole("button", { name: /I Have Saved These Codes/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15_000 });
  } else {
    await page.waitForTimeout(1_000);
  }
}

async function expectVerdanaShell(page: Page) {
  const font = await page.evaluate(() => {
    const shell = document.querySelector(".admin-shell, [data-admin-shell], main, body");
    return shell ? getComputedStyle(shell).fontFamily : "";
  });
  expect(font.toLowerCase()).toContain("verdana");
}

test.describe("Phase 12 operational departments", () => {
  test("owner opens central logs, infrastructure and readiness with honest, non-green states", async ({
    browser,
    baseURL,
  }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await loginStaffWithFreshTotp(page, OWNER_USER, OWNER_PASS);

    // --- Central logs: honest integrity labelling, never WORM -----------------
    await page.goto("/admin/logs");
    await expect(page.getByTestId("logs-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("logs-integrity-notice")).toContainText(
      /not (be )?tamper-proof/i,
    );
    await expect(page.getByTestId("logs-integrity-notice")).toContainText(/WORM/);
    await expect(page.getByTestId("logs-sources")).toBeVisible({ timeout: 20_000 });
    await expectVerdanaShell(page);

    // --- Infrastructure: no fabricated "healthy" for unprobed components ------
    await page.goto("/admin/infrastructure");
    await expect(page.getByTestId("infra-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("infra-overall")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("infra-honesty-notice")).toContainText(/neither is healthy/i);
    // No alert delivery channel and no WORM sink exist in Phase 12.
    await expect(
      page.getByTestId("infra-component-external_log_sink").getByText("not_configured"),
    ).toBeVisible();
    await expect(page.getByTestId("infra-component-alerting")).toBeVisible();
    await expect(page.getByTestId("maintenance-panel")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("maintenance-safeguard-notice")).toContainText(
      /cannot be enabled|owner-gated/i,
    );
    // The maintenance form offers no registration/payment ACTIVATION control.
    await expect(
      page
        .getByTestId("maintenance-panel")
        .getByRole("button", { name: /activate|go live|enable (public )?registration/i }),
    ).toHaveCount(0);

    // --- Readiness: all 36 items, never claims ready --------------------------
    await page.goto("/admin/readiness");
    await expect(page.getByTestId("readiness-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("readiness-not-ready")).toContainText(/not production ready/i);
    await expect(page.getByTestId("readiness-disclaimer")).toContainText(/cannot mark any item/i);
    await expect(page.getByTestId("readiness-item-1")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("readiness-item-36")).toBeVisible();
    await expect(page.getByTestId("readiness-item-35")).toContainText(/fail_closed/);

    // --- Sidebar lists the new departments ------------------------------------
    for (const href of ["/admin/logs", "/admin/infrastructure", "/admin/readiness"]) {
      await expect(page.locator(`a.admin-nav-link[href="${href}"]`)).toHaveCount(1);
    }

    await ctx.close();
  });

  test("moderator is denied central logs, infrastructure and readiness", async ({
    browser,
    baseURL,
  }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await loginStaffWithFreshTotp(page, MOD_USER, MOD_PASS);

    for (const [path, testId] of [
      ["/admin/logs", "logs-rbac-denied"],
      ["/admin/infrastructure", "infra-rbac-denied"],
      ["/admin/readiness", "readiness-rbac-denied"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByTestId(testId)).toBeVisible({ timeout: 20_000 });
    }

    await ctx.close();
  });
});
