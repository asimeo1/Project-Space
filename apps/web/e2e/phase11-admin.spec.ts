import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 11 admin-expansion smoke tests.
 *
 * Accounts are seeded by `scripts/run-browser-e2e.mjs` (dedicated Phase 11 owner + moderator so
 * MFA enrolment is not shared with the Phase 10 specs). Tests are deliberately resilient: they
 * assert RBAC outcomes and the honesty/safety copy, never exact data values.
 */

const ADMIN_USER = process.env.E2E_P11_ADMIN_USERNAME ?? "e2e_p11_admin";
const ADMIN_PASS = process.env.E2E_P11_ADMIN_PASSWORD ?? "Phase11Admin_Secure_Pass_2026!";
const MOD_USER = process.env.E2E_P11_MOD_USERNAME ?? "e2e_p11_mod";
const MOD_PASS = process.env.E2E_P11_MOD_PASSWORD ?? "Phase11Mod_Secure_Pass_2026!";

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
  await page.waitForTimeout(1_000);
}

async function expectVerdanaShell(page: Page) {
  const font = await page.evaluate(() => {
    const shell = document.querySelector(".admin-shell, [data-admin-shell], main, body");
    return shell ? getComputedStyle(shell).fontFamily : "";
  });
  expect(font.toLowerCase()).toContain("verdana");
}

test.describe("Phase 11 admin expansion", () => {
  test("owner/admin opens incidents, analytics, SEO and the new departments", async ({
    browser,
    baseURL,
  }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await loginStaffWithFreshTotp(page, ADMIN_USER, ADMIN_PASS);

    // --- Critical incidents -------------------------------------------------
    await page.goto("/admin/incidents");
    await expect(page.getByTestId("incidents-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/record-only/i).first()).toBeVisible();
    await expect(page.getByText(/never submits a report/i).first()).toBeVisible();
    await expectVerdanaShell(page);
    await page.getByTestId("incidents-view-create").click();
    await expect(page.getByLabel(/^Title/)).toBeVisible();

    // --- Business analytics: explicit statuses, no invented data -------------
    await page.goto("/admin/analytics");
    await expect(page.getByTestId("analytics-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("analytics-metrics")).toBeVisible({ timeout: 20_000 });
    // Private messaging activity is intentionally never computed → must be "unavailable".
    await expect(
      page.getByTestId("analytics-metrics").getByTestId("metric-status-unavailable").first(),
    ).toBeVisible();
    await expect(page.getByLabel(/From \(UTC\)/)).toBeVisible();
    await expect(page.getByLabel(/To \(UTC/)).toBeVisible();

    // --- SEO: minor/private force-noindex messaging + locked toggles ---------
    await page.goto("/admin/seo");
    await expect(page.getByTestId("seo-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("seo-noindex-notice")).toContainText(/always noindex/i);
    await expect(page.getByTestId("seo-force-noindex-minors")).toBeDisabled();
    await expect(page.getByTestId("seo-force-noindex-private")).toBeDisabled();
    await page.getByTestId("seo-view-sitemap-preview").click();
    await expect(page.getByTestId("seo-sitemap-preview")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Always excluded/i)).toBeVisible({ timeout: 20_000 });

    // --- Remaining Phase 11 workspaces render (or deny cleanly) --------------
    await page.goto("/admin/investigations");
    await expect(page.getByTestId("investigations-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("investigations-policy-notice")).toContainText(
      /staff status alone is never enough/i,
    );
    // No bulk export controls anywhere in the investigation workspace.
    await expect(page.getByRole("button", { name: /export|download/i })).toHaveCount(0);

    await page.goto("/admin/creators");
    await expect(page.getByTestId("creators-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("creators-no-access-notice")).toContainText(
      /NO administrative access/i,
    );

    await page.goto("/admin/notifications");
    await expect(page.getByTestId("notifications-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("notifications-local-only-notice")).toContainText(
      /local delivery only/i,
    );

    await page.goto("/admin/config");
    await expect(page.getByTestId("config-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("config-blocklist-notice")).toContainText(/public registration/i);
    await expect(page.getByTestId("config-dual-control-notice")).toBeVisible();

    // --- Finance revenue summary is read-only (no activation / force-success) -
    await page.goto("/admin/finance");
    await expect(page.getByTestId("finance-admin-workspace")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("finance-view-revenue_summary").click();
    await expect(page.getByTestId("finance-panel-revenue-summary")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("finance-revenue-readonly-notice")).toContainText(/read-only/i);
    await expect(
      page
        .getByTestId("finance-panel-revenue-summary")
        .getByRole("button", { name: /activate|force|settle|go live/i }),
    ).toHaveCount(0);

    // --- Overview shows permission-scoped Phase 11 signals, never stale Phase 1F copy
    await page.goto("/admin");
    await expect(page.getByTestId("overview-phase11-signals")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/unavailable_in_phase_1f/i)).toHaveCount(0);

    // --- Sidebar lists the new departments -----------------------------------
    for (const href of [
      "/admin/incidents",
      "/admin/investigations",
      "/admin/creators",
      "/admin/analytics",
      "/admin/seo",
      "/admin/notifications",
      "/admin/config",
    ]) {
      await expect(page.locator(`a.admin-nav-link[href="${href}"]`)).toHaveCount(1);
    }

    await ctx.close();
  });

  test("moderator is denied finance, SEO, creators and config, and has no incident legal controls", async ({
    browser,
    baseURL,
  }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await loginStaffWithFreshTotp(page, MOD_USER, MOD_PASS);

    await page.goto("/admin/finance");
    await expect(page.getByTestId("finance-rbac-denied")).toBeVisible({ timeout: 20_000 });

    for (const [path, testId] of [
      ["/admin/seo", "seo-rbac-denied"],
      ["/admin/creators", "creators-rbac-denied"],
      ["/admin/config", "config-rbac-denied"],
      ["/admin/analytics", "analytics-rbac-denied"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByTestId(testId)).toBeVisible({ timeout: 20_000 });
    }

    // Incidents: read access may exist for moderators, but legal-status / create are never offered.
    await page.goto("/admin/incidents");
    await expect(
      page.getByTestId("incidents-workspace").or(page.getByTestId("incidents-rbac-denied")),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("incident-legal-form")).toHaveCount(0);
    if (await page.getByTestId("incidents-workspace").isVisible()) {
      await expect(page.getByTestId("incidents-view-create")).toBeDisabled();
    }

    await ctx.close();
  });
});
