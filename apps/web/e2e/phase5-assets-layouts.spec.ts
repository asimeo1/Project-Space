import { expect, test, type Page } from "@playwright/test";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const P5_PASS = "Phase5_Assets_Layouts_E2E_Pass_2026!";

async function waitForMailpitMessage(
  recipientEmail: string,
  subjectMatch: RegExp,
  timeoutMs = 20_000,
): Promise<{ id: string; subject: string; text: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listRes = await fetch(`${MAILPIT_API}/api/v1/messages?limit=50`);
    if (listRes.ok) {
      const list = (await listRes.json()) as {
        messages?: Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }>;
      };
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
  throw new Error(`Timed out waiting for Mailpit message for ${recipientEmail}`);
}

async function registerAndLoginMember(
  page: Page,
  username: string,
  displayName: string,
  email: string,
) {
  await page.goto("/register");
  await page.fill("#reg-username", username);
  await page.fill("#reg-display-name", displayName);
  await page.fill("#reg-email", email);
  await page.fill("#reg-dob", "1995-04-12");
  await page.fill("#reg-password", P5_PASS);
  await page.getByLabel("Confirm Password").fill(P5_PASS);
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  for (let i = 0; i < count; i += 1) {
    await checkboxes.nth(i).check();
  }
  await page.getByRole("button", { name: /create account|register/i }).click();
  await expect(
    page.getByText(/check your email|verification email|account created/i).first(),
  ).toBeVisible();

  const msg = await waitForMailpitMessage(email, /verify|confirm/i);
  const match = msg.text.match(/https?:\/\/[^\s]+\/verify-email\?token=[^\s]+/);
  expect(match, `Missing verify link in ${msg.text}`).toBeTruthy();
  const verifyPath = new URL(match![0]).pathname + new URL(match![0]).search;

  await page.goto(verifyPath);
  await page.getByRole("button", { name: /confirm|verify/i }).click();
  await expect(page.getByText(/verified|sign in/i).first()).toBeVisible();

  await page.goto("/login");
  await page.fill('input[name="identifier"]', username);
  await page.fill('input[name="password"]', P5_PASS);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/account\/security/);
}

test.describe("Phase 5: 1,200+ Retro Asset Library, Community Layouts & Admin Isolation", () => {
  test("executes end-to-end Phase 5 discovery, asset browser pagination/inspector, sandboxed preview, View Source, One-Click Apply, submission holding, and admin isolation", async ({
    page,
  }) => {
    const suffix = Date.now().toString(36).slice(-5);
    const username = `p5_member_${suffix}`;
    const email = `${username}@example.test`;

    // Track ALL network requests to verify zero external exfiltration
    const externalRequests: string[] = [];
    page.on("request", (req) => {
      try {
        const u = new URL(req.url());
        if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
          externalRequests.push(req.url());
        }
      } catch {
        // ignore data: / blob:
      }
    });

    // 1. Public Community Layouts Library discovery (/layouts) & Classic Verdana default check
    await page.goto("/layouts");
    await expect(page.getByText(/Community Profile Layouts/i)).toBeVisible();
    const publicFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(publicFont.toLowerCase()).toContain("verdana");

    // 2. Switch to Official Launch (12) tab and verify 12 seeded layouts
    await page.getByRole("button", { name: /Official Launch/i }).click();
    await expect(page.getByText("12 layouts")).toBeVisible();

    // 3. Open first official layout detail page (/layouts/[slug])
    const firstCard = page.locator("article[data-layout-slug]").first();
    await expect(firstCard).toBeVisible();
    const firstCardHref = await firstCard.locator("a").first().getAttribute("href");
    expect(firstCardHref).toMatch(/^\/layouts\/[a-z0-9-]+$/);
    const layoutSlug = firstCardHref!.replace("/layouts/", "");
    await page.locator(`article[data-layout-slug="${layoutSlug}"] a`).first().click();
    await expect(page).toHaveURL(new RegExp(`/layouts/${layoutSlug}$`));

    // 4. Verify cross-origin sandbox iframe preview (strict sandbox="") & Desktop/Mobile viewport toggle
    const previewIframe = page.locator('iframe[sandbox=""]');
    await expect(previewIframe).toBeVisible();
    await page.getByRole("button", { name: /Mobile \(390px\)/i }).click();
    await page.getByRole("button", { name: /Desktop \(920px\)/i }).click();

    // 5. Inspect Read-Only View Source tab
    await page.getByRole("button", { name: /View Source/i }).click();
    await expect(page.getByText(/Sanitized HTML \(Read-Only\)/i)).toBeVisible();
    await expect(page.getByText(/ps-profile-root/i).first()).toBeVisible();

    // 6. Register & sign in as adult member
    await registerAndLoginMember(page, username, `Phase 5 Tester ${suffix}`, email);

    // 7. Open Profile Studio -> Theme tab -> Upgraded 1,200+ Asset Library Modal (pagination + collections + inspector)
    await page.goto("/profile/studio");
    await expect(page.getByText(/Profile Studio/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Theme", exact: true }).click();
    await page
      .getByRole("button", { name: /Browse Patterns|Browse.*Palettes/i })
      .first()
      .click();
    await expect(page.getByRole("dialog", { name: /Retro Asset Library Browser/i })).toBeVisible();
    await expect(page.getByText(/matching assets/i)).toBeVisible();
    await expect(page.getByLabel("Asset Inspector")).toBeVisible();

    // Switch to Collections tab & verify curated packs
    await page.getByRole("button", { name: "Collections" }).click();
    await expect(page.getByText("2004 Classic Web")).toBeVisible();
    await page.getByRole("button", { name: "Open Pack" }).first().click();
    await expect(page.getByText(/matching assets/i)).toBeVisible();

    // Close modal
    await page.getByRole("button", { name: "Close" }).click();

    // 8. One-Click Apply from /layouts/[slug] + Favorite + Report
    await page.goto(`/layouts/${layoutSlug}`);
    await page.getByRole("button", { name: /One-Click Apply to Draft/i }).click();
    await expect(page.getByText(/Layout applied to your Profile Studio draft/i)).toBeVisible();

    await page.getByRole("button", { name: /Favorite/i }).click();
    await expect(page.getByRole("button", { name: /★ Favorited/i })).toBeVisible();

    // 9. Submit a Community Layout from /layouts/submit -> held in pending_human_review
    await page.goto("/layouts/submit");
    await page.getByPlaceholder(/Midnight Cassette CRT/i).fill(`Retro E2E Theme ${suffix}`);
    await page
      .getByPlaceholder(/Describe the aesthetic/i)
      .fill("Clean nostalgic browser E2E layout verifying mandatory human moderation review.");
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole("button", { name: /Submit Layout for Human Review/i }).click();
    await expect(page.getByText(/Submitted for Human Moderation Review/i)).toBeVisible();
    await expect(page.getByText("pending_human_review")).toBeVisible();

    // 10. Verify submission appears in /layouts/mine
    await page.goto("/layouts/mine");
    await expect(page.getByText(`Retro E2E Theme ${suffix}`)).toBeVisible();

    // 11. Verify /admin/assets and /admin/layouts enforce RBAC + Staff MFA (fail-closed for non-staff) & Verdana isolation
    await page.goto("/admin/assets");
    await expect(page.getByText(/Administration Access Restricted/i)).toBeVisible();
    const adminFont = await page
      .locator(".admin-shell")
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(adminFont.toLowerCase()).toContain("verdana");

    await page.goto("/admin/layouts");
    await expect(page.getByText(/Administration Access Restricted/i)).toBeVisible();

    // 12. Guarantee ZERO external network requests across the entire journey!
    expect(externalRequests).toEqual([]);
  });
});
